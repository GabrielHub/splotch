// A boss module loaded before the simulation, as the HUD and the effects do,
// must still find the seam whole. Keep this import first.
import { KILN } from '../src/systems/bosses/kiln.ts'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { createGame, step } from '../src/sim.ts'

test('a boss module loaded first still equips its boss and guides the bots', () => {
  const team = ['p', 'q'].map((id, i) => ({ id, name: id, skin: i, role: 'mage' as const, bot: i > 0 }))
  const game = createGame('horde', team, 3, 'normal', { boss: 'kiln' })
  const boss = game.actors.find((a) => a.kind === 'kiln')!
  assert.ok(boss.kiln)
  for (let i = 0; i < 30; i++) step(game, {}, 1 / 30)
  assert.ok(boss.kiln.heat > 0 && boss.kiln.heat < KILN.white)
  assert.equal(ecs(game).team.length, 2)
})
