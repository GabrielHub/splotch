import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type Bone,
} from 'three'
import type { fighterArt, Joint } from './fighterArt.ts'
import { clothMaterial } from './clothMaterial.ts'
import { fireHeat } from './alchemy.ts'
import { covers, REACH } from './footprint.ts'
import { draught } from './gusts.ts'
import type { Field } from './model.ts'

type Link = { a: number; b: number; rest: number; stiffness: number }
type Particle = { rest: Vector3; pin: number; u: number; v: number; reach: number }
type FlatPattern = {
  count: number
  rest: Float32Array
  pin: Int16Array
  pinRestY: Float32Array
  u: Float32Array
  v: Float32Array
  reach: Float32Array
  linkCount: number
  linkA: Int16Array
  linkB: Int16Array
  linkRest: Float32Array
  linkStiff: Float32Array
  linkBFree: Uint8Array
}
type Pattern = { particles: Particle[]; links: Link[]; faces: number[]; flat?: FlatPattern }
const patterns = new Map<string, Pattern>()

function flatten(pattern: Pattern): FlatPattern {
  if (pattern.flat) return pattern.flat
  const { particles, links } = pattern
  const count = particles.length
  const rest = new Float32Array(count * 3)
  const pin = new Int16Array(count)
  const pinRestY = new Float32Array(count)
  const u = new Float32Array(count)
  const v = new Float32Array(count)
  const reach = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const p = particles[i]
    rest[i * 3] = p.rest.x
    rest[i * 3 + 1] = p.rest.y
    rest[i * 3 + 2] = p.rest.z
    pin[i] = p.pin
    pinRestY[i] = particles[p.pin].rest.y
    u[i] = p.u
    v[i] = p.v
    reach[i] = p.reach
  }
  let linkCount = 0
  for (let i = 0; i < links.length; i++) if (particles[links[i].a].v) linkCount++
  const linkA = new Int16Array(linkCount)
  const linkB = new Int16Array(linkCount)
  const linkRest = new Float32Array(linkCount)
  const linkStiff = new Float32Array(linkCount)
  const linkBFree = new Uint8Array(linkCount)
  let k = 0
  for (let i = 0; i < links.length; i++) {
    const l = links[i]
    if (!particles[l.a].v) continue
    linkA[k] = l.a
    linkB[k] = l.b
    linkRest[k] = l.rest
    linkStiff[k] = l.stiffness
    linkBFree[k] = particles[l.b].v ? 1 : 0
    k++
  }
  return (pattern.flat = {
    count,
    rest,
    pin,
    pinRestY,
    u,
    v,
    reach,
    linkCount,
    linkA,
    linkB,
    linkRest,
    linkStiff,
    linkBFree,
  })
}

export function clearPanels() {
  patterns.clear()
}

export function readPanelGrid(outfit: string, stride: number, rows: number, positions: Float32Array) {
  if (stride < 2 || rows < 2 || positions.length !== stride * rows * 3)
    throw Error('Invalid cloth grid for ' + outfit)
  const pattern = patterns.get(outfit) ?? { particles: [], links: [], faces: [] }
  patterns.set(outfit, pattern)
  pattern.flat = undefined
  const { particles, links, faces } = pattern
  const start = particles.length
  const count = stride * rows
  for (let row = 0; row < rows; row++) {
    const v = row / (rows - 1)
    for (let col = 0; col < stride; col++) {
      const i = row * stride + col
      const u = col / (stride - 1)
      const pin = start + col
      // Rest coordinates are chest-relative, in the same units as the rig.
      const rest = new Vector3(positions[i * 3], positions[i * 3 + 1] - 330 / 375, positions[i * 3 + 2])
      particles[start + i] = { rest, pin, u, v, reach: 0 }
    }
  }
  for (let i = 0; i < count; i++) {
    const a = start + i
    const p = particles[a]
    p.reach = p.rest.distanceTo(particles[p.pin].rest) * 1.055
    const link = (b: number, stiffness: number) => {
      const rest = particles[a].rest.distanceTo(particles[b].rest)
      links.push({ a, b, rest, stiffness })
    }
    const x = i % stride
    if (x) link(a - 1, 1)
    if (i >= stride) link(a - stride, 1)
    if (x && i >= stride) {
      faces.push(a - stride - 1, a - stride, a, a - stride - 1, a, a - 1)
      link(a - stride - 1, 0.62)
    }
    if (x < stride - 1 && i >= stride) link(a - stride + 1, 0.62)
    if (x > 1) link(a - 2, 0.17)
    if (i >= 2 * stride) link(a - 2 * stride, 0.24)
  }
}

// Blender exports separate panels. Reconstruct the pattern by UV,
// since glTF is free to reorder the vertices. Share the cut and rest lengths.
export function readPanel(outfit: string, geometry: BufferGeometry) {
  const { position, uv } = geometry.attributes
  let stride = 0
  for (let i = 0; i < uv.count; i++) if (uv.getY(i) === 0) stride++
  const rows = uv.count / stride
  if (stride < 2 || !Number.isInteger(rows) || rows < 2) throw Error('Invalid cloth grid for ' + outfit)
  const ordered = new Float32Array(uv.count * 3)
  for (let i = 0; i < uv.count; i++) {
    const col = Math.round(uv.getX(i) * (stride - 1))
    const row = Math.round(uv.getY(i) * (rows - 1))
    const dst = (row * stride + col) * 3
    ordered[dst] = position.getX(i)
    ordered[dst + 1] = position.getY(i)
    ordered[dst + 2] = position.getZ(i)
  }
  readPanelGrid(outfit, stride, rows, ordered)
}

type Exposure = {
  heat?: number
  slow?: number
  fields?: readonly Field[]
  ground?: (x: number, z: number) => number
}
const h = 1 / 90
const hh = h * h
const delta = new Vector3(),
  motion = new Vector3()
const frame = new Matrix4(),
  inverse = new Matrix4()
const center = new Vector3(),
  rotation = new Quaternion(),
  size = new Vector3()
const cuffCenter = new Vector3(),
  cuffScale = new Vector3()
const origin = new Vector3(),
  turn = new Quaternion()
const nearFields: Field[] = []
// Boots and mitts that loose fabric falls around: a place and a radius each.
const BUMPS = [
  ['footL', 24, -66, 14, 88],
  ['footR', -24, -66, 14, 88],
  ['footL', 4, 4, -6, 86],
  ['footR', -4, 4, -6, 86],
  ['handL', 52, -69, 0, 74],
  ['handR', -52, -69, 0, 74],
] as const
const bumps = new Float32Array(BUMPS.length * 4)
const probe2D = { x: 0, z: 0 }
const air = { x: 0, z: 0 }

// A fitted piece only has a few millimetres of slack. Integrate the
// weighted end separately from the arm or torso it's sewn to.
class Cuff {
  private point = new Vector3()
  private velocity = new Vector3()
  private seam = new Vector3()
  private offset: Vector3

  constructor(x: number, y: number) {
    this.offset = new Vector3(x, y, 0)
  }

  update(bone: Bone, steps: number, reset: boolean, wet: number) {
    if (!steps && !reset) return
    const transform = bone.parent!.matrixWorld
    cuffCenter.copy(this.offset).applyMatrix4(transform)
    const slack = (0.029 - 0.012 * wet) * cuffScale.setFromMatrixScale(transform).x
    if (reset) {
      this.point.copy(cuffCenter)
      this.seam.copy(cuffCenter)
      this.velocity.set(0, 0, 0)
    }
    for (let k = 1; k <= steps; k++) {
      origin.lerpVectors(this.seam, cuffCenter, k / steps)
      delta.subVectors(origin, this.point)
      this.velocity.addScaledVector(delta, 0.36).multiplyScalar(0.71 - wet * 0.21)
      this.point.add(this.velocity)
      delta.subVectors(this.point, origin)
      if (delta.lengthSq() > slack * slack) {
        this.point.copy(origin).add(delta.setLength(slack))
        this.velocity.multiplyScalar(0.4)
      }
    }
    this.seam.copy(cuffCenter)
    bone.position.copy(this.point).applyMatrix4(inverse.copy(transform).invert()).sub(this.offset)
  }
}

// The same normals as computeVertexNormals, read straight from the arrays.
// Every loose panel in a crowd needs this each frame.
export function shade(g: BufferGeometry) {
  const { position } = g.attributes
  if (!g.attributes.normal)
    g.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array(position.count * 3), 3).setUsage(DynamicDrawUsage),
    )
  const p = position.array
  const n = g.attributes.normal.array
  const index = g.index!.array
  n.fill(0)
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3
    const bx = p[b],
      by = p[b + 1],
      bz = p[b + 2]
    const ux = p[c] - bx,
      uy = p[c + 1] - by,
      uz = p[c + 2] - bz
    const vx = p[a] - bx,
      vy = p[a + 1] - by,
      vz = p[a + 2] - bz
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx
    n[a] += x
    n[a + 1] += y
    n[a + 2] += z
    n[b] += x
    n[b + 1] += y
    n[b + 2] += z
    n[c] += x
    n[c + 1] += y
    n[c + 2] += z
  }
  for (let i = 0; i < n.length; i += 3) {
    const k = 1 / (Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1)
    n[i] *= k
    n[i + 1] *= k
    n[i + 2] *= k
  }
  g.attributes.normal.needsUpdate = true
}

// Verlet integration in world space preserves momentum through turns, stops
// and the hand-off to the ragdoll. Only the stitched row follows the bone.
export class Cloth {
  readonly mesh
  private flat: FlatPattern
  private pos: Float32Array
  private prev: Float32Array
  private fabric: BufferAttribute
  private wetAny = false
  private previous = new Vector3()
  private angle = new Quaternion()
  private scale = 0
  private elapsed = 0
  private remainder = 0
  private readonly iterations: number
  readonly scarf: boolean
  private readonly shoulder: boolean
  readonly anchor: 'coat' | 'chest' | 'ribs'
  private readonly jacket = new Cuff(0, 0)
  private readonly left = new Cuff(0.11, -0.12)
  private readonly right = new Cuff(-0.11, -0.12)
  private readonly effects: ReturnType<typeof fighterArt>['effects']

  constructor(outfit: string | undefined, effects: ReturnType<typeof fighterArt>['effects'], iterations = 4) {
    const pattern = outfit ? patterns.get(outfit)! : { particles: [], links: [], faces: [] }
    this.flat = flatten(pattern)
    this.effects = effects
    this.iterations = iterations
    const n = this.flat.count
    this.scarf = outfit === 'Scarf'
    this.shoulder = this.scarf || !!outfit?.endsWith('Cape')
    // Capes hang from the shoulders and a jacket's hem from its waist.
    this.anchor = outfit === 'Jacket' ? 'coat' : this.shoulder ? 'ribs' : 'chest'
    this.pos = new Float32Array(n * 3)
    this.prev = new Float32Array(n * 3)
    // The first stitch stores moisture and scorch for the fitted pieces.
    // Keep that sample and cuff motion on a short suit without a loose mesh.
    this.fabric = new BufferAttribute(new Float32Array(Math.max(1, n) * 2), 2).setUsage(DynamicDrawUsage)
    if (!outfit) return
    const uv = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      uv[i * 2] = this.flat.u[i]
      uv[i * 2 + 1] = this.flat.v[i]
    }
    const g = new BufferGeometry()
    g.setAttribute('fabric', this.fabric)
    g.setAttribute('uv', new BufferAttribute(uv, 2))
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage))
    g.setIndex(pattern.faces)
    const { material, depth } = clothMaterial(outfit, effects)
    this.mesh = new Mesh(g, material)
    this.mesh.name = outfit + ' cloth'
    this.mesh.customDepthMaterial = depth
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.renderOrder = 2
  }

  reset() {
    this.scale = this.remainder = this.elapsed = 0
    this.wetAny = false
    this.effects.dampCloth.value = this.effects.burntCloth.value = 0
    this.fabric.array.fill(0)
    this.fabric.needsUpdate = true
  }

  update(dt: number, rig: Record<Joint, Bone>, exposure: Exposure) {
    this.remainder += Math.min(0.1, dt)
    const rawSteps = Math.floor(this.remainder / h)
    this.remainder -= rawSteps * h
    // Cap physics substeps to prevent FPS-dip death spirals while scaling stain decay to real time.
    const steps = rawSteps > 2 ? 2 : rawSteps
    const stainDt = rawSteps > 2 ? (rawSteps * h) / 2 : h
    const chest = rig[this.anchor]
    // Update ancestor chain once, then refresh only the rig bones read below.
    rig.chest.parent?.updateWorldMatrix(true, false)
    rig.chest.updateWorldMatrix(false, false)
    rig.ribs.updateWorldMatrix(false, false)
    if (this.anchor === 'coat') rig.coat.updateWorldMatrix(false, false)
    chest.matrixWorld.decompose(center, rotation, size)
    const restart =
      Math.abs(this.scale - size.x) > 1e-5 || this.previous.distanceToSquared(center) > 4 * size.x * size.x
    if (steps || restart) {
      const wet = this.effects.dampCloth.value
      this.jacket.update(rig.coat, steps, restart, wet)
      rig.armL.updateWorldMatrix(false, false)
      rig.armR.updateWorldMatrix(false, false)
      this.left.update(rig.sleeveL, steps, restart, wet)
      this.right.update(rig.sleeveR, steps, restart, wet)
      if (this.anchor === 'coat') {
        rig.coat.updateWorldMatrix(false, false)
        rig.coat.matrixWorld.decompose(center, rotation, size)
      }
    }
    this.scale = size.x
    if (!this.mesh) {
      this.previous.copy(center)
      if (steps) {
        const baseSoak = (exposure.slow ?? 0) > 0 ? 1 : 0
        const baseFire = exposure.heat ?? 0
        if (this.wetAny || baseSoak > 0 || baseFire > 0) {
          const arr = this.fabric.array as Float32Array
          let dirty = false
          for (let k = 0; k < steps; k++) {
            const oldW = arr[0]
            const oldB = arr[1]
            const water = Math.max(baseSoak, oldW - stainDt * (0.18 + baseFire * 1.25))
            const burn = baseFire > 0 ? Math.min(1, oldB + stainDt * baseFire * (1 - water) * 0.27) : oldB
            if (water !== oldW || burn !== oldB) {
              arr[0] = water
              arr[1] = burn
              dirty = true
            }
          }
          this.wetAny = arr[0] > 0
          if (dirty) this.updateSeam()
        }
      }
      return
    }
    const { count, rest } = this.flat
    const pos = this.pos,
      prev = this.prev
    if (restart) {
      this.previous.copy(center)
      this.angle.copy(rotation)
      const me = chest.matrixWorld.elements
      const m0 = me[0],
        m1 = me[1],
        m2 = me[2],
        m4 = me[4],
        m5 = me[5],
        m6 = me[6],
        m8 = me[8],
        m9 = me[9],
        m10 = me[10],
        m12 = me[12],
        m13 = me[13],
        m14 = me[14]
      for (let i = 0; i < count; i++) {
        const i3 = i * 3
        const rx = rest[i3],
          ry = rest[i3 + 1],
          rz = rest[i3 + 2]
        const wx = m0 * rx + m4 * ry + m8 * rz + m12
        const wy = m1 * rx + m5 * ry + m9 * rz + m13
        const wz = m2 * rx + m6 * ry + m10 * rz + m14
        pos[i3] = prev[i3] = wx
        pos[i3 + 1] = prev[i3 + 1] = wy
        pos[i3 + 2] = prev[i3 + 2] = wz
      }
    }
    if (steps) {
      rig.thighL.updateWorldMatrix(false, false)
      rig.shinL.updateWorldMatrix(false, false)
      rig.thighR.updateWorldMatrix(false, false)
      rig.shinR.updateWorldMatrix(false, false)
      const kl = rig.shinL.matrixWorld.elements
      const kr = rig.shinR.matrixWorld.elements
      const k0x = kl[12],
        k0y = kl[13],
        k0z = kl[14]
      const k1x = kr[12],
        k1y = kr[13],
        k1z = kr[14]
      rig.footL.updateWorldMatrix(false, false)
      rig.footR.updateWorldMatrix(false, false)
      rig.handL.updateWorldMatrix(false, false)
      rig.handR.updateWorldMatrix(false, false)
      BUMPS.forEach(([name, x, y, z, r], i) => {
        cuffCenter.set(x, y, z).divideScalar(375).applyMatrix4(rig[name].matrixWorld)
        bumps[i * 4] = cuffCenter.x
        bumps[i * 4 + 1] = cuffCenter.y
        bumps[i * 4 + 2] = cuffCenter.z
        bumps[i * 4 + 3] = (r / 375) * size.x
      })
      // Broadphase fields once per fighter before stepping individual particles.
      nearFields.length = 0
      const fields = exposure.fields
      if (fields?.length) {
        const cx = center.x,
          cz = center.z
        const moveMargin = restart ? 0 : Math.hypot(cx - this.previous.x, cz - this.previous.z)
        const margin = 1.05 * size.x + moveMargin
        for (let i = 0; i < fields.length; i++) {
          const f = fields[i]
          if (f.life <= 0 || (f.kind !== 'water' && f.kind !== 'storm' && f.kind !== 'fire')) continue
          const maxR = f.r * REACH.max + margin
          const dx = cx - f.x,
            dz = cz - f.z
          if (dx * dx + dz * dz <= maxR * maxR) nearFields.push(f)
        }
      }
      motion.subVectors(center, this.previous).divideScalar(steps)
      let fabricDirty = false
      for (let k = 1; k <= steps; k++) {
        origin.lerpVectors(this.previous, center, k / steps)
        turn.slerpQuaternions(this.angle, rotation, k / steps)
        frame.compose(origin, turn, size)
        inverse.copy(frame).invert()
        if (this.step(exposure, stainDt, k0x, k0y, k0z, k1x, k1y, k1z)) fabricDirty = true
      }
      this.previous.copy(center)
      this.angle.copy(rotation)
      if (fabricDirty) {
        this.fabric.needsUpdate = true
        this.updateSeam()
      }
    }
    // Render in chest space so sub-frame motion never opens a seam.
    if (!steps && !restart) return
    const g = this.mesh.geometry
    const ie = inverse.copy(chest.matrixWorld).invert().elements
    const i0 = ie[0],
      i1 = ie[1],
      i2 = ie[2],
      i4 = ie[4],
      i5 = ie[5],
      i6 = ie[6],
      i8 = ie[8],
      i9 = ie[9],
      i10 = ie[10],
      i12 = ie[12],
      i13 = ie[13],
      i14 = ie[14]
    const out = g.attributes.position.array as Float32Array
    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      const wx = pos[i3],
        wy = pos[i3 + 1],
        wz = pos[i3 + 2]
      out[i3] = i0 * wx + i4 * wy + i8 * wz + i12
      out[i3 + 1] = i1 * wx + i5 * wy + i9 * wz + i13
      out[i3 + 2] = i2 * wx + i6 * wy + i10 * wz + i14
    }
    g.attributes.position.needsUpdate = true
    shade(g)
  }

  private updateSeam() {
    this.effects.dampCloth.value = this.fabric.getX(0) * 0.78
    this.effects.burntCloth.value = this.fabric.getY(0) * 0.92
  }

  private step(
    { heat = 0, slow = 0, ground }: Exposure,
    stainDt: number,
    k0x: number,
    k0y: number,
    k0z: number,
    k1x: number,
    k1y: number,
    k1z: number,
  ) {
    const elapsed = (this.elapsed += h)
    const {
      count,
      rest,
      pin,
      pinRestY,
      u: patU,
      v: patV,
      reach: patReach,
      linkCount,
      linkA,
      linkB,
      linkRest,
      linkStiff,
      linkBFree,
    } = this.flat
    const pos = this.pos,
      prev = this.prev
    const fabricArr = this.fabric.array as Float32Array
    const s = this.scale
    const fe = frame.elements
    const f0 = fe[0],
      f1 = fe[1],
      f2 = fe[2],
      f4 = fe[4],
      f5 = fe[5],
      f6 = fe[6],
      f8 = fe[8],
      f9 = fe[9],
      f10 = fe[10],
      f12 = fe[12],
      f13 = fe[13],
      f14 = fe[14]
    const ie = inverse.elements
    const i0 = ie[0],
      i1 = ie[1],
      i2 = ie[2],
      i4 = ie[4],
      i5 = ie[5],
      i6 = ie[6],
      i8 = ie[8],
      i9 = ie[9],
      i10 = ie[10],
      i12 = ie[12],
      i13 = ie[13],
      i14 = ie[14]
    const mx = motion.x,
      my = motion.y,
      mz = motion.z
    const baseSoak = slow > 0 ? 1 : 0
    const nearLen = nearFields.length
    const fieldCeiling = 0.85 * s
    const hhS = hh * s
    const breezeScale = this.scarf ? 4 : 1.9
    draught(center.x, center.z, air)
    const gustX = hhS * 120 * air.x,
      gustZ = hhS * 120 * air.z
    const memoryBase = this.scarf ? 38 : 82
    const wasWet = this.wetAny
    let anyWet = false
    let fabricDirty = false
    for (let i = 0; i < count; i++) {
      const i3 = i * 3,
        i2 = i * 2
      const rx = rest[i3],
        ry = rest[i3 + 1],
        rz = rest[i3 + 2]
      const lx = f0 * rx + f4 * ry + f8 * rz + f12
      const ly = f1 * rx + f5 * ry + f9 * rz + f13
      const lz = f2 * rx + f6 * ry + f10 * rz + f14
      let px = pos[i3],
        py = pos[i3 + 1],
        pz = pos[i3 + 2]
      let soak = baseSoak
      let fire = heat
      // Low hems can drag through friendly pools as well. A splash soaks
      // the whole garment, whereas standing water wicks up from below.
      if (nearLen > 0 && py < fieldCeiling) {
        let height: number | undefined
        probe2D.x = px
        probe2D.z = pz
        for (let j = 0; j < nearLen; j++) {
          const f = nearFields[j]
          if (!covers(f, probe2D)) continue
          if (height === undefined) height = (py - (ground ? ground(px, pz) : 0)) / s
          if (f.kind === 'fire') {
            const fh = fireHeat(f.life) * (0.85 - height) * 1.5
            if (fh > fire) fire = fh
          } else {
            const ws = Math.min(1, (0.68 - height) * 2.5)
            if (ws > soak) soak = ws
          }
        }
      }
      const v = patV[i]
      let water = 0
      if (wasWet || soak > 0 || fire > 0) {
        const oldW = fabricArr[i2]
        const oldB = fabricArr[i2 + 1]
        water = Math.max(soak, oldW - stainDt * (0.18 + fire * 1.25))
        const burn = fire > 0 ? Math.min(1, oldB + stainDt * fire * (1 - water) * (0.27 + 0.68 * v)) : oldB
        if (water !== oldW || burn !== oldB) {
          fabricArr[i2] = water
          fabricArr[i2 + 1] = burn
          fabricDirty = true
        }
        if (water > 0) anyWet = true
      }
      if (!v) {
        pos[i3] = lx
        pos[i3 + 1] = ly
        pos[i3 + 2] = lz
        continue
      }
      // Relative drag damps soaked cloth against the wearer. Wet fibres
      // resist lift, while dry fabric catches air as the seam accelerates.
      const drag = 0.013 + 0.12 * water
      const damp = 0.949 + 0.035 * water
      const vx = px - prev[i3],
        vy = py - prev[i3 + 1],
        vz = pz - prev[i3 + 2]
      prev[i3] = px
      prev[i3 + 1] = py
      prev[i3 + 2] = pz
      let dx = (vx + (mx - vx) * drag) * damp
      let dy = (vy + (my - vy) * drag) * damp
      const dz = (vz + (mz - vz) * drag) * damp + gustZ * (1 - 0.6 * water) * v
      const breeze = Math.sin(6 * elapsed + rx * 7 - v * 4)
      dx += hhS * (1 - water) * breeze * breezeScale + gustX * (1 - 0.6 * water) * v
      dy -= hhS * (9.8 - 3 * (1 - water) * Math.sin(elapsed * 8 + patU[i] + v * 5))
      const mem = hh * memoryBase * (1 - 0.65 * water) * (1 - 0.36 * fabricArr[i2 + 1])
      px += dx
      py += dy
      pz += dz
      pos[i3] = px + (lx - px) * mem
      pos[i3 + 1] = py + (ly - py) * mem
      pos[i3 + 2] = pz + (lz - pz) * mem
    }
    this.wetAny = anyWet
    // Stretch, diagonal shear and two-hop bending springs. Pins have zero
    // inverse mass, so a free neighbour receives the entire correction.
    const passes = this.iterations
    const lastPass = passes - 1
    const shoulder = this.shoulder
    const liftFactor = shoulder ? 0.06 : 0.26
    const kneeSq = 0.024 * s * s
    const kneeR = 0.155 * s
    const floorOffset = 0.019 * s
    for (let pass = 0; pass < passes; pass++) {
      for (let j = 0; j < linkCount; j++) {
        const a3 = linkA[j] * 3,
          b3 = linkB[j] * 3
        const dx = pos[a3] - pos[b3],
          dy = pos[a3 + 1] - pos[b3 + 1],
          dz = pos[a3 + 2] - pos[b3 + 2]
        const lenSq = dx * dx + dy * dy + dz * dz
        if (lenSq < 1e-14) continue
        const len = Math.sqrt(lenSq)
        let corr = linkStiff[j] * (1 - (linkRest[j] * s) / len)
        if (linkBFree[j]) {
          corr *= 0.5
          pos[b3] += dx * corr
          pos[b3 + 1] += dy * corr
          pos[b3 + 2] += dz * corr
        }
        pos[a3] -= dx * corr
        pos[a3 + 1] -= dy * corr
        pos[a3 + 2] -= dz * corr
      }
      const isLast = pass === lastPass
      for (let i = 0; i < count; i++) {
        if (!patV[i]) continue
        const i3 = i * 3
        let px = pos[i3],
          py = pos[i3 + 1],
          pz = pos[i3 + 2]
        // Prevent a fast dash pulling the cut longer than the fabric.
        const pin3 = pin[i] * 3
        const tx = pos[pin3],
          ty = pos[pin3 + 1],
          tz = pos[pin3 + 2]
        let dx = px - tx,
          dy = py - ty,
          dz = pz - tz
        const maxR = patReach[i] * s
        let dSq = dx * dx + dy * dy + dz * dz
        if (dSq > maxR * maxR) {
          const k = maxR / Math.sqrt(dSq)
          px = tx + dx * k
          py = ty + dy * k
          pz = tz + dz * k
        }
        dx = px - k0x
        dy = py - k0y
        dz = pz - k0z
        dSq = dx * dx + dy * dy + dz * dz
        if (dSq < kneeSq && dSq > 1e-14) {
          const k = kneeR / Math.sqrt(dSq)
          px = k0x + dx * k
          py = k0y + dy * k
          pz = k0z + dz * k
        }
        dx = px - k1x
        dy = py - k1y
        dz = pz - k1z
        dSq = dx * dx + dy * dy + dz * dz
        if (dSq < kneeSq && dSq > 1e-14) {
          const k = kneeR / Math.sqrt(dSq)
          px = k1x + dx * k
          py = k1y + dy * k
          pz = k1z + dz * k
        }
        if (isLast)
          for (let j = 0; j < bumps.length; j += 4) {
            dx = px - bumps[j]
            dy = py - bumps[j + 1]
            dz = pz - bumps[j + 2]
            const r = bumps[j + 3]
            dSq = dx * dx + dy * dy + dz * dz
            if (dSq < r * r && dSq > 1e-14) {
              const k = r / Math.sqrt(dSq)
              px = bumps[j] + dx * k
              py = bumps[j + 1] + dy * k
              pz = bumps[j + 2] + dz * k
            }
          }
        // A tapered backstop prevents the loose panels passing through
        // the torso on a sudden reversal. Let the sides wrap the hips.
        let lx = i0 * px + i4 * py + i8 * pz + i12
        let ly = i1 * px + i5 * py + i9 * pz + i13
        let lz = i2 * px + i6 * py + i10 * pz + i14
        const lift = pinRestY[i] + liftFactor * patReach[i]
        // Shoulder fabrics pass outside the flight harness and ranger
        // cells. Keep them behind the helmet even during a dash.
        const clearance = shoulder ? Math.min(0.39, Math.max(0.25, 0.52 + ly * 0.56)) : 0.234
        // Keep the full sleeve span clear through a turn. Only start
        // wrapping the sides below the elbows, tapering to the hip guards.
        const waist = shoulder ? Math.max(0.45, Math.min(0.74, 0.74 + ly)) : 0.19
        // Project along the contact normal around the corners. Pushing
        // straight back would stretch the outside stitch at the hip.
        const absX = lx < 0 ? -lx : lx
        const slope = absX > waist ? (lx < 0 ? -3 : 3) : 0
        const back = -clearance + Math.min(0.31, Math.max(0, absX - waist) * 3)
        if (ly > lift || (lz > back && ly > -0.68)) {
          if (ly > lift) ly = lift
          if (lz > back) {
            const penetration = (lz - back) / (1 + slope * slope)
            lx += penetration * slope
            lz -= penetration
          }
          px = f0 * lx + f4 * ly + f8 * lz + f12
          py = f1 * lx + f5 * ly + f9 * lz + f13
          pz = f2 * lx + f6 * ly + f10 * lz + f14
        }
        if (isLast && py < 0.1) {
          const floor = (ground ? ground(px, pz) : 0) + floorOffset
          if (py < floor) {
            py = floor
            prev[i3] += (px - prev[i3]) * 0.45
            prev[i3 + 1] += (py - prev[i3 + 1]) * 0.45
            prev[i3 + 2] += (pz - prev[i3 + 2]) * 0.45
          }
        }
        pos[i3] = px
        pos[i3 + 1] = py
        pos[i3 + 2] = pz
      }
    }
    return fabricDirty
  }

  dispose() {
    if (!this.mesh) return
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh.customDepthMaterial?.dispose()
  }
}
