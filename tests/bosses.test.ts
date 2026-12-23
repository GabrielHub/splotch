import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { emit, hurt } from '../src/combat.ts'
import { BOSSES, isBoss } from '../src/enemies.ts'
import { GIMMICK_FIELDS, GIMMICKS, type Actor, type EventKind, type Game, type Player } from '../src/model.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { createGame, step } from '../src/sim.ts'
import { spawn } from '../src/lab/sim.ts'
import { bossRun } from './bossRun.ts'
import { watchFall } from './climb.ts'
import { IN_PERSON } from '../src/systems/bosses/maker.ts'
import { STAGES } from '../src/systems/stages.ts'
import { isBossWave, placeOf } from '../src/systems/tower.ts'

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

test('a guardian opens on the boss wave of its own stage, and arrives equipped however it spawns', () => {
  for (const kind of BOSSES) {
    const { game, boss } = arena(kind)
    assert.ok(boss && isBoss(boss.kind), kind)
    assert.ok(isBossWave(game.wave) && STAGES[placeOf(game)!].boss === kind, kind)
  }
  // The dev lab spawns through the spawner's own stats and equipment.
  for (const kind of GIMMICKS) {
    const game = createGame('horde', [me], 3)
    const [boss] = spawn(game, kind, 1, 'center')
    assert.ok(
      boss[kind] &&
        ecs(game)
          .gimmick(kind)
          .includes(boss as never),
      kind,
    )
  }
})

test('props are solid bodies that never act, count or earn a kill, and leave with their boss', () => {
  const { game, boss, world } = arena('thicket', [me, { ...ally, bot: false }])
  boss.thicket!.next = game.time
  step(game, {}, 1 / 30)
  const props = [...world.props]
  assert.ok(props.length >= 2)
  assert.equal(boss.thicket!.pods, props.length)
  for (const p of props) {
    assert.equal(p.prop.owner, boss.id)
    assert.ok(world.bodies.includes(p) && world.solid.includes(p) && game.actors.includes(p))
    assert.ok(!world.actors.includes(p) && !world.monsters.includes(p) && !world.team.includes(p))
  }
  const hero = world.fighter(me.id)!
  // A hero leaning on a pod does not push it.
  const [pod, other] = props
  Object.assign(hero, { x: pod.x + 0.3, z: pod.z })
  const at = { x: pod.x, z: pod.z }
  run(game, 0.5)
  assert.deepEqual({ x: pod.x, z: pod.z }, at)
  // A felled pod is gone, earns no kill and the boss counts one fewer.
  hurt(game, me.id, pod, 1e4, 'x', 0, 1)
  step(game, {}, 1 / 30)
  assert.equal(hero.kills, 0)
  assert.ok(!game.actors.includes(pod))
  assert.equal(boss.thicket!.pods, props.length - 1)
  // The rest go with Thicket.
  hurt(game, me.id, boss, 1e6, 'x', 0, 1)
  step(game, {}, 1 / 30)
  assert.ok(!game.actors.includes(other) && world.props.length === 0)
  assert.equal(hero.kills, 1)
})

test('a guardian felled by the blow that clears the run takes its props with it', () => {
  const game = bossRun('maker', [me])
  const world = ecs(game)
  const boss = world.gimmick('maker')[0]
  world.remove(world.monsters.filter((a) => a !== boss))
  game.remaining = 0
  // Only a Maker out on the page, with every color in it, can be felled at all.
  Object.assign(boss.maker, { act: IN_PERSON, u0: 1, u1: 1, u2: 1, u3: 1 })
  run(game, 1.5)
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
  assert.ok(boss.hp <= 0)
  assert.equal(world.props.length, 0)
  watchFall(game)
  assert.equal(game.phase, 'over')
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
          (wire === 'angle' ? Math.abs(Math.sin((got! - v) / 2)) : Math.abs(got! - v)) <=
            { timer: 1 / 64, unit: 1 / 255, lean: 1 / 127, coord: 1 / 512, angle: 1e-4, count: 0 }[wire],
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
    if (boss.monolith) Object.assign(boss.monolith, { fury: 1, rake: 1.2, beat: 2 })
    if (boss.thicket) Object.assign(boss.thicket, { next: game.time, turn: 5.9, warn: 0, vines: 2 })
    if (boss.undertow) Object.assign(boss.undertow, { state: 3, clock: 1.7, x: -5.211, z: 4.793 })
    if (boss.hellbox) Object.assign(boss.hellbox, { heat: 0.81, near: 0.4, ox: 3.127, oz: -2.5 })
    if (boss.hush)
      Object.assign(boss.hush, { state: 2, left: 1.1, song: 31.4, bar: 7, z: -2.2, rung: 1, voices: 2 })
    if (boss.dollop) Object.assign(boss.dollop, { state: 1, clock: 0.8, beat: 7, load: 3, x: -2.25, z: 4.5 })
    if (boss.kingpin) Object.assign(boss.kingpin, { state: 1, clock: 1.2, ball: 2, x: 3.11, z: -4.2 })
    if (boss.bellows)
      Object.assign(boss.bellows, { state: 2, clock: 1.4, air: 0.62, x: 3.4, z: -2.7, turn: 1.3 })
    if (boss.verdict)
      Object.assign(boss.verdict, {
        state: 1,
        clock: 9,
        tilt: -0.37,
        east: 9,
        west: 14,
        x: 3.11,
        z: 4.2,
        cut: 1,
      })
    if (boss.maker) Object.assign(boss.maker, { s0: 2, t0: 3.2, s2: 4, t2: 1.1, pins: 1 })
    run(game, 0.6)
    const seen = sync().actors.find((a) => a.id === boss.id)!
    assert.ok(seen[kind], kind)
    if (kind === 'thicket') assert.ok(boss.thicket!.pods > 0 && game.actors.some((a) => a.prop?.fill))
    if (kind === 'undertow' || kind === 'maker') assert.ok(game.actors.some((a) => a.prop))
    run(game, 0.3)
    sync()
  }
})

test('the reserved boss events cross the wire with their payloads', () => {
  const { game, boss } = arena('hellbox')
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  dec.decode(enc.encode({ type: 'state', first: true, ack: {}, data: game }))
  game.events = []
  const kinds: EventKind[] = [
    'rake',
    'fury',
    'bloom',
    'lash',
    'shed',
    'erupt',
    'stamp',
    'quench',
    'slam',
    'pin',
    'ring',
    'chord',
    'voice',
    'bowl',
    'strike',
    'splat',
    'spit',
    'gulp',
    'crack',
    'weigh',
    'poise',
    'cleave',
    'doom',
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

test('every boss fight replays exactly from a clone taken in the middle of it', () => {
  for (const kind of GIMMICKS) {
    const { game } = arena(kind, [me, ally])
    run(game, 4)
    const resumed = structuredClone(game)
    for (const list of ['bodies', 'props'] as const)
      assert.deepEqual(
        ecs(resumed)[list].map((a) => a.id),
        ecs(game)[list].map((a) => a.id),
      )
    run(game, 5)
    run(resumed, 5)
    assert.deepEqual(resumed, game, kind)
  }
})
