// The beats of every entrance and death. One list drives the sound, the shake
// of the camera and the rumble in the hand, so they can't drift apart.
import type { BossKind } from '../enemies'
import { ENTRANCE, TOUCHDOWN } from '../systems/tower.ts'

// The match itself sounds the landing. Everything here is around it.
export const LAND = ENTRANCE - TOUCHDOWN

// When the Maker lets go of everything it ever took.
export const RELEASE = 3.1

export type Sound =
  | 'thud'
  | 'boom'
  | 'tock'
  | 'claw'
  | 'skitter'
  | 'roar'
  | 'hiss'
  | 'splash'
  | 'swish'
  | 'creak'
  | 'clank'
  | 'letters'
  | 'leaves'
  | 'bloom'
  | 'breath'
  | 'pages'
  | 'pop'
  | 'song'
  | 'lid'
  | 'drone'
// `pitch` is a rate: under 1 is lower and bigger.
export type Cue = { at: number; sound: Sound; pitch?: number; gain?: number; shake?: number }

const every = (n: number, from: number, gap: number, cue: Omit<Cue, 'at'>): Cue[] =>
  Array.from({ length: n }, (_, i) => ({ ...cue, at: from + i * gap }))

export const CUES: Record<BossKind, { enter: readonly Cue[]; leave: readonly Cue[] }> = {
  monolith: {
    enter: [
      { at: 0.2, sound: 'skitter' },
      { at: 0.75, sound: 'claw', shake: 0.3 },
      { at: 1.2, sound: 'claw', pitch: 0.86, shake: 0.35 },
      { at: 2.15, sound: 'roar', shake: 0.35 },
      { at: 3.2, sound: 'swish', pitch: 0.6 },
      { at: LAND, sound: 'boom', shake: 0.9 },
      { at: LAND + 0.35, sound: 'roar', pitch: 0.8, shake: 0.4 },
    ],
    leave: [
      { at: 0.05, sound: 'roar', pitch: 1.35, gain: 0.8 },
      { at: 1.05, sound: 'boom', shake: 0.7 },
      { at: 1.3, sound: 'creak', pitch: 1.3 },
      { at: 1.7, sound: 'creak', pitch: 1.6 },
      { at: 2.05, sound: 'pop', shake: 0.8 },
      { at: 2.1, sound: 'pages' },
      { at: 2.12, sound: 'skitter' },
    ],
  },
  undertow: {
    enter: [
      { at: 0.15, sound: 'hiss', pitch: 0.5, gain: 0.6 },
      { at: 0.9, sound: 'splash', pitch: 1.2, gain: 0.5 },
      { at: 2.45, sound: 'splash', pitch: 0.6, shake: 0.6 },
      { at: 2.55, sound: 'roar', pitch: 1.2 },
      { at: 3.55, sound: 'splash', pitch: 0.5, shake: 0.7 },
      { at: LAND, sound: 'splash', pitch: 0.55, shake: 0.7 },
      { at: LAND + 0.15, sound: 'roar', shake: 0.4 },
    ],
    leave: [
      { at: 0.1, sound: 'roar', pitch: 1.3 },
      { at: 0.5, sound: 'splash', pitch: 0.9 },
      { at: 1.5, sound: 'hiss', pitch: 0.7 },
      { at: 1.95, sound: 'splash', pitch: 0.42, shake: 0.9 },
      { at: 2.05, sound: 'boom', gain: 0.7 },
    ],
  },
  thicket: {
    enter: [
      { at: 0.15, sound: 'leaves', pitch: 1.4 },
      { at: 0.7, sound: 'leaves', pitch: 1.15 },
      { at: 1.2, sound: 'creak', pitch: 0.8 },
      { at: 1.9, sound: 'boom', gain: 0.6, shake: 0.5 },
      { at: 2.7, sound: 'creak', pitch: 0.6, shake: 0.15 },
      { at: 3.35, sound: 'swish', pitch: 0.7 },
      { at: LAND, sound: 'bloom', shake: 0.6 },
      { at: LAND + 0.2, sound: 'roar', pitch: 1.05, shake: 0.35 },
    ],
    leave: [
      { at: 0.05, sound: 'roar', pitch: 1.5, gain: 0.7 },
      { at: 0.5, sound: 'creak', pitch: 0.9 },
      { at: 1.1, sound: 'creak', pitch: 0.7 },
      { at: 1.5, sound: 'leaves', pitch: 0.7 },
      { at: 1.95, sound: 'thud', shake: 0.3 },
      { at: 2.1, sound: 'bloom' },
      { at: 2.2, sound: 'song', gain: 0.7 },
    ],
  },
  kingpin: {
    enter: [
      ...Array.from({ length: 6 }, (_, i): Cue => ({
        at: 0.35 + i * 0.3,
        sound: 'tock',
        pitch: 0.95 + i * 0.09,
        shake: 0.08,
      })),
      { at: 2.7, sound: 'swish', pitch: 0.42 },
      { at: LAND, sound: 'boom', shake: 1 },
      { at: LAND + 0.24, sound: 'tock', pitch: 0.5, gain: 0.7 },
      { at: LAND + 0.5, sound: 'tock', pitch: 0.55, gain: 0.5 },
      { at: LAND + 0.72, sound: 'clank', pitch: 1.4 },
    ],
    leave: [
      { at: 0.45, sound: 'creak', pitch: 1 },
      { at: 0.95, sound: 'creak', pitch: 0.85 },
      { at: 1.4, sound: 'swish', pitch: 0.5 },
      { at: 1.8, sound: 'boom', shake: 1 },
      ...every(6, 1.86, 0.07, { sound: 'tock', pitch: 1.2 }),
      { at: 2.35, sound: 'clank', pitch: 1.6 },
      { at: 2.6, sound: 'clank', pitch: 1.9, gain: 0.5 },
    ],
  },
  hellbox: {
    enter: [
      ...every(4, 0.25, 0.3, { sound: 'letters', gain: 0.7 }),
      { at: 1.75, sound: 'boom', pitch: 0.8, shake: 1 },
      { at: 1.8, sound: 'clank', pitch: 0.7 },
      { at: 2.55, sound: 'hiss', pitch: 0.6 },
      ...every(4, 3, 0.24, { sound: 'clank', shake: 0.16 }),
      { at: LAND, sound: 'clank', pitch: 0.5, shake: 0.8 },
      { at: LAND + 0.2, sound: 'roar', pitch: 0.7, shake: 0.45 },
    ],
    leave: [
      { at: 0.1, sound: 'hiss' },
      { at: 0.4, sound: 'clank', pitch: 1.2, shake: 0.12 },
      { at: 0.75, sound: 'clank', pitch: 1.05, shake: 0.16 },
      { at: 1, sound: 'hiss', pitch: 1.4 },
      { at: 1.1, sound: 'clank', pitch: 0.9, shake: 0.2 },
      { at: 1.65, sound: 'boom', pitch: 0.75, shake: 1 },
      { at: 1.67, sound: 'pop' },
      ...every(5, 2.05, 0.22, { sound: 'letters', gain: 0.8 }),
    ],
  },
  bellows: {
    // Three breaths, each one bigger, and then what they were for.
    enter: [
      { at: 0.35, sound: 'swish', pitch: 1.7, gain: 0.35 },
      { at: 1.7, sound: 'breath', pitch: 1.5, gain: 0.7 },
      { at: 2.45, sound: 'breath', pitch: 1.15, gain: 0.9, shake: 0.1 },
      { at: 3.2, sound: 'breath', pitch: 0.8, shake: 0.2 },
      { at: 3.75, sound: 'creak', pitch: 1.3, shake: 0.15 },
      { at: LAND, sound: 'boom', shake: 0.9 },
      { at: LAND + 0.06, sound: 'claw', pitch: 1.4 },
      { at: LAND + 0.55, sound: 'hiss', pitch: 0.7, gain: 0.7 },
    ],
    leave: [
      { at: 0.15, sound: 'breath', pitch: 0.75 },
      { at: 0.7, sound: 'creak', pitch: 1.2, shake: 0.12 },
      { at: 1.0, sound: 'creak', pitch: 1.5, shake: 0.2 },
      { at: 1.25, sound: 'pop', shake: 1 },
      { at: 1.27, sound: 'boom', gain: 0.7 },
      { at: 1.4, sound: 'hiss', pitch: 1.3 },
      { at: 1.95, sound: 'swish', pitch: 1.2 },
      { at: 2.35, sound: 'swish', pitch: 1.5 },
    ],
  },
  hush: {
    // Nobody hears it come.
    enter: [
      { at: 0.5, sound: 'breath', gain: 0.5 },
      { at: 3.1, sound: 'lid', gain: 0.5 },
      { at: LAND, sound: 'breath', pitch: 0.7 },
    ],
    leave: [
      { at: 0.1, sound: 'song', pitch: 1 },
      { at: 0.8, sound: 'song', pitch: 1.122, shake: 0.1 },
      { at: 1.5, sound: 'song', pitch: 1.335, shake: 0.15 },
      { at: 2.2, sound: 'drone', shake: 0.35 },
    ],
  },
  verdict: {
    enter: [
      { at: 0.15, sound: 'song', pitch: 0.75, gain: 0.6 },
      { at: 1.15, sound: 'clank', pitch: 1.3, gain: 0.7, shake: 0.12 },
      { at: 1.5, sound: 'clank', pitch: 1.1, gain: 0.7, shake: 0.12 },
      { at: 2.3, sound: 'song', pitch: 1, gain: 0.7 },
      { at: 3.55, sound: 'swish', pitch: 0.4 },
      { at: LAND, sound: 'boom', shake: 1 },
      { at: LAND + 0.05, sound: 'clank', pitch: 0.6, gain: 0.8 },
      { at: LAND + 0.45, sound: 'creak', pitch: 0.6, shake: 0.1 },
    ],
    // For once the blank page weighs less.
    leave: [
      { at: 0.1, sound: 'creak', pitch: 0.7, shake: 0.2 },
      { at: 0.65, sound: 'creak', pitch: 0.5, shake: 0.25 },
      { at: 1.1, sound: 'clank', pitch: 0.7, shake: 0.5 },
      { at: 1.4, sound: 'clank', pitch: 0.6, shake: 0.6 },
      { at: 1.75, sound: 'breath', pitch: 0.7 },
      { at: 2.15, sound: 'pop', shake: 0.8 },
      { at: 2.17, sound: 'boom', pitch: 1.2, gain: 0.6 },
      { at: 2.2, sound: 'pages' },
      { at: 2.3, sound: 'song', pitch: 1.335, gain: 0.7 },
    ],
  },
  gutter: {
    // The floor itself is heard shaking and parting.
    enter: [
      { at: 0.75, sound: 'creak', pitch: 0.7, shake: 0.2 },
      { at: 1.5, sound: 'creak', pitch: 0.55, shake: 0.3 },
      { at: 2.45, sound: 'boom', pitch: 0.6, gain: 0.7, shake: 0.6 },
      ...[2.85, 3, 3.18, 3.3].map((at, i): Cue => ({
        at,
        sound: 'claw',
        pitch: 0.8 + i * 0.07,
        shake: 0.25,
      })),
      { at: 3.45, sound: 'creak', pitch: 0.42, shake: 0.2 },
      { at: LAND, sound: 'boom', shake: 0.8 },
      { at: LAND + 0.05, sound: 'pages' },
      { at: LAND + 0.18, sound: 'roar', pitch: 0.9, shake: 0.4 },
    ],
    leave: [
      { at: 0.05, sound: 'roar', pitch: 1.3 },
      ...[0.3, 0.55, 0.8, 1].map((at, i): Cue => ({ at, sound: 'pop', pitch: 1 + i * 0.12, shake: 0.12 })),
      { at: 1.15, sound: 'swish', pitch: 0.5 },
      { at: 1.57, sound: 'boom', pitch: 0.8, shake: 1 },
      { at: 1.62, sound: 'pages' },
      { at: 1.8, sound: 'skitter', gain: 0.6 },
    ],
  },
  piggy: {
    enter: [
      // Coins going in, then more than anyone could count.
      { at: 0.55, sound: 'tock', pitch: 1.9 },
      { at: 1.0, sound: 'tock', pitch: 1.7 },
      { at: 1.4, sound: 'letters', pitch: 1.6, gain: 0.7 },
      { at: 1.42, sound: 'thud', pitch: 1.3, gain: 0.5, shake: 0.1 },
      { at: 2.0, sound: 'letters', pitch: 1.4, gain: 0.8 },
      { at: 2.02, sound: 'thud', shake: 0.3 },
      { at: 2.6, sound: 'letters', pitch: 1.2 },
      { at: 2.62, sound: 'thud', pitch: 0.75, shake: 0.5 },
      { at: 3.3, sound: 'breath', pitch: 0.7 },
      { at: LAND, sound: 'boom', shake: 0.9 },
      { at: LAND + 0.2, sound: 'roar', pitch: 0.9, shake: 0.4 },
    ],
    leave: [
      { at: 0.1, sound: 'roar', pitch: 1.45, gain: 0.7 },
      { at: 0.75, sound: 'creak', pitch: 1.5 },
      { at: 1.15, sound: 'creak', pitch: 1.8 },
      { at: 1.5, sound: 'creak', pitch: 2.1 },
      { at: 1.9, sound: 'boom', shake: 0.9 },
      { at: 1.92, sound: 'letters', pitch: 1.5 },
      { at: 2.35, sound: 'letters', pitch: 1.8, gain: 0.7 },
      { at: 3.0, sound: 'tock', pitch: 1.9 },
    ],
  },
  dollop: {
    enter: [
      ...Array.from({ length: 4 }, (_, i): Cue => ({
        at: 0.35 + i * 0.34,
        sound: 'pop',
        pitch: 1.5 - i * 0.14,
        shake: 0.12,
      })),
      { at: 1.95, sound: 'splash', pitch: 0.5, gain: 0.5 },
      { at: 2.4, sound: 'breath', pitch: 0.6 },
      ...every(3, 2.55, 0.2, { sound: 'lid', pitch: 0.7 }),
      { at: 3.55, sound: 'swish', pitch: 0.5 },
      { at: LAND, sound: 'splash', pitch: 0.42, shake: 1 },
      { at: LAND + 0.03, sound: 'boom', pitch: 0.7, gain: 0.8 },
      { at: LAND + 0.4, sound: 'lid', pitch: 0.5 },
    ],
    leave: [
      { at: 0.05, sound: 'lid', pitch: 0.6 },
      ...Array.from({ length: 4 }, (_, i): Cue => ({
        at: 0.45 + i * 0.26,
        sound: 'pop',
        pitch: 0.8 + i * 0.2,
        shake: 0.25,
      })),
      { at: 1.3, sound: 'breath', pitch: 1.6 },
      { at: 1.65, sound: 'pop', pitch: 0.55, shake: 0.9 },
      { at: 1.67, sound: 'splash', pitch: 0.5 },
      { at: 1.8, sound: 'bloom' },
      { at: 2.4, sound: 'clank', pitch: 1.5, shake: 0.12 },
      { at: 2.6, sound: 'clank', pitch: 1.8, gain: 0.5 },
    ],
  },
  lampblack: {
    // One lid for each lamp that goes. See `goneBy` in lampLight.ts.
    enter: [
      ...every(3, 0.7, 0.42, { sound: 'lid', pitch: 1.15 }),
      { at: 2, sound: 'lid', pitch: 0.7, shake: 0.12 },
      { at: 2.5, sound: 'breath', pitch: 0.6 },
      { at: 3.1, sound: 'creak', pitch: 0.6 },
      { at: LAND - 0.2, sound: 'swish', pitch: 0.5 },
      { at: LAND, sound: 'boom', shake: 0.9 },
      { at: LAND + 0.03, sound: 'clank', pitch: 0.6 },
      { at: LAND + 0.18, sound: 'roar', pitch: 0.75, shake: 0.35 },
    ],
    leave: [
      { at: 0.05, sound: 'roar', pitch: 1.4, gain: 0.8 },
      { at: 0.4, sound: 'hiss', pitch: 0.7 },
      { at: 1, sound: 'hiss', pitch: 1.1, shake: 0.15 },
      { at: 1.75, sound: 'pop', shake: 0.8 },
      { at: 1.78, sound: 'boom', gain: 0.7 },
      { at: 1.85, sound: 'pages' },
      { at: 2.5, sound: 'clank', pitch: 1.5, gain: 0.6 },
    ],
  },
  maker: {
    enter: [
      ...Array.from({ length: 4 }, (_, i): Cue => ({
        at: 0.45 + i * 0.4,
        sound: 'thud',
        pitch: 1 - i * 0.08,
        shake: 0.45,
      })),
      { at: 2.1, sound: 'creak', pitch: 0.4, shake: 0.25 },
      { at: 3.15, sound: 'lid', pitch: 0.6 },
      { at: LAND, sound: 'drone', pitch: 0.75, shake: 0.5 },
    ],
    leave: [
      { at: 0.05, sound: 'drone', pitch: 0.8, shake: 0.5 },
      { at: 0.4, sound: 'creak', pitch: 0.6, shake: 0.15 },
      ...every(4, 0.8, 0.22, { sound: 'song', pitch: 1, gain: 0.5 }).map((cue, i) => ({
        ...cue,
        pitch: [1, 1.189, 1.335, 1.498][i],
      })),
      { at: 1.7, sound: 'breath', pitch: 0.6 },
      { at: 2.4, sound: 'lid', pitch: 0.6 },
      { at: RELEASE, sound: 'boom', pitch: 0.7, shake: 1 },
      { at: RELEASE + 0.03, sound: 'pop', pitch: 0.6 },
      { at: RELEASE + 0.08, sound: 'pages' },
      { at: RELEASE + 0.3, sound: 'bloom', pitch: 0.8 },
      ...every(7, RELEASE + 0.55, 0.24, { sound: 'pop', gain: 0.45 }).map((cue, i) => ({
        ...cue,
        pitch: 1.1 + i * 0.12,
      })),
      { at: RELEASE + 0.9, sound: 'song', pitch: 1.498 },
      { at: RELEASE + 2, sound: 'song', pitch: 2 },
    ],
  },
}
