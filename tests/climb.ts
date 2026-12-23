import assert from 'node:assert/strict'
import { idle, type Element, type Game } from '../src/model.ts'
import { step } from '../src/sim.ts'
import { DRAFT, VOTE_KEYS } from '../src/systems/cards.ts'
import { bossFall, climb, RIDE, type Place } from '../src/systems/tower.ts'

// Wait for a felled boss to finish falling.
export function watchFall(game: Game) {
  assert.equal(game.phase, 'playing')
  assert.ok(game.timer > 0)
  step(game, {}, bossFall(game.wave) + 0.05)
}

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

// Step onto the deck with real input, wait for it to leave and ride it up.
export function walkToLift(game: Game, who = game.actors[0]) {
  const wave = game.wave
  for (let i = 0; i < 720 && game.phase === 'exit'; i++) {
    const d = Math.hypot(who.x, who.z) || 1
    step(game, { [who.id]: { ...idle(), mx: -who.x / d, mz: -who.z / d } }, 1 / 60)
  }
  assert.equal(game.phase, 'ascend')
  assert.equal(game.wave, wave)
  for (let i = 0; i < 60 * RIDE + 2 && game.phase === 'ascend'; i++) step(game, {}, 1 / 60)
  assert.equal(game.wave, wave + 1)
  assert.equal(game.phase, 'intro')
}

// The first seed from here on whose run opens on this stage.
export function opening(place: Place, seed = 0) {
  while (climb(seed)[0] !== place) seed++
  return seed
}
