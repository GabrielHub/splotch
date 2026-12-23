// Fins circle the party. Then all of it comes out of the floor at once, over
// the court and under again, and the head rises where it means to fight.
import { ground } from '../collision'
import { hash, path as rope, saturate, tau } from '../effects/draw'
import type { EffectDraw } from '../effects/draw'
import type { Footprint } from '../footprint'
import type { Game } from '../model'
import { layout } from '../terrain'
import { LAND } from './cues'
import { crash, howl, scatter } from './debris'
import { jolt, mix, ramp, span, type Body, type Stage, type Staging } from './stage'

const SURFACE = 2.4,
  DIVE = 3.55,
  RISE = 3.85
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const water = ['#38c6ff', '#e9fbff', '#7fe0ff']

// Its way round the court, and the line it leaps along, picked to miss the
// cover of this layout.
const courses = new WeakMap<object, { round: number; over: number }>()
function course({ game }: Stage) {
  const map = layout(game)
  let found = courses.get(map)
  if (found) return found
  const solid = map.blocks.filter((o) => o.kind !== 'floor' && o.gate === undefined)
  const near = (x: number, z: number) =>
    solid.reduce(
      (sum, o) => sum + Math.max(0, 1.6 + Math.max(o.w, o.d) / 2 - Math.hypot(o.x - x, o.z - z)),
      0,
    )
  const least = (options: number[], cost: (v: number) => number) =>
    options.reduce((best, v) => (cost(v) < cost(best) ? v : best))
  found = {
    round: least([6.4, 6, 5.6, 5.2, 4.8, 4.4, 6.8, 7.2], (r) => {
      let sum = 0
      for (let a = 1.6; a < 5.9; a += 0.15) sum += near(r * Math.sin(a), r * Math.cos(a))
      return sum
    }),
    over: least([-3.6, -3, -2.4, -4.2, -4.8, -1.8], (z) => near(-6.8, z) + near(7, z)),
  }
  courses.set(map, found)
  return found
}

type P = { x: number; y: number; z: number }
// Where the head is at a moment. Each stretch of body passes the same places later.
function path(s: Stage, t: number, out: P) {
  const { boss } = s
  if (t < SURFACE - 0.25) {
    const a = 2.5 + t * 1.5
    const r = course(s).round
    out.x = r * Math.sin(a)
    out.z = r * Math.cos(a)
    out.y = -1.45 - 3.5 * span(t, SURFACE - 0.7, SURFACE - 0.25)
  } else if (t < DIVE + 0.2) {
    const u = ramp(t, SURFACE - 0.1, DIVE)
    out.x = mix(-8.5, 8.5, u)
    out.z = course(s).over + 1.4 * Math.sin(Math.PI * u)
    out.y = -4.5 + 12.4 * Math.sin(Math.PI * u)
  } else {
    // Up through the edge of the court, already facing the party.
    const u = span(t, RISE, LAND),
      settle = Math.sin(Math.PI * ramp(t, LAND - 0.15, LAND + 0.5))
    out.x = boss.x
    out.z = boss.z - boss.dz * 2.5 * (1 - u)
    out.y = boss.y - 6.5 * (1 - u) + 1.3 * settle
  }
}
const here: P = { x: 0, y: 0, z: 0 },
  next: P = { x: 0, y: 0, z: 0 }
function ride(s: Stage, t: number, at: Body) {
  path(s, t, here)
  path(s, t + 0.03, next)
  const dx = next.x - here.x,
    dy = next.y - here.y,
    dz = next.z - here.z
  const flat = Math.hypot(dx, dz)
  at.x = here.x
  at.y = here.y
  at.z = here.z
  if (flat + Math.abs(dy) > 1e-4) {
    if (flat > 1e-3) at.yaw = Math.atan2(dx, dz)
    // It goes under level, so that no end of it is left standing in the floor.
    at.pitch = t < SURFACE - 0.25 ? 0 : -Math.atan2(dy, flat)
  }
}
// Water thrown up in a crown of ropes, with a wave rolling out from under it.
function fountain(fx: EffectDraw, g: Game, x: number, z: number, age: number, size: number, seed = 0) {
  if (age < 0 || age > 1.5) return
  const m = fx.magic
  here.x = x
  here.z = z
  const floor = ground(g, here)
  const n = Math.round(12 * Math.max(1, size))
  for (let i = 0; i < n; i++) {
    const a = (tau * (i + 0.7 * hash(i + seed))) / n,
      lean = i % 3 ? 0.16 + 0.3 * hash(i + seed + 2) : 0.05,
      speed = size * (12.5 - 11 * lean) * (0.8 + 0.3 * hash(i + seed + 4))
    // Every rope is one jet. Its tip left first, its root is still leaving.
    for (let j = 0; j < rope.length; j++) {
      const born = 0.42 * (1 - j / (rope.length - 1))
      const u = Math.max(0, age - born)
      const d = 0.5 * size + speed * lean * u
      rope[j].set(x + Math.sin(a) * d, floor + Math.max(-0.3, speed * u - 11 * u * u), z + Math.cos(a) * d)
    }
    const fade = saturate(age * 9) * (1 - span(age, 0.75, 1.15))
    if (fade > 0)
      m.strip(rope, Math.min(1, size) * (i % 3 ? 0.6 : 1), i % 2 ? water[0] : '#0a8fe6', fade, 'jet', 'wave')
  }
  const f = age / 1.5
  m.breakers.wave(water[0], 1.1 * size, (u, crest) => {
    // The seam is at the back.
    const a = (u + 0.5) * tau,
      r = size * (1.2 + 6.4 * (1 - (1 - f) ** 2))
    crest.x = x + Math.sin(a) * r
    crest.z = z + Math.cos(a) * r
    crest.y = ground(g, crest) + 0.03
    crest.dx = Math.sin(a)
    crest.dz = Math.cos(a)
    crest.girth = 1
    crest.height = size * 1.5 * Math.sin(Math.PI * Math.sqrt(f)) * (0.9 + 0.12 * Math.sin(a * 5 + seed))
    return saturate((1 - f) * 4)
  })
  const beads = { batch: 'drops' as const, colors: water, life: 1.2, stretch: 1.5, seed }
  scatter(fx, g, x, 0.2, z, age, { ...beads, n: 70, out: 4 * size, rise: 14 * size, size: 0.13 })
  scatter(fx, g, x, 0.2, z, age, {
    ...beads,
    n: 50,
    out: 8 * size,
    rise: 7 * size,
    size: 0.1,
    seed: seed + 4,
  })
  shape.x = x
  shape.z = z
  shape.r = 3.4 * size
  m.mark('foam', shape, 0.4 + age * 1.1, '#7fe0ff', 1 - f, age)
}

export const undertow: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      ride(s, t, body)
      // Only the fins along its back show until it jumps.
      body.shown = t > SURFACE - 0.1
      const up = span(t, LAND - 0.3, LAND + 0.1)
      if (t > RISE - 0.1) {
        s.body.yaw = Math.atan2(s.boss.dx, s.boss.dz)
        body.pitch = -0.7 * (1 - up)
      }
      rig.roar = Math.max(
        span(t, 2.45, 2.65) * (1 - span(t, 3.3, 3.5)),
        span(t, LAND, LAND + 0.15) * (1 - span(t, LAND + 0.8, LAND + 1.1)),
      )
      rig.land = 0.4 * jolt(t, LAND, 0.4)
      body.sunk = 1
      s.dark = 0.5 * span(t, 0, 0.5) * (1 - span(t, LAND, LAND + 0.8))
      const about = { x: 0, z: 0 }
      s.film(
        [
          {
            about,
            at: 0,
            eye: [-3, 5.6, 10],
            look: [0, 0.2, 1],
            toEye: [2.5, 3.4, 9.5],
            toLook: [1, 0.3, 0],
          },
          {
            about,
            at: 2.1,
            eye: [1.5, 1.4, 11],
            look: [-5.5, 2, -3],
            toEye: [2, 1.6, 11.4],
            toLook: [2.5, 4.2, -3],
          },
          { at: 3.88, eye: [3.8, 1.6, 12], look: [0, 1.8, 0], toEye: [2.8, 2, 10.6], toLook: [0, 2.9, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
      // Follow the head, through the air as well.
      const chase = t < 2.1 ? 0.5 : 0.85 * (1 - span(t, DIVE - 0.1, 3.88))
      if (t < 3.88) {
        s.look.x += (body.x - s.look.x) * chase
        s.look.y += (Math.max(1, body.y + 1.3 * span(t, SURFACE, SURFACE + 0.3)) - s.look.y) * chase
        s.look.z += (body.z - s.look.z) * chase
      }
    },
    prop(s, coil, i, at) {
      // Closer together at speed, so no daylight shows between them.
      const late = mix(0.105, 0.066, span(s.t, SURFACE - 0.3, SURFACE + 0.1)) * (i + 1)
      ride(s, s.t - late, at)
      at.y -= 0.5 * (1 - span(s.t, SURFACE - 0.7, SURFACE - 0.3))
      // All of it is under before any of it jumps.
      if (s.t - late < SURFACE - 0.1) {
        at.y -= 3 * ramp(s.t, SURFACE - 0.7, SURFACE - 0.35)
        at.shown = s.t < SURFACE - 0.35
      }
      at.sunk = 1
      // The body settles in behind the head.
      const k = span(s.t, LAND - 0.1, LAND + 0.65)
      if (s.t - late < DIVE + 0.2 && s.t < DIVE + 0.6) return
      at.x = coil.x
      at.z = coil.z
      at.yaw = Math.atan2(coil.dx, coil.dz)
      at.pitch = 0
      at.y = coil.y - 4.5 * (1 - k)
    },
    paint(s, fx, g) {
      const { t } = s
      const m = fx.magic
      if (t < SURFACE - 0.3)
        // A bow wave behind every fin.
        for (let i = 0; i < 7; i++) {
          path(s, t - 0.105 * i, here)
          shape.x = here.x
          shape.z = here.z
          shape.r = 1.7 - i * 0.13
          m.mark(
            'foam',
            shape,
            1,
            '#38c6ff',
            0.75 * span(t, 0, 0.3) * (1 - i * 0.08),
            (t * 1.3 + i * 0.13) % 1,
          )
          if (i % 2) continue
          const y = ground(g, here)
          for (let j = 0; j < 3; j++) {
            const f = (t * 2.3 + j / 3 + i * 0.2) % 1,
              a = tau * hash(i + j * 5 + Math.floor(t * 2.3 + j / 3 + i * 0.2))
            fx.drops.put(
              here.x + Math.sin(a) * f,
              y + 2.2 * f * (1 - f),
              here.z + Math.cos(a) * f,
              0.1,
              0.15,
              0.1,
              water[j],
            )
          }
        }
      // Out on one side of the court, in on the other.
      const { over } = course(s)
      fountain(fx, g, -7, over + 0.4, t - SURFACE - 0.08, 1)
      // The next shot is taken from where this one lands.
      if (t < 3.88) fountain(fx, g, 7, over + 0.4, t - DIVE + 0.12, 1.1)
      // Water streams off it while it is in the air.
      if (t > SURFACE && t < DIVE + 0.5)
        for (let i = 0; i < 40; i++) {
          const born = SURFACE + 0.05 + (i % 20) * 0.055
          const age = t - born
          if (age < 0 || age > 0.8) continue
          path(s, born - 0.3 * hash(i), here)
          fx.drops.put(
            here.x + (hash(i + 3) - 0.5) * 2,
            here.y - 9 * age * age,
            here.z + (hash(i + 5) - 0.5) * 2,
            0.07,
            0.17,
            0.07,
            water[i % 3],
          )
        }
      fountain(fx, g, s.boss.x, s.boss.z, t - LAND + 0.25, 1)
      howl(fx, s.body.x, s.body.y + 1.6, s.body.z + 2, s.boss.dx, s.boss.dz, t - LAND - 0.12, '#7dfff0')
    },
  },
  // It stands up on its own fountain, runs out of water and falls back into it.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const up = span(t, 0.1, 0.9),
        drop = ramp(t, 1.55, 1.95) ** 2
      body.y += 4.4 * up * (1 - drop) - 5.5 * drop
      body.pitch = -1.05 * up + 2.1 * span(t, 1.45, 1.9)
      body.roll = 0.22 * Math.sin(t * 9) * up * (1 - span(t, 1.2, 1.5))
      body.shown = t < 2.05
      body.sunk = span(t, 1.5, 1.6)
      rig.roar = 1 - span(t, 1.1, 1.5)
      rig.lamp = 1 - span(t, 1, 1.6)
      s.dark = 0.35 * up * (1 - span(t, 2, 2.6))
      s.film(
        [
          { at: 0, eye: [5.4, 2.6, 12.5], look: [0, 2.8, 0], toEye: [4.8, 1.8, 13], toLook: [0, 5, 0] },
          { at: 1.5, eye: [4.8, 1.8, 13], look: [0, 5, 0], toEye: [5, 3, 12.5], toLook: [0, 1.6, 0] },
        ],
        [2.5, 3.18],
      )
    },
    prop(s, _coil, i, at) {
      // What is left of the body bursts from the tail up.
      const at0 = 0.25 + 0.16 * (s.props.length - i)
      at.tall = at.wide = 1 + 0.35 * span(s.t, at0 - 0.15, at0)
      at.shown = s.t < at0
    },
    paint(s, fx, g) {
      const { t, boss } = s
      for (const [i, c] of s.props.entries())
        fountain(fx, g, c.x, c.z, t - 0.25 - 0.16 * (s.props.length - i), 0.55, i)
      // The column that holds it up.
      const force = span(t, 0.12, 0.5) * (1 - span(t, 1.5, 1.8))
      if (force > 0) {
        const top = s.body.y + 0.35
        for (let i = 0; i < 17; i++) {
          // Four carry it. The rest spill over and fall away around them.
          const spill = i > 3,
            a = (i * tau) / (spill ? 13 : 4) + t * (spill ? 0.8 : 5)
          for (let j = 0; j < rope.length; j++) {
            const u = j / (rope.length - 1)
            const twist = a + u * (spill ? 0.6 : 2.6),
              far = 1.5 + 1.8 * hash(i),
              d = spill ? 0.7 + far * u * u + 0.2 * Math.sin(t * 19 - u * 11 + i * 2) * u : 0.7 - 0.25 * u
            const h = spill ? top * (0.6 + 0.35 * hash(i + 2) + 0.4 * u - 1.4 * u * u) : top * u
            rope[j].set(boss.x + Math.sin(twist) * d, Math.max(0.05, h), boss.z + Math.cos(twist) * d)
          }
          fx.magic.strip(
            rope,
            spill ? 0.35 + 0.35 * hash(i + 5) : 1.5,
            i % 2 ? water[0] : '#0a8fe6',
            force,
            'jet',
            'wave',
          )
        }
        shape.x = boss.x
        shape.z = boss.z
        shape.r = 4.4
        fx.magic.mark('foam', shape, 1, '#7fe0ff', force, (t * 1.6) % 1)
        for (let i = 0; i < 60; i++) {
          const f = (t * 1.9 + hash(i)) % 1,
            a = i * 2.4,
            d = 0.8 + 2.4 * f
          fx.drops.put(
            boss.x + Math.sin(a) * d,
            Math.max(0.1, top * (0.8 + 0.6 * f - 1.4 * f * f)),
            boss.z + Math.cos(a) * d,
            0.07,
            0.13,
            0.07,
            water[i % 3],
          )
        }
      }
      fountain(fx, g, boss.x, boss.z, t - 1.92, 1.5)
      crash(fx, g, boss.x, boss.z, t - 1.95, 4.2, '#7fe0ff')
      // It keeps running outward after the rest has gone quiet.
      for (let i = 0; i < 3; i++) {
        const f = (t - 2.1 - i * 0.3) / 1.1
        if (f <= 0 || f >= 1) continue
        shape.x = boss.x
        shape.z = boss.z
        shape.r = 9
        fx.magic.mark('foam', shape, f, '#7fe0ff', 0.7 * (1 - f), f)
      }
    },
  },
}
