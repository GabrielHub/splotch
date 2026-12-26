import {
  InstancedMesh,
  LinearFilter,
  Matrix4,
  SkinnedMesh,
  StorageBufferAttribute,
  StorageTexture,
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
import { plant, refit } from './boxTree.ts'
import { fieldShadows, FieldShadows } from './fieldShadows.ts'
import { crest } from './floorCast.ts'
import { look, shown } from './looks.ts'
import type { Shade } from './shade.ts'
import { SoftSpells, softSpells } from './softSpells.ts'

// Rays through the court, traced in the shaders themselves. A spell asks what
// stands between it and the stone, and wet stone asks what it mirrors.
//
// A fighter is made of stiff parts that each follow one bone, so every part gets
// a tree of its own, built once. What moves is only where the parts are, and one
// small tree over all of them follows along.

// Triangles to a leaf. More make shallow trees, fewer make long ones.
const LEAF = 4
// Room for some forty kinds of fighter. A floor has far fewer.
const NODES = 1 << 17
const TRIANGLES = 1 << 17
const PARTS = 1024
const COLORS = 13
// Frames until the tree over the parts is planted anew.
const KEEP = 10

// The parts of one shape: which bone each follows, and where its tree starts.
type Part = { bone: number; root: number }
// Anything a ray can meet. `colors` are what it looks like in a mirror.
export type Solid = { mesh: Mesh; colors?: readonly Color[]; shape?: BufferGeometry }

const placed = new Matrix4()

// Where a box ends up, in `out`, and the way back from there as three rows of
// `rows`. Returns false for a part folded away to nothing, which is nowhere.
function settle(
  m: Matrix4,
  box: Float32Array,
  b: number,
  out: Float32Array,
  o: number,
  rows: Float32Array,
  r: number,
) {
  const e = m.elements
  const c0 = e[5] * e[10] - e[6] * e[9]
  const c1 = e[6] * e[8] - e[4] * e[10]
  const c2 = e[4] * e[9] - e[5] * e[8]
  const size = e[0] * c0 + e[1] * c1 + e[2] * c2
  if (Math.abs(size) < 1e-12) return false
  rows[r] = c0 / size
  rows[r + 1] = c1 / size
  rows[r + 2] = c2 / size
  rows[r + 4] = (e[2] * e[9] - e[1] * e[10]) / size
  rows[r + 5] = (e[0] * e[10] - e[2] * e[8]) / size
  rows[r + 6] = (e[1] * e[8] - e[0] * e[9]) / size
  rows[r + 8] = (e[1] * e[6] - e[2] * e[5]) / size
  rows[r + 9] = (e[2] * e[4] - e[0] * e[6]) / size
  rows[r + 10] = (e[0] * e[5] - e[1] * e[4]) / size
  for (let k = 0; k < 12; k += 4)
    rows[r + k + 3] = -(rows[r + k] * e[12] + rows[r + k + 1] * e[13] + rows[r + k + 2] * e[14])
  for (let k = 0; k < 3; k++) {
    let middle = e[12 + k]
    let half = 0
    for (let j = 0; j < 3; j++) {
      const lo = box[b + j]
      const hi = box[b + 4 + j]
      middle += (e[j * 4 + k] * (lo + hi)) / 2
      half += (Math.abs(e[j * 4 + k]) * (hi - lo)) / 2
    }
    out[o + k] = middle - half
    out[o + 3 + k] = middle + half
  }
  return true
}

export class Rays {
  private readonly nodes = new Float32Array(NODES * 8)
  private readonly triangles = new Float32Array(TRIANGLES * 12)
  private readonly parts = new Float32Array(PARTS * 16)
  private readonly colors = new Float32Array(PARTS * 4)
  private readonly boxes = new Float32Array(PARTS * 6)
  // The first nodes are for the tree over the parts. The rest are the shapes.
  private free = PARTS * 2
  private triangle = 0
  // How many parts the tree was planted for, and how many frames ago.
  private planted = 0
  private age = 0
  private readonly shapes = new Map<BufferGeometry, Part[]>()
  private lesson?: Generator<void>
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
  readonly count = uniform(0).setGroup(renderGroup);

  // Build the trees of a shape, one limb at a time. Whatever there is no room for
  // stays out of every ray's way.
  private *learn(shape: BufferGeometry, skinned: boolean): Generator<void> {
    const { position, skinIndex, skinWeight, art } = shape.attributes
    // Some shapes keep a plainer list of the same faces. See dice() in brinks.ts.
    const index: ArrayLike<number> | undefined = shape.userData.lean ?? shape.index?.array
    const corners = index ? index.length : position.count
    const at = (i: number) => (index ? index[i] : i)
    const bones = new Map<number, number[]>()
    const parts: Part[] = []
    if (this.triangle + corners / 3 > TRIANGLES || this.free + corners / 3 > NODES) {
      this.shapes.set(shape, parts)
      return
    }
    for (let i = 0; i < corners; i += 3) {
      if (i % 3000 === 2997) yield
      const v = at(i)
      // The thin inside-out shell that draws the ink line isn't a surface.
      if (art && Math.round(art.getX(v)) % 16 === 0) continue
      const bone = !skinned
        ? 0
        : skinWeight.getY(v) > skinWeight.getX(v)
          ? skinIndex.getY(v)
          : skinIndex.getX(v)
      const list = bones.get(bone)
      if (list) list.push(i)
      else bones.set(bone, [i])
    }
    const { nodes, triangles } = this.buffers
    const point = (v: number) => [position.getX(v), position.getY(v), position.getZ(v)]
    for (const [bone, faces] of bones) {
      yield
      const boxes = new Float32Array(faces.length * 6)
      faces.forEach((i, n) => {
        const [a, b, c] = [point(at(i)), point(at(i + 1)), point(at(i + 2))]
        for (let k = 0; k < 3; k++) {
          boxes[n * 6 + k] = Math.min(a[k], b[k], c[k])
          boxes[n * 6 + 3 + k] = Math.max(a[k], b[k], c[k])
        }
      })
      const root = this.free
      const start = this.triangle
      this.free = plant(this.nodes, root, boxes, faces.length, LEAF, (ids) => {
        const first = this.triangle
        for (const id of ids) {
          const i = faces[id]
          const [a, b, c] = [point(at(i)), point(at(i + 1)), point(at(i + 2))]
          const o = this.triangle++ * 12
          this.triangles.set([...a, art ? Math.round(art.getX(at(i))) % 16 : 0], o)
          for (let k = 0; k < 3; k++) {
            this.triangles[o + 4 + k] = b[k] - a[k]
            this.triangles[o + 8 + k] = c[k] - a[k]
          }
        }
        return first * 8 + ids.length
      })
      parts.push({ bone, root })
      triangles.addUpdateRange(start * 12, (this.triangle - start) * 12)
      nodes.addUpdateRange(root * 8, (this.free - root) * 8)
      triangles.needsUpdate = nodes.needsUpdate = true
    }
    this.shapes.set(shape, parts)
  }

  // Learn the shapes that are new here, a little in every frame, so that nobody
  // who walks in holds the picture up. Call it every frame.
  study(solids: Iterable<Solid>, milliseconds = 0.7) {
    const until = performance.now() + milliseconds
    do {
      if (this.lesson && !this.lesson.next().done) continue
      this.lesson = undefined
      for (const { mesh, shape = mesh.geometry } of solids) {
        if (this.shapes.has(shape)) continue
        this.lesson = this.learn(shape, mesh instanceof SkinnedMesh)
        break
      }
    } while (this.lesson && performance.now() < until)
  }

  // Forget every shape once the room for them runs low. Do it between fights,
  // since it takes a moment to learn who is there again.
  tidy() {
    if (this.triangle < TRIANGLES / 2 && this.free < NODES / 2) return
    this.shapes.clear()
    this.lesson = undefined
    this.free = PARTS * 2
    this.triangle = this.planted = this.count.value = 0
  }

  // Where everything is now. Only worth it when something looks along a ray.
  update(solids: Iterable<Solid>) {
    let count = 0
    let painted = 0
    let repainted = false
    for (const { mesh, colors, shape = mesh.geometry } of solids) {
      const parts = this.shapes.get(shape)
      if (!parts) continue
      const skinned = mesh instanceof SkinnedMesh
      let palette = 0
      if (colors && painted + COLORS <= PARTS) {
        palette = painted + 1
        for (const { r, g, b } of colors) {
          const o = painted++ * 4
          const kept = this.colors
          if (kept[o] === Math.fround(r) && kept[o + 1] === Math.fround(g) && kept[o + 2] === Math.fround(b))
            continue
          kept.set([r, g, b, 1], o)
          repainted = true
        }
      }
      const copies = mesh instanceof InstancedMesh ? mesh.count : 1
      for (let copy = 0; copy < copies; copy++)
        for (const { bone, root } of parts) {
          if (count >= PARTS) break
          if (skinned) {
            const { skeleton, bindMatrix } = mesh
            placed
              .multiplyMatrices(skeleton.bones[bone].matrixWorld, skeleton.boneInverses[bone])
              .multiply(bindMatrix)
          } else if (mesh instanceof InstancedMesh) {
            mesh.getMatrixAt(copy, placed)
            placed.premultiply(mesh.matrixWorld)
          } else placed.copy(mesh.matrixWorld)
          if (!settle(placed, this.nodes, root * 8, this.boxes, count * 6, this.parts, count * 16)) continue
          this.parts[count * 16 + 12] = root
          this.parts[count * 16 + 13] = palette
          count++
        }
    }
    this.count.value = count
    if (!count) return
    // A fighter gets nowhere in a few frames, so the tree is still a good one.
    if (count !== this.planted || ++this.age > KEEP) {
      plant(this.nodes, 0, this.boxes, count, 1, ([id]) => id)
      this.planted = count
      this.age = 0
    } else refit(this.nodes, this.boxes, count)
    this.buffers.nodes.addUpdateRange(0, count * 2 * 8)
    this.buffers.nodes.needsUpdate = this.buffers.parts.needsUpdate = true
    this.buffers.parts.addUpdateRange(0, count * 16)
    if (repainted) this.buffers.colors.needsUpdate = true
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
  ms: 0.6,
})

// A spell held in a glove would be shut in by the hand around it, so whatever is
// this close to the light lets it through.
const GRIP = 0.45

// The shadows that spells throw on the court. What catches them is the floor, so
// rays go out from points of the floor and not from every pixel of the screen.
// Each light has its own patch of points around it, one to a color channel, and
// the stone cuts between them with a sharp edge. The cost is the same at any
// resolution, and a map that lies still can't shimmer as the camera moves.
const POINTS = 384
// Light on the stone that nobody misses, next to a sun of about 1.5.
const FAINT = 0.03
// How far along the floor from under a light its shadows can still be seen. Most
// of its patch lies in the last few metres, where it hardly shines.
export function reachOf({ position, color, intensity, distance, decay }: PointLight) {
  const bright = intensity * Math.max(color.r, color.g, color.b)
  const shine = (along: number) => {
    const far = Math.hypot(along, position.y)
    const left = Math.max(0, 1 - (far / distance) ** 4)
    return (bright * far ** -decay * left * left * position.y) / far
  }
  let [near, far] = [0, distance]
  for (let i = 0; i < 8; i++) {
    const along = (near + far) / 2
    if (shine(along) > FAINT) near = along
    else far = along
  }
  return far
}

export class SpellShadows {
  private readonly spots: Vector4[]
  // How far from under each light rays are worth sending.
  private readonly reaches: number[]
  private readonly map = new StorageTexture(POINTS, POINTS)
  private readonly cast: ComputeNode
  private readonly soft: SoftSpells
  private readonly lights: readonly PointLight[]
  // The picture above, or the plain one that stands in for it.
  private readonly picture = texture(this.map) as Shade
  private readonly plain: FieldShadows
  private readonly on = uniform(0).setGroup(renderGroup)

  constructor(lights: readonly PointLight[]) {
    this.lights = lights
    this.spots = lights.map(() => new Vector4())
    this.reaches = lights.map(() => 0)
    const list = uniformArray(this.spots, 'vec4').setGroup(renderGroup) as Shade
    const reaches = uniformArray(this.reaches, 'float').setGroup(renderGroup) as Shade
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
        const reach = reaches.element(i).toVar()
        If(light.w.greaterThan(0).and(dot(way, way).lessThan(reach.mul(reach))), () => {
          const from = vec3(light.x.add(way.x), 0.02, light.z.add(way.y)).toVar()
          const aim = this.soft.aim(from, light, at).toVar()
          const to = aim.sub(from).toVar()
          const far = length(to)
          open.element(i).assign(rays.clear(from, aim.sub(to.mul(float(GRIP).div(far)))))
        })
      })
      textureStore(this.map, at, vec4(open, 1))
    })().compute(POINTS * POINTS) as unknown as ComputeNode
    this.plain = new FieldShadows(list, lights.length)
    lights.forEach((light, i) => {
      const shade = Fn(() => {
        const open = float(1).toVar()
        const fine = length(fwidth(positionWorld.xz)).toVar()
        const spot = list.element(int(i)).toVar()
        // Only what lies flat and low is part of the floor.
        const floor = positionWorld.y.lessThan(crest.add(0.3)).and(normalWorld.y.greaterThan(0.6))
        If(this.on.greaterThan(0).and(spot.w.greaterThan(0)).and(floor), () => {
          const way = positionWorld.xz.sub(spot.xz).toVar()
          const at = way.div(spot.w).mul(0.5).add(0.5).toVar()
          const share = this.picture.sample(at).level(0)
          const part = [share.r, share.g, share.b][i].toVar()
          open.assign(smoothstep(0.3, 0.7, part))
          If(softSpells.value.greaterThan(0).and(spellShadows.value.greaterThan(0)), () => {
            open.assign(this.soft.printed(part, positionWorld.xz, fine))
          })
          // Let go of the shadow before the rays run out, so that no edge shows.
          const reach = reaches.element(int(i))
          open.assign(max(open, smoothstep(reach.mul(0.7), reach.mul(0.95), length(way))))
        })
        return open
      })()
      light.castShadow = true
      Object.assign(light.shadow, { shadowNode: shade })
    })
  }

  // Make its shaders ready, so that the first spell of a match needn't wait.
  async compile(renderer: WebGPURenderer) {
    await this.plain.compile(renderer)
    if (!canTrace(renderer)) return
    for (const step of [this.cast, ...this.soft.steps]) await renderer.compileComputeAsync(step)
  }

  // Whether any light is bright enough to throw one.
  private get bright() {
    return this.lights.some((l) => l.intensity > 0.05)
  }
  get needed() {
    return shown(spellShadows) && this.bright
  }
  // Whether they come from the map of distances this time. See courtField.ts.
  get simple() {
    return !shown(spellShadows) && shown(fieldShadows) && this.bright
  }

  // Call it after the rays, or the map of distances, know where everything is.
  trace(renderer: WebGPURenderer) {
    this.lights.forEach((light, i) => {
      const { position, intensity, distance } = light
      this.spots[i].set(position.x, position.y, position.z, intensity > 0.05 ? distance : 0)
      this.reaches[i] = reachOf(light)
    })
    const { needed, simple } = this
    this.on.value = Number(needed || simple)
    if (simple) this.picture.value = this.plain.render(renderer)
    if (!needed) return
    // Only one of the two is ever shown, and the stone has no room for both.
    this.picture.value = shown(softSpells) ? this.soft.map : this.map
    this.soft.begin()
    renderer.compute(this.cast)
    if (shown(softSpells)) this.soft.finish(renderer)
  }
}
