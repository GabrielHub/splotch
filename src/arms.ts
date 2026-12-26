import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Bone } from 'three'
import { palm, type Joint } from './fighterArt.ts'
import type { Hold } from './wardrobe.ts'

// Undo forearm() in art/fighter.py. In this frame +Z points out of the
// knuckles and +Y is the thumb edge. Both props are rigid in this frame.
function gloveFrame(offset: Vector3) {
  const forward = offset.clone().normalize()
  const up = new Vector3(0, 0, 1)
  return new Quaternion()
    .setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(up, forward), up, forward))
    .invert()
}
export const left = gloveFrame(palm.handL),
  right = gloveFrame(palm.handR)
const axis = new Vector3(),
  rest = new Vector3()
const angles = new Euler(),
  inverse = new Quaternion(),
  aim = new Quaternion()

// The hand bone starts at the elbow. Place the elbow with the upper arm,
// then turn the entire cuff and mitt together in the chest's frame.
export function arm(
  upper: Bone,
  hand: Bone,
  reach: number,
  flare: number,
  pitch: number,
  yaw: number,
  roll: number,
) {
  const side = Math.sign(hand.position.x)
  const radius = Math.cos(flare)
  // Leave a little flex when the fist drops during the follow-through.
  const lift = Math.min(reach, Math.PI / 2 - pitch - 0.08)
  axis.set(side * Math.sin(flare), -radius * Math.cos(lift), radius * Math.sin(lift))
  upper.quaternion.setFromUnitVectors(rest.copy(hand.position).normalize(), axis)
  hand.quaternion
    .setFromEuler(angles.set(pitch, yaw, roll, 'YXZ'))
    .multiply(side === 1 ? left : right)
    .premultiply(inverse.copy(upper.quaternion).invert())
}

// Keep a rail on the fighter's aim even when the torso leans or twists. Blend
// the entire forearm, including the fist, into alignment.
export function level({ chest, ribs, armR, handR }: Record<Joint, Bone>, steady: number) {
  inverse.copy(chest.quaternion).multiply(ribs.quaternion).multiply(armR.quaternion).invert()
  aim.copy(right).premultiply(inverse)
  handR.quaternion.slerp(aim, steady)
}

type Motion = {
  mood?: 'win' | 'lose'
  cheer: number
  idle: number
  breath: number
  swing: number
  sidestep: number
  dash: number
  windup: number
  extension: number
  t: number
  stroke: number
  heavy: boolean
}
export function poseArms(rig: Record<Joint, Bone>, hold: Hold, motion: Motion) {
  const { armL, handL, armR, handR } = rig
  const { mood, cheer, idle, breath, swing, sidestep, dash, windup, extension, t, stroke, heavy } = motion
  const blade = hold === 'blade'
  const rail = hold === 'level'
  const pole = hold === 'pole'
  if (mood === 'win') {
    // Lift from the shoulder, keeping the equipped fist clear of the visor.
    arm(armL, handL, 0.16, 0.93, 0.48, -0.45, 0.2)
    if (blade) arm(armR, handR, 1.17 + 0.22 * cheer, 0.92, 0.28 - 0.18 * cheer, 0.08, 0.42)
    else if (rail) arm(armR, handR, 0.94 + 0.25 * cheer, 0.99, -0.12 - 0.16 * cheer, -0.13, 0.33)
    else if (pole) arm(armR, handR, 0.95 + 0.35 * cheer, 0.95, 0.2 - 0.2 * cheer, 0.1, 0.05)
    else arm(armR, handR, 1.28 + 0.74 * cheer, 1.05, -0.76 - 0.32 * cheer, 0.06, -0.48)
    return
  }
  if (mood === 'lose') {
    arm(armL, handL, 0.16, 0.59, 1.02, -0.04, 0.09)
    arm(armR, handR, 0.16, 0.59, blade ? 0.54 : rail ? 0.4 : 1.02, -0.04, blade ? 0.37 : -0.09)
    return
  }

  const bob = 0.04 * breath
  const stride = swing * (1 - windup - extension)
  const guard = windup + (heavy ? 0.84 : 0.36) * extension
  arm(
    armL,
    handL,
    0.19 + 0.66 * stride - 0.45 * dash + 0.37 * guard,
    0.74 + bob + 0.14 * sidestep + 0.17 * dash + 0.06 * guard,
    0.68 - 0.61 * stride + 0.4 * dash - 0.59 * guard - 0.33 * idle,
    -0.18 - 0.21 * guard - 0.12 * idle,
    0.19 + 0.22 * guard,
  )

  if (blade) {
    // Lead with the elbow. Carry the roll past the peak reach before
    // returning to guard so recovery doesn't replay the cut backwards.
    const sweep = MathUtils.smoothstep(t, 0.04, 0.49)
    const recover = MathUtils.smoothstep(t, heavy ? 0.69 : 0.54, 1)
    const follow = sweep * (1 - recover) * stroke
    const cut = Math.max(extension, follow)
    arm(
      armR,
      handR,
      0.28 - 0.24 * stride + 0.46 * windup + 0.72 * cut,
      0.82 + bob + 0.22 * windup - 0.37 * cut + 0.12 * dash,
      0.23 + 0.12 * stride - 0.1 * idle - 0.46 * windup + 0.33 * extension + 0.08 * follow - 0.38 * dash,
      -0.06 + 0.26 * idle - 0.63 * windup - 0.54 * cut + (heavy ? 0.36 : 0.65) * follow,
      0.28 - 0.14 * idle + 0.25 * windup + 0.22 * cut - 1.39 * follow,
    )
  } else if (rail) {
    const steady = Math.min(1, windup + extension * 1.55)
    arm(
      armR,
      handR,
      0.42 - 0.16 * stride + 0.38 * windup + 0.9 * extension,
      0.79 + bob - 0.26 * extension,
      0.27 + 0.12 * stride - 0.13 * idle - 0.21 * dash,
      -0.06,
      0.16,
    )
    level(rig, steady)
  } else if (pole) {
    // Carry it upright, draw it back, then throw the far end at the target.
    arm(
      armR,
      handR,
      0.34 - 0.22 * stride - 0.2 * dash + 0.12 * idle + 0.3 * windup + 0.85 * extension,
      0.8 + bob - 0.1 * sidestep + 0.24 * windup - 0.34 * extension,
      0.46 + 0.14 * stride + 0.5 * dash - 0.06 * idle - 0.2 * windup + 0.42 * extension,
      0.02 + 0.1 * idle - 0.1 * windup - 0.24 * extension,
      0.06 + 0.24 * windup + 0.1 * extension,
    )
  } else {
    arm(
      armR,
      handR,
      0.24 - 0.61 * stride - 0.4 * dash + 0.4 * idle - 0.42 * windup + 1.1 * extension,
      0.73 + bob - 0.14 * sidestep + 0.23 * windup - 0.47 * extension,
      0.64 + 0.55 * stride + 0.38 * dash - 0.88 * idle - 0.87 * windup - 0.74 * extension,
      0.13 + 0.14 * idle + 0.15 * windup - 0.41 * extension,
      -0.24 - 0.74 * extension,
    )
  }
}
