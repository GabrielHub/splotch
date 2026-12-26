// The swarm comes under the gate, then what they were running from comes over it.
import { NORMAL } from '../optics'
import { ground } from '../collision'
import { hash } from '../effects/draw'
import { broken } from '../model'
import { layout } from '../terrain'
import { LAND } from './cues'
import { crash, howl, pages, scatter } from './debris'
import { jolt, mix, ramp, span, type Stage, type Staging } from './stage'

const LEAP = 3.05
const gateOf = (s: Stage) => {
  const gate = layout(s.game).walls[2]
  return { x: gate.x, z: gate.z, h: broken(s.game, gate) ? ground(s.game, gate) : gate.h }
}

export const monolith: Staging = {
  enter: {
    play(s) {
      const { t, body, rig, boss } = s
      const gate = gateOf(s)
      const rise = span(t, 0.7, 2.05),
        leap = ramp(t, LEAP, LAND)
      // Both claws grip the gate itself until it goes.
      const crouch = span(t, 2.7, 3) * (1 - span(t, LEAP, LEAP + 0.2))
      body.x = mix(gate.x, boss.x, leap)
      body.z = mix(gate.z - 4.4 + 2.07 * rise, boss.z, leap)
      body.shown = t > 0.4
      body.y = mix(gate.h - 7.4 + rise * 6.9 - crouch * 0.9, boss.y, leap) + 13 * leap * (1 - leap)
      body.pitch = leap ? -0.5 * (1 - leap) + 0.5 * Math.sin(Math.PI * leap) * leap : -0.12 * rise
      body.yaw *= leap
      const land = jolt(t, LAND, 0.5)
      body.tall = 1 - 0.26 * land + 0.08 * Math.sin(Math.PI * leap)
      // Drawn in behind the gate, so only the claws show.
      body.wide = 1 + 0.16 * land - 0.3 * (1 - span(t, 1.15, 1.6))
      rig.hang = 1 - span(t, LEAP, LEAP + 0.35)
      rig.grabs = [span(t, 0.42, 0.75), span(t, 0.88, 1.2)]
      rig.top = gate.h
      rig.grip = gate.z - body.z
      rig.air = Math.sin(Math.PI * leap)
      rig.roar = Math.max(
        span(t, 2, 2.2) * (1 - span(t, 2.6, 2.85)),
        span(t, LAND + 0.25, LAND + 0.4) * (1 - span(t, LAND + 0.95, LAND + 1.2)),
      )
      rig.land = land
      rig.lamp = 0.25 + 0.75 * span(t, 1.7, 2.1)
      s.dark = 0.45 * (1 - span(t, LAND, LAND + 0.7))
      const about = { x: gate.x, z: gate.z + 2.5 }
      s.film(
        [
          {
            about,
            at: 0,
            eye: [2.6, 1, 8.5],
            look: [0, 1.6, -3],
            toEye: [2, 1.3, 6.4],
            toLook: [0, gate.h, -4],
            // Any further back and the gate would be in the way.
            lens: { mm: NORMAL },
          },
          {
            about,
            at: 1.35,
            eye: [-3.2, 4.2, 6.2],
            look: [0.3, 5, -4.5],
            toEye: [-2.6, 5.2, 5],
            toLook: [0, 7, -4.5],
          },
          {
            about,
            at: 2.78,
            eye: [6.4, 1.5, 11.6],
            look: [0, 6, -4],
            toEye: [6, 1.7, 13],
            toLook: [0, 3.4, 0],
          },
          {
            at: LAND,
            eye: [5.6, 1.9, 12.4],
            look: [0, 3.3, 0.4],
            toEye: [4.4, 2.4, 11.4],
            toLook: [0, 3.6, 0],
          },
        ],
        [LAND + 0.72, 5.5],
      )
      if (leap > 0 && leap < 1) {
        s.look.x = mix(s.look.x, body.x, 0.8)
        s.look.y = mix(s.look.y, body.y + 2.8, 0.7 * Math.sin(Math.PI * leap))
      }
      // They pour out from under the gate and past the camera.
      for (let i = 0; i < 170; i++) {
        const age = t - 0.12 - 2.6 * hash(i + 3)
        const far = age * (6 + 3.5 * hash(i + 5))
        if (age < 0 || far > 24) continue
        const lane = (hash(i + 7) - 0.5) * (4.5 + far * 0.55) + 0.35 * Math.sin(far * 1.4 + i)
        const x = gate.x + lane,
          z = gate.z + 0.4 + far
        s.bugs.push({ x, y: ground(s.game, { x, z }), z, yaw: 0.35 * Math.cos(far * 1.4 + i), side: 1 })
      }
    },
    paint(s, fx, g) {
      const gate = gateOf(s)
      for (const [i, at] of [0.75, 1.2].entries())
        scatter(fx, g, gate.x + (i ? 2.2 : -2.2), gate.h, gate.z + 0.6, s.t - at, {
          batch: 'chip',
          n: 14,
          out: 3.4,
          rise: 4.5,
          size: 0.26,
          life: 1.3,
          colors: ['#8d8494', '#d8d0dc', '#4c4454'],
          seed: i + 1,
        })
      const { body } = s
      const mouth = { y: body.y + 2.6, z: body.z + 3 }
      howl(fx, body.x, mouth.y, mouth.z, 0, 1, s.t - 2.12, '#ff553c', 1.1)
      howl(fx, body.x, mouth.y, mouth.z, 0, 1, s.t - LAND - 0.35, '#ff553c', 1.3)
      crash(fx, g, s.boss.x, s.boss.z, s.t - LAND, 4.4, '#ff8a6a')
    },
  },
  // Over on its back like any beetle, and the shell is only full of paper.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const over = span(t, 0.4, 1.05)
      body.roll = Math.PI * over + 0.1 * Math.sin(t * 19) * span(t, 1.1, 1.3)
      body.y += 4.3 * (1 - Math.cos(body.roll)) * 0.5 + 6 * over * (1 - over)
      body.pitch = -0.2 * span(t, 0, 0.25) * (1 - over)
      // Away from the gate, which its claws would reach.
      body.x += 0.9 * s.boss.dx * over
      body.z += 0.9 * s.boss.dz * over
      const swell = span(t, 1.45, 2.05)
      body.wide = 1 + 0.2 * swell + 0.04 * swell * Math.sin(t * 60)
      body.tall = 1 - 0.18 * jolt(t, 1.05, 0.4) + 0.12 * swell
      body.shown = t < 2.05
      rig.roar = 1 - over * 0.7
      rig.kick = span(t, 0.7, 1.1)
      rig.flash = 0.75 * swell
      rig.lamp = 1 + swell
      s.dark = 0.4 * span(t, 0.2, 1) * (1 - span(t, 2, 2.3))
      s.film(
        [
          { at: 0, eye: [6, 3.6, 12], look: [0, 2.8, 0], toEye: [6.6, 7.4, 11], toLook: [0, 2, 1] },
          { at: 2.05, eye: [6.6, 7.4, 11], look: [0, 2, 1], toEye: [6, 6, 13], toLook: [0, 3.4, 0] },
        ],
        [2.5, 3.15],
      )
      const age = t - 2.05
      if (age < 0 || age > 1.3) return
      for (let i = 0; i < 190; i++) {
        const a = i * 2.4,
          far = 0.6 + age * (5 + 7 * hash(i + 2))
        const x = body.x + Math.sin(a) * far,
          z = body.z + Math.cos(a) * far
        if (hash(i + 4) < age / 1.3) continue
        s.bugs.push({ x, y: ground(s.game, { x, z }), z, yaw: a, side: i % 3 ? 1 : 0 })
      }
    },
    paint(s, fx, g) {
      const { x, z } = s.body
      crash(fx, g, x, z, s.t - 1.05, 4)
      const age = s.t - 2.05
      if (age >= 0 && age < 0.35) {
        fx.magic.stamp('flash', x, 2.6, z, 11, '#fffaf0', 1 - age / 0.35, age, 3, 0.4)
        fx.light(x, 3, z, '#ff6a4a', 90 * (1 - age / 0.35))
      }
      scatter(fx, g, x, 2.2, z, age, {
        batch: 'crystal',
        n: 40,
        out: 8,
        rise: 11,
        size: 0.75,
        life: 1.7,
        colors: ['#ff3219', '#372034', '#e02a14', '#1a1420'],
        spread: 2,
        stretch: 0.45,
      })
      // Teeth and claws.
      scatter(fx, g, x, 2.6, z, age, {
        batch: 'crystal',
        n: 26,
        out: 9,
        rise: 13,
        size: 0.24,
        life: 1.9,
        colors: ['#fff6ea', '#e6ddd2'],
        spread: 1.6,
        stretch: 3,
        seed: 8,
      })
      pages(fx, g, x, 2, z, age, { n: 110, out: 9, rise: 8, life: 3.4, size: 0.62 })
    },
  },
}
