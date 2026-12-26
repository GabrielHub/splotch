import * as T from 'three'
import { positionLocal, referenceAttribute, sqrt, varying, vec3 } from 'three/tsl'
import type { Node, NodeBuilder, NodeMaterial } from 'three/webgpu'
import { onPaving } from './floorCast.ts'
import { Drawn, type Shade } from './shade.ts'

// The ink of every key line.
export const KEY = vec3(0.055, 0.034, 0.105)
// Where one copy of an instanced drawing stands, and its color as we mix it.
export const standing = referenceAttribute('instanceMatrix', 'mat4') as unknown as Shade
export const tinted: Shade = sqrt(referenceAttribute('instanceColor', 'vec3') as unknown as Shade)
// A value that is the same over a whole copy.
export const flat = (x: Shade): Shade => varying(x).setInterpolation('flat')

// A drawing with many copies. It puts each of them where it belongs by itself,
// so Three need not work that out as well. Its buffers say when they change.
// Marked as dynamic, Three would send all of each again for every pass.
export class Stamped extends Drawn {
  override setupPosition(_builder: NodeBuilder): Node {
    return positionLocal
  }
}

const m = new T.Matrix4(),
  turn = new T.Quaternion(),
  at = new T.Vector3(),
  scale = new T.Vector3(),
  up = new T.Vector3(0, 1, 0),
  level = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2)

// How a mark is cut, when it isn't the outline of a spell. Shared with the
// shader in magic.ts.
export const CUT = { ring: -1, lane: -2, fan: -3, strip: -4, stroke: -5, cross: -6, target: -7 } as const
export type Shape = (typeof CUT)[keyof typeof CUT]

// Seconds a warning takes to be drawn and to clear away.
export const ENTER = 0.18
export const LEAVE = 0.3

// A warning on the floor from one frame to the next.
type Trace = {
  born: number
  seen: number
  gone: number
  x: number
  z: number
  size: number
  rotation: number
  tint: T.Color
  look: number[]
}
const LOOK = 8

// What a mark looks like. `past` is for the pass beyond the rim.
type Drawing = {
  uniforms: Record<string, unknown>
  nodes: (past: boolean) => Partial<NodeMaterial>
}

// One batch of flat marks. Each lies on the stone in view, whatever state the
// stone is in. A second pass can carry them on past the rim of the court.
export class FloorMarks {
  readonly mesh: T.InstancedMesh
  readonly overhang?: T.InstancedMesh
  private readonly data: T.InstancedBufferAttribute
  private readonly cuts: T.InstancedBufferAttribute
  // Seconds since a mark was first drawn, and since it was last asked for.
  private readonly life: T.InstancedBufferAttribute
  // Warnings by whose they are and what kind, so that one which is no longer
  // asked for can clear away by itself.
  private readonly traces = new Map<string, Trace[]>()
  private clock = 0
  private frame = 0
  private owner = ''
  private leash = Infinity
  constructor(drawing: Drawing, capacity: number, order: number, overhang = false) {
    const attribute = (size = 4) => new T.InstancedBufferAttribute(new Float32Array(capacity * size), size)
    this.data = attribute()
    this.cuts = attribute()
    this.life = attribute(2)
    const geometry = new T.PlaneGeometry(2, 2, 8, 8)
    geometry.setAttribute('data', this.data)
    geometry.setAttribute('cut', this.cuts)
    geometry.setAttribute('life', this.life)
    const material = (past: boolean) =>
      new Stamped(drawing.uniforms, {
        ...drawing.nodes(past),
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        ...onPaving,
        ...(past && { depthTest: true, stencilWrite: false }),
      })
    this.mesh = new T.InstancedMesh(geometry, material(false), capacity)
    this.mesh.setColorAt(0, new T.Color())
    if (overhang) {
      this.overhang = new T.InstancedMesh(geometry, material(true), capacity)
      this.overhang.instanceMatrix = this.mesh.instanceMatrix
      this.overhang.instanceColor = this.mesh.instanceColor
    }
    for (const mesh of this.meshes) {
      mesh.renderOrder = order
      mesh.frustumCulled = false
    }
    this.reset()
  }
  get meshes() {
    return this.overhang ? [this.mesh, this.overhang] : [this.mesh]
  }
  reset() {
    this.traces.clear()
    this.begin(0)
    this.mesh.visible = false
    if (this.overhang) this.overhang.visible = false
  }
  begin(clock: number) {
    this.clock = clock
    this.frame++
    this.mesh.count = 0
    this.cue()
  }
  // The marks that follow warn of one thing. They draw themselves in, and clear
  // away once they stop coming. A mark further than `leash` from the last one
  // is a new one. Without an owner, marks simply come and go.
  cue(owner = '', leash = Infinity) {
    this.owner = owner
    this.leash = leash
  }
  put(
    layer: number,
    x: number,
    z: number,
    size: number,
    tint: T.Color,
    opacity: number,
    age: number,
    seed: number,
    rotation: number,
    a = 0,
    b = 0,
    shape = 0,
    d = 0,
  ) {
    if (opacity <= 0 || size < 0.01) return
    const look = [layer, age, opacity, seed % 431, a, b, shape, d]
    const born = this.owner ? this.trace(x, z, size, rotation, tint, look) : -1
    this.write(x, z, size, rotation, tint, look, born < 0 ? ENTER : this.clock - born, -1)
  }
  private trace(x: number, z: number, size: number, rotation: number, tint: T.Color, look: number[]) {
    const key = `${this.owner}|${look[0]}|${Math.min(0, look[6])}`
    let list = this.traces.get(key)
    if (!list) this.traces.set(key, (list = []))
    let found: Trace | undefined,
      best = this.leash
    for (const t of list) {
      // The next blow starts over, even on the same spot.
      if (t.seen === this.frame || t.gone >= 0 || look[1] < t.look[1] - 0.5) continue
      const far = Math.hypot(t.x - x, t.z - z)
      if (far > best) continue
      best = far
      found = t
    }
    const now = { seen: this.frame, x, z, size, rotation, tint, look }
    if (found) Object.assign(found, now)
    else list.push((found = { ...now, born: this.clock, gone: -1 }))
    return found.born
  }
  private write(
    x: number,
    z: number,
    size: number,
    rotation: number,
    tint: T.Color,
    look: number[],
    here: number,
    gone: number,
  ) {
    const i = this.mesh.count
    if (i >= this.data.count) return
    turn.setFromAxisAngle(up, rotation).multiply(level)
    this.mesh.setMatrixAt(i, m.compose(at.set(x, 0, z), turn, scale.set(size, size, 1)))
    this.mesh.setColorAt(i, tint)
    this.data.set(look.slice(0, 4), i * 4)
    this.cuts.set(look.slice(4, LOOK), i * 4)
    this.life.setXY(i, Math.min(1, here / ENTER), gone < 0 ? -1 : gone / LEAVE)
    this.mesh.count++
  }
  // Warnings nobody asked for this frame take a moment to go.
  private fade() {
    for (const [key, list] of this.traces) {
      let kept = 0
      for (const t of list) {
        if (t.seen !== this.frame) {
          if (t.gone < 0) t.gone = this.clock
          const gone = this.clock - t.gone
          if (gone >= LEAVE) continue
          this.write(t.x, t.z, t.size, t.rotation, t.tint, t.look, this.clock - t.born, gone)
        }
        list[kept++] = t
      }
      list.length = kept
      if (!kept) this.traces.delete(key)
    }
  }
  end() {
    this.fade()
    const n = this.mesh.count
    this.mesh.visible = n > 0
    if (this.overhang) {
      this.overhang.count = n
      this.overhang.visible = n > 0
    }
    if (!n) return
    for (const attribute of [
      this.data,
      this.cuts,
      this.life,
      this.mesh.instanceMatrix,
      this.mesh.instanceColor!,
    ]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, n * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
}
