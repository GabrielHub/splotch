import {
  Color,
  HalfFloatType,
  InstancedMesh,
  Matrix4,
  Mesh,
  NearestFilter,
  RenderTarget,
  Scene,
  SkinnedMesh,
  StorageBufferAttribute,
  Vector3,
  type BufferAttribute,
  type Object3D,
  type PerspectiveCamera,
} from 'three/webgpu'
import {
  attribute,
  dot,
  Fn,
  instanceIndex,
  int,
  positionGeometry,
  storage,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl'
import { aside, compiled, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'

// How far everything that moves has moved since the last picture, as shares of
// the picture. Whatever stands still is left out: its motion is the camera's,
// which its depth alone can tell.
//
// Fighters are stiff parts on bones, cloth is a list of points, and debris is
// copies of one shape. All three are drawn from two lists that hold where each
// part or point is and where it was.

// Bones and copies, and points of cloth.
const PARTS = 3072
const POINTS = 12288
// A copy that jumps this far in one picture is another copy in its place.
const JUMP = 1.5

// Two lists of numbers that change places with every picture.
type Trace = { now: Float32Array; then: Float32Array; seen: number }
const placed = new Matrix4()
const view = new Matrix4()
const point = new Vector3()

export class Vectors {
  // Sideways, down, metres from the camera, and 1 where something moves.
  readonly target = new RenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    generateMipmaps: false,
  })
  // From the world to the picture, now and then.
  readonly now = uniform(new Matrix4())
  readonly then = uniform(new Matrix4())
  private readonly parts = new StorageBufferAttribute(new Float32Array(PARTS * 24), 4)
  private readonly points = new StorageBufferAttribute(new Float32Array(POINTS * 8), 4)
  private readonly traces = new WeakMap<Object3D, Trace>()
  private readonly scene = new Scene()
  private readonly pools: Record<'jointed' | 'copied' | 'loose', { ink: Drawn; used: number; all: Mesh[] }>
  private frame = 0
  private part = 0
  private spot = 0

  constructor() {
    const parts = storage(this.parts, 'vec4', PARTS * 6).toReadOnly() as unknown as Shade
    const points = storage(this.points, 'vec4', POINTS * 2).toReadOnly() as unknown as Shade
    const first = uniform(0, 'int').onObjectUpdate(
      ({ object }: { object?: Object3D | null }) => object!.userData.first as number,
    ) as unknown as Shade
    // Where part `i` puts a point, now or then.
    const put = (i: Shade, p: Shade, then: number): Shade => {
      const row = (k: number): Shade => dot(parts.element(i.mul(6).add(then * 3 + k)), vec4(p, 1))
      return vec3(row(0), row(1), row(2))
    }
    const jointed = (then: number): Shade => {
      const bones = attribute('skinIndex', 'uvec4') as Shade
      const pulls = attribute('skinWeight', 'vec4') as Shade
      const by = (k: 'x' | 'y' | 'z' | 'w'): Shade =>
        put(first.add(int(bones[k])), positionGeometry as Shade, then).mul(pulls[k])
      return by('x').add(by('y')).add(by('z')).add(by('w'))
    }
    const copied = (then: number) => put(first.add(int(instanceIndex)), positionGeometry as Shade, then)
    const loose = (then: number): Shade =>
      points.element(first.add(int(vertexIndex)).mul(2).add(then)).xyz as Shade
    const pool = (at: (then: number) => Shade) => {
      const now = this.now.mul(vec4(at(0), 1)).toVar()
      const [a, b] = [varying(now), varying(this.then.mul(vec4(at(1), 1)))]
      const ink = new Drawn(
        {},
        {
          vertexNode: now,
          fragmentNode: Fn(() => {
            const moved = a.xy.div(a.w).sub(b.xy.div(b.w))
            return vec4(moved.mul(vec2(0.5, -0.5)), a.w, 1)
          })(),
        },
      )
      return { ink, used: 0, all: [] as Mesh[] }
    }
    this.pools = { jointed: pool(jointed), copied: pool(copied), loose: pool(loose) }
    this.scene.matrixWorldAutoUpdate = false
  }

  // Where this was in the last picture. Something new hasn't moved.
  private trace(mesh: Object3D, size: number) {
    let t = this.traces.get(mesh)
    if (!t || t.now.length < size)
      this.traces.set(mesh, (t = { now: new Float32Array(size), then: new Float32Array(size), seen: -2 }))
    else [t.now, t.then] = [t.then, t.now]
    const fresh = t.seen !== this.frame - 1
    t.seen = this.frame
    return { ...t, fresh }
  }

  private stand(kind: keyof Vectors['pools'], mesh: Mesh, first: number, count: number) {
    const pool = this.pools[kind]
    const stand = (pool.all[pool.used] ??= new Mesh(mesh.geometry, pool.ink))
    pool.used++
    stand.geometry = mesh.geometry
    stand.frustumCulled = false
    stand.userData.first = first
    Object.assign(stand, { count })
    this.scene.children.push(stand)
  }

  private add(mesh: Mesh) {
    const cloth = mesh.geometry.attributes.fabric && mesh.geometry.attributes.position
    if (cloth) return this.addCloth(mesh, cloth as BufferAttribute)
    const skin = mesh instanceof SkinnedMesh ? mesh : undefined
    const copies = mesh instanceof InstancedMesh ? mesh : undefined
    const n = skin ? skin.skeleton.bones.length : copies ? copies.count : 1
    if (!n || this.part + n > PARTS) return
    const { now, then, fresh } = this.trace(mesh, 12 * (copies ? copies.instanceMatrix.count : n))
    const list = this.parts.array as Float32Array
    for (let i = 0; i < n; i++) {
      if (skin) placed.fromArray(skin.skeleton.boneMatrices!, i * 16).multiply(skin.bindMatrix)
      else if (copies) {
        copies.getMatrixAt(i, placed)
        placed.premultiply(copies.matrixWorld)
      } else placed.copy(mesh.matrixWorld)
      const { elements: e } = placed
      const o = i * 12
      for (let k = 0; k < 12; k++) now[o + k] = e[(k >> 2) + 4 * (k & 3)]
      const jumped =
        fresh ||
        (!!copies &&
          Math.hypot(now[o + 3] - then[o + 3], now[o + 7] - then[o + 7], now[o + 11] - then[o + 11]) > JUMP)
      const at = (this.part + i) * 24
      for (let k = 0; k < 12; k++) {
        list[at + k] = now[o + k]
        list[at + 12 + k] = jumped ? now[o + k] : then[o + k]
      }
    }
    this.stand(skin ? 'jointed' : 'copied', mesh, this.part, copies ? n : 1)
    this.part += n
  }

  private addCloth(mesh: Mesh, cloth: BufferAttribute) {
    const n = cloth.count
    if (this.spot + n > POINTS) return
    const { now, then, fresh } = this.trace(mesh, n * 3)
    const list = this.points.array as Float32Array
    for (let i = 0; i < n; i++) {
      point
        .fromBufferAttribute(cloth, i)
        .applyMatrix4(mesh.matrixWorld)
        .toArray(now, i * 3)
      const at = (this.spot + i) * 8
      for (let k = 0; k < 3; k++) {
        list[at + k] = now[i * 3 + k]
        list[at + 4 + k] = (fresh ? now : then)[i * 3 + k]
      }
    }
    this.stand('loose', mesh, this.spot, 1)
    this.spot += n
  }

  // Anything solid under `o`. The ink lines round a body and its glow aren't.
  private gather(o: Object3D) {
    if (!o.visible) return
    if (o instanceof Mesh && (o.castShadow || o instanceof InstancedMesh)) {
      const ink = o.material as { depthWrite: boolean; transparent: boolean }
      if (ink.depthWrite && !ink.transparent) this.add(o as Mesh)
    }
    for (const child of o.children) this.gather(child)
  }

  // Call it once everything is posed. `still` says this is the first picture of
  // a shot, so that nothing is taken to have moved since the one before.
  draw(
    renderer: Renderer,
    camera: PerspectiveCamera,
    width: number,
    height: number,
    moving: Iterable<Object3D>,
    still = false,
  ) {
    this.frame += still ? 2 : 1
    this.part = this.spot = 0
    this.scene.children.length = 0
    for (const pool of Object.values(this.pools)) pool.used = 0
    for (const o of moving) this.gather(o)
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.then.value.copy(still ? view : this.now.value)
    this.now.value.copy(view)
    for (const [list, n] of [
      [this.parts, this.part * 24],
      [this.points, this.spot * 8],
    ] as const) {
      list.clearUpdateRanges()
      if (!n) continue
      list.addUpdateRange(0, n)
      list.needsUpdate = true
    }
    this.target.setSize(width, height)
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(was)
    renderer.setClearColor(black, 0)
    aside(renderer, true, () => {
      renderer.setRenderTarget(this.target)
      renderer.render(this.scene, camera)
    })
    renderer.setClearColor(was, alpha)
  }

  // Make both kinds of body and every kind of debris ready.
  async compile(renderer: Renderer, camera: PerspectiveCamera, moving: Iterable<Object3D>) {
    const scene = new Scene()
    for (const o of moving) this.gather(o)
    scene.children.push(...this.scene.children)
    this.scene.children.length = 0
    renderer.setRenderTarget(this.target)
    const ready = compiled(renderer, scene, camera)
    renderer.setRenderTarget(null)
    await ready
  }
}
const was = new Color()
const black = new Color(0)
