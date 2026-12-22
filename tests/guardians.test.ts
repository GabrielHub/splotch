import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { enraged } from '../src/enemies.ts'
import { type Player, type Gimmick } from '../src/model.ts'
import { bosses, type Boss } from '../src/systems/bosses/index.ts'
import { step } from '../src/sim.ts'
import { bossRun } from './bossRun.ts'

const hero: Player = { id: 'p', name: 'Pulse', skin: 0, role: 'mage' }
const dt = 1 / 60
function arena<K extends Gimmick>(kind: K) {
  const game = bossRun(kind, [hero], 42)
  const world = ecs(game)
  const boss = world.gimmicks[kind][0] as Boss<K>
  const player = world.fighter(hero.id)!
  const escort = world.monsters.find((a) => a !== boss)!
  player.invuln = 0
  return { boss, game, player, escort, world }
}

test('Steam in the open maw cuts off future ranks without deleting living insects', () => {
  const { game, boss, player, world } = arena('monolith')
  step(game, {}, dt)
  assert.equal(boss.brood!.sent, 0)
  hurt(game, player.id, boss, 1, 'xb', 0, -1, { silent: true })
  assert.equal(boss.brood!.sent, 0)
  step(game, {}, boss.windup + 0.1)
  const alive = world.swarm.length
  assert.ok(alive > 0 && boss.brood!.sent > 0)
  hurt(game, player.id, boss, 1, 'xb', 0, -1)
  assert.equal(boss.brood!.sent, -1)
  assert.ok(boss.stun > 2 && boss.exposed! > 2 && !boss.armor)
  step(game, {}, 0.4)
  assert.equal(world.swarm.length, alive)
  assert.equal(boss.monolith.rake, 0)
})

test('a counter preserves its whole stagger before Phase II opens with claws even without a swarm', () => {
  const { boss, game, player } = arena('monolith')
  step(game, {}, dt)
  boss.hp = boss.maxHp / 2
  hurt(game, player.id, boss, 1, 'xb', 0, -1)
  const open = boss.stun
  step(game, {}, open - dt * 2)
  assert.ok(enraged(boss) && boss.stun > 0)
  assert.equal(boss.monolith.rake, 0)
  step(game, {}, dt * 4)
  assert.ok(boss.monolith.rake > 1)
  assert.equal(game.swarm.length, 0)
  step(game, {}, boss.monolith.rake + dt)
  assert.equal(boss.monolith.beat, 2)
})

test('claw lanes spare the middle, then phase II strikes there once, ignoring escorts', () => {
  const { boss, game, player, escort } = arena('monolith')
  Object.assign(boss, { x: 0, z: -6, dx: 0, dz: 1, hp: boss.maxHp / 2 })
  Object.assign(player, { x: 0, z: 0 })
  Object.assign(escort, { x: 2.85, z: 0 })
  boss.monolith.waiting = 1
  bosses(game, dt)
  assert.equal(boss.monolith.beat, 1)
  assert.ok(enraged(boss))
  bosses(game, boss.monolith.rake)
  assert.equal(player.hp, player.maxHp)
  assert.equal(escort.hp, escort.maxHp)
  assert.equal(boss.monolith.beat, 2)
  assert.ok(boss.monolith.rake > 0)
  bosses(game, boss.monolith.rake)
  assert.ok(player.hp < player.maxHp)
  assert.equal(game.events.filter((e) => e.kind === 'rake').length, 3)
  assert.equal(game.events.filter((e) => e.kind === 'hit').length, 1)
})
