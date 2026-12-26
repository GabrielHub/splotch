import {
  InstancedMesh,
  LinearFilter,
  Matrix4,
  SkinnedMesh,
  StorageBufferAttribute,
  StorageTexture,
  Vector3,
  Vector4,
  type BufferGeometry,
  type Color,
  type ComputeNode,
  type Mesh,
  type NodeBuilder,
  type PointLight,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  abs,
  Break,
  Continue,
  cross,
  dot,
  float,
  Fn,
  fwidth,
  If,
  instanceIndex,
  int,
  length,
  Loop,
  max,
  min,
  normalWorld,
  positionWorld,
  renderGroup,
  select,
  smoothstep,
  storage,
  texture,
  textureStore,
  uniform,
  uniformArray,
  uvec2,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look, shown } from './looks.ts'
import type { Shade } from './shade.ts'
import { SoftSpells, softSpells } from './softSpells.ts'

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

// Split a list of boxes in half along its longest side until few are left. Nodes
// lie in the order a ray walks them, and each knows where to go on when the ray
// misses it. A ray then only has to remember one number, which matters: every
// pixel of the court would otherwise set room aside for a stack it seldom needs.
// `leaf` stores what a node ends with and gives back its name.
export function plant(
  nodes: Float32Array,
  first: number,
  items: Item[],
  most: number,
  leaf: (ids: number[]) => number,
) {
  let next = first
  const split = (from: number, to: number) => {
    const at = next++ * 8
    const box = empty()
    for (let i = from; i < to; i++) {
      const { lo, hi } = items[i]
      grow(box, lo[0], lo[1], lo[2])
      grow(box, hi[0], hi[1], hi[2])
    }
    nodes.set(box.lo, at)
    nodes.set(box.hi, at + 4)
    if (to - from <= most) nodes[at + 7] = leaf(items.slice(from, to).map((i) => i.id))
    else {
      nodes[at + 7] = -1
      const span = box.hi.map((h, k) => h - box.lo[k])
      const axis = span[0] > span[1] && span[0] > span[2] ? 0 : span[1] > span[2] ? 1 : 2
      const part = items.slice(from, to).sort((a, b) => a.lo[axis] + a.hi[axis] - b.lo[axis] - b.hi[axis])
      for (let i = 0; i < part.length; i++) items[from + i] = part[i]
      const middle = (from + to) >> 1
      split(from, middle)
      split(middle, to)
    }
    nodes[at + 3] = next
  }
  if (items.length) split(0, items.length)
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
  readonly count = uniform(0).setGroup(renderGroup)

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
        return first * 8 + ids.length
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
  private march(from: Shade, toward: Shade, far: Shade, any: boolean): Shade {
    return Fn(() => {
      const { nodes, triangles, parts } = this.lists
      const best = float(far).toVar()
      const met = vec3(-1, -1, 0).toVar()
      const misses = (lo: Shade, hi: Shade, o: Shade, inv: Shade): Shade => {
        const a = lo.xyz.sub(o).mul(inv).toVar()
        const b = hi.xyz.sub(o).mul(inv).toVar()
        const l = min(a, b).toVar()
        const h = max(a, b).toVar()
        return max(max(l.x, l.y), max(l.z, 0)).greaterThan(min(min(h.x, h.y), min(h.z, best)))
      }
      const outer = vec3(1).div(toward).toVar()
      const i = int(0).toVar()
      const end = int(nodes.element(int(0)).w).toVar()
      Loop(i.lessThan(end), () => {
        const lo = nodes.element(i.mul(2)).toVar()
        const hi = nodes.element(i.mul(2).add(1)).toVar()
        If(misses(lo, hi, from, outer), () => {
          i.assign(int(lo.w))
          Continue()
        })
        i.addAssign(1)
        If(hi.w.lessThan(0), () => {
          Continue()
        })
        const part = int(hi.w).toVar()
        const row = (k: number): Shade => parts.element(part.mul(4).add(k))
        const [x, y, z] = [0, 1, 2].map((k) => row(k).toVar())
        const o = vec3(dot(x, vec4(from, 1)), dot(y, vec4(from, 1)), dot(z, vec4(from, 1))).toVar()
        // Left unscaled, so that distances stay those of the world.
        const d = vec3(dot(x.xyz, toward), dot(y.xyz, toward), dot(z.xyz, toward)).toVar()
        const inv = vec3(1).div(d).toVar()
        const j = int(row(3).x).toVar()
        const last = int(nodes.element(j.mul(2)).w).toVar()
        Loop(j.lessThan(last), () => {
          const low = nodes.element(j.mul(2)).toVar()
          const high = nodes.element(j.mul(2).add(1)).toVar()
          If(misses(low, high, o, inv), () => {
            j.assign(int(low.w))
            Continue()
          })
          j.addAssign(1)
          If(high.w.lessThan(0), () => {
            Continue()
          })
          const held = int(high.w).toVar()
          Loop(
            { start: held.div(8), end: held.div(8).add(held.mod(8)), name: 'face' },
            ({ face }: { face: Shade }) => {
              const k = face.mul(3).toVar()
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
                met.assign(vec3(float(face), float(part), a.w))
              })
            },
          )
          if (any)
            If(met.x.greaterThanEqual(0), () => {
              Break()
            })
        })
        if (any)
          If(met.x.greaterThanEqual(0), () => {
            Break()
          })
      })
      return vec4(best, met)
    })()
  }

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
      open.assign(select(this.march(from, way, float(0.999), true).y.lessThan(0), 1, 0))
    })
    return open
  })

  // What a ray meets: its color, and in w how far away. Negative if nothing.
  readonly strike = Fn(([from, toward, far]: Shade[], builder: NodeBuilder) => {
    if (!this.able(builder)) return vec4(0, 0, 0, -1)
    const seen = vec4(0, 0, 0, -1).toVar()
    If(this.count.greaterThan(0), () => {
      const met = this.march(from, toward, far, false).toVar()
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
export const spellShadows = look('spellShadows', {
  title: 'Shadows thrown by spells, ray traced',
  on: true,
  gpu: true,
  ms: 3.3,
})
const traced = spellShadows.value

// A spell held in a glove would be shut in by the hand around it, so whatever is
// this close to the light lets it through.
const GRIP = 0.45

// The shadows that spells throw on the court. What catches them is the floor, so
// rays go out from points of the floor and not from every pixel of the screen.
// Each light has its own patch of points around it, one to a color channel, and
// the stone cuts between them with a sharp edge. The cost is the same at any
// resolution, and a map that lies still can't shimmer as the camera moves.
const POINTS = 384
export class SpellShadows {
  private readonly spots: Vector4[]
  private readonly list: Shade
  private readonly map = new StorageTexture(POINTS, POINTS)
  private readonly cast: ComputeNode
  private readonly soft: SoftSpells
  private readonly lights: readonly PointLight[]

  constructor(lights: readonly PointLight[]) {
    this.lights = lights
    this.spots = lights.map(() => new Vector4())
    const list = (this.list = uniformArray(this.spots, 'vec4').setGroup(renderGroup) as Shade)
    this.map.minFilter = this.map.magFilter = LinearFilter
    this.map.generateMipmaps = false
    this.soft = new SoftSpells(this.map, list, this.spots, POINTS)
    this.cast = Fn(() => {
      const at = uvec2(instanceIndex.mod(POINTS), instanceIndex.div(POINTS)).toVar()
      const spread = vec2(at).add(0.5).div(POINTS).sub(0.5).mul(2).toVar()
      const open = vec3(1).toVar()
      Loop(lights.length, ({ i }: { i: Shade }) => {
        const light = list.element(i).toVar()
        const way = spread.mul(light.w).toVar()
        If(light.w.greaterThan(0).and(dot(way, way).lessThan(light.w.mul(light.w))), () => {
          const from = vec3(light.x.add(way.x), 0.02, light.z.add(way.y)).toVar()
          const aim = this.soft.aim(from, light, at).toVar()
          const to = aim.sub(from).toVar()
          const far = length(to)
          open.element(i).assign(rays.clear(from, aim.sub(to.mul(float(GRIP).div(far)))))
        })
      })
      textureStore(this.map, at, vec4(open, 1))
    })().compute(POINTS * POINTS) as unknown as ComputeNode
    const picture = texture(this.map) as Shade
    const smooth = texture(this.soft.map) as Shade
    lights.forEach((light, i) => {
      const shade = Fn(() => {
        const open = float(1).toVar()
        const fine = length(fwidth(positionWorld.xz)).toVar()
        const spot = list.element(int(i)).toVar()
        // Only what lies flat and low is part of the floor.
        const floor = positionWorld.y.lessThan(0.3).and(normalWorld.y.greaterThan(0.6))
        If(traced.greaterThan(0).and(spot.w.greaterThan(0)).and(floor), () => {
          const at = positionWorld.xz.sub(spot.xz).div(spot.w).mul(0.5).add(0.5)
          const share = picture.sample(at).level(0)
          open.assign(smoothstep(0.3, 0.7, [share.r, share.g, share.b][i]))
          If(softSpells.value.greaterThan(0), () => {
            const part = smooth.sample(at).level(0)
            open.assign(this.soft.printed([part.r, part.g, part.b][i], positionWorld.xz, fine))
          })
        })
        return open
      })()
      light.castShadow = true
      Object.assign(light.shadow, { shadowNode: shade })
    })
  }

  // Make its shaders ready, so that the first spell of a match needn't wait.
  async compile(renderer: WebGPURenderer) {
    if (!canTrace(renderer)) return
    for (const step of [this.cast, ...this.soft.steps]) await renderer.compileComputeAsync(step)
  }

  // Whether any light is bright enough to throw one.
  get needed() {
    return shown(spellShadows) && this.lights.some((l) => l.intensity > 0.05)
  }

  // Call it after the rays know where everything stands.
  trace(renderer: WebGPURenderer) {
    this.lights.forEach(({ position, intensity, distance }, i) =>
      this.spots[i].set(position.x, position.y, position.z, intensity > 0.05 ? distance : 0),
    )
    if (!this.needed) return
    this.soft.begin()
    renderer.compute(this.cast)
    if (shown(softSpells)) this.soft.finish(renderer)
  }
}
