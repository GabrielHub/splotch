import { Vector2, Vector3, Vector4, type Camera, type NodeMaterial } from 'three/webgpu'
import {
  distance,
  float,
  Fn,
  fract,
  If,
  length,
  Loop,
  max,
  mix,
  positionView,
  smoothstep,
  uniformArray,
} from 'three/tsl'
import type { Renderer } from './passes.ts'
import { penWeight as pen } from './resolution.ts'
import { onScreen, turn, type Shade } from './shade.ts'

// Something huge between the camera and the players opens into dots around
// each of them, so nobody has to dodge blind. Only what is nearer than the
// player opens. The shadow it throws stays whole.
const SEATS = 4
const seats = Array.from({ length: SEATS }, () => new Vector4())
const at = new Vector3()
const size = new Vector2()

export function veilAround(
  points: readonly { x: number; y: number; z: number }[],
  camera: Camera,
  renderer: Renderer,
) {
  renderer.getDrawingBufferSize(size)
  seats.forEach((seat, i) => {
    const p = points[i]
    if (!p) return seat.set(0, 0, 0, 0)
    at.set(p.x, p.y + 1.1, p.z).applyMatrix4(camera.matrixWorldInverse)
    const away = -at.z
    at.applyMatrix4(camera.projectionMatrix)
    seat.set((at.x * 0.5 + 0.5) * size.x, (at.y * 0.5 + 0.5) * size.y, size.y * 0.15, away)
  })
}

const watched = uniformArray(seats, 'vec4')
// Whether this point stays, once the dots around a player have opened.
const veil = Fn(() => {
  const clearing = float(0).toVar()
  const at = onScreen.toVar()
  Loop(SEATS, ({ i }: { i: Shade }) => {
    const seat = watched.element(i).toVar()
    If(seat.z.greaterThan(0).and(positionView.z.negate().lessThan(seat.w)), () => {
      clearing.assign(max(clearing, smoothstep(0.45, 1, distance(at, seat.xy).div(seat.z)).oneMinus()))
    })
  })
  const cell = turn(0.866, 0.5, -0.5, 0.866).mul(at).div(pen.mul(6))
  const open = length(fract(cell).sub(0.5)).greaterThan(mix(0.72, 0.2, clearing))
  return clearing.greaterThan(0).and(open).not()
})

// Open a material that way. Three would punch the same holes in the shadow if
// this were its `maskNode`, and make a shadow shader for it alone.
export function opens(material: NodeMaterial) {
  const color = material.setupDiffuseColor
  const key = material.customProgramCacheKey
  material.setupDiffuseColor = function (builder) {
    veil().not().discard()
    color.call(this, builder)
  }
  material.customProgramCacheKey = function () {
    return key.call(this) + '|opens'
  }
}
