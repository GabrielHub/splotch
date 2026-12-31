// The recipes for what flies off a blow. A throw says how many pieces leave and
// how hard, and a stuff says what they are and how they behave in the air. The
// two are combined when something happens, so every element answers every kind
// of blow. The dev lab tunes both while a fight runs.
import type { GameEvent } from '../model.ts'
import type { Book } from './flipbook.ts'

export type Throw = {
  count: number
  // Metres a second outward and up, and the shove along the way the blow went.
  out: number
  up: number
  along: number
  // The share of them that are the spell's own stuff. The rest are bare sparks.
  share: number
  // How many stone chips come with it.
  chips: number
}
export const THROWS = {
  hit: { count: 34, out: 7, up: 6.5, along: 6, share: 0.45, chips: 0 },
  cast: { count: 30, out: 4, up: 3, along: 8, share: 0.6, chips: 0 },
  dash: { count: 26, out: 6, up: 5, along: -8, share: 0.4, chips: 4 },
  impact: { count: 60, out: 7, up: 7, along: 0, share: 0.6, chips: 5 },
  blast: { count: 150, out: 11, up: 12, along: 0, share: 0.62, chips: 14 },
  death: { count: 130, out: 8, up: 9, along: 3, share: 0.72, chips: 0 },
  crack: { count: 40, out: 8, up: 7, along: 3, share: 0.2, chips: 40 },
  break: { count: 16, out: 6, up: 6, along: 2, share: 0.4, chips: 14 },
  dud: { count: 26, out: 5, up: 5, along: 0, share: 0.6, chips: 0 },
  back: { count: 150, out: 7, up: 9, along: 0, share: 0.7, chips: 0 },
} satisfies Record<string, Throw>
export type ThrowName = keyof typeof THROWS

export type Stuff = {
  // Metres a second lost to gravity, and the share of its pace lost to the air.
  gravity: number
  drag: number
  // How much of a fall it gives back. At 0 it stops where it lands.
  bounce: number
  // How far eddies carry it.
  curl: number
  // Half its height in metres, and how much longer it draws out with speed.
  size: number
  stretch: number
  // Seconds, before each piece varies.
  life: number
  // Pages turned a second. At 0 the book lasts as long as the piece.
  pages: number
  // Whether it gives light, and so blooms.
  lit: number
}
export const STUFFS: Record<Book, Stuff> = {
  spark: {
    gravity: 21,
    drag: 1.2,
    bounce: 0.4,
    curl: 0,
    size: 0.075,
    stretch: 0.16,
    life: 0.42,
    pages: 0,
    lit: 1,
  },
  ember: {
    gravity: -2.4,
    drag: 2.6,
    bounce: 0.2,
    curl: 9,
    size: 0.085,
    stretch: 0,
    life: 0.95,
    pages: 0,
    lit: 1,
  },
  drop: {
    gravity: 20,
    drag: 0.4,
    bounce: 0,
    curl: 0,
    size: 0.085,
    stretch: 0.05,
    life: 0.75,
    pages: 14,
    lit: 0.6,
  },
  blot: {
    gravity: 22,
    drag: 0.5,
    bounce: 0,
    curl: 0,
    size: 0.1,
    stretch: 0.03,
    life: 0.95,
    pages: 12,
    lit: 0,
  },
  chip: {
    gravity: 24,
    drag: 0.3,
    bounce: 0.42,
    curl: 0,
    size: 0.105,
    stretch: 0,
    life: 0.85,
    pages: 15,
    lit: 0,
  },
  leaf: {
    gravity: 5.5,
    drag: 3.4,
    bounce: 0,
    curl: 7,
    size: 0.12,
    stretch: 0,
    life: 1.15,
    pages: 11,
    lit: 0,
  },
  zig: { gravity: 0, drag: 6, bounce: 0.5, curl: 24, size: 0.17, stretch: 0, life: 0.3, pages: 26, lit: 1 },
  flake: {
    gravity: 15,
    drag: 1.4,
    bounce: 0.45,
    curl: 0,
    size: 0.095,
    stretch: 0,
    life: 0.7,
    pages: 13,
    lit: 0.7,
  },
}
// Counts the changes the lab has made, so the shader's copy keeps up.
export const edition = { value: 0 }
export const retune = () => void edition.value++

// What a school of spells is made of.
const made: Record<string, Book> = {
  flame: 'ember',
  meteor: 'ember',
  tide: 'drop',
  frost: 'flake',
  bolt: 'zig',
  vine: 'leaf',
}
// Water is ice before it lands on a frozen stage.
export const stuffOf = (school: string, icy = false): Book => {
  const stuff = made[school] ?? 'spark'
  return stuff === 'drop' && icy ? 'flake' : stuff
}
// Fire keeps the colors it burns in, whoever cast it.
export const HOT = '#ff5a18'

// Which throw an event calls for, if any.
export function throwOf({ kind, heavy, hazard }: GameEvent): ThrowName | undefined {
  if (kind === 'spawn') return heavy ? 'back' : undefined
  if (kind === 'impact') return heavy || hazard ? 'blast' : 'impact'
  return kind in THROWS ? (kind as ThrowName) : undefined
}
