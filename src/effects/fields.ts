import { type Actor, type Game, type Field } from '../model'
import { Quaternion } from 'three'
import { fireHeat } from '../alchemy'
import { ground } from '../collision'
import { draught } from '../gusts'
import { heat as hotAir } from '../heat.ts'
import { type Habit, habitAt, PLAIN } from '../biomes.ts'
import { covers, outline, REACH } from '../footprint'
import { isIcy } from '../weather'
import { type EffectDraw, axis, up, rot, hash, saturate, tau, element, pale } from './draw'

type FrostEmitter = { a: number; dx: number; dz: number; size: number }
type SteamEmitter = { px: number; pz: number }
type PlantEmitter = {
  px: number
  pz: number
  a: number
  bud: number
  delay: number
  flower: boolean
  habit: Habit
  bendX: number
  bendZ: number
  last: number
}
type MainEmitter = { px: number; pz: number; a: number; hBase: number }
type FieldCache = {
  high: boolean
  x: number
  z: number
  r: number
  kind: Field['kind']
  spell: Field['spell']
  page?: number
  frost?: FrostEmitter[]
  steam?: SteamEmitter[]
  plants?: PlantEmitter[]
  main?: MainEmitter[]
}

const fieldCache = new Map<number, FieldCache>()
const liveFieldIds = new Set<number>()
const nearActors: Actor[] = []
const pt = { x: 0, z: 0 },
  air = { x: 0, z: 0 }
const lean = new Quaternion()

export function clearFieldCache() {
  fieldCache.clear()
  liveFieldIds.clear()
}

export function pruneFieldCache(fields: readonly Field[]) {
  if (fieldCache.size === 0) return
  liveFieldIds.clear()
  for (let i = 0; i < fields.length; i++) liveFieldIds.add(fields[i].id)
  for (const id of fieldCache.keys()) if (!liveFieldIds.has(id)) fieldCache.delete(id)
}

function emittersFor(g: Game, p: Field, high: boolean): FieldCache {
  let cached = fieldCache.get(p.id)
  const page = p.raft?.page
  if (
    cached &&
    cached.high === high &&
    cached.r === p.r &&
    cached.kind === p.kind &&
    cached.spell === p.spell &&
    cached.page === page
  ) {
    const dx = p.x - cached.x,
      dz = p.z - cached.z
    if (dx || dz) {
      // A page carries everything that grows or burns on it.
      for (const list of [cached.steam, cached.plants, cached.main])
        for (const e of list ?? []) {
          e.px += dx
          e.pz += dz
        }
      cached.x = p.x
      cached.z = p.z
    }
    return cached
  }
  const { x, z, r, id, kind, spell } = p
  cached = { high, x, z, r, kind, spell, page }
  if (element(spell) === 'frost' || (kind === 'water' && isIcy())) {
    const n = high ? 6 : 3
    const frost: FrostEmitter[] = []
    for (let i = 0; i < n; i++) {
      const a = id + i * 2.4
      const d = r * outline(p, a) * (0.35 + 0.54 * hash(id + i))
      frost.push({ a, dx: Math.sin(a) * d, dz: Math.cos(a) * d, size: 0.11 + 0.085 * hash(id - i) })
    }
    cached.frost = frost
  }
  if (kind === 'steam') {
    const steam: SteamEmitter[] = []
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4 + id
      const d = r * outline(p, a) * Math.sqrt(hash(id - i)) * 0.69
      steam.push({ px: x + Math.sin(a) * d, pz: z + Math.cos(a) * d })
    }
    cached.steam = steam
  } else if (kind !== 'water' && kind !== 'storm') {
    if (kind === 'growth' || (kind === 'heal' && element(spell) === 'vine')) {
      const count = Math.min(high ? 33 : 16, Math.ceil(r * r * 2.1))
      const plants: PlantEmitter[] = []
      for (let i = 0; i < count; i++) {
        const a = i * 2.4 + id
        const d = r * outline(p, a) * Math.sqrt((i + 0.45) / count) * 0.93
        const bud = hash(id * 3 + i)
        const [px, pz] = [x + d * Math.sin(a), z + d * Math.cos(a)]
        const habit = habitAt(g, { x: px, z: pz })
        const usual = i % 5 === 0 || (spell === 'aaaa' && i % 3 === 0)
        const blooms = hash(id * 5 + i) < habit.flowers * (spell === 'aaaa' ? 2.3 : 1)
        plants.push({
          bendX: 0,
          bendZ: 0,
          last: 0,
          px,
          pz,
          a,
          bud,
          habit,
          delay: (0.18 * d) / r + 0.1 * bud,
          flower: habit === PLAIN ? usual : blooms,
        })
      }
      cached.plants = plants
    }
    const fire = kind === 'fire'
    const count = fire ? 7 : kind === 'growth' ? 4 : 10
    const main: MainEmitter[] = []
    const fireCap = Math.min(0.81, r * 0.33)
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + id
      const d = r * outline(p, a) * Math.sqrt((i + 0.5) / count)
      main.push({
        px: x + Math.sin(a) * d,
        pz: z + Math.cos(a) * d,
        a,
        hBase: fire ? fireCap * (0.58 + 0.51 * hash(id + i * 7)) : 0,
      })
    }
    cached.main = main
  }
  if (page !== undefined) {
    // Nothing grows on the air beyond the edge of its page.
    const on = (px: number, pz: number) => covers(p, { x: px, z: pz })
    cached.frost = cached.frost?.filter((e) => on(x + e.dx, z + e.dz))
    cached.plants = cached.plants?.filter((e) => on(e.px, e.pz))
    cached.main = cached.main?.filter((e) => on(e.px, e.pz))
  }
  fieldCache.set(id, cached)
  return cached
}

// Broadphase live actors once per field; actors farther than sqrt(1.39) from
// the field's outer edge never affect actorClearance.
function gatherNearActors(g: Game, x: number, z: number, r: number) {
  nearActors.length = 0
  const maxR = r * REACH.max + 1.2
  const maxR2 = maxR * maxR
  for (let i = 0; i < g.actors.length; i++) {
    const actor = g.actors[i]
    if (actor.hp <= 0) continue
    const dx = actor.x - x
    const dz = actor.z - z
    if (dx * dx + dz * dz < maxR2) nearActors.push(actor)
  }
}

// Ease down nearby detail without changing the footprint of an active spell.
function actorClearance(x: number, z: number, plant?: PlantEmitter, clock = 0) {
  const n = nearActors.length
  let value = 1
  let pushX = 0,
    pushZ = 0
  for (let i = 0; i < n; i++) {
    const actor = nearActors[i]
    const dx = x - actor.x
    const dz = z - actor.z
    const dist2 = dx * dx + dz * dz
    if (dist2 < 1.39) {
      const v = 0.14 + 0.86 * saturate((dist2 - 0.24) / 1.15)
      if (v >= value) continue
      value = v
      if (plant) {
        // Part around a boot, trailing a little in the direction of travel.
        pushX = (0.034 * actor.vx - 1.4 * dx) * (1 - v)
        pushZ = (0.034 * actor.vz - 1.4 * dz) * (1 - v)
      }
    }
  }
  if (plant) {
    const blend = 1 - Math.exp((plant.last - clock) * (value < 1 ? 22 : 8))
    plant.last = clock
    plant.bendX += (pushX - plant.bendX) * blend
    plant.bendZ += (pushZ - plant.bendZ) * blend
  }
  return value
}

// Only live simulation fields animate. Death pigment and retired
// splashes must never look like a hazard or a usable healing pool.
export function drawField(fx: EffectDraw, g: Game, p: Field) {
  const { x, z, r, id, kind, color: c } = p
  const elapsed = p.duration - p.life + fx.age
  const m = fx.magic,
    fade = saturate((p.life - fx.age) * 3.1),
    age = saturate(elapsed / p.duration)
  const floor = ground(g, p)
  const cached = emittersFor(g, p, fx.high)
  if (cached.frost) {
    const frost = cached.frost
    for (let i = 0; i < frost.length; i++) {
      const e = frost[i]
      const u = (elapsed * 0.73 + i * 0.381) % 1
      m.stamp(
        'snow',
        x + e.dx + 0.22 * Math.sin(e.a + u * 5),
        floor + 0.21 + (1 - u) * 1.12,
        z + e.dz,
        e.size,
        pale,
        fade * 0.84 * Math.sin(Math.PI * u),
        u,
        id + i,
        e.a + u * 2,
      )
    }
  }
  if (kind === 'water' || kind === 'storm') {
    if (kind === 'storm') {
      const now = Math.floor(elapsed * 6)
      const theta = hash(id + now) * tau
      const reach = r * outline(p, theta)
      m.mark('seams', p, 1.17, c, 0.6 * fade, age, id)
      // The restrike travels with the bolt, including its reflection.
      const pulse = 1 - (elapsed * 6 - now)
      const dx = reach * Math.sin(theta)
      const dz = reach * Math.cos(theta)
      fx.light(x + 0.48 * dx, floor + 0.85, z + 0.48 * dz, '#af83ff', 8 * pulse * pulse * fade)
      fx.bolt(x, floor + 0.19, z, dx, 0.22, dz, '#af83ff', id, 0.58 * fade)
    }
    return
  }
  if (kind === 'steam') {
    const steam = cached.steam!
    for (let i = 0; i < steam.length; i++) {
      const t = (elapsed * 0.76 + i / 6) % 1
      const e = steam[i]
      m.stamp(
        'smoke',
        e.px,
        floor + 0.23 + t * r * 0.57,
        e.pz,
        r * (0.34 + 0.22 * t),
        '#dee5ff',
        fade * Math.sin(t * Math.PI) * 0.61,
        t,
        id + i,
      )
    }
    return
  }
  const fire = kind === 'fire'
  const heat = fire ? fireHeat(p.life - fx.age) : 1
  if (cached.plants || fire) gatherNearActors(g, x, z, r)
  if (cached.plants) {
    const plants = cached.plants
    for (let i = 0; i < plants.length; i++) {
      const e = plants[i]
      const sprout = saturate((elapsed - e.delay) * 5) * fade
      const clearance = actorClearance(e.px, e.pz, e, fx.clock)
      const size = (0.41 + 0.52 * e.bud) * sprout * (0.7 + 0.3 * clearance)
      if (size < 0.01) continue
      // Bend from the root into the same breeze as the mist. Nearby
      // feet still flatten the tufts, including their moving shadows.
      const sway = Math.sin(fx.clock * 2.9 + e.px - e.pz) * 0.14
      const plant = e.flower ? fx.flowers : fx.grasses
      draught(e.px, e.pz, air)
      lean.setFromUnitVectors(
        up,
        axis.set(e.bendX + sway + 3.6 * air.x, 1, e.bendZ - sway * 0.6 + 3.6 * air.z).normalize(),
      )
      pt.x = e.px
      pt.z = e.pz
      plant.put(
        e.px,
        ground(g, pt) + 0.11,
        e.pz,
        size * e.habit.wide,
        size * e.habit.tall * (0.8 + 0.48 * sprout) * clearance,
        size * e.habit.wide,
        kind === 'heal' ? '#beffff' : e.habit.tint,
        rot.setFromAxisAngle(up, e.a).premultiply(lean),
      )
    }
  }
  const main = cached.main!
  const rate = fire ? 1.08 : 0.73
  const sizeCap = fade * Math.min(0.068, r * 0.034) * heat
  const sqrtHeat = fire ? Math.sqrt(heat) : 1
  const detail = fire && fx.bodied
  for (let i = 0; i < main.length; i++) {
    const e = main[i]
    // The emitters spiral out from the point of impact. Let the advancing
    // ground fire reach each one before its flame stands up.
    const rise = fire ? saturate((elapsed - i * 0.024) / 0.15) : 1
    if (!rise) continue
    const f = (elapsed * rate + i * 0.31) % 1
    const s = Math.sin(Math.PI * f) * sizeCap * rise
    pt.x = e.px
    pt.z = e.pz
    const base = ground(g, pt) + 0.09
    const y = base + f * 0.77
    if (kind === 'heal' && i % 2) {
      fx.line(e.px - 0.14, y, e.pz, 0.28, 0, 0, s * 0.64, pale)
      fx.line(e.px, y, e.pz - 0.11, 0, 0.1, 0.22, s * 0.64, pale)
    } else {
      fx.star.put(
        e.px,
        y,
        e.pz,
        s * (fire ? 0.33 : 0.62),
        s * (fire ? 1.42 : 1.62),
        s * (fire ? 0.33 : 0.62),
        fire ? '#ffc445' : '#bbff92',
      )
    }
    if (fire) {
      const h = e.hBase * (1 + 0.09 * Math.sin(elapsed * 7 + i)) * sqrtHeat * rise
      const clearance = actorClearance(e.px, e.pz)
      const flame = fade * clearance
      m.stamp('ember', e.px, base + h * 0.44, e.pz, h * 1.29, c, flame * 0.82, f, id + i * 0.13)
      // Reserve the shared sprite budget for gameplay cues in crowded fights.
      if (detail) {
        // Emit volumetric plumes on 4 of the 7 spiral emitters with slightly wider radius to keep volume while reducing overdraw.
        if ((i & 1) === 0)
          m.surfaces.plume(
            e.px,
            base + h * 0.83,
            e.pz,
            h * 1.32,
            h * 1.82,
            c,
            elapsed,
            2,
            flame * 0.92,
            id + i,
          )
        const drift = f * f * 0.34
        const spark = fade * Math.sin(f * Math.PI)
        m.stamp(
          'glow',
          e.px + drift,
          base + 0.26 + f * 1.28,
          e.pz + drift * Math.sin(e.a),
          0.095 * h,
          '#ff8827',
          spark,
        )
      }
      if (detail && i % 3 === 0)
        m.stamp(
          'smoke',
          e.px + f * 0.36,
          base + 0.4 + f * 1.24,
          e.pz,
          h * (0.57 + f * 0.85),
          '#554452',
          flame * 0.42 * Math.sin(f * Math.PI),
          0.5 + 0.5 * f,
          id + i,
        )
    } else if (kind === 'heal') {
      m.stamp('glow', e.px, y, e.pz, s * 5, '#aaffde', 0.48, f, id + i * 0.13)
    } else {
      rot.setFromUnitVectors(up, axis.set(Math.sin(e.a + f * 5), 0.56, Math.cos(e.a + f * 5)).normalize())
      fx.crystal.put(e.px, y, e.pz, s * 1.16, s * 2.87, s * 0.46, c, rot)
    }
  }
  if (fire) hotAir.over(x, z, r, fade * heat * saturate(elapsed * 2.5))
  if (fire) fx.light(x, floor + 1.28, z, '#ff7727', (15 + 3 * Math.sin(elapsed * 17 + id)) * fade * heat)
}
