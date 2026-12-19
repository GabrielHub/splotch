import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { floorCards } from '../src/floorCards.ts'
import { contact, radius } from '../src/collision.ts'
import { ecs } from '../src/ecs/world.ts'
import { bossWave, cull, jump } from '../src/lab/sim.ts'
import { broken, idle, type Game } from '../src/model.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { Series } from '../src/results.ts'
import { createGame, predictMotion, step } from '../src/sim.ts'
import { FLOORS, FLOOR_WAVES, floorSeed } from '../src/systems/tower.ts'
import { active, layout, tileAt } from '../src/terrain.ts'
import { walkToLift } from './climb.ts'

const lead = { id: 'p1', role: 'mage', name: 'Kit', skin: 1, gear: 2 } as const
const dt = 1 / 60

function reconnect(game: Game) {
  const packet = decodeMessage(encodeState({ type: 'state', first: true, data: game, ack: {} }))
  assert.ok(packet.type === 'state')
  return packet.data
}

test('floor and boss introductions freeze the whole fight and discard discrete inputs', () => {
  const game = createGame('horde', [lead], 7)
  const encoder = createStateEncoder()
  const decoder = createStateDecoder()
  const sync = (first: boolean) => {
    const frame = decoder.decode(encoder.encode({ type: 'state', data: game, first, ack: {} }))
    assert.ok(frame.type === 'state')
    assert.equal(frame.data.phase, game.phase)
    assert.equal(frame.data.layout, game.layout)
    assert.ok(Math.abs(frame.data.timer - game.timer) < 0.001)
    return frame.data
  }
  const input = idle()
  input.press = ['x']
  input.mx = 1
  input.dash = true
  for (const boss of [false, true]) {
    if (boss) {
      jump(game, bossWave(game, 'dynamo', 10))
      step(game, {}, dt)
    }
    assert.equal(game.phase, 'intro')
    sync(!boss)
    const snapshot = structuredClone(game)
    step(game, { p1: input }, game.timer / 2)
    assert.deepEqual(game.actors, snapshot.actors)
    assert.equal(game.time, snapshot.time)
    assert.equal(game.seed, snapshot.seed)
    const wire = sync(false)
    const hero = structuredClone(wire.actors[0])
    predictMotion(wire, hero, input, 0.1, wire.time)
    assert.deepEqual(hero, wire.actors[0])
    const restored = reconnect(game)
    assert.equal(restored.phase, 'intro')
    assert.equal(restored.timer, wire.timer)
    if (boss) {
      assert.ok(ecs(restored).props.length > 0)
      assert.equal(ecs(restored).gimmicks.dynamo[0].dynamo.pylons, ecs(game).props.length)
    }
    step(game, { p1: input }, game.timer)
    assert.equal(game.phase, 'playing')
    if (boss) {
      assert.equal(game.events.filter((e) => e.kind === 'impact').length, 1)
      assert.ok(game.events.some((e) => e.kind === 'break'))
      assert.deepEqual(game.actors, snapshot.actors)
    }
    assert.equal(game.time, snapshot.time)
    step(game, {}, dt)
    assert.equal(game.actors[0].dash, 0)
    assert.deepEqual(game.actors[0].queue, [])
    assert.equal(game.time, snapshot.time + dt)
  }
})

test('a cleared floor waits for a human to take the lift and regroups the whole party on clean stone', () => {
  const roster = [lead, { ...lead, id: 'p2' }, { ...lead, id: 'bot', bot: true }]
  const game = createGame('horde', roster, 91)
  jump(game, bossWave(game, 'dynamo', 10))
  step(game, {}, dt)
  const world = ecs(game)
  const map = layout(game)
  assert.ok(world.props.length > 0)
  step(game, {}, game.timer)
  const [p1, p2, bot] = world.team
  p1.hp = 0
  p2.hp = 1
  // Leave a real escort behind after the boss dies. A clear requires the
  // stragglers to fall too, including any reinforcements still due.
  game.remaining = 0
  world.gimmicks.dynamo[0].hp = 0
  step(game, {}, dt)
  assert.equal(game.phase, 'playing')
  assert.equal(world.props.length, 0)
  cull(game, 'all', p2.id)
  step(game, {}, dt)
  assert.equal(game.phase, 'exit')
  assert.equal(p1.hp, p1.maxHp)
  assert.ok(p2.hp < p2.maxHp && p2.hp > p2.maxHp / 2)
  assert.ok(broken(game, map.walls[2]))
  assert.ok(game.paint.length)
  const saved = reconnect(game)
  assert.deepEqual(layout(saved).lift, map.lift)
  assert.ok(tileAt(saved, map.lift))
  assert.equal(saved.phase, 'exit')
  Object.assign(bot, map.lift)
  step(game, { bot: { ...idle(), mz: -1 } }, 7)
  assert.equal(game.phase, 'exit')
  const before = { hp: p2.hp, damage: p2.damage, kills: p2.kills, gear: p2.gear }
  const oldDamage = game.damage
  const replay = structuredClone(game)
  walkToLift(game, p2)
  walkToLift(replay, replay.actors[1])
  assert.deepEqual(game, replay)
  assert.equal(ecs(game), world)
  assert.equal(world.team[1], p2)
  assert.deepEqual({ hp: p2.hp, damage: p2.damage, kills: p2.kills, gear: p2.gear }, before)
  assert.notEqual(game.damage, oldDamage)
  assert.deepEqual(game.damage, {})
  assert.deepEqual(game.paint, [])
  assert.equal(world.timed.length, 0)
  assert.equal(game.layout, floorSeed(game.runSeed, 3))
  assert.notEqual(layout(game), map)
  assert.deepEqual(layout(reconnect(game)).blocks, layout(game).blocks)
  assert.ok(world.team.every((a) => Math.abs(Math.hypot(a.x, a.z) - 2) < 1e-5 && !a.vx && !a.vz))
})

test('rejoining upstairs resumes the same run even when the layout seed wraps', () => {
  const game = createGame('horde', [lead], 0xfffffff1)
  const series = new Series()
  assert.ok(series.begin(reconnect(game)))
  for (let floor = 2; floor <= FLOORS; floor++) {
    jump(game, (floor - 1) * FLOOR_WAVES + 1)
    step(game, {}, dt)
    assert.equal(series.begin(reconnect(game)), false)
  }
  assert.equal(series.round, 1)
  assert.ok(series.begin(createGame('horde', [lead], 77)))
})

test('each floor has a distinct, stable court with safe starts and an accessible north lift', () => {
  assert.equal(floorCards.length, FLOORS)
  for (let seed = 0; seed < 24; seed++) {
    const game = createGame('horde', [lead], seed)
    const courts = new Set<string>()
    for (let floor = 1; floor <= FLOORS; floor++) {
      const last = floor * FLOOR_WAVES
      jump(game, last - FLOOR_WAVES + 1)
      step(game, {}, dt)
      const map = layout(game)
      courts.add(
        JSON.stringify(map.covers.filter((b) => b.gate === undefined).map((b) => [b.x, b.z, b.w, b.yaw])),
      )
      assert.equal(map.tiles.size, map.floors.length)
      for (const a of game.actors) {
        assert.ok(tileAt(game, a))
        assert.ok(!map.structures.some((b) => active(game, b) && contact(a, radius(a), b)))
      }
      jump(game, last)
      step(game, {}, dt)
      assert.equal(layout(game), map)
      if (floor === FLOORS) continue
      step(game, {}, game.timer)
      game.remaining = 0
      cull(game)
      step(game, {}, dt)
      assert.equal(game.phase, 'exit')
      walkToLift(game)
    }
    assert.equal(courts.size, FLOORS)
  }
})
