import { Quaternion, Vector3, type Bone } from 'three'
import { elbow } from './arsenal.ts'

const PX = 1 / 375
const DOWN = new Vector3(0, -1, 0)
const anchor = new Vector3(),
  next = new Vector3()
const world = new Quaternion(),
  swing = new Quaternion()

// One weight on a short cord. It trails the fist, then swings to rest.
export class Dangle {
  private readonly bone: Bone
  private readonly seat: Vector3
  private readonly length: number
  private readonly bob = new Vector3()
  private readonly last = new Vector3()
  private hung = false

  // `at` is the knot in the bind pose, in turnaround pixels.
  constructor(bone: Bone, at: Vector3, length: number) {
    this.bone = bone
    this.seat = at.clone().sub(elbow).multiplyScalar(PX)
    this.length = length
    this.hang()
  }
  hang() {
    this.bone.position.copy(this.seat)
    this.hung = false
  }
  update(dt: number) {
    const hand = this.bone.parent!
    hand.updateWorldMatrix(true, false)
    anchor.copy(this.seat).applyMatrix4(hand.matrixWorld)
    const length = this.length * hand.getWorldScale(next).y
    // A respawn or a camera cut moves the fist farther than any swing could.
    if (!this.hung || this.bob.distanceTo(anchor) > length * 4) {
      this.bob.copy(anchor).addScaledVector(DOWN, length)
      this.last.copy(this.bob)
      this.hung = true
    } else if (dt > 0) {
      const steps = Math.ceil(dt * 60)
      const h = dt / steps
      const drag = Math.exp(-3.2 * h)
      for (let i = 0; i < steps; i++) {
        next.copy(this.bob).sub(this.last).multiplyScalar(drag)
        this.last.copy(this.bob)
        this.bob.add(next)
        this.bob.y -= 14 * h * h
        this.bob.sub(anchor).setLength(length).add(anchor)
      }
    }
    // It never tips past the knot, however hard the arm whips.
    next.copy(this.bob).sub(anchor).normalize()
    next.y = Math.min(next.y, -0.3)
    next.normalize()
    swing.setFromUnitVectors(DOWN, next)
    // Keep its face turned the way the fighter is.
    let root = hand
    while (root.parent && (root as Bone).isBone) root = root.parent as Bone
    this.bone.quaternion
      .copy(hand.getWorldQuaternion(world).invert())
      .multiply(swing)
      .multiply(root.getWorldQuaternion(world))
  }
}
