import { StorageBufferAttribute, type ComputeNode, type NodeBuilder, type WebGPURenderer } from 'three/webgpu'
import {
  cos,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  instanceIndex,
  int,
  Loop,
  max,
  mix,
  normalize,
  renderGroup,
  sin,
  smoothstep,
  sqrt,
  storage,
  uniform,
  uvec2,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look, shown } from './looks.ts'
import { computes, shadeCorner } from './raySheet.ts'
import { canTrace, rays } from './rays.ts'
import type { Shade } from './shade.ts'

// Light in the open air reaches the stone from everywhere. Whatever stands there
// keeps some of it off and sends some of its own color down instead. Rays go up
// from points of the floor to find out.
//
// The points lie still, so each can go on adding to what it learned before. That
// takes the noise out without the smear a moving picture would leave.
export const softShade = look('softShade', {
  title: 'Soft shade and color from whoever stands on the stone, ray traced',
  on: true,
  gpu: true,
  ms: 0.3,
})

const POINTS = shadeCorner.wide
// Metres of the court the points cover, and how far up a ray looks.
const SPAN = 32
const REACH = 2.6
// A quarter of the points take their turn at a time, with this many rays.
const TURNS = 4
const RAYS = 2
// Seconds from one turn to the next. A faster screen gains nothing from more.
const BEAT = 1 / 60
// How much a new answer counts against the old ones. One that is far off counts
// for more, so that shade keeps up with whoever throws it.
const FRESH = 0.11
const MOVED = 0.4

const known = new StorageBufferAttribute(new Float32Array(POINTS * POINTS * 4).fill(1), 4)
const turn = uniform(0).setGroup(renderGroup) as Shade

const learn = Fn(() => {
  const memory = storage(known, 'vec4', POINTS * POINTS) as Shade
  // Each turn takes every other point of every other row.
  const half = POINTS / 2
  const phase = int(turn.mod(TURNS)).toVar()
  const at = uvec2(
    instanceIndex.mod(half).mul(2).add(phase.mod(2)),
    instanceIndex.div(half).mul(2).add(phase.div(2)),
  ).toVar()
  const place = at.y.mul(POINTS).add(at.x).toVar()
  const spot = vec2(at).add(0.5).div(POINTS).sub(0.5).mul(SPAN).toVar()
  const from = vec3(spot.x, 0.03, spot.y).toVar()
  const sum = vec4(0).toVar()
  const seed = fract(sin(dot(vec2(at), vec2(12.9898, 78.233))).mul(43758.5453)).toVar()
  Loop(RAYS, ({ i }: { i: Shade }) => {
    // Turns that fill the sky evenly over many frames.
    const n = floor(turn.div(TURNS)).mul(RAYS).add(float(i)).toVar()
    const u = fract(seed.add(n.mul(0.7548776662)))
    const v = fract(seed.mul(7.13).add(n.mul(0.5698402909)))
    const round = u.mul(Math.PI * 2).toVar()
    const out = sqrt(v).toVar()
    const way = normalize(
      vec3(cos(round).mul(out), sqrt(v.oneMinus()).add(0.02), sin(round).mul(out)),
    ).toVar()
    const met = rays.strike(from, way, float(REACH)).toVar()
    // Things further up count for less, so nothing pops in at the end of a ray.
    const near = met.w.greaterThanEqual(0).select(smoothstep(REACH * 0.35, REACH, met.w).oneMinus(), 0)
    sum.addAssign(vec4(met.rgb.mul(near), near.oneMinus()))
  })
  const now = sum.div(RAYS)
  const old = memory.element(place).toVar()
  const next = mix(old, now, mix(FRESH, MOVED, smoothstep(0.3, 0.7, now.w.sub(old.w).abs()))).toVar()
  memory.element(place).assign(next)
  shadeCorner.write(at, next)
})().compute((POINTS * POINTS) / TURNS) as unknown as ComputeNode

// Make its shader ready, so that the first frame of a match needn't wait.
export const compileFloor = async (renderer: WebGPURenderer) =>
  canTrace(renderer) && renderer.compileComputeAsync(learn)

let owed = 0
// Whether this frame has a turn to take, so that nobody places the rays for none.
export const floorDue = (dt: number) => shown(softShade) && (owed += dt) >= BEAT
// Call it on such a frame, once the rays know where everything stands.
export function traceFloor(renderer: WebGPURenderer) {
  owed = Math.min(owed - BEAT, BEAT)
  turn.value = (turn.value + 1) % 4096
  renderer.compute(learn)
}

// What a point of the floor gets from above: the color sent down to it, and in w
// how open the air over it is.
export const overhead = Fn(([spot]: [Shade], builder: NodeBuilder) => {
  if (!computes(builder)) return vec4(0, 0, 0, 1)
  const seen = vec4(0, 0, 0, 1).toVar()
  If(softShade.value.greaterThan(0), () => {
    const at = spot.div(SPAN).add(0.5).toVar()
    // Four neighbors settle what little noise is left.
    const step = 1 / POINTS
    const read = (x: number, y: number): Shade => shadeCorner.read(at.add(vec2(x * step, y * step)))
    const near = read(-1, -1).add(read(1, -1)).add(read(-1, 1)).add(read(1, 1)).mul(0.25)
    const within = max(at.x.sub(0.5).abs(), at.y.sub(0.5).abs()).lessThan(0.49)
    seen.assign(within.select(near, seen))
  })
  return seen
})
