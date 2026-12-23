// What Kingpin plays with: its pins and its ink balls.
import { CLOTH, CORE, GLOW, INK, RUBBER, Sculpt, STEEL } from '../sculpt'

const PIN = [
  [0, 0.3],
  [0.08, 0.36],
  [0.42, 0.5],
  [0.72, 0.51],
  [1.05, 0.39],
  [1.28, 0.25],
  [1.42, 0.21],
  [1.62, 0.29],
  [1.8, 0.27],
  [1.9, 0.14],
] as const
const wide = (y: number) => {
  const i = PIN.findIndex(([h]) => h >= y)
  const [a, r] = PIN[i - 1],
    [b, s] = PIN[i]
  return r + ((s - r) * (y - a)) / (b - a)
}

export function pin() {
  const m = new Sculpt()
  m.joint('body', [0, 0, 0])
  m.turned(CORE, PIN, { n: 9 })
  m.turned(
    RUBBER,
    [
      [-0.01, 0.31],
      [0.07, 0.385],
      [0.13, 0.4],
      [0.15, 0.35],
    ],
    { n: 9 },
  )
  // Its stripes are standing proud, so they print as their own pieces.
  for (const y of [1.14, 1.31])
    m.turned(
      CLOTH,
      [
        [y, wide(y) + 0.02],
        [y + 0.1, wide(y + 0.1) + 0.02],
      ],
      { n: 9 },
    )
  return m.finish()
}

// A bowling ball. The stripe and the holes show how it spins from across the
// court, and the stripe carries the color of the element in it.
export function inkball() {
  const m = new Sculpt()
  const c = 0.53
  m.joint('body', [0, c, 0])
  const cut = (y: number) => Math.sqrt(Math.max(0, 0.53 ** 2 - y * y))
  m.turned(
    CORE,
    [-0.51, -0.4, -0.17, 0.17, 0.4, 0.51].map((y) => [c + y, cut(y)] as const),
    { n: 11 },
  )
  m.turned(
    [GLOW, 1],
    [
      [c - 0.12, 0.52],
      [c - 0.1, 0.55],
      [c + 0.1, 0.55],
      [c + 0.12, 0.52],
    ],
    { n: 11 },
  )
  m.both(() =>
    m.turned(
      STEEL,
      [
        [0, 0.17],
        [0.045, 0.14],
      ],
      { n: 8, at: [0.505, c, 0], turn: [0, 0, -Math.PI / 2] },
    ),
  )
  for (const [x, z] of [
    [-0.09, 0.03],
    [0.09, 0.03],
    [0, -0.14],
  ])
    m.turned(
      INK,
      [
        [0, 0.075],
        [0.015, 0.07],
      ],
      { n: 7, at: [x, c + 0.5, z], line: 0, roll: 0 },
    )
  return m.finish()
}
