import {
  Matrix4,
  Vector3,
  type DepthTexture,
  type DirectionalLight,
  type PerspectiveCamera,
} from 'three/webgpu'
import {
  abs,
  acos,
  Break,
  clamp,
  cos,
  cross,
  dot,
  float,
  Fn,
  fract,
  If,
  ivec2,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  select,
  sin,
  smoothstep,
  sRGBTransferEOTF,
  sRGBTransferOETF,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look } from './looks.ts'
import { penWeight as pen } from './resolution.ts'
import { SCREEN, type Shade } from './shade.ts'

// What a finished picture can still tell about its own depth. The stone is left
// out: warnings lie on it, and its shadows are its own business.
export const creases = look('creases', {
  title: 'Ink where parts of a fighter or of cover meet (horizon-based occlusion)',
  on: false,
  gpu: true,
  amount: 1.2,
  why: 'From this high up only slivers of anything are shut in, and the pen has hatched most of those',
})
export const contact = look('contact', {
  title: 'Small shadows on fighters and cover, found in the picture',
  on: false,
  gpu: true,
  why: 'The shadow map is already finer than the hatching it is drawn with',
})
export const bounce = look('bounce', {
  title: 'Color that bounces between things in the picture (screen-space light)',
  on: false,
  gpu: true,
  why: 'Spells already light what is near them, and ink and black glass take on nothing',
})
export const NEAR = [creases, contact, bounce]

const SLICES = 3
const STEPS = 4
// In metres.
const REACH = 0.45
const LEAN = 0.3

export function shutIn(depth: DepthTexture, picture: Shade, size: Shade) {
  const uniforms = {
    depth: texture(depth),
    toView: uniform(new Matrix4()),
    toPicture: uniform(new Matrix4()),
    toWorld: uniform(new Matrix4()),
    sun: uniform(new Vector3()),
    // Dots to a metre, one metre away.
    scale: uniform(1),
  }
  const { toView, toPicture, toWorld, sun, scale } = uniforms
  // Where a dot of the picture lies in front of the camera.
  const spot = (at: Shade): Shade => {
    const d = uniforms.depth.load(ivec2(clamp(at, vec2(0), size.sub(1)))).r
    const p = at.add(0.5).div(size).mul(vec2(2, -2)).add(vec2(-1, 1))
    const v = toView.mul(vec4(p, d, 1)).toVar()
    return v.xyz.div(v.w)
  }
  const color = (at: Shade): Shade => picture.sample(at.add(0.5).div(size)).level(0).rgb

  // Three planes through the eye and the point, each with the highest thing on
  // either side of it. In w how much of the open air they shut out, and in xyz
  // what light they give back. See Jimenez and others, 2016.
  const horizon = (p: Shade, n: Shade, at: Shade): Shade =>
    Fn(() => {
      const eye = normalize(p.negate()).toVar()
      const reach = float(REACH).mul(scale).div(p.z.negate()).toVar()
      const open = float(0).toVar()
      const back = vec3(0).toVar()
      Loop(SLICES, ({ i }: { i: Shade }) => {
        const turn = float(i)
          .add(0.25)
          .mul(Math.PI / SLICES)
        const way = vec2(cos(turn), sin(turn)).toVar()
        const flat = vec3(way.x, way.y.negate(), 0)
        const side = flat.sub(eye.mul(dot(flat, eye))).toVar()
        const axis = normalize(cross(side, eye)).toVar()
        const part = n.sub(axis.mul(dot(n, axis))).toVar()
        const weight = max(length(part), 1e-4).toVar()
        const tilt = select(dot(side, part).lessThan(0), -1, 1)
          .mul(acos(clamp(dot(part, eye).div(weight), -1, 1)))
          .toVar()
        const rise = (sign: number) => {
          const high = float(-1).toVar()
          Loop({ start: 1, end: STEPS, name: 'k', condition: '<=' }, ({ k }: { k: Shade }) => {
            const far = float(k).div(STEPS)
            const there = at.add(way.mul(far.mul(far).mul(reach).add(1).mul(sign))).toVar()
            const v = spot(there).sub(p).toVar()
            const l = max(length(v), 1e-4).toVar()
            // Let go of whatever is too far in front to belong together.
            const near = smoothstep(REACH, REACH * 2.2, l).oneMinus()
            const c = mix(-1, dot(v, eye).div(l), near).toVar()
            If(c.greaterThan(high), () => {
              If(bounce.value.greaterThan(0), () => {
                const light = sRGBTransferEOTF(max(color(there), 0))
                back.addAssign(light.mul(c.sub(high)).mul(max(dot(v, n).div(l), 0)))
              })
              high.assign(c)
            })
          })
          return acos(clamp(high, -1, 1))
        }
        const a = tilt.add(max(rise(-1).negate().sub(tilt), -Math.PI / 2)).toVar()
        const b = tilt.add(min(rise(1).sub(tilt), Math.PI / 2)).toVar()
        const arc = (h: Shade): Shade =>
          cos(tilt)
            .sub(cos(h.mul(2).sub(tilt)))
            .add(h.mul(2).mul(sin(tilt)))
        open.addAssign(weight.mul(arc(a).add(arc(b))).mul(0.25))
      })
      return vec4(back.div(SLICES), clamp(open.div(SLICES), 0, 1).oneMinus())
    })()

  // Whether something small stands between the point and the sun.
  const shaded = (p: Shade, n: Shade): Shade =>
    Fn(() => {
      const dark = float(0).toVar()
      const from = p.add(n.mul(0.012)).toVar()
      Loop({ start: 1, end: 10, name: 'k', condition: '<=' }, ({ k }: { k: Shade }) => {
        const q = from.add(sun.mul(float(k).div(10).mul(LEAN))).toVar()
        const c = toPicture.mul(vec4(q, 1)).toVar()
        const at = c.xy.div(c.w).mul(vec2(0.5, -0.5)).add(0.5).mul(size)
        const behind = spot(at.sub(0.5)).z.sub(q.z)
        If(behind.greaterThan(0.012).and(behind.lessThan(0.14)), () => {
          dark.assign(1)
          Break()
        })
      })
      return dark.mul(smoothstep(0, 0.2, dot(n, sun)))
    })()

  // The picture at a dot, with all of that drawn into it.
  const inked = (at: Shade): Shade =>
    Fn(() => {
      const out = vec3(color(at)).toVar()
      const p = spot(at).toVar()
      const height = toWorld.mul(vec4(p, 1)).y
      If(p.z.greaterThan(-120).and(height.greaterThan(0.12)), () => {
        // The way a facet faces, from whichever neighbor lies on it as well.
        const step = (x: number, y: number): Shade => {
          const on = spot(at.add(vec2(x, y)))
            .sub(p)
            .toVar()
          const back = p.sub(spot(at.sub(vec2(x, y)))).toVar()
          return select(abs(on.z).lessThan(abs(back.z)), on, back)
        }
        const n = normalize(cross(step(0, 1), step(1, 0))).toVar()
        const ink = vec3(0.36, 0.33, 0.5)
        const grid = SCREEN.mul(vec2(at.x, at.y.negate())).div(pen.mul(4.5))
        const dots = length(fract(grid).sub(0.5))
        If(creases.value.add(bounce.value).greaterThan(0), () => {
          const found = horizon(p, n, at).toVar()
          If(bounce.value.greaterThan(0), () => {
            // All there is to say how much a surface takes on is its own color.
            const light = sRGBTransferEOTF(max(out, 0)).mul(found.rgb.mul(bounce.strength).mul(2).add(1))
            out.assign(sRGBTransferOETF(light))
          })
          If(creases.value.greaterThan(0), () => {
            const dark = found.w.mul(creases.strength).toVar()
            const plate = smoothstep(-0.12, 0.12, dark.sub(0.35).mul(1.4).sub(dots))
            out.assign(mix(out, out.mul(ink), max(plate, smoothstep(0.5, 0.56, dark))))
          })
        })
        If(contact.value.greaterThan(0), () => {
          out.assign(mix(out, out.mul(ink), shaded(p, n).mul(contact.strength).mul(0.8)))
        })
      })
      return out
    })()

  const set = (camera: PerspectiveCamera, light: DirectionalLight, height: number) => {
    toView.value.copy(camera.projectionMatrixInverse)
    toPicture.value.copy(camera.projectionMatrix)
    toWorld.value.copy(camera.matrixWorld)
    scale.value = (camera.projectionMatrix.elements[5] * height) / 2
    sun.value.copy(light.position).sub(light.target.position)
    sun.value.transformDirection(camera.matrixWorldInverse)
  }
  return { uniforms, inked, set }
}
