import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { placeField } from '../src/alchemy.ts'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { idle, RECIPES, type Game, type Player, type Spell } from '../src/model.ts'
import { StateDecoder, StateEncoder } from '../src/protocol.ts'
import { createGame, predictMotion, step } from '../src/sim.ts'
import { stageWave } from '../src/lab/sim.ts'
import { propsOf, type Boss } from '../src/systems/bosses/kit.ts'
import { east, LEVEL, RESTING, SENTENCE, VERDICT, WEIGHING } from '../src/systems/bosses/verdict.ts'
import { drift } from '../src/systems/climate.ts'
import { tileAt } from '../src/terrain.ts'
import { bossRun } from './bossRun.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 2, role: 'mage' }
const ally: Player = { id: 'q', name: 'Ash', skin: 0, role: 'ranger' }
const TICK = 1 / 60
const run = (game: Game, seconds: number, until?: () => boolean) => {
  for (let t = 0; t < seconds && !until?.(); t += TICK) step(game, {}, TICK)
}

// Verdict and people who stand still. Its escort sleeps and its sword waits.
function trial(roster: Player[] = [me]) {
  const game = bossRun('verdict', roster)
  const world = ecs(game)
  const boss = world.gimmick('verdict')[0] as Boss<'verdict'>
  for (const a of world.monsters) if (a !== boss) a.stun = 1e4
  for (const a of world.team) Object.assign(a, { invuln: 1e4, x: 0, z: 8 })
  return { game, world, boss, v: boss.verdict }
}
// The first weight has landed, and the hero hits whichever pan is asked for.
function weighed(roster?: Player[]) {
  const t = trial(roster)
  run(t.game, 8, () => {
    t.v.next = 9
    return t.v.state === WEIGHING && t.v.east + t.v.west > 0
  })
  const pan = (side: boolean) => propsOf(t.game, t.boss).find((p) => east(p) === side)!
  const hit = (side: boolean, power = 50) => {
    run(t.game, VERDICT.apart + 0.05)
    hurt(t.game, me.id, pan(side), power, 'b', 0, 1)
  }
  return { ...t, pan, hit, heavy: t.v.east > t.v.west }
}

test('hits on the high pan level the beam, and only then can Verdict be hurt', () => {
  const { game, boss, v, hit, heavy } = weighed()
  assert.equal(Math.max(v.east, v.west), VERDICT.weight)
  const cost = (power: number) => {
    const before = boss.hp
    hurt(game, me.id, boss, power, 'b', 0, 1)
    return before - boss.hp
  }
  const blind = cost(40)
  hit(!heavy)
  hit(!heavy)
  assert.equal(v.state, WEIGHING)
  hit(!heavy, 20)
  run(game, 2, () => v.state === LEVEL)
  assert.equal(v.state, LEVEL)
  assert.ok(cost(40) > blind * 5)
})

test('too many hits tip the beam the other way, and bigger teams carry more', () => {
  const { game, v, hit, heavy } = weighed()
  for (let i = 0; i < 5; i++) hit(!heavy)
  run(game, 1)
  assert.equal(v.state, WEIGHING)
  assert.equal(v.east > v.west, !heavy)
  const pair = weighed([me, ally])
  assert.equal(Math.max(pair.v.east, pair.v.west), VERDICT.weight + VERDICT.each)
})

test('a beam left uneven strikes the low half of the court and spares the high half', () => {
  const { game, world, v } = weighed([me, ally])
  v.clock = 0.01
  run(game, 1, () => v.state === SENTENCE)
  assert.equal(v.state, SENTENCE)
  const [low, high] = world.team
  const side = v.side ? 1 : -1
  run(game, 6, () => {
    Object.assign(low, { x: side * 6, z: 2, invuln: 0 })
    Object.assign(high, { x: -side * 6, z: 2, invuln: 0 })
    return v.state === RESTING
  })
  assert.ok(low.hp < low.maxHp)
  assert.equal(high.hp, high.maxHp)
})

test('the sword cuts whoever stays on its line', () => {
  const { game, world, v } = weighed([me, ally])
  const [stays, leaves] = world.team
  Object.assign(v, { x: 0, z: 4, cut: 0.05, next: 9 })
  Object.assign(stays, { x: 0, z: 4, invuln: 0 })
  Object.assign(leaves, { x: 4, z: 4, invuln: 0 })
  run(game, 0.2)
  assert.ok(stays.hp < stays.maxHp)
  assert.equal(leaves.hp, leaves.maxHp)
})

test('everyone slides to the low side unless they hold on, and prediction agrees', () => {
  const { game, world, v } = weighed()
  const hero = world.fighter(me.id)!
  Object.assign(hero, { x: 0, z: 6, vx: 0, vz: 0 })
  run(game, 1)
  assert.ok(hero.x * Math.sign(v.tilt) > 0.8)
  const guess = structuredClone(hero)
  predictMotion(game, guess, idle(), TICK, game.time)
  step(game, {}, TICK)
  assert.ok(Math.abs(guess.x - hero.x) < 0.02)
  const x = hero.x
  Object.assign(hero, { root: 1, vx: 0 })
  run(game, 0.3)
  assert.ok(Math.abs(hero.x - x) < 0.05)
})

function windy(wave = 1) {
  const game = createGame('horde', [me], 7)
  game.wave = stageWave(game, 'High Court') + wave - 1
  Object.assign(game, { phase: 'playing', timer: 0, remaining: 1, nextSpawn: 1e9 })
  return game
}
const pour = (game: Game, spell: Spell) =>
  placeField(game, {
    id: ++game.seq,
    x: 0,
    z: 0,
    r: 2,
    color: RECIPES[spell].color,
    owner: me.id,
    spell,
    time: game.time,
  })

test('wind carries water over the court, stops it at the rim and leaves growth alone', () => {
  const game = windy()
  pour(game, 'xx')
  const water = game.fields.find((f) => f.kind === 'water')!
  const garden = windy()
  pour(garden, 'aa')
  const growth = garden.fields.find((f) => f.kind === 'growth')!
  const planted = { x: growth.x, z: growth.z }
  for (let i = 0; i < 60; i++) for (const g of [game, garden]) drift(g, TICK)
  assert.ok(Math.hypot(water.x, water.z) > 0.8)
  assert.deepEqual({ x: growth.x, z: growth.z }, planted)
  for (let i = 0; i < 60 * 60; i++) drift(game, TICK)
  assert.ok(tileAt(game, water))
})

test('a pool on the move reaches a replica where it lies', () => {
  const game = windy()
  pour(game, 'xx')
  const enc = new StateEncoder(),
    dec = new StateDecoder()
  const send = (first: boolean) => {
    const out = dec.decode(enc.encode({ type: 'state', first, ack: {}, data: game }))
    assert.ok(out.type === 'state')
    return out.data.fields[0]
  }
  send(true)
  const sizes: number[] = []
  for (let i = 0; i < 40; i++) {
    for (let j = 0; j < 3; j++) drift(game, TICK)
    const seen = send(false)
    assert.ok(Math.hypot(seen.x - game.fields[0].x, seen.z - game.fields[0].z) < 0.02)
    sizes.push(seen.r)
  }
  assert.ok(sizes.every((r) => Math.abs(r - game.fields[0].r) < 0.05))
})
