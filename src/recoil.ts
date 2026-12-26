// A blow that lands shoves the body it hits. The spine, head and arms leave
// their pose as loose weights on the knockout's own solver, and muscles pull
// them back to it. The boots stay planted and the knees give. Only the drawing
// moves. Where a fighter stands and aims is the match's business.
import { Matrix4, Quaternion, Vector3, type Bone } from 'three'
import { BodyPoints, STEP } from './bodyPoints.ts'
import { palm, type Joint } from './fighterArt.ts'
import { settle } from './limbs.ts'
import { look, shown } from './looks.ts'

export const shoves = look('shoves', { title: 'Blows that shove the limbs', on: true, free: true, ms: 0 })

type Rig = Record<Joint, Bone>
const PX = 1 / 375
const HIP = 0,
  NECK = 1,
  CROWN = 2,
  SIDES = [
    { arm: 'armL', hand: 'handL', shoulder: 3, elbow: 4, palm: 5 },
    { arm: 'armR', hand: 'handR', shoulder: 6, elbow: 7, palm: 8 },
  ] as const
const COUNT = 9
// How hard each point is pulled back to the pose, and how much of the blow it
// takes. A hand is light and comes home last.
const PULL = [0.05, 0.03, 0.024, 0.03, 0.016, 0.013, 0.03, 0.016, 0.013]
const TAKES = [0.24, 1, 1.15, 0.95, 0.85, 1.1, 0.95, 0.85, 1.1]
const KEEP = 0.9
const crown = new Vector3(0, 150, 0).multiplyScalar(PX)
const grips = { handL: palm.handL.clone().multiplyScalar(PX), handR: palm.handR.clone().multiplyScalar(PX) }

const chest = new Matrix4(),
  ribs = new Matrix4(),
  limb = new Matrix4(),
  basis = new Matrix4()
const x = new Vector3(),
  y = new Vector3(),
  z = new Vector3(),
  push = new Vector3()
const turned = new Quaternion(),
  half = new Quaternion(),
  own = new Quaternion(),
  torso = new Quaternion(),
  was = new Quaternion(),
  upper = new Quaternion(),
  upperWas = new Quaternion()

// The frame a torso stands in, from its hips, neck and shoulders.
function frame(p: readonly Vector3[], out: Quaternion) {
  x.subVectors(p[SIDES[0].shoulder], p[SIDES[1].shoulder]).normalize()
  y.subVectors(p[NECK], p[HIP]).normalize()
  z.crossVectors(x, y).normalize()
  x.crossVectors(y, z)
  return out.setFromRotationMatrix(basis.makeBasis(x, y, z))
}

export class Recoil {
  // How far the hips are out of their pose. The hero moves the chest and both
  // thighs by this before it plants the feet.
  readonly hips = new Vector3()
  private readonly rig: Rig
  private body?: BodyPoints
  private readonly pose = Array.from({ length: COUNT }, () => new Vector3())
  private readonly last = Array.from({ length: COUNT }, () => new Vector3())
  private readonly blow = new Vector3()
  private side = 1
  private time = 0

  constructor(rig: Rig) {
    this.rig = rig
  }
  get loose() {
    return !!this.body || this.blow.lengthSq() > 0
  }

  // `dx` and `dz` are the way the blow travels, in the fighter's own frame.
  hit(dx: number, dz: number, power: number) {
    if (!shown(shoves)) return
    const far = Math.hypot(dx, dz)
    if (far < 1e-4) return
    this.blow.set(dx / far, 0.22, dz / far).multiplyScalar(power * shoves.strength.value)
    // One shoulder takes more of it, first one and then the other.
    this.side = -this.side
  }

  // Where the pose has every point, in the space of the whole figure. The hips
  // have been carried off by the last frame already, so take that out again.
  private read() {
    const { rig, pose } = this
    for (const name of ['chest', 'ribs', 'head', 'armL', 'armR', 'handL', 'handR'] as const)
      rig[name].updateMatrix()
    chest.copy(rig.chest.matrix)
    ribs.multiplyMatrices(chest, rig.ribs.matrix)
    pose[HIP].setFromMatrixPosition(chest)
    limb.multiplyMatrices(ribs, rig.head.matrix)
    pose[NECK].setFromMatrixPosition(limb)
    pose[CROWN].copy(crown).applyMatrix4(limb)
    for (const { arm, hand, shoulder, elbow, palm } of SIDES) {
      limb.multiplyMatrices(ribs, rig[arm].matrix)
      pose[shoulder].setFromMatrixPosition(limb)
      limb.multiply(rig[hand].matrix)
      pose[elbow].setFromMatrixPosition(limb)
      pose[palm].copy(grips[hand]).applyMatrix4(limb)
    }
    for (const p of pose) p.sub(this.hips)
  }

  private begin() {
    const body = new BodyPoints()
    for (const [i, p] of this.pose.entries()) {
      body.add(p.clone())
      this.last[i].copy(p)
    }
    body.tie(HIP, NECK)
    body.tie(NECK, CROWN)
    for (const { shoulder, elbow, palm } of SIDES) {
      body.tie(NECK, shoulder)
      body.tie(HIP, shoulder)
      body.tie(shoulder, elbow)
      body.tie(elbow, palm)
      // An arm swings wide of the body, never through it.
      body.tie(HIP, palm, 0.86, Infinity)
      body.tie(CROWN, palm, 0.8, Infinity)
    }
    body.tie(SIDES[0].shoulder, SIDES[1].shoulder)
    this.body = body
    this.time = 0
    return body
  }

  // Call once the pose is finished. Costs nothing while nobody has been hit.
  update(dt: number) {
    if (!this.loose) return
    this.read()
    const { pose, last, blow } = this
    const body = this.body ?? this.begin()
    if (blow.lengthSq()) {
      for (let i = 0; i < COUNT; i++) {
        const side = SIDES[0].shoulder <= i && i <= SIDES[0].palm ? 1 : i >= SIDES[1].shoulder ? -1 : 0
        body.was[i].addScaledVector(blow, -STEP * TAKES[i] * (1 + 0.45 * side * this.side))
      }
      blow.set(0, 0, 0)
    }
    // Go along with the pose, so that only the blow is left to pull against.
    for (let i = 0; i < COUNT; i++) {
      push.subVectors(pose[i], last[i])
      body.at[i].add(push)
      body.was[i].add(push)
      last[i].copy(pose[i])
    }
    this.time += Math.min(dt, 0.1)
    while (this.time >= STEP) {
      this.time -= STEP
      for (let i = 0; i < COUNT; i++) {
        body.coast(i, KEEP)
        body.at[i].lerp(pose[i], PULL[i])
      }
      for (let pass = 0; pass < 3; pass++) body.relax()
    }
    let out = 0
    for (let i = 0; i < COUNT; i++)
      out = Math.max(
        out,
        body.at[i].distanceToSquared(pose[i]),
        40 * body.at[i].distanceToSquared(body.was[i]),
      )
    if (out < 1e-5) return this.rest()
    this.hips.subVectors(body.at[HIP], pose[HIP])
    // Knees give way under a shove. Nobody is lifted off their boots.
    this.hips.y = Math.min(0, this.hips.y) - 0.35 * Math.hypot(this.hips.x, this.hips.z)
    this.bend(body.at)
  }

  // Turn each bone by as much as its points have left the pose.
  private bend(at: readonly Vector3[]) {
    const { rig, pose } = this
    torso.copy(rig.chest.quaternion).multiply(rig.ribs.quaternion)
    frame(at, turned).multiply(frame(pose, own).invert())
    was.copy(torso)
    torso.premultiply(turned)
    // The waist takes part of the turn, and the ribs the rest.
    half.identity().slerp(turned, 0.4)
    rig.chest.quaternion.premultiply(half)
    rig.ribs.quaternion.copy(rig.chest.quaternion).invert().multiply(torso)
    settle(rig, 'ribs')
    this.aim(rig.head, was, torso, NECK, CROWN, at)
    for (const { arm, hand, shoulder, elbow, palm } of SIDES) {
      upperWas.copy(was).multiply(rig[arm].quaternion)
      this.aim(rig[arm], was, torso, shoulder, elbow, at)
      upper.copy(torso).multiply(rig[arm].quaternion)
      this.aim(rig[hand], upperWas, upper, elbow, palm, at)
    }
  }
  private aim(bone: Bone, before: Quaternion, now: Quaternion, a: number, b: number, at: readonly Vector3[]) {
    x.subVectors(this.pose[b], this.pose[a]).normalize()
    y.subVectors(at[b], at[a]).normalize()
    bone.quaternion
      .premultiply(before)
      .premultiply(turned.setFromUnitVectors(x, y))
      .premultiply(own.copy(now).invert())
  }

  rest() {
    this.body = undefined
    this.blow.set(0, 0, 0)
    this.hips.set(0, 0, 0)
  }
}
