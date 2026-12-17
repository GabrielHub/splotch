import * as T from 'three'
import type { Game, GameEvent, Actor } from './model'
import { ground } from './collision'
import { tags } from './couch'
import { EffectDraw, axis, rot, up, element, pale, saturate, tau } from './effects/draw'
import { drawActor } from './effects/actors'
import { drawHazard } from './effects/warnings'
import { drawBurst, lifespan, type Burst } from './effects/bursts'
import { drawField } from './effects/fields'
import { drawProjectile } from './effects/projectiles'

const rand = Math.random
const sparkHot = ['#fff5df', '#ffc46a', '#f8651a']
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
}
const sparkCounts: Partial<Record<GameEvent['kind'], number>> = {
  death: 59,
  hit: 16,
  cast: 19,
  dash: 14,
  dud: 14,
  break: 11,
}

export class Effects {
  private draw = new EffectDraw()
  readonly root = this.draw.root
  readonly mirror = this.draw.magic.mirror
  readonly emitters = this.draw.lights
  flash = 0
  private lastTime = -1
  private sparks: Spark[] = []
  private bursts: Burst[] = []
  private launches = new Map<number, number>()
  reset() {
    this.sparks = []
    this.bursts = []
    this.lastTime = -1
    this.draw.age = 0
    this.launches.clear()
    this.draw.magic.reset()
    this.flash = 0
    for (const b of this.draw.all) b.count = 0
    for (const l of this.draw.lights) l.intensity = 0
  }
  event(e: GameEvent, actors: readonly Actor[], self: string) {
    const { kind, x, y, z, spell, color, heavy, dx, dz, hazard } = e
    const impact = kind === 'impact',
      ko = kind === 'death',
      cast = kind === 'cast'
    if (e.small) {
      // Keep a local splash on each shell without a hero-sized flash or
      // a light, camera impulse and particle shower per member of a rank.
      if (ko)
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
    const family = element(spell)
    const fire = family === 'meteor' || family === 'flame'
    const actor = cast ? actors.find((a) => a.id === e.owner) : undefined
    const slash = actor?.role === 'warrior' && !(actor.kind === 'boss' && !heavy)
    let life = lifespan[kind]
    if (e.shock) life = 0.38
    if (impact && big) life *= 2
    if (slash) life = 0.33
    if (kind === 'beam') life += 0.15 * (e.charge ?? 0)
    if (life) this.bursts.push({ e, t: 0, life, slash })
    if (this.bursts.length > 100) this.bursts.shift()
    if (ko || (impact && big) || (kind === 'hit' && e.target === self))
      this.flash = Math.max(this.flash, hazard ? 0.43 : ko ? 0.29 : 0.21)
    if (ko || cast || impact) this.draw.light(x, Math.max(1.6, y), z, color, hazard ? 99 : big ? 47 : 13)
    // Each reaction is followed by its impact. Only that impact contributes
    // sparks and point lights, leaving the mixing cue clear of duplicate flashes.
    const count = impact ? (hazard ? 72 : big ? 52 : 24) : (sparkCounts[kind] ?? 0)
    for (let i = 0; i < count && this.sparks.length < 1900; i++) {
      const a = rand() * tau
      const speed = (2 + rand() * (impact ? Math.max(6, e.r * 4) : 7)) * (cast ? 0.55 : 1)
      const dust = (impact && big && i % 8 === 0) || (kind === 'break' && i % 3 === 0)
      const c = dust ? (i % 3 ? '#68606c' : '#34303a') : fire ? sparkHot[i % 3] : i % 3 ? color : pale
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
  update(
    dt: number,
    g: Game,
    cam: T.Camera,
    self: string,
    online: boolean,
    couch: boolean,
    elevation: T.Texture,
    high = true,
  ) {
    this.draw.high = high
    this.draw.self = self
    this.draw.couch = couch
    this.draw.age = online && g.time === this.lastTime ? Math.min(0.05, this.draw.age + dt) : 0
    this.lastTime = g.time
    this.draw.clock += dt
    const t = this.draw.clock,
      m = this.draw.magic
    m.begin(t, cam, elevation)
    m.fields.update(g.fields, this.draw.age, (x, z, size) => m.stamp('surface', x, 0, z, size, pale))
    this.flash = Math.max(0, this.flash - dt * 1.52)
    for (const l of this.draw.lights) l.intensity *= Math.exp(-dt * 9.8)
    for (const b of this.draw.all) b.count = 0
    for (const a of g.actors)
      if (a.hp > 0) {
        const tag =
          couch && a.kind === 'player' ? tags[Number(a.id.slice(1)) - 1] : a.id === self ? tags[0] : undefined
        drawActor(this.draw, g, a, tag)
      }
    for (const h of g.hazards) drawHazard(this.draw, g, h)
    this.bursts = this.bursts.filter((b) => {
      b.t += dt
      if (b.t > b.life) return false
      drawBurst(this.draw, b, g)
      return true
    })

    this.updateSparks(g, dt)
    for (const id of this.launches.keys())
      if (!g.projectiles.some((p) => p.id === id)) this.launches.delete(id)
    for (const p of g.projectiles) {
      if (!this.launches.has(p.id)) this.launches.set(p.id, t - dt)
      const elapsed = t - this.launches.get(p.id)!

      drawProjectile(this.draw, g, p, elapsed)
    }
    for (const field of g.fields) drawField(this.draw, g, field)
    for (const b of this.draw.all) b.flush()
    m.end()
  }

  private updateSparks(g: Game, dt: number) {
    const m = this.draw.magic
    this.sparks = this.sparks.filter((d) => {
      d.life -= dt
      if (d.life <= 0) return false
      d.x += d.u * dt
      d.z += d.w * dt
      d.y += d.v * dt
      d.v -= dt * 21
      if (d.y < 0 && d.y < ground(g, d)) {
        if (!d.dust || d.v > -2.8) return false
        d.v *= -0.48
        d.y = ground(g, d)
        d.u *= 0.56
        d.w *= 0.56
      }
      const s = d.size * saturate(d.life * 5)
      const speed = axis.set(d.u, d.v, d.w).length()
      const q = rot.setFromUnitVectors(up, axis.normalize())
      if (d.dust) this.draw.chip.put(d.x, d.y, d.z, s * 0.8, s, s * 0.54, d.color, q)
      else {
        this.draw.star.put(d.x, d.y, d.z, s, s * (1 + speed * 0.58), s, d.color, q)
        if (d.size > 0.034) m.stamp('glow', d.x, d.y, d.z, s * 7, d.color, 0.64)
      }
      return true
    })
  }
}
