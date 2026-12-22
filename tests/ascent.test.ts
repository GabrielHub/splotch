import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { rideTime } from '../src/ascent.ts'
import { createGame } from '../src/sim.ts'
import { FLOOR_WAVES, RIDE, introSeconds } from '../src/systems/tower.ts'

test('the ride is not over until the phase turns, even when its timer rounds to nothing', () => {
  const game = createGame('horde', [{ id: 'p', name: 'p', role: 'mage', skin: 0 }])
  game.wave = FLOOR_WAVES
  game.phase = 'ascend'
  for (const timer of [0.001, 0, -0.01]) {
    game.timer = timer
    assert.ok(rideTime(game)! < RIDE, String(timer))
  }
  game.wave++
  game.phase = 'intro'
  game.timer = introSeconds(game.wave)
  assert.equal(rideTime(game), RIDE)
})
