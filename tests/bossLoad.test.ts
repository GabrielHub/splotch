// A boss module loaded before the simulation, as the HUD and the effects do,
// must still find the seam whole. Keep this import first.
import { KNELL } from '../src/systems/bosses/knell.ts'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { step } from '../src/sim.ts'
import { bossRun } from './bossRun.ts'

test('a boss module loaded first still equips its boss and guides the bots', () => {
  const team = ['p', 'q'].map((id, i) => ({ id, name: id, skin: i, role: 'mage' as const, bot: i > 0 }))
  const game = bossRun('knell', team)
  const boss = game.actors.find((a) => a.kind === 'knell')!
  assert.ok(boss.knell)
  for (let i = 0; i < 30; i++) step(game, {}, 1 / 30)
  assert.ok(boss.knell.leap > 0 && boss.knell.heat < KNELL.hot)
  assert.equal(ecs(game).team.length, 2)
})
