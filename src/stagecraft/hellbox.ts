// Type rains on the court, then the bin it fell out of. It sits there like any
// old crate until the furnace catches and the legs come out.
import { ground } from '../collision'
import { hash, tau } from '../effects/draw'
import type { EffectDraw } from '../effects/draw'
import type { Game } from '../model'
import { LAND } from './cues'
import { axis, crash, howl, scatter, turn } from './debris'
import { jolt, ramp, span, type Staging } from './stage'

const CRATE = 1.75,
  LIT = 2.55,
  BLAST = 1.65
const lead = ['#858a9c', '#c3c8d8', '#5d6072', '#f1ead9']
const embers = ['#fff0b8', '#ffa04a', '#ff5a12']

// Letters dropped from the top of the tower. Each lands, bounces and lies there.
function rain(
  fx: EffectDraw,
  g: Game,
  x: number,
  z: number,
  t: number,
  n: number,
  from: number,
  over: number,
  size: number,
) {
  for (let i = 0; i < n; i++) {
    const land = from + over * hash(i + size),
      a = i * 2.4,
      d = 1.6 + 8 * Math.sqrt(hash(i + 3))
    const age = t - land
    const s = size * (0.6 + 0.8 * hash(i + 5)) * (1 - span(t, from + over + 1.6, from + over + 2.3))
    if (age < -0.7 || s <= 0) continue
    const px = x + Math.sin(a) * d,
      pz = z + Math.cos(a) * d
    const fall = age < 0 ? -age * 21 : Math.abs(Math.sin(age * 9)) * 0.9 * Math.exp(-age * 5)
    axis.set(hash(i) - 0.5, 0.4, hash(i + 1) - 0.5).normalize()
    turn.setFromAxisAngle(axis, i + Math.min(age, 0.45) * 8)
    fx.type.put(px, ground(g, { x: px, z: pz }) + s * 0.5 + fall, pz, s, s, s * 0.8, lead[i % 4], turn)
  }
}

export const hellbox: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const drop = ramp(t, 1.25, CRATE)
      const stand = [0, 1, 2, 3].map((i) => span(t, 3 + i * 0.24, 3.1 + i * 0.24))
      const up = (stand[0] + stand[1] + stand[2] + stand[3]) / 4
      // Sat flat on its belly, then hoisted a corner at a time.
      body.y += 26 * (1 - drop) * (1 + drop) - 1.32 * (1 - up)
      body.shown = t > 1.1
      const heave = span(t, 3.95, 4.08) * (1 - ramp(t, 4.08, LAND))
      body.y += 1.5 * heave
      body.roll = 0.1 * (stand[0] + stand[2] - stand[1] - stand[3]) * (1 - span(t, 3.8, 4))
      body.pitch = 0.08 * (stand[0] - stand[3]) - 0.16 * heave
      const crate = jolt(t, CRATE, 0.45),
        land = jolt(t, LAND, 0.45)
      body.tall = 1 - 0.18 * crate - 0.2 * land
      body.wide = 1 + 0.1 * crate + 0.12 * land
      rig.fold = 1 - up
      rig.legs = stand.map((k) => 1 - k)
      // It coughs twice before it catches.
      const spark = Math.max(
        jolt(t, LIT, 0.16),
        0.7 * jolt(t, LIT + 0.22, 0.12),
        span(t, LIT + 0.35, LIT + 0.6),
      )
      rig.lamp = spark
      rig.heat = 0.62 * span(t, LIT + 0.35, 3.4) * (1 - span(t, LAND + 0.7, 5.5))
      rig.roar = span(t, LAND + 0.1, LAND + 0.25) * (1 - span(t, LAND + 0.8, 5.3))
      rig.land = Math.max(crate, land)
      s.dark = 0.62 * span(t, 0.2, 1.4) * (1 - span(t, LAND, LAND + 0.7))
      s.film(
        [
          { at: 0, eye: [3.6, 1.5, 11], look: [0, 1.4, 1], toEye: [1.9, 1.2, 8.8], toLook: [0, 2.8, 0] },
          {
            at: CRATE + 0.45,
            eye: [-1.6, 1.7, 7.6],
            look: [0, 1.7, 0],
            toEye: [-1.1, 1.6, 6.2],
            toLook: [0, 1.9, 0],
          },
          { at: 3, eye: [-3, 1.1, 8.4], look: [0, 2, 0], toEye: [-3.4, 1.4, 9.4], toLook: [0, 3.1, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
    },
    paint(s, fx, g) {
      const { t, boss, body } = s
      rain(fx, g, boss.x, boss.z + 3, t, 60, 0.12, 1.4, 0.5)
      rain(fx, g, boss.x, boss.z + 1, t, 14, 0.5, 1, 1.05)
      // Its shadow gets there first.
      const under = span(t, 0.35, CRATE) * (1 - span(t, CRATE, CRATE + 0.1))
      if (under > 0)
        fx.magic.mark(
          'wave',
          { x: boss.x, z: boss.z, r: 1, spell: 'ink' },
          5.6 - 2.4 * under,
          '#0d0814',
          under,
        )
      crash(fx, g, boss.x, boss.z, t - CRATE, 5, '#ffa04a')
      scatter(fx, g, boss.x, 4.2, boss.z, t - CRATE, {
        batch: 'type',
        n: 34,
        out: 5,
        rise: 8,
        size: 0.42,
        life: 1.5,
        colors: lead,
        spread: 1.6,
      })
      // Sparks out of the grate as it catches.
      for (const [i, at] of [LIT, LIT + 0.22, LIT + 0.4].entries())
        scatter(fx, g, boss.x + boss.dx * 2.2, body.y + 2.3, boss.z + boss.dz * 2.2, t - at, {
          batch: 'star',
          n: 26,
          out: 3.4,
          rise: 4,
          size: 0.07,
          life: 0.6,
          colors: embers,
          way: [boss.dx, boss.dz],
          seed: i,
          stretch: 2.4,
        })
      if (s.rig.lamp > 0.1)
        fx.light(
          boss.x + boss.dx * 3,
          body.y + 2.2,
          boss.z + boss.dz * 3,
          '#ff8a2b',
          34 * s.rig.lamp * (1 - s.court),
        )
      crash(fx, g, boss.x, boss.z, t - LAND, 4.8, '#ffa04a')
      const age = t - LAND - 0.18
      howl(fx, boss.x, 3, boss.z, boss.dx, boss.dz, age, '#ffc46a', 1.2)
      scatter(fx, g, boss.x, 5, boss.z, age, {
        batch: 'star',
        n: 70,
        out: 4,
        rise: 14,
        size: 0.1,
        life: 1.1,
        colors: embers,
        stretch: 2.4,
        seed: 9,
      })
    },
  },
  // Too hot. The legs go, the seams go, and then it is all just letters again.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const legs = [0.4, 0.75, 1.1].map((at) => span(t, at, at + 0.12))
      const down = (legs[0] + legs[1] + legs[2]) / 3
      const rage = span(t, 0.2, BLAST)
      body.x += 0.16 * rage * Math.sin(t * 71)
      body.z += 0.12 * rage * Math.sin(t * 83 + 1)
      body.y -= 1.32 * down
      body.roll = 0.17 * (legs[0] - legs[1]) + 0.05 * Math.sin(t * 57) * rage
      body.pitch = 0.12 * (legs[1] - legs[2]) - 0.1 * rage
      const swell = span(t, 1.1, BLAST)
      body.tall = 1 + 0.16 * swell
      body.wide = 1 + 0.16 * swell
      body.shown = t < BLAST
      rig.heat = 0.5 + 0.5 * rage
      rig.fold = down
      rig.legs = [legs[0], legs[1], legs[2], down]
      rig.roar = rage
      rig.flash = 0.8 * swell * swell
      rig.lamp = 1 + rage
      s.dark = 0.6 * span(t, 0.2, 1.4) * (1 - span(t, BLAST, BLAST + 0.12))
      s.film(
        [
          { at: 0, eye: [3.8, 2.4, 9.4], look: [0, 2.6, 0], toEye: [2.6, 1.7, 7.4], toLook: [0, 2.3, 0] },
          { at: BLAST, eye: [3, 1.9, 9], look: [0, 2.6, 0], toEye: [4, 3, 13], toLook: [0, 4, 1] },
        ],
        [2.5, 3.18],
      )
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const m = fx.magic
      const { x, z } = boss
      if (t < BLAST) {
        // Steam from every rivet.
        const rage = span(t, 0.2, BLAST)
        for (let i = 0; i < 12; i++) {
          const f = (t * 2.4 + hash(i)) % 1,
            a = (i * tau) / 12
          m.stamp(
            'smoke',
            x + Math.sin(a) * (2 + 3 * f),
            2.4 + 2.4 * f * hash(i + 4),
            z + Math.cos(a) * (1.7 + 3 * f),
            0.6 + 1.7 * f,
            '#fff0e0',
            0.8 * rage * (1 - f),
            f,
            i,
          )
        }
        fx.light(x, 2.6, z + 2.6, '#ff7a2b', 20 + 70 * rage)
        return
      }
      const age = t - BLAST
      if (age < 0.5) {
        const k = 1 - age / 0.5
        m.stamp('flash', x, 3, z, 17 * k + 4, '#fff6dc', k, age, 2, 0.3)
        m.stamp('flash', x, 3, z, 15 * k + 4, '#ffa04a', k, age, 5, -0.7)
        m.stamp('glow', x, 2.6, z, 7 * (1 + age), '#ff7a2b', k)
        fx.light(x, 3, z, '#ffb05a', 130 * k)
      }
      crash(fx, g, x, z, age, 6.4, '#ffa04a')
      const o = { batch: 'type' as const, colors: lead, spread: 1.8 }
      scatter(fx, g, x, 2.4, z, age, { ...o, n: 90, out: 9, rise: 21, size: 0.6, life: 3.2 })
      scatter(fx, g, x, 2, z, age, { ...o, n: 70, out: 13, rise: 9, size: 0.42, life: 2.4, seed: 3 })
      scatter(fx, g, x, 2.4, z, age, {
        batch: 'star',
        n: 150,
        out: 11,
        rise: 17,
        size: 0.13,
        life: 1.5,
        colors: embers,
        stretch: 3,
        seed: 5,
      })
    },
  },
}
