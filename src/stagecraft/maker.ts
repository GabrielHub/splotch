// Something takes hold of the edge of the page, four times. Then it pulls
// itself up to see what is still on it.
import { hash } from '../effects/draw'
import { handIndex } from '../systems/bosses/maker'
import { LAND } from './cues'
import { pages, scatter } from './debris'
import { jolt, mix, ramp, span, type Body, type Staging } from './stage'

// The edge the hands take hold of.
const RIM = { y: 0.35, z: -13.6 }
const colors = ['#1fb4f0', '#ff5a2a', '#ffd21f', '#54c93a']
// Either side of the gate.
const reach = (i: number) => [-8.8, -4.8, 4.8, 8.8][i]
// They land outside first, then inside.
const ORDER = [0, 2, 3, 1]
const slap = (i: number) => 0.45 + ORDER[i] * 0.4
const regrip = (i: number) => 0.7 + ORDER[i] * 0.2
const slip = (i: number) => 2 + ORDER[i] * 0.38
const GONE = 3.2

function hold(at: Body, i: number, k: number, high: number) {
  at.x = mix(at.x, reach(i), k)
  at.y = mix(high, RIM.y, k)
  at.z = mix(-20, RIM.z, k)
  at.pitch = -0.7 * (1 - k)
}

export const maker: Staging = {
  enter: {
    play(s) {
      const { t, body, rig, boss } = s
      const rise = span(t, 1.9, 3.1),
        lean = span(t, LAND - 0.25, LAND + 0.15),
        away = span(t, LAND + 0.75, 5.5)
      body.z = -21.5 + 3.4 * lean
      body.y = -15 + 14.6 * rise + 2.8 * lean
      body.pitch = 0.2 * lean * (1 - away)
      body.roll = 0.05 * Math.sin(t * 1.3) * rise * (1 - away)
      body.x = boss.x
      body.y = mix(body.y, boss.y, away)
      body.z = mix(body.z, boss.z, away)
      // The one eye opens, finds them, and narrows.
      const awake = span(t, 3.12, 3.3)
      rig.shut = 1 - awake
      rig.lamp = 0.2 + 0.9 * awake
      rig.look = awake * (1 - lean) * Math.sin((t - 3.2) * 6.5) * 0.9
      rig.roar = jolt(t, LAND, 0.7)
      rig.grip = 0.95 * (1 - away)
      s.dark = 0.6 * span(t, 0.1, 1.6) * (1 - 0.55 * span(t, LAND + 0.4, 5.6))
      s.film(
        [
          { at: 0, eye: [-3, 3, 24], look: [0, 1.6, 8], toEye: [-1.5, 2.8, 22], toLook: [0, 2.2, 7] },
          { at: 2, eye: [2.4, 2.2, 21.5], look: [0, 2.4, 4], toEye: [1.4, 2, 20], toLook: [0, 6, 0] },
          { at: 3.12, eye: [0.6, 4, 14.5], look: [0, 6.4, 0], toEye: [0, 4.6, 16.5], toLook: [0, 6, 1] },
        ],
        [LAND + 0.6, 5.6],
      )
    },
    prop(s, prop, _i, at) {
      const i = handIndex(prop.kind)
      const { t } = s
      const k = ramp(t, slap(i) - 0.22, slap(i)) ** 2
      const { x, y, z } = at
      hold(at, i, k, 9)
      at.shown = t > slap(i) - 0.22
      at.tall = 1 - 0.35 * jolt(t, slap(i), 0.35)
      // It lets go of the edge and gets ready to use them.
      const up = span(t, LAND + 0.5, 5.5)
      at.x = mix(at.x, x, up)
      at.y = mix(at.y, y, up)
      at.z = mix(at.z, z, up)
    },
    paint(s, fx, g) {
      const { t } = s
      for (let i = 0; i < 4; i++) {
        const age = t - slap(i)
        const o = { n: 20, out: 4.5, rise: 6, size: 0.36, life: 1.2, seed: i }
        scatter(fx, g, reach(i), 0.4, RIM.z + 1.4, age, {
          ...o,
          batch: 'chip',
          colors: ['#5b5466', '#a9a2b4', '#2b2434'],
        })
        if (age < 0 || age > 0.8) continue
        const k = 1 - age / 0.8
        fx.magic.mark(
          'wave',
          { x: reach(i), z: RIM.z + 1, r: 2.6, spell: 'ink' },
          0.6 + 1.4 * (1 - k),
          colors[i],
          k,
        )
        for (let j = 0; j < 6; j++)
          fx.magic.stamp(
            'smoke',
            reach(i) + (j - 2.5) * 0.9,
            0.7,
            RIM.z + 1.6 + (1 - k),
            1.4 + age,
            '#a79fb0',
            0.7 * k,
            age,
            j,
          )
        fx.light(reach(i), 1.4, RIM.z + 2, colors[i], 60 * k)
      }
      // It is lit from below by the page it is reading.
      const seen = span(t, 2.2, 3.2) * (1 - span(t, LAND + 0.8, 5.4))
      if (seen > 0) fx.light(0, Math.max(1, s.body.y + 3), s.body.z + 6.5, '#ffe9a0', 60 * seen)
    },
  },
  // It holds on to the page for as long as it can.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const cling = span(t, 0.4, 1),
        slide = span(t, 1.5, GONE),
        fall = Math.max(0, t - GONE)
      body.x = 0
      body.z = mix(body.z, -18.5, cling) - 1.2 * slide - 3 * fall
      body.y = mix(body.y, 0.2, cling) - 3.4 * slide - 13 * fall * fall
      body.pitch = -0.4 * jolt(t, 0, 0.6) + 0.18 * cling - 0.35 * slide - 0.9 * fall
      body.roll = 0.09 * Math.sin(t * 5) * (1 - 0.5 * slide) + 0.14 * slide
      body.shown = body.y > -23
      rig.shut = Math.max(0, Math.sin((t - 2.75) * 9)) * (t > 2.75 && t < 3.1 ? 1 : 0)
      rig.lamp = 1.4 - 0.9 * span(t, 2.8, 3.6)
      rig.look = 0.8 * Math.sin(t * 7) * cling * (1 - span(t, 2.4, 2.8))
      rig.roar = Math.max(jolt(t, 0, 0.9), slide)
      rig.grip = 1
      s.dark = 0.6 * (1 - span(t, 3.3, 4.6))
      s.film(
        [
          { at: 0, eye: [2.6, 4, 22], look: [0, 4, 3], toEye: [1.4, 3.8, 20], toLook: [0, 3.8, 3] },
          { at: 1.75, eye: [-2.6, 3.4, 20], look: [0.6, 3, 5], toEye: [-1.8, 3.2, 19], toLook: [0.4, 2, 5] },
          { at: GONE, eye: [-0.8, 5, 19], look: [0, 1.4, 5], toEye: [0, 6.8, 21], toLook: [0, 3, 6] },
        ],
        [4.4, 5.05],
      )
    },
    prop(s, prop, _i, at) {
      const i = handIndex(prop.kind)
      const { t } = s
      const { x, y, z } = at
      const k = ramp(t, regrip(i) - 0.35, regrip(i))
      hold(at, i, k * k, y)
      // Apart first, so none comes down through the head between them.
      at.x = mix(x, reach(i), span(t, 0.1, 0.55))
      if (k < 1) at.z = mix(z, RIM.z, k * k)
      at.tall = 1 - 0.3 * jolt(t, regrip(i), 0.3)
      // Fingers first, then the whole hand.
      const drag = span(t, 1.5, slip(i)),
        off = Math.max(0, t - slip(i))
      at.x += 0.12 * Math.sin(t * 47 + i) * drag * (off ? 0 : 1)
      at.z -= 1.5 * drag + 5 * off
      at.y += 0.5 * drag + 4 * off - 21 * off * off
      at.pitch = -0.5 * drag - 1.6 * Math.min(1, off * 2)
      at.shown = at.y > -23
    },
    paint(s, fx, g) {
      const { t } = s
      for (let i = 0; i < 4; i++) {
        const o = {
          batch: 'chip' as const,
          n: 16,
          out: 4,
          rise: 5,
          size: 0.34,
          life: 1.1,
          colors: ['#5b5466', '#a9a2b4'],
        }
        scatter(fx, g, reach(i), 0.4, RIM.z + 1.2, t - regrip(i), { ...o, seed: i })
        scatter(fx, g, reach(i), 0.4, RIM.z, t - slip(i), { ...o, seed: i + 5 })
        // Its fingers plough the stone.
        const drag = span(t, 1.5, slip(i)),
          stale = 1 - span(t, 4, 5)
        if (drag > 0 && stale > 0)
          for (let j = 0; j < 4; j++)
            fx.type.put(
              reach(i) + (j - 1.5) * 0.62,
              0.06,
              RIM.z + 1.9 - 0.75 * drag,
              0.12,
              0.03,
              1.5 * drag,
              '#17121c',
            )
      }
      const seen = 1 - span(t, 2.6, 3.5)
      fx.light(0, Math.max(1, s.body.y + 3), s.body.z + 6, '#ffe9a0', 60 * seen)
      // Everything it ever took back comes up out of the dark, blank side down.
      const age = t - 4.05
      if (age > 0) {
        for (let i = 0; i < 5; i++)
          pages(fx, g, (i - 2) * 5.5, -3, -15 + 2.5 * hash(i), age - i * 0.06, {
            n: 46,
            out: 7,
            rise: 17,
            life: 4,
            seed: i * 31,
            size: 0.74,
          })
        if (age < 1.2) fx.light(0, 3, -13, '#fff6dc', 110 * (1 - age / 1.2))
      }
    },
  },
}
