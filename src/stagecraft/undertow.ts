// Fins circle the party. Then all of it comes out of the floor at once, over
// the court and under again, and the head rises where it means to fight.
import { ground } from '../collision'
import { hash, tau } from '../effects/draw'
import type { EffectDraw } from '../effects/draw'
import type { Footprint } from '../footprint'
import type { Game } from '../model'
import { LAND } from './cues'
import { crash, howl, scatter } from './debris'
import { jolt, mix, ramp, span, type Body, type Stage, type Staging } from './stage'

const SURFACE = 2.4,
  DIVE = 3.55,
  RISE = 3.85
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const water = ['#38c6ff', '#e9fbff', '#7fe0ff']

type P = { x: number; y: number; z: number }
// Where the head is at a moment. Each stretch of body passes the same places later.
function path(s: Stage, t: number, out: P) {
  const { boss } = s
  if (t < SURFACE - 0.25) {
    const a = 2.5 + t * 1.5
    out.x = 6.4 * Math.sin(a)
    out.z = 6.4 * Math.cos(a)
    out.y = -1.45 - 3.5 * span(t, SURFACE - 0.7, SURFACE - 0.25)
  } else if (t < DIVE + 0.2) {
    const u = ramp(t, SURFACE - 0.1, DIVE)
    out.x = mix(-8.5, 8.5, u)
    out.z = -3.6 + 1.4 * Math.sin(Math.PI * u)
    out.y = -4.5 + 12.4 * Math.sin(Math.PI * u)
  } else {
    // Up through the edge of the court, already facing the party.
    const u = span(t, RISE, LAND),
      settle = Math.sin(Math.PI * ramp(t, LAND - 0.15, LAND + 0.5))
    out.x = boss.x
    out.z = boss.z - boss.dz * 2.5 * (1 - u)
    out.y = boss.y - 6.5 * (1 - u) + 2.2 * settle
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
    at.pitch = -Math.atan2(dy, flat)
  }
}
function fountain(fx: EffectDraw, g: Game, x: number, z: number, age: number, size: number) {
  if (age < 0) return
  const throwIt = { batch: 'drops' as const, colors: water, life: 1.25 }
  scatter(fx, g, x, 0.2, z, age, {
    ...throwIt,
    n: 90,
    out: 3.4 * size,
    rise: 13 * size,
    size: 0.3,
    stretch: 1.6,
  })
  scatter(fx, g, x, 0.2, z, age, { ...throwIt, n: 60, out: 7 * size, rise: 6 * size, size: 0.24, seed: 4 })
  if (age > 1.2) return
  shape.x = x
  shape.z = z
  shape.r = 3.4 * size
  fx.magic.mark('foam', shape, 0.4 + age * 1.1, '#7fe0ff', 1 - age / 1.2, age)
  fx.magic.surfaces.sheet(
    shape,
    0.5 + age,
    2.4 * Math.sin(Math.PI * Math.sqrt(age / 1.2)),
    water[0],
    age / 1.2,
    true,
    1 - age / 1.2,
    5,
  )
}

export const undertow: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      ride(s, t, body)
      // Only the crest shows until it jumps.
      body.y -= 1.3 * (1 - span(t, SURFACE - 0.7, SURFACE - 0.3))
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
            eye: [1.5, 1.5, 7.5],
            look: [-5.5, 2, -3],
            toEye: [2, 1.7, 7.8],
            toLook: [2.5, 4.2, -3],
          },
          { at: 3.88, eye: [3, 1.6, 9.5], look: [0, 1.4, 0], toEye: [2, 2, 8], toLook: [0, 2.6, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
      // Follow the head, through the air as well.
      const chase = t < 2.1 ? 0.5 : 0.85 * (1 - span(t, DIVE - 0.1, 3.88))
      if (t < 3.88) {
        s.look.x += (body.x - s.look.x) * chase
        s.look.y += (Math.max(1, body.y) - s.look.y) * chase
        s.look.z += (body.z - s.look.z) * chase
      }
    },
    prop(s, coil, i, at) {
      ride(s, s.t - 0.105 * (i + 1), at)
      // The body settles in behind the head.
      const k = span(s.t, LAND - 0.1, LAND + 0.65)
      if (s.t - 0.105 * (i + 1) < DIVE + 0.2 && s.t < DIVE + 0.6) return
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
      fountain(fx, g, -7, -3.2, t - SURFACE - 0.08, 1)
      // The next shot is taken from where this one lands.
      if (t < 3.88) fountain(fx, g, 7, -3.2, t - DIVE + 0.12, 1.1)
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
            0.13,
            0.26,
            0.13,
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
      body.y += 4.4 * up * (1 - drop) - 1.2 * drop
      body.pitch = -1.05 * up + 2.1 * span(t, 1.45, 1.9)
      body.roll = 0.22 * Math.sin(t * 9) * up * (1 - span(t, 1.2, 1.5))
      body.shown = t < 1.97
      rig.roar = 1 - span(t, 1.1, 1.5)
      rig.lamp = 1 - span(t, 1, 1.6)
      s.dark = 0.35 * up * (1 - span(t, 2, 2.6))
      s.film(
        [
          { at: 0, eye: [4.2, 2.6, 8.6], look: [0, 2.4, 0], toEye: [3.4, 1.8, 8], toLook: [0, 4.6, 0] },
          { at: 1.5, eye: [3.4, 1.8, 8], look: [0, 4.6, 0], toEye: [4, 3, 9], toLook: [0, 1.6, 0] },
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
        scatter(fx, g, c.x, 0.8, c.z, t - 0.25 - 0.16 * (s.props.length - i), {
          batch: 'drops',
          n: 26,
          out: 4,
          rise: 8,
          size: 0.3,
          life: 1,
          colors: water,
          seed: i,
        })
      // The column that holds it up.
      if (t > 0.3 && t < 1.7)
        for (let i = 0; i < 70; i++) {
          const f = (t * 1.9 + hash(i)) % 1,
            a = i * 2.4,
            r = 0.5 + 1.5 * f * f
          const h = (s.body.y + 0.6) * Math.sin(Math.PI * Math.min(0.5, f * 0.8)) * (1 - f * f * 0.5)
          fx.drops.put(boss.x + Math.sin(a) * r, h, boss.z + Math.cos(a) * r, 0.22, 0.42, 0.22, water[i % 3])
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
