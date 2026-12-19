import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { enraged } from '../src/enemies.ts'
import { type Player, type Gimmick } from '../src/model.ts'
import { bosses, type Boss } from '../src/systems/bosses/index.ts'
import { KILN } from '../src/systems/bosses/kiln.ts'
import { IRIS } from '../src/systems/bosses/overprint.ts'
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

test('Overprint fixes its aim for all three beats and a clean dodge opens the eye', () => {
  for (const clean of [true, false]) {
    const { boss, game, player } = arena('overprint')
    const eye = boss.overprint
    boss.hp = boss.maxHp / 2
    eye.next = game.time
    Object.assign(player, { x: -2.3, z: 1 })
    bosses(game, dt)
    assert.equal(eye.beat, 1)
    bosses(game, eye.pulse)
    assert.equal(player.hp, player.maxHp)
    assert.equal(eye.beat, 2)
    if (clean) player.x += IRIS.inside + 1
    bosses(game, eye.pulse)
    assert.equal(eye.x, -2.3)
    assert.equal(eye.beat, 3)
    player.x = eye.x
    bosses(game, eye.pulse)
    assert.equal(eye.beat, 0)
    assert.equal(player.hp === player.maxHp, clean)
    assert.equal(boss.exposed! > 0 && boss.stun > 0, clean)
    assert.equal(game.events.filter((e) => e.kind === 'iris').length, 3)
  }
})

test('white-hot Kiln commits three jets, a Water strike interrupts them, and hits do not stack', () => {
  for (const quench of [false, true]) {
    const { boss, game, player } = arena('kiln')
    boss.hp = boss.maxHp / 2
    Object.assign(player, { x: boss.x, z: boss.z + 1 })
    boss.kiln.heat = KILN.white
    bosses(game, dt)
    const delay = boss.kiln.vent
    assert.ok(delay > 1)
    if (quench) hurt(game, player.id, boss, 1, 'x', 0, -1)
    bosses(game, delay)
    assert.equal(game.events.filter((e) => e.kind === 'vent').length, quench ? 0 : 3)
    assert.equal(game.events.filter((e) => e.kind === 'hit' && e.target === player.id).length, quench ? 0 : 1)
    assert.equal(player.burn > 0, !quench)
    assert.equal(boss.kiln.shock > 0, quench)
  }
})

test('Dynamo never changes a committed beam and a single surviving pylon can fire a spoke', () => {
  const { game, boss, world } = arena('dynamo')
  const d = boss.dynamo
  d.next = game.time
  bosses(game, dt)
  boss.hp = boss.maxHp / 2
  bosses(game, d.beam)
  assert.equal(d.spokes, 0)
  const first = game.events.filter((e) => e.kind === 'zap')
  assert.ok(first.length > 0 && first.every((e) => e.target !== boss.id))
  for (const pylon of world.props.slice(1)) pylon.hp = 0
  d.next = game.time
  bosses(game, dt)
  assert.equal(d.spokes, 1)
  assert.ok(d.beam > 1)
  bosses(game, d.beam)
  assert.equal(game.events.filter((e) => e.kind === 'zap' && e.target === boss.id).length, 1)
})

test('Thicket lashes along ripe vines, keeps phase II after healing and staggers when a crop is cleared', () => {
  const { game, boss, player, world } = arena('thicket')
  boss.hp = boss.maxHp / 2
  bosses(game, dt)
  const pod = world.props[0]
  pod.prop.fill = 0.8
  bosses(game, dt)
  assert.equal(boss.thicket.thorns, 2)
  player.x = (boss.x + pod.x) / 2
  player.z = (boss.z + pod.z) / 2
  assert.ok(Math.hypot(pod.x - player.x, pod.z - player.z) > 3)
  for (const p of world.props) p.prop.fill = 1
  bosses(game, dt)
  assert.ok(player.root > 0 && boss.hp > boss.maxHp / 2)
  boss.thicket.next = game.time
  bosses(game, dt)
  assert.ok(enraged(boss) && !boss.stun)
  for (const p of world.props) hurt(game, player.id, p, 1e4, 'b', 0, 1)
  bosses(game, dt)
  assert.ok(boss.stun > 0 && boss.exposed! > 0)
  assert.equal(game.events.filter((e) => e.kind === 'fury').length, 1)
})
