import type { Mood } from '../hero.ts'
import { ENTRANCES, LOSSES, WINS } from './moves.ts'
import type { Move } from './pose.ts'

const draw = (list: readonly Move[], used: ReadonlySet<Move>, random: () => number) => {
  const fresh = list.filter((move) => !used.has(move))
  const from = fresh.length ? fresh : list
  return from[Math.floor(random() * from.length)]
}

// Who does what after a match. A winning team dances as one. Everyone who lost
// takes it their own way.
export function cast(moods: readonly (Mood | undefined)[], random = Math.random): (Move | undefined)[] {
  const shared = draw(WINS, new Set(), random)
  const used = new Set<Move>()
  const moves = moods.map((mood) => {
    if (!mood) return
    if (mood === 'win') return shared
    const move = draw(LOSSES, used, random)
    used.add(move)
    return move
  })
  // The last place is hard against the scoreboard, with no room to lie down.
  if (moves[3]?.sprawls && moods[1] === 'lose') [moves[1], moves[3]] = [moves[3], moves[1]]
  return moves
}

// Alternate a class's two entrances. `low` keeps to the one that drops in from
// above, where there is no room to come in from the side.
export class Doorman {
  private readonly turns = new Map<string, number>()
  next(role: string, low = false): Move {
    const pair = ENTRANCES[role] ?? ENTRANCES.mage
    if (low) return pair.find((move) => move.above) ?? pair[0]
    const turn = this.turns.get(role) ?? 0
    this.turns.set(role, turn + 1)
    return pair[turn % pair.length]
  }
}
