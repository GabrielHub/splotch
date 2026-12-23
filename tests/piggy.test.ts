import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { distance } from '../src/collision.ts'
import { cast, hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { bossWave, jump, spawn } from '../src/lab/sim.ts'
import { broken, idle, type Game } from '../src/model.ts'
import { decodeMessage, encodeState } from '../src/protocol.ts'
import { step } from '../src/sim.ts'
import type { Boss } from '../src/systems/bosses/kit.ts'
import { AIM, CHARGE, LEAP, OVER, PIGGY, SNEEZE, SNUFFLE, TROT } from '../src/systems/bosses/piggy.ts'
import {
  COIN,
  LEAN,
  isCoin,
  isHot,
  isLoose,
  lean,
  loose,
  settleUp,
  thrown,
  toss,
} from '../src/systems/coins.ts'
import { MANA } from '../src/systems/rules.ts'
import { bossFall } from '../src/systems/tower.ts'
import { layout } from '../src/terrain.ts'
import { bossRun } from './bossRun.ts'

const dt = 1 / 60
const player = (id: string) => ({ id, name: id, role: 'mage' as const, skin: 0 })
const coins = (game: Game) => game.hazards.filter((h) => isCoin(h) && h.life > 0)
const run = (game: Game, seconds: number) => {
  for (let t = 0; t < seconds; t += dt) step(game, {}, dt)
}

// The pig alone with the team, standing still until a case says otherwise.
function room(count = 1) {
  const game = bossRun(
    'piggy',
    Array.from({ length: count }, (_, i) => player('p' + (i + 1))),
  )
  const world = ecs(game)
  const boss = world.gimmick('piggy')[0] as Boss<'piggy'>
  world.remove(world.monsters.filter((a) => a !== boss))
  game.nextSpawn = 1e4
  boss.piggy.next = 1e4
  boss.armor = 0
  const team = game.actors.filter((a) => a.kind === 'player')
  team.forEach((a, i) => Object.assign(a, { x: i * 3, z: 7, hp: 1e4, maxHp: 1e4 }))
  Object.assign(boss, { x: 0, z: -4 })
  return { game, boss, me: team[0], team }
}
// A coin that has landed at this spot.
function put(game: Game, x: number, z: number, hot = false) {
  toss(game, { x, z }, 0, 0, hot ? 'mob-1' : '', hot)
  const coin = game.hazards.at(-1)!
  if (!hot) coin.life = coin.duration - COIN.flight - 0.01
  return coin
}
const act = (game: Game, boss: Boss<'piggy'>, beat: number) => {
  boss.piggy.beat = beat
  boss.piggy.next = 0
  step(game, {}, dt)
}

test('the fight opens nearly dry, and the trickle stops at the price of one heavy cast', () => {
  const { game, me } = room()
  assert.ok(lean(game))
  assert.ok(me.mana <= LEAN.start + 1)
  me.mana = 0
  run(game, 6)
  assert.ok(Math.abs(me.mana - LEAN.floor) < 0.5, `${me.mana}`)
  assert.ok(me.mana >= MANA.heavy)
  run(game, 3)
  assert.ok(me.mana <= LEAN.floor + 0.5)
})

test('a cast nobody can pay for lets go and keeps its colors', () => {
  const { game, me } = room()
  Object.assign(me, { mana: 0, attack: 'light', charge: 0.6, queue: ['b'] })
  cast(game, me, 'light')
  assert.equal(me.attack, null)
  assert.deepEqual([...me.queue], ['b'])
  assert.ok(game.events.some((e) => e.kind === 'broke' && e.target === 'p1'))
  assert.equal(me.mana, 0)
})

test('hits on the pig pay out behind it, and a coin is mana', () => {
  const { game, boss, me } = room()
  Object.assign(boss, { dx: 0, dz: 1 })
  hurt(game, 'p1', boss, 200, 'b', 0, -1)
  const paid = coins(game)
  assert.ok(paid.length >= 2, `${paid.length}`)
  for (const h of paid) {
    assert.ok(h.z < boss.z, 'behind its back')
    const from = thrown(h)
    assert.ok(distance(from, boss) < 0.1)
  }
  me.mana = 0
  Object.assign(me, { x: paid[0].x, z: paid[0].z })
  run(game, COIN.flight + 0.1)
  assert.ok(me.mana >= COIN.mana)
  assert.ok(!game.hazards.includes(paid[0]) || paid[0].life <= 0)
})

test('a coin finds the emptier of two fighters, and a full one leaves it', () => {
  const { game, team } = room(2)
  const [full, empty] = team
  Object.assign(full, { x: 0, z: 5, mana: 70 })
  Object.assign(empty, { x: 3.3, z: 5, mana: 0 })
  put(game, 1.4, 5)
  step(game, {}, dt)
  assert.ok(empty.mana >= COIN.mana)
  assert.ok(full.mana < 72)
  Object.assign(empty, { x: 9 })
  full.mana = MANA.max
  const left = put(game, 0, 5)
  step(game, {}, dt)
  assert.ok(left.life > 0)
})

test('it sneezes coins that burn where they land and can be picked up once cool', () => {
  const { game, boss, me } = room()
  act(game, boss, 1)
  assert.equal(boss.piggy.state, SNEEZE)
  while (boss.piggy.state === SNEEZE) step(game, {}, dt)
  const hot = coins(game).filter(isHot)
  assert.ok(hot.length >= PIGGY.sneeze.count)
  assert.ok(hot.some((h) => distance(h, me) < 0.2))
  const hp = me.hp
  me.mana = 0
  run(game, COIN.hot.flight + 0.05)
  assert.ok(me.hp < hp)
  assert.ok(me.mana < COIN.mana, 'too hot to hold')
  run(game, COIN.hot.cool + 0.1)
  assert.ok(me.mana > COIN.mana)
})

test('a charge baited into a safe puts it on its back and empties it', () => {
  const { game, boss, me } = room()
  const safe = layout(game).covers.find((b) => b.gate === undefined && !b.holds && !broken(game, b))!
  const out = Math.hypot(safe.x, safe.z) || 1
  // The team stands behind the safe, as seen from the pig.
  Object.assign(boss, { x: safe.x - (safe.x / out) * 5, z: safe.z - (safe.z / out) * 5 })
  Object.assign(me, { x: safe.x + (safe.x / out) * 1.6, z: safe.z + (safe.z / out) * 1.6 })
  boss.piggy.fill = 0.5
  act(game, boss, 0)
  assert.equal(boss.piggy.state, AIM)
  assert.ok(boss.piggy.stone)
  while (boss.piggy.state === AIM || boss.piggy.state === CHARGE) step(game, {}, dt)
  assert.equal(boss.piggy.state, OVER)
  assert.ok(boss.stun > 3 && boss.exposed! > 3)
  assert.equal(boss.piggy.fill, 0)
  // It lies side on, and everything runs out of the slot toward the near edge.
  assert.equal(Math.abs(boss.dx), 1)
  const before = new Set(coins(game))
  Object.assign(me, { x: -14, z: 0, mana: MANA.max })
  run(game, 2.6)
  const poured = coins(game).filter((h) => !before.has(h))
  assert.ok(poured.length >= PIGGY.jackpot + PIGGY.belly / 2, `${poured.length}`)
  for (const h of poured) assert.ok(thrown(h).z > boss.z + 1)
  while (boss.piggy.state === OVER) step(game, {}, dt)
  assert.equal(boss.piggy.state, TROT)
})

test('a charge with nothing in the way keeps its feet, and hits whoever stands in the lane', () => {
  const { game, boss, me } = room()
  Object.assign(boss, { x: 0, z: 0 })
  Object.assign(me, { x: 0, z: 3.5, invuln: 0 })
  act(game, boss, 0)
  // Whatever the court put there, it is not a safe this time.
  boss.piggy.stone = 0
  const hp = me.hp
  while (boss.piggy.state === AIM || boss.piggy.state === CHARGE) step(game, {}, dt)
  assert.notEqual(boss.piggy.state, OVER)
  assert.ok(me.hp < hp)
})

test('a reaction while it breathes in tips it, and a plain hit does not', () => {
  for (const reaction of [false, true]) {
    const { game, boss } = room()
    for (let i = 0; i < 8; i++) put(game, -4 + i, 4)
    act(game, boss, 2)
    assert.equal(boss.piggy.state, SNUFFLE)
    run(game, 1)
    assert.ok(boss.piggy.fill > 0, 'it has eaten')
    hurt(game, 'p1', boss, 40, reaction ? 'xb' : 'b', 0, -1, reaction ? { reaction: 'xb' } : undefined)
    step(game, {}, dt)
    assert.equal(boss.stun > 3, reaction)
  }
})

test('stuffed full it leaps, and shakes everything out where it lands', () => {
  const { game, boss, me } = room()
  boss.piggy.fill = 1
  act(game, boss, 0)
  assert.equal(boss.piggy.state, LEAP)
  const mark = { x: boss.piggy.x, z: boss.piggy.z }
  Object.assign(me, { x: 8, z: 0 })
  while (boss.piggy.state === LEAP) step(game, {}, dt)
  assert.ok(distance(boss, mark) < 0.5)
  assert.equal(boss.piggy.fill, 0)
  assert.ok(coins(game).filter(isHot).length >= PIGGY.belly)
})

test('no more coins lie about than the court can hold', () => {
  const { game, boss } = room()
  for (let i = 0; i < 60; i++) toss(game, boss, i, 3 + (i % 5))
  assert.ok(coins(game).length <= COIN.limit)
})

test('coins left at the end of a wave go to whoever has least', () => {
  const { game, team } = room(2)
  Object.assign(team[0], { mana: 60 })
  Object.assign(team[1], { mana: 10 })
  for (let i = 0; i < 3; i++) put(game, -8, i)
  settleUp(game)
  assert.equal(team[1].mana, 10 + 3 * COIN.mana)
  assert.equal(team[0].mana, 60)
})

test('a fallen pig ends the wave with a full purse for everyone', () => {
  const { game, boss, team } = room(2)
  boss.hp = 1
  hurt(game, 'p1', boss, 999, 'b', 0, 1)
  assert.ok(game.events.some((e) => e.kind === 'jackpot' && e.heavy))
  run(game, bossFall(game.wave) + 0.2)
  for (const a of team) assert.equal(a.mana, MANA.max)
})

test('its fight and its coins reach a client that joins late', () => {
  const { game, boss } = room()
  for (let i = 0; i < 6; i++) put(game, -4 + i, 4)
  act(game, boss, 2)
  run(game, 0.8)
  boss.piggy.fury = 1
  const wire = decodeMessage(encodeState({ type: 'state', data: game, first: true, ack: {} }))
  assert.ok(wire.type === 'state')
  const there = wire.data.actors.find((a) => a.kind === 'piggy')!.piggy!
  assert.equal(there.state, SNUFFLE)
  assert.equal(there.fury, 1)
  assert.ok(Math.abs(there.fill - boss.piggy.fill) < 0.02)
  assert.equal(coins(wire.data).length, coins(game).length)
  assert.equal(wire.data.hazards.filter(isLoose).length, loose(game).length)
})

test('a magpie carries off loose coins and gives them all back when it falls', () => {
  const { game } = room()
  jump(game, bossWave(game, 'piggy') - 4)
  step(game, {}, dt)
  step(game, {}, game.timer)
  const world = ecs(game)
  world.remove([...world.monsters])
  game.nextSpawn = 1e4
  Object.assign(game.actors[0], { x: 0, z: 8, mana: MANA.max })
  spawn(game, 'magpie')
  const bird = world.monsters[0]
  Object.assign(bird, { x: 0, z: 0, y: 0 })
  put(game, 1, -1)
  put(game, -1, -1)
  for (let i = 0; i < 400 && (bird.range ?? 0) < 2; i++) step(game, { p1: idle() }, dt)
  assert.equal(bird.range, 2)
  assert.equal(coins(game).length, 0)
  hurt(game, 'p1', bird, 999, 'ink', 0, 1)
  assert.ok(coins(game).length >= 2 + COIN.fall + 1)
})
