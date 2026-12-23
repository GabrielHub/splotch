// Which model stands in for an actor: a fighter on the shared rig, a
// sculpted creature with a frame of its own, or an older carved figure.
import type { Carved } from './carved'
import { Figure, isFigure } from './figures'
import { Hero } from './hero'
import { Bellows } from './creatures/bellows'
import { Dollop, Slime } from './creatures/dollop'
import { Drip } from './creatures/drip'
import { Gutter } from './creatures/gutter'
import { Hellbox } from './creatures/hellbox'
import { Hush, Note } from './creatures/hush'
import { Kingpin } from './creatures/kingpin'
import { Lampblack, Moth } from './creatures/lampblack'
import { Monolith } from './creatures/monolith'
import { Magpie, Penny } from './creatures/piggy'
import { Thicket } from './creatures/thicket'
import { Coil, Undertow } from './creatures/undertow'
import { Pan, Verdict } from './creatures/verdict'

const creatures: Record<string, (new (kind: string) => Carved) | undefined> = {
  bellows: Bellows,
  coil: Coil,
  dollop: Dollop,
  drip: Drip,
  embernote: Note,
  emberslime: Slime,
  gutter: Gutter,
  hellbox: Hellbox,
  hush: Hush,
  kingpin: Kingpin,
  lampblack: Lampblack,
  magpie: Magpie,
  monolith: Monolith,
  moth: Moth,
  pan: Pan,
  piggy: Penny,
  rootnote: Note,
  rootslime: Slime,
  sparknote: Note,
  sparkslime: Slime,
  thicket: Thicket,
  tidenote: Note,
  tideslime: Slime,
  undertow: Undertow,
  verdict: Verdict,
}

export function carved(kind: string): Carved | undefined {
  const made = creatures[kind]
  if (made) return new made(kind)
  if (isFigure(kind)) return new Figure(kind)
}
export const puppet = (a: ConstructorParameters<typeof Hero>[0]): Hero | Carved =>
  carved(a.kind ?? 'player') ?? new Hero(a)
