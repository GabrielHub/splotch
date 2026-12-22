import { MathUtils, Quaternion, Vector3, type Bone } from 'three'
import { hinges, type Joint } from './fighterArt.ts'
import { bend } from './limbs.ts'

const STIFF = 210,
  DAMP = 13
const now = new Vector3(),
  lag = new Vector3()
const world = new Quaternion()

// Ears and fins trail the helmet on a spring, then flick past upright.
export class Crest {
  private readonly rig: Record<Joint, Bone>
  private readonly tip = new Vector3()
  private readonly speed = new Vector3()
  private loose = false

  constructor(rig: Record<Joint, Bone>) {
    this.rig = rig
  }
  update(dt: number) {
    const { head } = this.rig
    head.updateWorldMatrix(true, false)
    now.copy(hinges.crest.at)
    now.y += 0.3
    now.applyMatrix4(head.matrixWorld)
    const scale = head.getWorldScale(lag).y
    // A respawn or a cut moves the head farther than any swing could.
    if (!this.loose || this.tip.distanceTo(now) > 1.2 * scale) {
      this.tip.copy(now)
      this.speed.set(0, 0, 0)
      this.loose = true
    }
    const steps = Math.ceil(dt * 120)
    const h = steps ? dt / steps : 0
    for (let i = 0; i < steps; i++) {
      this.speed.addScaledVector(lag.subVectors(now, this.tip), STIFF * h).multiplyScalar(Math.exp(-DAMP * h))
      this.tip.addScaledVector(this.speed, h)
    }
    lag.subVectors(this.tip, now).divideScalar(scale).applyQuaternion(head.getWorldQuaternion(world).invert())
    const lean = (x: number) => MathUtils.clamp(x * 1.5, -0.55, 0.55)
    bend(this.rig, 'crest', lean(lag.z), 0, lean(-lag.x))
  }
}
