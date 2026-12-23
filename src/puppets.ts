// Which model stands in for an actor: a fighter on the shared rig, a
// sculpted creature with a frame of its own, or an older carved figure.
import type { Carved } from './carved'
import { Figure, isFigure } from './figures'
import { Hero } from './hero'
import { Bellows } from './creatures/bellows'
import { Drip } from './creatures/drip'
import { Gutter } from './creatures/gutter'
import { Hellbox } from './creatures/hellbox'
import { Hush, Note } from './creatures/hush'
import { Kingpin } from './creatures/kingpin'
import { Monolith } from './creatures/monolith'
import { Thicket } from './creatures/thicket'
import { Coil, Undertow } from './creatures/undertow'

const creatures: Record<string, (new (kind: string) => Carved) | undefined> = {
  bellows: Bellows,
  coil: Coil,
  drip: Drip,
  embernote: Note,
  gutter: Gutter,
  hellbox: Hellbox,
  hush: Hush,
  kingpin: Kingpin,
  monolith: Monolith,
  rootnote: Note,
  sparknote: Note,
  thicket: Thicket,
  tidenote: Note,
  undertow: Undertow,
}

export function carved(kind: string): Carved | undefined {
  const made = creatures[kind]
  if (made) return new made(kind)
  if (isFigure(kind)) return new Figure(kind)
}
export const puppet = (a: ConstructorParameters<typeof Hero>[0]): Hero | Carved =>
  carved(a.kind ?? 'player') ?? new Hero(a)
