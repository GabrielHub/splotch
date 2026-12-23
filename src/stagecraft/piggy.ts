// A china bank no bigger than a real one sits alone on the court, and somebody
// upstairs starts to save. It grows with every coin until it can stamp.
import { Quaternion } from 'three'
import { contactMeta, ground } from '../collision'
import type { EffectDraw } from '../effects/draw'
import { hash, saturate, tau } from '../effects/draw'
import { broken, type Game } from '../model'
import { OVER } from '../systems/bosses/piggy'
import { activeIn, clampTarget, layout } from '../terrain'
import { LAND } from './cues'
import { crash, howl, scatter } from './debris'
import { jolt, mix, ramp, span, type Stage, type Staging } from './stage'

const GOLD = ['#ffc22e', '#ffe08a', '#ffc22e'],
  CHINA = ['#ff9dbb', '#ff9dbb', '#fff4f0', '#e0668e']
const turn = new Quaternion(),
  UP = { x: 0.6, y: 0.2, z: 0.77 }
// When the bank swells, and how big it is after.
const GROWS = [
  [0, 0.17],
  [1.42, 0.3],
  [2.02, 0.52],
  [2.62, 0.84],
  [3.5, 1],
] as const
function size(t: number) {
  let k: number = GROWS[0][1]
  for (const [at, to] of GROWS) {
    const u = t - at
    // It overshoots, like something blown into.
    if (u > 0) k = mix(k, to, 1 - Math.exp(-u * 11) * Math.cos(u * 17))
  }
  return k
}
// How high the slot is on a body this big.
const SLOT = 3.95

function coin(fx: EffectDraw, x: number, y: number, z: number, s: number, spin: number, seed: number) {
  turn.setFromAxisAngle({ x: UP.x, y: UP.y, z: UP.z } as never, spin)
  fx.coin.put(x, y, z, s, s, s, GOLD[seed % 3], turn)
}
// Coins dropped down the slot, one behind the other.
function pour(s: Stage, fx: EffectDraw, from: number, n: number, gap: number, seed: number) {
  const { boss, t } = s
  for (let i = 0; i < n; i++) {
    const lands = from + i * gap,
      left = lands - t
    if (left < 0 || left > 0.75) continue
    const y = SLOT * size(lands) + 15 * left * left + 4 * left
    const near = 0.18 * saturate(left * 3)
    coin(
      fx,
      boss.x + near * (hash(seed + i) - 0.5) * 2,
      y,
      boss.z + near * (hash(seed + i + 9) - 0.5) * 2,
      0.34,
      t * 13 + i * 2,
      i,
    )
  }
}

// Where it has room to lie down: out of whatever it fell against.
function room(s: Stage) {
  const { game, boss } = s
  const { structMeta, blocks } = layout(game)
  let p = { x: boss.x, z: boss.z }
  for (let i = 0; i < 10; i++) {
    let held = false
    for (const m of structMeta) {
      if (broken(game, m.block) || !activeIn(game, blocks, m.block)) continue
      const hit = contactMeta(p, 3.4, m)
      if (!hit || hit.depth < 0.05) continue
      held = true
      p.x += hit.x * hit.depth
      p.z += hit.z * hit.depth
    }
    p = clampTarget(game, p)
    if (!held) break
    // Pinned between two of them, so come out toward the middle.
    const d = Math.hypot(p.x, p.z) || 1
    p = { x: p.x - (p.x / d) * 0.6, z: p.z - (p.z / d) * 0.6 }
  }
  return p
}

export const piggy: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const k = size(t)
      body.tall = body.wide = k
      // It takes a breath, goes up on its back legs, and comes down on the beat.
      const breath = span(t, 3.25, 3.75) * (1 - span(t, 3.8, 4))
      rig.air = 0.9 * breath
      rig.roar = span(t, 3.7, 4.0) * (1 - ramp(t, 4.06, LAND) ** 2) + 0.55 * jolt(t, LAND + 0.18, 0.7)
      rig.land = jolt(t, LAND, 0.5)
      rig.lamp = 0.12 + 0.88 * span(t, 2.62, 2.9)
      rig.shut = 1 - span(t, 2.62, 2.8)
      rig.look = 0.8 * span(t, LAND + 0.6, LAND + 0.8) * (1 - span(t, 5.1, 5.45))
      s.dark = 0.3 * (1 - span(t, 2.4, 3.4))
      s.film(
        [
          { at: 0, eye: [1.5, 1.2, 4.6], look: [0, 0.75, 0], toEye: [1.1, 1.1, 3.9], toLook: [0, 0.8, 0] },
          { at: 1.36, eye: [-3.4, 1.5, 7.2], look: [0, 1.3, 0], toEye: [-3, 1.5, 7.8], toLook: [0, 1.9, 0] },
          { at: 2.56, eye: [2.6, 1.6, 9.6], look: [0, 2.2, 0], toEye: [2, 1.5, 10.4], toLook: [0, 2.7, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
    },
    paint(s, fx, g) {
      const { t, boss } = s
      pour(s, fx, 0.55, 2, 0.45, 1)
      pour(s, fx, 1.36, 8, 0.05, 20)
      pour(s, fx, 1.94, 10, 0.045, 40)
      pour(s, fx, 2.5, 16, 0.035, 60)
      // What bounces off the rim of the slot.
      for (const [i, at] of [1.42, 2.02, 2.62].entries())
        scatter(fx, g, boss.x, SLOT * Math.max(size(at), size(at + 0.15)) + 0.2, boss.z, t - at, {
          batch: 'coin',
          n: 5 + i * 5,
          out: 2.5 + i,
          rise: 5 + i,
          size: 0.32,
          // Gone before they come down, or it would grow into them.
          life: 0.5 + 0.08 * i,
          colors: GOLD,
          spread: 0.2,
          seed: i + 3,
        })
      crash(fx, g, boss.x, boss.z, t - LAND, 5, '#ffb3c8')
      const yaw = Math.atan2(boss.dx, boss.dz)
      howl(fx, boss.x, 2.4, boss.z, Math.sin(yaw), Math.cos(yaw), t - LAND - 0.2, '#ffd0de', 1.1)
    },
  },
  // It goes over once more, and this time nobody will be able to mend it.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const { boss } = s
      const was = boss.piggy?.state === OVER
      const over = was ? 1 : 1 - Math.exp(-6.5 * Math.max(0, t - 0.25)) * Math.cos(9 * Math.max(0, t - 0.25))
      rig.grip = over
      rig.kick = 1 - span(t, 0.5, 1.5)
      // Every crack that opens makes it jump.
      const split = jolt(t, 0.75, 0.25) + jolt(t, 1.15, 0.25) + jolt(t, 1.5, 0.25)
      rig.flash = 0.3 * split
      const strain = span(t, 1.2, BREAK)
      const to = room(s),
        slid = span(t, 0.05, 0.6)
      body.x += (to.x - boss.x) * slid
      body.z += (to.z - boss.z) * slid
      // Down with the slot to the near edge, as in the fight.
      const side = boss.dx < 0 ? -1 : 1,
        yaw = (side * Math.PI) / 2
      body.yaw += Math.atan2(Math.sin(yaw - body.yaw), Math.cos(yaw - body.yaw)) * slid
      body.x += 0.05 * strain * Math.sin(t * 71)
      body.tall = body.wide = 1 + 0.06 * split + 0.07 * strain
      rig.lamp = 1 - 0.8 * span(t, 0.4, 1.4)
      body.shown = t < BREAK
      s.film(
        [
          {
            at: 0,
            about: to,
            eye: [3.4, 5.4, 9.6],
            look: [0, 1.9, 0],
            toEye: [2, 4.4, 8.4],
            toLook: [0, 1.7, 0],
          },
          {
            at: 1.84,
            about: to,
            eye: [2.6, 3.8, 10.4],
            look: [0, 1.6, 0],
            toEye: [2, 3.4, 11.2],
            toLook: [0, 1.2, 0],
          },
        ],
        [2.6, 3.2],
      )
    },
    paint(s, fx, g) {
      const { t, body } = s
      for (const [i, at] of [0.75, 1.15, 1.5].entries())
        scatter(fx, g, body.x, 1.8, body.z, t - at, {
          batch: 'chip',
          n: 7,
          out: 4,
          rise: 5,
          size: 0.3,
          life: 0.9,
          colors: CHINA,
          spread: 1.4,
          seed: i,
        })
      burst(s, fx, g)
    },
  },
}
const BREAK = 1.9

function burst(s: Stage, fx: EffectDraw, g: Game) {
  const { t, body } = s
  const age = t - BREAK
  if (age < 0) return
  crash(fx, g, body.x, body.z, age, 4.6, '#ffe9b8')
  // The shell of it, in pieces big enough to know.
  scatter(fx, g, body.x, 1.5, body.z, age, {
    batch: 'crystal',
    n: 34,
    out: 7,
    rise: 8.5,
    size: 0.62,
    life: 1.7,
    colors: CHINA,
    spread: 1.6,
    seed: 5,
    stretch: 0.45,
  })
  // Everything it ever saved.
  scatter(fx, g, body.x, 1.3, body.z, age, {
    batch: 'coin',
    n: 90,
    out: 6,
    rise: 12,
    size: 0.4,
    life: 1.8,
    colors: GOLD,
    spread: 1.3,
    seed: 8,
  })
  // One coin is left standing. It rolls round and lies down.
  const roll = Math.min(age, 1.25),
    r = 1.9 * (1 - 0.75 * ramp(roll, 0, 1.25)),
    a = 3.6 * roll + 0.7
  const x = body.x + Math.sin(a) * r,
    z = body.z + 1 + Math.cos(a) * r * 0.6
  const lie = span(age, 0.8, 1.3)
  turn.setFromAxisAngle({ x: Math.cos(a), y: 0, z: -Math.sin(a) } as never, lie * (tau / 4))
  const gone = 1 - span(t, 3, 3.25)
  fx.coin.put(
    x,
    ground(g, { x, z }) + 0.06 + 0.36 * (1 - lie),
    z,
    0.5 * gone,
    0.5 * gone,
    0.5 * gone,
    GOLD[0],
    turn,
  )
}
