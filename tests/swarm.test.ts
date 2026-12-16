import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { Registry } from '../src/ecs/registry.ts'
import { createGame, createBossPractice, step } from '../src/sim.ts'
import { hurt, preview } from '../src/combat.ts'
import { distance } from '../src/collision.ts'
import { idle, SWARM_LIMIT, type Player } from '../src/model.ts'
import { encodeState, decodeMessage } from '../src/protocol.ts'
import { tileAt } from '../src/terrain.ts'

const player: Player = { id: 'p', name: 'Kit', skin: 0, role: 'warrior' }
const dt = 1 / 60

test('component changes update existing joins, and batch destruction preserves survivor order', () => {
  const world = new Registry<{ position: { x: number }; health: { hp: number }; seeking: object }>()
  const active = world.query('position', 'seeking')
  const a = world.spawn({ id: 'a', x: 1, hp: 3 }, 'position', 'health')
  const b = world.spawn({ id: 'b', x: 2 }, 'position')
  const c = world.spawn({ id: 'c', x: 3, hp: 5 }, 'position', 'health')
  const damageable = world.query('health')
  assert.deepEqual(damageable, [a, c])
  world.add(b, 'seeking', {})
  assert.deepEqual(active, [b])
  active[0].x += 2
  assert.equal(world.get('b', 'position')?.x, 4)
  world.detach(b, 'seeking')
  assert.equal(active.length, 0)
  world.add(b, 'health', { hp: 4 })
  assert.deepEqual(damageable, [a, b, c])
  for (const row of damageable) if (row.hp <= 4) world.destroy(row)
  assert.equal(damageable.length, 3)
  world.flush()
  assert.deepEqual(damageable, [c])
  assert.equal(world.size, 1)
  const replacement = world.spawn({ id: 'b', x: 7 }, 'position')
  world.remove([b])
  assert.equal(world.get('b', 'position'), replacement)
})

test('the actual third wave locks its aim, releases individual bodies and keeps spawning regular foes', () => {
  const game = createGame('horde', [player], 42)
  const w = ecs(game)
  for (let n = 0; n < 2; n++) {
    w.remove(w.monsters)
    game.remaining = 0
    step(game, {}, 3.56)
  }
  const [boss] = w.spawners
  assert.equal(boss.name, 'Monolith')
  assert.equal(boss.brood.sent, 0)
  const pending = game.remaining,
    bearing = [boss.dx, boss.dz]
  step(game, { p: { ...idle(), mx: 1 } }, boss.windup * 0.55)
  assert.deepEqual([boss.dx, boss.dz], bearing)
  assert.equal(w.swarm.length, 0)
  step(game, {}, boss.windup + 0.06)
  assert.ok(w.rushing.length > 1 && !w.hunters.length)
  step(game, {}, 1.25)
  assert.ok(game.remaining < pending)
  assert.ok(w.swarm.length >= 500 && w.hunters.length > 0)
  assert.equal(new Set(w.swarm.map((b) => b.id)).size, w.swarm.length)
  assert.ok(w.swarm.every((b) => b.maxHp === 1 && tileAt(game, b) && !('queue' in b)))
  assert.equal(w.solid.length, game.actors.length)
  assert.equal(w.bodies.length, w.solid.length + w.swarm.length)

  // Rebuild mid-volley, with a reinforcement between ranks and some
  // insects already hunting. Contacts and cover breaks must replay exactly.
  const resumed = structuredClone(game)
  assert.deepEqual(
    ecs(resumed).bodies.map((a) => a.id),
    w.bodies.map((a) => a.id),
  )
  step(game, {}, 2)
  step(resumed, {}, 2)
  assert.deepEqual(resumed, game)
})

test('a one-HP body can die alone, survivors converge and bite, and a spin clears the wave after the boss dies', () => {
  const g = createBossPractice(player, 42)
  const [me, boss] = g.actors
  step(g, {}, 2.35)
  const [first, second] = g.swarm
  const total = g.swarm.length
  assert.ok(total >= 500)
  hurt(g, me.id, first, 1, 'ink', 0, 1)
  hurt(g, me.id, first, 1, 'ink', 0, 1)
  assert.equal(first.hp, 0)
  assert.equal(second.hp, 1)
  assert.equal(me.kills, 1)
  hurt(g, me.id, boss, boss.maxHp, 'ink', 0, 1)
  step(g, {}, 2.4)
  assert.equal(g.phase, 'playing')
  assert.equal(ecs(g).spawners.length, 0)
  assert.equal(g.swarm.length, total - 1)
  assert.ok(me.hp < me.maxHp)
  assert.deepEqual([me.x, me.z], [0, 2])
  assert.ok(g.swarm.filter((b) => distance(b, me) < 3).length > total * 0.95)
  step(g, { p: { ...idle(), press: ['x', 'b'], heavy: true } }, 0.2)
  step(g, {}, dt)
  assert.equal(g.swarm.length, 0)
  assert.equal(me.swarmKills, total)
  assert.equal(me.damage, total + boss.maxHp)
  assert.equal(g.winner, me.id)
  assert.equal(g.phase, 'over')
  assert.ok(g.paint.length < total / 4)
  assert.equal(
    g.events.reduce((sum, e) => sum + (e.small ? e.value! : 0), 0),
    total - 1,
  )
  assert.equal(ecs(g).hunters.length, 0)
})

test('a Ranger can pick off one bug, scorch a group with Fire and clear the cluster with Double Fire', () => {
  const g = createBossPractice({ ...player, role: 'ranger' }, 42)
  step(g, {}, 2.3)
  const count = g.swarm.length
  const dart = structuredClone(g)
  step(dart, { p: { ...idle(), light: true } }, 0.08)
  step(dart, {}, 0.11)
  assert.equal(dart.swarm.length, count - 1)

  step(g, { p: { ...idle(), light: true, press: ['b'] } }, 0.08)
  step(g, {}, 0.11)
  const afterImpact = g.swarm.length
  assert.ok(afterImpact < count)
  const scorched = g.swarm.find((b) => b.fieldHeat && b.hp < 1)
  assert.ok(scorched && scorched.hp > 0)
  assert.ok(g.swarm.some((b) => b.hp === 1))
  const packet = decodeMessage(
    encodeState({ type: 'state', data: g, first: false, ack: { p: { seq: 7, held: 1 } } }),
  )
  assert.ok(packet.type === 'state')
  const remote = packet.data.swarm.find((b) => b.id === scorched.id)
  assert.ok(remote && remote.hp > 0 && remote.fieldHeat)
  assert.equal(remote.burn, 0) // Heat alone must not preview a fire reaction.
  step(g, {}, 0.35)
  assert.ok(g.swarm.length > 0 && g.swarm.length < afterImpact)
  const fireAlone = structuredClone(g)
  step(fireAlone, {}, 0.38)
  step(fireAlone, {}, 2)
  assert.ok(fireAlone.swarm.length > 0)
  step(g, { p: { ...idle(), heavy: true, press: ['b', 'b'] } }, 0.38)
  step(g, {}, 2)
  assert.equal(g.swarm.length, 0)
  assert.equal(g.actors[0].swarmKills, count)
})

test('overlapping volleys retain the old swarm, cap the crowd, and produce compact aimable snapshots', () => {
  const g = createBossPractice({ ...player, role: 'ranger' }, 35)
  const w = ecs(g),
    [boss] = w.spawners
  const [me] = g.actors
  me.invuln = 30
  step(g, {}, 2.45)
  const original = [...w.swarm]
  boss.brood.next = g.time
  boss.brood.width = SWARM_LIMIT
  step(g, {}, 1.36)
  assert.equal(w.swarm.length, SWARM_LIMIT)
  assert.ok(original.every((b, i) => b === w.swarm[i]))
  assert.ok(w.rushing.length > 0 && w.hunters.length > 0)
  const payload = encodeState({ type: 'state', data: g, first: false, ack: { p: { seq: 7, held: 1 } } })
  assert.ok(payload.length < 65536)
  const packet = decodeMessage(payload)
  assert.ok(packet.type === 'state')
  assert.deepEqual(packet.ack.p, { seq: 7, held: 1 })
  const view = packet.data
  assert.equal(view.swarm.length, SWARM_LIMIT)
  for (const [i, b] of view.swarm.entries()) {
    assert.equal(b.id, w.swarm[i].id)
    assert.ok(distance(b, w.swarm[i]) < 0.002)
    assert.equal(b.hp, 1)
  }
  const target = view.swarm[0],
    shooter = view.actors[0]
  const d = distance(shooter, target)
  Object.assign(shooter, { attack: 'light', dx: (target.x - shooter.x) / d, dz: (target.z - shooter.z) / d })
  const end = preview(view, shooter)!
  assert.ok(end && distance(shooter, end) <= d)
  assert.equal(ecs(view).swarm.length, SWARM_LIMIT)
})
