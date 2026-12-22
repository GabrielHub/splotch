import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import type { Element, Game, Player } from '../src/model.ts'
import { createStateDecoder, encodeState } from '../src/protocol.ts'
import { step } from '../src/sim.ts'
import { HELLBOX } from '../src/systems/bosses/hellbox.ts'
import { propsOf, type Boss } from '../src/systems/bosses/kit.ts'
import {
  DOWN,
  HANDS,
  MAKER,
  PINNED,
  clockOf,
  handIndex,
  pinHits,
  stateOf,
} from '../src/systems/bosses/maker.ts'
import { BEACHED, SWIM, UNDERTOW } from '../src/systems/bosses/undertow.ts'
import { spawnFoe, spills } from '../src/systems/match.ts'
import { bossRun } from './bossRun.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 2, role: 'mage' }
const ally: Player = { id: 'q', name: 'Ash', skin: 0, role: 'ranger' }

// A boss alone with two humans who stand still, so nothing else can land.
function duel<K extends 'undertow' | 'hellbox' | 'maker'>(kind: K, spare = true) {
  const game = bossRun(kind, [me, ally])
  const world = ecs(game)
  const boss = world.gimmicks[kind][0] as unknown as Boss<K>
  for (const a of world.monsters) if (a !== (boss as unknown)) a.stun = 1e4
  if (spare) for (const a of world.team) a.invuln = 1e4
  return { game, world, boss }
}
const run = (game: Game, seconds: number, until?: () => boolean) => {
  for (let t = 0; t < seconds && !until?.(); t += 1 / 60) step(game, {}, 1 / 60)
}
const lost = (a: { hp: number }, hit: () => void) => {
  const before = a.hp
  hit()
  return before - a.hp
}

test('Undertow answers only at the tail, and losing the last coil beaches it', () => {
  const { game, boss } = duel('undertow')
  boss.undertow.next = boss.undertow.sound = 1e4
  run(game, 0.5)
  const coils = [...propsOf(game, boss)]
  assert.equal(coils.length, UNDERTOW.coils)
  const tail = coils.at(-1)!
  const plated = lost(boss, () => hurt(game, me.id, boss, 40, 'y', 0, 1))
  const middle = lost(coils[1], () => hurt(game, me.id, coils[1], 40, 'y', 0, 1))
  const soft = lost(tail, () => hurt(game, me.id, tail, 40, 'y', 0, 1))
  assert.ok(soft > middle * 8 && soft > plated * 8, `${soft} ${middle} ${plated}`)

  for (let left = UNDERTOW.coils; left > 0; left--) {
    const now = [...propsOf(game, boss)]
    assert.equal(now.length, left)
    const last = now.at(-1)!
    const hp = boss.hp
    last.invuln = 0
    hurt(game, me.id, last, 1e4, 'y', 0, 1)
    run(game, 0.1)
    assert.ok(boss.hp < hp, 'a lost tail costs the whole serpent')
  }
  assert.equal(boss.undertow.state, BEACHED)
  assert.ok(boss.exposed! > 0)
  assert.ok(lost(boss, () => hurt(game, me.id, boss, 40, 'y', 0, 1)) > plated * 8)

  // It gets away again with a shorter body.
  run(game, 20, () => boss.undertow.state === SWIM)
  assert.equal(propsOf(game, boss).length, UNDERTOW.regrow)
})

test('Hellbox must be heated and then doused before it can be hurt', () => {
  const { game, boss } = duel('hellbox')
  boss.hellbox.next = 1e4
  const hit = (spell: Element) => lost(boss, () => hurt(game, me.id, boss, 10, spell, 0, 1))
  const cold = hit('x')
  assert.equal(boss.hellbox.open, 0, 'Water on cold metal does nothing')
  for (let i = 0; i < 20 && boss.hellbox.heat < HELLBOX.hot; i++) hit('b')
  assert.ok(boss.hellbox.heat >= HELLBOX.hot)
  hit('x')
  assert.ok(boss.hellbox.open > 0 && boss.exposed! > 0)
  assert.equal(boss.hellbox.heat, 0)
  assert.ok(hit('y') > cold * 4)
  run(game, 15, () => !boss.hellbox.open)
  assert.ok(hit('y') < 3, 'the crack closes')
})

test('a stamp rolls over whoever stands still, and a dash slips it', () => {
  const caught = (setup: (p: { x: number; z: number; dash: number }, game: Game) => void) => {
    const { game, world, boss } = duel('hellbox', false)
    boss.hellbox.next = 1e4
    boss.x = boss.z = 0
    const [p, q] = world.team
    q.invuln = 1e4
    Object.assign(p, { x: 0, z: 5, y: 0, invuln: 0 })
    setup(p, game)
    boss.hellbox.ox = boss.hellbox.oz = 0
    boss.hellbox.near = 0.01
    const hp = p.hp
    for (let i = 0; i < 40; i++) {
      if (p.dash > 0) p.dash = 0.2
      step(game, {}, 1 / 60)
    }
    return hp - p.hp
  }
  assert.ok(caught(() => {}) > 0)
  assert.equal(
    caught((p) => (p.dash = 0.2)),
    0,
  )
})

test('the Maker can only be hurt once all four hands are pinned by their counters', () => {
  const { game, boss } = duel('maker')
  boss.maker.next = 1e4
  run(game, 0.2)
  assert.equal(
    lost(boss, () => hurt(game, me.id, boss, 500, 'ink', 0, 1)),
    0,
    'it stands off the page',
  )
  const answer: Record<string, Element> = { tidehand: 'y', emberhand: 'x', sparkhand: 'a', roothand: 'b' }
  const hands = [...propsOf(game, boss)]
  assert.equal(hands.length, HANDS.length)
  for (const hand of hands) {
    const i = handIndex(hand.kind)
    // As a slam leaves it.
    Object.assign(boss.maker, { ['s' + i]: DOWN, ['t' + i]: 3 })
    Object.assign(hand, { y: 0, invuln: 0 })
    const wrong = (Object.values(answer) as Element[]).find((e) => e !== answer[hand.kind])!
    hurt(game, me.id, hand, 10, wrong, 0, 1)
    assert.equal(hand.prop.fill, 0, `${wrong} does not pin ${hand.kind}`)
    for (let n = 0; n < pinHits(2); n++) hurt(game, me.id, hand, 10, answer[hand.kind], 0, 1)
    assert.equal(stateOf(boss, i), PINNED)
    assert.equal(clockOf(boss, i), 0)
  }
  run(game, 2)
  assert.ok(boss.maker.lean > 0)
  assert.ok(boss.z > MAKER.away.z + 5, 'it leans in over the rim')
  assert.ok(lost(boss, () => hurt(game, me.id, boss, 40, 'ink', 0, 1)) > 20)

  run(game, 20, () => !boss.maker.lean)
  assert.equal(boss.maker.pins, 0)
  run(game, 1)
  assert.equal(
    lost(boss, () => hurt(game, me.id, boss, 500, 'ink', 0, 1)),
    0,
  )
})

test('a hand that nobody answers goes back up', () => {
  const { game, boss } = duel('maker')
  boss.maker.next = 1e4
  boss.maker.s0 = DOWN
  boss.maker.t0 = 0.5
  run(game, 0.7)
  assert.notEqual(stateOf(boss, 0), DOWN)
})

test('a Drip splashes into Smudges, unless a reaction boils it', () => {
  const left = (reaction: boolean) => {
    const { game, world } = duel('undertow')
    const drip = spawnFoe(game, 'drip', { x: 4, z: 4 }, 1)
    run(game, 0.05)
    const before = world.actors.length
    hurt(game, me.id, drip, 1e4, 'y', 0, 1, reaction ? { reaction: 'xy' } : undefined)
    // The tick runs this right after the blow lands.
    spills(game)
    return world.actors.slice(before).filter((a) => a.kind === 'grunt').length
  }
  assert.equal(left(false), 2)
  assert.equal(left(true), 0)
})

test('a Misprint wears the look of somebody on the team, online too', () => {
  const { game, world } = duel('maker')
  for (const a of world.team) Object.assign(a, { weapon: 2, tint: 5, finish: 3, charm: 1 })
  const copy = spawnFoe(game, 'misprint', { x: 4, z: 4 }, 1)
  assert.ok(world.team.some((p) => p.role === copy.role && p.skin === copy.skin))
  assert.equal(copy.kind, 'misprint')
  const buf = encodeState({ type: 'state', first: true, ack: {}, data: game })
  const seen = createStateDecoder().decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
  assert.equal(seen.type, 'state')
  const { weapon, tint, finish, charm } = seen.data.actors.find((a) => a.id === copy.id)!
  assert.deepEqual([weapon, tint, finish, charm], [2, 5, 3, 1])
})
