import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { contact, radius } from '../src/collision.ts'
import { ecs } from '../src/ecs/world.ts'
import { bossWave, cull, jump } from '../src/lab/sim.ts'
import { broken, idle, type Game } from '../src/model.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { Series } from '../src/results.ts'
import { createGame, predictMotion, step } from '../src/sim.ts'
import {
  DECK,
  FLOORS,
  FLOOR_WAVES,
  LIFT_READY,
  LIFT_WAIT,
  RIDE,
  climb,
  floorOf,
  floorSeed,
  placeOf,
} from '../src/systems/tower.ts'
import { active, layout, tileAt } from '../src/terrain.ts'
import { settleDraft, walkToLift, watchFall } from './climb.ts'
import { onlyProps } from './stageProps.ts'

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
      jump(game, bossWave(game, 'undertow'))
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
      assert.equal(ecs(restored).gimmick('undertow')[0].undertow.coils, ecs(game).props.length)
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
  jump(game, bossWave(game, 'undertow'))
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
  world.gimmick('undertow')[0].hp = 0
  step(game, {}, dt)
  assert.equal(game.phase, 'playing')
  assert.equal(world.props.length, 0)
  cull(game, 'all', p2.id)
  step(game, {}, dt)
  watchFall(game)
  settleDraft(game)
  assert.equal(p1.hp, p1.maxHp)
  assert.ok(p2.hp < p2.maxHp && p2.hp > p2.maxHp / 2)
  assert.ok(game.paint.length)
  const saved = reconnect(game)
  assert.equal(saved.phase, 'exit')
  // Bots gather on the lift, and a human can be left standing there. Neither starts it.
  Object.assign(p1, { x: 9, z: 0 })
  Object.assign(p2, { x: 1, z: 0 })
  Object.assign(bot, { x: 0, z: 9 })
  step(game, { bot: { ...idle(), mz: -1 } }, LIFT_WAIT + 1)
  assert.ok(Math.hypot(bot.x, bot.z) < DECK)
  assert.equal(game.phase, 'exit')
  assert.equal(game.timer, LIFT_WAIT)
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
  onlyProps(game)
  assert.deepEqual(game.paint, [])
  assert.equal(world.timed.length, 0)
  assert.equal(game.layout, floorSeed(game.runSeed, floorOf(game.wave)))
  assert.notEqual(layout(game), map)
  assert.deepEqual(layout(reconnect(game)).blocks, layout(game).blocks)
  assert.ok(world.team.every((a) => Math.hypot(a.x, a.z) <= DECK && !a.vx && !a.vz))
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

test('everyone in a room climbs the same stages, joining late or not, and again in a rematch', () => {
  const encoder = createStateEncoder(),
    decoder = createStateDecoder()
  const orders = new Set<string>()
  for (const [match, seed] of [3, 4, 0xfffffff1].entries()) {
    const game = createGame('horde', [lead], seed)
    const seen: string[] = []
    for (let floor = 1; floor <= FLOORS; floor++) {
      if (floor > 1) {
        jump(game, (floor - 1) * FLOOR_WAVES + 1)
        step(game, {}, dt)
      }
      const here = placeOf(game)!
      const wire = decoder.decode(
        encoder.encode({ type: 'state', data: game, first: !match && floor === 1, ack: {} }),
      )
      assert.ok(wire.type === 'state')
      for (const client of [wire.data, reconnect(game)]) {
        assert.equal(placeOf(client), here)
        assert.deepEqual(climb(client.runSeed), climb(game.runSeed))
        assert.deepEqual(layout(client).blocks, layout(game).blocks)
      }
      seen.push(here)
    }
    assert.deepEqual(seen, climb(game.runSeed))
    orders.add(seen.join())
  }
  assert.equal(orders.size, 3)
})

test('each floor has a distinct, stable court with safe starts and a clear deck for the lift', () => {
  for (let seed = 0; seed < 24; seed++) {
    const game = createGame('horde', [lead], seed)
    const courts = new Set<string>()
    for (let floor = 1; floor <= FLOORS; floor++) {
      const last = floor * FLOOR_WAVES
      jump(game, last - FLOOR_WAVES + 1)
      step(game, {}, dt)
      const map = layout(game)
      // A rider can stand anywhere on the deck as the next court is laid.
      for (let i = 0; i < 24; i++) {
        const rim = { x: DECK * Math.sin(i), z: DECK * Math.cos(i) }
        assert.ok(tileAt(game, rim))
        assert.ok(!map.structures.some((b) => contact(rim, 0.6, b)))
      }
      courts.add(
        JSON.stringify(map.covers.filter((b) => b.gate === undefined).map((b) => [b.x, b.z, b.w, b.yaw])),
      )
      assert.equal(map.tiles.size, map.floors.length)
      for (const a of game.actors) {
        assert.ok(tileAt(game, a))
        // A prop that isn't standing leaves its place free.
        assert.ok(
          !map.structures.some((b) => active(game, b) && !broken(game, b) && contact(a, radius(a), b)),
        )
      }
      jump(game, last)
      step(game, {}, dt)
      // The top floor has turned a page for each wave since.
      if (floor === FLOORS) continue
      assert.equal(layout(game), map)
      step(game, {}, game.timer)
      game.remaining = 0
      cull(game)
      step(game, {}, dt)
      watchFall(game)
      settleDraft(game)
      walkToLift(game)
    }
    assert.equal(courts.size, FLOORS)
  }
})

function cleared(roster = [lead, { ...lead, id: 'p2' }]) {
  const game = createGame('horde', roster, 5)
  jump(game, FLOOR_WAVES)
  step(game, {}, dt)
  step(game, {}, game.timer)
  game.remaining = 0
  cull(game)
  step(game, {}, dt)
  watchFall(game)
  settleDraft(game)
  return game
}

test('the lift waits for the party, leaves sooner with everyone aboard and resets when abandoned', () => {
  const game = cleared()
  const [a, b] = game.actors
  Object.assign(a, { x: 1, z: 0 })
  Object.assign(b, { x: 9, z: 0 })
  const nudge = { ...idle(), mx: 0.01 }
  step(game, { p1: nudge }, dt)
  assert.ok(game.timer < LIFT_WAIT && game.timer > LIFT_READY)
  Object.assign(a, { x: 9, z: 2 })
  step(game, {}, dt)
  assert.equal(game.timer, LIFT_WAIT)
  Object.assign(a, { x: 1, z: 0 })
  Object.assign(b, { x: -1, z: 0 })
  step(game, { p1: nudge }, dt)
  assert.ok(game.timer <= LIFT_READY)
  step(game, {}, LIFT_READY)
  assert.equal(game.phase, 'ascend')
})

test('the ride carries stragglers aboard, holds everyone on the deck and arrives where they stand', () => {
  const game = cleared()
  const [a, b] = game.actors
  Object.assign(a, { x: 1, z: 0 })
  Object.assign(b, { x: 9, z: 0 })
  game.damage[layout(game).tiles.get(0)!.id] = 50
  step(game, { p1: { ...idle(), mx: 0.01 } }, LIFT_WAIT + dt)
  assert.equal(game.phase, 'ascend')
  assert.equal(game.events.filter((e) => e.kind === 'spawn').length, 0)
  step(game, {}, 0.3)
  assert.ok(b.y > 1 && Math.hypot(b.x, b.z) > DECK)
  // A room client rides on the same clock and ignores input in the air.
  const encoder = createStateEncoder(),
    decoder = createStateDecoder()
  const wire = decoder.decode(encoder.encode({ type: 'state', data: game, first: true, ack: {} }))
  assert.ok(wire.type === 'state')
  assert.equal(wire.data.phase, 'ascend')
  assert.ok(Math.abs(wire.data.timer - game.timer) < 0.001)
  const flyer = structuredClone(wire.data.actors[1])
  predictMotion(wire.data, flyer, { ...idle(), mx: 1 }, 0.1, wire.data.time)
  assert.deepEqual(flyer, wire.data.actors[1])
  const replay = structuredClone(game)
  const run = { p1: { ...idle(), mx: 1, dash: true }, p2: { ...idle(), mz: 1 } }
  for (const g of [game, replay])
    while (g.phase === 'ascend') {
      const before = g.actors.slice(0, 2).map((p) => [p.x, p.z, p.dx, p.dz])
      step(g, run, dt)
      if (g.phase === 'ascend') {
        if (g.timer < RIDE - 1) assert.ok(g.actors.every((p) => Math.hypot(p.x, p.z) <= DECK + 0.01))
        continue
      }
      // The new floor swaps in without moving anyone.
      assert.deepEqual(
        g.actors.slice(0, 2).map((p) => [p.x, p.z, p.dx, p.dz].map((n) => Math.round(n * 2))),
        before.map((p) => p.map((n) => Math.round(n * 2))),
      )
    }
  assert.deepEqual(game, replay)
  assert.equal(game.wave, FLOOR_WAVES + 1)
  assert.equal(game.phase, 'intro')
  onlyProps(game)
  assert.ok(Math.hypot(a.x, a.z) > DECK - 0.5)
})
