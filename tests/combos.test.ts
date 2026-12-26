import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { placeField } from '../src/alchemy.ts'
import { cast, impact, paint, plannedSummon } from '../src/combat.ts'
import {
  COMBO_SECONDS,
  FINISHERS,
  PVP_KILLS,
  idle,
  loaded,
  setupFor,
  type Reaction,
  type Element,
  type Input,
  type Spell,
} from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'

const mage = (id: string) => ({ id, name: id, role: 'mage' as const, skin: 0 })
function duel() {
  const g = createGame('pvp', [mage('p'), mage('q')], 7)
  if (g.phase === 'intro') step(g, {}, g.timer)
  const [p, q] = g.actors
  Object.assign(p, { x: 0, z: 4, dx: 0, dz: -1, invuln: 0 })
  Object.assign(q, { x: 0, z: -4, invuln: 0 })
  const hit = (power: number, spell: Spell = 'ink', at = q) =>
    impact(g, at, { owner: p.id, spell, heavy: true, charge: 1, power, dx: 0, dz: -1 }, 1, at)
  const react = (base: Element, next: Element) => {
    const point = { x: 0, z: 0 }
    placeField(g, paint(g, q.id, point, base, 2))
    impact(g, point, { owner: p.id, spell: next, heavy: false, charge: 0, power: 1, dx: 0, dz: -1 }, 1)
  }
  return { g, p, q, hit, react }
}

test('each floor reaction opens six Heavy follow-ups for the triggering caster with matching previews', () => {
  for (const [pair, row] of Object.entries(FINISHERS)) {
    assert.equal(Object.keys(row).length, 6)
    for (const [hand, result] of Object.entries(row)) {
      const { g, p, q, react } = duel()
      const [base, next] = [...setupFor(pair as Reaction)] as Element[]
      react(base, next)
      assert.equal(p.combo, pair)
      assert.equal(q.combo, undefined)
      p.queue = [...hand] as Element[]
      p.attack = 'heavy'
      p.range = 4
      p.charge = 1
      assert.equal(loaded(p, 'light'), hand)
      assert.equal(loaded(p), result)
      const preview = plannedSummon(g, p)
      assert.equal(preview[0]?.spell, result)
      cast(g, p, 'heavy')
      assert.equal(g.hazards[0]?.spell, result)
      assert.equal(p.combo, undefined)
      assert.equal(p.comboUntil, undefined)
    }
  }
})

test('a recipe alone cannot prime a combo and the next cast or expiry closes it', () => {
  const { g, p, react } = duel()
  p.queue = ['b', 'x']
  cast(g, p, 'light')
  assert.equal(p.combo, undefined)
  react('x', 'b')
  p.queue = ['a']
  assert.equal(loaded(p), 'xxba')
  cast(g, p, 'light')
  assert.equal(p.combo, undefined)
  assert.ok(g.events.some((e) => e.kind === 'cast' && e.spell === 'a'))
  react('x', 'b')
  step(g, {}, COMBO_SECONDS + 0.1)
  assert.equal(p.combo, undefined)
  assert.equal(p.comboUntil, undefined)
})

test('Water then Fire then Spark + Growth earns a single Supernova cut in play', () => {
  const g = createGame('training', [mage('p')], 7)
  const act = (dt: number, input: Partial<Input> = {}) => step(g, { p: { ...idle(), az: -1, ...input } }, dt)
  for (const rune of ['x', 'b'] as const) {
    act(0.1, { press: [rune], light: true })
    act(0.35)
  }
  const p = g.actors[0]
  assert.equal(p.combo, 'xb')
  act(1.15, { press: ['y', 'a'], heavy: true })
  act(0.02)
  assert.equal(g.hazards[0]?.spell, 'xbya')
  for (let frame = 0; frame < 120 && !g.hitStop; frame++) act(1 / 60)
  assert.equal(g.hitStop?.kind, 'combo')
  assert.equal(g.hitStop.spell, 'xbya')
  act(g.hitStop.left)
  for (let frame = 0; frame < 180; frame++) {
    act(1 / 60)
    assert.equal(Boolean(g.hitStop), false)
    assert.ok(!p.combo)
  }
})

test('the winning hit freezes both players and the match clock before the result', () => {
  const { g, p, q, hit } = duel()
  p.kills = PVP_KILLS - 1
  q.hp = 2
  hit(90)
  assert.equal(g.hitStop?.kind, 'ko')
  assert.equal(g.hitStop.target, q.id)
  const { time, timer, seed, seq } = g
  const victim = structuredClone(q)
  step(g, { p: { ...idle(), mx: 1, heavy: true } }, 0.2)
  assert.equal(g.phase, 'playing')
  assert.equal(g.winner, null)
  assert.deepEqual({ time: g.time, timer: g.timer, seed: g.seed, seq: g.seq }, { time, timer, seed, seq })
  assert.deepEqual(q, victim)
  assert.equal(p.charge, 0)
  assert.deepEqual(g.events, [])
  step(g, {}, g.hitStop.left)
  assert.equal(g.hitStop, undefined)
  assert.equal(g.phase, 'over')
  assert.equal(g.winner, p.id)
})

test('a small hit stays live and a frozen tap, hand and dash each execute once', () => {
  const { g, p, q, hit } = duel()
  q.hp = q.maxHp = 1000
  hit(1)
  assert.equal(Boolean(g.hitStop), false)
  hit(85)
  const stop = g.hitStop
  assert.ok(stop)
  assert.equal(stop.kind, 'smash')
  step(g, { p: { ...idle(), press: ['y'], dash: true, mx: 1, heavy: true, az: -1 } }, 0.08)
  step(g, { p: idle() }, 0.04)
  assert.equal(p.casts, 0)
  assert.deepEqual(p.queue, [])
  const copy = structuredClone(g),
    dt = stop.left + 0.2
  for (const game of [g, copy]) {
    step(game, {}, dt)
    assert.equal(game.actors[0].casts, 1)
    assert.deepEqual(
      game.events.filter((e) => e.kind === 'cast').map((e) => e.spell),
      ['y'],
    )
    assert.equal(game.events.filter((e) => e.kind === 'dash').length, 1)
  }
  assert.deepEqual(copy, g)
  hit(85)
  assert.equal(Boolean(g.hitStop), false)
  q.hp = 1
  hit(85)
  assert.equal(g.hitStop?.kind, 'ko')
})

test('Clear cancels a held charge through the stop and requires a fresh trigger', () => {
  for (const release of [true, false]) {
    const { g, p, hit } = duel()
    const heavy = { ...idle(), heavy: true }
    step(g, { p: { ...heavy, press: ['b'] } }, 0.1)
    hit(85)
    assert.ok(g.hitStop)
    step(g, { p: { ...heavy, clear: true } }, 0.04)
    step(g, { p: release ? idle() : heavy }, g.hitStop.left + 0.1)
    step(g, { p: idle() }, 0.1)
    assert.equal(p.casts, 0)
    assert.deepEqual(p.queue, [])
    step(g, { p: heavy }, 0.05)
    step(g, { p: idle() }, 0.1)
    assert.equal(p.casts, 1)
  }
})

test('releasing during a stop commits the aim before the pointer moves away', () => {
  const { g, hit } = duel()
  step(g, { p: { ...idle(), heavy: true, press: ['y'], ax: -1, mouse: true } }, 0.3)
  hit(85)
  assert.ok(g.hitStop)
  step(g, { p: { ...idle(), ax: 1, mouse: true } }, 0.05)
  step(g, { p: { ...idle(), ax: -1, mouse: true } }, g.hitStop.left + 0.05)
  const shot = g.events.find((e) => e.kind === 'cast')
  assert.ok(shot && shot.dx! > 0.99)
})

test('Storm lily waits for its main bolt and a late KO cannot replay the same close-up', () => {
  const { g, p, q, react } = duel()
  react('x', 'y')
  q.hp = q.maxHp = 600
  p.queue = ['a']
  p.attack = 'heavy'
  p.charge = 1
  p.range = 8
  cast(g, p, 'heavy')
  assert.equal(g.hazards[0]?.spell, 'xxya')
  step(g, {}, 1.4)
  assert.ok(q.hp < q.maxHp)
  assert.equal(Boolean(g.hitStop), false)
  step(g, {}, 0.25)
  assert.equal(g.hitStop?.kind, 'combo')
  assert.equal(g.hitStop.spell, 'xxya')
  step(g, {}, g.hitStop.left)
  q.hp = 1
  impact(
    g,
    q,
    {
      owner: p.id,
      spell: 'y',
      castSpell: 'xxya',
      heavy: true,
      charge: 1,
      power: 70,
      hazard: 'bolt',
      dx: 0,
      dz: -1,
    },
    1,
    q,
  )
  assert.equal(q.hp, 0)
  assert.equal(g.hitStop, undefined)
})
