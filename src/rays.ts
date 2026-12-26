import {
  InstancedMesh,
  Matrix4,
  SkinnedMesh,
  StorageBufferAttribute,
  Vector3,
  type BufferGeometry,
  type Color,
  type Mesh,
  type NodeBuilder,
  type PointLight,
} from 'three/webgpu'
import {
  abs,
  array,
  Break,
  Continue,
  cross,
  dot,
  float,
  Fn,
  If,
  int,
  length,
  Loop,
  max,
  min,
  normalWorld,
  positionWorld,
  select,
  storage,
  uniform,
  vec3,
  vec4,
} from 'three/tsl'
import type { Shade } from './shade.ts'

// Rays through the court, traced in the shaders themselves. A spell asks what
// stands between it and the stone, and wet stone asks what it mirrors.
//
// A fighter is made of stiff parts that each follow one bone, so every part gets
// a tree of its own, built once. What moves is only where the parts are, and one
// small tree over all of them is built anew each frame.

// Triangles to a leaf. More make shallow trees, fewer make long ones.
const LEAF = 4
const NODES = 1 << 17
const TRIANGLES = 1 << 16
const PARTS = 1024
const COLORS = 13
// Deep enough for both trees at once.
const STACK = 40

type Box = { lo: number[]; hi: number[] }
type Item = Box & { id: number }
const empty = (): Box => ({ lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] })
function grow(box: Box, x: number, y: number, z: number) {
  const at = [x, y, z]
  for (let k = 0; k < 3; k++) {
    if (at[k] < box.lo[k]) box.lo[k] = at[k]
    if (at[k] > box.hi[k]) box.hi[k] = at[k]
  }
}

// Split a list of boxes in half along its longest side until few are left. The
// two halves of a node lie side by side. `leaf` stores what a node ends with and
// says where.
export function plant(
  nodes: Float32Array,
  first: number,
  items: Item[],
  most: number,
  leaf: (ids: number[]) => number,
) {
  let next = first + 1
  const split = (at: number, from: number, to: number) => {
    const box = empty()
    for (let i = from; i < to; i++) {
      const { lo, hi } = items[i]
      grow(box, lo[0], lo[1], lo[2])
      grow(box, hi[0], hi[1], hi[2])
    }
    nodes.set(box.lo, at * 8)
    nodes.set(box.hi, at * 8 + 4)
    if (to - from <= most) {
      nodes[at * 8 + 3] = leaf(items.slice(from, to).map((i) => i.id))
      nodes[at * 8 + 7] = to - from
      return
    }
    const span = box.hi.map((h, k) => h - box.lo[k])
    const axis = span[0] > span[1] && span[0] > span[2] ? 0 : span[1] > span[2] ? 1 : 2
    const part = items.slice(from, to).sort((a, b) => a.lo[axis] + a.hi[axis] - b.lo[axis] - b.hi[axis])
    for (let i = 0; i < part.length; i++) items[from + i] = part[i]
    const middle = (from + to) >> 1
    const child = next
    next += 2
    nodes[at * 8 + 3] = child
    nodes[at * 8 + 7] = 0
    split(child, from, middle)
    split(child + 1, middle, to)
  }
  if (items.length) split(first, 0, items.length)
  return next
}

// The parts of one shape: which bone each follows, and where its tree starts.
type Part = { bone: number; root: number; box: Box }
// Anything a ray can meet. `colors` are what it looks like in a mirror.
export type Solid = { mesh: Mesh; colors?: readonly Color[]; shape?: BufferGeometry }

const inverse = new Matrix4()
const placed = new Matrix4()
const corner = new Vector3()

export class Rays {
  private readonly nodes = new Float32Array(NODES * 8)
  private readonly triangles = new Float32Array(TRIANGLES * 12)
  private readonly parts = new Float32Array(PARTS * 16)
  private readonly colors = new Float32Array(PARTS * 4)
  // The first nodes are for the tree over the parts, which is planted again
  // every frame. The rest are the shapes.
  private free = PARTS * 2
  private triangle = 0
  private readonly shapes = new Map<BufferGeometry, Part[]>()
  private readonly buffers = {
    nodes: new StorageBufferAttribute(this.nodes, 4),
    triangles: new StorageBufferAttribute(this.triangles, 4),
    parts: new StorageBufferAttribute(this.parts, 4),
    colors: new StorageBufferAttribute(this.colors, 4),
  }
  // Named once for every shader. A card may read no more than eight such lists.
  private readonly lists = {
    nodes: storage(this.buffers.nodes, 'vec4', NODES * 2).toReadOnly(),
    triangles: storage(this.buffers.triangles, 'vec4', TRIANGLES * 3).toReadOnly(),
    parts: storage(this.buffers.parts, 'vec4', PARTS * 4).toReadOnly(),
    colors: storage(this.buffers.colors, 'vec4', PARTS).toReadOnly(),
  }
  // How many parts there are to meet. With none, no ray sets out.
  readonly count = uniform(0)

  // Build the trees of a shape. Returns false once the room for them is gone.
  private learn(shape: BufferGeometry, skinned: boolean) {
    const { position, skinIndex, skinWeight, art } = shape.attributes
    const index = shape.index
    const corners = index ? index.count : position.count
    const at = (i: number) => (index ? index.getX(i) : i)
    const bones = new Map<number, Item[]>()
    const start = this.triangle
    const rootsFrom = this.free
    if (start + corners / 3 > TRIANGLES || this.free + corners > NODES) return false
    const found: number[][] = []
    for (let i = 0; i < corners; i += 3) {
      const v = [at(i), at(i + 1), at(i + 2)]
      // The thin inside-out shell that draws the ink line isn't a surface.
      if (art && Math.round(art.getX(v[0])) % 16 === 0) continue
      const bone =
        skinned && skinWeight.getY(v[0]) > skinWeight.getX(v[0])
          ? skinIndex.getY(v[0])
          : skinned
            ? skinIndex.getX(v[0])
            : 0
      const box = empty()
      for (const k of v) grow(box, position.getX(k), position.getY(k), position.getZ(k))
      const list = bones.get(bone) ?? []
      list.push({ ...box, id: found.length })
      bones.set(bone, list)
      found.push(v)
    }
    const parts: Part[] = []
    for (const [bone, items] of bones) {
      const root = this.free
      this.free = plant(this.nodes, root, items, LEAF, (ids) => {
        const first = this.triangle
        for (const id of ids) {
          const [a, b, c] = found[id]
          const o = this.triangle++ * 12
          const [x, y, z] = [position.getX(a), position.getY(a), position.getZ(a)]
          this.triangles.set([x, y, z, art ? Math.round(art.getX(a)) % 16 : 0], o)
          this.triangles.set([position.getX(b) - x, position.getY(b) - y, position.getZ(b) - z, 0], o + 4)
          this.triangles.set([position.getX(c) - x, position.getY(c) - y, position.getZ(c) - z, 0], o + 8)
        }
        return first
      })
      const n = root * 8
      parts.push({
        bone,
        root,
        box: {
          lo: Array.from(this.nodes.subarray(n, n + 3)),
          hi: Array.from(this.nodes.subarray(n + 4, n + 7)),
        },
      })
    }
    this.shapes.set(shape, parts)
    this.buffers.triangles.addUpdateRange(start * 12, (this.triangle - start) * 12)
    this.buffers.triangles.needsUpdate = true
    this.buffers.nodes.addUpdateRange(rootsFrom * 8, (this.free - rootsFrom) * 8)
    this.buffers.nodes.needsUpdate = true
    return true
  }

  // Learn the shapes that are new here, one at a time, so a crowd that walks in
  // together doesn't hold the picture up. Call it every frame.
  study(solids: Iterable<Solid>) {
    for (const { mesh, shape = mesh.geometry } of solids) {
      if (this.shapes.has(shape)) continue
      // Whatever there is no room for stays out of every ray's way.
      if (!this.learn(shape, mesh instanceof SkinnedMesh)) this.shapes.set(shape, [])
      return
    }
  }

  // Where everything is now. Only worth it when something looks along a ray.
  update(solids: Iterable<Solid>) {
    const items: Item[] = []
    let painted = 0
    for (const { mesh, colors, shape = mesh.geometry } of solids) {
      const parts = this.shapes.get(shape)
      const skinned = mesh instanceof SkinnedMesh
      if (!parts) continue
      let palette = 0
      if (colors && painted + COLORS <= PARTS) {
        palette = painted + 1
        colors.forEach((c, i) => this.colors.set([c.r, c.g, c.b, 1], (painted + i) * 4))
        painted += COLORS
      }
      const copies = mesh instanceof InstancedMesh ? mesh.count : 1
      for (let copy = 0; copy < copies; copy++)
        for (const { bone, root, box } of parts) {
          const n = items.length
          if (n >= PARTS) break
          if (skinned) {
            const { skeleton, bindMatrix } = mesh
            placed
              .multiplyMatrices(skeleton.bones[bone].matrixWorld, skeleton.boneInverses[bone])
              .multiply(bindMatrix)
          } else if (mesh instanceof InstancedMesh) {
            mesh.getMatrixAt(copy, placed)
            placed.premultiply(mesh.matrixWorld)
          } else placed.copy(mesh.matrixWorld)
          // A part folded away to nothing is nowhere.
          if (Math.abs(placed.determinant()) < 1e-12) continue
          const e = inverse.copy(placed).invert().elements
          this.parts.set(
            [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14], root, palette, 0, 0],
            n * 16,
          )
          const world = empty()
          for (let k = 0; k < 8; k++) {
            corner
              .set(box[k & 1 ? 'hi' : 'lo'][0], box[k & 2 ? 'hi' : 'lo'][1], box[k & 4 ? 'hi' : 'lo'][2])
              .applyMatrix4(placed)
            grow(world, corner.x, corner.y, corner.z)
          }
          items.push({ ...world, id: n })
        }
    }
    this.count.value = items.length
    if (!items.length) return
    plant(this.nodes, 0, items, 1, ([id]) => id)
    this.buffers.nodes.addUpdateRange(0, items.length * 2 * 8)
    this.buffers.nodes.needsUpdate = this.buffers.parts.needsUpdate = true
    this.buffers.parts.addUpdateRange(0, items.length * 16)
    if (painted) this.buffers.colors.needsUpdate = true
  }

  // Follow one ray. `any` stops at the first thing in the way. Gives back how far
  // it got, and which triangle and part it met, or -1.
  private readonly march = Fn(([from, toward, far, any]: Shade[]) => {
    const { nodes, triangles, parts } = this.lists
    const best = float(far).toVar()
    const met = vec3(-1, -1, 0).toVar()
    const stack = array('int', STACK).toVar()
    const top = int(1).toVar()
    // The height of the stack at which the ray leaves the part it is in.
    const within = int(-1).toVar()
    const part = int(-1).toVar()
    const o = vec3(from).toVar()
    const d = vec3(toward).toVar()
    const inv = vec3(1).div(d).toVar()
    const reach = (n: Shade): Shade => {
      const a = nodes.element(n.mul(2)).xyz.sub(o).mul(inv).toVar()
      const b = nodes.element(n.mul(2).add(1)).xyz.sub(o).mul(inv).toVar()
      const l = min(a, b).toVar()
      const h = max(a, b).toVar()
      const enter = max(max(l.x, l.y), max(l.z, 0)).toVar()
      return select(enter.lessThanEqual(min(min(h.x, h.y), min(h.z, best))), enter, 1e9)
    }
    stack.element(int(0)).assign(0)
    Loop(top.greaterThan(0), () => {
      If(top.lessThanEqual(within), () => {
        within.assign(-1)
        o.assign(from)
        d.assign(toward)
        inv.assign(vec3(1).div(d))
      })
      top.subAssign(1)
      const at = stack.element(top).toVar()
      const child = int(nodes.element(at.mul(2)).w).toVar()
      const held = int(nodes.element(at.mul(2).add(1)).w).toVar()
      If(held.equal(0), () => {
        const left = reach(child).toVar()
        const right = reach(child.add(1)).toVar()
        const first = select(left.lessThanEqual(right), child, child.add(1)).toVar()
        // Put the nearer half on top.
        If(max(left, right).lessThan(1e9), () => {
          stack.element(top).assign(child.mul(2).add(1).sub(first))
          top.addAssign(1)
        })
        If(min(left, right).lessThan(1e9), () => {
          stack.element(top).assign(first)
          top.addAssign(1)
        })
        Continue()
      })
      If(within.lessThan(0), () => {
        within.assign(top)
        part.assign(child)
        const row = (k: number): Shade => parts.element(child.mul(4).add(k))
        const [x, y, z] = [0, 1, 2].map((k) => row(k).toVar())
        o.assign(vec3(dot(x, vec4(from, 1)), dot(y, vec4(from, 1)), dot(z, vec4(from, 1))))
        // Left unscaled, so that distances stay those of the world.
        d.assign(vec3(dot(x.xyz, toward), dot(y.xyz, toward), dot(z.xyz, toward)))
        inv.assign(vec3(1).div(d))
        stack.element(top).assign(int(row(3).x))
        top.addAssign(1)
        Continue()
      })
      Loop({ start: int(0), end: held, name: 'leaf' }, ({ leaf }: { leaf: Shade }) => {
        const k = child.add(leaf).mul(3).toVar()
        const a = triangles.element(k).toVar()
        const e = triangles.element(k.add(1)).xyz.toVar()
        const f = triangles.element(k.add(2)).xyz.toVar()
        const p = cross(d, f).toVar()
        const q = dot(e, p).toVar()
        const w = o.sub(a.xyz).toVar()
        const u = dot(w, p).div(q).toVar()
        const c = cross(w, e).toVar()
        const v = dot(d, c).div(q).toVar()
        const t = dot(f, c).div(q).toVar()
        const hit = abs(q).greaterThan(1e-12).and(u.greaterThanEqual(0)).and(v.greaterThanEqual(0))
        If(hit.and(u.add(v).lessThanEqual(1)).and(t.greaterThan(1e-4)).and(t.lessThan(best)), () => {
          best.assign(t)
          met.assign(vec3(float(child.add(leaf)), float(part), a.w))
        })
      })
      If(any.and(met.x.greaterThanEqual(0)), () => {
        Break()
      })
    })
    return vec4(best, met)
  })

  // Where no shader can read the trees, no ray meets anything.
  private readonly able = (builder: NodeBuilder) =>
    canTrace((builder as unknown as { renderer: unknown }).renderer)

  // 1 if nothing stands between two points of the world, 0 if something does.
  readonly clear = Fn(([from, to]: Shade[], builder: NodeBuilder) => {
    if (!this.able(builder)) return float(1)
    const open = float(1).toVar()
    If(this.count.greaterThan(0), () => {
      const way = to.sub(from).toVar()
      // Measured in shares of the way, so the end is at 1.
      open.assign(select(this.march(from, way, float(0.999), int(1).equal(1)).y.lessThan(0), 1, 0))
    })
    return open
  })

  // What a ray meets: its color, and in w how far away. Negative if nothing.
  readonly strike = Fn(([from, toward, far]: Shade[], builder: NodeBuilder) => {
    if (!this.able(builder)) return vec4(0, 0, 0, -1)
    const seen = vec4(0, 0, 0, -1).toVar()
    If(this.count.greaterThan(0), () => {
      const met = this.march(from, toward, far, int(1).equal(0)).toVar()
      If(met.y.greaterThanEqual(0), () => {
        const { parts, colors } = this.lists
        const palette = int(parts.element(int(met.z).mul(4).add(3)).y).toVar()
        const dye = colors.element(max(palette.sub(1), 0).add(int(met.w))).rgb
        seen.assign(vec4(select(palette.greaterThan(0), dye, vec3(0.16)), met.x))
      })
    })
    return seen
  })
}

// Only WebGPU lets a shader read a list as long as the trees are.
export const canTrace = (renderer: unknown) =>
  !!(renderer as { backend: { isWebGPUBackend?: boolean } }).backend.isWebGPUBackend

// Every shader asks the same rays.
export const rays = new Rays()
// Whether they are worth their time on this machine. See Resolution.
export const traced = uniform(1)

// A spell held in a glove would be shut in by the hand around it, so whatever is
// this close to the light lets it through.
const GRIP = 0.45

// The shadows a spell throws. Three asks a light for them wherever it shines, so
// the stone, the cast and their coats all get the same ones.
export function throwShadows(light: PointLight) {
  const at = uniform(light.position)
  const power = uniform(0).onRenderUpdate(() => light.intensity)
  const reach = uniform(0).onRenderUpdate(() => light.distance)
  const shade = Fn(() => {
    const open = float(1).toVar()
    const from = positionWorld.add(normalWorld.mul(0.025)).toVar()
    const way = at.sub(from).toVar()
    const far = length(way).toVar()
    // Ask only where there is light to lose, on the side that faces it.
    const lit = power.greaterThan(0.05).and(far.lessThan(reach)).and(dot(way, normalWorld).greaterThan(0))
    If(traced.greaterThan(0).and(lit).and(far.greaterThan(GRIP)), () => {
      open.assign(rays.clear(from, at.sub(way.mul(float(GRIP).div(far)))))
    })
    return open
  })()
  light.castShadow = true
  Object.assign(light.shadow, { shadowNode: shade })
}
