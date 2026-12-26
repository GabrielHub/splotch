// Every lamp goes out before anyone sees what is doing it. Then two eyes open,
// and it stands up out of its own coat and brings the bell down hard enough to
// strike a light.
import { ground } from '../collision'
import { hash, saturate, tau } from '../effects/draw'
import type { Point } from '../model'
import { LAND } from './cues'
import { axis, crash, howl, scatter, turn } from './debris'
import { jolt, mix, ramp, span, type Staging } from './stage'

const EYES = 2.5,
  BURST = 1.75,
  // How far in front of it the bell comes down.
  STRIKE = 2.4
const at: Point = { x: 0, z: 0 }
const OIL = '#ffb75a'
const middle = { x: 0, z: 0 }

export const lampblack: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      // A snuffer standing in a pool of cloth, with eyes under it.
      const rise = span(t, 3, LAND - 0.35)
      body.shown = t >= 2.2
      body.yaw += 0.35 * (1 - rise)
      rig.fold = 1 - rise
      // The pole goes up over its head and comes down on the beat.
      const blow = ramp(t, LAND - 0.12, LAND) ** 2
      rig.roar = span(t, 3.3, LAND - 0.14) * (1 - blow)
      rig.hang = blow * (1 - span(t, LAND + 0.5, LAND + 1.15))
      rig.land = jolt(t, LAND, 0.7)
      // It opens its eyes, and blinks once.
      rig.court = span(t, LAND + 0.5, 5.4)
      rig.lamp = span(t, EYES, EYES + 0.18) * (1 - Math.max(0, 1 - Math.abs(t - 3.02) / 0.09))
      s.dark = 0.8 * span(t, 1.9, 2.3) * (1 - ramp(t, LAND - 0.05, LAND + 0.05))
      s.film(
        [
          {
            at: 0,
            eye: [0, 12, 17],
            look: [0, 0, -1],
            toEye: [0, 9.5, 14],
            toLook: [0, 0, -1],
            focus: [0, 0, -1],
            about: middle,
          },
          {
            at: 2.2,
            eye: [1.4, 1.5, 9.5],
            look: [0, 1.1, 0],
            toEye: [1, 1.5, 8],
            toLook: [0, 1.9, 0],
            lens: { mm: 110, iso: 200 },
            roll: -0.05,
          },
          {
            at: 3.35,
            eye: [2.6, 1.5, 12.6],
            look: [0, 3.3, 0],
            toEye: [1.6, 1.9, 12.8],
            toLook: [0, 3.2, 0],
          },
        ],
        [LAND + 0.72, 5.5],
      )
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const age = t - LAND
      const x = boss.x + STRIKE * boss.dx,
        z = boss.z + STRIKE * boss.dz
      // Soot creeps in along the floor to where the eyes will open.
      for (let i = 0; i < 26; i++) {
        const f = ramp(t, 1 + 0.9 * hash(i), 2.5 + 0.7 * hash(i + 3))
        if (f <= 0 || f >= 1) continue
        const a = (i * tau) / 26 + 0.7 * f,
          d = 8 * (1 - f) + 0.6
        at.x = boss.x + Math.sin(a) * d
        at.z = boss.z + Math.cos(a) * d
        fx.magic.stamp(
          'smoke',
          at.x,
          ground(g, at) + 0.4,
          at.z,
          1.6 + hash(i),
          '#1c1726',
          0.8 * Math.sin(Math.PI * f),
          f,
          i,
        )
      }
      if (age < 0) return
      crash(fx, g, x, z, age, 3.6, OIL)
      scatter(fx, g, x, 0.4, z, age, {
        batch: 'star',
        n: 70,
        out: 7,
        rise: 10,
        size: 0.13,
        life: 1.2,
        colors: ['#ffcf7a', '#ff9a3c', '#fff3d0'],
        gravity: 13,
        stretch: 2.4,
      })
      const glow = 1 - ramp(age, 0, 1.1)
      if (glow > 0) fx.light(x, 1.8, z, OIL, 95 * glow)
      howl(fx, boss.x, 3.6, boss.z, boss.dx, boss.dz, age - 0.16, OIL, 1.2)
    },
  },
  // The light gets into it. It burns the way soot does, from the inside, and
  // leaves its lid and one small flame.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const caught = span(t, 0.1, 0.8),
        draw = span(t, 0.9, BURST)
      const whole = t < BURST
      const going = 1 - span(t, 2.98, 3.16)
      body.shown = going > 0.02
      body.roll = whole ? 0.03 * Math.sin(t * 27) * caught : 0
      body.tall = whole ? 1 + 0.16 * draw : going
      body.wide = whole ? 1 - 0.3 * draw : going
      // The snuffer comes down on its side beside the flame it kept in.
      rig.crown = ramp(t, BURST, 2.8)
      rig.limp = caught
      rig.heat = whole ? 0.35 * caught + 0.65 * draw : 0.3 * jolt(t, BURST, 0.8)
      rig.flash = whole ? draw ** 3 : jolt(t, BURST, 0.4)
      s.film(
        [
          { at: 0, eye: [3.4, 3, 11], look: [0, 3.2, 0], toEye: [2, 2.2, 11], toLook: [0, 3.6, 0] },
          { at: BURST, eye: [2.2, 2.4, 11.8], look: [0, 3.9, 0], toEye: [3.4, 7, 12], toLook: [0, 1.4, 0] },
        ],
        [2.5, 3.18],
      )
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const m = fx.magic
      at.x = boss.x
      at.z = boss.z
      const floor = ground(g, at)
      const inside = span(t, 0.1, BURST)
      const age = t - BURST
      if (age < 0) {
        const waver = 1 + 0.25 * Math.sin(t * 31) * Math.sin(t * 17)
        fx.light(boss.x, 2.4, boss.z + 0.6, '#ff9a3c', 80 * inside * waver)
        m.stamp('glow', boss.x, 3, boss.z, 6 * inside * waver, OIL, 0.5 * inside)
        // Sparks find their way out through the seams.
        for (let i = 0; i < 30; i++) {
          const f = (t * 1.6 + hash(i)) % 1
          const a = i * 2.4,
            d = 0.9 + 1.7 * f,
            k = 0.07 * inside * (1 - f)
          fx.star.put(
            boss.x + Math.sin(a) * d,
            0.8 + 3.6 * hash(i + 7) + 1.6 * f,
            boss.z + Math.cos(a) * d,
            k,
            k * 2.6,
            k,
            i % 3 ? '#ffcf7a' : '#ff7a2c',
          )
        }
        return
      }
      if (age < 0.35) {
        m.stamp('flash', boss.x, 3, boss.z, 11, '#fff3d0', 1 - age / 0.35, age, 3, 0.2)
        fx.light(boss.x, 2.6, boss.z, OIL, 99)
      }
      // All of its soot goes up and turns to ash, some of it still alight.
      const gone = 1 - span(t, 2.9, 3.6)
      for (let i = 0; i < 170; i++) {
        const late = 0.25 * hash(i + 5),
          u = age - late
        if (u < 0) continue
        const a = tau * hash(i) + 1.3 * u * (0.5 + hash(i + 1)),
          far = (0.8 + 5.6 * hash(i + 2)) * (1 - Math.exp(-u * 2.6))
        const y = 0.6 + 4 * hash(i + 3) + (1.4 + 3.4 * hash(i + 4)) * u
        const k = 0.34 * (0.5 + hash(i + 6)) * saturate(u * 9) * gone
        axis.set(hash(i + 8) - 0.5, 1, hash(i + 9) - 0.5).normalize()
        turn.setFromAxisAngle(axis, i + u * (3 + 6 * hash(i + 10)))
        fx.type.put(
          boss.x + Math.sin(a) * far,
          floor + y,
          boss.z + Math.cos(a) * far,
          k,
          0.02,
          k * 0.8,
          i % 6 === 0 ? '#ff9a3c' : i % 2 ? '#1d1826' : '#3a3145',
          turn,
        )
      }
      // What is left, coming down to stand on the stone.
      const y = floor + mix(2.8, 0.35, span(age, 0.1, 1)),
        size = 0.9 * gone * (1 + 0.1 * Math.sin(t * 13))
      m.stamp('ember', boss.x, y + 0.3 * size, boss.z, size * 1.5, '#ff9a3c', gone, (t * 1.3) % 1, 5)
      m.stamp('glow', boss.x, y + 0.2, boss.z, 3.4 * size, OIL, 0.6 * gone)
      if (age > 0.3) fx.light(boss.x, y + 1, boss.z, OIL, 46 * gone)
    },
  },
}
