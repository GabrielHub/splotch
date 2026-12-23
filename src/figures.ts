// Carved bodies that do not walk on the guardians' frame: the serpent and
// its stretches of body, the Hellbox, the Maker and the Maker's hands, and the
// Drip. Each has a sculpt and a pose. Forward is +Z at rest.
import { Color, Euler, Quaternion, Vector3, type Material } from 'three'
import { Carving, eye, fang, fangs, ink, iron, light, scale, shell, white } from './beasts'
import { Carved, ease, type Inks, type Rig } from './carved'
import { hand, maker, SOLES } from './creatures/maker'
import type { Pose } from './hero'
import type { Actor } from './model'
import {
  DOWN,
  DRAG,
  HOVER,
  IN_PERSON,
  PINNED,
  REACH,
  handIndex,
  stateOf,
  taken,
} from './systems/bosses/maker'
import { BEAT, OPEN, PLAYING } from './systems/bosses/staff'
import { BELLOWS, BRISTLE, BURST, FLAT as SPENT, GULP, RISE } from './systems/bosses/bellows'
import { brightness } from './lampLight'
import { AIM as LINING, CAUGHT, GULP as DRAWING, LAMPBLACK, LUNGE, SMOTHER } from './systems/bosses/lampblack'
import { AIM as BOWLING, BOWLED, FLAT, KINGPIN, SET, dyeOf, dyes } from './systems/bosses/kingpin'
import { LEVEL, SENTENCE, VERDICT, east } from './systems/bosses/verdict'
import { BEACHED, CHARGE } from './systems/bosses/undertow'
import { judge, pan } from './creatures/verdict'
import { CLOTH, CLOTH2, CORE2, GLOW, Sculpt } from './sculpt'
import { ON_EDGE } from './systems/upright'
import { MOODS, sculpt, type Mood, type SlimeKind } from './slimes'
import { hopping } from './enemies'
import { DOLLOP, FLAT as FLATTENED, HOP, SWELL, isSlime, slimeAt } from './systems/bosses/dollop'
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
  | 'barehand'
  | 'drip'
  | 'hush'
  | 'tidenote'
  | 'embernote'
  | 'sparknote'
  | 'rootnote'
  | 'kingpin'
  | 'pin'
  | 'inkball'
  | 'bellows'
  | 'verdict'
  | 'pan'
  | SlimeKind
  | 'lampblack'
  | 'moth'
// The Maker's eyeshade and apron.
const SHADE = 0x3fae4a,
  APRON = 0xfff1dc
const inks: Record<FigureKind, Inks> = {
  undertow: [0x2f6bff, 0x1d1b4d, 0x7dfff0],
  coil: [0x2f6bff, 0x1d1b4d, 0xff5fd2],
  hellbox: [0x858a9c, 0x3b3446, 0xff8a2b],
  maker: [0xf4ecdd, 0x241d33, 0xffd23e],
  tidehand: [0x1fb4f0, 0x241d33, 0xa8f3ff],
  emberhand: [0xff5a2a, 0x241d33, 0xffd08a],
  sparkhand: [0xffd21f, 0x241d33, 0xfff7b0],
  roothand: [0x54c93a, 0x241d33, 0xd8ff9a],
  // Without a glove, for the work it does itself.
  barehand: [0xf4ecdd, 0x241d33, 0xffd23e],
  drip: [0x3fb7ea, 0x2a3f8f, 0xfaffff],
  hush: [0x3a3566, 0x17122a, 0xfff0c2],
  tidenote: [0x1fb4f0, 0x241d33, 0xa8f3ff],
  embernote: [0xff5a2a, 0x241d33, 0xffd08a],
  sparknote: [0xffd21f, 0x241d33, 0xfff7b0],
  rootnote: [0x54c93a, 0x241d33, 0xd8ff9a],
  kingpin: [0xfff1d6, 0xff3148, 0xffd23e],
  pin: [0xfff1d6, 0xff3148, 0xffffff],
  inkball: [0x3b3350, 0x1c1728, 0x8a7ca8],
  bellows: [0xf58fb4, 0x7d3f78, 0xfff3d2],
  verdict: [0xfff3df, 0x2c2540, 0xffd05a],
  pan: [0xfff3df, 0x2c2540, 0xffd05a],
  dollop: [0xb25cff, 0x5a2bb0, 0xfff6d8],
  tideslime: [0x2fb8f5, 0x1767c4, 0x9be4ff],
  emberslime: [0xff5a2a, 0xc41f3a, 0xffd24a],
  sparkslime: [0xffd21f, 0xe08a00, 0xffee6b],
  rootslime: [0x5fd03c, 0x1f8a4a, 0xc9f04e],
  lampblack: [0x3d3448, 0x1a1522, 0xffc25a],
  moth: [0xd9c7a4, 0x6a5870, 0xffd98a],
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

// How far the quills of a pufferfish reach at this much air, and how high its
// middle floats so that they clear the floor. In metres at its full stretch.
export function puffed(air: number) {
  const held = BELLOWS.size.least + (BELLOWS.size.most - BELLOWS.size.least) * air
  const h = 0.74 + 0.36 * air,
    r = 0.97 * h * (0.62 + 0.4 * air)
  return { r: held * r, mid: held * Math.max(BALL * h + 0.22, r + 0.08) }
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
    // And none where a fin or the tail has to swing.
    if (Math.abs(x) > 0.8 && Math.abs(y) < 0.32) continue
    if (z < -0.78 && Math.abs(y) < 0.45) continue
    if (z < 0 && y > 0.6 && Math.abs(x) < 0.24) continue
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

// Whoever keeps the lamps, and scrapes the black off their glass for ink. A
// stooped coat of soot with a snuffer on a long pole. Its hood is a snuffer too.
function lampblack(m: Carving) {
  m.joint('body', [0, 0.3, 0])
  m.lathe(
    shell,
    [
      [0, 0.5],
      [0.05, 0.78],
      [0.45, 0.62],
      [0.95, 0.46],
      [1.3, 0.5],
      [1.48, 0.34],
      [1.52, 0],
    ],
    11,
  )
  for (let i = 0; i < 11; i++) {
    // Rags, each burned to its own length.
    const a = (i * Math.PI * 2) / 11
    const s = Math.sin(a),
      c = Math.cos(a)
    const drop = 0.1 + 0.12 * ((i * 4) % 3)
    m.blade(
      i % 2 ? scale : shell,
      [s * 0.46, 1.36, c * 0.46],
      [s * 0.7 + c * 0.2, 0.42, c * 0.7 - s * 0.2],
      [s * (0.98 + drop), 0.02 + drop, c * (0.98 + drop)],
      [s * 0.7 - c * 0.2, 0.42, c * 0.7 + s * 0.2],
    )
  }
  // Scraps of wick at its belt, and a tin for what it scrapes off.
  for (let i = 0; i < 4; i++)
    m.horn(iron, [-0.3 + i * 0.13, 0.86, 0.5, 0.035], [-0.31 + i * 0.13, 0.56 - 0.05 * (i % 2), 0.62, 0.03])
  m.block(iron, [-0.52, 0.72, 0.28], [0.26, 0.32, 0.22], -0.7)
  m.joint('mask', [0, 1.4, 0.16])
  // The hood: a wide brim that runs back to a bent point.
  m.horn(
    shell,
    [0, 1.6, 0.52, 0.42],
    [0, 1.76, 0.2, 0.47],
    [0, 2.02, -0.16, 0.34],
    [0, 2.28, -0.5, 0.17],
    [0, 2.26, -0.86, 0],
  )
  m.gem(ink, 0, 1.6, 0.53, 0.37, 0.36, 0.1, 12)
  for (const s of sides) m.gem(light, s * 0.15, 1.66, 0.61, 0.085, 0.1, 0.05, 9)
  m.gem(iron, 0, 2.03, 0.36, 0.09, 0.12, 0.05, 6)
  m.joint('arm', [-0.42, 1.24, 0.1])
  m.horn(shell, [-0.38, 1.26, 0.08, 0.17], [-0.8, 0.98, 0.26, 0.15], [-0.78, 0.76, 0.6, 0.18])
  for (let i = 0; i < 3; i++)
    m.horn(
      scale,
      [-0.86 + i * 0.09, 0.74, 0.7, 0.05],
      [-0.9 + i * 0.13, 0.66, 0.96, 0.042],
      [-0.88 + i * 0.12, 0.5, 1.12, 0],
    )
  m.joint('pole', [0.5, 1.22, 0.3])
  m.horn(shell, [0.4, 1.28, 0.06, 0.17], [0.78, 1.1, 0.16, 0.15], [0.62, 1.2, 0.46, 0.17])
  m.gem(scale, 0.58, 1.22, 0.52, 0.12, 0.13, 0.12, 7)
  m.horn(
    iron,
    [0.6, 0.05, 0.44, 0.04],
    [0.58, 1.2, 0.56, 0.045],
    [0.56, 2.44, 0.5, 0.045],
    [0.56, 2.72, 0.7, 0.05],
    [0.56, 2.66, 1.02, 0.045],
  )
  // The snuffer hangs from the crook, mouth down.
  m.horn(
    iron,
    [0.56, 2.66, 1.02, 0.03],
    [0.56, 2.5, 1.02, 0.14],
    [0.56, 2.06, 1.02, 0.42],
    [0.56, 1.98, 1.02, 0.48],
  )
  m.gem(ink, 0.56, 1.98, 1.02, 0.4, 0.05, 0.4, 10)
}

// A moth the size of a terrier, furred with dust. The eyes on its wings catch
// the light it has come to put out.
function moth(m: Carving) {
  m.joint('body', [0, 0.95, 0])
  m.gem(shell, 0, 0.98, 0.08, 0.24, 0.24, 0.3, 9)
  m.horn(scale, [0, 0.96, -0.1, 0.19], [0, 0.88, -0.42, 0.16], [0, 0.78, -0.72, 0.03])
  m.gem(fang, 0, 1.06, 0.2, 0.26, 0.19, 0.16, 10)
  m.gem(scale, 0, 1.02, 0.42, 0.17, 0.16, 0.14, 8)
  for (const s of sides) {
    m.gem(ink, s * 0.12, 1.06, 0.5, 0.085, 0.1, 0.07, 7)
    m.gem(light, s * 0.13, 1.08, 0.55, 0.045, 0.05, 0.04, 6)
    // Feathered antennae.
    m.horn(fang, [s * 0.07, 1.16, 0.44, 0.03], [s * 0.24, 1.46, 0.6, 0.026], [s * 0.42, 1.62, 0.72, 0])
    for (let i = 0; i < 3; i++)
      m.blade(
        fang,
        [s * (0.14 + i * 0.08), 1.3 + i * 0.09, 0.52 + i * 0.05],
        [s * (0.3 + i * 0.07), 1.27 + i * 0.09, 0.56 + i * 0.05],
        [s * (0.36 + i * 0.07), 1.2 + i * 0.09, 0.58 + i * 0.05],
        [s * (0.2 + i * 0.07), 1.22 + i * 0.09, 0.54 + i * 0.05],
      )
  }
  for (const s of sides) {
    m.joint('wing' + s, [s * 0.16, 1.06, 0.08])
    m.blade(
      shell,
      [s * 0.14, 1.06, 0.22],
      [s * 0.86, 1.16, 0.52],
      [s * 1.22, 1.12, 0.1],
      [s * 0.2, 1.04, -0.12],
    )
    m.blade(
      scale,
      [s * 0.86, 1.17, 0.5],
      [s * 1.3, 1.16, 0.4],
      [s * 1.36, 1.1, -0.02],
      [s * 1.12, 1.13, 0.14],
    )
    m.gem(ink, s * 0.78, 1.17, 0.2, 0.17, 0.05, 0.17, 9)
    m.gem(light, s * 0.78, 1.2, 0.2, 0.09, 0.04, 0.09, 8)
    m.joint('tail' + s, [s * 0.14, 1, -0.08])
    m.blade(
      scale,
      [s * 0.12, 1.02, 0],
      [s * 0.92, 1.02, -0.12],
      [s * 0.78, 0.94, -0.66],
      [s * 0.14, 0.98, -0.26],
    )
    m.blade(
      shell,
      [s * 0.7, 1.03, -0.2],
      [s * 0.94, 1.02, -0.16],
      [s * 0.82, 0.93, -0.72],
      [s * 0.58, 0.97, -0.5],
    )
  }
}

const moulds: Record<Exclude<FigureKind, SlimeKind>, ((m: Carving) => void) | ((m: Sculpt) => void)> = {
  undertow,
  coil,
  hellbox,
  maker,
  tidehand: hand('tide'),
  emberhand: hand('ember'),
  sparkhand: hand('spark'),
  roothand: hand('root'),
  barehand: hand(),
  drip,
  hush,
  tidenote: quaver,
  embernote: quaver,
  sparknote: quaver,
  rootnote: quaver,
  kingpin,
  pin,
  inkball,
  bellows,
  verdict: judge,
  pan,
  lampblack,
  moth,
}
// Cut in the drawn style of docs/ART_DIRECTION.md, not carved.
const sculpted = new Set<FigureKind>([
  'maker',
  'tidehand',
  'emberhand',
  'sparkhand',
  'roothand',
  'barehand',
  'verdict',
  'pan',
])
// A creature's own three inks, on top of the ones in `inks`.
const extra: Partial<Record<FigureKind, Inks>> = {
  maker: [SHADE, APRON, 0xffd23e],
  verdict: [0xffc23d, 0x2c2540, 0xffc23d],
  pan: [0xffc23d, 0x2c2540, 0xffc23d],
}
// The four notes share one carving and differ only in ink.
const carvings = new Map<unknown, ReturnType<Carving['finish']>>()
const isJelly = (kind: FigureKind): kind is SlimeKind => isSlime(kind) || kind === 'dollop'
const lumps = new Map<SlimeKind, ReturnType<typeof sculpt>>()
function art(kind: FigureKind) {
  if (isJelly(kind)) {
    const lump = lumps.get(kind) ?? sculpt(kind)
    lumps.set(kind, lump)
    return lump
  }
  const mould = moulds[kind]
  let model = carvings.get(mould)
  if (!model) {
    const m = sculpted.has(kind) ? new Sculpt() : new Carving()
    mould(m as Carving & Sculpt)
    carvings.set(mould, (model = m.finish()))
  }
  return model
}

const HOT = new Color()
const turn = new Quaternion(),
  spindle = new Vector3()
const TILT = new Quaternion(),
  LOOK = new Quaternion()
const wrist = new Vector3(),
  shoulder = new Vector3()

export class Figure extends Carved {
  readonly kind: FigureKind
  private gauge = 0
  private grip = 0
  private readonly head = new Euler()
  private apart = 3.4
  private squash = 0
  private spinning = 0
  private wobble = 0
  private girth = 0
  private airborne = false
  private readonly spin = new Quaternion()
  // A part of a bigger creature, drawn as one with it.
  get limb() {
    return this.kind === 'coil' || handIndex(this.kind) >= 0
  }
  constructor(kind: FigureKind) {
    super(inks[kind], art(kind))
    this.kind = kind
    extra[kind]?.forEach((value, i) => this.art.effects.palette.value[CORE2 + i].set(value))
    if (handIndex(kind) >= 0) veiled(this.art.material)
    if (isJelly(kind)) this.art.effects.jelly.value = 1
    this.animate(0)
  }
  standOut() {
    super.standOut()
    if (handIndex(this.kind) >= 0) veiled(this.contour!.material as Material)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig, owner?: Actor) {
    const t = (this.clock += dt)
    this.attackTime += dt
    const fx = this.art.effects
    const hit = pose.hit ?? 0
    const fall = this.dead >= 0 ? ease((this.dead += dt) / 1.45) : 0
    fx.hitFlash.value = Math.max(this.flash.update(dt, hit), rig?.flash ?? 0)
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
        this.serpent(t, pose, actor, rig)
        break
      case 'coil':
        this.stretch(t, pose, actor)
        break
      case 'hellbox':
        this.crate(dt, t, pose, actor, rig)
        break
      case 'maker':
        this.face(dt, t, pose, actor, rig)
        break
      case 'hush':
        this.choirmaster(dt, t, pose, actor, rig)
        break
      case 'tidenote':
      case 'embernote':
      case 'sparknote':
      case 'rootnote':
        this.skin.position.y = 0.25 + 0.14 * Math.sin(t * 2.6)
        this.skin.rotation.z = 0.12 * Math.sin(t * 1.9)
        break
      case 'kingpin':
        this.king(dt, t, pose, actor, rig)
        break
      case 'bellows':
        this.puffer(dt, t, pose, actor, rig)
        break
      case 'pin':
        this.skittle(t, pose, actor)
        break
      case 'inkball':
        this.tumble(dt, pose, actor)
        break
      case 'verdict':
        this.judge(dt, t, pose, actor, rig)
        break
      case 'pan':
        this.dish(dt, t, pose, actor, rig, owner)
        break
      case 'dollop':
        this.heap(dt, t, pose, actor, rig)
        break
      case 'tideslime':
      case 'emberslime':
      case 'sparkslime':
      case 'rootslime':
        this.blob(dt, t, pose, actor)
        break
      case 'lampblack':
        this.keeper(dt, t, pose, actor, rig)
        break
      case 'moth':
        this.flit(t, pose, actor)
        break
      case 'drip':
        this.drop(t, pose, actor)
        break
      default:
        this.glove(dt, t, pose, actor, rig, owner)
    }
    lamp.multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    if (this.dead >= 0 && (isSlime(this.kind) || this.kind === 'dollop')) this.melt()
    else this.sink(fall, this.kind === 'drip' ? 0 : 0.62)
  }
  private serpent(t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const { mask, jaw, body } = this.bone
    const u = actor?.undertow
    const open = !rig && u?.state === BEACHED
    const gape = rig ? 0.14 + rig.roar : u?.state === CHARGE || u?.state === 1 ? 0.8 : open ? 0.35 : 0.14
    const lift = 0.1 * Math.sin(t * 2.6)
    body.rotation.z = open ? 0.75 : 0.1 * Math.sin(t * 2.1)
    mask.rotation.x = -0.5 * gape + lift * 0.4
    mask.rotation.z = body.rotation.z
    mask.position.y += lift - (open ? 0.22 : 0)
    jaw.rotation.x = 0.62 * gape
    jaw.rotation.z = body.rotation.z
    jaw.position.y += lift - (open ? 0.22 : 0)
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
  private crate(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const k = actor?.hellbox
    const heat = rig ? rig.heat : (k?.heat ?? 0)
    const open = !rig && (k?.open ?? 0) > 0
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
    const air = rig ? rig.air : actor ? Math.min(1, Math.max(0, actor.y) / 3) : 0
    const crouch = !rig && k?.leap && air < 0.05 ? 1 : 0
    const jolt = Math.max(0, 1 - this.attackTime / 0.6)
    this.squash +=
      (crouch * 0.24 - air * 0.12 + (rig?.land ?? 0) * 0.3 - this.squash) * (1 - Math.exp(-14 * dt))
    this.skin.scale.set(1 + this.squash * 0.4, 1 - this.squash, 1 + this.squash * 0.4)
    const tilt = open ? 0.26 : 0.03 * Math.sin(t * 2.2)
    for (const b of [body, mask, jaw]) b.rotation.z = tilt
    // The load keeps moving after the crate stops.
    const loose = Math.max(jolt * jolt, (rig?.roar ?? 0) * 0.8, rig?.land ?? 0)
    jaw.position.y += loose * 0.5 * Math.abs(Math.sin((rig ? t : this.attackTime) * 13)) + air * 0.22
    jaw.rotation.z = tilt * 1.6 + (loose * 0.2 + heat * 0.02) * Math.sin(t * 31)
    jaw.rotation.x = air * 0.12 + (open ? 0.2 : 0)
    for (const sx of sides)
      for (const sz of sides) {
        const leg = this.bone['leg' + sx + ':' + sz]
        leg.rotation.z = sx * (air * 0.75 - crouch * 0.2 - (open ? 0.45 : 0))
        leg.rotation.x = -sz * air * 0.5
        // Sat down, its legs are inside the crate.
        const fold = rig ? (rig.legs?.[(sx + 1) / 2 + sz + 1] ?? rig.fold) : 0
        if (fold) {
          leg.position.y += 0.5 * fold
          leg.position.x -= sx * 0.2 * fold
          leg.scale.setScalar(1 - 0.35 * fold)
        }
      }
  }
  private choirmaster(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const h = actor?.hush
    const open = !rig && h?.state === OPEN ? 1 : 0
    const playing = !rig && h?.state === PLAYING ? 1 : 0
    const { body, mask, jaw, shush, baton } = this.bone
    this.squash += (open - this.squash) * (1 - Math.exp(-9 * dt))
    const low = this.squash
    // It floats until the silence breaks, and beats time with its baton.
    const beat = h ? (h.song / BEAT) * Math.PI : t * 3
    const bob = playing ? 0.07 * Math.abs(Math.sin(beat)) : 0.08 * Math.sin(t * 1.7)
    this.skin.position.y = (0.42 + bob) * (1 - low) - 0.12 * low
    this.skin.rotation.x = 0.36 * low
    body.rotation.y = 0.07 * Math.sin(t * 1.1)
    mask.rotation.z = jaw.rotation.z = 0.1 * Math.sin(t * 1.3) + 0.24 * low
    mask.position.y -= 0.1 * low
    jaw.position.y -= 0.1 * low
    // The dot of the fermata is its eye. It pinches shut when it is hurt.
    jaw.scale.set(1, Math.max(0.12, 1 - 0.75 * (pose.hit ?? 0)) * (1 + 0.5 * low), 1)
    if (rig) jaw.scale.y *= 1 - 0.94 * rig.shut
    // While it writes the finger stays up. Broken open, both hands cover its ears.
    shush.rotation.z = low * 1.05
    shush.rotation.x = -low * 0.7
    baton.rotation.x = playing ? -0.55 + 0.6 * Math.abs(Math.sin(beat)) : -0.1 + 0.1 * Math.sin(t * 2)
    baton.rotation.z = -low * 0.8 + playing * 0.25 * Math.sin(beat)
    if (rig) {
      // The hand swings out from its face, clear of the chest, and both go up
      // when it sings.
      shush.rotation.z -= 0.3 * rig.part
      shush.rotation.y += 1.2 * rig.part
      shush.rotation.x += 0.35 * rig.part - 1.3 * rig.sing
      baton.rotation.z -= 1.5 * rig.sing
      mask.rotation.x -= 0.3 * rig.sing
      jaw.rotation.x = mask.rotation.x
    }
    // Its pipes tremble with every part that comes back.
    const loud = (h?.voices ?? 0) * 0.012 + low * 0.03 + (rig?.sing ?? 0) * 0.05
    for (let i = 0; i < 6; i++) this.bone['pipe' + i].rotation.z = loud * Math.sin(t * (19 + i * 3) + i)
    this.art.effects.power.value = low * (0.12 + 0.1 * Math.sin(t * 11))
    this.art.effects.pigment.value.set(0xfff0c2)
  }
  // Out on the page it is as blank as the page, and every element it takes in
  // stays on it: water in the coat, fire in the apron, Spark in the eyes and
  // Growth in the eyeshade.
  private fillIn(m: NonNullable<Actor['maker']>, t: number, full: boolean) {
    const { palette, power, pigment } = this.art.effects
    const slots = [CLOTH, CLOTH2, GLOW, CORE2]
    const colors = [0x1fa4ec, 0xff4a2a, 0xffd21f, 0x57c93d]
    const paper = [0xc9c4c6, 0xf7f4ee, 0x8d8892, 0xe4e0da]
    for (let i = 0; i < 4; i++) {
      const k = full ? 1 : taken(m, i)
      palette.value[slots[i]].set(paper[i]).lerp(HOT.set(colors[i]), k >= 0.99 ? 1 : k * 0.55)
    }
    power.value = m.stamp ? 0.2 + 0.12 * Math.sin(t * 22) : 0
    pigment.value.set(0xffffff)
  }
  private face(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const m = actor?.maker
    const here = m?.act === IN_PERSON
    // Looking over the top of the page, all of it below the chest is behind the page.
    const over = !rig && m?.act === ON_EDGE
    // The blow that fills it ends the fight, and a room may not send that last color.
    if (here) this.fillIn(m, t, !!rig)
    const lean = !rig && m?.lean ? 1 : 0
    const { body, coat, mask, jaw, glare, hurt, wink, lid, crown } = this.bone
    this.squash += (lean - this.squash) * (1 - Math.exp(-4 * dt))
    // Both arms go up, stay there, and come down on somebody.
    const stamp = rig ? rig.sing : m?.stamp ? Math.min(1, (1.3 - m.stamp) / 0.4) : 0
    this.grip += (stamp - this.grip) * (1 - Math.exp(-(stamp ? 9 : 24) * dt))
    const up = this.grip
    const pace = here ? (pose.speed ?? 0) : 0
    const step = t * 5.2
    const stride = Math.min(1, pace)
    // On the page it stands in its boots. Behind the edge they are not there.
    const size = here ? 0.62 : over ? 0.78 : 1
    this.skin.scale.setScalar(size)
    this.skin.position.y = here ? size * (SOLES + 0.07 * stride * Math.abs(Math.sin(step)) + 0.12 * up) : 0
    // Leaning in, it lifts its face to the light, and to the camera above.
    this.skin.rotation.x = here ? 0.1 * stride - 0.12 * up : 0.26 - (over ? 0 : this.squash * 0.7)
    this.skin.rotation.z = here ? 0.05 * stride * Math.sin(step) : 0
    const breath = 0.012 * Math.sin(t * 1.7)
    body.scale.set(1 + breath, 1 + breath * 2, 1 + breath)
    coat.rotation.x = -0.06 * stride
    coat.scale.setScalar(over ? 0.001 : 1)
    for (const s of sides) {
      const boot = this.bone['boot' + s],
        arm = this.bone['arm' + s],
        string = this.bone['string' + s]
      string.scale.setScalar(over ? 0.001 : 1)
      const swing = Math.sin(step + (s > 0 ? 0 : Math.PI))
      boot.scale.setScalar(here ? 1 : 0.001)
      arm.scale.setScalar(here ? 1 : 0.001)
      boot.position.y += 0.26 * stride * Math.max(0, swing)
      boot.position.z += 0.4 * stride * Math.cos(step + (s > 0 ? 0 : Math.PI))
      boot.rotation.x = -0.35 * stride * Math.max(0, swing)
      arm.rotation.x = (1 - up) * (0.5 * stride * swing - 0.08) - 2.7 * up
      arm.rotation.z = s * (0.06 + 0.04 * Math.sin(t * 1.7) + 0.2 * up)
      string.rotation.set(
        0.14 * Math.sin(t * 2.3 + s) + 0.5 * stride,
        0,
        s * (0.1 * Math.sin(t * 1.9) + 0.25 * up),
      )
    }
    // The head turns to follow what it is looking at, and tips when it is hit.
    const hit = pose.hit ?? 0
    const look = rig ? rig.look : 0.55 * Math.sin(t * 0.7)
    const head = this.head.set(
      -0.5 + 0.85 * (rig?.bow ?? 0) + 0.04 * Math.sin(t * 1.3) - 0.12 * up - 0.12 * hit,
      look * 0.42,
      0.08 * look,
    )
    const turned = LOOK.setFromEuler(head)
    const neck = this.pivots.mask
    for (const [name, b] of [
      ['mask', mask],
      ['jaw', jaw],
      ['glare', glare],
      ['hurt', hurt],
      ['wink', wink],
      ['lid', lid],
      ['crown', crown],
    ] as const) {
      const p = this.pivots[name]
      b.position
        .set(p[0] - neck[0], p[1] - neck[1], p[2] - neck[2])
        .applyQuaternion(turned)
        .add(mask.position)
      b.quaternion.copy(turned)
    }
    // Whichever shape is lit says what it is doing: a round eye at work, a
    // narrow one about to strike, a cross when it is hurt.
    const shut = rig?.shut ?? 0
    const struck = hit > 0.35 ? 1 : 0
    const cross = !struck && ((up > 0.2 && !rig) || (!rig && !!m && !lean && !here)) ? 1 : 0
    const blink = Math.max(0, Math.sin(t * 0.9) - 0.985) * 60
    const open = Math.max(0.05, 1 - Math.min(1, blink) - shut)
    const wide = 1 + 0.06 * Math.sin(t * 2) + (rig?.roar ?? 0) * 0.35 + 0.15 * lean
    const eye = (b: typeof jaw, on: number) => b.scale.set(on * wide || 0.001, on * wide * open || 0.001, 1)
    eye(jaw, 1 - Math.max(struck, cross))
    eye(glare, cross)
    eye(hurt, struck)
    wink.scale.set(1, open * (1 + 1.2 * lean), 1)
    // Shut, the eyeshade comes right down.
    lid.rotateX(0.7 * shut + 0.3 * up - 0.2 * this.squash)
  }
  private glove(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig, owner?: Actor) {
    const i = actor ? handIndex(actor.kind) : 1
    const state = owner?.maker && !rig ? stateOf(owner as never, i) : 0
    const fill = actor?.prop?.fill ?? 0
    // Curled while it waits, spread wide over its mark, flat once it lands.
    const goal = rig ? rig.grip * 0.55 : [0.62, 0.12, 0, 0.3, 0.05, 0.42][state]
    this.grip += (goal - this.grip) * (1 - Math.exp(-(state === DOWN ? 26 : 7) * dt))
    const fight = state === PINNED ? 1 : 0
    const spread = state === HOVER || state === DOWN ? 0.16 : state === REACH || state === DRAG ? 0.02 : 0.07
    for (let j = 0; j < 3; j++) {
      const wave =
        state === 0 ? 0.13 * Math.sin(t * 2.4 - j * 0.7 + i) : fight * 0.2 * Math.sin(t * 13 + j * 1.9)
      const curl = this.grip * 1.15 + wave
      const finger = this.bone['finger' + j],
        tip = this.bone['tip' + j]
      finger.rotation.set(curl, (j - 1) * spread, 0)
      // The tip rides the end of its finger. The skeleton is flat.
      const p = this.pivots['tip' + j],
        q = this.pivots['finger' + j]
      tip.position
        .set(p[0] - q[0], p[1] - q[1], p[2] - q[2])
        .applyQuaternion(finger.quaternion)
        .add(finger.position)
      tip.rotation.set(curl * 2.1, (j - 1) * spread, 0)
    }
    const thumb = this.bone.thumb
    thumb.rotation.y = -this.grip * 0.7 + spread
    // Dragging, it stands on its edge and leads with the palm.
    const edge = state === REACH || state === DRAG ? 1 : 0
    const way = actor && actor.x > 0 ? 1 : -1
    this.skin.rotation.z += (edge * way * (state === DRAG ? 0.35 : 0.8) - this.skin.rotation.z) * 0.2
    this.skin.rotation.x += ((state === HOVER ? -0.28 : 0) - this.skin.rotation.x) * 0.15
    this.skin.position.y = fight * 0.05 * Math.abs(Math.sin(t * 17))
    // The sleeve runs back over the north rim to a shoulder off the page. Once
    // the Maker comes forward the sleeves keep clear of its face.
    const maker = owner?.maker
    const wide = maker && !rig && (maker.lean > 0 || maker.act > 0) ? 11 : 3.4
    this.apart += (wide - this.apart) * (1 - Math.exp(-3 * dt))
    // On stage it comes up from below the edge, where the rest of it hangs.
    const root = this.root
    const s = root.scale.x || 1
    const hung = rig ? 1 - rig.court : 0
    const mix = (a: number, b: number) => a + (b - a) * hung
    wrist.set(0, 0.25, -0.72)
    shoulder
      .set(
        mix(actor ? (i - 1.5) * this.apart : 0, root.position.x * 0.75) - root.position.x,
        mix(4, -9) - root.position.y,
        mix(-25, -19) - root.position.z,
      )
      .applyQuaternion(TILT.copy(root.quaternion).invert())
      .divideScalar(s)
    if (!actor) shoulder.set(0, 0.8, -3)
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
  private king(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const k = actor?.kingpin
    const flat = !rig && k?.state === FLAT
    // Its time on the floor is the time to hit it, so no blast may hide it and
    // no soot may cover its face.
    this.bare(flat)
    if (flat) this.clean(0.25)
    this.grip += ((flat ? 1 : 0) - this.grip) * (1 - Math.exp(-(flat ? 9 : 5) * dt))
    const aim = rig ? rig.look : k?.state === BOWLING ? 1 : 0
    this.gauge = pose.hit ?? 0
    const nervous = k && !rig && !flat && k.state !== SET ? (6 - k.pins) / 6 : 0
    const sway =
      (0.035 + 0.05 * nervous) * Math.sin(t * (2 + 3 * nervous)) + 0.16 * this.gauge * Math.sin(t * 24)
    const hop = rig?.land ?? 0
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
    if (rig) {
      crown.position.y += rig.crown
      crown.rotation.x += rig.crown * 1.6
    }
    for (const s of sides) {
      const arm = this.bone['arm' + s]
      // It points at the ball it has picked, and flails on its back.
      arm.rotation.x = -(s > 0 ? 1.5 : 0.35) * aim * (1 - over) - over * (1.6 + 0.5 * Math.sin(t * 11 + s))
      arm.rotation.z = s * (0.12 * Math.sin(t * 2.6 + s) + 0.5 * over)
      if (rig?.kick) arm.rotation.x -= rig.kick * (1.5 + 1.1 * Math.sin(t * 15 + s * 1.5))
    }
    this.art.effects.power.value = k?.fury ? 0.12 + 0.08 * Math.sin(t * 6) : 0
    this.art.effects.pigment.value.set(0xff3148)
  }
  // It leans on its pole and creeps. In the dark only its eyes are drawn.
  private keeper(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const k = rig ? undefined : actor?.lampblack
    const caught = rig ? rig.limp : k?.state === CAUGHT ? 1 : 0
    const over = k?.state === SMOTHER ? 1 : 0
    const low = rig ? rig.fold : k?.state === LUNGE ? 1 : k?.state === LINING ? 0.55 : 0
    const draw = k?.state === DRAWING ? 1 : 0
    const run = Math.min(1, (pose.speed ?? 0) * 0.3)
    this.bare(!!caught)
    if (caught) this.clean(0.25)
    // Its snuffer held high, and the blow as it comes down.
    const raised = rig?.roar ?? 0,
      struck = rig?.land ?? 0
    const quick = 1 - Math.exp(-12 * dt)
    this.squash += (low - this.squash) * quick
    this.grip += (over - this.grip) * (1 - Math.exp(-(over ? 7 : 16) * dt))
    const { body, mask, arm, pole } = this.bone
    const creep = Math.sin(t * (2 + 5 * run))
    this.skin.position.y = 0.05 * creep * (1 - caught)
    this.skin.rotation.x = 0.14 + 0.62 * this.squash - 0.42 * caught - 0.2 * draw - 0.25 * (pose.hit ?? 0)
    this.skin.rotation.z = 0.05 * creep * run + 0.06 * caught * Math.sin(t * 19)
    body.rotation.y = 0.08 * Math.sin(t * 1.3)
    mask.rotation.x = -0.12 + 0.05 * Math.sin(t * 1.7) - 0.4 * this.squash + 0.3 * over - 0.35 * draw
    mask.rotation.z = 0.12 * Math.sin(t * 0.8) + 0.2 * caught * Math.sin(t * 13)
    arm.rotation.x =
      -0.2 * creep * run - 0.9 * this.squash - 1.5 * caught - 1.1 * draw - 1.3 * raised + 0.35 * struck
    // The pole swings out over the lamp, slides down, and drops at the last.
    const f = over ? Math.min(1, Math.max(0, 1 - k!.clock / LAMPBLACK.smother.seconds)) : 0
    pole.rotation.x = 0.1 * this.grip + 1.25 * this.squash - 0.7 * caught
    pole.rotation.z = -0.5 * caught
    pole.position.y += 0.45 * raised - 0.25 * struck - this.grip * (0.5 * f + 0.5 * f ** 8)
    if (pose.menu) pole.rotation.x = 0.1
    const near = caught || pose.menu || !actor ? 1 : brightness(actor.x, actor.z)
    this.trace(Math.min(1, near * 1.6))
    this.art.effects.power.value = caught * (0.16 + 0.1 * Math.sin(t * 11)) + 1.4 * (rig?.heat ?? 0)
    this.art.effects.pigment.value.set(0xffb347)
  }
  private flit(t: number, pose: Pose, actor?: Actor) {
    const phase = actor ? Number(actor.id.slice(4)) * 1.7 : 0
    const smother = actor?.windup && actor.attack === 'heavy' ? 1 : 0
    const bite = actor?.windup && !smother ? actor.charge : 0
    const beat = Math.sin(t * (smother ? 34 : 19) + phase)
    this.skin.position.y = 0.34 + 0.13 * Math.sin(t * 3.7 + phase) + 0.05 * beat + 0.75 * smother + 0.2 * bite
    this.skin.position.x = 0.12 * Math.sin(t * 2.9 + phase * 2)
    this.skin.rotation.x = -0.12 + 0.12 * Math.min(1, pose.speed ?? 0) + 0.5 * smother - 0.5 * bite
    this.skin.rotation.z = 0.12 * Math.sin(t * 2.3 + phase) + 0.3 * (pose.hit ?? 0)
    for (const s of sides) {
      this.bone['wing' + s].rotation.z = s * (0.2 + 0.72 * beat)
      this.bone['tail' + s].rotation.z = s * (0.1 + 0.5 * Math.sin(t * 19 + phase - 0.7))
    }
  }
  private judge(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const v = actor?.verdict
    const open = !rig && v?.state === LEVEL
    const { body, mask, blind, shut, halo, beam, sword } = this.bone
    this.grip += ((open ? 1 : 0) - this.grip) * (1 - Math.exp(-(open ? 6 : 4) * dt))
    // In its death the blindfold comes off.
    const see = rig ? rig.roar : this.grip
    if (open) this.clean(0.25)
    const hit = pose.hit ?? 0
    const tilt = pose.menu ? -0.1 : rig ? rig.look : (v?.tilt ?? 0)
    // Up as the stroke is aimed, down as it lands. It bends back to lift the
    // blade and comes down behind it.
    const raise = pose.menu ? 0.15 : v?.cut || v?.state === SENTENCE ? 1 : 0
    this.squash = rig
      ? rig.grip
      : this.squash + (raise - this.squash) * (1 - Math.exp(-(raise ? 4 : 20) * dt))
    const lift = this.squash
    const chop = !raise && !rig ? Math.min(1, lift * 2) : 0
    body.rotation.x =
      0.015 * Math.sin(t * 1.1) - 0.11 * lift + 0.3 * chop + 0.17 * see + 0.4 * (rig?.limp ?? 0)
    // The judge leans with its own scales, a little less than the beam does.
    body.rotation.z = -0.07 * tilt + 0.03 * see * Math.sin(t * 23) * hit
    body.scale.y = 1 - 0.12 * (rig?.land ?? 0)
    // It listens for the lighter side.
    mask.rotation.z = (0.2 * tilt + 0.03 * Math.sin(t * 0.7)) * (1 - see)
    mask.rotation.y = -0.22 * tilt * (1 - see) + 0.05 * Math.sin(t * 0.5) * (1 - see)
    // Level, it has to look up at whoever is in front of it.
    mask.rotation.x = 0.1 - 0.16 * lift - (rig ? 0.05 : 0.62) * see
    blind.position.y += 0.15 * see
    shut.position.y -= 0.07 * see
    halo.rotation.z = -tilt * 0.4 + 0.02 * Math.sin(t * 0.8)
    halo.scale.setScalar(1 + 0.16 * see + 0.05 * see * Math.sin(t * 8))
    beam.rotation.z = -tilt * Math.asin(VERDICT.travel / VERDICT.pans.x)
    // The needle leans the way the beam does until it is drawn.
    sword.rotation.x = -2.8 * lift - 0.17 * see
    sword.scale.setScalar(1 + 0.4 * lift)
    sword.rotation.z = 0.16 * tilt * (1 - lift) + 0.02 * Math.sin(t * 1.3)
    // The knot trails behind every move of the head, and the wind has the rest.
    const drag = mask.rotation.z + body.rotation.z
    this.spinning += (drag - this.spinning) * (1 - Math.exp(-3 * dt))
    for (const s of sides) {
      const end = this.bone['knot' + s]
      end.rotation.z = 0.16 * Math.sin(t * 3.1 + s) + s * 0.12 + 2.4 * (this.spinning - drag)
      end.rotation.y = s * (0.35 + 0.2 * Math.sin(t * 4.3 + s * 2)) + 0.5 * chop * s
    }
    const fx = this.art.effects
    fx.power.value = open ? 0.06 + 0.05 * Math.sin(t * 8) : v?.fury ? 0.04 : 0
    fx.pigment.value.set(0xffc23d)
  }
  private dish(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig, owner?: Actor) {
    const { body, load } = this.bone
    const tilt = rig ? rig.look : (owner?.verdict?.tilt ?? 0)
    const side = actor && east(actor) ? 1 : -1
    // However far the beam tips, a pan stops at the floor.
    const rise = Math.max(0.02, 0.5 - (tilt * side * VERDICT.travel) / 2)
    // It swings from the fist on its chains when it is hit.
    this.grip = Math.max(this.grip - dt * 1.6, pose.hit ?? 0)
    this.skin.position.y = rise
    const sway = Math.max(this.grip, rig?.kick ?? 0)
    body.rotation.z = 0.05 * sway * Math.sin(t * (rig ? 5 : 11)) + 0.014 * Math.sin(t * 1.7 + side)
    body.rotation.x = 0.035 * sway * Math.cos(t * (rig ? 4 : 9)) + 0.01 * Math.sin(t * 1.3 + side)
    load.scale.setScalar(Math.max(0.001, Math.min(1.05, Math.sqrt(this.gauge * 3.4))))
    this.clean(0.1)
    this.art.effects.power.value = 0.1 * this.grip
    this.art.effects.pigment.value.set(0xffffff)
  }
  // Show no more than this much heat and soot.
  private clean(most: number) {
    const { heat, scorch } = this.art.effects
    heat.value = Math.min(heat.value, most)
    scorch.value = Math.min(scorch.value, most)
  }
  // It swells and sags with the air it holds. The room sends its size in
  // steps, so ease between them here.
  private puffer(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const b = actor?.bellows
    // On stage only the rig counts: `air` fills it, `roar` opens its mouth,
    // `look` its eyes, `kick` shakes it and `limp` lets it sag.
    const state = rig ? 0 : (b?.state ?? 0)
    const flat = state === SPENT
    this.bare(flat)
    if (flat) this.clean(0.25)
    const goal = b?.air ?? 0.25
    this.grip = rig ? rig.air : this.grip + (goal - this.grip) * (1 - Math.exp(-(flat ? 11 : 8) * dt))
    const air = this.grip
    this.gauge = pose.hit ?? 0
    this.squash = rig ? rig.limp : this.squash + ((flat ? 1 : 0) - this.squash) * (1 - Math.exp(-9 * dt))
    const sag = this.squash
    const size = this.root.scale.x || 1
    const held = BELLOWS.size.least + (BELLOWS.size.most - BELLOWS.size.least) * air
    // On stage the root may be stretched, and that has to show.
    this.skin.scale.setScalar(actor ? held / (rig ? actor.scale : size) : 1)
    // Each hit rings through it like a drum. Full, it strains and trembles.
    const ring = this.gauge * 0.1 * Math.sin(t * 34) + Math.max(0, air - 0.82) * 0.12 * Math.sin(t * 41)
    const breath = 0.025 * Math.sin(t * 2.2)
    const total = b && !rig ? Math.max(b.clock, 0) : 0
    const strain =
      state === BRISTLE
        ? 0.1 * Math.sin(t * 47) * Math.max(0, 1 - total)
        : (rig?.kick ?? 0) * 0.08 * Math.sin(t * 47)
    const flap = state === BURST ? 0.14 * Math.sin(t * 29) : 0
    const w = (0.8 + 0.3 * air + breath + ring + strain) * (1 + 0.75 * sag),
      h = (0.74 + 0.36 * air + breath - ring + strain) * (1 - 0.6 * sag),
      l = (1.06 + 0.04 * air + flap) * (1 + 0.45 * sag)
    const out = (0.62 + 0.4 * air) * (1 - 0.18 * sag)
    const loosed = Math.max(0, 1 - this.attackTime / 0.5)
    const spike = out * (1 + (state === BRISTLE ? 0.16 : 0) - 0.3 * loosed)
    const bob = 0.07 * Math.sin(t * 1.9)
    // Afloat it clears the floor. Spent, it lies on it.
    const y = (Math.max(BALL * h + 0.22, 0.97 * h * spike + 0.08) + bob) * (1 - sag) + BALL * h * 0.9 * sag
    for (const key in this.bone) {
      const p = this.pivots[key]
      this.bone[key].position.set(p[0] * w, p[1] * h + y, p[2] * l)
    }
    const { body, quills, jaw, tail, back } = this.bone
    body.scale.set(w, h, l)
    quills.scale.set(w * spike, h * spike, l * spike)
    const gape = rig
      ? rig.roar
      : state === GULP
        ? 1 + 0.12 * Math.sin(t * 17)
        : state === BURST
          ? 0.8 + 0.3 * Math.sin(t * 38)
          : 0
    jaw.scale.set(1 + 0.7 * gape - 0.12 * air * (gape ? 0 : 1), 1 + 1.15 * gape + 0.35 * sag, 1 + 0.2 * gape)
    // The mouth opens downwards, clear of the eyes.
    jaw.position.y -= 0.12 * gape * h
    const cross = b?.fury || state === GULP || state === BRISTLE ? 1 : 0
    const wide = rig ? rig.look : state === BURST || state === RISE ? 1 : 0
    for (const s of sides) {
      const eye = this.bone['eye' + s],
        lid = this.bone['lid' + s],
        fin = this.bone['fin' + s]
      const pop = 1 + 0.16 * air + 0.22 * wide - 0.1 * sag
      eye.scale.setScalar(pop)
      eye.position.y += 0.05 * gape
      lid.position.y += 0.05 * gape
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
  // Jelly on a spring. It is pulled toward `rest` and carries on past it.
  private jiggle(dt: number, rest: number, stiff: number, damp: number) {
    // Short steps, or a slow frame would throw it across the court.
    for (let left = Math.min(dt, 0.1); left > 0; left -= 0.012) {
      const step = Math.min(left, 0.012)
      this.wobble += ((rest - this.squash) * stiff - this.wobble * damp) * step
      this.squash += this.wobble * step
    }
    this.squash = Math.min(0.62, Math.max(-0.45, this.squash))
    return this.squash
  }
  // Squash is a share of its height. The sides take up what the top loses.
  private press(squash: number, size = 1) {
    const high = 1 - squash
    this.skin.scale.set(size / Math.sqrt(high), size * high, size / Math.sqrt(high))
  }
  // How many colors it is carrying, eased, so the rest make room.
  private full = 0
  // Lights one shape in the glass and puts out the rest. `open` narrows it.
  private say(mood: Mood, open = 1, lift = 0) {
    for (const key of MOODS) {
      const b = this.bone[key]
      if (!b) continue
      b.scale.set(key === mood ? 1 : 0.001, key === mood ? Math.max(0.12, open) : 0.001, 1)
      b.position.y += lift
      // Out of sight behind the glass.
      if (key !== mood) b.position.z -= 0.2
    }
    this.bone.visor.position.y += lift
  }
  private heap(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const k = rig ? undefined : actor?.dollop
    const { crown, bail } = this.bone
    const flat = k?.state === FLATTENED
    const swell = k?.state === SWELL ? 1 : 0
    const high = rig ? 0 : (actor?.y ?? 0) / DOLLOP.height
    const air = high > 0.03
    if (this.airborne && !air) this.wobble += 7
    this.airborne = air
    this.wobble += (pose.hit ?? 0) > 0.95 ? 0.5 : 0
    this.grip += (swell - this.grip) * (1 - Math.exp(-(swell ? 2.4 : 11) * dt))
    const crouch = k?.state === HOP && !air ? 0.27 : 0
    const rest = flat ? 0.36 : air ? -0.2 : crouch + 0.03 * Math.sin(t * 2.3) - this.grip * 0.1
    const s = this.jiggle(dt, rest, 150, flat ? 9 : 7)
    // The match steps its size down as it is worn away. Ease between steps.
    const size = actor?.scale ?? DOLLOP.size[0]
    this.girth = this.girth ? this.girth + (size - this.girth) * (1 - Math.exp(-4 * dt)) : size
    this.press(s, (this.girth / size) * (1 + 0.17 * this.grip + 0.02 * this.grip * Math.sin(t * 34)))
    this.skin.rotation.z = flat ? 0.05 * Math.sin(t * 9) : 0.03 * Math.sin(t * 1.9)
    // The tin is always a moment behind, and its handle a moment behind that.
    const tip = -this.wobble * 0.05 + 0.05 * Math.sin(t * 2.1)
    crown.rotation.z = bail.rotation.z = tip
    crown.rotation.x = this.wobble * 0.03 + (flat ? 0.12 : 0)
    crown.position.y += Math.max(0, -this.wobble) * 0.02
    bail.rotation.x = crown.rotation.x + 0.12 * Math.sin(t * 3.1) - Math.abs(this.wobble) * 0.09
    // Two calm bars. Wide before it spits, narrow in a rage, crossed out when
    // it is winded.
    const roar = rig?.roar ?? 0
    const mood =
      flat || (rig && this.dead < 0 && rig.limp > 0.5)
        ? 'dizzy'
        : swell || roar > 0.3 || pose.menu
          ? 'wide'
          : (k?.fury ?? false)
            ? 'angry'
            : 'calm'
    const blink = Math.sin(t * 0.83) > 0.988 ? 0.1 : 1
    this.say(
      mood,
      (1 - 0.9 * (rig?.shut ?? 0)) * (1 + 0.35 * roar + 0.2 * this.grip) * (mood === 'calm' ? blink : 1),
      0.02 * Math.sin(t * 2.3 + 1),
    )
    // Popped: only the tin is left, somewhere above the floor.
    if (rig?.fold) {
      for (const key of ['body', 'visor', ...MOODS]) {
        this.bone[key].scale.setScalar(0.001)
        this.bone[key].position.y = -2
      }
      for (const b of [crown, bail]) {
        b.position.y += rig.crown / size - this.pivots.crown[1]
        b.rotation.set(rig.look * 0.7, rig.look * 0.4, rig.look)
      }
    }
    const { cores, dyes: inside } = this.art.effects
    const load = rig?.load?.length ?? (pose.menu ? 4 : (k?.load ?? 0))
    // They hang in a row across its brow, in the order they will come out,
    // where neither its face nor its tin is in the way.
    const count = Math.min(load, cores.value.length)
    this.full = this.full ? this.full + (count - this.full) * (1 - Math.exp(-6 * dt)) : count
    const risen = rig ? rig.court : 1
    for (let i = 0; i < cores.value.length; i++) {
      const c = cores.value[i]
      const x =
        (i - (this.full - 1) / 2) * Math.min(0.25, 0.86 / Math.max(1, this.full)) * (1 - 0.12 * this.grip)
      const want = i < load ? Math.min(0.12, 0.5 / count) + 0.025 * this.grip : 0
      c.set(
        x,
        // The camera is low for an entrance or a death, so they sink below its face.
        0.17 + 0.38 * risen + 0.03 * Math.sin(t * 1.3 + i * 2.1),
        0.26 - 0.12 * risen - 0.7 * x * x + 0.02 * Math.sin(t * 1.7 + i),
        c.w + (want - c.w) * (1 - Math.exp(-6 * dt)),
      )
      // An entrance or a death sets them outright.
      if (rig?.load) c.w = 0.12 * (rig.load[i] ?? 0)
      if (i < load) inside.value[i].set(inks[slimeAt((actor?.dollop?.beat ?? 0) + i)][0])
    }
    this.art.effects.power.value = k?.fury ? 0.1 + 0.06 * Math.sin(t * 6) : 0
    this.art.effects.pigment.value.set(0xff4fd0)
    // The time to hit it is no time to lose it in smoke.
    this.bare(flat)
    this.clean(0.3)
  }
  private blob(dt: number, t: number, pose: Pose, actor?: Actor) {
    const phase = actor ? Number(actor.id.slice(4)) : 0
    const { crown } = this.bone
    const wind = actor?.attack ? Math.min(1, actor.charge) : 0
    const still = !actor || wind > 0 || actor.stun > 0
    const beat = still ? undefined : hopping(actor.kind as SlimeKind, actor.id, pose.time ?? t)
    const thrown = actor && actor.y > 0.5
    const lift = beat && !thrown ? beat.lift : 0
    const air = !!thrown || lift > 0.02
    if (this.airborne && !air) this.wobble += 5.5
    this.airborne = air
    const lunge = Math.max(0, 1 - this.attackTime / 0.3)
    const s = this.jiggle(dt, air ? -0.14 : wind * 0.36 - lunge * 0.3 + (pose.hit ?? 0) * 0.16, 260, 11)
    this.press(s)
    this.skin.position.y = lift * 0.62
    this.skin.rotation.x = air ? 0.22 * Math.cos((beat?.u ?? 0) * 5) : -wind * 0.25 + lunge * 0.4
    // Seen from above, what is on its head has to stand out.
    crown.scale.setScalar(1.35)
    crown.rotation.z = 0.16 * Math.sin(t * 4 + phase) - this.wobble * 0.05
    crown.rotation.x = this.wobble * 0.06
    this.say(
      (actor?.stun ?? 0) > 0 ? 'dizzy' : wind > 0 ? 'angry' : 'calm',
      Math.sin(t * 0.9 + phase * 2.4) > 0.985 ? 0.15 : 1,
    )
    const core = this.art.effects.cores.value[0]
    core.set(
      0.05 * Math.sin(t * 2 + phase),
      0.42 + 0.06 * Math.sin(t * 2.7 + phase),
      -0.02,
      0.2 + 0.05 * wind,
    )
    this.art.effects.dyes.value[0].set(inks[this.kind][1])
  }
  // It has no bones to fall over. It spreads out and is gone.
  private melt() {
    const small = isSlime(this.kind)
    const f = Math.min(1, this.dead / (small ? 0.34 : 1.5))
    const out = small ? 1 + 0.9 * f : 1 + 0.75 * ease(f)
    const high = Math.max(0.001, small ? (1 - f) * (1 + f) : 1 - ease(f * 1.02))
    this.skin.scale.set(out, high, out)
    this.skin.visible = f < 1
    this.skin.position.y = 0
    if (this.contour) this.contour.visible = false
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
