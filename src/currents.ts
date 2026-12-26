import {
  clamp,
  dot,
  exp,
  float,
  Fn,
  fract,
  If,
  inverseSqrt,
  max,
  mix,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'
import { FIELD } from './sunlight.ts'
import { swirl } from './swirl.ts'

// How the water in a pool moves: small waves that run up to its edge, and a
// current that carries foam round it. Both stop at the edge that counts.
export const shoreLap = look('shoreLap', {
  title: 'Small waves that lap at the edge of a pool',
  on: true,
  ms: 0.05,
})
export const poolFlow = look('poolFlow', {
  title: 'Currents in a pool, round its edge, downhill and behind a spell',
  on: true,
  ms: 0.1,
})

// Waves that run in and steepen as the water gets shallow. Gives the slope they
// add across the edge, and how white they are.
const lapping = Fn(([inside, broad, noise, clock]: [Shade, Shade, Shade, Shade]) => {
  // They bunch up near the edge, and no two parts of it break together.
  const reach = inside.add(0.05).sqrt().mul(2.5)
  const phase = reach.add(clock.mul(0.5)).add(broad.r.mul(3.1)).add(noise.mul(0.35))
  const t = fract(phase).toVar()
  // A slow back and a quick face, which looks to the edge.
  const face = smoothstep(0, 0.13, t)
    .mul(smoothstep(0.13, 0.62, t).oneMinus())
    .toVar()
  const near = exp(inside.mul(-2.6))
    .mul(smoothstep(0.01, 0.09, inside))
    .toVar()
  const steep = smoothstep(0, 0.1, t)
    .mul(smoothstep(0.1, 0.2, t).oneMinus())
    .mul(1.1)
    .sub(face.mul(0.34))
  // White only where it breaks, which is never the whole way round.
  const breaks = smoothstep(
    0.4,
    0.62,
    fract(broad.r.mul(3.7).sub(clock.mul(0.11)))
      .sub(0.5)
      .abs()
      .mul(2),
  )
  const lace = smoothstep(0.62, 1.1, face.add(noise.sub(0.5).mul(1.1)))
    .mul(breaks)
    .mul(smoothstep(0.02, 0.5, near))
  return vec2(steep.mul(near).mul(0.62), lace)
})

const min1 = (x: Shade): Shade => clamp(x, 0, 1)
// Which way the water goes at a point, in metres a second.
const current = Fn(([p, inside, inland, elevation]: [Shade, Shade, Shade, Shade]) => {
  const st = p.div(FIELD).add(0.5).toVar()
  // Round the pool, slower towards the middle.
  const v = vec2(inland.y, inland.x.negate())
    .mul(exp(inside.mul(-1.3)).mul(0.42))
    .toVar()
  // Sunken stone draws it down.
  const step = 0.7 / FIELD
  const low = (x: number, y: number): Shade => elevation.sample(st.add(vec2(x, y))).level(0).r
  v.addAssign(vec2(low(step, 0).sub(low(-step, 0)), low(0, step).sub(low(0, -step))).mul(2.4))
  // Whatever just went by drags the surface after it.
  If(swirl.awake.greaterThan(0), () => {
    v.addAssign(swirl.air.sample(st).level(0).xy.mul(0.42))
  })
  return v.mul(min1(inverseSqrt(max(dot(v, v), 0.0001)).mul(3)))
})

// A noise carried along by the current. It can't be pulled for ever, so two
// copies take turns: one starts over while the other is all that shows.
const SPAN = 1.4
const carried = Fn(([flow, p, v, clock]: [Shade, Shade, Shade, Shade]) => {
  const turn = fract(clock.div(SPAN)).toVar()
  const again = fract(turn.add(0.5)).toVar()
  const copy = (t: Shade, shift: number): Shade =>
    flow.sample(
      p
        .sub(v.mul(t.sub(0.5).mul(SPAN)))
        .mul(0.36)
        .add(shift),
    )
  return mix(copy(turn, 0), copy(again, 0.41), turn.sub(0.5).abs().mul(2))
})

// What both add to a pool: the slope of the surface in xy and foam in z.
export const moving = (flow: Shade, elevation: Shade, clock: Shade) =>
  Fn(([p, inside, inland]: [Shade, Shade, Shade]) => {
    const out = vec3(0).toVar()
    const noise = float(0.5).toVar()
    If(poolFlow.value.greaterThan(0), () => {
      const v = current(p, inside, inland, elevation).toVar()
      const speed = dot(v, v).sqrt().toVar()
      const grain = carried(flow, p, v, clock).toVar()
      noise.assign(grain.r)
      out.xy.addAssign(
        grain.ba
          .sub(0.5)
          .mul(min1(speed.mul(1.4)))
          .mul(0.36)
          .mul(poolFlow.strength),
      )
      // Foam gathers in threads along the current.
      const thread = smoothstep(0.7, 0.9, grain.g).mul(smoothstep(0.35, 0.65, grain.r))
      out.z.addAssign(thread.mul(smoothstep(0.14, 0.7, speed)).mul(0.6))
    })
    If(shoreLap.value.greaterThan(0), () => {
      If(poolFlow.value.equal(0), () => {
        noise.assign(flow.sample(p.mul(0.36)).r)
      })
      const lap = lapping(inside, flow.sample(p.mul(0.11)), noise, clock).toVar()
      out.xy.addAssign(inland.mul(lap.x).mul(shoreLap.strength))
      out.z.assign(max(out.z, lap.y))
    })
    return out
  })
