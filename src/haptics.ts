import { reagent } from './alchemy.ts'
import type { Game, GameEvent } from './model.ts'

// `low` is the heavy motor and `high` the light one.
export type Buzz = { ms: number; low: number; high: number }

const unit = (x: number) => Math.min(1, Math.max(0, x))
// How each element feels in the hand as it leaves: a rush, a roar, a snap
// and a slow push.
const ELEMENT: Record<string, Buzz> = {
  water: { ms: 110, low: 0.08, high: 0.24 },
  fire: { ms: 140, low: 0.22, high: 0.14 },
  spark: { ms: 45, low: 0.04, high: 0.5 },
  growth: { ms: 170, low: 0.26, high: 0.04 },
}

// What one event is worth to the player `id`, or nothing.
export function buzz(e: GameEvent, id: string, game: Pick<Game, 'actors'>): Buzz | undefined {
  if (e.kind === 'hit' && e.target === id) {
    const force = unit((e.value ?? 0) / 45)
    if (e.shock) return { ms: 190, low: 0.2, high: 0.8 }
    return { ms: 80 + 130 * force, low: 0.3 + 0.6 * force, high: 0.25 }
  }
  if (e.kind === 'death' && e.target === id) return { ms: 420, low: 1, high: 0.5 }
  if (e.owner === id) {
    if (e.kind === 'cast') {
      const feel = ELEMENT[reagent(e.spell) ?? ''] ?? { ms: 60, low: 0.12, high: 0.2 }
      const gain = e.heavy ? 1 + 0.8 * (e.charge ?? 0) : 0.4
      return { ms: feel.ms * (e.heavy ? 1.2 : 0.5), low: unit(feel.low * gain), high: unit(feel.high * gain) }
    }
    if (e.kind === 'death') return { ms: 90, low: 0.4, high: 0.3 }
    if (e.kind === 'hit' && !e.small && (e.value ?? 0) > 5)
      return { ms: 36, low: 0.05 + 0.25 * unit((e.value ?? 0) / 50), high: 0.2 }
  }
  // The ground carries a big blast to whoever stands near it.
  if (e.kind === 'impact' && !e.small && (e.heavy || e.hazard)) {
    const me = game.actors.find((a) => a.id === id)
    if (!me || me.hp <= 0) return
    const near = 1 - Math.hypot(me.x - e.x, me.z - e.z) / (e.r + 8)
    if (near > 0.1) return { ms: 60 + 110 * near, low: 0.55 * near, high: 0.1 * near }
  }
}

// A held spell strains against the hand as it fills.
export const strain = (charge: number): Buzz => ({
  ms: 110,
  low: 0.16 * unit(charge) ** 2,
  high: 0.05 + 0.24 * unit(charge),
})

export const weight = ({ low, high }: Buzz) => low + 0.6 * high
