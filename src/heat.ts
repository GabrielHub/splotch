import * as T from 'three'
import {
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cameraWorldMatrix,
  Discard,
  float,
  Fn,
  length,
  Loop,
  positionGeometry,
  screenCoordinate,
  smoothstep,
  uniformArray,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import { Stamped, standing } from './floorMarks.ts'
import { FLOOR_INK } from './layers.ts'
import { look, shown } from './looks.ts'
import type { Shade } from './shade.ts'
import type { Backdrop } from './water.ts'

export const heatHaze = look('heatHaze', {
  title: 'Air that bends over fire',
  on: true,
  ms: 0.2,
})

const LIMIT = 24
// How far the air throws what lies behind it, in metres.
const BEND = 0.36
// How many bodies near the fires keep the air around them still.
const SPARED = 12

// Hot air over a fire. It bends the stone and the walls behind it, which it
// finds in the copy of the court that the water looks through. Fighters keep
// still, and so do warnings, which are drawn afterwards.
const haze = (flow: Shade, clock: Shade, spared: T.Vector4[], backdrop: Backdrop['uniforms']) => {
  const { behind, clear, screen } = backdrop
  const bodies = uniformArray(spared, 'vec4') as Shade
  const { x: strength, y: seed } = attribute('state', 'vec2') as Shade
  const middle = standing.element(3).xyz
  const size = vec2(standing.element(0).x, standing.element(1).y)
  const reach = positionGeometry.xy.mul(size)
  // The sheet stands up straight and turns only its face to the camera.
  const place = middle
    .add(cameraWorldMatrix.element(0).xyz.mul(reach.x))
    .add(vec4(0, 1, 0, 0).xyz.mul(reach.y))
  const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(place, 1))
  // The share of the picture's height that a metre covers here.
  const metre = cameraProjectionMatrix.element(1).y.mul(0.5).div(clip.w)
  // The copy holds the fighters as well. Hold the air still close to one, or it
  // would carry a second outline off to the side.
  const calm = Fn(() => {
    const open = float(1).toVar()
    const seen = clip.xy.div(clip.w).toVar()
    const across = vec2(screen.x.div(screen.y), 1).div(metre.mul(2)).toVar()
    Loop(SPARED, ({ i }: { i: Shade }) => {
      const body = bodies.element(i).toVar()
      const other = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(body.xyz, 1)).toVar()
      const away = length(seen.sub(other.xy.div(other.w)).mul(across).div(vec2(1.25, 1.75)))
      open.mulAssign(
        smoothstep(body.w.mul(0.8), body.w.mul(1.5), away).max(body.w.lessThanEqual(0).select(1, 0)),
      )
    })
    return open
  })()
  const st = varying(positionGeometry.xy)
  const at = varying(reach.add(vec2(seed.mul(1.7), seed)))
  const power = varying(strength.mul(calm))
  return {
    vertexNode: clip,
    fragmentNode: Fn(() => {
      const rim = smoothstep(0.35, 1, length(st)).oneMinus().toVar()
      Discard(clear.lessThan(0.5).or(rim.lessThanEqual(0.01)))
      // Two layers rise at different speeds, so the air folds on its way up. The
      // coarse levels of the noise are smooth, and keep a bent line whole.
      const puff = (p: Shade): Shade =>
        vec2(flow.sample(p).level(3).r, flow.sample(p.add(0.37)).level(3).r).sub(0.5)
      const slow = puff(at.mul(vec2(0.24, 0.17)).sub(vec2(0, clock.mul(0.3)))).toVar()
      const fast = puff(
        at
          .mul(vec2(0.55, 0.36))
          .add(slow.mul(0.25))
          .sub(vec2(0, clock.mul(0.8))),
      )
      const push = slow.add(fast).mul(rim).mul(power)
      const lean = push
        .mul(BEND)
        .mul(varying(metre))
        .mul(heatHaze.strength)
        .mul(vec2(screen.y.div(screen.x), 1))
      return vec4(behind.sample(screenCoordinate.xy.div(screen).add(lean)).level(0).rgb, float(1))
    })(),
  }
}

export class Heat {
  // One sheet for the stone and one for what stands on it. Each keeps to the
  // pixels that carry its mark, which leaves out every fighter.
  readonly meshes: readonly T.InstancedMesh[]
  private readonly state = new T.InstancedBufferAttribute(new Float32Array(LIMIT * 2), 2)
  private readonly place = new T.Matrix4()
  private readonly fires: { x: number; z: number; r: number }[] = []
  private readonly spared = Array.from({ length: SPARED }, () => new T.Vector4())
  private bodies = 0

  constructor(flow: Shade, clock: Shade, backdrop: Backdrop) {
    const geometry = new T.PlaneGeometry(2, 2, 10, 14)
    geometry.setAttribute('state', this.state)
    const nodes = haze(flow, clock, this.spared, backdrop.uniforms)
    this.meshes = [FLOOR_INK, 0].map((mark) => {
      const mesh = new T.InstancedMesh(
        geometry,
        new Stamped(backdrop.uniforms, {
          ...nodes,
          transparent: true,
          depthWrite: false,
          stencilWrite: true,
          stencilFunc: T.EqualStencilFunc,
          stencilRef: mark,
        }),
        LIMIT,
      )
      mesh.frustumCulled = false
      // Over the haze in the air, and under every pool and mark.
      mesh.renderOrder = 5.8
      mesh.onBeforeRender = backdrop.before
      return mesh
    })
    this.meshes[1].instanceMatrix = this.meshes[0].instanceMatrix
    this.begin()
  }
  begin() {
    this.fires.length = this.bodies = 0
    for (const body of this.spared) body.w = 0
    for (const mesh of this.meshes) {
      mesh.count = 0
      mesh.visible = false
    }
  }
  // Over a fire of this radius, whose foot is at `y`.
  over(x: number, y: number, z: number, r: number, strength: number, seed: number) {
    const [mesh] = this.meshes
    const i = mesh.count
    if (i >= LIMIT || strength < 0.02 || !shown(heatHaze)) return
    const tall = 1.4 + 0.8 * r
    mesh.setMatrixAt(i, this.place.makeScale(1.35 * r, tall, 1).setPosition(x, y + tall * 0.8, z))
    this.state.setXY(i, strength, seed % 61)
    this.fires.push({ x, z, r })
    mesh.count++
  }
  // A fighter. Call it once every fire is known.
  spare(x: number, y: number, z: number, size: number) {
    if (this.bodies >= SPARED) return
    if (this.fires.some((f) => Math.abs(x - f.x) < 1.4 * f.r + 2 && Math.abs(z - f.z + 1.5) < f.r + 5))
      this.spared[this.bodies++].set(x, y + size, z, size)
  }
  end() {
    const { count, instanceMatrix } = this.meshes[0]
    for (const mesh of this.meshes) {
      mesh.count = count
      mesh.visible = count > 0
    }
    if (!count) return
    instanceMatrix.clearUpdateRanges()
    instanceMatrix.addUpdateRange(0, count * 16)
    this.state.clearUpdateRanges()
    this.state.addUpdateRange(0, count * 2)
    instanceMatrix.needsUpdate = this.state.needsUpdate = true
  }
}
