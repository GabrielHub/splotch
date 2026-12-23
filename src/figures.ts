// Carved bodies that do not walk on the guardians' frame: the serpent and
// its stretches of body, the Hellbox, the Maker and the Maker's hands, and the
// Drip. Each has a sculpt and a pose. Forward is +Z at rest.
import { Color, Quaternion, Vector3, type Material } from 'three'
import { Carving, eye, fang, fangs, ink, iron, light, scale, shell, white } from './beasts'
import { Carved, ease, type Entrance, type Inks } from './carved'
import type { Pose } from './hero'
import type { Actor } from './model'
import { DOWN, DRAG, HOVER, PINNED, REACH, handIndex, stateOf } from './systems/bosses/maker'
import { BEAT, OPEN, PLAYING } from './systems/bosses/staff'
import { BELLOWS, BRISTLE, BURST, FLAT as SPENT, GULP, RISE } from './systems/bosses/bellows'
import { AIM as BOWLING, BOWLED, FLAT, KINGPIN, SET, dyeOf, dyes } from './systems/bosses/kingpin'
import {
  AIM as PAWING,
  CHARGE as RUNNING,
  LEAP as BOUNDING,
  OVER,
  PIGGY,
  SNEEZE,
  SNUFFLE,
} from './systems/bosses/piggy'
import { BEACHED, CHARGE } from './systems/bosses/undertow'
import { veiled } from './veil'

const sides = [-1, 1]
export type FigureKind =
  | 'undertow'
  | 'coil'
  | 'hellbox'
  | 'maker'
  | 'tidehand'
  | 'emberhand'
  | 'sparkhand'
  | 'roothand'
  | 'drip'
  | 'hush'
  | 'tidenote'
  | 'embernote'
  | 'sparknote'
  | 'rootnote'
  | 'kingpin'
  | 'pin'
  | 'inkball'
  | 'piggy'
  | 'magpie'
  | 'bellows'
const inks: Record<FigureKind, Inks> = {
  undertow: [0x2f6bff, 0x1d1b4d, 0x7dfff0],
  coil: [0x2f6bff, 0x1d1b4d, 0xff5fd2],
  hellbox: [0x858a9c, 0x3b3446, 0xff8a2b],
  maker: [0xf4ecdd, 0x241d33, 0xffd23e],
  tidehand: [0x1fb4f0, 0x241d33, 0xa8f3ff],
  emberhand: [0xff5a2a, 0x241d33, 0xffd08a],
  sparkhand: [0xffd21f, 0x241d33, 0xfff7b0],
  roothand: [0x54c93a, 0x241d33, 0xd8ff9a],
  drip: [0x3fb7ea, 0x2a3f8f, 0xfaffff],
  hush: [0x3a3566, 0x17122a, 0xfff0c2],
  tidenote: [0x1fb4f0, 0x241d33, 0xa8f3ff],
  embernote: [0xff5a2a, 0x241d33, 0xffd08a],
  sparknote: [0xffd21f, 0x241d33, 0xfff7b0],
  rootnote: [0x54c93a, 0x241d33, 0xd8ff9a],
  kingpin: [0xfff1d6, 0xff3148, 0xffd23e],
  pin: [0xfff1d6, 0xff3148, 0xffffff],
  inkball: [0x3b3350, 0x1c1728, 0x8a7ca8],
  piggy: [0xffb3c1, 0xd96a8a, 0xffcf5a],
  magpie: [0x2b2547, 0xf6f1e8, 0xffcf5a],
  bellows: [0xf58fb4, 0x7d3f78, 0xfff3d2],
}
export const isFigure = (kind: string): kind is FigureKind => kind in inks

// A moray's head: a long crowned snout over a hinged jaw full of teeth.
function undertow(m: Carving) {
  m.joint('body', [0, 0.62, -0.3])
  m.gem(scale, 0, 0.62, -0.35, 0.56, 0.52, 0.66, 10)
  m.gem(shell, 0, 0.78, -0.35, 0.5, 0.44, 0.58, 8)
  m.joint('mask', [0, 0.7, -0.05])
  m.gem(shell, 0, 0.86, 0.3, 0.52, 0.37, 0.62, 8)
  m.gem(scale, 0, 0.72, 0.62, 0.42, 0.22, 0.5, 8)
  m.gem(ink, 0, 0.58, 0.55, 0.4, 0.12, 0.52, 8)
  m.blade(shell, [0, 0.98, 1.12], [0.3, 1, 0.55], [0, 1.42, 0.05], [-0.3, 1, 0.55])
  fangs(m, 0.62, 1.02, 0.36, 9, 0.24, -1)
  for (const s of sides) {
    eye(m, s, 0.36, 0.98, 0.52, 0.2, 0.42)
    eye(m, s, 0.44, 0.82, 0.3, 0.09, 0.3)
    m.gem(light, s * 0.15, 0.9, 1.04, 0.05, 0.035, 0.05, 6)
    m.horn(iron, [s * 0.34, 1.08, 0.1, 0.13], [s * 0.6, 1.42, -0.28, 0.08], [s * 0.7, 1.68, -0.72, 0])
  }
  m.joint('jaw', [0, 0.46, -0.05])
  m.gem(scale, 0, 0.34, 0.45, 0.4, 0.16, 0.6, 8)
  m.gem(light, 0, 0.44, 0.5, 0.22, 0.05, 0.4, 6)
  fangs(m, 0.42, 0.98, 0.32, 8, 0.2, 1)
  for (const s of sides) {
    // Torn gill fins, the ragged edge of a sheet that never dried.
    m.joint('fin' + s, [s * 0.42, 0.66, -0.2])
    for (let i = 0; i < 4; i++) {
      const y = 1.16 - i * 0.24,
        z = -0.42 - i * 0.05
      m.blade(
        i % 2 ? shell : light,
        [s * 0.36, 0.72 - i * 0.08, -0.08],
        [s * (0.95 - i * 0.06), y + 0.16, z + 0.1],
        [s * (1.28 - i * 0.12), y, z - 0.42],
        [s * 0.7, y - 0.18, z],
      )
    }
  }
}

// One stretch of its body. The tail's stinger only opens on the last one.
function coil(m: Carving) {
  m.joint('body', [0, 0.5, 0])
  m.gem(scale, 0, 0.46, 0, 0.5, 0.44, 0.62, 10)
  m.gem(shell, 0, 0.62, 0.05, 0.47, 0.37, 0.44, 8)
  m.gem(iron, 0, 0.6, 0.3, 0.52, 0.42, 0.1, 10)
  m.blade(shell, [0, 0.84, 0.42], [0.13, 0.96, 0], [0, 1.4, -0.42], [-0.13, 0.96, 0])
  for (const s of sides)
    m.blade(iron, [s * 0.4, 0.66, 0.32], [s * 0.86, 0.5, -0.12], [s * 0.72, 0.2, -0.5], [s * 0.4, 0.34, -0.1])
  m.joint('tail', [0, 0.52, -0.42])
  m.gem(light, 0, 0.56, -0.62, 0.42, 0.4, 0.34, 9)
  m.gem(white, 0, 0.66, -0.86, 0.14, 0.12, 0.1, 6)
  for (const s of sides) {
    m.blade(shell, [0, 0.56, -0.8], [s * 0.42, 1, -1.05], [s * 0.66, 1.2, -1.72], [s * 0.2, 0.62, -1.3])
    m.blade(scale, [0, 0.5, -0.8], [s * 0.5, 0.42, -1.1], [s * 0.72, 0.3, -1.66], [s * 0.2, 0.4, -1.26])
  }
}

// The bin broken type is thrown in to be melted: an iron crate with a
// furnace for a face, walking on stacks of type and heaped with letters.
function hellbox(m: Carving) {
  m.joint('body', [0, 1.05, 0])
  m.block(shell, [0, 1.1, 0], [1.9, 1.02, 1.42])
  // Riveted straps hold it shut at the rim, the foot and the corners.
  for (const y of [0.64, 1.56]) m.block(iron, [0, y, 0], [2.06, 0.2, 1.58])
  for (const x of sides)
    for (const z of sides) {
      m.block(iron, [x * 0.92, 1.1, z * 0.68], [0.24, 1.06, 0.24])
      for (const y of [0.86, 1.34]) m.gem(fang, x * 0.92, y, z * 0.82, 0.05, 0.05, 0.05, 6)
    }
  // Seams that fill with light as the metal heats.
  const seam = (z: number, ...at: [number, number, number][]) =>
    m.horn(light, ...at.map(([x, y, r]): [number, number, number, number] => [x, y, z, r]))
  seam(0.72, [-0.8, 1.44, 0.03], [-0.62, 1.2, 0.05], [-0.74, 0.98, 0.04], [-0.6, 0.76, 0])
  seam(0.72, [0.8, 0.76, 0.05], [0.64, 1, 0.05], [0.76, 1.22, 0.035], [0.66, 1.42, 0])
  seam(-0.72, [-0.5, 1.44, 0.05], [-0.2, 1.1, 0.06], [-0.4, 0.8, 0])
  seam(-0.72, [0.7, 0.76, 0.05], [0.3, 1.12, 0.06], [0.52, 1.42, 0])
  for (const s of sides)
    m.horn(light, [s * 0.96, 0.76, 0.3, 0.06], [s * 0.96, 1.1, -0.02, 0.06], [s * 0.96, 1.42, 0.2, 0])
  m.joint('mask', [0, 1.12, 0.72])
  for (const s of sides) {
    m.gem(iron, s * 0.42, 1.28, 0.74, 0.25, 0.2, 0.08, 8)
    m.gem(ink, s * 0.42, 1.28, 0.8, 0.19, 0.145, 0.06, 8)
    m.gem(light, s * 0.4, 1.26, 0.85, 0.12, 0.085, 0.05, 6)
    m.blade(iron, [s * 0.1, 1.32, 0.9], [s * 0.62, 1.58, 0.86], [s * 0.72, 1.46, 0.84], [s * 0.14, 1.2, 0.9])
  }
  // The furnace door is a grate, and the bars are its teeth.
  m.block(iron, [0, 0.88, 0.76], [1.06, 0.42, 0.12])
  m.block(ink, [0, 0.88, 0.82], [0.92, 0.3, 0.06])
  m.block(light, [0, 0.86, 0.835], [0.84, 0.2, 0.05])
  for (let i = 0; i < 6; i++) m.block(iron, [-0.375 + i * 0.15, 0.88, 0.88], [0.055, 0.32, 0.06])
  // The heap. It shifts and rattles over the rim.
  m.joint('jaw', [0, 1.6, 0])
  m.gem(light, 0, 1.6, 0, 0.84, 0.16, 0.6, 10)
  const heap: [string, number, number, number, number, number, number][] = [
    ['E', -0.56, 1.86, 0.24, 0.62, 0.3, 0.24],
    ['H', 0.1, 1.9, 0.34, 0.6, -0.14, -0.16],
    ['T', 0.66, 1.84, 0.12, 0.58, -0.5, -0.38],
    ['L', -0.3, 2.04, -0.22, 0.72, 0.5, -0.3],
    ['U', 0.4, 2.16, -0.2, 0.76, -0.28, 0.22],
    ['F', -0.76, 1.8, -0.3, 0.54, 0.9, 0.5],
    ['E', 0.02, 2.48, -0.1, 0.56, 0.16, 0.42],
  ]
  for (const [letter, x, y, z, size, yaw, roll] of heap)
    m.block(shell, [x, y, z], [size * 0.86, size, size * 0.8], yaw, roll, letter, 0.62)
  // Four legs, each a short stack of type standing on its printing face.
  for (const sx of sides)
    for (const sz of sides) {
      m.joint('leg' + sx + ':' + sz, [sx * 0.72, 0.62, sz * 0.5])
      const x = sx * 0.88,
        z = sz * 0.66
      m.block(iron, [x, 0.56, z], [0.34, 0.26, 0.34], 0.1 * sx)
      m.block(shell, [x + sx * 0.07, 0.34, z + sz * 0.05], [0.44, 0.24, 0.44], -0.16 * sx)
      m.block(scale, [x + sx * 0.1, 0.12, z + sz * 0.08], [0.6, 0.24, 0.6], 0.12 * sx, 0, sx > 0 ? 'H' : 'T')
    }
}

// Whoever runs the press. A hood of wet black, a crown of type and a blank
// sheet for a face with one wide eye behind a loupe.
function maker(m: Carving) {
  m.joint('body', [0, 0.4, 0])
  m.gem(scale, 0, 0.35, -0.3, 1.5, 0.75, 0.7, 10)
  m.gem(ink, 0, 0.1, -0.2, 1.7, 0.6, 0.6, 10)
  for (const s of sides) {
    m.horn(scale, [s * 0.8, 0.7, -0.3, 0.5], [s * 1.5, 0.45, -0.25, 0.42], [s * 2.1, -0.3, -0.1, 0.3])
    for (let i = 0; i < 4; i++)
      m.blade(
        i % 2 ? scale : iron,
        [s * (0.3 + i * 0.3), 0.92 - i * 0.12, 0.1],
        [s * (0.62 + i * 0.32), 0.86 - i * 0.14, 0.16],
        [s * (0.7 + i * 0.34), 0.1 - i * 0.12, 0.32],
        [s * (0.34 + i * 0.3), 0.2 - i * 0.12, 0.34],
      )
  }
  m.joint('mask', [0, 1.15, 0])
  m.gem(scale, 0, 1.55, -0.2, 0.86, 0.92, 0.62, 12)
  m.gem(ink, 0, 1.5, 0.16, 0.72, 0.78, 0.34, 12)
  m.gem(shell, 0, 1.48, 0.32, 0.6, 0.68, 0.26, 12)
  for (let i = 0; i < 3; i++) {
    // Faint setting lines. The page was wiped, not clean.
    m.gem(9, -0.16 + i * 0.06, 1.02 + i * 0.07, 0.565, 0.2 - i * 0.03, 0.012, 0.02, 4)
  }
  m.gem(ink, 0, 1.56, 0.5, 0.35, 0.33, 0.12, 14)
  m.gem(white, 0, 1.56, 0.56, 0.29, 0.27, 0.09, 14)
  m.gem(iron, 0.4, 1.9, 0.5, 0.06, 0.2, 0.05, 6, -0.6)
  m.joint('jaw', [0, 1.56, 0.62])
  m.gem(light, 0, 1.56, 0.62, 0.19, 0.19, 0.07, 12)
  m.gem(ink, 0, 1.56, 0.68, 0.085, 0.12, 0.05, 8)
  m.joint('lid', [0, 1.84, 0.5])
  m.gem(scale, 0, 1.84, 0.56, 0.38, 0.12, 0.17, 8)
  m.joint('crown', [0, 2.2, -0.1])
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 3) * 1.15
    const x = 0.7 * Math.sin(a),
      z = 0.42 * Math.cos(a) - 0.2
    const h = 0.42 + 0.16 * ((i * 5) % 3)
    m.horn(iron, [x, 2.12, z, 0.13], [x * 1.12, 2.2 + h, z, 0.13])
    m.gem(light, x * 1.12, 2.22 + h, z, 0.115, 0.06, 0.115, 4, 0.78)
  }
}

// A left or right hand, gloved in one element, with a sleeve that runs back
// off the page. Palm down at rest, fingers toward the court.
function hand(m: Carving) {
  m.joint('body', [0, 0.18, -0.35])
  m.gem(shell, 0, 0.24, -0.02, 0.58, 0.22, 0.56, 10)
  m.gem(ink, 0, 0.08, 0, 0.52, 0.12, 0.5, 10)
  // The rune printed on the back of the glove.
  m.gem(ink, 0, 0.44, -0.04, 0.27, 0.05, 0.27, 8)
  m.gem(light, 0, 0.48, -0.04, 0.2, 0.05, 0.2, 8)
  for (const s of sides) m.gem(scale, s * 0.36, 0.36, 0.3, 0.13, 0.1, 0.14, 6)
  m.gem(iron, 0, 0.26, -0.56, 0.46, 0.3, 0.14, 10)
  m.gem(light, 0, 0.26, -0.68, 0.41, 0.27, 0.06, 10)
  for (let i = 0; i < 4; i++) {
    const x = -0.42 + i * 0.28,
      z = 0.42 - 0.07 * Math.abs(i - 1.4),
      l = [0.5, 0.62, 0.64, 0.52][i]
    m.joint('finger' + i, [x, 0.22, z])
    m.horn(
      shell,
      [x, 0.22, z - 0.05, 0.13],
      [x * 1.12, 0.3, z + l * 0.55, 0.125],
      [x * 1.16, 0.26, z + l, 0.115],
    )
    m.joint('tip' + i, [x * 1.16, 0.26, z + l])
    m.horn(
      shell,
      [x * 1.16, 0.26, z + l - 0.03, 0.12],
      [x * 1.2, 0.2, z + l * 1.5, 0.11],
      [x * 1.22, 0.1, z + l * 1.85, 0.075],
    )
    m.horn(fang, [x * 1.21, 0.18, z + l * 1.66, 0.07], [x * 1.24, 0.04, z + l * 2.15, 0])
  }
  m.joint('thumb', [0.48, 0.2, -0.12])
  m.horn(
    shell,
    [0.44, 0.2, -0.14, 0.16],
    [0.86, 0.26, 0.1, 0.14],
    [1.02, 0.18, 0.44, 0.11],
    [1.02, 0.06, 0.62, 0.05],
  )
  // The arm is one unit long and carved at the origin, so stretching it to
  // the rim in the pose never moves the end that meets the wrist.
  m.joint('arm', [0, 0, 0])
  m.horn(scale, [0, 0, 0, 0.2], [0.04, 0.12, 0, 0.24], [-0.04, 0.5, 0, 0.28], [0, 1, 0, 0.36])
  for (let i = 0; i < 5; i++)
    m.lathe(
      iron,
      [
        [0.1 + i * 0.17, 0.24 + i * 0.02],
        [0.115 + i * 0.17, 0.28 + i * 0.02],
        [0.14 + i * 0.17, 0.25 + i * 0.02],
      ],
      8,
    )
}

// A bead of wet ink too heavy to hold its shape.
function drip(m: Carving) {
  m.joint('body', [0, 0, 0])
  m.lathe(shell, [
    [0, 0.42],
    [0.12, 0.66],
    [0.42, 0.72],
    [0.78, 0.58],
    [1.06, 0.36],
    [1.3, 0.16],
    [1.56, 0],
  ])
  m.gem(scale, 0, 0.14, 0, 0.6, 0.1, 0.6, 10)
  for (const [x, y, z, r] of [
    [-0.34, 0.86, 0.36, 0.1],
    [0.42, 0.5, 0.46, 0.08],
    [0.2, 1.08, 0.22, 0.06],
  ] as const)
    m.gem(white, x, y, z, r, r * 1.3, 0.06, 6)
  for (const s of sides) {
    m.gem(ink, s * 0.24, 0.72, 0.56, 0.13, 0.17, 0.08, 7)
    m.gem(light, s * 0.24, 0.73, 0.62, 0.075, 0.1, 0.05, 6)
    m.joint('arm' + s, [s * 0.58, 0.55, 0.1])
    m.horn(
      shell,
      [s * 0.52, 0.55, 0.1, 0.15],
      [s * 0.86, 0.42, 0.24, 0.15],
      [s * 0.95, 0.2, 0.42, 0.19],
      [s * 0.94, 0.06, 0.5, 0.05],
    )
  }
  m.gem(ink, 0, 0.45, 0.66, 0.2, 0.07, 0.06, 7)
}

// A choirmaster with no mouth. Its head is a fermata, the mark that tells a
// player to stop and hold: an arc over a single dot, which is its eye. Organ
// pipes stand on its back, a long finger is laid where lips would be and the
// other hand keeps the baton.
function hush(m: Carving) {
  m.joint('body', [0, 0.3, 0])
  m.lathe(
    shell,
    [
      [0, 0.52],
      [0.06, 0.92],
      [0.35, 0.8],
      [0.8, 0.6],
      [1.15, 0.52],
      [1.42, 0.46],
      [1.56, 0.24],
      [1.6, 0],
    ],
    12,
  )
  for (let i = 0; i < 12; i++) {
    // Pleats of the robe, cut to ragged points at the hem.
    const a = (i * Math.PI) / 6
    const s = Math.sin(a),
      c = Math.cos(a)
    m.blade(
      i % 2 ? scale : shell,
      [s * 0.5, 1.3, c * 0.5],
      [s * 0.86 + c * 0.16, 0.36, c * 0.86 - s * 0.16],
      [s * 1.02, -0.3 - 0.12 * (i % 3), c * 1.02],
      [s * 0.86 - c * 0.16, 0.36, c * 0.86 + s * 0.16],
    )
  }
  m.gem(white, 0, 1.44, 0.3, 0.34, 0.09, 0.2, 8)
  m.blade(white, [-0.16, 1.42, 0.48], [0.16, 1.42, 0.48], [0.1, 0.72, 0.68], [-0.1, 0.72, 0.68])
  // The pipes, tallest at the outside like wings.
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1
    const n = i % 3
    m.joint('pipe' + i, [side * (0.28 + n * 0.26), 1.0, -0.5])
    const x = side * (0.28 + n * 0.28),
      top = 2.1 + n * 0.42
    m.horn(iron, [x, 0.75, -0.46, 0.09], [x, 0.95, -0.5, 0.135], [x * 1.12, top, -0.62, 0.135])
    m.gem(ink, x * 1.12, top + 0.01, -0.62, 0.11, 0.05, 0.11, 7)
    m.gem(ink, x, 1.12, -0.38, 0.075, 0.06, 0.03, 4)
    m.gem(light, x * 1.06, top - 0.24, -0.47, 0.05, 0.13, 0.03, 4)
  }
  m.joint('mask', [0, 1.6, 0.05])
  m.gem(scale, 0, 1.98, -0.06, 0.44, 0.5, 0.34, 12)
  m.gem(white, 0, 1.94, 0.12, 0.36, 0.43, 0.26, 12)
  // The arc of the fermata, over the dot.
  const arc = Array.from({ length: 9 }, (_, i): [number, number, number, number] => {
    const a = (Math.PI * i) / 8
    return [-0.74 * Math.cos(a), 2.12 + 0.66 * Math.sin(a), 0.16, 0.035 + 0.1 * Math.sin(a)]
  })
  m.horn(ink, ...arc)
  m.joint('jaw', [0, 2.06, 0.36])
  m.gem(ink, 0, 2.06, 0.36, 0.16, 0.16, 0.07, 12)
  m.gem(light, 0, 2.06, 0.41, 0.1, 0.1, 0.05, 10)
  const arm = (s: number) => {
    m.horn(shell, [s * 0.4, 1.34, 0.04, 0.17], [s * 0.82, 1.02, 0.24, 0.15], [s * 0.72, 1.12, 0.56, 0.17])
    m.gem(white, s * 0.7, 1.16, 0.64, 0.12, 0.12, 0.12, 7)
  }
  // One finger up, where lips would be.
  m.joint('shush', [0.4, 1.34, 0.04])
  m.horn(shell, [0.4, 1.34, 0.04, 0.17], [0.72, 1.12, 0.34, 0.15], [0.3, 1.36, 0.56, 0.15])
  m.gem(white, 0.2, 1.46, 0.6, 0.13, 0.11, 0.11, 7)
  m.horn(white, [0.12, 1.5, 0.6, 0.055], [0.04, 1.68, 0.56, 0.05], [0.01, 1.88, 0.5, 0.03])
  m.joint('baton', [-0.4, 1.34, 0.04])
  arm(-1)
  m.horn(fang, [-0.7, 1.16, 0.68, 0.045], [-0.86, 1.7, 1.02, 0.03], [-1, 2.2, 1.32, 0])
  m.gem(light, -1, 2.18, 1.31, 0.06, 0.06, 0.06, 6)
}

// A note as tall as a person, cut from the color Hush took.
function quaver(m: Carving) {
  m.joint('body', [0, 0.9, 0])
  m.gem(ink, -0.05, 0.9, -0.03, 0.6, 0.45, 0.26, 12, 0.35)
  m.gem(shell, -0.05, 0.9, 0.05, 0.52, 0.37, 0.26, 12, 0.35)
  m.gem(light, -0.16, 0.98, 0.3, 0.2, 0.1, 0.05, 8, 0.35)
  m.horn(shell, [0.44, 0.98, 0, 0.09], [0.46, 1.7, 0, 0.08], [0.47, 2.5, 0, 0.09])
  m.blade(shell, [0.44, 2.54, 0], [1.02, 2.0, 0.02], [0.96, 1.36, 0], [0.44, 2.02, 0])
  m.blade(shell, [0.44, 2.02, 0], [0.96, 1.36, 0], [1.02, 2.0, -0.02], [0.44, 2.54, 0])
}

// The outline every pin shares, as [height, radius].
const turned = (h: number, w: number): [number, number][] =>
  (
    [
      [0, 0.3],
      [0.04, 0.36],
      [0.2, 0.47],
      [0.36, 0.52],
      [0.5, 0.47],
      [0.64, 0.33],
      [0.74, 0.25],
      [0.8, 0.245],
      [0.88, 0.3],
      [0.95, 0.27],
      [0.99, 0.15],
      [1, 0],
    ] as [number, number][]
  ).map(([y, r]) => [y * h, r * w])
// A painted band laid just over the neck.
const collar = (m: Carving, h: number, w: number, at: number, r: number, slot = scale) =>
  m.lathe(slot, [
    [at * h - 0.045 * h * 0.5, r * w],
    [at * h - 0.03 * h * 0.5, r * w + 0.025],
    [at * h + 0.03 * h * 0.5, r * w + 0.025],
    [at * h + 0.045 * h * 0.5, r * w],
  ])

function pin(m: Carving) {
  m.joint('body', [0, 0, 0])
  m.lathe(shell, turned(1.9, 0.98))
  collar(m, 1.9, 0.98, 0.69, 0.3)
  collar(m, 1.9, 0.98, 0.77, 0.25)
  m.lathe(iron, [
    [0, 0.34],
    [0.07, 0.38],
    [0.12, 0.37],
  ])
}

// The biggest pin in the house, crowned, with the scowl of a sore loser.
function kingpin(m: Carving) {
  m.joint('body', [0, 0, 0])
  m.lathe(shell, turned(2.25, 1.32), 18)
  collar(m, 2.25, 1.32, 0.67, 0.31)
  collar(m, 2.25, 1.32, 0.735, 0.255)
  m.lathe(iron, [
    [0, 0.44],
    [0.09, 0.52],
    [0.15, 0.5],
  ])
  // Chips from every ball that ever caught it.
  for (const [a, y, r, s] of [
    [1.2, 0.6, 0.63, 0.11],
    [-1.5, 0.95, 0.66, 0.09],
    [2.7, 0.8, 0.68, 0.13],
    [-0.75, 0.32, 0.6, 0.08],
  ] as const)
    m.gem(ink, r * Math.sin(a), y, r * Math.cos(a), s, s * 0.7, s * 0.5, 5, a)
  m.joint('mask', [0, 0.95, 0.5])
  for (const s of sides) {
    m.gem(ink, s * 0.24, 1.08, 0.56, 0.2, 0.17, 0.1, 9, s * 0.2)
    m.gem(white, s * 0.24, 1.07, 0.62, 0.155, 0.12, 0.07, 9, s * 0.2)
    m.gem(ink, s * 0.2, 1.05, 0.68, 0.065, 0.075, 0.04, 7)
    m.blade(ink, [s * 0.04, 1.12, 0.7], [s * 0.5, 1.4, 0.52], [s * 0.54, 1.26, 0.52], [s * 0.08, 1.02, 0.74])
  }
  m.joint('jaw', [0, 0.72, 0.6])
  m.gem(ink, 0, 0.7, 0.6, 0.3, 0.13, 0.1, 10)
  for (let i = 0; i < 5; i++) m.gem(fang, -0.2 + i * 0.1, 0.72, 0.68, 0.045, 0.07, 0.03, 4, 0.78)
  m.joint('crown', [0, 2.12, 0])
  m.lathe(light, [
    [2.06, 0.34],
    [2.08, 0.42],
    [2.24, 0.42],
    [2.25, 0.36],
  ])
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    const x = 0.39 * Math.sin(a),
      z = 0.39 * Math.cos(a)
    m.horn(light, [x, 2.2, z, 0.12], [x * 1.16, 2.42, z * 1.16, 0.07], [x * 1.24, 2.58, z * 1.24, 0])
    m.gem(scale, x * 1.09, 2.17, z * 1.09, 0.06, 0.06, 0.05, 6)
  }
  for (const s of sides) {
    m.joint('arm' + s, [s * 0.62, 1, 0.05])
    m.horn(ink, [s * 0.6, 1, 0.05, 0.08], [s * 0.88, 0.94, 0.12, 0.075], [s * 1.04, 0.72, 0.28, 0.08])
    m.gem(scale, s * 1.08, 0.62, 0.34, 0.2, 0.2, 0.2, 9)
    for (let i = 0; i < 3; i++)
      m.horn(
        scale,
        [s * (1 + 0.09 * i), 0.62, 0.46, 0.075],
        [s * (1 + 0.1 * i), 0.55, 0.62, 0.07],
        [s * (0.99 + 0.1 * i), 0.44, 0.62, 0.05],
      )
  }
}

// A printer's ink ball: black hide over wool, a painted stripe and a spot, so
// that its spin can be read from across the court.
function inkball(m: Carving) {
  const c = 0.53,
    r = 0.53
  m.joint('body', [0, c, 0])
  const rings = Array.from({ length: 13 }, (_, i): [number, number] => {
    const a = -Math.PI / 2 + (i * Math.PI) / 12
    return [c + r * Math.sin(a), r * Math.cos(a)]
  })
  m.lathe(shell, rings, 20)
  m.lathe(
    light,
    [
      [c - 0.15, 0.511],
      [c - 0.14, 0.53],
      [c, 0.55],
      [c + 0.14, 0.53],
      [c + 0.15, 0.511],
    ],
    20,
  )
  for (const s of sides) {
    m.gem(white, 0, c, s * 0.5, 0.2, 0.2, 0.065, 14)
    m.gem(ink, 0, c, s * 0.525, 0.085, 0.12, 0.06, 7)
  }
  m.lathe(scale, [
    [c + 0.49, 0.2],
    [c + 0.545, 0.17],
    [c + 0.55, 0],
  ])
}

// A china bank. It was dropped once, a long time ago, and somebody small
// glued it together again and painted a flower over the join.
const LEGS = [
  [-1, 1],
  [1, 1],
  [-1, -1],
  [1, -1],
] as const
function piggy(m: Carving) {
  m.joint('body', [0, 0.82, 0])
  m.loaf(
    shell,
    [
      [-0.96, 0.86, 0.02, 0.02],
      [-0.94, 0.86, 0.26, 0.24],
      [-0.85, 0.855, 0.45, 0.41],
      [-0.7, 0.85, 0.59, 0.53],
      [-0.5, 0.84, 0.69, 0.62],
      [-0.25, 0.83, 0.75, 0.67],
      [0, 0.83, 0.76, 0.68],
      [0.25, 0.83, 0.72, 0.65],
      [0.45, 0.845, 0.63, 0.57],
      [0.66, 0.86, 0.44, 0.42],
    ],
    26,
  )
  // The slot, in a gold plate worn bright at the edges.
  m.block(light, [0, 1.49, -0.16], [0.34, 0.08, 0.84])
  m.block(ink, [0, 1.52, -0.16], [0.13, 0.08, 0.64])
  // The mend: gold in the crack, all down one side.
  const crack: [number, number, number][] = [
    [0.36, 1.42, -0.02],
    [0.55, 1.29, 0.1],
    [0.62, 1.2, -0.1],
    [0.73, 1.0, 0.02],
    [0.75, 0.86, -0.16],
    [0.72, 0.66, -0.04],
  ]
  for (let i = 1; i < crack.length; i++) m.horn(light, [...crack[i - 1], 0.026], [...crack[i], 0.022])
  m.horn(light, [0.62, 1.2, -0.1, 0.022], [0.62, 1.17, -0.32, 0])
  // Flowers painted by hand along the other flank, the biggest over the join.
  for (const [y, z, r] of [
    [0.98, -0.12, 0.13],
    [0.74, 0.22, 0.085],
    [0.72, -0.46, 0.085],
  ]) {
    // How far out the glaze is at this height and depth.
    const x = -0.76 * Math.sqrt(Math.max(0, 1 - ((y - 0.83) / 0.68) ** 2 - (z / 1.02) ** 2)) - 0.005
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5
      m.gem(white, x, y + r * Math.cos(a), z + r * Math.sin(a), 0.035, r * 0.66, r * 0.66, 8)
    }
    m.gem(light, x - 0.025, y, z, 0.035, r * 0.46, r * 0.46, 8)
    m.horn(
      scale,
      [x, y - r * 1.5, z, 0.022],
      [x + 0.03, y - r * 2.6, z + r * 0.7, 0.03],
      [x + 0.06, y - r * 3.2, z + r, 0],
    )
  }
  // The raised seam where the head was joined on.
  m.loaf(
    scale,
    [
      [0.5, 0.85, 0.585, 0.53],
      [0.52, 0.85, 0.62, 0.565],
      [0.56, 0.855, 0.6, 0.55],
      [0.58, 0.855, 0.52, 0.48],
    ],
    26,
  )
  m.horn(scale, [0, 0.98, -0.93, 0.055], [0.12, 1.08, -1.05, 0.05], [0.02, 1.19, -1.1, 0.045])
  m.horn(scale, [0.02, 1.19, -1.1, 0.045], [-0.1, 1.09, -1.13, 0.04], [0, 1.01, -1.2, 0])
  // The cork it is emptied by, if anyone ever had.
  m.lathe(
    iron,
    [
      [0.1, 0.02],
      [0.1, 0.17],
      [0.2, 0.2],
    ],
    10,
    0,
    -0.1,
  )
  m.joint('mask', [0, 0.88, 0.5])
  m.loaf(
    shell,
    [
      [0.4, 0.9, 0.5, 0.46],
      [0.66, 0.92, 0.47, 0.43],
      [0.84, 0.91, 0.34, 0.31],
      [0.88, 0.9, 0.2, 0.18],
    ],
    14,
  )
  for (const s of sides) {
    m.gem(white, s * 0.25, 1.1, 0.8, 0.135, 0.15, 0.08, 10, s * -0.1)
    m.gem(ink, s * 0.215, 1.1, 0.87, 0.07, 0.085, 0.035, 8)
    // Brows that come down hard over the nose.
    m.blade(ink, [s * 0.06, 1.19, 0.87], [s * 0.4, 1.37, 0.72], [s * 0.42, 1.29, 0.74], [s * 0.08, 1.12, 0.9])
    m.gem(scale, s * 0.36, 0.84, 0.74, 0.1, 0.06, 0.05, 8, s * 0.3)
  }
  for (const s of sides) {
    m.joint('ear' + s, [s * 0.3, 1.28, 0.52])
    m.blade(shell, [s * 0.14, 1.27, 0.56], [s * 0.26, 1.62, 0.5], [s * 0.5, 1.6, 0.62], [s * 0.46, 1.2, 0.54])
    m.blade(
      scale,
      [s * 0.22, 1.32, 0.62],
      [s * 0.29, 1.54, 0.57],
      [s * 0.44, 1.53, 0.66],
      [s * 0.4, 1.28, 0.6],
    )
  }
  // Tusks, capped in gold. It was a friendlier pig before it was mended.
  for (const s of sides) {
    m.horn(fang, [s * 0.23, 0.74, 0.8, 0.075], [s * 0.36, 0.72, 0.98, 0.07], [s * 0.41, 0.84, 1.1, 0.05])
    m.horn(light, [s * 0.4, 0.82, 1.09, 0.058], [s * 0.41, 0.93, 1.13, 0.04], [s * 0.39, 1.03, 1.12, 0])
  }
  m.joint('snout', [0, 0.86, 0.84])
  m.loaf(
    scale,
    [
      [0.8, 0.86, 0.22, 0.18],
      [1.04, 0.86, 0.24, 0.2],
      [1.1, 0.86, 0.21, 0.17],
      [1.1, 0.86, 0.01, 0.01],
    ],
    12,
  )
  for (const s of sides) m.gem(ink, s * 0.088, 0.87, 1.1, 0.048, 0.075, 0.03, 8)
  for (const [x, z] of LEGS) {
    m.joint('leg' + x + ':' + z, [x * 0.4, 0.42, z * 0.42])
    m.lathe(
      shell,
      [
        [0.12, 0.17],
        [0.24, 0.18],
        [0.4, 0.23],
        [0.7, 0.3],
      ],
      12,
      x * 0.4,
      z * 0.42,
    )
    m.lathe(
      scale,
      [
        [0, 0.02],
        [0, 0.2],
        [0.12, 0.21],
        [0.15, 0.1],
      ],
      12,
      x * 0.4,
      z * 0.42,
    )
    // The cleft of the hoof.
    m.gem(ink, x * 0.4, 0.07, z * 0.42 + 0.2, 0.022, 0.08, 0.02, 4)
  }
}

// It takes what shines and doesn't know what it is for.
function magpie(m: Carving) {
  m.joint('body', [0, 0.72, 0])
  m.loaf(
    shell,
    [
      [-0.52, 0.72, 0.03, 0.03],
      [-0.4, 0.71, 0.17, 0.14],
      [-0.1, 0.72, 0.28, 0.25],
      [0.2, 0.78, 0.26, 0.25],
      [0.38, 0.88, 0.14, 0.14],
    ],
    10,
  )
  m.gem(scale, 0, 0.66, 0.08, 0.3, 0.23, 0.32, 10)
  for (const s of sides) m.gem(scale, s * 0.2, 0.82, 0.12, 0.13, 0.1, 0.24, 8)
  // Head up, beak out.
  m.gem(shell, 0, 1.02, 0.36, 0.2, 0.19, 0.21, 9)
  m.horn(iron, [0, 1.01, 0.5, 0.085], [0, 0.98, 0.72, 0.05], [0, 0.93, 0.86, 0])
  for (const s of sides) {
    m.gem(white, s * 0.13, 1.08, 0.47, 0.062, 0.07, 0.045, 8, s * 0.4)
    m.gem(ink, s * 0.14, 1.08, 0.51, 0.03, 0.038, 0.025, 6)
    m.horn(iron, [s * 0.1, 0.5, 0, 0.03], [s * 0.11, 0.26, -0.06, 0.025], [s * 0.11, 0.2, 0.12, 0])
  }
  // The long tail, in steps.
  m.joint('tail', [0, 0.72, -0.4])
  for (const [x, l] of [
    [0, 1.42],
    [-0.09, 1.2],
    [0.09, 1.2],
    [-0.17, 0.96],
    [0.17, 0.96],
  ])
    m.blade(
      x ? shell : iron,
      [x - 0.06, 0.74, -0.38],
      [x + 0.06, 0.74, -0.38],
      [x * 1.5 + 0.07, 0.68, -l],
      [x * 1.5 - 0.07, 0.68, -l],
    )
  for (const s of sides) {
    m.joint('wing' + s, [s * 0.2, 0.84, 0.06])
    m.blade(
      shell,
      [s * 0.18, 0.86, 0.26],
      [s * 0.7, 0.9, 0.3],
      [s * 0.78, 0.88, -0.1],
      [s * 0.18, 0.82, -0.24],
    )
    m.blade(
      scale,
      [s * 0.62, 0.91, 0.28],
      [s * 1.12, 0.94, 0.1],
      [s * 1.16, 0.9, -0.16],
      [s * 0.7, 0.89, -0.16],
    )
    for (let i = 0; i < 3; i++)
      m.blade(
        shell,
        [s * (0.74 + i * 0.17), 0.91, -0.08],
        [s * (0.88 + i * 0.17), 0.92, -0.06],
        [s * (0.94 + i * 0.19), 0.87, -0.44 + i * 0.05],
        [s * (0.82 + i * 0.19), 0.87, -0.46 + i * 0.05],
      )
  }
  // What it is carrying off.
  m.joint('coin', [0, 0.92, 0.82])
  m.gem(light, 0, 0.84, 0.84, 0.17, 0.17, 0.04, 12)
}

// A pufferfish. Every part hangs off the skin of one ball, so that filling
// the ball carries its face and fins out with it. See `puffer`.
const BALL = 0.62
function bellows(m: Carving) {
  m.joint('body', [0, 0, 0])
  // Cream below, then the band where the two colors meet, then the back.
  const ring = (i: number): [number, number] => {
    const a = -Math.PI / 2 + (i * Math.PI) / 14
    return [BALL * Math.sin(a), BALL * Math.cos(a)]
  }
  const rings = Array.from({ length: 15 }, (_, i) => ring(i))
  m.lathe(white, rings.slice(0, 7), 22)
  m.lathe(shell, rings.slice(6), 22)
  // Blotches down its back, biggest at the top.
  for (let i = 0; i < 15; i++) {
    const y = 0.93 - i * 0.055,
      a = i * 2.4 + 0.5
    const r = Math.sqrt(1 - y * y)
    if (r * Math.cos(a) > 0.62) continue
    const s = 0.13 - i * 0.004
    m.gem(scale, 0.575 * r * Math.sin(a), 0.575 * y, 0.575 * r * Math.cos(a), s, s, s, 7)
  }
  // Quills, out along every bearing but its face. They pull in when it empties.
  m.joint('quills', [0, 0, 0])
  for (let i = 0; i < 62; i++) {
    const y = 1 - (2 * (i + 0.5)) / 62,
      a = i * 2.39996
    const r = Math.sqrt(1 - y * y)
    const x = r * Math.sin(a),
      z = r * Math.cos(a)
    if (z > 0.5 && Math.abs(x) < 0.75 && Math.abs(y) < 0.62) continue
    const at = (d: number, w: number): [number, number, number, number] => [x * d, y * d, z * d, w]
    m.horn(fang, at(0.5, 0.062), at(0.74, 0.038), at(0.97, 0))
  }
  for (const s of sides) {
    m.joint('eye' + s, [s * 0.33, 0.2, 0.46])
    m.gem(ink, s * 0.33, 0.2, 0.46, 0.21, 0.215, 0.13, 12)
    m.gem(white, s * 0.33, 0.2, 0.52, 0.175, 0.18, 0.13, 12)
    m.gem(ink, s * 0.31, 0.21, 0.62, 0.095, 0.11, 0.06, 10)
    m.gem(light, s * 0.27, 0.27, 0.665, 0.035, 0.035, 0.02, 6)
    // A heavy lid, hinged at the top of the eye.
    m.joint('lid' + s, [s * 0.33, 0.38, 0.44])
    m.gem(scale, s * 0.33, 0.385, 0.47, 0.215, 0.05, 0.16, 9, -s * 0.2)
    m.joint('fin' + s, [s * 0.58, -0.06, 0.08])
    m.blade(
      light,
      [s * 0.54, 0.05, 0.1],
      [s * 0.86, 0.17, 0.02],
      [s * 1, 0, -0.06],
      [s * 0.88, -0.2, -0.04],
      [s * 0.54, -0.14, 0.08],
    )
    for (const y of [0.09, -0.02, -0.12])
      m.horn(
        scale,
        [s * 0.56, y * 0.5 - 0.03, 0.11, 0.022],
        [s * 0.86, y, 0.05, 0.012],
        [s * 0.94, y * 1.1, 0.02, 0],
      )
  }
  // Fat lips round a small beak.
  m.joint('jaw', [0, -0.12, 0.58])
  m.gem(scale, 0, -0.12, 0.58, 0.2, 0.155, 0.12, 12)
  m.gem(ink, 0, -0.12, 0.65, 0.135, 0.095, 0.07, 12)
  for (const s of sides) {
    m.gem(fang, s * 0.042, -0.055, 0.7, 0.04, 0.045, 0.03, 4, Math.PI / 4)
    m.gem(fang, s * 0.042, -0.18, 0.7, 0.036, 0.034, 0.03, 4, Math.PI / 4)
  }
  m.joint('tail', [0, 0.02, -0.6])
  m.horn(shell, [0, 0.02, -0.48, 0.2], [0, 0.02, -0.72, 0.12], [0, 0.03, -0.86, 0.08])
  for (const s of sides)
    m.blade(
      light,
      [0, 0.03 + s * 0.02, -0.8],
      [0.02, s * 0.14, -0.98],
      [0, s * 0.34, -1.24],
      [-0.02, s * 0.05, -1.14],
    )
  m.joint('back', [0, 0.56, -0.2])
  m.blade(light, [-0.02, 0.54, -0.06], [0.02, 0.8, -0.26], [0, 0.78, -0.46], [0, 0.5, -0.34])
}

const moulds: Record<FigureKind, (m: Carving) => void> = {
  undertow,
  coil,
  hellbox,
  maker,
  tidehand: hand,
  emberhand: hand,
  sparkhand: hand,
  roothand: hand,
  drip,
  hush,
  tidenote: quaver,
  embernote: quaver,
  sparknote: quaver,
  rootnote: quaver,
  kingpin,
  pin,
  inkball,
  piggy,
  magpie,
  bellows,
}
// The four hands share one carving, as the four notes do, and differ only in ink.
const carvings = new Map<(m: Carving) => void, ReturnType<Carving['finish']>>()
function art(kind: FigureKind) {
  const mould = moulds[kind]
  let model = carvings.get(mould)
  if (!model) {
    const m = new Carving()
    mould(m)
    carvings.set(mould, (model = m.finish()))
  }
  return model
}

const HOT = new Color()
const turn = new Quaternion(),
  spindle = new Vector3()
const TILT = new Quaternion()
const wrist = new Vector3(),
  shoulder = new Vector3()

export class Figure extends Carved {
  readonly kind: FigureKind
  private gauge = 0
  private grip = 0
  private squash = 0
  private skid = 0
  private tilt = 0
  private acted = -1
  private spinning = 0
  private readonly spin = new Quaternion()
  constructor(kind: FigureKind) {
    super(inks[kind], art(kind))
    this.kind = kind
    if (handIndex(kind) >= 0) veiled(this.art.material)
    this.animate(0)
  }
  standOut() {
    super.standOut()
    if (handIndex(this.kind) >= 0) veiled(this.contour!.material as Material)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, entry?: Entrance, owner?: Actor) {
    const t = (this.clock += dt)
    this.attackTime += dt
    const fx = this.art.effects
    const hit = pose.hit ?? 0
    const fall = this.dead >= 0 ? ease((this.dead += dt) / 1.45) : 0
    fx.hitFlash.value = Math.max(this.flash.update(dt, hit), entry?.land ? entry.land * 0.3 : 0)
    fx.shock.value = Math.min(1, Math.max(0, (this.shockTime -= dt)) * 8)
    fx.scorch.value = Math.max(pose.heat ?? 0, fx.scorch.value - dt * 1.15)
    fx.heat.value = pose.heat ?? 0
    this.gauge += ((pose.gauge ?? 0) - this.gauge) * (1 - Math.exp(-9 * dt))
    for (const key in this.bone) {
      const b = this.bone[key]
      b.position.fromArray(this.pivots[key])
      b.rotation.set(0, 0, 0)
      b.scale.setScalar(1)
    }
    const lamp = fx.palette.value[light]
    lamp.set(inks[this.kind][2])
    switch (this.kind) {
      case 'undertow':
        this.serpent(t, pose, actor, entry)
        break
      case 'coil':
        this.stretch(t, pose, actor)
        break
      case 'hellbox':
        this.crate(dt, t, pose, actor, entry)
        break
      case 'maker':
        this.face(t, pose, actor, entry)
        break
      case 'hush':
        this.choirmaster(dt, t, pose, actor)
        break
      case 'tidenote':
      case 'embernote':
      case 'sparknote':
      case 'rootnote':
        this.skin.position.y = 0.25 + 0.14 * Math.sin(t * 2.6)
        this.skin.rotation.z = 0.12 * Math.sin(t * 1.9)
        break
      case 'kingpin':
        this.king(dt, t, pose, actor, entry)
        break
      case 'bellows':
        this.puffer(dt, t, pose, actor, entry)
        break
      case 'pin':
        this.skittle(t, pose, actor)
        break
      case 'inkball':
        this.tumble(dt, pose, actor)
        break
      case 'piggy':
        this.bank(dt, t, pose, actor, entry)
        break
      case 'magpie':
        this.thief(t, pose, actor)
        break
      case 'drip':
        this.drop(t, pose, actor)
        break
      default:
        this.glove(dt, t, pose, actor, owner)
    }
    lamp.multiplyScalar(1 - fall)
    this.sink(fall, this.kind === 'drip' ? 0 : 0.62)
  }
  private serpent(t: number, pose: Pose, actor?: Actor, entry?: Entrance) {
    const { mask, jaw, body } = this.bone
    const u = actor?.undertow
    const open = u?.state === BEACHED
    const gape = pose.menu
      ? 0.62
      : entry
        ? Math.sin(Math.PI * entry.leap)
        : u?.state === CHARGE || u?.state === 1
          ? 0.8
          : open
            ? 0.35
            : 0.14
    const lift = pose.menu ? 0 : 0.1 * Math.sin(t * 2.6)
    body.rotation.z = open ? 0.75 : 0.1 * Math.sin(t * 2.1)
    mask.rotation.x = -0.5 * gape + lift * 0.4
    mask.rotation.z = body.rotation.z
    mask.position.y += lift - (open ? 0.22 : 0)
    jaw.rotation.x = 0.62 * gape
    jaw.rotation.z = body.rotation.z
    jaw.position.y += lift - (open ? 0.22 : 0)
    // Rearing up out of the water leads with the snout.
    this.skin.rotation.x = entry ? -0.9 * Math.cos(Math.PI * entry.leap) * (1 - entry.leap) : 0
    for (const s of sides) {
      const fin = this.bone['fin' + s]
      fin.rotation.z = s * (0.18 * Math.sin(t * 5 + s) + gape * 0.4 - (open ? 0.7 : 0))
      fin.position.y += lift
    }
  }
  private stretch(t: number, pose: Pose, actor?: Actor) {
    // Each stretch rolls a little out of step with the one in front.
    const phase = actor ? Number(actor.id.slice(4)) * 0.9 : 0
    const { body, tail } = this.bone
    const sway = 0.13 * Math.sin(t * 3.2 - phase)
    body.rotation.z = sway
    body.position.y += 0.05 * Math.sin(t * 3.2 - phase)
    const last = this.gauge
    tail.scale.setScalar(Math.max(0.001, last * (1 + 0.1 * Math.sin(t * 9))))
    tail.rotation.y = 0.34 * Math.sin(t * 5)
    tail.position.y += 0.05 * Math.sin(t * 3.2 - phase)
    this.art.effects.power.value = last * (0.2 + 0.14 * Math.sin(t * 9)) + (pose.hit ?? 0) * 0.2
    this.art.effects.pigment.value.set(0xff5fd2)
  }
  private crate(dt: number, t: number, pose: Pose, actor?: Actor, entry?: Entrance) {
    const k = actor?.hellbox
    const heat = pose.menu ? 0.7 : (k?.heat ?? 0)
    const open = (k?.open ?? 0) > 0
    const fx = this.art.effects
    const { body, mask, jaw } = this.bone
    // Dull lead, then cherry, then nearly white. Quenched it goes pale.
    const lead = fx.palette.value[shell].set(inks.hellbox[0])
    if (open) lead.set(0xb4c4d8)
    else lead.lerp(HOT.set(heat < 0.75 ? 0xd8330f : 0xff5a12), heat)
    fx.palette.value[fang].set(0xf1ead9).lerp(HOT.set(0xffe27a), open ? 0 : heat)
    fx.palette.value[light].set(open ? 0x6ff0ff : 0x5a2c1c).lerp(HOT.set(0xfff0b8), open ? 0 : heat)
    fx.power.value = heat > 0.75 ? 0.24 + 0.14 * Math.sin(t * 9) : 0
    fx.pigment.value.set(0xff7a1c)
    // It crouches before it leaves and folds up in the air.
    const air = entry ? 1 - entry.leap : actor ? Math.min(1, Math.max(0, actor.y) / 3) : 0
    const crouch = k?.leap && air < 0.05 ? 1 : 0
    const jolt = Math.max(0, 1 - this.attackTime / 0.6)
    this.squash +=
      (crouch * 0.24 - air * 0.12 + (entry?.land ?? 0) * 0.3 - this.squash) * (1 - Math.exp(-14 * dt))
    this.skin.scale.set(1 + this.squash * 0.4, 1 - this.squash, 1 + this.squash * 0.4)
    const tilt = open ? 0.26 : 0.03 * Math.sin(t * 2.2)
    for (const b of [body, mask, jaw]) b.rotation.z = tilt
    // The load keeps moving after the crate stops.
    const loose = jolt * jolt
    jaw.position.y += loose * 0.5 * Math.abs(Math.sin(this.attackTime * 13)) + air * 0.22
    jaw.rotation.z = tilt * 1.6 + (loose * 0.2 + heat * 0.02) * Math.sin(t * 31)
    jaw.rotation.x = air * 0.12 + (open ? 0.2 : 0)
    for (const sx of sides)
      for (const sz of sides) {
        const leg = this.bone['leg' + sx + ':' + sz]
        leg.rotation.z = sx * (air * 0.75 - crouch * 0.2 - (open ? 0.45 : 0))
        leg.rotation.x = -sz * air * 0.5
      }
  }
  private choirmaster(dt: number, t: number, pose: Pose, actor?: Actor) {
    const h = actor?.hush
    const open = h?.state === OPEN ? 1 : 0
    const playing = h?.state === PLAYING ? 1 : 0
    const { body, mask, jaw, shush, baton } = this.bone
    this.squash += (open - this.squash) * (1 - Math.exp(-9 * dt))
    const low = this.squash
    // It floats until the silence breaks, and beats time with its baton.
    const beat = h ? (h.song / BEAT) * Math.PI : t * 3
    const bob = playing ? 0.07 * Math.abs(Math.sin(beat)) : 0.08 * Math.sin(t * 1.7)
    this.skin.position.y = pose.menu ? 0 : (0.42 + bob) * (1 - low) - 0.12 * low
    this.skin.rotation.x = 0.36 * low
    body.rotation.y = 0.07 * Math.sin(t * 1.1)
    mask.rotation.z = jaw.rotation.z = 0.1 * Math.sin(t * 1.3) + 0.24 * low
    mask.position.y -= 0.1 * low
    jaw.position.y -= 0.1 * low
    // The dot of the fermata is its eye. It pinches shut when it is hurt.
    jaw.scale.set(1, Math.max(0.12, 1 - 0.75 * (pose.hit ?? 0)) * (1 + 0.5 * low), 1)
    // While it writes the finger stays up. Broken open, both hands cover its ears.
    shush.rotation.z = low * 1.05
    shush.rotation.x = -low * 0.7
    baton.rotation.x = playing ? -0.55 + 0.6 * Math.abs(Math.sin(beat)) : -0.1 + 0.1 * Math.sin(t * 2)
    baton.rotation.z = -low * 0.8 + playing * 0.25 * Math.sin(beat)
    // Its pipes tremble with every part that comes back.
    const loud = (h?.voices ?? 0) * 0.012 + low * 0.03
    for (let i = 0; i < 6; i++) this.bone['pipe' + i].rotation.z = loud * Math.sin(t * (19 + i * 3) + i)
    this.art.effects.power.value = low * (0.12 + 0.1 * Math.sin(t * 11))
    this.art.effects.pigment.value.set(0xfff0c2)
  }
  private face(t: number, pose: Pose, actor?: Actor, entry?: Entrance) {
    const m = actor?.maker
    const lean = m?.lean ? 1 : 0
    const { mask, jaw, lid, crown } = this.bone
    this.squash += (lean - this.squash) * 0.06
    const nod = 0.03 * Math.sin(t * 1.3)
    // Leaning in, it lifts its face to the light, and to the camera above.
    this.skin.rotation.x = pose.menu ? 0 : 0.26 - this.squash * 0.7
    for (const b of [mask, crown]) b.rotation.x = nod
    // The eye tracks slowly along the court and widens when it is hurt.
    const look = pose.menu ? 0.1 : 0.11 * Math.sin(t * 0.7)
    jaw.position.x += look
    jaw.position.y -= 0.05
    jaw.scale.setScalar(1 - 0.3 * lean + 0.1 * Math.sin(t * 2) + (pose.hit ?? 0) * 0.3)
    const blink = Math.max(0, Math.sin(t * 0.9) - 0.985) * 60
    const shut = entry ? 1 - entry.leap : 0
    lid.position.y -= Math.min(0.42, 0.3 * blink + 0.42 * shut) - lean * 0.12
    crown.position.y += 0.04 * Math.sin(t * 2.4)
  }
  private glove(dt: number, t: number, pose: Pose, actor?: Actor, owner?: Actor) {
    const i = actor ? handIndex(actor.kind) : 1
    const state = owner?.maker ? stateOf(owner as never, i) : 0
    const fill = actor?.prop?.fill ?? 0
    // Curled while it waits, spread wide over its mark, flat once it lands.
    const goal = pose.menu ? 0.2 : [0.62, 0.12, 0, 0.3, 0.05, 0.42][state]
    this.grip += (goal - this.grip) * (1 - Math.exp(-(state === DOWN ? 26 : 7) * dt))
    const fight = state === PINNED ? 1 : 0
    const spread = state === HOVER || state === DOWN ? 0.16 : state === REACH || state === DRAG ? 0.02 : 0.07
    for (let j = 0; j < 4; j++) {
      const wave =
        state === 0 ? 0.13 * Math.sin(t * 2.4 - j * 0.7 + i) : fight * 0.2 * Math.sin(t * 13 + j * 1.9)
      const curl = this.grip * 1.15 + wave
      const finger = this.bone['finger' + j],
        tip = this.bone['tip' + j]
      finger.rotation.set(curl, (j - 1.5) * spread, 0)
      // The tip rides the end of its finger. The skeleton is flat.
      const p = this.pivots['tip' + j],
        q = this.pivots['finger' + j]
      tip.position
        .set(p[0] - q[0], p[1] - q[1], p[2] - q[2])
        .applyQuaternion(finger.quaternion)
        .add(finger.position)
      tip.rotation.set(curl * 2.1, (j - 1.5) * spread, 0)
    }
    const thumb = this.bone.thumb
    thumb.rotation.y = -this.grip * 0.7 + spread
    // Dragging, it stands on its edge and leads with the palm.
    const edge = state === REACH || state === DRAG ? 1 : 0
    const way = actor && actor.x > 0 ? 1 : -1
    this.skin.rotation.z += (edge * way * (state === DRAG ? 0.35 : 0.8) - this.skin.rotation.z) * 0.2
    this.skin.rotation.x += ((state === HOVER ? -0.28 : 0) - this.skin.rotation.x) * 0.15
    this.skin.position.y = fight * 0.05 * Math.abs(Math.sin(t * 17))
    // The sleeve runs back over the north rim to a shoulder off the page.
    const root = this.root
    const s = root.scale.x || 1
    wrist.set(0, 0.26, -0.7)
    shoulder.set(
      ((actor ? (i - 1.5) * 3.4 : 0) - root.position.x) / s,
      (4 - root.position.y) / s,
      (-25 - root.position.z) / s,
    )
    if (!actor || pose.menu) shoulder.set(0, 0.8, -3)
    // The arm hangs from the hand's own tilt, so undo it. Otherwise a hand
    // on its edge rolls the far end of the sleeve through the floor.
    else shoulder.sub(this.skin.position).applyQuaternion(TILT.copy(this.skin.quaternion).invert())
    this.aim(this.bone.arm, wrist, shoulder)
    const fx = this.art.effects
    fx.power.value = state === PINNED ? 0.12 : fill * 0.35
    fx.pigment.value.set(0xffffff)
    fx.palette.value[shell].set(inks[this.kind][0])
    if (fight) fx.palette.value[shell].lerp(HOT.set(0x6f6680), 0.62)
  }
  // It rocks like a pin that has just been brushed, and goes over like one.
  private king(dt: number, t: number, pose: Pose, actor?: Actor, entry?: Entrance) {
    const k = actor?.kingpin
    const flat = k?.state === FLAT
    // Its time on the floor is the time to hit it, so no blast may hide it and
    // no soot may cover its face.
    this.bare(flat)
    if (flat) this.clean(0.25)
    this.grip += ((flat ? 1 : 0) - this.grip) * (1 - Math.exp(-(flat ? 9 : 5) * dt))
    const aim = k?.state === BOWLING ? 1 : 0
    this.gauge = pose.hit ?? 0
    const nervous = k && !flat && k.state !== SET ? (6 - k.pins) / 6 : 0
    const sway =
      (0.035 + 0.05 * nervous) * Math.sin(t * (2 + 3 * nervous)) + 0.16 * this.gauge * Math.sin(t * 24)
    const hop = entry?.land ?? 0
    const over = this.grip
    // Everything rides on one body, so tip the skin about its base.
    this.skin.rotation.set(-1.42 * over, 0, sway * (1 - over) + 0.12 * over * Math.sin(t * 7))
    this.skin.position.y = 0.58 * over
    // The actor lies at its middle, the carving pivots at its feet.
    this.skin.position.z = (KINGPIN.waist / (this.root.scale.x || 1)) * over
    this.skin.scale.set(1 + 0.2 * hop, 1 - 0.24 * hop, 1 + 0.2 * hop)
    const { jaw, crown } = this.bone
    jaw.scale.y = 1 + 0.5 * Math.max(aim, over) + 0.12 * Math.sin(t * 9) * aim
    crown.position.y += 0.1 * this.gauge + 0.06 * hop
    crown.rotation.z = 0.12 * Math.sin(t * 2.2) + 0.4 * over
    for (const s of sides) {
      const arm = this.bone['arm' + s]
      // It points at the ball it has picked, and flails on its back.
      arm.rotation.x = -(s > 0 ? 1.5 : 0.35) * aim * (1 - over) - over * (1.6 + 0.5 * Math.sin(t * 11 + s))
      arm.rotation.z = s * (0.12 * Math.sin(t * 2.6 + s) + 0.5 * over)
      if (pose.menu) arm.rotation.x = s > 0 ? -1.2 : -0.2
    }
    this.art.effects.power.value = k?.fury ? 0.12 + 0.08 * Math.sin(t * 6) : 0
    this.art.effects.pigment.value.set(0xff3148)
  }
  // It never bends, being china. It hops, tips and rings, and its legs do the rest.
  private bank(dt: number, t: number, pose: Pose, actor?: Actor, entry?: Entrance) {
    const k = actor?.piggy
    const state = k?.state ?? -1
    const over = state === OVER ? 1 : 0
    this.bare(!!over)
    if (over) this.clean(0.25)
    const ease = (rate: number) => 1 - Math.exp(-rate * dt)
    // A round thing going over swings past where it will lie, and back.
    const h = Math.min(dt, 0.033)
    this.tilt += ((over - this.grip) * (over ? 120 : 70) - this.tilt * (over ? 8 : 13)) * h
    this.grip += this.tilt * h
    // What it has just stopped doing still shows: a skid, or the weight of a landing.
    if (state !== this.acted) {
      if (this.acted === RUNNING) this.skid = 1
      if (this.acted === BOUNDING) this.gauge = 1
      this.acted = state
    }
    this.skid *= Math.exp(-4.5 * dt)
    this.gauge *= Math.exp(-6 * dt)
    const settle = this.gauge * Math.cos((1 - this.gauge) * 9)
    const fill = k?.fill ?? 0
    // How far its head is down: to charge, or to a coin on the floor.
    const low = state === PAWING ? 0.75 : state === RUNNING ? 1 : state === SNUFFLE ? 0.55 : 0
    this.squash += (low - this.squash) * ease(9)
    const draw = state === SNUFFLE ? 1 : 0
    const wind = state === SNEEZE ? Math.min(1, 1 - k!.clock / PIGGY.sneeze.seconds) : 0
    const air =
      state === BOUNDING
        ? Math.min(1, Math.max(0, actor!.y) / 2.5)
        : entry
          ? entry.leap * (1 - entry.leap) * 4
          : 0
    const crouch = state === BOUNDING && air < 0.05 ? 1 : 0
    const run = Math.min(1, (pose.speed ?? 0) * 0.3)
    const pace = state === RUNNING ? 27 : 12
    const step = t * pace
    const { mask, snout, body } = this.bone
    const land = entry?.land ?? 0
    // Coins make it rounder.
    const fat = 1 + 0.17 * fill + 0.05 * draw * Math.sin(t * 9)
    const flat = crouch * 0.2 + land * 0.22 + settle * 0.26
    this.skin.scale.set(
      fat * (1 + flat * 0.4),
      (1 + 0.1 * fill) * (1 - flat) + 0.06 * air,
      fat * (1 + flat * 0.4),
    )
    const up = 1 - this.grip
    // It goes over with the slot toward the near edge, and rocks there as it empties.
    const side = actor && actor.dx < 0 ? -1 : 1
    const kick = over * 0.07 * Math.sin(t * 11)
    this.skin.rotation.set(
      (0.24 * this.squash - 0.34 * wind - 0.3 * air - 0.3 * this.skid - 0.16 * (pose.hit ?? 0)) * up,
      0,
      side * 1.22 * this.grip +
        kick +
        (0.07 * run * Math.sin(step) + 0.1 * (pose.hit ?? 0) * Math.sin(t * 27)) * up,
    )
    // The skin turns about its feet, so bring the middle of it back over them.
    const lying = 1.22 * this.grip
    this.skin.position.x = side * 0.83 * Math.sin(lying)
    this.skin.position.y =
      0.78 * this.grip -
      0.83 * (Math.cos(lying) - 1) -
      0.83 * this.grip +
      0.1 * run * Math.abs(Math.sin(step)) * up
    // Paws at the ground with one hoof before it goes.
    for (const [x, z] of LEGS) {
      const leg = this.bone['leg' + x + ':' + z]
      const beat = Math.sin(step + (x * z > 0 ? 0 : Math.PI))
      leg.rotation.x =
        0.7 * run * beat * up -
        0.55 * this.skid +
        over * (0.5 + 0.7 * Math.sin(t * 13 + x * 2 + z)) -
        z * 0.6 * air
      if (state === PAWING && x > 0 && z > 0) leg.rotation.x = 0.7 * Math.sin(t * 16)
      leg.rotation.z = x * 0.3 * air
    }
    snout.scale.setScalar(1 + draw * (0.35 + 0.16 * Math.sin(t * 23)) + 0.35 * wind)
    snout.position.z += 0.05 * Math.sin(t * 3.3) * up
    for (const b of [mask, snout])
      b.rotation.z = 0.05 * Math.sin(t * 2.1) + (state === PAWING ? 0.05 * Math.sin(t * 31) : 0)
    for (const s of sides) {
      const ear = this.bone['ear' + s]
      ear.rotation.x = -0.5 * (state === RUNNING ? 1 : 0) + 0.12 * Math.sin(t * 4 + s) + 0.5 * draw
      ear.rotation.z = s * (0.1 * Math.sin(t * 5.3 + s) + 0.25 * over)
    }
    body.rotation.y = 0
    // Past half its strength, what it holds shines through the mend.
    const fx = this.art.effects
    const lamp = fx.palette.value[light]
    if (k?.fury) lamp.lerp(HOT.set(0xff7a2a), 0.5 + 0.35 * Math.sin(t * 7))
    fx.power.value = Math.max(k?.fury ? 0.1 + 0.06 * Math.sin(t * 7) : 0, 0.3 * wind)
    fx.pigment.value.set(wind ? 0xff6a24 : 0xffb84a)
  }
  private thief(t: number, pose: Pose, actor?: Actor) {
    const phase = actor ? Number(actor.id.slice(4)) * 1.7 : 0
    const laden = Math.min(3, actor?.range ?? (pose.menu ? 1 : 0))
    const bite = actor?.windup ? actor.charge : 0
    const beat = Math.sin(t * (15 + 3 * laden) + phase)
    this.skin.position.y = 0.42 + 0.1 * Math.sin(t * 3.1 + phase) - 0.07 * beat - 0.06 * laden + 0.35 * bite
    this.skin.rotation.x = 0.1 + 0.22 * Math.min(1, pose.speed ?? 0) - 0.55 * bite
    this.skin.rotation.z = 0.14 * Math.sin(t * 2.1 + phase) + 0.3 * (pose.hit ?? 0)
    for (const s of sides) this.bone['wing' + s].rotation.z = s * (0.18 + 0.8 * beat)
    const { tail, coin } = this.bone
    tail.rotation.x = 0.14 * Math.sin(t * 7 + phase) - 0.1 * bite
    coin.scale.setScalar(laden ? 0.8 + 0.25 * laden : 0.001)
  }
  // Show no more than this much heat and soot.
  private clean(most: number) {
    const { heat, scorch } = this.art.effects
    heat.value = Math.min(heat.value, most)
    scorch.value = Math.min(scorch.value, most)
  }
  // It swells and sags with the air it holds. The room sends its size in
  // steps, so ease between them here.
  private puffer(dt: number, t: number, pose: Pose, actor?: Actor, entry?: Entrance) {
    const b = actor?.bellows
    const state = b?.state ?? 0
    const flat = state === SPENT
    this.bare(flat)
    if (flat) this.clean(0.25)
    const goal = pose.menu
      ? 0.8
      : entry
        ? 0.25 + 0.75 * entry.leap * (1 - (entry.land ?? 0) * 0.3)
        : (b?.air ?? 0.25)
    this.grip += (goal - this.grip) * (1 - Math.exp(-(flat ? 11 : 8) * dt))
    const air = this.grip
    this.gauge = pose.hit ?? 0
    this.squash += ((flat ? 1 : 0) - this.squash) * (1 - Math.exp(-9 * dt))
    const sag = this.squash
    const size = this.root.scale.x || 1
    const held = BELLOWS.size.least + (BELLOWS.size.most - BELLOWS.size.least) * air
    this.skin.scale.setScalar(actor && !entry ? held / size : 1)
    // Each hit rings through it like a drum. Full, it strains and trembles.
    const ring = this.gauge * 0.1 * Math.sin(t * 34) + Math.max(0, air - 0.82) * 0.12 * Math.sin(t * 41)
    const breath = 0.025 * Math.sin(t * 2.2)
    const total = b ? Math.max(b.clock, 0) : 0
    const strain = state === BRISTLE ? 0.1 * Math.sin(t * 47) * Math.max(0, 1 - total) : 0
    const flap = state === BURST ? 0.14 * Math.sin(t * 29) : 0
    const w = (0.8 + 0.3 * air + breath + ring + strain) * (1 + 0.75 * sag),
      h = (0.74 + 0.36 * air + breath - ring + strain) * (1 - 0.6 * sag),
      l = (1.06 + 0.04 * air + flap) * (1 + 0.45 * sag)
    const bob = 0.07 * Math.sin(t * 1.9)
    // Afloat it clears the floor. Spent, it lies on it.
    const y = (BALL * h + 0.22 + bob) * (1 - sag) + BALL * h * 0.9 * sag
    for (const key in this.bone) {
      const p = this.pivots[key]
      this.bone[key].position.set(p[0] * w, p[1] * h + y, p[2] * l)
    }
    const { body, quills, jaw, tail, back } = this.bone
    body.scale.set(w, h, l)
    const out = (0.62 + 0.4 * air) * (1 - 0.18 * sag)
    const loosed = Math.max(0, 1 - this.attackTime / 0.5)
    const spike = out * (1 + (state === BRISTLE ? 0.16 : 0) - 0.3 * loosed)
    quills.scale.set(w * spike, h * spike, l * spike)
    const gape = pose.menu
      ? 0.5
      : state === GULP
        ? 1 + 0.12 * Math.sin(t * 17)
        : state === BURST
          ? 0.8 + 0.3 * Math.sin(t * 38)
          : 0
    jaw.scale.set(1 + 1.05 * gape - 0.12 * air * (gape ? 0 : 1), 1 + 1.5 * gape + 0.35 * sag, 1 + 0.2 * gape)
    const cross = b?.fury || state === GULP || state === BRISTLE ? 1 : 0
    const wide = state === BURST || state === RISE ? 1 : 0
    for (const s of sides) {
      const eye = this.bone['eye' + s],
        lid = this.bone['lid' + s],
        fin = this.bone['fin' + s]
      const pop = 1 + 0.16 * air + 0.22 * wide - 0.1 * sag
      eye.scale.setScalar(pop)
      const blink = Math.max(0, Math.sin(t * 0.8 + 1) - 0.985) * 66
      lid.position.y -= 0.1 * sag + 0.14 * Math.min(1, blink) - 0.06 * wide
      lid.position.z += 0.05 * air
      lid.rotation.z = s * (0.3 * cross - 0.34 * sag)
      const beat = state === BURST ? 40 : state === RISE ? 22 : 7 + 5 * air
      fin.rotation.y = s * (0.3 + 0.5 * Math.sin(t * beat + (s > 0 ? 0 : 0.6))) * (1 - sag)
      fin.rotation.z = -s * 0.5 * sag
    }
    tail.rotation.y =
      (state === BURST ? 0.7 : 0.34) * Math.sin(t * (state === BURST ? 33 : 4.6)) * (1 - sag * 0.8)
    back.rotation.x = -0.5 * sag
    back.rotation.z = 0.1 * Math.sin(t * 4.6)
    // Let go, it spins like a balloon. Dropping on somebody, it looks down.
    if (state === BURST) this.spinning += dt * 13
    else this.spinning = 0
    this.skin.rotation.set(
      state === RISE ? 0.42 : state === GULP ? -0.06 : 0,
      0,
      state === BURST ? this.spinning : 0.05 * Math.sin(t * 1.3),
    )
    // Turn it about its middle.
    const mid = y * this.skin.scale.x
    const roll = this.skin.rotation.z
    this.skin.position.set(mid * Math.sin(roll), mid * (1 - Math.cos(roll)), 0)
    const fx = this.art.effects
    fx.power.value =
      state === BRISTLE
        ? 0.16 + 0.12 * Math.sin(t * 20)
        : Math.max(0, air - 0.8) * 0.8 * (0.6 + 0.4 * Math.sin(t * 14))
    fx.pigment.value.set(0xfff3d2)
  }
  private skittle(t: number, pose: Pose, actor?: Actor) {
    const fall = actor?.prop?.fill ?? 0
    const { body } = this.bone
    // Down in the first half of its slide, then it lies there and thins out.
    const over = Math.min(1, fall * 4)
    body.rotation.x = 1.5 * over * over * (3 - 2 * over)
    body.rotation.y = fall * 1.8
    body.position.y += 0.4 * over
    body.rotation.z = (pose.hit ?? 0) * 0.13 * Math.sin(t * 28)
    body.scale.setScalar(1 - Math.max(0, fall - 0.85) * 6)
  }
  // Rolled by the ground it covers. The spin is only a look, so each client
  // turns its own from the velocity it was sent.
  private tumble(dt: number, pose: Pose, actor?: Actor) {
    const { body } = this.bone
    const speed = pose.speed ?? 0
    if (actor && speed > 0.02) {
      spindle.set(actor.vz / speed, 0, -actor.vx / speed)
      this.spin.premultiply(turn.setFromAxisAngle(spindle, (speed * dt) / (0.53 * actor.scale)))
      this.spin.normalize()
    }
    body.quaternion.copy(this.spin)
    const fx = this.art.effects
    const code = actor?.prop ? dyeOf(actor as never) : 0
    // Fire's red is close to the red of a warning. So an element only colors
    // the stripe of a black ball, and the one to watch turns red all over.
    const bowled = code === BOWLED
    this.clean(0)
    fx.palette.value[light].set(bowled ? '#fff6e4' : dyes[code])
    fx.palette.value[shell].set(bowled ? dyes[code] : inks.inkball[0])
    fx.power.value = bowled ? 0.18 : 0
    fx.pigment.value.set(0xff124e)
  }
  private drop(t: number, pose: Pose, actor?: Actor) {
    const run = Math.min(1, (pose.speed ?? 0) * 0.4)
    const wind = actor?.attack ? Math.min(1, actor.charge || 0.6) : 0
    const strike = Math.max(0, 1 - this.attackTime / 0.3)
    const phase = actor ? Number(actor.id.slice(4)) : 0
    const beat = Math.sin(t * (5 + run * 5) + phase)
    const high = 1 + 0.09 * beat * (0.5 + run) + wind * 0.22 - strike * 0.42 - (pose.hit ?? 0) * 0.14
    this.skin.scale.set(1 / Math.sqrt(high), high, 1 / Math.sqrt(high))
    for (const s of sides) {
      const arm = this.bone['arm' + s]
      arm.rotation.x = -wind * 1.5 + strike * 0.7
      arm.rotation.z = s * (0.2 * beat + wind * 0.5)
    }
  }
}
