// Motion warping. A swing is drawn once, straight ahead, and bent on its way
// so that it passes through whoever it strikes. The whole body does the
// reaching: the hips go first, then the waist, the shoulder and the elbow, each
// taking its share. Only the drawing bends. The match has already decided who
// was hit.
import { Quaternion, Vector3, type Bone } from 'three'
import type { Joint } from './fighterArt.ts'
import { settle } from './limbs.ts'
import { look } from './looks.ts'

export const lunges = look('lunges', {
  title: 'Swings that bend to what they hit',
  on: true,
  free: true,
  ms: 0,
})

type Rig = Record<Joint, Bone>
// Whoever is being struck: the middle of the body, and how wide it is.
export type Prey = { x: number; y: number; z: number; r: number }

// From the hips out. `share` is how much of the way each one turns at a time,
// and `most` how far it may leave its pose in radians.
type Link = { joint: Joint; share: number; most: number }
const ARM: readonly Link[] = [
  { joint: 'chest', share: 0.16, most: 0.34 },
  { joint: 'ribs', share: 0.24, most: 0.42 },
  { joint: 'armR', share: 0.5, most: 1 },
  { joint: 'handR', share: 0.3, most: 0.7 },
]
export const LEFT = ARM.map((link) => ({ ...link, joint: link.joint.replace(/R$/, 'L') as Joint }))
export const RIGHT = ARM

const at = Array.from({ length: 5 }, () => new Vector3()),
  world = Array.from({ length: 5 }, () => new Quaternion())
const end = new Vector3(),
  from = new Vector3(),
  to = new Vector3()
const turn = new Quaternion(),
  parent = new Quaternion()
const none = new Quaternion()

// Where every joint of the chain is, and what hangs off the end of it.
function follow(rig: Rig, chain: readonly Link[], tip: Vector3) {
  let up = none
  end.set(0, 0, 0)
  chain.forEach(({ joint }, i) => {
    const bone = rig[joint]
    at[i].copy(bone.position).applyQuaternion(up).add(end)
    end.copy(at[i])
    up = world[i].copy(up).multiply(bone.quaternion)
  })
  return end.add(from.copy(tip).applyQuaternion(up))
}

// Turn a chain of joints, nearest the hand first, until `tip` is at `goal`.
// Both are measured from the hips' own parent. Returns how far it fell short.
export function reachFor(rig: Rig, chain: readonly Link[], tip: Vector3, goal: Vector3, passes = 4) {
  for (let pass = 0; pass < passes; pass++)
    for (let i = chain.length - 1; i >= 0; i--) {
      const hand = follow(rig, chain, tip)
      from.copy(hand).sub(at[i])
      to.copy(goal).sub(at[i])
      if (from.lengthSq() < 1e-6 || to.lengthSq() < 1e-6) continue
      const { joint, share, most } = chain[i]
      turn.setFromUnitVectors(from.normalize(), to.normalize())
      const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)))
      if (angle < 1e-4) continue
      turn.slerp(none, 1 - Math.min(share, most / passes / angle))
      // The turn is in the space of the whole figure. Take it into the joint's own.
      parent.copy(i ? world[i - 1] : none)
      rig[joint].quaternion.premultiply(parent).premultiply(turn).premultiply(parent.invert())
      if (joint === 'ribs') settle(rig, 'ribs')
    }
  return follow(rig, chain, tip).distanceTo(goal)
}

const goal = new Vector3(),
  hand = new Vector3()
export class Lunge {
  // How far the hips go out to meet the blow. The legs are planted from there.
  readonly hips = new Vector3()
  // How far into the blow it is, 0 to 1 and back.
  private weight = 0
  private readonly prey = new Vector3()

  // Before the legs are posed. `yaw` and `scale` are the fighter's own, and
  // `span` is how far the weapon reaches from the hips without trying.
  aim(
    prey: Prey | undefined,
    root: { x: number; y: number; z: number },
    yaw: number,
    scale: number,
    blow: number,
    span: number,
  ) {
    this.weight = 0
    this.hips.set(0, 0, 0)
    if (!prey || blow < 0.01) return
    const c = Math.cos(yaw),
      s = Math.sin(yaw)
    const dx = (prey.x - root.x) / scale,
      dz = (prey.z - root.z) / scale
    this.prey.set(dx * c - dz * s, (prey.y - root.y) / scale, dx * s + dz * c)
    const far = Math.hypot(this.prey.x, this.prey.z)
    // Nobody swings at what has got behind them.
    if (far < 1e-3 || this.prey.z < 0.1 * far) return
    // Stop at the near side of the body, not in the middle of it.
    const near = Math.max(0.35, far - (0.7 * prey.r) / scale)
    this.prey.x *= near / far
    this.prey.z *= near / far
    this.weight = blow * blow * (3 - 2 * blow) * Math.min(1, lunges.strength.value)
    const step = this.weight * Math.min(0.3, Math.max(0, near - span))
    this.hips.set((this.prey.x / near) * step, -0.3 * step, (this.prey.z / near) * step)
  }

  // After the arms are posed.
  bend(rig: Rig, tip: Vector3) {
    if (!this.weight) return
    hand.copy(follow(rig, RIGHT, tip))
    goal.lerpVectors(hand, this.prey, this.weight)
    reachFor(rig, RIGHT, tip, goal)
  }
}
