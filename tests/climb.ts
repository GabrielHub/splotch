import assert from 'node:assert/strict'
import { idle, type Game } from '../src/model.ts'
import { step } from '../src/sim.ts'
import { RIDE } from '../src/systems/tower.ts'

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
