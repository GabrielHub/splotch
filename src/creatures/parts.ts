// Pieces that more than one creature wears.
import { BONE, GLOW, INK, RUBBER, VISOR, type Sculpt, type Tone, type V } from '../sculpt'

// The shapes a face can light up. Each is one flat outline about its middle.
export const glyphs = {
  // A narrowed eye, its high end to the outside.
  slash: [
    [-0.5, -0.16],
    [0.5, 0.2],
    [0.36, -0.12],
    [-0.3, -0.3],
  ],
  bar: [
    [-0.5, 0.11],
    [0.5, 0.11],
    [0.5, -0.11],
    [-0.5, -0.11],
  ],
  zigzag: [
    [-0.5, 0.18],
    [-0.3, -0.06],
    [-0.16, 0.14],
    [0, -0.06],
    [0.16, 0.14],
    [0.3, -0.06],
    [0.5, 0.18],
    [0.36, -0.24],
    [0.16, -0.06],
    [0, -0.26],
    [-0.16, -0.06],
    [-0.36, -0.24],
  ],
  cross: [
    [-0.5, 0.32],
    [-0.32, 0.5],
    [0, 0.18],
    [0.32, 0.5],
    [0.5, 0.32],
    [0.18, 0],
    [0.5, -0.32],
    [0.32, -0.5],
    [0, -0.18],
    [-0.32, -0.5],
    [-0.5, -0.32],
    [-0.18, 0],
  ],
  dot: Array.from({ length: 8 }, (_, i): [number, number] => [
    0.5 * Math.sin(((i + 0.5) * Math.PI) / 4),
    0.5 * Math.cos(((i + 0.5) * Math.PI) / 4),
  ]),
  spark: [
    [0, 0.5],
    [0.13, 0.13],
    [0.5, 0],
    [0.13, -0.13],
    [0, -0.5],
    [-0.13, -0.13],
    [-0.5, 0],
    [-0.13, 0.13],
  ],
  H: [
    [-0.4, 0.5],
    [-0.14, 0.5],
    [-0.14, 0.13],
    [0.14, 0.13],
    [0.14, 0.5],
    [0.4, 0.5],
    [0.4, -0.5],
    [0.14, -0.5],
    [0.14, -0.11],
    [-0.14, -0.11],
    [-0.14, -0.5],
    [-0.4, -0.5],
  ],
  T: [
    [-0.42, 0.5],
    [0.42, 0.5],
    [0.42, 0.24],
    [0.14, 0.24],
    [0.14, -0.5],
    [-0.14, -0.5],
    [-0.14, 0.24],
    [-0.42, 0.24],
  ],
  E: [
    [-0.36, 0.5],
    [0.36, 0.5],
    [0.36, 0.26],
    [-0.1, 0.26],
    [-0.1, 0.12],
    [0.26, 0.12],
    [0.26, -0.1],
    [-0.1, -0.1],
    [-0.1, -0.26],
    [0.36, -0.26],
    [0.36, -0.5],
    [-0.36, -0.5],
  ],
} as Record<string, [number, number][]>
export type Glyph = string

// Two lit eyes, mirrored, on the plane of a black face.
export function eyes(
  m: Sculpt,
  shape: Glyph,
  x: number,
  y: number,
  z: number,
  size: number,
  turn: V = [0, 0, 0],
  slot = GLOW,
) {
  m.both(() => m.sign(slot, glyphs[shape], { at: [x, y, z], turn, size, deep: 0.02 }))
}

// A mitt with three thick fingers and a thumb, knuckles forward (+Z), palm
// down. `curl` runs from an open hand to a fist. It is one unit across.
export function mitt(m: Sculpt, paint: Tone, curl: number, cut: { line?: number } = {}, nail?: Tone) {
  m.block(paint, [0, -0.2, 0], [0.92, 0.46, 0.72], { bevel: 0.26, top: 0.86, ...cut })
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.3
    m.at([x, 0.02, 0.3], [curl * 1.25, (i - 1) * 0.1 * (1 - curl), 0], () => {
      m.block(paint, [0, -0.15, 0.2], [0.27, 0.3, 0.46], { bevel: 0.3, ...cut })
      m.at([0, 0, 0.4], [0.18 + curl * 1.35, 0, 0], () => {
        m.block(paint, [0, -0.14, 0.17], [0.25, 0.27, 0.4], { bevel: 0.32, ...cut })
        if (nail)
          m.limb(
            nail,
            [
              [0, 0, 0.3, 0.09],
              [0, -0.05, 0.62, 0],
            ],
            cut,
          )
      })
    })
  }
  m.at([-0.46, -0.04, 0.02], [0.35 + 0.4 * curl, -0.75 + 1.15 * curl, 0], () =>
    m.block(paint, [0, -0.13, 0.2], [0.26, 0.27, 0.52], { bevel: 0.32, ...cut }),
  )
}
// The same mitt with joints, for the end of an arm carved hanging down: palm
// back, thumb in. `grip` + side closes the fingers, `tips` + side curls them
// and `thumb` + side folds it over.
export function glove(m: Sculpt, paint: Tone, side: number, hand: string, size: number) {
  m.at(
    [0, -0.3 * size, 0],
    [Math.PI / 2, 0, 0],
    () => {
      m.on(hand)
      m.block(paint, [0, -0.2, 0], [0.96, 0.5, 0.72], { bevel: 0.26, top: 0.86 })
      m.joint('grip' + side, [0, 0.02, 0.3], hand)
      for (const x of [-0.31, 0, 0.31]) m.block(paint, [x, -0.16, 0.5], [0.29, 0.33, 0.46], { bevel: 0.3 })
      m.joint('tips' + side, [0, 0.02, 0.7], 'grip' + side)
      for (const x of [-0.31, 0, 0.31]) m.block(paint, [x, -0.15, 0.87], [0.27, 0.3, 0.4], { bevel: 0.32 })
      m.at([-0.44, -0.04, -0.02], [0.35, -0.6, 0], () => {
        m.joint('thumb' + side, [0, 0, 0], hand)
        m.block(paint, [0, -0.15, 0.22], [0.28, 0.29, 0.54], { bevel: 0.32 })
      })
    },
    size,
  )
}
export { BONE, GLOW, INK, RUBBER, VISOR }
