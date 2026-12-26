import {
  cameraPosition,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  Fn,
  fract,
  fwidth,
  If,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  normalize,
  select,
  smoothstep,
  vec3,
  vec4,
} from 'three/tsl'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'
import { sunward } from './sunlight.ts'

export const chipping = look('chipping', {
  title: 'Dye chips off the edges of struck cover and gates',
  on: true,
  ms: 0.2,
})
export const depth = look('depth', {
  title: 'Cracks and seals are cut into the stone',
  on: true,
  ms: 0.1,
})

// The nearest edge that stands proud, in metres. See brinks.ts.
const proud = (brink: Shade): Shade => {
  const far = (d: Shade): Shade => select(d.greaterThan(0), d, 9)
  return min(min(far(brink.x), far(brink.y)), min(far(brink.z), far(brink.w)))
}
// Broken edges for a chip, cut straight like everything here. They are the same
// from whichever side they are seen, so that one goes on round a corner.
const zigzag = (p: Shade): Shade => fract(p).sub(0.5).abs().mul(4).sub(1)
const ragged = (p: Shade): Shade => {
  const bent = p.add(zigzag(p.yzx.mul(1.7)).mul(0.13))
  return dot(zigzag(bent.mul(1.9)), vec3(0.4, 0.3, 0.38)).add(
    dot(zigzag(bent.zxy.mul(5.3)), vec3(0.15, 0.17, 0.13)),
  )
}

// What blows have done to a piece: `hurt` runs from 0 to 1. The edges go first,
// then flakes come off the faces. `lean` is towards the sun on this face, so the
// far lip of a chip lies in shade and the near one catches the light.
export const chipped = Fn(([color, p, brink, hurt, lean]: Shade[]) => {
  const out = vec3(color).toVar()
  // A narrow strip keeps its middle, or it would lose its color altogether.
  const wide = brink.abs()
  const strip = min(wide.x.add(wide.z), wide.y.add(wide.w)).mul(0.2)
  const reach = min(hurt.mul(0.09).add(0.04), strip).toVar()
  // What was never struck only has a nick here and there.
  const whole = min(1, hurt.mul(7)).oneMinus().mul(1.15).toVar()
  const loss = (q: Shade): Shade => {
    const rag = ragged(q).toVar()
    const edge = reach.mul(rag.mul(1.6).add(0.2).sub(whole)).sub(proud(brink))
    const flake = rag.sub(1.12).add(hurt.mul(0.42)).mul(0.2)
    return max(edge, flake)
  }
  const gone = loss(p).toVar()
  const w = max(fwidth(gone), 0.0015).toVar()
  const chip = smoothstep(w.negate(), w, gone).toVar()
  If(chip.greaterThan(0), () => {
    // Bare stone under pale paint is dark, and under dark paint it is pale.
    const pale = smoothstep(0.32, 0.4, dot(color, vec3(0.3, 0.59, 0.11)))
    const bare = mix(vec3(0.56, 0.54, 0.53), vec3(0.27, 0.25, 0.28), pale).toVar()
    const shade = smoothstep(w.negate(), w, loss(p.add(lean.mul(0.03))).negate())
    bare.assign(mix(bare, vec3(0.02, 0.015, 0.03), shade.mul(0.85)))
    out.assign(mix(color, bare, chip))
  })
  return out
})

// Where the eye really lands in a surface with holes in it. `deep` reads how far
// down the surface is at a spot, from 0 at the top to 1 at the bottom, which lies
// `down` metres below. Gives that spot, how deep it is, and how much of the sun
// gets to it past the walls of the hole.
const STEPS = 7
const SHADE = 4
type Frame = { across: Shade; sun: Shade; lod: Shade }
// How far a spot on the drawing moves for each metre down, along the line of
// sight and towards the sun. Measured from pixel to pixel, so call it outside any
// branch.
export function frame(at: Shade, uv: Shade, normal: Shade, size: number): Frame {
  const [px, py] = [dFdx(at).toVar(), dFdy(at).toVar()]
  const [ux, uy] = [dFdx(uv).toVar(), dFdy(uv).toVar()]
  const [rx, ry] = [cross(py, normal).toVar(), cross(normal, px).toVar()]
  const area = dot(px, rx).toVar()
  const whole = select(area.abs().lessThan(1e-12), 1e-12, area).toVar()
  const slide = (way: Shade): Shade => {
    const down = way.div(max(0.12, dot(way, normal).abs()))
    const flat = down.sub(normal.mul(dot(down, normal)))
    return ux
      .mul(dot(flat, rx))
      .add(uy.mul(dot(flat, ry)))
      .div(whole)
  }
  return {
    across: slide(normalize(at.sub(cameraPosition))).toVar(),
    sun: slide(sunward).toVar(),
    lod: max(0, log2(max(max(length(ux), length(uy)).mul(size), 1e-4))).toVar(),
  }
}
export function carved(deep: (uv: Shade, lod: Shade) => Shade, uv: Shade, down: number, f: Frame) {
  return Fn(() => {
    const step = f.across.mul(down / STEPS).toVar()
    const at = uv.toVar()
    const here = float(0).toVar()
    const last = float(0).toVar()
    const floor = deep(at, f.lod).toVar()
    Loop(STEPS, () => {
      If(floor.greaterThan(here), () => {
        last.assign(floor.sub(here))
        at.addAssign(step)
        here.addAssign(1 / STEPS)
        floor.assign(deep(at, f.lod))
      })
    })
    // It crossed the wall somewhere in the last step.
    const past = here.sub(floor).toVar()
    const back = past.div(max(1e-4, past.add(last))).toVar()
    at.subAssign(step.mul(back))
    const low = max(0, here.sub(back.div(STEPS))).toVar()
    const light = float(1).toVar()
    If(low.greaterThan(0.02), () => {
      Loop(SHADE, ({ i }: { i: Shade }) => {
        const up = float(i).add(1).div(SHADE).mul(low)
        const wall = deep(at.add(f.sun.mul(up.mul(down))), f.lod)
        light.assign(min(light, smoothstep(0, 0.16, wall.sub(low.sub(up)).add(0.08))))
      })
    })
    return vec4(at, low, light)
  })()
}
// Towards the sun, as a direction on the drawing.
export const toward = (f: Frame): Shade => f.sun.div(max(1e-5, length(f.sun)))
