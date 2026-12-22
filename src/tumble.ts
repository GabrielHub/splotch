import { Matrix4, Quaternion, Vector3, type Bone, type Group } from 'three'
import { equipmentTips, palm, type Joint } from './fighterArt.ts'

const h = 1 / 90
const delta = new Vector3(),
  dir = new Vector3()
const axisX = new Vector3(),
  axisY = new Vector3(),
  axisZ = new Vector3()
const basis = new Matrix4()
const sample = new Vector3()
const anti = new Quaternion(),
  parent = new Quaternion()

/** Verlet ragdoll. On KO the snap-fit shoulders, hips and helmet split off
 * from the chassis. Each released piece retains its own articulated joints. */
export class Tumble {
  private readonly rig: Record<Joint, Bone>
  private points: Vector3[] = []
  private prev: Vector3[] = []
  private floor: number[] = []
  private radii: number[] = []
  private transform: Matrix4
  private chestAlignment = new Quaternion()
  private scale: number
  private ground?: (x: number, z: number) => number
  private links: [number, number, number, number][] = []
  private limbs: [Joint, number, number, Vector3, Quaternion, Joint?, boolean?][] = []
  private tip?: Vector3
  private level: number
  private acc = 0
  private elapsed = 0
  private gravity: number

  constructor(
    root: Group,
    rig: Record<Joint, Bone>,
    vx: number,
    vy: number,
    vz: number,
    held: string | undefined,
    ground?: (x: number, z: number) => number,
    scarf = false,
    kind = 'player',
  ) {
    this.rig = rig
    // The spine of a running beast tilts toward the snout. Cancel its
    // bind-space pitch so a KO starts in the exact animated orientation.
    this.chestAlignment.setFromAxisAngle(
      axisX.set(1, 0, 0),
      -Math.atan2(rig.head.position.z, rig.head.position.y),
    )
    root.updateWorldMatrix(true, true)
    const scale = (this.scale = root.getWorldScale(delta).x)
    this.ground = ground
    this.transform = root.matrixWorld.clone()
    this.gravity = 19 / scale
    const impulse = new Vector3(vx, vy, vz)
      .applyQuaternion(root.getWorldQuaternion(anti).invert())
      .divideScalar(scale)
    const level = (this.level = -root.getWorldPosition(delta).y / scale)
    this.tip = held ? equipmentTips.get(held) : undefined
    const anchor = (name: Joint, radius: number, x = 0, y = 0, z = 0) => {
      const p = root.worldToLocal(rig[name].localToWorld(new Vector3(x, y, z).divideScalar(375)))
      const spin = p.y - 0.85
      const v = delta.set(impulse.z * 0.13 + 2.1, p.x * 2.4, impulse.x * 0.17 + 2.6)
      v.multiplyScalar(spin).add(impulse)
      this.points.push(p)
      this.prev.push(p.clone().addScaledVector(v, -h))
      this.floor.push(level + radius)
      this.radii.push(radius)
    }
    // The furnace and the stump are mostly body. Keep them out of the floor
    // without pushing the crown off at the first step.
    const squat = kind === 'kiln' || kind === 'thicket'
    anchor('chest', kind === 'kiln' ? 0.34 : kind === 'thicket' ? 0.33 : 0.18)
    anchor('head', 0.21)
    anchor('armL', 0.12)
    anchor('armR', 0.12)
    anchor('thighL', 0.14)
    anchor('thighR', 0.14)
    if (kind === 'pouncer') anchor('head', 0.37, 0, 41, 99)
    else if (kind === 'sower') anchor('head', 0.47, 0, 153, -26)
    else if (kind === 'arcwing') anchor('head', 0.26, 0, 50, 40)
    else if (kind === 'kiln') anchor('head', 0.28, 0, 50)
    else if (kind === 'thicket') anchor('head', 0.37, 0, 90)
    else anchor('head', 0.34, 0, 113)
    anchor('handL', 0.093)
    anchor('handR', 0.093)
    anchor('shinL', 0.101)
    anchor('shinR', 0.101)
    if (kind === 'arcwing') {
      anchor('handL', 0.18, 68, -182, -172)
      anchor('handR', 0.18, -68, -182, -172)
    } else if (squat || kind === 'sower' || kind === 'pouncer') {
      anchor('handL', 0.146, 45, -70, 11)
      anchor('handR', 0.146, -45, -70, 11)
    } else {
      anchor('handL', 0.146, palm.handL.x, palm.handL.y)
      anchor('handR', 0.146, palm.handR.x, palm.handR.y)
    }
    anchor('footL', 0.15)
    anchor('footR', 0.15)
    anchor('footL', 0.14, 33, -75, 51)
    anchor('footR', 0.14, -33, -75, 51)
    const tie = (a: number, b: number, min = 1, max = 1) => {
      const distance = this.points[a].distanceTo(this.points[b])
      this.links.push([a, b, distance * min, distance * max])
    }
    // Duplicate the socket in the exact animated pose and fan the chain away
    // from it. Offset the distal impulse to give each piece angular momentum.
    const angle = Math.atan2(impulse.x, impulse.z)
    const scatter = 0.24 * Math.sin(angle + root.position.x * 0.73 + root.position.z * 0.52)
    const release = (socket: number, chain: number[], x: number, y: number, z: number) => {
      const id = this.points.length
      this.points.push(this.points[socket].clone())
      this.prev.push(this.prev[socket].clone())
      this.floor.push(this.floor[socket])
      this.radii.push(this.radii[socket])
      const burst = Math.min(1.25, 0.66 + Math.hypot(vx, vz) / 12) * (1 + scatter * Math.cos(socket))
      const pieces = [id, ...chain]
      for (let i = 0; i < pieces.length; i++) {
        const torque = (2 * i) / chain.length - 1
        delta.set(
          x + z * scatter + torque * z * 0.5,
          y + torque * x * 0.38,
          z - x * scatter + torque * (1.57 + scatter),
        )
        const point = pieces[i]
        this.prev[point]
          .copy(this.points[point])
          .addScaledVector(impulse, -h)
          .addScaledVector(delta, (-h * burst) / scale)
      }
      return id
    }
    const limb = (joint: Joint, a: number, b: number, parentName?: Joint, loose = false) => {
      tie(a, b)
      const bone = rig[joint]
      const axis = this.points[b].clone().sub(this.points[a]).normalize()
      const rest = bone
        .getWorldQuaternion(new Quaternion())
        .premultiply(root.getWorldQuaternion(anti).invert())
      this.limbs.push([joint, a, b, axis, rest, parentName, loose])
    }
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) tie(i, j)
    limb('head', release(1, [6], -1.32, 2.65, -2.4), 6, 'chest', true)
    for (let i = 0; i < 2; i++) {
      const s = 1 - i * 2
      const upper = i === 0 ? 'armL' : 'armR'
      const thigh = i === 0 ? 'thighL' : 'thighR'
      const shoulder = release(2 + i, [7 + i, 11 + i], s * 3.4, 0.8 + s * 0.62, -1.9 * s)
      const hip = release(4 + i, [9 + i, 13 + i, 15 + i], s * 1.94, 0.87 - s * 0.62, 2.2 * s)
      limb(upper, shoulder, 7 + i, 'chest', true)
      limb(i === 0 ? 'handL' : 'handR', 7 + i, 11 + i, upper)
      limb(thigh, hip, 9 + i, undefined, true)
      limb(i === 0 ? 'shinL' : 'shinR', 9 + i, 13 + i, thigh)
      limb(i === 0 ? 'footL' : 'footR', 13 + i, 15 + i, i === 0 ? 'shinL' : 'shinR')
      tie(shoulder, 11 + i, 0.65, 1.08)
      tie(hip, 13 + i, 0.74, 1.06)
      tie(9 + i, 15 + i, 0.84, 1.1)
    }
    // Allow independent trajectories, keeping the six main shells from
    // settling inside one another after the initial separation.
    const shells = [0, 6, 11, 12, 15, 16]
    for (let i = 0; i < shells.length; i++)
      for (let j = i + 1; j < shells.length; j++) {
        const a = shells[i],
          b = shells[j]
        this.links.push([a, b, this.radii[a] + this.radii[b] + 0.09, Infinity])
      }
    // Keep the knot and the weight of the trailing fabric in the torso
    // solve. The individual folds continue to follow the animated chest.
    if (scarf) {
      const knot = this.points.length
      anchor('tail', 0.088)
      anchor('tail', 0.055, -20, -135, -211)
      for (let i = 0; i < 6; i++) tie(i, knot)
      tie(knot, knot + 1)
      tie(0, knot + 1, 0.49, 1.29)
    }
  }

  private elevation(point: Vector3) {
    if (!this.ground) return this.level
    sample.copy(point).applyMatrix4(this.transform)
    return this.level + this.ground(sample.x, sample.z) / this.scale
  }

  private step() {
    const points = this.points
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      delta.subVectors(p, this.prev[i]).multiplyScalar(0.997)
      this.prev[i].copy(p)
      p.add(delta)
      p.y -= h * h * this.gravity
      this.floor[i] = this.elevation(p) + this.radii[i]
    }
    for (let pass = 0; pass < 6; pass++) {
      for (const [a, b, min, max] of this.links) {
        delta.subVectors(points[b], points[a])
        const l = delta.length()
        if ((l >= min && l <= max) || l < 1e-6) continue
        delta.multiplyScalar(0.5 * (1 - (l < min ? min : max) / l))
        points[a].add(delta)
        points[b].sub(delta)
      }
      for (let i = 0; i < points.length; i++) {
        const p = points[i],
          floor = this.floor[i]
        if (p.y >= floor) continue
        this.prev[i].y = floor - Math.abs(p.y - this.prev[i].y) * 0.34
        this.prev[i].lerp(p, 0.095)
        p.y = floor
      }
    }
  }

  update(dt: number) {
    if (this.elapsed > 3.5) return
    this.elapsed += dt
    this.acc += dt
    while (this.acc >= h) {
      this.step()
      this.acc -= h
    }
    const p = this.points,
      rig = this.rig
    rig.chest.position.copy(p[0])
    axisX.subVectors(p[2], p[3]).normalize()
    axisY.subVectors(p[1], p[0]).normalize()
    axisZ.crossVectors(axisX, axisY).normalize()
    axisX.crossVectors(axisY, axisZ)
    rig.chest.quaternion
      .setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ))
      .multiply(this.chestAlignment)
    for (const [name, a, b, axis, rest, ancestor, loose] of this.limbs) {
      dir.subVectors(p[b], p[a]).normalize()
      const joint = rig[name]
      if (loose) joint.position.copy(p[a])
      // Transport the previous orientation to keep twist continuous as a
      // tumbling piece passes through the opposite side of its launch axis.
      rest.premultiply(anti.setFromUnitVectors(axis, dir)).normalize()
      axis.copy(dir)
      joint.quaternion.copy(rest)
      if (ancestor) {
        parent.copy(rig[ancestor].quaternion)
        if (ancestor === 'armL' || ancestor === 'armR') parent.premultiply(rig.chest.quaternion)
        if (ancestor === 'shinL' || ancestor === 'shinR')
          parent.premultiply(ancestor === 'shinL' ? rig.thighL.quaternion : rig.thighR.quaternion)
        joint.quaternion.premultiply(parent.invert())
        if (loose) joint.position.sub(p[0]).applyQuaternion(parent)
      }
    }
    // A long equipped item needs an additional floor contact. Project its
    // distal end to the floor by rotating at the wrist, preserving length.
    if (this.tip) {
      parent.copy(rig.chest.quaternion).multiply(rig.armR.quaternion)
      const wrist = rig.handR.quaternion
      dir.copy(this.tip).applyQuaternion(wrist).applyQuaternion(parent)
      const minHeight = this.elevation(delta.copy(p[8]).add(dir)) + 0.08 - p[8].y
      if (dir.y < minHeight) {
        delta.set(dir.x, 0, dir.z).setLength(Math.sqrt(Math.max(0, dir.lengthSq() - minHeight ** 2)))
        delta.y = minHeight
        anti.setFromUnitVectors(dir.normalize(), delta.normalize())
        wrist.premultiply(parent).premultiply(anti).premultiply(parent.invert())
      }
    }
  }
}
