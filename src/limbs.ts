import { Euler, Quaternion, Vector3, type Bone } from 'three'
import { hinges, type Hinge, type Joint } from './fighterArt.ts'

const total = new Quaternion(),
  pivot = new Quaternion()
const yaw = new Euler(),
  offset = new Vector3(),
  pole = new Vector3(),
  knee = new Vector3()

// Solve a two-link leg against an ankle target in model space. The knee
// tries to face the toe and the sole can roll without affecting the hip.
// `goal` is used up.
export function plant(
  thigh: Bone,
  shin: Bone,
  foot: Bone,
  goal: Vector3,
  angle: number,
  pitch: number,
  slope?: Quaternion,
) {
  const a = shin.position.length()
  const b = foot.position.length()
  const maxHeight = Math.sqrt(
    Math.max(0, (a + b - 1e-5) ** 2 - (goal.x - thigh.position.x) ** 2 - (goal.z - thigh.position.z) ** 2),
  )
  thigh.position.y = Math.min(thigh.position.y, goal.y + maxHeight)
  goal.sub(thigh.position)
  const d = Math.min(a + b - 1e-5, Math.max(a - b + 1e-5, goal.length()))
  goal.normalize()
  pole.set(Math.sin(angle), 0, Math.cos(angle))
  pole.addScaledVector(goal, -pole.dot(goal)).normalize()
  const along = (d * d + a * a - b * b) / (2 * d)
  knee
    .copy(goal)
    .multiplyScalar(along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
  goal.multiplyScalar(d).sub(knee)
  thigh.quaternion.setFromUnitVectors(offset.copy(shin.position).normalize(), knee.normalize())
  pivot.setFromUnitVectors(offset.copy(foot.position).normalize(), goal.normalize())
  shin.quaternion.copy(total.copy(thigh.quaternion).invert()).multiply(pivot)
  foot.quaternion.setFromEuler(yaw.set(pitch, angle, 0, 'YXZ'))
  if (slope) foot.quaternion.premultiply(slope)
  foot.quaternion.premultiply(pivot.invert())
}

// Turn a bone about its hinge instead of the origin it shares with its parent.
export function settle(rig: Record<Joint, Bone>, name: Hinge) {
  const bone = rig[name]
  const { at } = hinges[name]
  bone.position.copy(at).sub(offset.copy(at).applyQuaternion(bone.quaternion))
}
export function bend(rig: Record<Joint, Bone>, name: Hinge, pitch: number, turn: number, roll: number) {
  rig[name].quaternion.setFromEuler(yaw.set(pitch, turn, roll, 'YXZ'))
  settle(rig, name)
}
