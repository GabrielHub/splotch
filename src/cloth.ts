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
import { covers } from './footprint.ts'
import type { Field } from './model.ts'

type Link = { a: number; b: number; rest: number; stiffness: number }
type Particle = { rest: Vector3; pin: number; u: number; v: number; reach: number }
type Pattern = { particles: Particle[]; links: Link[]; faces: number[] }
const patterns = new Map<string, Pattern>()

// Blender exports separate panels. Reconstruct the pattern by UV,
// since glTF is free to reorder the vertices. Share the cut and rest lengths.
export function readPanel(outfit: string, geometry: BufferGeometry) {
  const { position, uv } = geometry.attributes
  let stride = 0
  for (let i = 0; i < uv.count; i++) if (uv.getY(i) === 0) stride++
  const rows = uv.count / stride
  if (stride < 2 || !Number.isInteger(rows) || rows < 2) throw Error('Invalid cloth grid for ' + outfit)
  const pattern = patterns.get(outfit) ?? { particles: [], links: [], faces: [] }
  patterns.set(outfit, pattern)
  const { particles, links, faces } = pattern
  const start = particles.length
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i)
    const pin = start + Math.round(u * (stride - 1))
    const index = pin + stride * Math.round(v * (rows - 1))
    // Rest coordinates are chest-relative, in the same units as the rig.
    const rest = new Vector3().fromBufferAttribute(position, i)
    rest.y -= 330 / 375
    particles[index] = { rest, pin, u, v, reach: 0 }
  }
  for (let i = 0; i < uv.count; i++) {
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

type Exposure = {
  heat?: number
  slow?: number
  fields?: readonly Field[]
  ground?: (x: number, z: number) => number
}
const h = 1 / 90
const delta = new Vector3(),
  local = new Vector3(),
  motion = new Vector3()
const frame = new Matrix4(),
  inverse = new Matrix4()
const center = new Vector3(),
  rotation = new Quaternion(),
  size = new Vector3()
const origin = new Vector3(),
  turn = new Quaternion()
const knees = [new Vector3(), new Vector3()]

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
    const parent = bone.parent!
    parent.updateWorldMatrix(true, false)
    const transform = parent.matrixWorld
    center.copy(this.offset).applyMatrix4(transform)
    const slack = (0.029 - 0.012 * wet) * size.setFromMatrixScale(transform).x
    if (reset) {
      this.point.copy(center)
      this.seam.copy(center)
      this.velocity.set(0, 0, 0)
    }
    for (let k = 1; k <= steps; k++) {
      origin.lerpVectors(this.seam, center, k / steps)
      delta.subVectors(origin, this.point)
      this.velocity.addScaledVector(delta, 0.36).multiplyScalar(0.71 - wet * 0.21)
      this.point.add(this.velocity)
      delta.subVectors(this.point, origin)
      if (delta.lengthSq() > slack * slack) {
        this.point.copy(origin).add(delta.setLength(slack))
        this.velocity.multiplyScalar(0.4)
      }
    }
    if (steps || reset) {
      this.seam.copy(center)
      bone.position.copy(this.point).applyMatrix4(inverse.copy(transform).invert()).sub(this.offset)
    }
  }
}

// Verlet integration in world space preserves momentum through turns, stops
// and the hand-off to the ragdoll. Only the stitched row follows the bone.
export class Cloth {
  readonly mesh
  private pattern: Pattern
  private points: Vector3[]
  private last: Vector3[]
  private fabric: BufferAttribute
  private previous = new Vector3()
  private angle = new Quaternion()
  private scale = 0
  private elapsed = 0
  private remainder = 0
  readonly scarf: boolean
  private readonly shoulder: boolean
  readonly anchor: 'coat' | 'chest'
  private readonly jacket = new Cuff(0, 0)
  private readonly left = new Cuff(0.11, -0.12)
  private readonly right = new Cuff(-0.11, -0.12)
  private readonly effects: ReturnType<typeof fighterArt>['effects']

  constructor(outfit: string | undefined, effects: ReturnType<typeof fighterArt>['effects']) {
    this.pattern = outfit ? patterns.get(outfit)! : { particles: [], links: [], faces: [] }
    this.effects = effects
    this.anchor = outfit === 'Jacket' ? 'coat' : 'chest'
    const { particles, faces } = this.pattern
    this.scarf = outfit === 'Scarf'
    this.shoulder = this.scarf || !!outfit?.endsWith('Cape')
    const n = particles.length
    this.points = particles.map(() => new Vector3())
    this.last = particles.map(() => new Vector3())
    // The first stitch stores moisture and scorch for the fitted pieces.
    // Keep that sample and cuff motion on a short suit without a loose mesh.
    this.fabric = new BufferAttribute(new Float32Array(Math.max(1, n) * 2), 2).setUsage(DynamicDrawUsage)
    if (!outfit) return
    const g = new BufferGeometry()
    g.setAttribute('fabric', this.fabric)
    g.setAttribute('uv', new BufferAttribute(new Float32Array(particles.flatMap((p) => [p.u, p.v])), 2))
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage))
    g.setIndex(faces)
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
    this.effects.dampCloth.value = this.effects.burntCloth.value = 0
    this.fabric.array.fill(0)
    this.fabric.needsUpdate = true
  }

  update(dt: number, rig: Record<Joint, Bone>, exposure: Exposure) {
    this.remainder += Math.min(0.1, dt)
    const steps = Math.floor(this.remainder / h)
    this.remainder -= steps * h
    const chest = rig[this.anchor]
    chest.updateWorldMatrix(true, false)
    chest.matrixWorld.decompose(center, rotation, size)
    const restart =
      Math.abs(this.scale - size.x) > 1e-5 || this.previous.distanceToSquared(center) > 4 * size.x * size.x
    const wet = this.effects.dampCloth.value
    this.jacket.update(rig.coat, steps, restart, wet)
    this.left.update(rig.sleeveL, steps, restart, wet)
    this.right.update(rig.sleeveR, steps, restart, wet)
    chest.updateWorldMatrix(true, false)
    chest.matrixWorld.decompose(center, rotation, size)
    this.scale = size.x
    if (!this.mesh) {
      this.previous.copy(center)
      for (let k = 0; k < steps; k++) this.stain(0, 0, (exposure.slow ?? 0) > 0 ? 1 : 0, exposure.heat ?? 0)
      this.updateSeam()
      return
    }
    if (restart) {
      this.previous.copy(center)
      this.angle.copy(rotation)
      for (const [i, p] of this.pattern.particles.entries()) {
        this.points[i].copy(p.rest).applyMatrix4(chest.matrixWorld)
        this.last[i].copy(this.points[i])
      }
    }
    if (steps) {
      rig.shinL.getWorldPosition(knees[0])
      rig.shinR.getWorldPosition(knees[1])
      motion.subVectors(center, this.previous).divideScalar(steps)
      for (let k = 1; k <= steps; k++) {
        origin.lerpVectors(this.previous, center, k / steps)
        turn.slerpQuaternions(this.angle, rotation, k / steps)
        frame.compose(origin, turn, size)
        inverse.copy(frame).invert()
        this.step(exposure)
      }
      this.previous.copy(center)
      this.angle.copy(rotation)
      this.fabric.needsUpdate = true
      this.updateSeam()
    }
    // Render in chest space so sub-frame motion never opens a seam.
    if (!steps && !restart) return
    const g = this.mesh.geometry
    inverse.copy(chest.matrixWorld).invert()
    for (let i = 0; i < this.points.length; i++) {
      local.copy(this.points[i]).applyMatrix4(inverse)
      g.attributes.position.setXYZ(i, local.x, local.y, local.z)
    }
    g.attributes.position.needsUpdate = true
    g.computeVertexNormals()
  }

  private updateSeam() {
    this.effects.dampCloth.value = this.fabric.getX(0) * 0.78
    this.effects.burntCloth.value = this.fabric.getY(0) * 0.92
  }

  private stain(i: number, v: number, soak: number, fire: number) {
    const water = Math.max(soak, this.fabric.getX(i) - h * (0.18 + fire * 1.25))
    const burn = Math.min(1, this.fabric.getY(i) + h * fire * (1 - water) * (0.27 + 0.68 * v))
    this.fabric.setXY(i, water, burn)
    return water
  }

  private step({ heat = 0, slow = 0, fields, ground }: Exposure) {
    this.elapsed += h
    const { particles, links } = this.pattern
    const s = this.scale
    for (let i = 0; i < particles.length; i++) {
      const { rest, u, v } = particles[i]
      const p = this.points[i]
      local.copy(rest).applyMatrix4(frame)
      let soak = slow > 0 ? 1 : 0
      let fire = heat
      // Low hems can drag through friendly pools as well. A splash soaks
      // the whole garment, whereas standing water wicks up from below.
      if (fields?.length && p.y < 0.85 * s) {
        let height: number | undefined
        for (const f of fields) {
          if (f.kind !== 'water' && f.kind !== 'storm' && f.kind !== 'fire') continue
          if (f.life <= 0 || !covers(f, p)) continue
          height ??= (p.y - (ground?.(p.x, p.z) ?? 0)) / s
          if (f.kind === 'fire') fire = Math.max(fire, fireHeat(f.life) * (0.85 - height) * 1.5)
          if (f.kind === 'water' || f.kind === 'storm')
            soak = Math.max(soak, Math.min(1, (0.68 - height) * 2.5))
        }
      }
      const water = this.stain(i, v, soak, fire)
      if (!v) {
        p.copy(local)
        continue
      }
      // Relative drag damps soaked cloth against the wearer. Wet fibres
      // resist lift, while dry fabric catches air as the seam accelerates.
      delta.subVectors(p, this.last[i])
      this.last[i].copy(p)
      delta.lerp(motion, 0.013 + 0.12 * water).multiplyScalar(0.949 + 0.035 * water)
      const breeze = Math.sin(6 * this.elapsed + rest.x * 7 - v * 4)
      delta.x += h * h * s * (1 - water) * breeze * (this.scarf ? 4 : 1.9)
      delta.y -= h * h * s * (9.8 - 3 * (1 - water) * Math.sin(this.elapsed * 8 + u + v * 5))
      const memory = (this.scarf ? 38 : 82) * (1 - 0.65 * water) * (1 - 0.36 * this.fabric.getY(i))
      p.add(delta).lerp(local, h * h * memory)
    }
    // Stretch, diagonal shear and two-hop bending springs. Pins have zero
    // inverse mass, so a free neighbour receives the entire correction.
    for (let pass = 0; pass < 4; pass++) {
      for (const link of links) {
        const { a, b, rest, stiffness } = link
        if (!particles[a].v) continue
        const p = this.points[a],
          q = this.points[b]
        delta.subVectors(p, q)
        const length = delta.length()
        if (length < 1e-7) continue
        delta.multiplyScalar(stiffness * (1 - (rest * s) / length))
        if (particles[b].v) {
          delta.multiplyScalar(0.5)
          q.add(delta)
        }
        p.sub(delta)
      }
      for (let i = 0; i < particles.length; i++) {
        const { v, pin, reach } = particles[i]
        if (!v) continue
        const p = this.points[i]
        // Prevent a fast dash pulling the cut longer than the fabric.
        const top = this.points[pin]
        delta.subVectors(p, top)
        if (delta.lengthSq() > reach * reach * s * s) p.copy(top).add(delta.setLength(reach * s))
        for (const knee of knees) {
          delta.subVectors(p, knee)
          if (delta.lengthSq() < 0.024 * s * s) p.copy(knee).add(delta.setLength(0.155 * s))
        }
        // A tapered backstop prevents the loose panels passing through
        // the torso on a sudden reversal. Let the sides wrap the hips.
        local.copy(p).applyMatrix4(inverse)
        const lift = particles[pin].rest.y + (this.shoulder ? 0.06 : 0.26) * reach
        // Shoulder fabrics pass outside the flight harness and ranger
        // cells. Keep them behind the helmet even during a dash.
        const clearance = this.shoulder ? Math.min(0.39, Math.max(0.25, 0.52 + local.y * 0.56)) : 0.234
        // Keep the full sleeve span clear through a turn. Only start
        // wrapping the sides below the elbows, tapering to the hip guards.
        const waist = this.shoulder ? Math.max(0.45, Math.min(0.74, 0.74 + local.y)) : 0.19
        // Project along the contact normal around the corners. Pushing
        // straight back would stretch the outside stitch at the hip.
        const slope = Math.abs(local.x) > waist ? Math.sign(local.x) * 3 : 0
        const back = -clearance + Math.min(0.31, Math.max(0, Math.abs(local.x) - waist) * 3)
        if (local.y > lift || (local.z > back && local.y > -0.68)) {
          local.y = Math.min(local.y, lift)
          if (local.z > back) {
            const penetration = (local.z - back) / (1 + slope * slope)
            local.x += penetration * slope
            local.z -= penetration
          }
          p.copy(local).applyMatrix4(frame)
        }
        if (pass === 3 && p.y < 0.1) {
          const floor = (ground?.(p.x, p.z) ?? 0) + 0.019 * s
          if (p.y < floor) {
            p.y = floor
            this.last[i].lerp(p, 0.45)
          }
        }
      }
    }
  }

  dispose() {
    if (!this.mesh) return
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh.customDepthMaterial?.dispose()
  }
}
