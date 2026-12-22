import type { Mood } from '../hero.ts'
import { ENTRANCES, EXITS, LOSSES, WINS } from './moves.ts'
import type { Move } from './pose.ts'

const draw = (list: readonly Move[], used: ReadonlySet<Move>, random: () => number) => {
  const fresh = list.filter((move) => !used.has(move))
  const from = fresh.length ? fresh : list
  return from[Math.floor(random() * from.length)]
}

// How low a fighter in each place may go and still be seen: 0 stays standing,
// 1 may sit, 2 may lie down. The back of a group is hidden from the waist down,
// and whoever stands beside the scoreboard has no room to fall over.
const TEAM = [1, 2, 0, 0],
  RIVALS = [0, 1, 2, 0]

// Who does what after a match. A winning team dances as one. Everyone who lost
// takes it their own way.
export function cast(
  moods: readonly (Mood | undefined)[],
  together = true,
  random = Math.random,
): (Move | undefined)[] {
  const shared = draw(WINS, new Set(), random)
  const used = new Set<Move>()
  const room = moods.map((_, i) => (moods.length === 1 ? 2 : ((together ? TEAM : RIVALS)[i] ?? 0)))
  const moves = moods.map((mood) => (mood === 'win' ? shared : undefined))
  // Those with the least room choose first, which leaves the rest a move each.
  const order = moods.map((_, i) => i).sort((a, b) => room[a] - room[b])
  for (const i of order) {
    if (moods[i] !== 'lose') continue
    const fits = LOSSES.filter(({ low = 0 }) => low <= room[i])
    const move = draw(fits, used, random)
    used.add(move)
    moves[i] = move
  }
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

// One fighter makes way for another. They never cross: whoever comes in from
// the side finds the last one gone up, and the other way round. In a lane too
// narrow for that, with no `enter` given, both use the sky one after the other.
// `wait` is how long the new one holds back.
export function handover(role: string, enter?: Move): { exit: Move; wait: number } {
  const { up, side } = EXITS[role] ?? EXITS.mage
  if (!enter) return { exit: up, wait: 0.36 }
  return enter.above ? { exit: side, wait: 0.15 } : { exit: up, wait: 0.2 }
}
