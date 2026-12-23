// Which model stands in for an actor: a fighter on the shared rig, a boss on
// the guardians' frame, or a carved figure with a frame of its own.
import type { BeastKind } from './beasts'
import type { Carved } from './carved'
import { Magpie, Penny } from './creatures/piggy'
import { Gutter } from './creatures/gutter'
import { Figure, isFigure } from './figures'
import { Guardian } from './guardian'
import { Hero } from './hero'

const beasts: readonly string[] = ['monolith', 'thicket'] satisfies BeastKind[]

export function carved(kind: string): Carved | undefined {
  if (kind === 'piggy') return new Penny()
  if (kind === 'magpie') return new Magpie()
  if (kind === 'gutter') return new Gutter()
  if (isFigure(kind)) return new Figure(kind)
  if (beasts.includes(kind)) return new Guardian(kind as BeastKind)
}
export const puppet = (a: ConstructorParameters<typeof Hero>[0]): Hero | Carved =>
  carved(a.kind ?? 'player') ?? new Hero(a)
