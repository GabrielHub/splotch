import { type Game, type Field } from '../model'
import { fireHeat } from '../alchemy'
import { ground } from '../collision'
import { outline } from '../footprint'
import { type EffectDraw, axis, up, rot, hash, saturate, tau, element, pale } from './draw'

// Ease down nearby detail without changing the footprint of an active spell.
function actorClearance(g: Game, x: number, z: number) {
  let value = 1
  for (const actor of g.actors) {
    if (actor.hp <= 0) continue
    const dist2 = (x - actor.x) ** 2 + (z - actor.z) ** 2
    value = Math.min(value, 0.14 + 0.86 * saturate((dist2 - 0.24) / 1.15))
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
  if (element(p.spell) === 'frost') {
    for (let i = 0; i < (fx.high ? 6 : 3); i++) {
      const u = (elapsed * 0.73 + i * 0.381) % 1,
        a = id + i * 2.4
      const d = r * outline(p, a) * (0.35 + 0.54 * hash(id + i))
      m.stamp(
        'snow',
        x + Math.sin(a) * d + 0.22 * Math.sin(a + u * 5),
        floor + 0.21 + (1 - u) * 1.12,
        z + Math.cos(a) * d,
        0.11 + 0.085 * hash(id - i),
        pale,
        fade * 0.84 * Math.sin(Math.PI * u),
        u,
        id + i,
        a + u * 2,
      )
    }
  }
  if (kind === 'water' || kind === 'storm') {
    if (kind === 'storm') {
      const now = Math.floor(elapsed * 6)
      const theta = hash(id + now) * tau
      const reach = r * outline(p, theta)
      m.mark('seams', p, 1.17, c, 0.6 * fade, age, id)
      fx.bolt(
        x,
        floor + 0.19,
        z,
        reach * Math.sin(theta),
        0.22,
        reach * Math.cos(theta),
        '#af83ff',
        id,
        0.58 * fade,
      )
    }
    return
  }
  if (kind === 'steam') {
    for (let i = 0; i < 6; i++) {
      const t = (elapsed * 0.76 + i / 6) % 1,
        a = i * 2.4 + id,
        d = r * outline(p, a) * Math.sqrt(hash(id - i)) * 0.69
      m.stamp(
        'smoke',
        x + Math.sin(a) * d,
        floor + 0.23 + t * r * 0.57,
        z + Math.cos(a) * d,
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
  if (kind === 'growth' || (kind === 'heal' && element(p.spell) === 'vine')) {
    const count = Math.min(fx.high ? 33 : 16, Math.ceil(r * r * 2.1))
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + id,
        d = r * outline(p, a) * Math.sqrt((i + 0.45) / count) * 0.93
      const px = x + d * Math.sin(a),
        pz = z + d * Math.cos(a)
      const bud = hash(id * 3 + i)
      const sprout = saturate((elapsed - (0.18 * d) / r - 0.1 * bud) * 5) * fade
      const clearance = actorClearance(g, px, pz)
      const size = (0.41 + 0.52 * bud) * sprout * (0.7 + 0.3 * clearance)
      if (size < 0.01) continue
      const flower = i % 5 === 0 || (p.spell === 'aaaa' && i % 3 === 0)
      const sway = Math.sin(fx.clock * 2.9 + px + pz) * 0.14
      const plant = flower ? fx.flowers : fx.grasses
      plant.put(
        px,
        ground(g, { x: px, z: pz }) + 0.11,
        pz,
        size,
        size * (0.8 + 0.48 * sprout + sway) * clearance,
        size,
        kind === 'heal' ? '#beffff' : '#ffffff',
        rot.setFromAxisAngle(up, a + sway),
      )
    }
  }
  const count = fire ? 7 : kind === 'growth' ? 4 : 10
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + id,
      d = r * outline(p, a) * Math.sqrt((i + 0.5) / count)
    const f = (elapsed * (fire ? 1.08 : 0.73) + i * 0.31) % 1
    const s = Math.sin(Math.PI * f) * fade * Math.min(0.068, r * 0.034) * heat
    const px = x + Math.sin(a) * d,
      pz = z + Math.cos(a) * d
    const y = ground(g, { x: px, z: pz }) + 0.09 + f * 0.77
    if (kind === 'heal' && i % 2) {
      fx.line(px - 0.14, y, pz, 0.28, 0, 0, s * 0.64, pale)
      fx.line(px, y, pz - 0.11, 0, 0.1, 0.22, s * 0.64, pale)
    } else {
      fx.star.put(
        px,
        y,
        pz,
        s * (fire ? 0.33 : 0.62),
        s * (fire ? 1.42 : 1.62),
        s * (fire ? 0.33 : 0.62),
        fire ? '#ffc445' : '#bbff92',
      )
    }
    if (fire) {
      const h =
        Math.min(0.81, r * 0.33) *
        (0.58 + 0.51 * hash(id + i * 7)) *
        (1 + 0.09 * Math.sin(elapsed * 7 + i)) *
        Math.sqrt(heat)
      const base = y - f * 0.77
      const clearance = actorClearance(g, px, pz)
      const flame = fade * clearance
      m.stamp('ember', px, base + h * 0.44, pz, h * 1.29, c, flame * 0.82, f, id + i * 0.13)
      // Reserve the shared sprite budget for gameplay cues in crowded fights.
      const detail = fx.high && g.fields.length <= 16
      if (detail) {
        m.surfaces.plume(px, base + h * 0.83, pz, h * 1.12, h * 1.75, c, elapsed, 2, flame * 0.92, id + i)
        const drift = f * f * 0.34
        const spark = fade * Math.sin(f * Math.PI)
        m.stamp(
          'glow',
          px + drift,
          base + 0.26 + f * 1.28,
          pz + drift * Math.sin(a),
          0.095 * h,
          '#ff8827',
          spark,
        )
      }
      if (detail && i % 3 === 0)
        m.stamp(
          'smoke',
          px + f * 0.36,
          base + 0.4 + f * 1.24,
          pz,
          h * (0.57 + f * 0.85),
          '#554452',
          flame * 0.42 * Math.sin(f * Math.PI),
          0.5 + 0.5 * f,
          id + i,
        )
    } else if (kind === 'heal') {
      m.stamp('glow', px, y, pz, s * 5, '#aaffde', 0.48, f, id + i * 0.13)
    } else {
      rot.setFromUnitVectors(up, axis.set(Math.sin(a + f * 5), 0.56, Math.cos(a + f * 5)).normalize())
      fx.crystal.put(px, y, pz, s * 1.16, s * 2.87, s * 0.46, c, rot)
    }
  }
  if (fire) fx.light(x, floor + 1.28, z, '#ff7727', (15 + 3 * Math.sin(elapsed * 17 + id)) * fade * heat)
}
