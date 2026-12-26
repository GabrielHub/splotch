// Dollop and the four slimes it is made of. Each is one cut lump of colored
// glass with a black face. What tells the small ones apart is on their heads,
// so they read without color.
import { glyphs } from './creatures/parts.ts'
import { soften } from './creatures/softBody.ts'
import { BONE, CLOTH, CORE, GLOW, INK, RUBBER, STEEL, Sculpt, VISOR, type V } from './sculpt.ts'
import type { SLIMES } from './systems/bosses/dollop'

export type SlimeKind = (typeof SLIMES)[number] | 'dollop'
const TAU = Math.PI * 2

// What its face can say. One is lit at a time, each on a joint of its own.
export const MOODS = ['calm', 'wide', 'angry', 'dizzy'] as const
export type Mood = (typeof MOODS)[number]
const stroke: [number, number][] = [
  [-0.2, 0.5],
  [0.2, 0.5],
  [0.2, -0.5],
  [-0.2, -0.5],
]
const lit = { calm: stroke, wide: glyphs.dot, angry: glyphs.slash, dizzy: glyphs.cross }

type Face = { at: V; tilt: number; w: number; h: number; size: number; moods: readonly Mood[] }
function face(m: Sculpt, { at, tilt, w, h, size, moods }: Face) {
  const pane = (k: number): [number, number][] => [
    [-w * k, -h * 0.7 * k],
    [-w * 0.64 * k, -h * k],
    [w * 0.64 * k, -h * k],
    [w * k, -h * 0.7 * k],
    [w * 1.05 * k, h * 0.45 * k],
    [w * 0.68 * k, h * k],
    [-w * 0.68 * k, h * k],
    [-w * 1.05 * k, h * 0.45 * k],
  ]
  m.at(at, [tilt, 0, 0], () => {
    m.joint('visor', [0, 0, 0])
    m.sign(INK, pane(1.12), { deep: 0.09 })
    m.sign(VISOR, pane(1), { at: [0, 0, 0.012], deep: 0.09 })
    for (const mood of moods) {
      m.joint(mood, [0, 0, 0.1])
      m.both(() =>
        m.sign(GLOW, lit[mood], {
          at: [w * 0.42, 0, 0.104],
          size,
          deep: 0.012,
        }),
      )
    }
  })
}
// A foot of slime that has run and set, all the way round.
function hem(m: Sculpt, r: number, n: number, size: number, turn = 0) {
  for (let i = 0; i < n; i++) {
    const a = ((i + turn) / n) * TAU,
      long = [0.5, 0.2, 0.7, 0.32, 0.55, 0.16, 0.62][i % 7]
    m.at([Math.sin(a) * r, 0, Math.cos(a) * r], [0, a, 0], () =>
      m.lump(CORE, [0, size * 0.34, size * 0.3], [size, size * 0.55, size * (0.7 + long)], { n: 7, rows: 2 }),
    )
  }
}

function body(m: Sculpt, top: [number, number][]) {
  m.joint('body', [0, 0, 0])
  m.turned(CORE, [[0, 0.5], [0.06, 0.63], [0.24, 0.65], [0.5, 0.57], [0.72, 0.42], ...top], { n: 8 })
  hem(m, 0.58, 7, 0.15, 0.5)
}
const small: Face = {
  at: [0, 0.42, 0.5],
  tilt: -0.38,
  w: 0.36,
  h: 0.2,
  size: 0.25,
  moods: ['calm', 'angry', 'dizzy'],
}
const cap: [number, number][] = [
  [0.86, 0.24],
  [0.9, 0.12],
]

function tideslime(m: Sculpt) {
  // The top runs up into the tip of a drop.
  body(m, [
    [0.95, 0.2],
    [1.12, 0.09],
    [1.3, 0],
  ])
  face(m, small)
  m.joint('crown', [0, 0.9, 0])
  for (const [x, y, r] of [
    [0.38, 1.02, 0.1],
    [-0.34, 1.16, 0.07],
  ])
    m.turned(
      GLOW,
      [
        [-r, 0],
        [-r * 0.4, r * 0.8],
        [r * 0.3, r * 0.75],
        [r * 1.7, 0],
      ],
      { n: 6, at: [x, y, 0] },
    )
}
function emberslime(m: Sculpt) {
  body(m, cap)
  face(m, small)
  // Three licks of flame, the middle one tallest.
  m.joint('crown', [0, 0.84, 0])
  m.limb(
    GLOW,
    [
      [0, 0.8, 0, 0.17],
      [0.07, 1.04, 0, 0.17],
      [-0.03, 1.28, 0, 0.1],
      [0.09, 1.54, 0, 0],
    ],
    { n: 6 },
  )
  m.both(() =>
    m.limb(
      CLOTH,
      [
        [0.18, 0.76, 0, 0.12],
        [0.33, 0.96, 0, 0.11],
        [0.3, 1.12, 0, 0.06],
        [0.42, 1.3, 0, 0],
      ],
      { n: 6 },
    ),
  )
}
function sparkslime(m: Sculpt) {
  body(m, cap)
  face(m, small)
  // Two bent wires, a sharp point at the end of each.
  m.joint('crown', [0, 0.86, 0])
  m.both(() => {
    m.limb(
      RUBBER,
      [
        [0.12, 0.8, 0, 0.055],
        [0.34, 1, 0, 0.055],
        [0.2, 1.14, 0, 0.055],
        [0.42, 1.36, 0, 0.05],
      ],
      { n: 5 },
    )
    m.sign(GLOW, glyphs.spark, { at: [0.45, 1.42, -0.05], deep: 0.1, size: 0.46, line: 0.012 })
  })
}
function rootslime(m: Sculpt) {
  body(m, cap)
  face(m, small)
  // A sprout with two broad leaves.
  m.joint('crown', [0, 0.88, 0])
  m.limb(
    CLOTH,
    [
      [0, 0.84, 0, 0.06],
      [0.03, 1.06, 0, 0.05],
      [0, 1.2, 0, 0.045],
    ],
    { n: 5 },
  )
  m.both(() =>
    m.sign(
      GLOW,
      [
        [0, 0],
        [0.16, 0.2],
        [0.42, 0.26],
        [0.62, 0.1],
        [0.42, -0.06],
        [0.18, -0.08],
      ],
      { at: [0, 1.16, -0.02], turn: [-0.5, 0, 0], deep: 0.05, line: 0.012 },
    ),
  )
}

function dollop(m: Sculpt) {
  m.joint('body', [0, 0, 0])
  m.turned(
    CORE,
    [
      [0, 0.54],
      [0.07, 0.65],
      [0.27, 0.64],
      [0.53, 0.53],
      [0.76, 0.38],
      [0.88, 0.26],
    ],
    { n: 10 },
  )
  hem(m, 0.6, 10, 0.125)
  face(m, {
    at: [0, 0.45, 0.5],
    tilt: -0.42,
    w: 0.27,
    h: 0.145,
    size: 0.19,
    moods: MOODS,
  })
  // The tin it grew out of. It wears it now, a little to one side.
  m.joint('crown', [0, 0.84, -0.03])
  m.at([0.03, 0.81, -0.1], [-0.16, 0, -0.2], () => {
    m.turned(
      RUBBER,
      [
        [0, 0.27],
        [0.32, 0.27],
      ],
      { n: 10 },
    )
    m.turned(
      [STEEL, 1.5],
      [
        [-0.02, 0.29],
        [0.04, 0.3],
      ],
      { n: 10 },
    )
    m.turned(
      [STEEL, 1.5],
      [
        [0.3, 0.3],
        [0.35, 0.3],
        [0.36, 0.25],
      ],
      { n: 10 },
    )
    // A label with a drop on it, and what ran down when it tipped over.
    m.shell(
      BONE,
      [
        [0.07, 0.285],
        [0.27, 0.285],
      ],
      -0.75,
      0.75,
      { n: 4, thick: 0.03 },
    )
    m.sign(
      CLOTH,
      [
        [0, 0.08],
        [0.05, 0],
        [0.035, -0.045],
        [-0.035, -0.045],
        [-0.05, 0],
      ],
      { at: [0, 0.165, 0.272], deep: 0.02 },
    )
    m.turned(
      BONE,
      [
        [0.355, 0.19],
        [0.375, 0.17],
      ],
      { n: 7, turn: [0, 0.4, 0] },
    )
    m.at([0.02, 0.376, 0.01], [-Math.PI / 2, 0, 0], () =>
      m.sign(GLOW, glyphs.spark, { size: 0.24, deep: 0.012 }),
    )
  })
  // Its wire handle hangs behind and knocks about.
  m.joint('bail', [0, 0.9, -0.05])
  const wire = Array.from({ length: 7 }, (_, i) => {
    const a = ((i - 3) / 3) * 1.5
    return [0.34 * Math.sin(a), 0.93 - 0.06 * Math.cos(a), -0.1 - 0.4 * Math.cos(a), 0.016] as const
  })
  m.limb([STEEL, 1.7], wire, { n: 5, roll: 0 })
}
export const slimes = { dollop, tideslime, emberslime, sparkslime, rootslime }
export function sculpt(kind: SlimeKind) {
  const m = new Sculpt()
  slimes[kind](m)
  return soften(m.finish())
}
