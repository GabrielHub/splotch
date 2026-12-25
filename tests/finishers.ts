import {
  COMBO_SECONDS,
  FINISHERS,
  type Actor,
  type Element,
  type Game,
  type Reaction,
  type Spell,
} from '../src/model.ts'

// Give isolated delivery tests the hand and reaction for the spell they
// exercise. The end-to-end tests earn the same windows by landing casts.
export function loadSpell(game: Game, a: Actor, spell: Spell) {
  for (const [pair, row] of Object.entries(FINISHERS)) {
    for (const [follow, result] of Object.entries(row)) {
      if (result !== spell) continue
      a.combo = pair as Reaction
      a.comboUntil = game.time + COMBO_SECONDS
      a.queue = [...follow] as Element[]
      return
    }
  }
  a.queue = [...spell] as Element[]
}
