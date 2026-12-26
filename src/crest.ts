import { MathUtils, Quaternion, Vector3, type Bone } from 'three'
import { hinges, type Joint } from './fighterArt.ts'
import { bend, settle } from './limbs.ts'
import { look, shown } from './looks.ts'

export const bristles = look('bristles', { title: 'Brush hair that bends', on: true, free: true })

const STIFF = 210,
  DAMP = 13
const now = new Vector3(),
  lag = new Vector3()
const world = new Quaternion()

// Carry a loose end towards where it belongs, on a spring.
function trail(tip: Vector3, speed: Vector3, home: Vector3, stiff: number, damp: number, dt: number) {
  const steps = Math.ceil(dt * 120)
  const h = steps ? dt / steps : 0
  for (let i = 0; i < steps; i++) {
    speed.addScaledVector(lag.subVectors(home, tip), stiff * h).multiplyScalar(Math.exp(-damp * h))
    tip.addScaledVector(speed, h)
  }
}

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
    trail(this.tip, this.speed, now, STIFF, DAMP, dt)
    lag.subVectors(this.tip, now).divideScalar(scale).applyQuaternion(head.getWorldQuaternion(world).invert())
    const lean = (x: number) => MathUtils.clamp(x * 1.5, -0.55, 0.55)
    bend(this.rig, 'crest', lean(lag.z), 0, lean(-lag.x))
  }
}

const HAIR = hinges.tuft.along.length()
const SOFT = 120,
  SLOW = 7.5
const straight = hinges.tuft.along.clone().normalize()
// The hair of a brush is one lock. It hangs back as the staff is swung, whips
// past and springs straight.
export class Bristles {
  private readonly rig: Record<Joint, Bone>
  private readonly tip = new Vector3()
  private readonly speed = new Vector3()
  private loose = false

  constructor(rig: Record<Joint, Bone>) {
    this.rig = rig
  }
  update(dt: number) {
    const { prop, tuft } = this.rig
    if (!shown(bristles)) {
      this.loose = false
      tuft.quaternion.identity()
      return settle(this.rig, 'tuft')
    }
    prop.updateWorldMatrix(true, false)
    now.copy(hinges.tuft.at).add(hinges.tuft.along).applyMatrix4(prop.matrixWorld)
    const scale = prop.getWorldScale(lag).y
    if (!this.loose || this.tip.distanceTo(now) > 2.5 * scale) {
      this.tip.copy(now)
      this.speed.set(0, 0, 0)
      this.loose = true
    }
    trail(this.tip, this.speed, now, SOFT, SLOW, dt)
    lag.subVectors(this.tip, now).divideScalar(scale).applyQuaternion(prop.getWorldQuaternion(world).invert())
    // It bends about halfway over and no further. Hair has a root.
    lag.addScaledVector(straight, -lag.dot(straight)).clampLength(0, 0.9 * HAIR)
    now.copy(hinges.tuft.along).add(lag).normalize()
    tuft.quaternion.setFromUnitVectors(straight, now)
    settle(this.rig, 'tuft')
  }
}
