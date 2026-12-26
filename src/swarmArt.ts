import * as T from 'three'
import {
  attribute,
  cameraProjectionMatrix,
  cos,
  Fn,
  modelViewMatrix,
  positionGeometry,
  select,
  sign,
  sin,
  uniform,
  varying,
  vec3,
} from 'three/tsl'
import { SWARM_LIMIT, type Game } from './model'
import { display, Drawn, type Shade } from './shade.ts'

// One inset pair of wing cases, six splayed legs and two feelers. At
// gameplay distance the paper glint and ink silhouette read as a fleck.
function insect() {
  const geometry = new T.InstancedBufferGeometry()
  const vertices: number[] = []
  const swatches: number[] = []
  function triangle(shade: number, ...xyz: number[]) {
    vertices.push(...xyz)
    swatches.push(shade, shade, shade)
  }
  for (const s of [-1, 1]) {
    triangle(0, 0, 0.025, -0.087, s * 0.058, 0.04, 0.016, 0, 0.042, 0.08)
    triangle(1, 0, 0.038, -0.066, s * 0.044, 0.05, 0.012, 0, 0.077, 0.025)
    triangle(2, 0, 0.077, 0.025, s * 0.044, 0.05, 0.012, 0, 0.052, 0.052)
    triangle(0, 0, 0.046, 0.06, s * 0.052, 0.071, 0.116, s * 0.023, 0.043, 0.041)
    for (const k of [-1, 0, 1])
      triangle(
        0,
        s * 0.018,
        0.024,
        k * 0.033 - 0.015,
        s * 0.081,
        0.01,
        k * 0.067,
        s * 0.018,
        0.024,
        k * 0.033 + 0.015,
      )
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('shade', new T.Float32BufferAttribute(swatches, 1))
  return geometry
}

// Where a point of an insect is at this moment of its run. `side` is a number
// of its own, which sets its stride apart from the others and its size.
export const scuttle = Fn(([point, pose, side, clock]: [Shade, Shade, Shade, Shade]) => {
  const stride = sin(clock.mul(41).add(side.mul(99))).toVar()
  const angle = pose.w.add(stride.mul(0.16)).toVar()
  // Only the legs reach this far out.
  const leg = select(point.x.abs().greaterThan(0.07), stride.mul(sign(point.x)).mul(0.022), 0)
  const p = vec3(point.x, point.y.add(0.014).add(stride.abs().mul(0.026)), point.z.add(leg)).toVar()
  const c = cos(angle).toVar()
  const s = sin(angle).toVar()
  return vec3(c.mul(p.x).add(s.mul(p.z)), p.y, c.mul(p.z).sub(s.mul(p.x)))
    .mul(side.mul(0.22).add(1))
    .add(pose.xyz)
})
// The shell tells what ails it. The legs stay in ink and the glint in paper.
export const beetle = Fn(([shade, ailment]: [Shade, Shade]) => {
  const over = (from: number, yes: Shade, no: Shade) => select(ailment.greaterThan(from), yes, no)
  const plain = over(0.5, vec3(1, 0.009, 0.052), vec3(0.58, 0.005, 0.035))
  const shell = over(
    3.5,
    vec3(0.52, 1, 0.08),
    over(2.5, vec3(0.05, 0.72, 1), over(1.5, vec3(1, 0.47, 0.01), plain)),
  )
  return select(
    shade.lessThan(0.5),
    vec3(0.005, 0.002, 0.011),
    select(shade.lessThan(1.5), shell, vec3(1, 0.71, 0.39)),
  )
})

export class SwarmArt {
  private pose = new T.InstancedBufferAttribute(new Float32Array(SWARM_LIMIT * 4), 4).setUsage(
    T.DynamicDrawUsage,
  )
  private state = new T.InstancedBufferAttribute(new Float32Array(SWARM_LIMIT * 2), 2).setUsage(
    T.DynamicDrawUsage,
  )
  private clock = uniform(0)
  readonly root = new T.Mesh(insect(), this.ink())
  constructor() {
    this.root.frustumCulled = false
    this.root.geometry.setAttribute('pose', this.pose)
    this.root.geometry.setAttribute('state', this.state)
    this.root.geometry.instanceCount = 0
    this.root.visible = false
  }
  private ink() {
    const state: Shade = attribute('state', 'vec2')
    const at: Shade = scuttle(positionGeometry, attribute('pose', 'vec4'), state.x, this.clock)
    const color: Shade = varying(beetle(attribute('shade', 'float'), state.y))
    return new Drawn(
      { clock: this.clock },
      {
        side: T.DoubleSide,
        vertexNode: cameraProjectionMatrix.mul(modelViewMatrix).mul(at.toVec4(1)),
        fragmentNode: display(color).toVec4(1),
      },
    )
  }
  reset() {
    this.root.geometry.instanceCount = 0
    this.root.visible = false
  }
  prepareRehearsal() {
    this.pose.setXYZW(0, 0, 0.1, 0, 0)
    this.state.setXY(0, 0, 0)
    this.root.geometry.instanceCount = 1
    this.root.visible = true
    this.pose.needsUpdate = true
    this.state.needsUpdate = true
  }
  // `extras` are only seen: the ones an entrance or a death lets loose.
  update(
    g: Game,
    drift: number,
    extras?: readonly { x: number; y: number; z: number; yaw: number; side: number }[],
  ) {
    let n = 0
    this.clock.value = g.time + drift
    for (const a of g.swarm) {
      if (a.hp <= 0) continue
      this.pose.setXYZW(n, a.x + drift * a.vx, a.y + drift * a.vy, a.z + drift * a.vz, Math.atan2(a.dx, a.dz))
      this.state.setXY(
        n++,
        a.side,
        a.root ? 4 : a.stun || a.slow ? 3 : a.burn || a.fieldHeat ? 2 : a.rush ? 1 : 0,
      )
    }
    if (extras)
      for (const a of extras) {
        if (n >= SWARM_LIMIT) break
        this.pose.setXYZW(n, a.x, a.y, a.z, a.yaw)
        this.state.setXY(n++, a.side * 4, 0)
      }
    this.root.geometry.instanceCount = n
    this.root.visible = n > 0
    if (n) {
      this.pose.clearUpdateRanges()
      this.pose.addUpdateRange(0, n * 4)
      this.state.clearUpdateRanges()
      this.state.addUpdateRange(0, n * 2)
      this.pose.needsUpdate = true
      this.state.needsUpdate = true
    }
  }
}
