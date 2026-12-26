import {
  AlwaysStencilFunc,
  InstancedBufferGeometry,
  Mesh,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  SkinnedMesh,
  Vector2,
  type BufferGeometry,
  type Material,
} from 'three'
import {
  cameraProjectionMatrix,
  cos,
  float,
  Fn,
  instanceIndex,
  positionView,
  sin,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { shapeOf } from './fighterArt.ts'
import { FLOOR_INK } from './layers.ts'
import { wornValue } from './shade.ts'
import { PlainBasic } from './stock.ts'

// A bright contour around an opponent, cut cleanly against scorched ground
// and against other dark bodies in a crowd. Each fighter marks its own pixels
// in the stencil, then six nudged copies fill in just outside of them.
const COPIES = 6
// Width of the contour as a fraction of the picture's height.
const WIDTH = 0.0026
const nudge = { value: new Vector2() }
export function frameOutlines(aspect: number, weight = 1) {
  const width = 2 * WIDTH * weight
  nudge.value.set(width / aspect, width)
}

// Fighters share their geometry, and so do the copies. Disposing of one would
// release the vertex buffers of the original.
const shells = new WeakMap<BufferGeometry, InstancedBufferGeometry>()
export function shell(source: BufferGeometry) {
  let copy = shells.get(source)
  if (!copy) {
    copy = new InstancedBufferGeometry()
    copy.index = shapeOf(source).index
    copy.attributes = source.attributes
    copy.instanceCount = COPIES
    shells.set(source, copy)
  }
  return copy
}

let used = 0
export function outlineKey() {
  used = (used % (FLOOR_INK - 1)) + 1
  return used
}

export function markSilhouette(source: Mesh, key: number) {
  const own = source.material as Material
  own.stencilWrite = true
  own.stencilFunc = AlwaysStencilFunc
  own.stencilZPass = ReplaceStencilOp
  own.stencilRef = key
  return own
}

const nudged = uniform(nudge.value)
const spoke = float(instanceIndex).mul((Math.PI * 2) / COPIES)
const leaning = wornValue('lean', 0.07)
const weight = wornValue('weight', 1)
// Six copies of the figure, each pushed a little way out on the screen.
const pushed = Fn(() => {
  const at = cameraProjectionMatrix.mul(vec4(positionView, 1)).toVar()
  const near = cameraProjectionMatrix.mul(vec4(positionView.add(vec3(0, 0, leaning)), 1)).toVar()
  const out = vec2(cos(spoke), sin(spoke)).mul(nudged).mul(weight).mul(at.w)
  return vec4(at.xy.add(out), near.z.div(near.w).mul(at.w), at.w)
})()
class ContourMaterial extends PlainBasic {
  readonly effects: Record<string, { value: number }>
  constructor(options: ConstructorParameters<typeof PlainBasic>[0], lean: number, thick: number) {
    super(options)
    this.effects = { lean: { value: lean }, weight: { value: thick } }
    this.vertexNode = pushed
  }
}

// Monsters stay traced through flames and smoke. Rival players keep their
// cover when they step into a cloud.
// `lean` brings the line toward the camera so the paving doesn't swallow the
// feet. `team` colors the line, and thickens it to carry the color.
export function outline(source: Mesh, key: number, through: boolean, lean = 0.07, team?: string) {
  const own = markSilhouette(source, key)
  const material = new ContourMaterial(
    {
      color: team ?? 0xfffbe8,
      fog: false,
      toneMapped: false,
      depthWrite: false,
      transparent: through,
      // Both sides of loose cloth print the same opaque stencil color.
      forceSinglePass: true,
      side: own.side,
      stencilWrite: true,
      stencilFunc: NotEqualStencilFunc,
      stencilRef: key,
    },
    lean,
    team ? 1.7 : 1,
  )
  const geometry = shell(source.geometry)
  let contour: Mesh
  if (source instanceof SkinnedMesh) {
    const skin = new SkinnedMesh(geometry, material)
    skin.boundingSphere = source.boundingSphere
    skin.bind(source.skeleton, source.bindMatrix)
    source.parent!.add(skin)
    contour = skin
  } else {
    contour = new Mesh(geometry, material)
    source.add(contour)
  }
  contour.renderOrder = through ? 12 : 3
  contour.frustumCulled = false
  return contour
}
