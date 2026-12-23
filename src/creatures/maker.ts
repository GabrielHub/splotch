// The Maker and its hands. A printer at a bench: long coat, apron, eyeshade
// and a loupe over one eye. Off the page it is a coat and a face behind the
// edge. On the page it has walked out of its gloves, in boots, with its own
// bare hands. `Figure` in src/figures.ts moves them.
import {
  BONE,
  CLOTH,
  CLOTH2,
  CORE,
  CORE2,
  GLOW,
  GLOW2,
  INK,
  RUBBER,
  STEEL,
  VISOR,
  WHITE,
  type Sculpt,
  type Tone,
} from '../sculpt'
import { glyphs } from './parts'

// How far its soles are below its middle, where the edge of the page is.
export const SOLES = 1.62

export function maker(m: Sculpt) {
  // The coat runs down past the edge of the page, so it stands behind the
  // table instead of lying on it.
  m.joint('coat', [0, 0, 0])
  m.turned(
    CLOTH,
    [
      [-0.92, 1.5],
      [-0.4, 1.4],
      [0.1, 1.34],
    ],
    { n: 10, squash: 0.68 },
  )
  m.shell(
    CLOTH2,
    [
      [-0.74, 1.57],
      [-0.36, 1.48],
      [0.1, 1.42],
    ],
    -0.62,
    0.62,
    { n: 3, thick: 0.08, squash: 0.7 },
  )
  // A pocket with a rag in it.
  m.shell(
    [CLOTH2, 0.86],
    [
      [-0.52, 1.58],
      [-0.14, 1.51],
    ],
    -0.34,
    0.34,
    { n: 2, thick: 0.07, squash: 0.71 },
  )
  m.joint('body', [0, 0, 0])
  m.turned(
    CLOTH,
    [
      [0.02, 1.34],
      [0.5, 1.38],
      [0.92, 1.12],
      [1.16, 0.56],
    ],
    { n: 10, squash: 0.68 },
  )
  m.shell(
    CLOTH2,
    [
      [0.04, 1.42],
      [0.5, 1.45],
      [0.82, 1.24],
    ],
    -0.5,
    0.5,
    { n: 3, thick: 0.08, squash: 0.7 },
  )
  m.sign(INK, glyphs.H, { at: [0, 0.56, 1.03], turn: [-0.2, 0, 0], size: 0.4, deep: 0.03 })
  m.both(() => {
    // Straps over the shoulders and big square pads under them.
    m.limb(CLOTH2, [
      [0.62, 0.72, 0.86, 0.09],
      [0.66, 1.02, 0.56, 0.09],
      [0.62, 1.1, 0, 0.08],
    ])
    m.block(CLOTH, [1.22, 0.52, 0], [0.78, 0.56, 0.86], { bevel: 0.24, top: 0.72, turn: [0, 0, -0.32] })
    m.turned(
      STEEL,
      [
        [0, 0.09],
        [0.05, 0.07],
      ],
      { n: 6, at: [0.62, 0.7, 0.93], turn: [1.2, 0, 0] },
    )
  })
  // The apron's strings, loose behind it.
  m.both((s) => {
    m.joint('string' + s, [0.18, 0.08, -1])
    m.limb(
      CLOTH2,
      [
        [0.06, 0.08, -0.98, 0.07],
        [0.42, 0.02, -1.14, 0.09],
        [0.66, -0.5, -1.26, 0.08],
        [0.78, -0.94, -1.24, 0],
      ],
      { flat: 0.45, n: 5 },
    )
  })

  m.at([0, 0.42, 0.04], [0, 0, 0], () => head(m))

  // What is only seen once it is on the page.
  m.both((s) => {
    m.joint('boot' + s, [0.62, -0.7, 0])
    m.limb(CLOTH, [
      [0.6, -0.5, 0, 0.38],
      [0.62, -1.4, 0, 0.32],
    ])
    m.block(BONE, [0.64, -SOLES, 0.14], [0.74, 0.12, 1.12], { bevel: 0.24 })
    m.block(RUBBER, [0.64, -SOLES + 0.11, 0.1], [0.68, 0.4, 0.98], { bevel: 0.26, top: 0.76 })
    m.block(WHITE, [0.64, -SOLES + 0.11, 0.44], [0.58, 0.24, 0.42], { bevel: 0.3, top: 0.8 })
    m.joint('arm' + s, [1.3, 0.78, 0])
    m.limb(CLOTH, [
      [1.24, 0.82, 0, 0.36],
      [1.66, 0.3, 0.02, 0.33],
      [1.76, -0.1, 0.14, 0.34],
    ])
    m.limb(
      [CORE, 0.92],
      [
        [1.755, -0.06, 0.12, 0.4],
        [1.79, -0.26, 0.2, 0.4],
      ],
    )
    m.at([1.8, -0.4, 0.25], [1.25, 0, 0], () => bare(m, CORE), 0.86)
  })
}

function head(m: Sculpt) {
  m.joint('mask', [0, 1.05, 0])
  m.turned(
    CLOTH,
    [
      [1.0, 0.66],
      [1.18, 0.76],
      [1.26, 0.66],
    ],
    { n: 10 },
  )
  // A face of black glass, and nothing printed on it. It is tall, because it
  // is mostly seen from above.
  m.turned(
    VISOR,
    [
      [1.12, 0.5],
      [1.36, 0.86],
      [1.95, 1.02],
      [2.5, 0.88],
    ],
    { n: 10 },
  )
  m.both(() => m.block(STEEL, [0.99, 1.76, -0.02], [0.18, 0.42, 0.42], { bevel: 0.3 }))
  // The loupe is screwed in over one eye.
  m.at([0.36, 1.9, 0.86], [Math.PI / 2, 0, -0.3], () => {
    m.turned(
      STEEL,
      [
        [-0.04, 0.46],
        [0.16, 0.46],
        [0.21, 0.39],
      ],
      { n: 10 },
    )
    m.turned(
      VISOR,
      [
        [0.1, 0.35],
        [0.22, 0.35],
      ],
      { n: 10 },
    )
  })
  m.joint('wink', [-0.4, 1.9, 0.92])
  m.sign(GLOW, glyphs.bar, { at: [-0.4, 1.9, 0.93], turn: [0, -0.36, 0], size: 0.54 })
  const inLoupe = { at: [0.43, 1.9, 1.08], turn: [0, 0.3, 0], deep: 0.03 } as const
  m.joint('jaw', [0.43, 1.9, 1.08])
  m.sign(GLOW, glyphs.dot, { ...inLoupe, size: 0.5 })
  m.joint('glare', [0.43, 1.9, 1.08])
  m.sign(GLOW, glyphs.slash, { ...inLoupe, size: 0.62 })
  m.joint('hurt', [0.43, 1.9, 1.08])
  m.sign(GLOW, glyphs.cross, { ...inLoupe, size: 0.54 })

  m.joint('crown', [0, 2.46, 0])
  m.turned(
    INK,
    [
      [2.42, 0.98],
      [2.6, 0.98],
    ],
    { n: 10 },
  )
  m.turned(
    CORE,
    [
      [2.58, 0.9],
      [2.78, 0.82],
      [2.9, 0.46],
    ],
    { n: 10 },
  )
  // The pencil over its ear.
  m.at([-1.1, 2.4, 0.1], [-1.32, 0.16, 0], () => {
    m.turned(
      GLOW2,
      [
        [-0.8, 0.1],
        [0.5, 0.1],
      ],
      { n: 6 },
    )
    m.turned(
      BONE,
      [
        [0.5, 0.1],
        [0.76, 0],
      ],
      { n: 6 },
    )
    m.turned(
      INK,
      [
        [-0.94, 0.11],
        [-0.8, 0.11],
      ],
      { n: 6 },
    )
  })
  // The eyeshade. It tips up when it looks for you and comes down over the
  // eyes when it has had enough.
  m.joint('lid', [0, 2.5, 0.5])
  m.shell(
    CORE2,
    [
      [2.78, 1.34, 0.06],
      [2.5, 0.96, 0],
    ],
    -1.15,
    1.15,
    { n: 5, thick: 0.09 },
  )
}

// A closed hand for the end of an arm.
function bare(m: Sculpt, paint: Tone) {
  m.block(paint, [0, -0.24, 0], [0.86, 0.5, 0.7], { bevel: 0.26, top: 0.86 })
  for (let i = 0; i < 3; i++)
    m.block(paint, [(i - 1) * 0.29, -0.26, 0.42], [0.27, 0.36, 0.42], { bevel: 0.3, turn: [0.5, 0, 0] })
  m.block(paint, [-0.46, -0.24, 0.3], [0.26, 0.28, 0.5], { bevel: 0.32, turn: [0.4, 0.5, 0] })
}

// What is stamped on the back of each glove, one unit across.
const marks = {
  tide: [
    [0, 0.56],
    [0.3, 0.06],
    [0.34, -0.2],
    [0.18, -0.44],
    [-0.18, -0.44],
    [-0.34, -0.2],
    [-0.3, 0.06],
  ],
  ember: [
    [-0.04, 0.58],
    [0.14, 0.22],
    [0.26, 0.34],
    [0.4, -0.12],
    [0.22, -0.46],
    [-0.22, -0.46],
    [-0.4, -0.12],
    [-0.24, 0.16],
  ],
  spark: [
    [0.14, 0.58],
    [-0.36, -0.06],
    [-0.06, -0.06],
    [-0.16, -0.56],
    [0.36, 0.12],
    [0.06, 0.12],
  ],
  root: [
    [0.42, 0.46],
    [0.4, -0.04],
    [0.1, -0.32],
    [-0.2, -0.3],
    [-0.4, -0.5],
    [-0.46, -0.42],
    [-0.28, -0.2],
    [-0.3, 0.12],
    [-0.02, 0.4],
  ],
} as Record<string, [number, number][]>
export type Mark = 'tide' | 'ember' | 'spark' | 'root'

// Three thick fingers and a thumb, palm down, with a sleeve that runs back off
// the page. The palm is 1.2 across and the fingers reach 1.7 forward.
export const hand = (mark?: Mark) => (m: Sculpt) => {
  m.joint('body', [0, 0.18, -0.35])
  m.block(CORE, [0, 0.02, -0.06], [1.24, 0.46, 1.04], { bevel: 0.24, top: 0.84 })
  // Knuckles, each one flat facet to catch the light.
  for (let i = 0; i < 3; i++)
    m.block(CORE, [(i - 1) * 0.37, 0.22, 0.3], [0.32, 0.26, 0.34], { bevel: 0.3, top: 0.7 })
  if (mark) {
    m.at([0, 0.475, -0.14], [-Math.PI / 2, 0, 0], () => {
      m.sign(INK, glyphs.dot, { size: 0.72, deep: 0.035 })
      m.sign(GLOW, marks[mark], { at: [0, 0, 0.03], size: 0.52, deep: 0.03 })
    })
  }
  // A turned-back cuff.
  m.at([0, 0.25, -0.48], [-Math.PI / 2, 0, 0], () =>
    m.turned(
      BONE,
      [
        [-0.06, 0.52],
        [0.3, 0.56],
        [0.36, 0.48],
      ],
      { n: 8, squash: 0.62 },
    ),
  )
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.4,
      z = 0.4 + (i === 1 ? 0.06 : 0),
      l = i === 1 ? 0.62 : 0.54
    m.joint('finger' + i, [x, 0.22, z])
    m.block(CORE, [x, 0.04, z + l / 2 - 0.04], [0.37, 0.36, l + 0.08], { bevel: 0.3, top: 0.86 })
    m.joint('tip' + i, [x, 0.22, z + l])
    m.block(CORE, [x, 0.05, z + l * 1.5 - 0.06], [0.35, 0.33, l + 0.04], { bevel: 0.26, top: 0.82 })
  }
  m.joint('thumb', [0.52, 0.2, -0.16])
  m.block(CORE, [0.72, 0.03, 0.06], [0.36, 0.35, 0.62], { bevel: 0.3, top: 0.86, turn: [0, 0.62, 0] })
  m.block(CORE, [0.94, 0.03, 0.42], [0.33, 0.32, 0.5], { bevel: 0.26, top: 0.84, turn: [0, 0.22, 0] })
  // The arm is one unit long and cut at the origin, so stretching it to the
  // rim in the pose never moves the end that meets the wrist.
  m.joint('arm', [0, 0, 0])
  m.limb(
    CLOTH,
    [
      [0, 0, 0, 0.3],
      [0.03, 0.12, 0, 0.32],
      [-0.03, 0.5, 0, 0.36],
      [0, 1, 0, 0.44],
    ],
    { roll: 0, n: 7 },
  )
}
