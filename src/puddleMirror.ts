import {
  Matrix4,
  Vector3,
  type Camera,
  type ComputeNode,
  type NodeBuilder,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  float,
  Fn,
  If,
  instanceIndex,
  normalize,
  smoothstep,
  uniform,
  uvec2,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look } from './looks.ts'
import { computes, mirrorCorner } from './raySheet.ts'
import { canTrace, rays } from './rays.ts'
import type { Shade } from './shade.ts'

// A rain puddle shows whoever stands over it. Pools have a mirror of their own,
// but that draws the court a second time, which is a lot to ask for a few low
// spots in the paving. A ray from each point of a puddle is enough.
//
// The rays paint a small picture as the camera sees the floor. Ripples hide how
// coarse it is, and it costs the same on every screen.
export const puddleMirror = look('puddleMirror', {
  title: 'Fighters and cover mirrored in rain puddles, ray traced',
  on: true,
  gpu: true,
  ms: 0.6,
})

const { wide: WIDE, tall: TALL } = mirrorCorner
const REACH = 5

const view = uniform(new Matrix4())
const unview = uniform(new Matrix4())
const eye = uniform(new Vector3())
let paint: ComputeNode | undefined

// `standing` tells how deep in a puddle a point of the floor is.
const painted = (standing: (p: Shade) => Shade) =>
  Fn(() => {
    const at = uvec2(instanceIndex.mod(WIDE), instanceIndex.div(WIDE)).toVar()
    const uv = vec2(at).add(0.5).div(vec2(WIDE, TALL)).toVar()
    const far = unview.mul(vec4(uv.mul(2).sub(1), 0.5, 1)).toVar()
    const way = normalize(far.xyz.div(far.w).sub(eye)).toVar()
    const seen = vec4(0).toVar()
    If(way.y.lessThan(-0.01), () => {
      const spot = eye.sub(way.mul(eye.y.div(way.y))).toVar()
      // A little wider than the water, so that ripples find something there.
      If(standing(spot.xz).greaterThan(-0.05), () => {
        const met = rays.strike(vec3(spot.x, 0.02, spot.z), vec3(way.x, way.y.negate(), way.z), float(REACH))
        If(met.w.greaterThanEqual(0), () => {
          seen.assign(vec4(met.rgb, smoothstep(REACH * 0.4, REACH, met.w).oneMinus()))
        })
      })
    })
    mirrorCorner.write(at, seen)
  })().compute(WIDE * TALL) as unknown as ComputeNode

// Make its shader ready, so that the first rain of a match needn't wait.
export const compilePuddles = async (renderer: WebGPURenderer, standing: (p: Shade) => Shade) =>
  canTrace(renderer) && renderer.compileComputeAsync((paint ??= painted(standing)))

// Call it once the rays know where everything stands.
export function mirrorPuddles(renderer: WebGPURenderer, camera: Camera, standing: (p: Shade) => Shade) {
  view.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  unview.value.copy(view.value).invert()
  eye.value.setFromMatrixPosition(camera.matrixWorld)
  renderer.compute((paint ??= painted(standing)))
}

// What the water at a point of the floor shows of the court, and in w how much.
// `tilt` is the lean of its surface.
export const mirroredAt = Fn(([p, tilt]: [Shade, Shade], builder: NodeBuilder) => {
  if (!computes(builder)) return vec4(0)
  const seen = vec4(0).toVar()
  If(puddleMirror.value.greaterThan(0), () => {
    const clip = view.mul(vec4(p.x, 0, p.y, 1)).toVar()
    const uv = clip.xy.div(clip.w).mul(0.5).add(0.5)
    seen.assign(mirrorCorner.read(uv.add(vec2(tilt.x, tilt.y.negate()).mul(0.03))))
  })
  return seen
})
