import assert from 'node:assert/strict'
import { ecs } from '../src/ecs/world.ts'
import { idle, type Game } from '../src/model.ts'
import { step } from '../src/sim.ts'
import { LEVER, REVEAL, type Station } from '../src/systems/chests.ts'
import { bossFall, climb, RIDE, type Place } from '../src/systems/tower.ts'

// Wait for a felled boss to finish falling.
export function watchFall(game: Game) {
  assert.equal(game.phase, 'playing')
  assert.ok(game.timer > 0)
  step(game, {}, bossFall(game.wave) + 0.05)
}

// Everyone walks up to one station, with real input, and waits there.
export function settleDraft(game: Game, station: Station = 0) {
  assert.equal(game.phase, 'draft')
  const { offer, spots } = game.draft!
  const held = game.cards
  const { humans } = ecs(game)
  for (const [i, a] of humans.entries()) {
    // A stride away and to one side, so nobody has to cross the whole court.
    a.x = spots[station].x + (i - 1) * 0.5
    a.z = spots[station].z + 2.4
  }
  // Head for the station and stop beside it, as a player would.
  const walk = () =>
    Object.fromEntries(
      humans.map((a) => {
        const [dx, dz] = [spots[station].x - a.x, spots[station].z - a.z]
        const d = Math.hypot(dx, dz)
        return [a.id, d > 1.6 ? { ...idle(), mx: dx / d, mz: dz / d } : idle()]
      }),
    )
  for (let i = 0; i < 600 && game.draft!.won === undefined; i++) step(game, walk(), 1 / 60)
  assert.equal(game.draft!.won, station)
  const card = station === LEVER ? undefined : offer[station]
  assert.deepEqual(game.cards, card ? [...held, card] : held)
  return card
}

// Watch the chest open, then ride up. Neither needs any input.
export function rideUp(game: Game) {
  const wave = game.wave
  step(game, {}, REVEAL[game.draft!.won!] + 0.05)
  assert.equal(game.phase, 'ascend')
  assert.equal(game.draft, undefined)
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
