import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { affinity, enemies } from '../src/enemies.ts'
import { type Game, type GameEvent, type Player } from '../src/model.ts'
import { idle } from '../src/model.ts'
import { createStateDecoder, createStateEncoder } from '../src/protocol.ts'
import { step } from '../src/sim.ts'
import { COUNTERS } from '../src/systems/rules.ts'
import { DOLLOP, FLAT, HOP, REST, SLIMES, SWELL, slimesOf } from '../src/systems/bosses/dollop.ts'
import type { Boss } from '../src/systems/bosses/kit.ts'
import { spawnFoe } from '../src/systems/match.ts'
import { bossRun } from './bossRun.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 2, role: 'mage' }
const ally: Player = { id: 'q', name: 'Ash', skin: 0, role: 'ranger' }

function kitchen(roster = [me]) {
  const game = bossRun('dollop', roster)
  const world = ecs(game)
  world.remove(world.monsters.filter((a) => a.kind !== 'dollop'))
  game.remaining = 0
  const boss = world.gimmick('dollop')[0] as Boss<'dollop'>
  for (const [i, a] of world.team.entries()) Object.assign(a, { invuln: 1e4, x: -8 + i, z: 6 })
  return { game, world, boss }
}
const run = (game: Game, seconds: number, until?: () => boolean) => {
  const seen: GameEvent[] = []
  for (let t = 0; t < seconds && !until?.(); t += 1 / 60) {
    step(game, {}, 1 / 60)
    seen.push(...game.events)
  }
  return seen
}

test('each slime is immune to its own element and weak to one other', () => {
  const { game } = kitchen()
  for (const kind of SLIMES) {
    const own = affinity(kind)!
    const a = spawnFoe(game, kind, { x: 5, z: 5 }, 9)
    const rune = enemies[kind].queue[0]
    hurt(game, me.id, a, 30, rune, 1, 0)
    assert.equal(a.hp, a.maxHp, `${kind} shrugs off its own color`)
    assert.ok(game.events.some((e) => e.target === a.id && e.resist && !e.value))
    const counter = SLIMES.find((k) => affinity(k) === COUNTERS[own])!
    const plain = SLIMES.find((k) => k !== kind && k !== counter)!
    hurt(game, me.id, a, 8, enemies[plain].queue[0], 1, 0)
    const base = a.maxHp - a.hp
    hurt(game, me.id, a, 8, enemies[counter].queue[0], 1, 0)
    assert.ok(a.maxHp - a.hp - base > base * 1.2, `${kind} is weak to ${COUNTERS[own]}`)
  }
})

test('a spell of its own color leaves no mark on a slime and does not move it', () => {
  const { game, world, boss } = kitchen()
  boss.dollop.clock = 1e4
  const p = world.fighter(me.id)!
  Object.assign(p, { x: 4, z: 6, dx: 0, dz: -1 })
  const a = spawnFoe(game, 'emberslime', { x: 4, z: 3 }, 1e4)
  a.root = 0
  const input = { ...idle(), az: -1 }
  step(game, { p: { ...input, press: ['b'] } }, 1 / 60)
  step(game, { p: { ...input, light: true } }, 1 / 60)
  let struck = false
  for (let t = 0; t < 1 && !struck; t += 1 / 60) {
    step(game, { p: input }, 1 / 60)
    struck = game.events.some((e) => e.kind === 'hit' && e.target === a.id)
  }
  assert.ok(struck)
  assert.equal(a.hp, a.maxHp)
  assert.equal(a.mark, undefined)
  assert.equal(a.launch, undefined)
  assert.equal(a.burn, 0)
})

test('it moves only by bouncing, and never far', () => {
  const { game, world, boss } = kitchen()
  boss.dollop.hops = -1e4
  let last = { x: boss.x, z: boss.z },
    far = 0,
    high = 0
  const start = { ...last }
  for (let t = 0; t < 8; t += 1 / 60) {
    const before = boss.dollop.state
    step(game, {}, 1 / 60)
    high = Math.max(high, boss.y)
    if (before !== HOP && boss.dollop.state !== HOP)
      assert.ok(Math.hypot(boss.x - last.x, boss.z - last.z) < 1e-6, 'it stands still on the floor')
    if (before === HOP && boss.dollop.state === REST)
      far = Math.max(far, Math.hypot(boss.x - boss.dollop.fx, boss.z - boss.dollop.fz))
    last = { x: boss.x, z: boss.z }
  }
  assert.ok(high > 2)
  assert.ok(far > 1 && far <= DOLLOP.stride + 0.01, `${far}`)
  const [p] = world.team
  assert.ok(Math.hypot(p.x - boss.x, p.z - boss.z) < Math.hypot(p.x - start.x, p.z - start.z))
})

test('what it spits is part of its body, and it takes back what it lands on', () => {
  const { game, boss } = kitchen()
  run(game, 6, () => boss.dollop.state === SWELL)
  const load = boss.dollop.load
  assert.equal(load, DOLLOP.spit[0])
  const whole = boss.hp
  run(game, 4, () => boss.dollop.state === FLAT)
  const slimes = [...slimesOf(game, boss)]
  assert.equal(slimes.length, load)
  assert.equal(new Set(slimes.map((a) => a.kind)).size, load, 'every one a different color')
  assert.ok(Math.abs(whole - boss.hp - load * DOLLOP.piece * boss.maxHp) < 1)
  run(game, 1.6)
  for (const a of slimes) {
    assert.ok(a.y < 1.2, 'they have landed')
    assert.ok(Math.hypot(a.x - boss.x, a.z - boss.z) > 2.4, 'clear of it')
  }
  // Its next bounce comes down on one of them.
  const [a, ...rest] = slimes
  for (const b of rest) Object.assign(b, { x: 11, z: -9, root: 1e4, stun: 1e4 })
  Object.assign(a, { stun: 1e4 })
  const before = boss.hp
  Object.assign(boss.dollop, { state: HOP, clock: 0.05, x: a.x, z: a.z, fx: boss.x, fz: boss.z })
  const events = run(game, 0.2)
  assert.ok(events.some((e) => e.kind === 'gulp' && e.target === a.id))
  assert.ok(!events.some((e) => e.kind === 'death'))
  assert.ok(boss.hp > before)
  assert.equal(slimesOf(game, boss).length, rest.length)
})

test('spitting never kills it, and a full court stops it', () => {
  const { game, boss } = kitchen([me, ally])
  boss.hp = boss.maxHp * 0.13
  run(game, 60)
  assert.ok(boss.hp > boss.maxHp * (DOLLOP.keep - 0.01))
  assert.ok(slimesOf(game, boss).length <= DOLLOP.limit + 2)
})

test('it shrinks as it is worn away', () => {
  const { game, boss } = kitchen()
  assert.equal(boss.scale, DOLLOP.size[0])
  boss.hp = boss.maxHp / 2
  run(game, 3, () => boss.dollop.state === REST && boss.scale < DOLLOP.size[0])
  assert.ok(boss.scale < 3 && boss.scale > DOLLOP.size[1])
})

test('its slimes go when it does', () => {
  const { game, boss } = kitchen()
  run(game, 9, () => slimesOf(game, boss).length > 2)
  boss.exposed = 0
  const kills = game.actors[0].kills
  hurt(game, me.id, boss, 1e5, 'b', 0, 1)
  const events = run(game, 0.2)
  assert.equal(ecs(game).monsters.filter((a) => a.hp > 0).length, 0)
  assert.equal(events.filter((e) => e.kind === 'death').length >= 3, true)
  assert.equal(game.actors[0].kills, kills + 1, 'only the boss counts')
})

test('it crushes whoever is under it, and only slows those beside it', () => {
  const { game, world, boss } = kitchen([me, ally])
  const [p, q] = world.team
  const at = { x: 0, z: 0 }
  Object.assign(p, { x: 0.4, z: 0, invuln: 0 })
  Object.assign(q, { x: 3.9, z: 0, invuln: 0 })
  Object.assign(boss.dollop, { state: HOP, clock: 0.02, ...at, fx: 0, fz: 0 })
  run(game, 0.05)
  assert.ok(p.hp < p.maxHp)
  assert.equal(q.hp, q.maxHp)
  assert.ok(q.slow > 0.5)
})

test('its body and its slimes reach every client', () => {
  const { game, boss } = kitchen()
  run(game, 9, () => slimesOf(game, boss).length > 2)
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  const got = dec.decode(enc.encode({ type: 'state', data: game, first: true, ack: {} }))
  assert.ok(got.type === 'state')
  const seen = got.data
  const copy = seen.actors.find((a) => a.id === boss.id)!
  assert.equal(copy.dollop!.state, boss.dollop.state)
  assert.equal(copy.dollop!.beat, boss.dollop.beat)
  assert.ok(Math.abs(copy.scale - boss.scale) < 0.02)
  assert.equal(seen.actors.filter((a) => (SLIMES as readonly string[]).includes(a.kind)).length, 3)
})
