// Something takes hold of the edge of the page, four times. Then it pulls
// itself up to see what is still on it.
import { hash } from '../effects/draw'
import { handIndex } from '../systems/bosses/maker'
import { LAND, RELEASE } from './cues'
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
          // The four hands come first, and then whose they are.
          {
            at: 0,
            eye: [-3, 3, 24],
            look: [0, 1.6, 8],
            toEye: [-1.5, 2.8, 22],
            toLook: [0, 2.2, 7],
            focus: [0, 0.4, 8.5],
          },
          {
            at: 2,
            eye: [2.4, 2.2, 21.5],
            look: [0, 2.4, 4],
            toEye: [1.4, 2, 20],
            toLook: [0, 6, 0],
            focus: [0, 0.4, 8.5],
            toFocus: [0, 4, 0],
          },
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
  // It is full. It has never had any color of its own before, and once it has
  // had a look at that it lets the whole town go.
  leave: {
    play(s) {
      const { t, body, rig, boss } = s
      const lift = span(t, 0.35, 1.3),
        bow = span(t, 1.6, 2.7),
        burst = ramp(t, RELEASE - 0.12, RELEASE + 0.2)
      body.yaw = body.yaw * (1 - lift)
      body.y = boss.y + 1.1 * lift - 0.7 * bow
      body.x = boss.x + 0.05 * Math.sin(t * 43) * (lift - 0.7 * bow)
      body.pitch = -0.3 * jolt(t, 0, 0.7) - 0.14 * lift + 0.42 * bow
      body.roll = 0.05 * Math.sin(t * 2.3) * lift
      body.tall = 1 - 0.2 * jolt(t, RELEASE, 0.3) + 0.7 * burst
      body.wide = 1 - 0.75 * burst
      body.shown = burst < 1
      rig.lamp = 1.5
      // It looks over what it has turned into, one side and then the other.
      rig.look = 0.9 * Math.sin((t - 0.9) * 4.4) * span(t, 0.8, 1) * (1 - span(t, 1.9, 2.1))
      // Its hands come up in front of it, and then all the way.
      rig.bow = 0.75 * span(t, 0.5, 0.9) * (1 - span(t, 2.3, 2.9))
      rig.sing = 0.36 * span(t, 0.6, 1.2) + 0.64 * span(t, 2.4, RELEASE)
      rig.shut = span(t, 2.35, 2.75)
      rig.roar = jolt(t, 0, 0.8)
      rig.grip = 1 - span(t, 1.8, 2.6)
      s.dark = 0.5 * span(t, 0.1, 0.8) * (1 - span(t, RELEASE - 0.05, RELEASE + 0.3))
      const here = { x: boss.x, z: boss.z }
      s.film(
        [
          {
            at: 0,
            about: here,
            eye: [3, 3.4, 14.5],
            look: [0, 4.9, 0],
            toEye: [1.8, 3.2, 13.6],
            toLook: [0, 5.6, 0],
          },
          {
            at: 1.6,
            about: here,
            eye: [-2.6, 2.6, 14],
            look: [0, 5.4, 0],
            toEye: [-1.8, 2.2, 12.6],
            toLook: [0, 5.2, 0.6],
          },
          {
            at: RELEASE,
            about: { x: 0, z: 0 },
            eye: [boss.x * 0.4, 7.5, 21],
            look: [boss.x * 0.6, 2.4, boss.z],
            toEye: [0, 15.5, 31],
            toLook: [0, -0.5, -8],
          },
        ],
        // The match is over before the camera would come back.
        [8.6, 9.6],
      )
    },
    prop(s, prop, _i, at) {
      const i = handIndex(prop.kind)
      const { t } = s
      // Nothing holds them any more, so they open, and go up like gloves on a line.
      const free = Math.max(0, t - RELEASE - 0.1 - i * 0.09)
      at.y += 1.5 * free * free + 1.2 * free
      at.x += 0.6 * Math.sin(free * 3 + i)
      at.pitch = -0.5 * Math.min(1, free)
      at.tall = at.wide = Math.max(0.01, 1 - free / 1.9)
      at.shown = free < 1.85
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const up = span(t, 0.4, 1.4)
      for (let i = 0; i < 4 && t < RELEASE; i++) {
        const a = (i * Math.PI) / 2 + t * 1.6
        fx.light(boss.x + Math.sin(a) * 3.4, 3.4, boss.z + Math.cos(a) * 3.4, colors[i], 34 * up)
      }
      const age = t - RELEASE
      if (age < 0) return
      const { x, z } = boss
      for (let i = 0; i < 4; i++) {
        const o = { n: 34, out: 13 + i * 1.5, rise: 15, size: 0.5, life: 2.3, seed: i * 19 }
        scatter(fx, g, x, 2.5, z, age - i * 0.05, { ...o, batch: 'chip', colors: [colors[i], '#fff6dc'] })
      }
      for (let i = 0; i < 5; i++)
        pages(fx, g, x + (i - 2) * 2.2, 2, z + 2.5 * hash(i), age - i * 0.05, {
          n: 40,
          out: 15,
          rise: 15,
          life: 4.2,
          seed: i * 31,
          size: 0.74,
        })
      if (age < 1.3) {
        const k = 1 - age / 1.3
        for (let i = 0; i < 4; i++)
          fx.magic.mark(
            'wave',
            { x, z, r: 5 + 10 * age + i * 1.6, spell: 'ink' },
            0.5 + age,
            colors[i],
            0.9 * k,
          )
        fx.magic.stamp('flash', x, 3.5, z, 20 * k, '#fff6dc', Math.min(1, k * 1.4), age, 3)
        fx.light(x, 4, z, '#fff6dc', 150 * k)
      }
    },
  },
}
