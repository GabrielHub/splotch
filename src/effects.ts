import * as T from 'three'
import type { Renderer } from './passes'
import { drawFall } from './effects/revive'
import { seatColor } from './splotch'
import { type Game, type GameEvent, type Actor } from './model'
import { family as footprintFamily } from './footprint'
import { FROST, isIcy, rainfall } from './weather'
import { ground } from './collision'
import { layout } from './terrain'
import { isBoss } from './enemies'
import { tags } from './couch'
import type { Footfall } from './footfalls'
import { blow, gust, stillAir } from './gusts'
import { Soles, Tracks } from './tracks'
import { swirl } from './swirl.ts'
import { bulk } from './bulk.ts'
import { blaze } from './blaze.ts'
import { heat } from './heat.ts'
import { closed, type Pages } from './pages.ts'
import {
  colorOf,
  EffectDraw,
  axis,
  path,
  rot,
  up,
  element,
  pale,
  plating,
  saturate,
  tau,
} from './effects/draw'
import { drawActor } from './effects/actors'
import { drawStreams, holdStream, type Stream } from './effects/washes'
import { drawHazard } from './effects/warnings'
import { drawBurst, lifespan, type Burst } from './effects/bursts'
import { drawBosses } from './effects/bosses'
import { drawStations } from './effects/boons'
import { drawSeams } from './effects/seams'
import { clearFieldCache, drawField, pruneFieldCache } from './effects/fields'
import { drawLamps } from './effects/lamps'
import { drawProjectile } from './effects/projectiles'
import { Motes, motes } from './effects/motes'
import { HOT, stuffOf, throwOf, THROWS } from './effects/throws'
import { shown } from './looks'

const rand = Math.random
const sparkHot = ['#fff5df', '#ffc46a', '#f8651a']
// Loose ink is a step duller than the spell that dropped it. Fire leaves soot,
// because a red shape on the floor is a warning.
const night = new T.Color('#2b2350'),
  soot = new T.Color('#8a7487')
const looseInks = new Map<string, T.Color>()
function loose(color: string, spell: Parameters<typeof element>[0]) {
  const burnt = element(spell) === 'flame' || element(spell) === 'meteor'
  const key = burnt ? 'soot' : color
  let c = looseInks.get(key)
  if (!c) looseInks.set(key, (c = burnt ? soot : colorOf(color).clone().lerp(night, 0.3)))
  return c
}
type Spark = {
  x: number
  y: number
  z: number
  u: number
  v: number
  w: number
  life: number
  size: number
  color: string
  dust: boolean
  drop?: boolean
}
const sparkCounts: Partial<Record<GameEvent['kind'], number>> = {
  death: 59,
  hit: 16,
  cast: 19,
  dash: 14,
  dud: 14,
  break: 11,
  crack: 38,
}

export class Effects {
  readonly contacts: Footfall[] = []
  private draw: EffectDraw
  readonly root: T.Group
  readonly mirror: EffectDraw['magic']['mirror']
  readonly emitters: EffectDraw['magic']['emitters']
  readonly lighting: EffectDraw['magic']['lighting']
  private sparks: Spark[] = []
  private bursts: Burst[] = []
  private launches = new Map<number, number>()
  private streams = new Map<string, Stream>()
  private liveProjectiles = new Set<number>()
  // Where the pages of a moving floor were on the last frame.
  private pages?: Pages
  private soles = new Soles()
  private tracks = new Tracks()
  // Only a graphics card that can be asked to move things has these.
  readonly motes?: Motes
  constructor(lights?: T.PointLight[], gpu = false) {
    if (gpu) this.motes = new Motes()
    this.draw = new EffectDraw(lights)
    this.root = this.draw.root
    this.root.add(this.tracks.mesh)
    if (this.motes) this.root.add(this.motes.mesh)
    this.mirror = this.draw.magic.mirror
    this.emitters = this.draw.magic.emitters
    this.lighting = this.draw.magic.lighting
  }
  prepareRehearsal() {
    for (const b of this.draw.all) {
      if (b.count === 0) {
        b.put(0, 0.2, 0, 0.05, 0.05, 0.05, '#ffffff')
        b.flush()
      }
    }
    const m = this.draw.magic
    m.rock(0, 0.2, 0, 0.1, 0)
    m.stamp('surface', 0, 0, 0, 1, pale)
    m.stamp('glow', 0, 0.2, 0, 0.2, pale)
    m.mark('glyph', { x: 0, z: 0, r: 1, spell: 'x' }, 1, pale)
    path[0].set(-0.3, 0.2, 0)
    path[1].set(0.3, 0.2, 0)
    m.strip(path.slice(0, 2), 0.1, pale)
    m.breakers.wave(pale, 0.1, (u, crest) => {
      crest.x = u * 0.1
      crest.z = 0
      crest.y = crest.height = 0.1
      crest.girth = 1
      return 1
    })
    m.surfaces.plume(0, 0.5, 0, 0.4, 0.4, pale, 0.2, 1, 0.5, 1)
    m.surfaces.sheet({ x: 0, z: 0, r: 1, spell: 'x' }, 1, 0.5, pale, 0.2, true, 0.5, 1)
    m.end()
    const step: Footfall = { id: '', x: 0, z: 0, kind: 'step', weight: 1, surface: 'stone' }
    this.tracks.put(step, { vx: 0, vz: 1, scale: 1 }, 0, 'wet', 1)
  }
  reset() {
    this.contacts.length = 0
    this.draw.magic.fields.waves.reset()
    this.sparks.length = 0
    this.bursts.length = 0
    this.draw.age = 0
    this.launches.clear()
    this.streams.clear()
    this.liveProjectiles.clear()
    this.draw.actorById.clear()
    clearFieldCache()
    this.soles.clear()
    this.tracks.reset()
    stillAir()
    swirl.reset()
    this.motes?.reset()
    this.draw.magic.reset()
    for (const b of this.draw.all) {
      b.count = 0
      b.visible = false
    }
    for (const l of this.draw.lights) l.intensity = 0
    this.draw.glows.length = 0
    this.draw.spells.reset()
  }
  // A blow throws the air and some of its own ink outward.
  private burst(e: GameEvent) {
    const power = Math.min(1, e.r * (e.heavy || e.hazard ? 0.34 : 0.2))
    const { x, z } = this.pages ? closed(this.pages, e) : e
    swirl.push(x, z, 0.6 + 0.5 * e.r, e.dx * 3, e.dz * 3, {
      strength: 0.9,
      out: 5 + 6 * power,
      ink: 0.6 + 0.4 * power,
      color: loose(e.color, e.spell),
    })
  }
  event(e: GameEvent, actors: readonly Actor[], calm = false) {
    // Water lands as ice on a cold stage and breaks up like it.
    if (e.kind === 'impact' && isIcy() && footprintFamily(e.spell) === 'water') e = { ...e, color: FROST }
    const { kind, x, y, z, spell, color, heavy, dx, dz, hazard } = e
    if (!calm) gust(e)
    const impact = kind === 'impact',
      ko = kind === 'death',
      cast = kind === 'cast'
    if (impact && !calm) this.burst(e)
    if (e.small && impact) {
      this.bursts.push({ e, t: 0, life: hazard === 'quake' ? 0.62 : 0.44, slash: false })
      if (this.bursts.length > 100) this.bursts.shift()
      this.draw.light(x, y + 1, z, color, 16)
      return
    }
    if (e.small && kind !== 'recall') {
      // Keep a local splash on each shell without a hero-sized flash or
      // a light, camera impulse and particle shower per member of a rank.
      if (ko && this.tossing) {
        const way = { dx: 0, dz: 0 }
        this.motes!.toss('blot', { out: 2.4, up: 5, along: 0 }, 6, { x, y: y + 0.1, z }, way, color)
      } else if (ko)
        for (let i = 0; i < 5 && this.sparks.length < 1900; i++) {
          const a = rand() * tau
          this.sparks.push({
            x,
            y: y + 0.1,
            z,
            u: Math.cos(a) * 2,
            v: 2 + rand() * 4,
            w: Math.sin(a) * 2,
            size: 0.043,
            life: 0.21 + rand() * 0.2,
            color: i % 2 ? color : '#ff3150',
            dust: false,
          })
        }
      return
    }
    const big = !!hazard || !!heavy
    const back = kind === 'spawn' && !!heavy
    // A blow that lands in a pool rocks it.
    const { fields } = this.draw.magic
    if (impact && fields.surfaceAt(x, z) === 'water') fields.disturb(x, z, big ? 4 : 1.6)
    const family = element(spell)
    const fire = family === 'meteor' || family === 'flame'
    let actor: Actor | undefined
    if (cast) {
      for (let i = 0; i < actors.length; i++) {
        if (actors[i].id === e.owner) {
          actor = actors[i]
          break
        }
      }
    }
    const slash = actor?.role === 'warrior' && !(isBoss(actor.kind) && !heavy)
    let life = lifespan[kind]
    if (back) life = 0.8
    const crew = back && e.target ? seatColor({ actors }, e.target) : color
    if (e.shock) life = 0.38
    if (impact && big) life *= 2
    if (slash) life = 0.33
    if (kind === 'beam') life += 0.15 * (e.charge ?? 0)
    if (life) this.bursts.push({ e, t: 0, life, slash })
    if (this.bursts.length > 100) this.bursts.shift()
    if (ko || cast || impact) this.draw.light(x, Math.max(1.6, y), z, color, hazard ? 99 : big ? 47 : 13)
    // Each reaction is followed by its impact. Only that impact contributes
    // sparks and point lights, leaving the mixing cue clear of duplicate flashes.
    if (this.tossing) return this.scatter(e, back ? crew : color)
    const count = back ? 90 : impact ? (hazard ? 72 : big ? 52 : 24) : (sparkCounts[kind] ?? 0)
    for (let i = 0; i < count && this.sparks.length < 1900; i++) {
      const a = rand() * tau
      const speed = (2 + rand() * (impact ? Math.max(6, e.r * 4) : 7)) * (cast ? 0.55 : 1)
      const shard = kind === 'crack' && i % 2 === 0
      const dust = shard || (impact && big && i % 8 === 0) || (kind === 'break' && i % 3 === 0)
      const stone = shard ? plating : i % 3 ? '#68606c' : '#34303a'
      const c = back ? (i % 4 ? crew : pale) : dust ? stone : fire ? sparkHot[i % 3] : i % 3 ? color : pale
      const thrust = cast ? 8 : kind === 'dash' ? -8 : kind === 'hit' ? 6 : 0
      this.sparks.push({
        x,
        y: y + 0.22 + rand() * 0.46,
        z,
        u: Math.sin(a) * speed + thrust * dx,
        v: (cast ? rand() - 0.35 : rand()) * (big ? 12 : 6),
        w: Math.cos(a) * speed + thrust * dz,
        life: (0.18 + rand() * 0.5) * (big ? 1.42 : 0.82),
        size: dust ? 0.06 + rand() * 0.18 : 0.011 + rand() * 0.031,
        color: c,
        dust,
      })
    }
  }
  // Everything drawn into the picture of the light. Motes join it, but a few
  // sparks alone are not worth taking one.
  get bright(): readonly T.Object3D[] {
    return this.motes ? [...this.emitters, this.motes.mesh] : this.emitters
  }
  private get tossing() {
    return !!this.motes && shown(motes)
  }
  // What an event throws off, by the recipes in throws.ts.
  private scatter(e: GameEvent, color: string) {
    const name = throwOf(e)
    if (!name) return
    const m = this.motes!
    // One blow can break a dozen stones. The blow itself matters more.
    if (e.kind === 'break' && m.crowded) return
    const { x, y, z, r, spell, dx, dz } = e
    const recipe = THROWS[name]
    // The bigger the blast, the further everything goes.
    const reach = name === 'blast' || name === 'impact' ? Math.max(1, (r * 4) / recipe.out) : 1
    const force = { ...recipe, out: recipe.out * reach }
    const at = { x, y: y + 0.22, z },
      way = { dx, dz }
    const own = name === 'death' ? 'blot' : stuffOf(element(spell), isIcy())
    const main = recipe.count * recipe.share
    m.toss(own, force, main, at, way, own === 'ember' ? HOT : color)
    m.toss('spark', force, (recipe.count - main) * 0.7, at, way, color)
    m.toss('spark', force, (recipe.count - main) * 0.3, at, way, pale)
    m.toss('chip', force, recipe.chips, at, way, name === 'crack' ? plating : '#8a8290')
  }
  indexActors(g: Game) {
    const byId = this.draw.actorById
    byId.clear()
    for (let i = 0; i < g.actors.length; i++) {
      const a = g.actors[i]
      byId.set(a.id, a)
    }
    return byId
  }
  update(
    dt: number,
    g: Game,
    cam: T.Camera,
    self: string,
    age: number,
    couch: boolean,
    elevation: T.Texture,
    offset: (x: number, z: number) => number,
    high = true,
    staged?: (draw: EffectDraw) => void,
    closeup = 0,
  ) {
    this.draw.high = high
    this.draw.flowers.castShadow = this.draw.grasses.castShadow = high
    this.draw.self = self
    this.draw.couch = couch
    this.draw.age = age
    this.draw.clock += dt
    const t = this.draw.clock,
      m = this.draw.magic
    m.begin(t, cam, elevation)
    m.backdrop.begin(high)
    this.draw.bodied = m.surfaces.body(high && g.fields.length <= 16, dt)
    this.pages = layout(g).pages
    m.fields.update(
      g.fields,
      this.draw.age,
      (x, z, size) => m.stamp('surface', x, 0, z, size, pale),
      this.pages,
    )
    this.draw.dim(dt)
    for (let i = 0; i < this.draw.all.length; i++) this.draw.all[i].count = 0
    for (let i = 0; i < g.actors.length; i++) {
      const a = g.actors[i]
      m.cue(a.id)
      if (a.hp > 0 && g.phase !== 'intro') {
        const tag =
          a.kind === 'player' && (couch || g.mode === 'pvp')
            ? seatColor(g, a.id)
            : a.id === self
              ? tags[0]
              : undefined
        drawActor(this.draw, g, a, tag)
        if (a.kind === 'player') holdStream(this.streams, g, a, t)
      } else drawFall(this.draw, g, a)
    }
    drawStreams(this.draw, this.streams)
    drawSeams(this.draw, g, offset)
    // A boss marks several spots at once, so a new spot is not an old one moved.
    m.cue('boss', 3)
    if (g.phase !== 'intro') drawBosses(this.draw, g)
    m.cue()
    drawStations(this.draw, g)
    drawLamps(this.draw, g)
    staged?.(this.draw)
    for (let i = 0; i < g.hazards.length; i++) {
      m.cue('hazard ' + g.hazards[i].id)
      drawHazard(this.draw, g, g.hazards[i])
    }
    m.cue()
    // Keep the whole blast on one clock. Only the billowing smoke,
    // fire and glare subside as the camera comes close to the fighter.
    let nb = 0
    for (let i = 0; i < this.bursts.length; i++) {
      const b = this.bursts[i]
      b.t += dt
      if (b.t > b.life) continue
      drawBurst(this.draw, b, g, b.e.owner === g.hitStop?.owner ? closeup : 0)
      this.bursts[nb++] = b
    }
    this.bursts.length = nb

    this.updateSparks(g, dt)
    this.motes?.update(dt, elevation)
    blow(dt)
    this.tracks.update(dt)
    this.footfalls(g)
    this.stir(g, dt)
    const live = this.liveProjectiles
    live.clear()
    for (let i = 0; i < g.projectiles.length; i++) live.add(g.projectiles[i].id)
    for (const id of this.launches.keys()) if (!live.has(id)) this.launches.delete(id)
    for (let i = 0; i < g.projectiles.length; i++) {
      const p = g.projectiles[i]
      let started = this.launches.get(p.id)
      if (started === undefined) {
        started = t - dt
        this.launches.set(p.id, started)
      }
      drawProjectile(this.draw, g, p, t - started)
    }
    for (let i = 0; i < g.fields.length; i++) drawField(this.draw, g, g.fields[i])
    pruneFieldCache(g.fields)
    if (m.smoky || m.surfaces.clouds.mesh.count) bulk.update(g)
    else bulk.rest()
    this.lighting.update(this.draw.lights)
    for (let i = 0; i < this.draw.all.length; i++) this.draw.all[i].flush()
    m.end()
  }

  get glows() {
    return this.draw.glows
  }
  get spells() {
    return this.draw.spells
  }
  get lights() {
    return this.draw.lights
  }

  compile(renderer: Renderer) {
    return this.draw.magic.fields.waves.compile(renderer)
  }
  // Run the waves once, so the first pool of a match needs no new program.
  warm(renderer: Renderer, g: Game) {
    this.draw.magic.fields.waves.warm(renderer)
    swirl.warm(renderer, g)
    blaze.warm(renderer)
    bulk.warm(renderer)
    this.motes?.warm(renderer)
  }

  // Move the water on by a frame. Needs the pools of this frame's update.
  flow(renderer: Renderer, dt: number, g: Game, calm: boolean) {
    const { fields } = this.draw.magic
    if (!calm && swirl.due(dt)) this.breeze(g)
    if (calm) heat.rest()
    swirl.update(renderer, dt, g)
    blaze.update(renderer, dt, this.draw.magic.burning)
    bulk.render(renderer)
    fields.waves.update(renderer, dt, fields.flooded)
    this.motes?.run(renderer)
  }

  // Whatever crosses the court stirs the air over it. Spells leave ink there.
  private breeze(g: Game) {
    const { pages } = layout(g)
    const at = (p: Actor | Game['projectiles'][number]) => (pages ? closed(pages, p) : p)
    for (const p of g.projectiles)
      if (p.y < 2.4) {
        const { x, z } = at(p)
        swirl.push(x, z, 0.32 + 0.4 * p.r, p.vx * 0.4, p.vz * 0.4, {
          strength: 0.6,
          ink: p.heavy ? 0.36 : 0.26,
          color: loose(p.color, p.spell),
        })
      }
    for (const a of g.actors) {
      const speed = a.vx * a.vx + a.vz * a.vz
      if (a.hp <= 0 || a.y >= 1 || speed <= 9) continue
      const { x, z } = at(a)
      swirl.push(x, z, 0.55 * a.scale, a.vx * 0.6, a.vz * 0.6)
    }
  }

  // Bodies shove the water as they cross it, and it falls from above on the
  // flooded floor and in the storm.
  private stir(g: Game, dt: number) {
    const { fields } = this.draw.magic
    if (!fields.flooded) return
    for (const a of g.actors)
      if (a.hp > 0 && a.y - ground(g, a) < 0.5 && fields.surfaceAt(a.x, a.z) === 'water')
        fields.wade(a.x, a.z, isBoss(a.kind) ? 1.1 : 0.42, a.vx, a.vz, dt)
    for (const p of g.projectiles)
      if (p.y - ground(g, p) < 1.6 && fields.surfaceAt(p.x, p.z) === 'water')
        fields.wade(p.x, p.z, 0.34, p.vx * 0.4, p.vz * 0.4, dt)
    const rain = rainfall()
    if (!rain) return
    for (const p of g.fields)
      if ((p.kind === 'water' || p.kind === 'storm') && rand() < rain * p.r * p.r * dt) {
        const a = rand() * tau,
          d = p.r * Math.sqrt(rand())
        fields.drop(p.x + d * Math.sin(a), p.z + d * Math.cos(a), 0.14, 0.05)
      }
  }

  private footfalls(g: Game) {
    const fields = this.draw.magic.fields
    for (const a of g.actors)
      if (a.kind === 'player' && a.hp > 0 && a.vy === 0)
        this.soles.wade(a.id, fields.burning(a.x, a.z) ? 'fire' : fields.surfaceAt(a.x, a.z))
    for (const step of this.contacts) {
      const { x, z, kind, weight } = step
      step.surface = fields.surfaceAt(x, z)
      const water = step.surface === 'water'
      const actor = this.draw.actorById.get(step.id)!
      // A print only shows on bare stone.
      const bare = step.surface === 'stone' && !fields.burning(x, z)
      const print = kind !== 'land' && bare && this.soles.step(step.id)
      if (print) this.tracks.put(step, actor, ground(g, step), print.track, print.strength, layout(g).pages)
      const landing = kind === 'land'
      if (water) fields.disturb(x, z, (kind === 'step' ? 0.84 : 1.46) * weight)
      else if (!landing || step.surface !== 'stone') continue

      // The spray fans out behind a moving boot. A hard landing scatters
      // drops or chips on all sides, with space left in the combat batches.
      const floor = ground(g, step)
      const count = (landing ? 13 : kind === 'dash' ? 6 : 4) * weight * (this.draw.high ? 1 : 0.5)
      for (let i = 0; i < count && this.sparks.length < 1600; i++) {
        const angle = rand() * tau
        const speed = (1.7 + 3.2 * rand()) * weight
        this.sparks.push({
          x,
          y: floor + 0.14,
          z,
          u: Math.cos(angle) * speed - (landing ? 0 : actor.vx * 0.14),
          v: (1.8 + 3.4 * rand()) * weight,
          w: Math.sin(angle) * speed - (landing ? 0 : actor.vz * 0.14),
          life: 0.16 + 0.19 * rand(),
          size: (0.026 + 0.039 * rand()) * Math.sqrt(weight),
          color: water ? (i % 2 ? '#deffff' : '#55d9ff') : i % 2 ? '#72687c' : '#332d3c',
          dust: !water,
          drop: water,
        })
      }
    }
  }

  private updateSparks(g: Game, dt: number) {
    const m = this.draw.magic
    const { crest } = layout(g)
    let ns = 0
    for (let i = 0; i < this.sparks.length; i++) {
      const d = this.sparks[i]
      d.life -= dt
      if (d.life <= 0) continue
      d.x += d.u * dt
      d.z += d.w * dt
      d.y += d.v * dt
      d.v -= dt * 21
      if (d.y < crest) {
        const floor = ground(g, d)
        if (d.y < floor) {
          if (!d.dust || d.v > -2.8) continue
          d.v *= -0.48
          d.y = floor
          d.u *= 0.56
          d.w *= 0.56
        }
      }
      const s = d.size * saturate(d.life * 5)
      const speed = axis.set(d.u, d.v, d.w).length()
      const q = rot.setFromUnitVectors(up, axis.divideScalar(speed || 1))
      if (d.drop) this.draw.drops.put(d.x, d.y, d.z, s, s * (1 + speed * 0.18), s, d.color, q)
      else if (d.dust) this.draw.chip.put(d.x, d.y, d.z, s * 0.8, s, s * 0.54, d.color, q)
      else {
        this.draw.star.put(d.x, d.y, d.z, s, s * (1 + speed * 0.58), s, d.color, q)
        if (d.size > 0.034) m.stamp('glow', d.x, d.y, d.z, s * 7, d.color, 0.64)
      }
      this.sparks[ns++] = d
    }
    this.sparks.length = ns
  }
}
