// How each enemy on the fighters' rig carries itself. All of them walk, wind
// up and hit through the same skeleton as a player, and this bends that into a
// body of their own: a Smudge scuttles, a Blot rolls its weight from foot to
// foot, a Wick runs with its arms in the air. It is read from a long way off
// and above, so every wind-up opens the silhouette before the blow closes it.
import { Quaternion, type Bone } from 'three'
import { arm, level } from '../arms'
import type { Joint } from '../fighterArt'
import { smooth } from './creature'

export type Beat = {
  clock: number
  // 0 to 1: running, winding up, and the blow itself out and back.
  run: number
  windup: number
  strike: number
  // Which leg is forward, -1 to 1, and how far through its pass the other is.
  swing: number
  kick: number
  hit: number
}
// What the legs have to know: how much lower the hips ride, how much wider the
// feet stand, and how high and how long the steps are.
export type Stance = { drop: number; wide: number; high: number; long: number }
type Rig = Record<Joint, Bone>
type Temper = (rig: Rig, b: Beat, out: Stance) => void

const before = new Quaternion(),
  other = new Quaternion()
// Takes the arms from wherever the shared pose has them. The numbers are those
// of `arm`: how far it is raised, how far out, then how the fist is turned.
function arms(rig: Rig, k: number, up: number, out: number, pitch: number, yaw = 0, roll = 0, odd = 0) {
  if (k < 0.004) return
  for (const side of [1, -1]) {
    const upper = side === 1 ? rig.armL : rig.armR,
      hand = side === 1 ? rig.handL : rig.handR
    before.copy(upper.quaternion)
    other.copy(hand.quaternion)
    arm(upper, hand, up + side * odd, out, pitch - side * odd * 0.6, -side * yaw, side * roll)
    before.slerp(upper.quaternion, k)
    other.slerp(hand.quaternion, k)
    upper.quaternion.copy(before)
    hand.quaternion.copy(other)
  }
}
function lean(rig: Rig, pitch: number, roll = 0, turn = 0) {
  rig.chest.rotation.x += pitch
  rig.chest.rotation.z += roll
  rig.chest.rotation.y += turn
}
function look(rig: Rig, pitch: number, roll = 0, turn = 0) {
  rig.head.rotation.x += pitch
  rig.head.rotation.z += roll
  rig.head.rotation.y += turn
}
// Held for a while, then a twitch to somewhere new.
const glance = (t: number, seed: number) => {
  const n = Math.floor(t * 0.9 + seed),
    f = smooth((t * 0.9 + seed - n) / 0.14)
  const spot = (i: number) => Math.sin(i * 12.9898 + seed) * 0.9
  return spot(n - 1) + (spot(n) - spot(n - 1)) * f
}

const tempers: Record<string, Temper> = {
  // Smudge: low and eager, claws trailing, then both of them over its head.
  grunt(rig, { clock, run, windup, strike, swing, kick }, out) {
    const calm = 1 - Math.max(windup, strike)
    out.drop = 0.075 + 0.05 * run + 0.05 * windup + 0.05 * strike
    out.wide = 0.05
    out.high = 1.5
    lean(rig, (0.26 + 0.1 * run) * calm - 0.3 * windup + 0.42 * strike, 0.05 * Math.sin(clock * 2.1) * calm)
    look(rig, -(0.3 + 0.06 * run) * calm + 0.12 * windup - 0.4 * strike, 0.16 * glance(clock, 1) * calm)
    arms(rig, 0.85 * calm, 0.12 - 0.5 * run, 0.95, 0.5 + 0.35 * run, 0.1, 0.1, 0.34 * swing + 0.05 * kick)
    arms(rig, smooth(windup * 1.5), 1.95 + 0.05 * Math.sin(clock * 31), 1.12, -1.05, -0.1, 0.2)
    arms(rig, strike, 0.95, 0.5, 0.35, 0.35, 0.1)
  },
  // Blot: all weight. It rolls over each foot, heaves back and drops on you.
  // Its fists go up in front of its shoulder plates, not through them.
  brute(rig, { clock, run, windup, strike, kick, swing, hit }, out) {
    const calm = 1 - Math.max(windup, strike)
    const heave = Math.sin(clock * 1.5)
    out.drop = 0.05 - 0.05 * windup + 0.17 * strike + 0.03 * run * kick * kick
    out.wide = 0.085 + 0.03 * windup
    out.high = 0.75
    out.long = 0.85
    lean(
      rig,
      (0.15 + 0.03 * heave) * calm - 0.42 * windup + 0.62 * strike + 0.14 * hit,
      -0.17 * kick * run,
      -0.12 * swing,
    )
    look(rig, -0.12 * calm + 0.3 * windup - 0.5 * strike, 0.12 * kick * run)
    arms(rig, 0.8 * calm, 0.18, 1.02 + 0.03 * heave, 0.62, 0.35, 0.28, 0.3 * swing)
    arms(rig, smooth(windup * 1.35), 2.2, 0.6, -1.2 + 0.03 * Math.sin(clock * 27), -0.6, 0)
    arms(rig, strike, 0.62, 0.52, 0.8, 0.3, 0)
  },
  // Spit: never still, looks everywhere, and its own gun kicks it back.
  gunner(rig, { clock, run, windup, strike, kick }, out) {
    const calm = 1 - Math.max(windup, strike)
    out.drop = 0.035 + 0.075 * windup + 0.02 * strike
    out.wide = 0.02 + 0.06 * windup
    out.high = 1.25
    lean(rig, -0.06 * calm + 0.2 * windup - 0.22 * strike, 0.06 * kick * run, 0.12 * glance(clock, 4) * calm)
    look(
      rig,
      -0.12 * windup + 0.24 * strike,
      0.1 * glance(clock + 3, 2) * calm,
      0.42 * glance(clock, 4) * calm,
    )
    level(rig, Math.min(1, windup + strike * 1.55))
  },
  // Wick: a lit fuse with legs. It runs flapping, then shakes itself to bits.
  wick(rig, { clock, run, windup, strike, swing }, out) {
    const calm = 1 - Math.max(windup, strike)
    const shake = windup * windup * Math.sin(clock * 53)
    out.drop = 0.03 + 0.14 * windup - 0.02 * strike
    out.wide = 0.05 * windup
    out.high = 1.9
    lean(rig, 0.2 * run * calm + 0.22 * windup - 0.3 * strike, 0.1 * swing * run + 0.07 * shake, 0.05 * shake)
    look(
      rig,
      -0.16 * run * calm - 0.32 * windup + 0.2 * strike,
      0.17 * Math.sin(clock * 5.3) * calm - 0.12 * shake,
    )
    arms(rig, run * calm, 1.85, 1.02, -0.95, 0.1, 0.35, 0.36 * Math.sin(clock * 19))
    arms(rig, 0.45 * (1 - run) * calm, 0.35, 0.95, 0.25, 0, 0.2, 0.2 * Math.sin(clock * 6))
    arms(rig, smooth(windup * 1.6), 0.5, 0.62, 0.05, 0.7, 0.2, 0.06 * shake)
    arms(rig, strike, 1.7, 1.25, -0.9, -0.2, 0.3)
  },
  // Binder: creeps bent double, then unfolds to twice the height to cast.
  binder(rig, { clock, run, windup, strike, swing }, out) {
    const calm = 1 - Math.max(windup, strike)
    out.drop = 0.12 * calm + 0.03 * strike - 0.01 * windup
    out.wide = -0.02
    out.high = 0.6
    out.long = 0.72
    lean(
      rig,
      (0.36 + 0.02 * Math.sin(clock * 1.7)) * calm - 0.24 * windup + 0.32 * strike,
      0.05 * swing * run,
    )
    look(rig, -0.32 * calm + 0.02 * windup - 0.2 * strike, 0.14 * Math.sin(clock * 0.9) * calm)
    // It wrings its hands.
    arms(rig, 0.85 * calm, 0.62, 0.5, 0.1, 0.75, 0.1, 0.1 * Math.sin(clock * 3.4))
    arms(rig, smooth(windup * 1.3), 1.5 + 0.09 * Math.sin(clock * 9), 1.2, -0.72, -0.35, 0.4)
    arms(rig, strike, 1.25, 0.45, -0.28, 0.12, 0)
  },
  // Shellac: carries its shell like a boulder, pulls its head in and rams.
  shellac(rig, { clock, run, windup, strike, kick, swing, hit }, out) {
    const calm = 1 - Math.max(windup, strike)
    out.drop = 0.09 + 0.12 * windup + 0.06 * strike + 0.1 * hit
    out.wide = 0.08 + 0.02 * windup
    out.high = 0.62
    out.long = 0.8
    lean(
      rig,
      (0.36 + 0.02 * Math.sin(clock * 1.3)) * calm + 0.12 * windup + 0.6 * strike + 0.3 * hit,
      -0.11 * kick * run,
      -0.42 * windup + 0.3 * strike,
    )
    look(
      rig,
      -0.3 * calm + 0.3 * windup - 0.42 * strike + 0.2 * hit,
      0.06 * kick * run,
      0.36 * windup - 0.2 * strike,
    )
    arms(rig, 0.75 * calm, 0.3, 0.9, 0.42, 0.4, 0.2, 0.22 * swing)
    arms(rig, smooth(windup * 1.4), 1.15, 0.6, -0.72, 0.62, 0.1)
    arms(rig, strike, 1.05, 0.5, -0.15, 0.5, 0.1)
  },
}

const plain: Stance = { drop: 0, wide: 0, high: 1, long: 1 }
const stance = { ...plain }
export function temper(kind: string, rig: Rig, beat: Beat): Stance {
  Object.assign(stance, plain)
  tempers[kind]?.(rig, beat, stance)
  return stance
}
