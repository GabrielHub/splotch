// The sun picks out an empty spot on the court. The scales are let down first,
// one pan at a time, as if somebody had laid the table. Then the judge comes.
import { hash, tau } from '../effects/draw'
import type { Footprint } from '../footprint'
import type { Point } from '../model'
import { VERDICT } from '../systems/bosses/verdict.ts'
import { LAND } from './cues'
import { crash, line, scatter } from './debris'
import { jolt, mix, ramp, span, type Staging } from './stage'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'ink', turn: 0 },
  at: Point = { x: 0, z: 0 }
const gold = '#ffd98a',
  marble = ['#f6eadf', '#cdbbe0', '#ffffff', '#ffc23d']
const PAN = [1.15, 1.5],
  DROP = [1.1, 1.4],
  AWAY = 2.15
// The end of the beam a pan hangs from, 1 for the east.
const side = (x: number) => (x > 0 ? 1 : -1)

// A pan on its way down, and the ring its chains meet in.
const height = (t: number, i: number) => {
  const land = PAN[i % 2]
  return (
    14 * (1 - ramp(t, land - 1, land)) ** 2 + 0.3 * jolt(t, land, 0.4) * Math.abs(Math.sin((t - land) * 9))
  )
}
const chained = (t: number, i: number) => height(t, i) + 4.7

export const verdict: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      // It gathers speed all the way down.
      const down = ramp(t, 2.2, LAND)
      body.y += 17 * (1 - down * down)
      body.tall = 1 + 0.05 * Math.sin(Math.PI * down)
      rig.land = jolt(t, LAND, 0.55)
      rig.grip = span(t, 3, 3.7) * (1 - span(t, LAND - 0.12, LAND + 0.03))
      // The beam rocks from the landing and finds its level.
      const age = Math.max(0, t - LAND)
      rig.look = 0.6 * Math.sin(age * 5.2) * Math.exp(-age * 2.6) * (1 - span(t, 5, 5.5))
      rig.kick = jolt(t, PAN[0], 1.2) + jolt(t, LAND, 1.1)
      s.dark = 0.3 * span(t, 0.1, 0.9) * (1 - span(t, LAND - 0.2, LAND + 0.4))
      s.film(
        [
          { at: 0, eye: [-3.4, 1.5, 16], look: [0, 6.6, 0], toEye: [-1.6, 1.7, 15], toLook: [0, 4.6, 0] },
          {
            at: 2.1,
            eye: [3.6, 1.3, 11.5],
            look: [0, 7.4, 0],
            toEye: [2.2, 1.6, 14.5],
            toLook: [0, 4.2, 0],
            lens: { mm: 48 },
            toLens: 70,
          },
        ],
        [LAND + 0.7, 5.55],
      )
      // Look up to meet it and ride it down.
      if (t > 2.1 && t < LAND) s.look.y = mix(s.look.y, body.y + 4.4, 0.62)
    },
    prop(s, pan, i, at) {
      const land = PAN[i % 2]
      at.y += height(s.t, i)
      at.yaw += 1.3 * side(pan.x) * (1 - span(s.t, land - 1, land + 0.3))
    },
    paint(s, fx, g) {
      const { t, boss, body } = s
      const m = fx.magic
      const lit = span(t, 0.1, 1) * (1 - span(t, LAND + 0.4, 5.4))
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < line.length; j++) {
          const h = 42 * (1 - j / (line.length - 1))
          line[j].set(boss.x + (i - 1) * 1.5 + h * 0.32, h, boss.z - h * 0.5)
        }
        m.strip(line, 4.4 - i * 0.6, gold, 0.09 * lit, false, 'beam')
      }
      fx.light(boss.x, 4.5, boss.z + 4, gold, 34 * lit)
      fx.spot(boss.x, 0, boss.z + 2, 8, 25, -12.5, 7, gold, 26 * lit)
      // Each chain runs up out of sight, and through the fist that comes down it.
      const slack = 26 * (1 - span(t, LAND - 0.5, LAND))
      for (const [i, sign] of [-1, 1].entries()) {
        const x = sign * VERDICT.pans.x
        if (t > PAN[i] - 1) fx.line(x, chained(t, i), VERDICT.pans.z, 0, slack, 0, 0.13, '#2c2540')
        crash(fx, g, x, VERDICT.pans.z, t - PAN[i], 1.3)
      }
      for (let i = 0; i < 46; i++) {
        const a = i * 2.4 + t * 0.11,
          d = 6.5 * Math.sqrt(hash(i)),
          h = (13 * hash(i + 2) - t * 0.5 + 26) % 13
        const k = 0.05 * lit * (0.5 + hash(i + 4))
        fx.star.put(boss.x + Math.sin(a) * d, h, boss.z + Math.cos(a) * d, k, k, k, '#fff3cf')
      }
      crash(fx, g, boss.x, boss.z, t - LAND, 5)
      scatter(fx, g, boss.x, body.y + 0.2, boss.z, t - LAND, {
        batch: 'chip',
        n: 40,
        out: 8,
        rise: 7,
        size: 0.26,
        life: 1.2,
        colors: marble,
        spread: 1.6,
      })
    },
  },
  // The beam tips for good. The pans go, the blindfold goes, and it looks at last.
  leave: {
    play(s) {
      const { t, body, rig } = s
      rig.look = 0.7 * Math.sin(t * 5.5) * (1 - span(t, 0.5, 0.9)) + 1.9 * span(t, 0.65, 1.15)
      rig.roar = span(t, 1.2, 1.7)
      rig.limp = 0.35 * span(t, 0.3, 1.1) * (1 - span(t, 1.35, 1.8))
      rig.lamp = 1 + 2 * span(t, 1.4, AWAY)
      rig.flash = 0.9 * span(t, 1.7, AWAY)
      body.roll = 0.05 * Math.sin(t * 31) * span(t, 1.3, AWAY)
      body.y += 0.5 * span(t, 1.5, AWAY)
      body.shown = t < AWAY
      s.dark = 0.35 * span(t, 0.1, 0.7) * (1 - span(t, AWAY - 0.1, AWAY + 0.5))
      s.film(
        [
          { at: 0, eye: [2.8, 1.7, 15], look: [0, 4.2, 0], toEye: [2, 1.7, 13.6], toLook: [0, 4, 0] },
          { at: 1.45, eye: [-1.2, 2.6, 9], look: [0, 4.9, 0], toEye: [-1.8, 3.4, 13.5], toLook: [0, 5, 0] },
        ],
        [2.5, 3.18],
      )
    },
    prop(s, pan, i, at) {
      // The chain parts, the pan drops, and it rolls over as it goes.
      const land = DROP[i % 2]
      const fall = ramp(s.t, land - 0.3, land)
      at.roll = side(pan.x) * -0.5 * fall
      at.y += 0.35 * fall
      at.wide = at.tall = 1 - span(s.t, land, land + 0.18)
      at.shown = at.wide > 0.03
    },
    paint(s, fx, g) {
      const { t, boss, body } = s
      const m = fx.magic
      for (const [i, sign] of [-1, 1].entries()) {
        const x = sign * VERDICT.pans.x
        crash(fx, g, x, VERDICT.pans.z, t - DROP[i], 2.6)
        scatter(fx, g, x, 1, VERDICT.pans.z, t - DROP[i], {
          batch: 'chip',
          n: 26,
          out: 7,
          rise: 8,
          size: 0.24,
          life: 1.3,
          colors: ['#ffc23d', '#ffe39a', '#c98a2c'],
          seed: i + 3,
        })
      }
      // Light finds the cracks before it breaks out of them.
      const lit = span(t, 1.3, AWAY)
      for (let i = 0; i < 14 && t < AWAY; i++) {
        const a = (i * tau) / 14 + 0.3 * hash(i),
          l = (3 + 6 * hash(i + 5)) * lit
        fx.line(boss.x, body.y + 5.6, boss.z, Math.sin(a) * l, Math.cos(a) * l, 0.6 * l, 0.13 * lit, gold)
      }
      fx.light(boss.x, body.y + 4.5, boss.z + 3, gold, 20 + 70 * lit * (1 - span(t, AWAY, AWAY + 0.8)))
      const pop = t - AWAY + 0.05
      if (pop > 0 && pop < 0.7) {
        const k = 1 - pop / 0.7
        m.stamp('flash', boss.x, 5.6, boss.z, 16 * k, '#fff6dc', k, pop, 4, 0.5)
        m.stamp('glow', boss.x, 5.6, boss.z, 7, gold, k)
      }
      const age = t - AWAY
      if (age <= 0) return
      shape.x = boss.x
      shape.z = boss.z
      shape.r = 1
      const f = Math.min(1, age / 1.1)
      m.mark('wave', shape, 1 + 18 * (1 - (1 - f) ** 2), gold, 0.9 * (1 - f))
      scatter(fx, g, boss.x, 3, boss.z, age, {
        batch: 'chip',
        n: 60,
        out: 9,
        rise: 9,
        size: 0.32,
        life: 1.4,
        colors: marble,
        spread: 2.6,
        seed: 9,
      })
      // Blank pages, let go into the wind.
      for (let i = 0; i < 40; i++) {
        const life = 1.3 + 0.5 * hash(i)
        if (age > life) continue
        const u = age / life,
          a = i * 2.4,
          d = 1 + 7.5 * (1 - (1 - u) ** 2) * (0.4 + 0.6 * hash(i + 1))
        at.x = boss.x + Math.sin(a) * d + 3 * u * u
        at.z = boss.z + Math.cos(a) * d
        const k = 0.3 * (1 - u) * Math.min(1, age * 8)
        fx.star.put(
          at.x,
          2 + 5 * hash(i + 2) + 3.5 * Math.sin(u * 2),
          at.z,
          k,
          k * (0.3 + Math.abs(Math.sin(age * 9 + i))),
          k,
          i % 3 ? '#fffaf0' : gold,
        )
      }
    },
  },
}
