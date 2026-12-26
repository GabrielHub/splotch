import { bumper, Face, Sculpt, type V } from './stands.ts'
import { VESSEL } from './systems/courts.ts'
import type { Block } from './model.ts'

// What stands on each stage: its cover, and the prop that holds an element.
// Both are looked up by the name on the stage's card. Cover is modelled in a
// unit of the bumper's size and stretched to the block it stands for, so its
// outline is always the shape that stops a shot. Where the stage's color is
// close to an element's, its cover wears only a stripe of it. A solid block of
// element color means something is inside.
const TAU = Math.PI * 2
export const COVER_UNIT = { w: 3.5, h: 2.45, d: 1.5 }
// How finely the tops are cut, for whatever settles on them.
const MOUND = 0.3

// A loop of points round an upright axis.
const round = (x: number, y: number, z: number, r: number, sides = 10, sz = 1): V[] =>
  Array.from({ length: sides }, (_, i): V => {
    const a = ((i + 0.5) * TAU) / sides
    return [x + Math.sin(a) * r, y, z + Math.cos(a) * r * sz]
  })
// Stack loops into one turned solid. Each step is a height, a radius, a shade
// and the finish of the band that rises to the next step.
type Step = readonly [y: number, r: number, gray?: number, style?: number]
function turned(m: Sculpt, x: number, z: number, steps: readonly Step[], sides = 10, sz = 1) {
  for (let i = 1; i < steps.length; i++) {
    const [y, r, gray = 120, style] = steps[i - 1]
    m.join(round(x, y, z, r, sides, sz), round(x, steps[i][0], z, steps[i][1], sides, sz), gray, style)
  }
  const [y, r, gray = 120, style] = steps[steps.length - 1]
  m.face(round(x, y, z, r, sides, sz), gray, style)
}
// The same solid lying along x.
function lying(
  m: Sculpt,
  y: number,
  steps: readonly (readonly [x: number, r: number, gray: number, style?: number])[],
) {
  const loop = (x: number, r: number) =>
    Array.from({ length: 12 }, (_, i): V => {
      const a = (i * TAU) / 12
      return [x, y + r * Math.cos(a), r * Math.sin(a) * 0.84]
    })
  for (let i = 1; i < steps.length; i++)
    m.join(
      loop(steps[i - 1][0], steps[i - 1][1]),
      loop(steps[i][0], steps[i][1]),
      steps[i - 1][2],
      steps[i - 1][3],
    )
  const first = steps[0],
    last = steps[steps.length - 1]
  m.face(loop(first[0], first[1]).reverse(), 40)
  m.face(loop(last[0], last[1]), 40)
}

const COVERS: Record<string, (m: Sculpt) => void> = {
  // Straw bales, two up and two down, tied with cord.
  Floodgate(m) {
    m.brick(0, -0.4, 0, 3.3, 0.44, 1.36, 35, 0.09)
    const bale = (x: number, y: number, w: number, h: number, d: number, shade: number) => {
      m.brick(x, y, 0, w, h, d, shade, 0.13)
      // Cut ends of the straw show paler than the sides.
      for (const s of [-1, 1])
        m.brick(x + s * w * 0.27, y - 0.01, 0, 0.12, h + 0.03, d + 0.05, 214, 0, Face.foot)
      for (const s of [-1, 1]) m.brick(x, y + h * 0.3, s * d * 0.5, w * 0.42, h * 0.08, 0.06, 34)
    }
    bale(-0.89, 0.04, 1.72, 1.16, 1.5, 190)
    bale(0.89, 0.04, 1.72, 1.16, 1.4, 214)
    bale(-0.28, 1.2, 1.9, 1.14, 1.36, 232)
    bale(1.18, 1.2, 0.94, 0.92, 1.2, 176)
  },
  // A rowing boat, keel up. The planks run with the hull and the top strake
  // wears the stage's color.
  'Drowned Quarter'(m) {
    const rib = (x: number, y: number, k: number): V[] => {
      // Narrow at the bow, square at the stern, highest along the keel.
      const t = (x + 1.75) / 3.5
      const beam =
        0.75 * (t < 0.25 ? 0.82 + t * 0.72 : Math.sqrt(Math.max(0, 1 - ((t - 0.25) / 0.75) ** 2.6)))
      const w = Math.max(0.03, beam * k)
      return [
        [x, y, -w],
        [x, y, w],
      ]
    }
    const xs = [-1.75, -1.1, -0.3, 0.5, 1.1, 1.5, 1.75]
    const strakes: [number, number, number, number?][] = [
      [-0.3, 1, 60],
      [0.34, 1, 240, Face.foot],
      [0.8, 0.98, 206],
      [1.35, 0.84, 170],
      [1.85, 0.56, 214],
      [2.2, 0.2, 60],
    ]
    for (let s = 1; s < strakes.length; s++) {
      const [y0, k0, ,] = strakes[s - 1],
        [y1, k1, gray, style] = strakes[s]
      for (let i = 1; i < xs.length; i++) {
        const sink = (x: number, y: number) => (y > 1 ? y - 0.22 * Math.max(0, (x - 0.4) / 1.35) ** 2 : y)
        const a = rib(xs[i - 1], sink(xs[i - 1], y0), k0),
          b = rib(xs[i], sink(xs[i], y0), k0),
          c = rib(xs[i], sink(xs[i], y1), k1),
          d = rib(xs[i - 1], sink(xs[i - 1], y1), k1)
        m.face([a[1], b[1], c[1], d[1]], gray, style)
        m.face([b[0], a[0], d[0], c[0]], gray, style)
        if (s === strakes.length - 1) m.face([d[1], c[1], c[0], d[0]], 70)
      }
      const a = rib(xs[0], y0, k0),
        d = rib(xs[0], y1, k1)
      m.face([a[0], a[1], d[1], d[0]], 110)
    }
    // The keel, a hole where it struck, and barnacles.
    m.brick(-0.2, 2.1, 0, 3, 0.33, 0.14, 238)
    m.brick(-0.55, 1.5, 0.6, 0.62, 0.36, 0.14, 12, 0.1)
    for (const [x, y, z, r] of [
      [0.62, 1.2, 0.66, 0.13],
      [0.86, 0.96, 0.7, 0.1],
      [-1.2, 1.1, -0.68, 0.14],
      [-0.9, 1.4, -0.58, 0.1],
    ])
      turned(
        m,
        x,
        z,
        [
          [y - 0.1, r, 226],
          [y + 0.16, r * 0.55, 20],
        ],
        6,
      )
  },
  // A drum of a fallen column on its side, and the stump it came off.
  'High Court'(m) {
    m.brick(0, -0.4, 0, 3.5, 0.62, 1.5, 214, 0.12)
    m.brick(0, 0.22, 0, 3.36, 0.14, 1.42, 236, 0.1, Face.foot)
    const flute = (x: number, r: number): V[] =>
      Array.from({ length: 16 }, (_, i): V => {
        const a = (i * TAU) / 16,
          k = i % 2 ? r : r * 0.9
        return [x, 1.32 + k * Math.cos(a), k * Math.sin(a) * 0.76]
      })
    for (const [x0, x1] of [
      [-1.72, -0.62],
      [-0.56, 0.62],
    ]) {
      m.join(flute(x0, 0.97), flute(x1, 0.97), 240)
      m.face(flute(x0, 0.97).reverse(), 170)
      m.face(flute(x1, 0.97), 226)
    }
    for (const x of [-0.59]) m.join(flute(x - 0.04, 1.02), flute(x + 0.04, 1.02), 232, Face.foot)
    turned(m, 1.18, 0, [
      [0.36, 0.7, 236],
      [0.6, 0.7, 60],
      [0.66, 0.56, 244],
      [2.02, 0.5, 232, Face.foot],
      [2.12, 0.62, 246],
      [2.45, 0.62, 246],
    ])
  },
  'Skittle Alley'(m) {
    m.brick(0, -0.4, 0, 3.5, 0.7, 1.5, 35, 0.09)
    m.brick(0, 0.3, 0, 3.38, 0.16, 1.43, 189, 0.09, Face.foot)
    // A table's rail: a timber body, a fat cushion on both sides and brass
    // sights let into the top.
    m.brick(0, 0.46, 0, 3.3, 1.5, 0.98, 74, 0.08, Face.foot)
    for (const side of [-1, 1]) {
      m.brick(0, 1.02, side * 0.52, 3.36, 0.62, 0.42, 232, 0.12, Face.brim)
      m.brick(0, 0.62, side * 0.52, 3.2, 0.2, 0.2, 24)
    }
    m.brick(0, 1.96, 0, 3.5, 0.34, 1.24, 148, 0.12, Face.foot)
    for (const x of [-1.2, -0.4, 0.4, 1.2]) m.brick(x, 2.3, 0, 0.17, 0.05, 0.17, 252, 0.07)
    for (const x of [-1.52, 1.52]) m.brick(x, 0.46, 0, 0.4, 1.9, 1.42, 44, 0.1)
  },
  // One wide main on saddles, flanged where it was cut.
  Spillway(m) {
    m.brick(0, -0.4, 0, 3.2, 0.5, 1.1, 35, 0.09)
    for (const x of [-1.05, 1.05]) {
      m.brick(x, 0.1, 0, 0.5, 0.66, 1.46, 60, 0.05)
      m.brick(x, 0.76, 0, 0.16, 1.62, 1.5, 44, 0.12)
    }
    lying(m, 1.3, [
      [-1.75, 0.92, 96],
      [-1.75, 1.12, 232],
      [-1.56, 1.12, 70],
      [-1.56, 0.96, 206, Face.foot],
      [-0.12, 0.96, 80],
      [-0.12, 1.14, 238],
      [0.12, 1.14, 70],
      [0.12, 0.96, 178, Face.foot],
      [1.56, 0.96, 80],
      [1.56, 1.12, 232],
      [1.75, 1.12, 96],
      [1.75, 0.92, 96],
    ])
  },
  // A cold frame. Two of its panes are out and the bed has grown through.
  Glasshouse(m) {
    m.brick(0, -0.4, 0, 3.36, 0.5, 1.4, 35, 0.09)
    m.brick(0, 0.1, 0, 3.5, 0.72, 1.5, 226, 0.1)
    m.brick(0, 0.34, 0, 3.52, 0.2, 1.52, 206, 0.1, Face.foot)
    m.brick(0, 0.82, 0, 3.5, 0.14, 1.5, 40, 0.1)
    m.brick(0, 2.3, 0, 3.5, 0.15, 0.24, 238)
    for (let i = 0; i <= 4; i++) {
      const x = -1.67 + i * 0.835
      for (const s of [-1, 1])
        m.join(m.ring(x, 0.94, s * 0.66, 0.11, 0.13), m.ring(x, 2.32, s * 0.08, 0.11, 0.13), i % 4 ? 228 : 58)
      if (i === 4) break
      for (const s of [-1, 1]) {
        if ((i === 1 && s > 0) || (i === 2 && s < 0)) {
          // Leaves lean out of the gap.
          for (const lean of [-0.18, 0.12, 0.3]) {
            const root: V = [x + 0.42, 0.95, s * 0.3]
            const tip: V = [x + 0.42 + lean * 2, 1.72 + lean, s * 0.74]
            const wing = (e: number): V => [x + 0.42 + lean + e * 0.17, 1.42, s * 0.6]
            const leaf = [root, wing(1), tip, wing(-1)]
            m.face(leaf, 210, Face.foot)
            m.face(leaf.toReversed(), 160, Face.foot)
          }
          continue
        }
        const pane: V[] = [
          [x + 0.06, 0.96, s * 0.64],
          [x + 0.78, 0.96, s * 0.64],
          [x + 0.78, 2.3, s * 0.08],
          [x + 0.06, 2.3, s * 0.08],
        ]
        if (s < 0) pane.reverse()
        m.face(pane, 176 + ((i * 3 + (s > 0 ? 1 : 0)) % 3) * 20)
        // A streak of light across each pane.
        const at = (u: number, v: number): V => [x + 0.06 + u * 0.72, 0.96 + v * 1.34, s * (0.655 - v * 0.56)]
        const streak = [at(0.18, 0.12), at(0.36, 0.12), at(0.78, 0.86), at(0.6, 0.86)]
        if (s < 0) streak.reverse()
        m.face(streak, 255)
      }
    }
    for (const x of [-1.72, 1.72]) {
      const gable: V[] = [
        [x, 0.96, 0.62],
        [x, 0.96, -0.62],
        [x, 2.3, 0],
      ]
      if (x < 0) gable.reverse()
      m.face(gable, 184)
    }
  },
  // Folded sheets in two tied bundles, waiting to be sewn.
  Bindery(m) {
    m.brick(0, -0.4, 0, 3.3, 0.5, 1.4, 35, 0.09)
    m.brick(0, 0.1, 0, 3.5, 0.2, 1.5, 70, 0.08)
    for (const [x, h, w] of [
      [-0.88, 2.02, 1.6],
      [0.86, 1.62, 1.62],
    ]) {
      for (let y = 0.3, i = 0; y < h - 0.1; i++) {
        const t = 0.15 + 0.05 * (i % 3)
        m.brick(x + 0.05 * ((i % 3) - 1), y, 0.03 * ((i % 2) * 2 - 1), w, t, 1.36, i % 2 ? 246 : 216, 0.02)
        y += t + 0.02
      }
      m.brick(x, 0.3, 0, 0.12, h - 0.18, 1.5, 40)
      m.brick(x, h, 0, w + 0.06, 0.12, 1.46, 226, 0.05, Face.foot)
      m.brick(x, h + 0.1, 0, 0.5, 0.1, 0.18, 40, 0.05)
    }
    m.brick(0.86, 1.86, 0, 0.7, 0.42, 1.1, 176, 0.08)
    m.brick(0.86, 2.28, 0, 0.9, 0.17, 1.2, 60, 0.08)
  },
  // Poster type locked upright in an iron rack, faces to both sides.
  'Type Foundry'(m) {
    m.brick(0, -0.4, 0, 3.4, 0.7, 1.4, 35, 0.09)
    m.brick(0, 0.3, 0, 3.38, 0.16, 1.43, 189, 0.09, Face.foot)
    for (const x of [-1.6, 1.6]) m.brick(x, 0.46, 0, 0.26, 1.96, 1.29, 69, 0.05)
    m.brick(0, 0.46, 0, 3.3, 0.24, 1.33, 56, 0.06)
    m.brick(0, 2.33, 0, 3.5, 0.12, 0.5, 44)
    // Each bar is x, y, width and height on a face one unit across.
    const letters: [number, number, number, number[][]][] = [
      [
        -0.88,
        1.12,
        1.58,
        [
          [-0.32, 0, 0.24, 1],
          [0.32, 0, 0.24, 1],
          [0, 0.4, 0.42, 0.2],
        ],
      ],
      [0.06, 0.72, 1.3, [[0, 0, 0.36, 1]]],
      [
        0.94,
        1,
        1.66,
        [
          [0, 0, 0.26, 0.8],
          [0, 0.78, 0.92, 0.22],
        ],
      ],
    ]
    for (const [x, w, h, bars] of letters) {
      m.brick(x, 0.7, 0, w, h, 1.02, 176, 0.05, Face.foot)
      for (const side of [-1, 1])
        for (const [bx, by, bw, bh] of bars)
          m.brick(
            x + bx * w * 0.8 * side,
            0.7 + h * 0.16 + by * h * 0.68,
            side * 0.55,
            bw * w * 0.8,
            bh * h * 0.68,
            0.13,
            240,
          )
    }
  },
  // A low rank of organ pipes, tallest at the ends.
  'Choir Loft'(m) {
    m.brick(0, -0.4, 0, 3.4, 0.7, 1.4, 35, 0.09)
    m.brick(0, 0.3, 0, 3.5, 0.2, 1.5, 200, 0.09)
    m.brick(0, 0.5, 0, 3.3, 0.28, 1.3, 40, 0.09)
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 0.55
      const h = 1.6 + 0.2 * Math.abs(i - 2.5)
      const top = m.ring(x, h + 0.35, 0, 0.52, 0.94, 0.17)
      m.join(m.ring(x, 0.76, 0, 0.52, 0.94, 0.17), top, i % 2 ? 232 : 186, Face.foot)
      m.face(m.ring(x, h + 0.34, 0, 0.5, 0.9, 0.17), 14)
      for (const s of [-1, 1]) m.brick(x, 0.95, s * 0.47, 0.28, 0.5, 0.05, 14)
    }
  },
  // A strongbox with a wheel on each face. It has been run into before.
  'Counting House'(m) {
    m.brick(0, -0.4, 0, 3.3, 0.6, 1.4, 35, 0.09)
    for (const x of [-1.4, 1.4]) m.brick(x, 0.1, 0, 0.44, 0.24, 1.5, 230, 0.08)
    m.brick(0, 0.32, 0, 3.4, 1.9, 1.26, 66, 0.1)
    m.brick(0, 2.18, 0, 3.52, 0.24, 1.42, 196, 0.1, Face.foot)
    m.brick(0, 2.42, 0, 2.9, 0.08, 1, 48, 0.1)
    for (const s of [-1, 1]) {
      const z = s * 0.66
      m.brick(0, 0.46, z, 3, 1.6, 0.14, 190, 0.08, Face.foot)
      m.brick(0, 0.6, z + s * 0.05, 2.7, 1.32, 0.12, 40, 0.06)
      // Hinges, a keyhole and the wheel.
      for (const y of [0.74, 1.5]) m.brick(-1.42 * s, y, z + s * 0.07, 0.24, 0.3, 0.16, 236)
      m.brick(0.86 * s, 0.98, z + s * 0.12, 0.26, 0.42, 0.06, 232)
      m.brick(0.86 * s, 1.06, z + s * 0.15, 0.09, 0.24, 0.05, 10)
      const hub = z + s * 0.17
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12
        m.brick(
          -0.3 * s + Math.sin(a) * 0.46,
          1.17 + Math.cos(a) * 0.46,
          hub,
          0.2,
          0.15,
          0.1,
          i % 3 ? 226 : 150,
        )
      }
      m.brick(-0.3 * s, 0.84, hub, 0.09, 0.82, 0.07, 214)
      m.brick(-0.3 * s, 1.2, hub, 0.82, 0.09, 0.07, 214)
      m.brick(-0.3 * s, 1.13, hub + s * 0.04, 0.24, 0.24, 0.09, 250)
    }
  },
  // Tins of paint, two broad and a small one up on top, run down their sides.
  'Color Kitchen'(m) {
    m.brick(0, -0.4, 0, 3.4, 0.5, 1.4, 35, 0.09)
    m.brick(0, 0.1, 0, 3.5, 0.14, 1.5, 52, 0.08)
    const tin = (x: number, y: number, r: number, h: number, sz: number) => {
      turned(
        m,
        x,
        0,
        [
          [y, r, 60],
          [y + 0.1, r - 0.03, 236],
          [y + h * 0.28, r - 0.03, 24],
          [y + h * 0.3, r, 214, Face.foot],
          [y + h * 0.76, r, 24],
          [y + h * 0.78, r - 0.03, 240],
          [y + h - 0.1, r, 70],
          [y + h, r, 226],
          [y + h, r - 0.1, 30],
          [y + h - 0.07, r - 0.1, 236, Face.foot],
        ],
        14,
        sz,
      )
    }
    tin(-0.9, 0.24, 0.84, 1.36, 0.86)
    tin(0.92, 0.24, 0.82, 1.24, 0.88)
    tin(-0.12, 1.6, 0.62, 0.85, 1)
    for (const [x, z, w, h] of [
      [-1.2, 0.68, 0.17, 0.7],
      [-0.86, 0.74, 0.12, 0.42],
      [1.16, 0.7, 0.15, 0.56],
    ])
      for (const s of [-1, 1]) m.brick(x * s, 1.56 - h, z * s, w, h, 0.1, 206, 0.03, Face.foot)
  },
  // Three rolls of paper on end, wrapped in the stage's color.
  'Crown Press'(m) {
    m.brick(0, -0.4, 0, 3.4, 0.5, 1.4, 35, 0.09)
    m.brick(0, 0.1, 0, 3.5, 0.14, 1.5, 52, 0.08)
    for (const [x, h, r] of [
      [-1.16, 2.12, 0.57],
      [0, 2.45, 0.59],
      [1.16, 1.92, 0.57],
    ]) {
      const sz = 1.2
      turned(
        m,
        x,
        0,
        [
          [0.24, r, 236],
          [0.52, r, 60],
          [0.55, r + 0.02, 226, Face.foot],
          [h * 0.62, r + 0.02, 60],
          [h * 0.63, r, 246],
          [h - 0.05, r, 150],
          [h, r - 0.05, 250],
        ],
        12,
        sz,
      )
      // The paper winds round a dark core.
      m.join(round(x, h + 0.004, 0, 0.36, 12, sz), round(x, h + 0.004, 0, 0.31, 12, sz), 120)
      m.face(round(x, h + 0.006, 0, 0.17, 12, sz), 16)
    }
  },
  // A strip of the page folded out into a shelf, with a stripe along its lip.
  'Loose Leaf'(m) {
    m.brick(0, -0.3, 0, 3.5, 2.5, 1.5, 238, 0.05)
    m.brick(0, -0.3, -0.62, 3.52, 2.56, 0.28, 255, 0.05, Face.dye)
    m.brick(0, 2.18, 0.16, 3.36, 0.09, 0.9, 252, 0.05)
    for (const x of [-1.3, -0.65, 0, 0.65, 1.3]) m.brick(x, 2.24, 0.2, 0.4, 0.06, 0.3, 46, 0.03)
  },
  // The top storey of somebody's house, up to its gutters.
  'High Water'(m) {
    m.brick(0, -0.5, 0, 3.24, 1.75, 1.36, 236)
    const gable = (x: number): V[] => [
      [x, 1.15, 0.75],
      [x, 1.15, -0.75],
      [x, 2.45, 0],
    ]
    const l = gable(-1.75),
      r = gable(1.75)
    m.face(r, 226)
    m.face([l[1], l[0], l[2]], 150)
    m.face([l[0], r[0], r[2], l[2]], 220, Face.dye)
    m.face([r[1], l[1], l[2], r[2]], 150, Face.dye)
    // Battens over the slates.
    for (const s of [-1, 1])
      for (let i = 1; i < 4; i++) {
        const t = i / 4
        m.brick(0, 1.15 + 1.3 * t - 0.02, s * 0.75 * (1 - t), 3.54, 0.06, 0.05, 30)
      }
    m.brick(0, 2.36, 0, 3.56, 0.13, 0.13, 24)
    m.brick(1.1, 1.6, -0.32, 0.4, 1.05, 0.2, 96)
    m.brick(1.1, 2.62, -0.32, 0.5, 0.1, 0.26, 30)
    for (const s of [-1, 1])
      for (const x of [-1.05, 0, 1.05]) {
        m.brick(x, 0.28, s * 0.66, 0.5, 0.62, 0.08, 24)
        m.brick(x, 0.34, s * 0.69, 0.36, 0.48, 0.06, 255, 0, Face.crystal)
      }
  },
  // A block of eraser, worn round at the corners, in its paper sleeve.
  'Clean Sheet'(m) {
    m.brick(0, -0.4, 0, 3.5, 2.7, 1.5, 250, 0.16)
    m.brick(-0.5, -0.4, 0, 2.1, 2.74, 1.54, 255, 0.14, Face.dye)
    for (const x of [-1.5, 0.5]) m.brick(x, -0.4, 0, 0.09, 2.78, 1.58, 28, 0.14)
  },
  // A cupboard of soot trays, two of them pulled out and heaped.
  'Lamp House'(m) {
    m.brick(0, -0.4, 0, 3.4, 0.6, 1.4, 35, 0.09)
    m.brick(0, 0.2, 0, 3.3, 2, 1.2, 92, 0.06)
    m.brick(0, 2.2, 0, 3.5, 0.2, 1.5, 206, 0.09)
    m.brick(0, 1.98, 0, 3.4, 0.1, 1.36, 214, 0.06, Face.foot)
    for (let i = 0; i < 6; i++) {
      const x = ((i % 3) - 1) * 1.05
      const y = i < 3 ? 0.36 : 1.14
      for (const s of [-1, 1]) {
        const out = (i * 7 + (s > 0 ? 1 : 0)) % 5 === 0 ? 0.2 : 0.02
        m.brick(x, y, s * (0.58 + out / 2), 0.92, 0.66, 0.1 + out, 170, 0.03)
        m.brick(x, y + 0.26, s * (0.66 + out), 0.3, 0.12, 0.08, 244)
        if (out > 0.1) m.brick(x, y + 0.64, s * (0.6 + out / 2), 0.7, 0.14, 0.2, 10, 0.06)
      }
    }
  },
}
COVERS['Final Proof'] = COVERS['Loose Leaf']

export function chapterCover(stage?: string) {
  const model = stage && COVERS[stage]
  if (!model) return bumper()
  const m = new Sculpt()
  model(m)
  return m.geometry(MOUND)
}

// A prop shows its element in three places, so it reads from above and from
// either side: the surface at its mouth, a band, and a mark on each face.
// Everything else on it is black and white.
const R = VESSEL.w / 2
const VESSELS: Record<string, (m: Sculpt) => void> = {
  // A rain barrel, full to the brim.
  Floodgate(m) {
    turned(m, 0, 0, [
      [0, 0.44, 90],
      [0.14, 0.5, 22],
      [0.24, 0.52, 236],
      [0.5, 0.59, 240, Face.dye],
      [0.86, 0.59, 236],
      [1.1, 0.52, 22],
      [1.21, 0.5, 210],
      [1.33, 0.49, 60],
      [1.33, 0.4, 24],
      [1.24, 0.4, 255, Face.dye],
    ])
  },
  // The head of a street lamp, stood on the sand, with something living in it.
  'Drowned Quarter'(m) {
    turned(
      m,
      0,
      0,
      [
        [0, 0.52, 60],
        [0.1, 0.54, 226],
        [0.2, 0.4, 24],
        [0.28, 0.4, 255, Face.dye],
        [0.86, 0.56, 24],
        [0.92, 0.6, 236],
        [1.0, 0.58, 40],
        [1.2, 0.24, 230],
        [1.24, 0.12, 255, Face.dye],
        [1.35, 0.06, 255, Face.dye],
      ],
      6,
    )
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) * TAU) / 6
      m.join(
        m.ring(Math.sin(a) * 0.41, 0.26, Math.cos(a) * 0.41, 0.09, 0.09),
        m.ring(Math.sin(a) * 0.57, 0.88, Math.cos(a) * 0.57, 0.09, 0.09),
        20,
      )
    }
  },
  // A tall jar with two handles, open at the neck.
  'High Court'(m) {
    turned(
      m,
      0,
      0,
      [
        [0, 0.3, 236],
        [0.1, 0.34, 40],
        [0.16, 0.22, 240],
        [0.42, 0.48, 255, Face.dye],
        [0.78, 0.59, 24],
        [0.84, 0.59, 244],
        [1.02, 0.46, 24],
        [1.06, 0.42, 240],
        [1.2, 0.3, 236],
        [1.3, 0.46, 250],
        [1.35, 0.46, 60],
        [1.35, 0.34, 24],
        [1.26, 0.34, 255, Face.dye],
      ],
      12,
    )
    for (const s of [-1, 1]) {
      m.brick(s * 0.56, 0.9, 0, 0.1, 0.36, 0.14, 236)
      m.brick(s * 0.46, 1.18, 0, 0.3, 0.1, 0.14, 246)
    }
  },
  // A cask bound with iron, sealed at both ends so it can roll.
  'Skittle Alley'(m) {
    turned(m, 0, 0, [
      [0, 0.46, 255, Face.dye],
      [0.03, 0.48, 24],
      [0.13, 0.5, 236],
      [0.36, 0.57, 24],
      [0.44, 0.59, 255, Face.dye],
      [0.91, 0.59, 24],
      [0.99, 0.57, 236],
      [1.22, 0.5, 24],
      [1.32, 0.48, 210],
      [1.35, 0.44, 40],
      [1.35, 0.38, 255, Face.dye],
    ])
    m.face(round(0, 0, 0, 0.46).reverse(), 255, Face.dye)
    m.brick(0, 0.6, 0.55, 0.22, 0.22, 0.1, 30, 0.06)
  },
  // A pump motor: coils between two iron caps, and a terminal on top.
  Spillway(m) {
    m.brick(0, 0, 0, 1.16, 0.18, 1.16, 58, 0.16)
    turned(m, 0, 0, [
      [0.18, 0.54, 214],
      [0.34, 0.54, 30],
      [0.38, 0.44, 255, Face.dye],
      [0.5, 0.44, 24],
      [0.53, 0.49, 24],
      [0.56, 0.44, 255, Face.dye],
      [0.68, 0.44, 24],
      [0.71, 0.49, 24],
      [0.74, 0.44, 255, Face.dye],
      [0.86, 0.44, 30],
      [0.9, 0.54, 226],
      [1.06, 0.54, 180],
      [1.12, 0.4, 44],
      [1.12, 0.2, 238],
      [1.22, 0.2, 238],
      [1.22, 0.27, 255, Face.dye],
      [1.35, 0.2, 255, Face.dye],
    ])
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4 + TAU / 8
      m.brick(Math.sin(a) * 0.5, 0.3, Math.cos(a) * 0.5, 0.11, 0.64, 0.11, 70)
    }
  },
  // A planter with one fat bud, ready to go.
  Glasshouse(m) {
    turned(
      m,
      0,
      0,
      [
        [0, 0.4, 224],
        [0.44, 0.54, 26],
        [0.48, R, 240],
        [0.62, R, 60],
        [0.62, 0.48, 30],
        [0.56, 0.48, 40],
      ],
      8,
    )
    turned(
      m,
      0,
      0,
      [
        [0.52, 0.22, 230, Face.dye],
        [0.8, 0.44, 255, Face.dye],
        [1.06, 0.36, 255, Face.dye],
        [1.35, 0.03, 255, Face.dye],
      ],
      6,
    )
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6
      const at = (r: number, y: number, side = 0): V => [
        Math.sin(a) * r + Math.cos(a) * side,
        y,
        Math.cos(a) * r - Math.sin(a) * side,
      ]
      const leaf = [at(0.2, 0.6), at(0.5, 0.8, 0.22), at(0.76, 0.62), at(0.5, 0.8, -0.22)]
      m.face(leaf, i % 2 ? 255 : 215, Face.dye)
      m.face(leaf.toReversed(), 170, Face.dye)
    }
  },
  // A glue pot on its warmer, with a brush left standing in it.
  Bindery(m) {
    turned(m, 0, 0, [
      [0, 0.58, 50],
      [0.1, 0.58, 214],
      [0.26, 0.5, 30],
      [0.3, 0.54, 240],
      [0.46, 0.6, 255, Face.dye],
      [0.82, 0.6, 24],
      [0.86, 0.58, 236],
      [1.06, 0.52, 40],
      [1.12, 0.56, 220],
      [1.18, 0.56, 60],
      [1.18, 0.46, 30],
      [1.1, 0.46, 255, Face.dye],
    ])
    for (const s of [-1, 1]) m.brick(s * 0.6, 0.72, 0, 0.12, 0.34, 0.2, 60, 0.04)
    m.brick(0.16, 1.08, 0.1, 0.12, 0.27, 0.12, 232, 0.02)
  },
  // A ladle of molten metal on a stand, with a lip to pour from.
  'Type Foundry'(m) {
    m.brick(0, 0, 0, 1.1, 0.12, 1.1, 60, 0.14)
    for (const s of [-1, 1]) {
      m.brick(s * 0.52, 0.12, 0, 0.13, 1.02, 0.3, 76)
      m.brick(s * 0.52, 0.86, 0, 0.18, 0.18, 0.38, 232)
    }
    turned(
      m,
      0,
      0,
      [
        [0.22, 0.26, 70],
        [0.36, 0.42, 200],
        [0.66, 0.48, 24],
        [0.7, 0.5, 255, Face.dye],
        [0.86, 0.5, 24],
        [0.9, 0.48, 226],
        [1.2, 0.5, 60],
        [1.2, 0.4, 30],
        [1.12, 0.4, 255, Face.dye],
      ],
      10,
    )
    m.brick(0, 1.06, 0.5, 0.24, 0.14, 0.2, 238)
    m.brick(0, 1.12, 0.46, 0.13, 0.1, 0.27, 255, 0, Face.dye)
  },
  // A tuning fork, white until an element rings it.
  'Choir Loft'(m) {
    turned(m, 0, 0, [
      [0, 0.56, 60],
      [0.12, 0.56, 226],
      [0.2, 0.44, 40],
      [0.26, 0.15, 90],
      [0.44, 0.15, 90],
    ])
    m.brick(0, 0.44, 0, 0.86, 0.22, 0.34, 255, 0.06, Face.dye)
    for (const s of [-1, 1]) {
      m.brick(s * 0.34, 0.64, 0, 0.2, 0.71, 0.34, 255, 0.05, Face.dye)
      m.brick(s * 0.34, 1.12, 0, 0.23, 0.05, 0.37, 26)
    }
  },
  // A desk inkwell in a brass collar, with its lid tipped back.
  'Counting House'(m) {
    m.brick(0, 0, 0, 1.18, 0.16, 1.18, 60, 0.14)
    turned(
      m,
      0,
      0,
      [
        [0.16, 0.48, 226],
        [0.24, 0.58, 24],
        [0.44, 0.59, 255, Face.dye],
        [0.84, 0.59, 24],
        [0.98, 0.46, 232],
        [1.06, 0.38, 60],
        [1.18, 0.44, 236],
        [1.26, 0.44, 40],
        [1.26, 0.34, 24],
        [1.18, 0.34, 255, Face.dye],
      ],
      8,
    )
    m.brick(0, 1.2, -0.5, 0.62, 0.14, 0.12, 214, 0.03)
    m.brick(0, 0.5, 0.57, 0.3, 0.26, 0.08, 246, 0.05)
  },
  // A stoppered glass jar, showing a deep band of what is in it.
  'Color Kitchen'(m) {
    turned(
      m,
      0,
      0,
      [
        [0, 0.5, 40],
        [0.07, 0.57, 238],
        [0.2, 0.59, 24],
        [0.23, 0.58, 255, Face.dye],
        [0.72, 0.58, 255, Face.dye],
        [0.92, 0.46, 24],
        [0.95, 0.44, 236],
        [1.04, 0.38, 30],
        [1.07, 0.47, 246],
        [1.16, 0.47, 60],
        [1.16, 0.36, 255, Face.dye],
        [1.35, 0.27, 255, Face.dye],
      ],
      12,
    )
    m.brick(0, 0.34, 0.56, 0.5, 0.36, 0.08, 246, 0.05)
    m.brick(0, 0.34, -0.56, 0.5, 0.36, 0.08, 246, 0.05)
  },
  // A drum of printer's ink with a broad label and an open top.
  'Crown Press'(m) {
    turned(
      m,
      0,
      0,
      [
        [0, 0.56, 48],
        [0.08, 0.58, 240],
        [0.3, 0.55, 24],
        [0.34, 0.57, 255, Face.dye],
        [0.94, 0.57, 24],
        [0.98, 0.55, 240],
        [1.2, 0.58, 48],
        [1.3, 0.58, 220],
        [1.3, 0.48, 30],
        [1.2, 0.48, 255, Face.dye],
      ],
      12,
    )
    for (const s of [-1, 1]) m.brick(0, 0.46, s * 0.56, 0.36, 0.36, 0.06, 250, 0.1)
  },
  // An oil can with a spout and a handle.
  'Lamp House'(m) {
    turned(m, 0, 0, [
      [0, 0.5, 60],
      [0.08, 0.53, 236],
      [0.24, 0.53, 24],
      [0.28, 0.55, 255, Face.dye],
      [0.62, 0.55, 24],
      [0.66, 0.53, 236],
      [0.8, 0.5, 206],
      [1.06, 0.22, 24],
      [1.12, 0.24, 255, Face.dye],
      [1.24, 0.2, 255, Face.dye],
    ])
    m.join(m.ring(0.42, 0.6, 0, 0.2, 0.2, 0.04), m.ring(0.66, 1.3, 0, 0.12, 0.12, 0.03), 210)
    for (const [x, y, w, h] of [
      [-0.52, 0.5, 0.2, 0.12],
      [-0.64, 0.5, 0.1, 0.62],
      [-0.4, 1.02, 0.5, 0.12],
    ])
      m.brick(x, y, 0, w, h, 0.16, 40)
  },
}
// An iron brazier on three legs. The oil in it takes the color of its flame.
export function brazier() {
  const m = new Sculpt()
  m.brick(0, 0, 0, 0.9, 0.12, 0.9, 58, 0.24)
  turned(m, 0, 0, [
    [0.12, 0.13, 90],
    [0.6, 0.11, 226],
    [0.66, 0.2, 40],
    [0.72, 0.2, 120],
    [0.86, 0.5, 196],
    [1.12, 0.62, 236],
    [1.25, 0.65, 60],
    [1.25, 0.53, 20],
    [1.14, 0.5, 255, Face.dye],
  ])
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3
    const at = (r: number, y: number): V[] => m.ring(Math.sin(a) * r, y, Math.cos(a) * r, 0.13, 0.13, 0.03)
    m.join(at(0.56, 0), at(0.2, 0.62), 70)
    m.join(at(0.2, 0.62), at(0.58, 1.16), 150)
  }
  return m.geometry()
}
// The drums are all that is left standing by the end.
for (const page of ['Loose Leaf', 'High Water', 'Clean Sheet', 'Final Proof'])
  VESSELS[page] = VESSELS['Crown Press']
export function vessel(stage?: string) {
  const m = new Sculpt()
  const model = (stage && VESSELS[stage]) || VESSELS.Floodgate
  model(m)
  return m.geometry(MOUND)
}

// Where a toppling piece has got to. It turns about its lower edge.
export function tipped(b: Block, side: number, u: number) {
  const a = (Math.PI / 2) * Math.min(1, u) ** 2.4
  const out = (side * b.d * (1 - Math.cos(a))) / 2
  return {
    x: b.x + Math.sin(b.yaw) * out,
    y: (b.d / 2) * Math.sin(a),
    z: b.z + Math.cos(b.yaw) * out,
    turn: a * side,
  }
}
