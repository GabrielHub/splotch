import { Matrix4, Quaternion, Vector3, type Bone, type Group } from 'three'
import type { Joint } from './fighterArt.ts'

const h = 1 / 90
const delta = new Vector3(),
  dir = new Vector3()
const axisX = new Vector3(),
  axisY = new Vector3(),
  axisZ = new Vector3()
const basis = new Matrix4()
const anti = new Quaternion(),
  parent = new Quaternion()

/** Verlet ragdoll. Six mutually constrained torso anchors carry articulated
 * limb chains. Start from the exact animated pose to avoid a snap on impact. */
export class Tumble {
  private readonly rig: Record<Joint, Bone>
  private points: Vector3[] = []
  private prev: Vector3[] = []
  private floor: number[] = []
  private links: [number, number, number, number][] = []
  private limbs: [Joint, number, number, Vector3, Quaternion, Joint?][] = []
  private tip?: Vector3
  private level: number
  private acc = 0
  private elapsed = 0
  private gravity: number

  constructor(root: Group, rig: Record<Joint, Bone>, vx: number, vy: number, vz: number, role: string) {
    this.rig = rig
    root.updateWorldMatrix(true, true)
    const scale = root.getWorldScale(delta).x
    this.gravity = 19 / scale
    const impulse = new Vector3(vx, vy, vz)
      .applyQuaternion(root.getWorldQuaternion(anti).invert())
      .divideScalar(scale)
    const level = (this.level = -root.getWorldPosition(delta).y / scale)
    if (role === 'warrior') this.tip = new Vector3(-348, 464, 57).divideScalar(375)
    if (role === 'ranger') this.tip = new Vector3(-47, -9, 309).divideScalar(375)
    const anchor = (name: Joint, radius: number, x = 0, y = 0, z = 0) => {
      const p = root.worldToLocal(rig[name].localToWorld(new Vector3(x, y, z).divideScalar(375)))
      const spin = p.y - 0.85
      const v = delta.set(impulse.z * 0.13 + 2.1, p.x * 2.4, impulse.x * 0.17 + 2.6)
      v.multiplyScalar(spin).add(impulse)
      this.points.push(p)
      this.prev.push(p.clone().addScaledVector(v, -h))
      this.floor.push(level + radius)
    }
    anchor('chest', 0.18)
    anchor('head', 0.21)
    anchor('armL', 0.12)
    anchor('armR', 0.12)
    anchor('thighL', 0.14)
    anchor('thighR', 0.14)
    anchor('head', 0.34, 0, 113)
    anchor('handL', 0.093)
    anchor('handR', 0.093)
    anchor('shinL', 0.101)
    anchor('shinR', 0.101)
    anchor('handL', 0.146, 45, -70, 11)
    anchor('handR', 0.146, -45, -70, 11)
    anchor('shinL', 0.185, 35, -137, 12)
    anchor('shinR', 0.185, -35, -137, 12)
    const tie = (a: number, b: number, min = 1, max = 1) => {
      const distance = this.points[a].distanceTo(this.points[b])
      this.links.push([a, b, distance * min, distance * max])
    }
    const limb = (joint: Joint, a: number, b: number, parentName?: Joint) => {
      tie(a, b)
      const bone = rig[joint]
      const local = bone.worldToLocal(root.localToWorld(this.points[b].clone()))
      const rest = bone.quaternion.clone()
      this.limbs.push([joint, a, b, local.normalize().applyQuaternion(rest), rest, parentName])
    }
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) tie(i, j)
    limb('head', 1, 6, 'chest')
    tie(0, 6, 0.88, 1.02)
    for (let i = 0; i < 2; i++) {
      const upper = i === 0 ? 'armL' : 'armR'
      const thigh = i === 0 ? 'thighL' : 'thighR'
      limb(upper, 2 + i, 7 + i, 'chest')
      limb(i === 0 ? 'handL' : 'handR', 7 + i, 11 + i, upper)
      limb(thigh, 4 + i, 9 + i)
      limb(i === 0 ? 'shinL' : 'shinR', 9 + i, 13 + i, thigh)
      tie(2 + i, 11 + i, 0.52, 1.25)
      tie(4 + i, 13 + i, 0.64, 1.05)
      tie(0, 11 + i, 0.7, 1.65)
      tie(1, 13 + i, 0.78, 1.1)
    }
    tie(13, 14, 0.72, 2)
  }

  private step() {
    const points = this.points
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      delta.subVectors(p, this.prev[i]).multiplyScalar(0.997)
      this.prev[i].copy(p)
      p.add(delta)
      p.y -= h * h * this.gravity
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
    rig.thighL.position.copy(p[4])
    rig.thighR.position.copy(p[5])
    axisX.subVectors(p[2], p[3]).normalize()
    axisY.subVectors(p[1], p[0]).normalize()
    axisZ.crossVectors(axisX, axisY).normalize()
    axisX.crossVectors(axisY, axisZ)
    rig.chest.quaternion.setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ))
    for (const [name, a, b, axis, rest, ancestor] of this.limbs) {
      dir.subVectors(p[b], p[a]).normalize()
      if (ancestor) {
        parent.copy(rig[ancestor].quaternion)
        if (ancestor === 'armL' || ancestor === 'armR') parent.premultiply(rig.chest.quaternion)
        dir.applyQuaternion(parent.invert())
      }
      rig[name].quaternion.setFromUnitVectors(axis, dir).multiply(rest)
    }
    // A long equipped item needs an additional floor contact. Project its
    // distal end to the floor by rotating at the wrist, preserving length.
    if (this.tip) {
      parent.copy(rig.chest.quaternion).multiply(rig.armR.quaternion)
      const wrist = rig.handR.quaternion
      dir.copy(this.tip).applyQuaternion(wrist).applyQuaternion(parent)
      const minHeight = this.level + 0.08 - p[8].y
      if (dir.y < minHeight) {
        delta.set(dir.x, 0, dir.z).setLength(Math.sqrt(Math.max(0, dir.lengthSq() - minHeight ** 2)))
        delta.y = minHeight
        anti.setFromUnitVectors(dir.normalize(), delta.normalize())
        wrist.premultiply(parent).premultiply(anti).premultiply(parent.invert())
      }
    }
  }
}
