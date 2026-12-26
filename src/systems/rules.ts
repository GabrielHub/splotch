import type { Game, Reagent } from '../model.ts'

// Cost is per release, regardless of mix, charge or number of projectiles.
export const MANA = { max: 100, light: 8, heavy: 12, perSecond: 96 }
// A Mage's held stream: seconds between beats, their cost and damage, how
// long a tap still runs, the climb to full pressure and the pause after.
export const POUR = { beat: 0.15, mana: 3, power: 8.5, least: 0.4, rise: 0.9, rest: 0.22 }
// How long any landed blow breaks a monster's stride.
export const STAGGER = 0.1
export const DASH_COOLDOWN = 1.4

// `heed` is how many seconds ahead a rival sees what the stage has coming.
export const rivals = {
  easy: {
    pace: 0.74,
    aimTime: 0.08,
    recovery: 0.88,
    heed: 0,
    opening: 1.4,
    hp: 0.81,
    strafe: 0.46,
    mixes: [0.62, 0.94, 1],
  },
  normal: {
    pace: 0.93,
    aimTime: 0.22,
    recovery: 0.39,
    heed: 0.45,
    opening: 0.6,
    hp: 0.95,
    strafe: 0.8,
    mixes: [0.34, 0.77, 0.96],
  },
  hard: {
    pace: 1,
    aimTime: 1,
    recovery: 0.05,
    heed: 0.6,
    opening: 0,
    hp: 1,
    strafe: 1,
    mixes: [0.21, 0.68, 0.89],
  },
}
export function rand(game: Game) {
  game.seed = (Math.imul(game.seed, 1664525) + 1013904223) >>> 0
  return game.seed / 4294967296
}

// Horde's counter wheel: each element beats the one it points at.
export const BEATS: Record<Reagent, Reagent> = {
  water: 'fire',
  fire: 'growth',
  growth: 'spark',
  spark: 'water',
}
// The wheel read the other way: what to bring against each element.
export const COUNTERS = Object.fromEntries(Object.entries(BEATS).map(([a, b]) => [b, a])) as Record<
  Reagent,
  Reagent
>
export const WEAK_BOOST = 1.5
export const RESIST_SCALE = 0.5
// A plain elemental hit primes a monster. A different element sets it off.
export const MARK_SECONDS = 2.5
export const DETONATION_BOOST = 1.6
export const CRACK_STUN = 1.4
export const EXPOSED_SECONDS = 4
export const EXPOSED_BOOST = 1.25

export type Matchup = 'weak' | 'resist' | undefined
// A reaction passes both of its ingredients and is never resisted.
export function matchup(affinity?: Reagent, element?: Reagent, second?: Reagent): Matchup {
  if (!affinity || !element) return
  if (BEATS[element] === affinity || (second && BEATS[second] === affinity)) return 'weak'
  if (!second && element === affinity) return 'resist'
}
