import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { emit, hurt } from '../src/combat.ts'
import { BOSSES, bossFor, enemies, isBoss } from '../src/enemies.ts'
import { GIMMICK_FIELDS, GIMMICKS, type Actor, type EventKind, type Game, type Player } from '../src/model.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { createGame, step } from '../src/sim.ts'
import { spawn } from '../src/lab/sim.ts'
import { bossRun } from './bossRun.ts'
import { FLOOR_WAVES, RUN_WAVES, floorOf, isBossWave } from '../src/systems/tower.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 0, role: 'mage' }
const ally: Player = { id: 'b', name: 'Bot', skin: 0, role: 'warrior', bot: true }

function arena(kind: string, roster = [me]) {
  const game = bossRun(kind, roster)
  for (const a of game.actors) if (a.kind === 'player') a.invuln = 1e4
  const boss = game.actors.find((a) => a.kind === kind)!
  return { game, boss, world: ecs(game) }
}
const run = (game: Game, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) step(game, {}, 1 / 30)
}

test('a guardian opens on a boss wave its run deals it, and arrives equipped however it spawns', () => {
  for (const kind of BOSSES) {
    const { game, boss } = arena(kind)
    assert.ok(boss && isBoss(boss.kind), kind)
    assert.ok(isBossWave(game.wave) && bossFor(game.runSeed, floorOf(game.wave)) === kind, kind)
    // Only an opener guards the first floor.
    assert.ok('opener' in enemies[kind] || game.wave > FLOOR_WAVES, kind)
  }
  // The dev lab spawns through the spawner's own stats and equipment.
  for (const kind of GIMMICKS) {
    const game = createGame('horde', [me], 3)
    const [boss] = spawn(game, kind, 1, 'center')
    assert.ok(boss[kind] && ecs(game).gimmicks[kind].includes(boss as never), kind)
  }
})

test('props are solid bodies that never act, count or earn a kill, and leave with their boss', () => {
  const { game, boss, world } = arena('dynamo', [me, ally])
  const props = [...world.props]
  assert.ok(props.length >= 3)
  assert.equal(boss.dynamo!.pylons, props.length)
  for (const p of props) {
    assert.equal(p.prop.owner, boss.id)
    assert.ok(world.bodies.includes(p) && world.solid.includes(p) && game.actors.includes(p))
    assert.ok(!world.actors.includes(p) && !world.monsters.includes(p) && !world.team.includes(p))
  }
  const hero = world.fighter(me.id)!
  // A hero leaning on a pylon does not push it.
  const [pylon, other] = props
  Object.assign(hero, { x: pylon.x + 0.3, z: pylon.z })
  const at = { x: pylon.x, z: pylon.z }
  run(game, 0.5)
  assert.deepEqual({ x: pylon.x, z: pylon.z }, at)
  // A felled pylon is gone, earns no kill and the boss counts one fewer.
  hurt(game, me.id, pylon, 1e4, 'x', 0, 1)
  step(game, {}, 1 / 30)
  assert.equal(hero.kills, 0)
  assert.ok(!game.actors.includes(pylon))
  assert.equal(boss.dynamo!.pylons, props.length - 1)
  // The rest go with Dynamo.
  hurt(game, me.id, boss, 1e6, 'x', 0, 1)
  step(game, {}, 1 / 30)
  assert.ok(!game.actors.includes(other) && world.props.length === 0)
  assert.equal(hero.kills, 1)
})

test('a guardian felled by the blow that clears the run takes its props with it', () => {
  const game = bossRun('dynamo', [me], 3, 'normal', RUN_WAVES)
  const world = ecs(game)
  const boss = world.gimmicks.dynamo[0]
  world.remove(world.monsters.filter((a) => a !== boss))
  game.remaining = 0
  boss.hp = 1
  assert.ok(world.props.length > 0)
  // A meteor lands after the gimmicks have run this tick.
  world.spawnMark({
    id: ++game.seq,
    owner: me.id,
    kind: 'meteor',
    spell: 'aaa',
    color: '#fff',
    r: 2.4,
    life: 0.001,
    duration: 1,
    dx: 0,
    dz: -1,
    power: 30,
    heavy: false,
    charge: 0.5,
    x: boss.x,
    z: boss.z,
  })
  step(game, {}, 1 / 60)
  assert.ok(boss.hp <= 0 && game.phase === 'over')
  assert.equal(world.props.length, 0)
})

test('gimmick state and props cross full frames, deltas and keyframes', () => {
  const fields = (a: Actor) =>
    GIMMICKS.flatMap((kind) =>
      Object.entries(GIMMICK_FIELDS[kind]).map(([field, wire]) => {
        const v = (a[kind] as Record<string, number> | undefined)?.[field]
        return [kind + '.' + field, wire, v] as const
      }),
    )
  const agree = (seen: Actor, real: Actor) => {
    assert.equal(seen.kind, real.kind)
    for (const [i, [name, wire, v]] of fields(real).entries()) {
      const got = fields(seen)[i][2]
      if (v === undefined) assert.equal(got, undefined, name)
      else if (wire === 'local') assert.equal(got, 0, name)
      else
        assert.ok(
          Math.abs(got! - v) <=
            (wire === 'timer' ? 1 / 64 : wire === 'unit' ? 1 / 255 : wire === 'coord' ? 1 / 512 : 0),
          name,
        )
    }
    assert.equal(seen.prop?.owner, real.prop?.owner)
    assert.ok(Math.abs((seen.prop?.fill ?? 0) - (real.prop?.fill ?? 0)) <= 1 / 255)
  }
  for (const kind of GIMMICKS) {
    const { game, boss } = arena(kind)
    const enc = createStateEncoder()
    const dec = createStateDecoder()
    let seq = 0
    const sync = (first = false) => {
      const msg = { type: 'state' as const, first, ack: { p: { seq: ++seq, held: 0 } }, data: game }
      const out = dec.decode(enc.encode(msg))
      const keyframe = decodeMessage(encodeState(msg))
      assert.ok(out.type === 'state' && keyframe.type === 'state')
      for (const data of [out.data, keyframe.data]) {
        assert.equal(data.actors.length, game.actors.length)
        game.actors.forEach((a, i) => agree(data.actors[i], a))
      }
      return out.data
    }
    sync(true)
    if (boss.overprint) Object.assign(boss.overprint, { fury: 1, x: -5.211, z: 4.793, pulse: 1.7, beat: 3 })
    if (boss.monolith) Object.assign(boss.monolith, { fury: 1, rake: 1.2, beat: 2 })
    if (boss.kiln) Object.assign(boss.kiln, { heat: 0.81, firing: 2.3 })
    if (boss.dynamo) boss.dynamo.overload = 4.2
    if (boss.thicket) boss.thicket.next = game.time
    run(game, 0.6)
    const seen = sync().actors.find((a) => a.id === boss.id)!
    assert.ok(seen[kind], kind)
    if (kind === 'thicket') assert.ok(boss.thicket!.pods > 0 && game.actors.some((a) => a.prop?.fill))
    if (kind === 'dynamo') assert.ok(game.actors.some((a) => a.prop))
    run(game, 0.3)
    sync()
  }
})

test('the reserved boss events cross the wire with their payloads', () => {
  const { game, boss } = arena('kiln')
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  dec.decode(enc.encode({ type: 'state', first: true, ack: {}, data: game }))
  game.events = []
  const kinds: EventKind[] = [
    'quench',
    'firing',
    'zap',
    'overload',
    'bloom',
    'rake',
    'iris',
    'vent',
    'fury',
    'crack',
    'hit',
  ]
  for (const [i, kind] of kinds.entries())
    emit(game, kind, boss.id, boss, 'b', { target: me.id, charge: i % 2, r: 1 + i, value: i, dx: 1, dz: 0 })
  const view = (g: Game) => g.events.map((e) => [e.kind, e.owner, e.target, e.charge, e.r, e.value])
  const msg = { type: 'state' as const, first: false, ack: {}, data: game }
  const out = dec.decode(enc.encode(msg))
  const keyframe = decodeMessage(encodeState(msg))
  assert.ok(out.type === 'state' && keyframe.type === 'state')
  assert.deepEqual(view(out.data), view(game))
  assert.deepEqual(view(keyframe.data), view(game))
})

test('a match with a boss and its props replays exactly from a clone', () => {
  const { game, boss } = arena('thicket', [me, ally])
  boss.thicket!.next = game.time
  run(game, 2)
  assert.ok(ecs(game).props.length > 0)
  const resumed = structuredClone(game)
  assert.deepEqual(
    ecs(resumed).bodies.map((a) => a.id),
    ecs(game).bodies.map((a) => a.id),
  )
  assert.deepEqual(
    ecs(resumed).props.map((a) => a.id),
    ecs(game).props.map((a) => a.id),
  )
  run(game, 3)
  run(resumed, 3)
  assert.deepEqual(resumed, game)
})
