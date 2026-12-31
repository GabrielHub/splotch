import * as T from 'three'
import {
  attribute,
  cameraProjectionMatrix,
  Fn,
  length,
  modelViewMatrix,
  positionGeometry,
  reference,
  referenceBuffer,
  texture,
  uniform,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import { bind, creatures, joints, palm, rivals, type Joint } from './fighterArt.ts'
import { boneNumbers } from './rig.ts'
import { display, Drawn, type Shade } from './shade.ts'

// Three brush stamps share a strip. Dark traps between the bones keep the
// drawings legible over both the white discharge and the violet silhouette.
function boneArt() {
  const canvas = document.createElement('canvas')
  canvas.width = 576
  canvas.height = 192
  const ctx = canvas.getContext('2d')!
  ctx.scale(1.92, 1.92)
  const ink = '#100924'
  const bone = '#ffffed'
  ctx.lineJoin = ctx.lineCap = 'round'
  const shape = (path: string, border = 0, color = bone) => {
    const outline = new Path2D(path)
    if (border) {
      ctx.strokeStyle = ink
      ctx.lineWidth = border
      ctx.stroke(outline)
    }
    ctx.fillStyle = color
    ctx.fill(outline)
  }
  shape(
    'M27 26 Q5 16 24 8 Q40 3 50 13 Q66 2 79 10 Q95 23 70 27 L66 74 Q92 81 75 91 Q60 97 49 86 Q29 98 18 88 Q9 78 32 73Z',
    10,
  )
  ctx.translate(100, 0)
  shape('M43 5H57L55 79L80 68L78 83L54 95L26 85L20 69L45 78Z', 9)
  for (let i = 0; i < 3; i++) {
    ctx.save()
    ctx.translate(0, i * 20)
    ctx.translate(50, 0)
    ctx.scale(1 - 0.12 * i, 1)
    shape('M-45 19 Q-31 2 0 14 Q30 1 45 18 L40 29 Q25 19 0 24 Q-28 19 -41 29Z', 8)
    ctx.restore()
  }
  ctx.translate(100, 0)
  shape('M14 59 Q3 37 21 18 Q34 3 63 9 Q94 15 91 46 L85 63 L73 70 L69 87 L50 92 L29 86 L26 70Z', 9)
  shape(
    'M19 38 Q14 64 34 61 Q46 60 43 44 Z M57 44 Q52 63 70 61 Q84 59 81 37 Z M50 57 L43 69 L56 68 Z M37 90 L37 75 L43 75 L45 91 M54 92 L56 75 L62 74 L61 91',
    0,
    ink,
  )
  shape('M23 30 L33 18 L48 15 L38 21 L41 25Z', 0, '#8cdcff')
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  return texture
}

let atlas: T.CanvasTexture | undefined
const shapes = new Map<typeof bind, T.BufferGeometry>()

// Endpoints use the same rest positions and bone texture as the fighter.
// Only bridge parts that stay joined when the figure tumbles apart. A prop
// has no limbs: its spine runs from the floor to the skull in its cap.
function drawing(rest: typeof bind, still = false) {
  const cached = shapes.get(rest)
  if (cached) return cached
  const base: number[] = [],
    tip: number[] = [],
    rig: number[] = []
  const corners: number[] = [],
    indices: number[] = [],
    weights: number[] = []
  function stamp(from: Joint, to: Joint, width: number, tile = 0, dy = 0, end = dy, dx = 0) {
    const n = base.length / 3
    const a = rest[from],
      b = rest[to]
    for (let i = 0; i < 4; i++) {
      base.push(a[0] / 375, a[1] / 375 + dy, a[2] / 375)
      tip.push(b[0] / 375 + dx, b[1] / 375 + end, b[2] / 375)
      rig.push(joints.indexOf(from), joints.indexOf(to), 0, 0)
      weights.push(1, 0, 0, 0)
      corners.push(i % 2, Math.floor(i / 2), width, tile)
    }
    indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
  }
  if (still) {
    stamp('chest', 'head', 0.3, 1)
    stamp('head', 'head', 0.5, 2, 0.24)
  }
  for (const side of still ? [] : (['L', 'R'] as const)) {
    stamp(`arm${side}`, `hand${side}`, 0.2)
    const hand = `hand${side}` as const
    if (rest === bind) stamp(hand, hand, 0.17, 0, 0, palm[hand].y / 375, palm[hand].x / 375)
    else stamp(hand, hand, 0.17, 0, 0, -0.2)
    if (rest === creatures.arcwing) continue
    stamp(`thigh${side}`, `shin${side}`, 0.16)
    stamp(`shin${side}`, `foot${side}`, 0.15, 0, 0, -0.11)
  }
  if (!still) {
    stamp('chest', 'chest', 0.55, 1, rest === bind ? 0.12 : 0)
    stamp('head', 'head', rest === bind ? 0.76 : 0.62, 2, rest === bind ? 0.34 : 0.17)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(base, 3))
  g.setAttribute('tip', new T.Float32BufferAttribute(tip, 3))
  g.setAttribute('skinIndex', boneNumbers(rig))
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  g.setAttribute('corner', new T.Float32BufferAttribute(corners, 4))
  g.setIndex(indices)
  shapes.set(rest, g)
  return g
}

const corner = attribute('corner', 'vec4')
// Stretch a stamp between two joints as the camera sees them.
export const stamped = (a: Shade, b: Shade, corner: Shade, scale: Shade) => {
  const p = a.add(b).mul(0.5).toVar()
  const w = corner.z.mul(scale).toVar()
  const axis = a.xy.sub(b.xy).toVar()
  const span = length(axis).toVar()
  const up = vec2(span.greaterThan(0.0001).select(axis.div(span), vec2(0, 1))).toVar()
  const at = corner.xy
    .sub(0.5)
    .mul(vec2(w, w.add(span)))
    .toVar()
  p.xy.addAssign(vec2(up.y, up.x.negate()).mul(at.x).add(up.mul(at.y)))
  // Print on the near face of the body while retaining scenery depth.
  return p.mul(scale.mul(0.84).div(p.z).add(1))
}
export const tiled = (corner: Shade) => vec2(corner.x.add(corner.w).div(3), corner.y)

const vertexNode = Fn((_: unknown, builder: { object: T.SkinnedMesh }) => {
  const bones = referenceBuffer('skeleton.boneMatrices', 'mat4', builder.object.skeleton.bones.length)
  const joint = (id: Shade, p: Shade): Shade =>
    modelViewMatrix
      .mul(reference('bindMatrixInverse', 'mat4'))
      .mul(bones.element(id))
      .mul(reference('bindMatrix', 'mat4'))
      .mul(vec4(p, 1)).xyz
  const rig = attribute('skinIndex', 'uvec4')
  const a = joint(rig.x, positionGeometry).toVar()
  const b = joint(rig.y, attribute('tip', 'vec3')).toVar()
  const scale = length(modelViewMatrix.element(0).xyz).toVar()
  return cameraProjectionMatrix.mul(vec4(stamped(a, b, corner, scale), 1))
})()

// Fighters share one shader. It asks whichever print is being drawn how strong
// that one is, or each fighter would have Three build the shader again.
type Print = { uniforms: { strength: { value: number } } }
const strength = uniform(1).onObjectUpdate(
  (frame: unknown) => (frame as { material: Print }).material.uniforms.strength.value,
)
let fragmentNode: Shade | undefined
export const inked = (c: Shade, strength: Shade) => vec4(display(c.rgb), c.a.mul(strength))

export function shockPrint(body: T.SkinnedMesh, kind: string) {
  atlas ??= boneArt()
  fragmentNode ??= inked(texture(atlas, varying(tiled(corner), 'st')), strength)
  const material = new Drawn(
    { sheet: { value: atlas }, strength: { value: 1 } },
    { transparent: true, depthWrite: false, vertexNode, fragmentNode },
  )
  const print = new T.SkinnedMesh(drawing(creatures[kind] ?? bind, rivals[kind]?.still), material)
  print.bind(body.skeleton, body.bindMatrix)
  print.boundingSphere = body.boundingSphere
  print.frustumCulled = false
  print.renderOrder = 12
  return print
}
