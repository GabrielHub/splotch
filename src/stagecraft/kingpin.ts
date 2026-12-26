// Six pins are set, one at a time, with nobody there to set them. Then the
// seventh comes down on both fists. It gets up slowly, and only then does its
// crown catch up with it.
import { hasContactMeta } from '../collision'
import { hash } from '../effects/draw'
import { broken, type Actor, type Game } from '../model'
import { activeIn, layout } from '../terrain'
import { LAND } from './cues'
import { crash, scatter } from './debris'
import { jolt, mix, ramp, span, type Staging } from './stage'

const set = (i: number) => 0.35 + i * 0.3
const FALL = 1.8,
  SWEPT = 2.62

// How far round it reels before it goes over: the way with least to land on,
// and a quarter turn when there is nothing in any of them.
const REELS = [1.45, 1.2, 1.7, 0.9, 2, 0.6, 2.3]
function reel(game: Game, boss: Actor) {
  const { blocks, structMeta } = layout(game)
  const yaw = Math.atan2(boss.dx, boss.dz)
  let best = REELS[0],
    least = Infinity
  for (const turn of REELS) {
    const x = -Math.sin(yaw + turn),
      z = -Math.cos(yaw + turn)
    let hits = 0
    for (const m of structMeta) {
      if (m.block.kind === 'floor' || broken(game, m.block) || !activeIn(game, blocks, m.block)) continue
      for (const d of [1.2, 2.6, 4, 5.4])
        if (hasContactMeta({ x: boss.x + x * d, z: boss.z + z * d }, 1.7, m)) hits++
    }
    if (hits < least) [best, least] = [turn, hits]
  }
  return { turn: best, x: -Math.sin(yaw + best), z: -Math.cos(yaw + best) }
}

// When the crown lands on it, and when it beats the floor once more.
const CROWNED = LAND + 0.5,
  BEAT = LAND + 0.98

export const kingpin: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const drop = ramp(t, 2.8, LAND)
      body.y += 17 * (1 - drop * drop)
      body.shown = t > 2.8
      const land = jolt(t, LAND, 0.55)
      body.tall = 1 - 0.12 * land + (drop > 0 && drop < 1 ? 0.08 : 0)
      body.wide = 1 + 0.1 * land
      // Fists over its head all the way down, then through the floor of the lane.
      rig.air = t < LAND ? 1 - 0.75 * span(t, LAND - 0.14, LAND) : 0
      rig.court = span(t, LAND, LAND + 0.06)
      // It stays down where it landed until the crown is on.
      rig.land = t < LAND ? 0 : Math.max(land, 0.9 * (1 - span(t, LAND + 0.3, CROWNED + 0.12)))
      rig.lamp = t < LAND ? 1 : 0.12 + 0.88 * span(t, CROWNED, CROWNED + 0.08)
      rig.look = jolt(t, CROWNED, 0.8)
      // Up on its foot with both fists high, and down once, to start the game.
      rig.roar = span(t, CROWNED + 0.06, BEAT - 0.1) * (1 - ramp(t, BEAT - 0.09, BEAT) ** 2)
      rig.land += 0.8 * jolt(t, BEAT, 0.4)
      rig.court *= 1 - 0.98 * span(t, CROWNED + 0.02, CROWNED + 0.1) * (1 - ramp(t, BEAT - 0.05, BEAT))
      const late = ramp(t, LAND - 0.1, CROWNED)
      rig.crown = t < 2.8 ? 0 : mix(1.3, 0, late * late) + 0.09 * jolt(t, CROWNED + 0.02, 0.2)
      s.dark = 0.45 * span(t, 1.8, 2.6) * (1 - span(t, LAND, LAND + 0.5))
      s.film(
        [
          {
            at: 0,
            eye: [3.4, 1.3, 9.4],
            look: [0, 1.4, 3.4],
            toEye: [2, 1.1, 9],
            toLook: [0, 1.3, 3.2],
            focus: [0, 1.3, 3.4],
          },
          { at: 2.2, eye: [1.6, 1.4, 11], look: [0, 1.6, 2], toEye: [1.4, 1.2, 11.6], toLook: [0, 3.2, 0] },
          {
            at: LAND,
            eye: [6.8, 2.1, 13.4],
            look: [0, 3.1, 0],
            toEye: [5.4, 1.8, 12.6],
            toLook: [0, 3.9, 0],
            roll: 0.07,
            toRoll: 0,
          },
        ],
        [BEAT + 0.12, 5.55],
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
      // All of them jump when the big one lands, and when it beats the floor.
      const again = t > BEAT,
        hop = t - (again ? BEAT : LAND),
        air = again ? 0.32 : 0.5
      if (hop > 0 && hop < air) at.y += 5.5 * hop * (air - hop) * (2 + hash(i))
      if (hop > 0)
        at.roll += (again ? 0.14 : 0.26) * Math.exp(-hop * (again ? 9 : 4)) * Math.sin(hop * 17 + i)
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
      crash(fx, g, boss.x + 1.5 * boss.dx, boss.z + 1.5 * boss.dz, t - BEAT, 3.4, '#fff1d6')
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
  // It turns on its foot like any pin that has been clipped, fights for its
  // balance, loses it, and goes down flat with its crown rolling off.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const age = Math.max(0, t - 0.15)
      // The state it died in may have had it lying down already.
      const sway = 0.07 + 0.2 * span(t, 0.2, 1.3),
        going = 1 - span(t, 1.3, 1.55)
      body.yaw += reel(s.game, s.boss).turn * span(t, 0.1, 1.3)
      body.pitch = sway * Math.cos(age * 5.4) * going
      body.roll = sway * Math.sin(age * 5.4) * going
      const over = ramp(t, 1.35, FALL) ** 2
      const bounce = 0.16 * jolt(t, FALL, 0.45) * Math.sin(ramp(t, FALL, FALL + 0.3) * Math.PI)
      rig.over = over - bounce
      rig.kick = span(t, 0.1, 0.4) * (1 - span(t, FALL, FALL + 0.25))
      rig.look = 1 - over
      rig.limp = t > FALL ? 1 : 0
      rig.crown = ramp(t, 1.5, 2.3)
      rig.lamp = 1 - span(t, 2.2, 2.38) + 0.7 * jolt(t, 2.46, 0.1)
      // Then the lane is cleared.
      const pop = ramp(t, SWEPT, SWEPT + 0.13)
      body.tall = 1 + 0.12 * span(t, SWEPT - 0.18, SWEPT) - 1.1 * pop
      body.wide = 1 - 0.1 * span(t, SWEPT - 0.18, SWEPT) + 0.35 * pop
      body.shown = t < SWEPT + 0.12
      s.film(
        [
          { at: 0, eye: [8, 5.4, 11], look: [0, 3.7, 0], toEye: [7.6, 5, 10.6], toLook: [-0.4, 3.7, 0] },
          {
            at: 1.35,
            eye: [-2.6, 6, 14.2],
            look: [-0.4, 3.4, 0],
            toEye: [-3.8, 6, 13.6],
            toLook: [-1.8, 1.3, 0],
          },
        ],
        [2.6, 3.18],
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
      at.tall = at.wide = 1 - span(t, SWEPT + i * 0.02, SWEPT + 0.12 + i * 0.02)
      at.shown = at.wide > 0.02
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const way = reel(g, boss)
      const x = boss.x + 2.2 * way.x,
        z = boss.z + 2.2 * way.z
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
      scatter(fx, g, x, 0.6, z, t - SWEPT, {
        batch: 'chip',
        n: 60,
        out: 5.5,
        rise: 8,
        size: 0.4,
        life: 0.9,
        colors: ['#fff1d6', '#2b2333', '#f2263f', '#ffc414'],
        spread: 4,
        seed: 9,
      })
    },
  },
}
