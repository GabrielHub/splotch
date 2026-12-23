// Which model stands in for an actor: a fighter on the shared rig, a boss on
// the guardians' frame, or a carved figure with a frame of its own.
import type { BeastKind } from './beasts'
import type { Carved } from './carved'
import { Figure, isFigure } from './figures'
import { Guardian } from './guardian'
import { Hero } from './hero'
import { Drip } from './creatures/drip'
import { Hellbox } from './creatures/hellbox'
import { Hush, Note } from './creatures/hush'
import { Kingpin } from './creatures/kingpin'
import { Monolith } from './creatures/monolith'
import { Thicket } from './creatures/thicket'
import { Coil, Undertow } from './creatures/undertow'

const creatures: Record<string, (new (kind: string) => Carved) | undefined> = {
  coil: Coil,
  drip: Drip,
  embernote: Note,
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
const beasts: readonly string[] = ['monolith', 'thicket'] satisfies BeastKind[]

export function carved(kind: string): Carved | undefined {
  const made = creatures[kind]
  if (made) return new made(kind)
  if (isFigure(kind)) return new Figure(kind)
  if (beasts.includes(kind)) return new Guardian(kind as BeastKind)
}
export const puppet = (a: ConstructorParameters<typeof Hero>[0]): Hero | Carved =>
  carved(a.kind ?? 'player') ?? new Hero(a)
