import {
  array,
  clamp,
  cos,
  dot,
  float,
  Fn,
  fract,
  fwidth,
  int,
  length,
  Loop,
  max,
  mix,
  smoothstep,
  vec3,
  vec4,
} from 'three/tsl'
import { FOLD, REACH, SHAPES, THROW, type Family } from './footprint.ts'
import { SCREEN, type Shade } from './shade.ts'

export const FAMILIES = Object.keys(SHAPES) as Family[]
const slots = Math.max(...FAMILIES.map((f) => SHAPES[f].length))
const waves = FAMILIES.flatMap((f) =>
  Array.from({ length: slots }, (_, i) => SHAPES[f][i] ?? ([1, 0, 0, 0, 0] as const)),
)
const waveTable = array(waves.map(([n, h, , e, s]) => vec4(n, h, e, s)))
const cutTable = array(waves.map(([, , cut]) => float(cut)))

// The outline in footprint.ts, for marks drawn on the ground. A cut holds the
// world position that seeds the edge, its family and the heading of the splash.
export const contour = Fn(([cut, heading]: [Shade, Shade]) => {
  const a = heading.sub(cut.w)
  const r = cos(a)
    .mul(THROW[0])
    .add(cos(a.mul(2)).mul(THROW[1]))
    .add(1)
    .toVar()
  const first = int(cut.z.add(0.5)).mul(slots).toVar()
  Loop(slots, ({ i }: { i: Shade }) => {
    const wave = waveTable.element(first.add(i)).toVar()
    const sharp = cutTable.element(first.add(i)).toVar()
    const t = wave.x.mul(heading).add(dot(wave.zw, cut.xy)).toVar()
    const fold = sharp.mul(cos(t.mul(0.5)).abs().mul(2).sub(FOLD))
    r.addAssign(wave.y.mul(sharp.equal(0).select(cos(t), fold)))
  })
  return clamp(r, REACH.min, REACH.max)
}).setLayout({
  name: 'contour',
  type: 'float',
  inputs: [
    { name: 'cut', type: 'vec4' },
    { name: 'heading', type: 'float' },
  ],
})

// Fire is printed like everything else: a key line and four flat plates. The
// dye plate carries a strip of halftone where it meets the orange.
const KEY = vec3(0.055, 0.034, 0.105)
export const plates = Fn(([heat, dots]: [Shade, Shade]) => {
  const w = clamp(fwidth(heat).mul(0.6), 0.003, 0.05).toVar()
  const over = (from: Shade, plate: Shade, at: Shade) => mix(from, plate, smoothstep(w.negate(), w, at))
  const dye = over(KEY, vec3(0.74, 0.055, 0.12), heat.sub(0.13))
  const orange = over(dye, vec3(1, 0.33, 0.045), heat.sub(0.4).add(dots.mul(0.1)))
  const yellow = over(orange, vec3(1, 0.76, 0.13), heat.sub(0.61))
  return over(yellow, vec3(1, 0.98, 0.8), heat.sub(0.83))
})
// Coverage of the key line and everything inside it.
export const plateEdge = Fn(([heat]: [Shade]) => {
  const w = clamp(fwidth(heat).mul(0.6), 0.003, 0.05).toVar()
  return smoothstep(w.negate(), w, heat.sub(0.03))
})
// One on the paper between dots, minus one at the center of each.
export const halftone = Fn(([p]: [Shade]) => {
  const cell = SCREEN.mul(p).toVar()
  const ink = smoothstep(0, 0.62, length(fract(cell).sub(0.5)))
    .mul(2)
    .sub(1)
  // Blend to the cell's average as a dot shrinks below a pixel. The
  // stepped flame stays sharp without the dot pattern flickering in motion.
  const width = fwidth(cell)
  return mix(ink, 0.286, smoothstep(0.32, 0.81, max(width.x, width.y)))
})
