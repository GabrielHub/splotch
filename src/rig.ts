import { DANGLE } from './arsenal.ts'

// Bind pivots in art/fighter.py coordinates.
export const bind = {
  chest: [0, 330, 0],
  head: [0, 509, 0],
  armR: [-103, 422, 0],
  handR: [-162, 357, 8],
  armL: [103, 422, 0],
  handL: [162, 357, 8],
  thighR: [-48, 325, 0],
  shinR: [-72, 202, 0],
  footR: [-87, 121, 0],
  tail: [-70, 492, -96],
  thighL: [48, 325, 0],
  shinL: [72, 202, 0],
  footL: [87, 121, 0],
  coat: [0, 330, 0],
  sleeveL: [103, 422, 0],
  sleeveR: [-103, 422, 0],
  // Swing from the weapon. The hero moves both to where it carries them.
  charm: DANGLE,
  lamp: DANGLE,
  // Bends inside a rigid piece. Each shares its parent's origin, so anything
  // measured from the chest, elbow or neck stays where it was. See `hinges`.
  ribs: [0, 330, 0],
  fistL: [162, 357, 8],
  fistR: [-162, 357, 8],
  prop: [-162, 357, 8],
  crest: [0, 509, 0],
  // The eyes in the visor, and the signs that take their place. See visor.ts.
  eyes: [0, 509, 0],
  wince: [0, 509, 0],
  out: [0, 509, 0],
  glad: [0, 509, 0],
  // The hair of the brush staff.
  tuft: [-162, 357, 8],
}
export type Joint = keyof typeof bind
export const joints = Object.keys(bind) as Joint[]
