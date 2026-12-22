import assert from 'node:assert/strict'
import { idle, type Element, type Game } from '../src/model.ts'
import { step } from '../src/sim.ts'
import { DRAFT, VOTE_KEYS } from '../src/systems/cards.ts'
import { layout } from '../src/terrain.ts'

// Everyone backs the left or right card, using real input.
export function settleDraft(game: Game, side = 0) {
  assert.equal(game.phase, 'draft')
  const card = game.draft!.offer[side]
  const inputs = Object.fromEntries(
    game.actors.map((a) => [a.id, { ...idle(), press: [VOTE_KEYS[side]] as Element[] }]),
  )
  step(game, inputs, DRAFT.settle + DRAFT.linger + 0.1)
  assert.equal(game.phase, 'exit')
  assert.equal(game.cards.at(-1), card)
  return card
}

// Walk up the centre lane using real input, including on offset approaches.
export function walkToLift(game: Game, who = game.actors[0]) {
  const { lift } = layout(game)
  const wave = game.wave
  for (let i = 0; i < 360 && game.phase === 'exit'; i++) {
    const mx = lift.x - who.x
    const mz = lift.z - who.z
    const d = Math.hypot(mx, mz) || 1
    step(game, { [who.id]: { ...idle(), mx: mx / d, mz: mz / d } }, 1 / 60)
  }
  assert.equal(game.wave, wave + 1)
  assert.equal(game.phase, 'intro')
}
