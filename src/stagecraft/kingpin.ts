// Six pins are set, one at a time, with nobody there to set them. Then the
// seventh arrives, rocks as if the last throw might have had it, and doesn't fall.
import { hash } from '../effects/draw'
import { LAND } from './cues'
import { crash, scatter } from './debris'
import { jolt, mix, ramp, span, type Staging } from './stage'

const set = (i: number) => 0.35 + i * 0.3
const FALL = 1.8

export const kingpin: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const drop = ramp(t, 2.8, LAND)
      body.y += 17 * (1 - drop * drop)
      body.shown = t > 2.8
      const land = jolt(t, LAND, 0.4)
      // Head first, so nobody looks up into the hollow of it.
      body.pitch = 0.85 * (1 - drop ** 3)
      body.tall = 1 - 0.3 * land + (drop > 0 && drop < 1 ? 0.12 : 0)
      body.wide = 1 + 0.2 * land
      // It goes round on its rim, wider than it should get away with.
      const age = t - LAND
      if (age > 0) {
        const sway = 0.34 * Math.exp(-age * 2.6) * Math.sin(Math.min(1, age * 5) * 1.57)
        body.pitch = sway * Math.cos(age * 9)
        body.roll = sway * Math.sin(age * 9)
      }
      rig.air = 1 - span(t, LAND, LAND + 0.1)
      // The crown was only following.
      rig.crown = age < 0 ? 0.5 : 1.5 * Math.max(0, 1 - ramp(t, LAND, LAND + 0.72) ** 2)
      rig.look = jolt(t, LAND + 0.72, 0.5)
      s.dark = 0.45 * span(t, 1.8, 2.6) * (1 - span(t, LAND, LAND + 0.5))
      s.film(
        [
          { at: 0, eye: [3.4, 1.3, 9.4], look: [0, 1.4, 3.4], toEye: [2, 1.1, 9], toLook: [0, 1.3, 3.2] },
          { at: 2.2, eye: [1.6, 1.4, 12.5], look: [0, 1.6, 2], toEye: [1.4, 1.2, 14], toLook: [0, 3.2, 0] },
          { at: LAND, eye: [7.4, 6.2, 8], look: [0, 3, 0], toEye: [6.6, 6, 6.9], toLook: [0, 3.6, 0] },
        ],
        [LAND + 0.82, 5.55],
      )
      // Look up to see what is throwing the shadow, and follow it down.
      const up = span(t, 2.66, 2.95)
      if (t < LAND) s.look.y = mix(s.look.y, Math.min(20, body.y + 4.4), up)
    },
    prop(s, prop, i, at) {
      const { t } = s
      if (prop.kind !== 'pin') {
        // The balls trundle out to their marks.
        const k = 1 - span(t, 0.2, 1.6)
        at.x += prop.x * 0.9 * k
        at.z += 5 * k
        at.shown = t > 0.2
        return
      }
      const age = t - set(i)
      at.y += age < 0 ? 60 * age * age * 0.6 : 0.5 * Math.abs(Math.sin(age * 11)) * Math.exp(-age * 7)
      at.shown = age > -0.55
      at.roll = age > 0 ? 0.2 * Math.exp(-age * 5) * Math.sin(age * 19) : 0
      // All of them jump when the big one lands.
      const hop = t - LAND
      if (hop > 0 && hop < 0.5) at.y += 5.5 * hop * (0.5 - hop) * (2 + hash(i))
      if (hop > 0) at.roll += 0.26 * Math.exp(-hop * 4) * Math.sin(hop * 17 + i)
    },
    paint(s, fx, g) {
      const { t, boss } = s
      for (const [i, p] of s.props.entries())
        if (p.kind === 'pin')
          scatter(fx, g, p.x, 0.1, p.z, t - set(i), {
            batch: 'chip',
            n: 6,
            out: 2.6,
            rise: 2.4,
            size: 0.11,
            life: 0.6,
            colors: ['#fff1d6', '#c9c0ca'],
            seed: i,
          })
      // A shadow with nothing to throw it.
      const dark = span(t, 1.9, 3.4) * (1 - span(t, LAND, LAND + 0.1))
      if (dark > 0)
        fx.magic.mark(
          'wave',
          { x: boss.x, z: boss.z, r: 1, spell: 'ink' },
          mix(5.5, 2.8, span(t, 2, LAND)),
          '#0d0814',
          dark,
        )
      crash(fx, g, boss.x, boss.z, t - LAND, 5, '#ffd23e')
      scatter(fx, g, boss.x, 0.2, boss.z, t - LAND, {
        batch: 'chip',
        n: 40,
        out: 8,
        rise: 8,
        size: 0.42,
        life: 1.4,
        colors: ['#e8c48a', '#8a5a34', '#fff1d6'],
        spread: 2,
      })
    },
  },
  // This time it does fall.
  leave: {
    play(s) {
      const { t, body, rig } = s
      // The state it died in had it lying down already. Stand it up first.
      const age = Math.max(0, t - 0.15)
      const sway = 0.1 + 0.3 * span(t, 0.2, 1.35),
        going = 1 - span(t, 1.3, 1.5)
      body.pitch = sway * Math.cos(age * 5.4) * going
      body.roll = sway * Math.sin(age * 5.4) * going
      const over = ramp(t, 1.35, FALL) ** 2.2
      const bounce = 0.2 * jolt(t, FALL, 0.45) * Math.sin(ramp(t, FALL, FALL + 0.35) * Math.PI)
      body.roll += 1.5 * over - bounce
      body.y += 1.1 * over
      const melt = span(t, 2.55, 3.1)
      // The alley drops everything into the pit, as it always does.
      body.y -= 5.5 * melt * melt
      body.sunk = span(t, 2.5, 2.6)
      body.shown = t < 3.1
      rig.crown = 2.2 * ramp(t, 1.4, 2) * (1 + 0.4 * span(t, 1.9, 2.3))
      rig.look = Math.max(jolt(t, FALL, 0.4), span(t, 0.3, 1.2) * (1 - over))
      rig.kick = span(t, 0.2, 0.6) * (1 - over)
      s.film(
        [
          { at: 0, eye: [6.4, 4.8, 8.8], look: [0, 3, 0], toEye: [6, 4.4, 8.4], toLook: [-0.4, 3, 0] },
          {
            at: 1.35,
            eye: [-3, 4.6, 10.4],
            look: [-0.4, 3, 0],
            toEye: [-4.6, 4.2, 10.6],
            toLook: [-2.6, 1.2, 0],
          },
        ],
        [2.5, 3.18],
      )
    },
    prop(s, prop, i, at) {
      const { t } = s
      if (prop.kind !== 'pin') {
        at.tall = at.wide = 1 - span(t, 2.2 + i * 0.05, 2.6 + i * 0.05)
        at.shown = at.tall > 0.02
        return
      }
      // The rest of the rack goes with it.
      const over = ramp(t, FALL + 0.03 + i * 0.07, FALL + 0.35 + i * 0.07)
      at.pitch = 1.5 * over * over * (hash(i) > 0.5 ? 1 : -1)
      at.y += 0.4 * over
      const pit = span(t, 2.55 + i * 0.03, 2.9 + i * 0.03)
      at.y -= 3 * pit * pit
      at.sunk = pit && 1
      at.shown = pit < 1
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const x = boss.x - 2.8 * boss.dz,
        z = boss.z + 2.8 * boss.dx
      crash(fx, g, x, z, t - FALL, 5, '#ffd23e')
      scatter(fx, g, x, 0.2, z, t - FALL, {
        batch: 'chip',
        n: 44,
        out: 8,
        rise: 9,
        size: 0.42,
        life: 1.5,
        colors: ['#e8c48a', '#8a5a34', '#fff1d6', '#ff3148'],
        spread: 3,
      })
      crash(fx, g, x, z, t - 2.7, 3.4)
      // Every strike gets its confetti.
      scatter(fx, g, x, 1, z, t - FALL - 0.12, {
        batch: 'type',
        n: 130,
        out: 6.5,
        rise: 17,
        size: 0.19,
        life: 2.1,
        colors: ['#ff3148', '#ffd23e', '#00c9ff', '#8ce890', '#fffaf0'],
        gravity: 13,
        stretch: 0.15,
        spread: 2.5,
        seed: 6,
      })
    },
  },
}
