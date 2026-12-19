import assert from 'node:assert/strict'
import { idle, type Game } from '../src/model.ts'
import { step } from '../src/sim.ts'
import { layout } from '../src/terrain.ts'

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
