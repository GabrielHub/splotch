import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { cast, hurt } from '../src/combat.ts'
import { assign, contested, crewsOf, goal, victor } from '../src/crews.ts'
import type { Game, Player } from '../src/model.ts'
import { StateDecoder, StateEncoder } from '../src/protocol.ts'
import { createGame, step } from '../src/sim.ts'
import { calling, codeOf, isDropping, isSplotch, REVIVE } from '../src/systems/revive.ts'

const player = (id: string, crew?: number, bot = false): Player => ({
  id,
  name: id,
  role: 'mage',
  skin: 0,
  bot,
  ...(crew !== undefined && { crew }),
})
const pairs = () => createGame('pvp', [player('a', 0), player('b', 1), player('c', 0), player('d', 1)], 5)
const settle = (g: Game) => g.actors.forEach((a) => (a.invuln = 0))
const hold = (g: Game, seconds: number, inputs = {}) => {
  for (let t = 0; t < seconds; t += 1 / 60) step(g, inputs, 1 / 60)
}

test('nobody has to pick: missing colors are filled with free ones', () => {
  assert.deepEqual(assign([{}, {}, {}, {}]), [0, 1, 2, 3])
  assert.deepEqual(assign([{ crew: 1 }, {}, { crew: 1 }]), [1, 0, 1])
  assert.equal(contested([{ crew: 2 }, { crew: 2 }]), false)
  assert.equal(contested([{}, {}]), true)
  const g = createGame('pvp', [player('a'), player('b')])
  assert.deepEqual(
    g.actors.map((a) => a.crew),
    [0, 1],
  )
})

test('teammates start side by side', () => {
  const [a, b, c] = pairs().actors
  assert.ok(Math.hypot(a.x - c.x, a.z - c.z) < 13)
  assert.ok(Math.hypot(a.x + c.x, a.z + c.z) > 1, 'not across the court')
  assert.ok(Math.hypot(b.x + pairs().actors[3].x, b.z + pairs().actors[3].z) > 1)
})

test('a hit on your own color is a glancing mistake and never scores', () => {
  const g = pairs()
  settle(g)
  const [a, b, c] = g.actors
  hurt(g, 'a', c, 40, 'ink', 1, 0)
  hurt(g, 'a', b, 40, 'ink', 1, 0)
  assert.ok(c.maxHp - c.hp <= 16)
  assert.equal(b.maxHp - b.hp, 40)
  c.hp = 1
  c.backlashUntil = 0
  hurt(g, 'a', c, 40, 'ink', 1, 0)
  assert.equal(c.hp, 0)
  assert.equal(a.kills, 0)
})

test('a color scores together, goes further to win, and wins together', () => {
  const g = pairs()
  const [a, b, c] = g.actors
  assert.equal(goal(g), 8)
  assert.equal(goal(createGame('pvp', [player('a'), player('b')])), 5)
  a.kills = 3
  c.kills = 5
  b.kills = 7
  assert.equal(crewsOf(g).find((x) => x.crew === 0)!.kills, 8)
  step(g, {}, 1 / 60)
  assert.equal(g.phase, 'over')
  assert.equal(g.winner, 'c')
  assert.ok(victor(g, 'a') && victor(g, 'c') && !victor(g, 'b'))
})

test('a teammate can call you back, and a rival cannot', () => {
  const g = pairs()
  settle(g)
  const [a, b, c] = g.actors
  hurt(g, 'b', c, 999, 'ink', 1, 0)
  assert.ok(isSplotch(g, c))
  assert.equal(c.respawn, REVIVE.away)
  hold(g, REVIVE.duel + 0.1)
  a.queue = [...codeOf(g, c)]
  b.queue = [...codeOf(g, c)]
  assert.equal(calling(g, b), undefined)
  assert.equal(calling(g, a)?.id, 'c')
  cast(g, a, 'light')
  assert.ok(isDropping(c))
  hold(g, REVIVE.drop + 0.05)
  assert.ok(c.hp > 0 && c.hp <= c.maxHp * REVIVE.duelHealth + 0.01)
  assert.equal(c.crew, 0)
})

test('a fallen color comes back by itself, and alone it is as quick as ever', () => {
  const g = pairs()
  settle(g)
  const [a, , c] = g.actors
  hurt(g, 'b', c, 999, 'ink', 1, 0)
  hurt(g, 'b', a, 999, 'ink', 1, 0)
  hold(g, REVIVE.routed + 0.1)
  assert.ok(a.hp > 0 && c.hp > 0)
  const solo = createGame('pvp', [player('a'), player('b')])
  settle(solo)
  hurt(solo, 'b', solo.actors[0], 999, 'ink', 1, 0)
  assert.equal(isSplotch(solo, solo.actors[0]), false)
  hold(solo, 3.1)
  assert.ok(solo.actors[0].hp > 0)
})

test('bots fight the other color and call their own back', () => {
  let called = 0,
    friendly = 0
  for (let seed = 1; seed <= 3; seed++) {
    const g = createGame(
      'pvp',
      [0, 1, 0, 1].map((crew, i) => player('p' + i, crew, true)),
      seed,
      'hard',
    )
    for (let t = 0; t < 60 * 180 && g.phase === 'playing'; t++) {
      step(g, {}, 1 / 60)
      for (const e of g.events) {
        if (e.kind === 'recall' && !e.small) called++
        if (e.kind === 'death' && e.friendly) friendly++
      }
    }
    assert.equal(g.phase, 'over')
  }
  assert.ok(called > 0, 'somebody was called back')
  assert.ok(friendly < 6)
})

test('colors survive the wire', () => {
  const g = pairs()
  const frame = new StateEncoder().encode({ type: 'state', data: g, first: true, ack: {} })
  const m = new StateDecoder().decode(frame)
  assert.ok(m.type === 'state')
  assert.deepEqual(
    m.data.actors.map((a) => a.crew),
    [0, 1, 0, 1],
  )
})
