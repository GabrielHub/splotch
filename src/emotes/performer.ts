import {
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Euler,
  Vector3,
  type BufferGeometry,
  type Object3D,
  type Bone,
} from 'three'
import { left, right } from '../arms.ts'
import { guitar } from '../arsenal.ts'
import { joints, palm, type Joint } from '../fighterArt.ts'
import { bend, plant, settle } from '../limbs.ts'
import type { Hold } from '../wardrobe.ts'
import { Clearance } from './clear.ts'
import { PLANT, blank, channels, duration, landed, sample, type Hit, type Move, type Pose } from './pose.ts'

type Rig = Record<Joint, Bone>
const PX = 1 / 375
const TAU = Math.PI * 2
const HIP = 330 * PX,
  THIGH = [48 * PX, 325 * PX],
  ANKLE = 121 * PX,
  STANCE = 0.235
const moving: Joint[] = [
  'chest',
  'ribs',
  'head',
  'armL',
  'armR',
  'handL',
  'handR',
  'fistL',
  'fistR',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'footL',
  'footR',
]
const neck = new Vector3(0, 179, 0).multiplyScalar(PX)
const grip = palm.handR.clone().multiplyScalar(PX)
let guitarModel: Mesh | undefined
const shoulders = { armL: new Vector3(103, 92, 0), armR: new Vector3(-103, 92, 0) }
const elbows = { armL: new Vector3(59, -65, 8), armR: new Vector3(-59, -65, 8) }
for (const at of [...Object.values(shoulders), ...Object.values(elbows)]) at.multiplyScalar(PX)

const euler = new Euler()
const v = new Vector3(),
  up = new Vector3(),
  front = new Vector3(),
  side = new Vector3(),
  held = new Vector3(),
  rest = new Vector3(),
  goal = new Vector3()
const q = new Quaternion(),
  worn = new Quaternion(),
  spin = new Quaternion()
const m = new Matrix4(),
  torso = new Matrix4(),
  wrist = new Matrix4()

// Point both halves of an arm. The thumb keeps to the inside of the elbow, so
// a raised fist turns its knuckles out and a lowered one rests thumb forward.
function reach(rig: Rig, tag: 'L' | 'R', arm: number[], fist: number[], target?: Vector3, weight = 1) {
  const s = tag === 'L' ? 1 : -1
  const upper = rig[`arm${tag}`],
    hand = rig[`hand${tag}`]
  const [out, high, ahead, fout, fhigh, fahead, roll, shrug, stretch] = arm
  upper.position.copy(shoulders[`arm${tag}`])
  upper.position.y += shrug
  upper.position.x -= s * shrug * 0.4
  v.set(s * out, high, ahead).normalize()
  front.set(s * fout, fhigh, fahead).normalize()
  hand.position.copy(elbows[`arm${tag}`]).multiplyScalar(1 + stretch)
  if (target) {
    // Reach the fret or pick in the torso's frame. Keep the wrist and forearm
    // together and let the sleeve take up the difference between outfits.
    target.sub(upper.position).addScaledVector(front, -grip.length())
    v.multiplyScalar(hand.position.length()).lerp(target, weight)
    hand.position.setLength(v.length())
    v.normalize()
  }
  upper.quaternion.setFromUnitVectors(rest.copy(elbows[`arm${tag}`]).normalize(), v)
  up.copy(v).multiplyScalar(-1)
  up.z += 0.4 * (1 - Math.abs(front.z))
  up.addScaledVector(front, -up.dot(front)).normalize()
  up.applyAxisAngle(front, -s * roll)
  side.crossVectors(up, front)
  q.setFromRotationMatrix(m.makeBasis(side, up, front))
  hand.quaternion
    .copy(q)
    .multiply(s === 1 ? left : right)
    .premultiply(spin.copy(upper.quaternion).invert())
  // Turn the mitt in the glove's own frame, where pitch lifts the knuckles.
  const glove = s === 1 ? left : right
  const mitt = rig[`fist${tag}`]
  mitt.quaternion
    .copy(glove)
    .invert()
    .multiply(q.setFromEuler(euler.set(-fist[0], s * fist[1], s * fist[2], 'YXZ')))
    .multiply(glove)
  settle(rig, `fist${tag}`)
}

// How a weapon stands on its own: which way it points in the hand, how far it
// reaches from the grip and how deep it sinks into the ground.
type Stand = { turn: Quaternion; at: Vector3 }
const stands = new WeakMap<BufferGeometry, Stand>()
const glove = (x: number, y: number, z: number) => new Vector3(0.8 * x - 0.6 * z, -0.6 * x - 0.8 * z, y)
function standing(geometry: BufferGeometry, hold: Hold, name: string): Stand {
  let made = stands.get(geometry)
  if (made) return made
  // Blades go in point first. Barrels and stamps rest on the end that prints.
  const lean = hold === 'blade' ? 0.68 : hold === 'pole' ? -0.42 : 0
  const long = hold === 'blade' || hold === 'pole' || name === 'Slingshot'
  const axis = long ? glove(0, Math.cos(lean), Math.sin(lean)) : glove(0, 0, 1)
  const down = hold !== 'pole' && name !== 'Slingshot'
  const face = glove(1, 0, 0)
  if (hold === 'blade') face.applyAxisAngle(axis, 0.42)
  const basis = (y: Vector3, z: Vector3) =>
    new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z))
  // Lean the tall ones back so the handle stays below the faces in the back
  // row. Measure the lowest point after the tilt, including the pen line.
  const tilt = hold === 'blade' ? -0.86 : hold === 'pole' ? -0.68 : 0
  const turn = new Quaternion()
    .setFromAxisAngle(new Vector3(1, 0, 0), tilt)
    .multiply(basis(new Vector3(0.1, down ? -1 : 1, 0).normalize(), new Vector3(0, 0, 1)))
    .multiply(basis(axis, face).invert())
  const { position, skinIndex } = geometry.attributes
  const index = geometry.index!
  const prop = joints.indexOf('prop')
  const elbow = new Vector3(-162, 357, 8).multiplyScalar(PX)
  let low = 0
  const p = new Vector3()
  for (let i = 0; i < index.count; i++) {
    const n = index.getX(i)
    if (skinIndex.getX(n) !== prop) continue
    p.fromBufferAttribute(position, n).sub(elbow).sub(grip).applyQuaternion(turn)
    low = Math.max(low, -p.y)
  }
  const sink = hold === 'blade' || name === 'Slingshot' ? 0.05 : 0.01
  made = {
    turn,
    at: new Vector3(PLANT.x, low - sink, PLANT.z + low * Math.tan(tilt)),
  }
  stands.set(geometry, made)
  return made
}

// How far a fighter has to go to be out of sight, to their left and upwards.
export type Room = { side: number; up: number }
// The same, as the moves have it.
const OFFSTAGE: Room = { side: 2.7, up: 3.3 }
const further = (v: number, usual: number, room: number) =>
  v * (1 + (Math.max(0, room / usual - 1) * Math.abs(v)) / usual)

export class Performer {
  move?: Move
  // Where the move has got to: beats for a dance, seconds for an entrance.
  time = 0
  private weight = 0
  // The pose another move was in when this one took over, and how much is left of it.
  private readonly last: Pose = blank()
  private trace = 0
  private planting = false
  private readonly wasWorn = new Quaternion()
  private readonly wasStood = new Quaternion()
  private room = OFFSTAGE
  private readonly pose: Pose = blank()
  private readonly before = moving.map(() => ({ at: new Vector3(), turn: new Quaternion() }))
  private readonly figure: Object3D
  private readonly rig: Rig
  private readonly geometry: BufferGeometry
  private readonly hold: Hold
  private readonly weapon?: string
  private readonly clearance: Clearance
  private guitar?: Mesh

  constructor(figure: Object3D, rig: Rig, geometry: BufferGeometry, hold: Hold, weapon?: string) {
    this.figure = figure
    this.rig = rig
    this.geometry = geometry
    this.hold = hold
    this.weapon = weapon === 'Gloves' ? undefined : weapon
    this.clearance = new Clearance(rig, figure, geometry)
  }

  // An entrance owns the first frame. A dance eases in from the idle stance.
  // A move that takes over from another carries on from wherever that one was.
  // `at` skips ahead, or waits when it is below zero.
  start(move: Move, cut = false, at = 0, room = OFFSTAGE) {
    this.trace = this.move && !cut ? 1 : 0
    if (this.trace) for (const name of channels) this.last[name] = [...this.pose[name]]
    else {
      this.weight = cut ? 1 : 0
      this.clearance.reset()
    }
    this.move = move
    this.time = at
    this.room = room
  }
  // Out of sight for good.
  get gone() {
    return !!this.move?.exit && this.time >= duration(this.move)
  }
  stop() {
    this.move = undefined
    this.weight = this.trace = 0
    this.figure.position.set(0, 0, 0)
    this.figure.quaternion.identity()
    if (this.guitar) this.guitar.visible = false
    for (const name of ['ribs', 'fistL', 'fistR', 'prop'] as const) bend(this.rig, name, 0, 0, 0)
    this.rig.head.scale.setScalar(1)
    this.rig.head.position.copy(neck)
    this.rig.armL.position.copy(shoulders.armL)
    this.rig.armR.position.copy(shoulders.armR)
    this.rig.handL.position.copy(elbows.armL)
    this.rig.handR.position.copy(elbows.armR)
  }

  // Lay the move over whatever pose the rig already has. `step` is how far the
  // move advances and `dt` is real time, which paces the blends.
  update(step: number, dt: number): Hit[] {
    const { move, rig, figure } = this
    if (!move) return []
    const from = this.time
    this.time += step
    const end = duration(move)
    if (move.loop === undefined && !move.exit && this.time >= end) {
      this.stop()
      return landed(move, from, this.time)
    }
    this.weight = Math.min(1, this.weight + dt * 4)
    // Hand an entrance back to the idle stance over its last moments.
    const leave = move.loop === undefined && !move.exit ? Math.min(1, (end - this.time) / 0.3) : 1
    const mix = Math.min(this.weight, leave)
    const k = mix * mix * (3 - 2 * mix)
    moving.forEach((name, i) => {
      this.before[i].at.copy(rig[name].position)
      this.before[i].turn.copy(rig[name].quaternion)
    })
    const pose = sample(move, this.time, this.pose)
    if (this.trace) this.follow(dt)
    this.apply(pose, k)
    if (k < 1)
      moving.forEach((name, i) => {
        const bone = rig[name]
        const { at, turn } = this.before[i]
        bone.position.lerpVectors(at, v.copy(bone.position), k)
        bone.quaternion.copy(q.copy(turn).slerp(worn.copy(bone.quaternion), k))
      })
    figure.position.y += this.clearance.sunk() * k
    this.clearance.arms(k, dt)
    this.carry(pose)
    const { stand, toss } = pose
    const gripped = Math.max(0, 1 - Math.max(4 * stand[0], 8 * toss[0]))
    this.clearance.wrist(k * Math.max(0, 1 - stand[0] ** 3), gripped)
    return landed(move, from, this.time)
  }

  // Ease out of the last move. Whole turns don't count.
  private follow(dt: number) {
    this.trace = Math.max(0, this.trace - dt * 4.5)
    const k = this.trace * this.trace * (3 - 2 * this.trace)
    for (const name of channels) {
      const round = name === 'turn' ? TAU : name === 'whirl' ? 1 : 0
      this.pose[name].forEach((v, i) => {
        const gap = this.last[name][i] - v
        this.pose[name][i] = v + k * (round ? gap - Math.round(gap / round) * round : gap)
      })
    }
  }

  private apply(pose: Pose, k: number) {
    const { rig, figure } = this
    const { travel, turn, pivot, hip, body, ribs, head, squash } = pose
    // Whole turns are done with, so only what is left of one unwinds.
    const [flip, about, tilt] = turn.map((a) => a - Math.round(a / TAU) * TAU * (k < 1 ? 1 : 0))
    figure.quaternion.setFromEuler(euler.set(flip * k, about * k, tilt * k, 'YZX'))
    v.set(0, pivot[0], 0)
    figure.position.copy(v).sub(rest.copy(v).applyQuaternion(figure.quaternion))
    figure.position.x += further(travel[0], OFFSTAGE.side, this.room.side) * k
    figure.position.y += further(travel[1], OFFSTAGE.up, this.room.up) * k
    figure.position.z += travel[2] * k

    rig.chest.position.set(hip[0], HIP + hip[1], hip[2])
    rig.chest.quaternion.setFromEuler(euler.set(body[0], body[1], body[2], 'YXZ'))
    bend(rig, 'ribs', ribs[0], ribs[1], ribs[2])
    rig.head.quaternion.setFromEuler(euler.set(head[0], head[1], head[2], 'YXZ'))
    // A nodding helmet rides up on the collar instead of sinking into it.
    const nod = Math.abs(head[0]),
      loll = Math.abs(head[2])
    rig.head.position.copy(neck)
    rig.head.position.y += k * (0.2 * nod + 0.2 * loll + 0.1 * Math.max(0, pose.squash[0]))
    const s = squash[0] * k
    rig.head.scale.set(1 + s * 0.45, 1 - s, 1 + s * 0.45)
    const [size, angle, fret, stroke] = pose.guitar
    if (size > 0) {
      if (!this.guitar) {
        guitarModel ??= new Mesh(guitar(), new MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
        this.guitar = guitarModel.clone()
        this.guitar.name = 'Guitar'
        rig.ribs.add(this.guitar)
      }
      const instrument = this.guitar
      instrument.visible = true
      instrument.scale.setScalar(size)
      instrument.position.set(-0.235, 0.03, this.clearance.belly + 0.065)
      instrument.rotation.z = angle
      const playing = Math.min(1, size)
      goal.set(fret, -0.04, 0.03).applyQuaternion(instrument.quaternion).add(instrument.position)
      reach(rig, 'L', pose.armL, pose.fistL, goal, playing)
      goal
        .set(0, 0.145 * stroke, 0.2)
        .applyQuaternion(instrument.quaternion)
        .add(instrument.position)
      reach(rig, 'R', pose.armR, pose.fistR, goal, playing)
    } else {
      if (this.guitar) this.guitar.visible = false
      reach(rig, 'L', pose.armL, pose.fistL)
      reach(rig, 'R', pose.armR, pose.fistR)
    }

    const swivel = 0.6 * body[1]
    for (const tag of ['L', 'R'] as const) {
      const sign = tag === 'L' ? 1 : -1
      const [out, high, ahead, toe, open] = pose[`foot${tag}`]
      const thigh = rig[`thigh${tag}`]
      thigh.position.set(
        hip[0] + sign * THIGH[0] * Math.cos(swivel),
        THIGH[1] + hip[1],
        hip[2] - sign * THIGH[0] * Math.sin(swivel),
      )
      goal.set(sign * (STANCE + out), ANKLE + high + 0.22 * Math.abs(toe), ahead)
      plant(thigh, rig[`shin${tag}`], rig[`foot${tag}`], goal, sign * (0.062 + open), toe)
    }
  }

  // Turn from one way to another by the same side every frame. The shortest side
  // changes when the two are nearly opposite and the hand is still moving.
  private swing(from: Quaternion, to: Quaternion, k: number) {
    if (this.planting && from.dot(this.wasWorn) < 0) from.set(-from.x, -from.y, -from.z, -from.w)
    this.wasWorn.copy(from)
    if (this.planting ? to.dot(this.wasStood) < 0 : to.dot(from) < 0) to.set(-to.x, -to.y, -to.z, -to.w)
    this.wasStood.copy(to)
    this.planting = true
    const angle = Math.acos(Math.max(-1, Math.min(1, from.dot(to))))
    const s = Math.sin(angle)
    if (s < 1e-3) return from.copy(to)
    const a = Math.sin((1 - k) * angle) / s,
      b = Math.sin(k * angle) / s
    return from.set(
      a * from.x + b * to.x,
      a * from.y + b * to.y,
      a * from.z + b * to.z,
      a * from.w + b * to.w,
    )
  }

  // Place the weapon in the fighter's own space, then express that in the
  // hand it hangs from.
  private carry({ stand, toss, whirl }: Pose) {
    const { rig, figure, weapon } = this
    rig.prop.position.set(0, 0, 0)
    rig.prop.quaternion.identity()
    if (!stand[0]) this.planting = false
    if (!weapon || !(stand[0] || toss[0] || whirl[0])) return
    for (const name of ['chest', 'ribs', 'armR', 'handR', 'fistR'] as const) rig[name].updateMatrix()
    torso.multiplyMatrices(rig.chest.matrix, rig.ribs.matrix)
    wrist.copy(torso).multiply(rig.armR.matrix).multiply(rig.handR.matrix).multiply(rig.fistR.matrix)
    held.copy(grip).applyMatrix4(wrist)
    worn.setFromRotationMatrix(wrist)
    const own = standing(this.geometry, this.hold, weapon)
    if (stand[0]) {
      const k = Math.min(1, stand[0])
      // It stays where it was planted while the fighter spins or falls over.
      q.copy(figure.quaternion).invert()
      held.lerp(v.copy(own.at).sub(figure.position).applyQuaternion(q), k)
      this.swing(worn, q.multiply(own.turn), k)
    }
    // Carry it round the outside of the helmet on the way.
    const away = Math.min(1, 5 * Math.max(0, toss[0])) + Math.sin(Math.PI * Math.min(1, stand[0]))
    held.x -= 0.3 * away
    held.y += toss[0] + 0.2 * Math.sin(Math.PI * Math.min(1, stand[0]))
    held.z += 0.25 * away
    worn.premultiply(spin.setFromAxisAngle(v.set(0, 0, 1), whirl[0] * Math.PI * 2))
    // Undo the wrist: prop = wrist⁻¹ · (held, worn) · grip⁻¹.
    q.setFromRotationMatrix(wrist).invert()
    rig.prop.quaternion.copy(q).multiply(worn)
    v.copy(grip).applyQuaternion(worn)
    rig.prop.position.copy(held).sub(v).applyMatrix4(m.copy(wrist).invert())
  }
}
