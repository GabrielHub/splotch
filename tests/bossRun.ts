import type { Difficulty, Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { reinforcements } from '../src/systems/match.ts'
import { asBoss, bossWave, jump } from '../src/lab/sim.ts'

// A Horde run opened on the boss wave a guardian holds, as the dev lab's
// `?boss=` opens one, on the floor of `wave` when given. The wave starts
// through the real wave start before any time passes, so the boss stands
// as it arrives.
export function bossRun(
  kind: string,
  roster: Player[],
  seed = 3,
  difficulty: Difficulty = 'normal',
  wave?: number,
) {
  const game = createGame('horde', roster, seed, difficulty)
  jump(game, bossWave(game, asBoss(kind), wave))
  reinforcements(game, 0)
  step(game, {}, game.timer)
  return game
}
