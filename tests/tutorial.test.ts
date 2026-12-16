import test from 'node:test'
import assert from 'node:assert/strict'
import { idle, type Game, type Input, type Role } from '../src/model.ts'
import { createTutorial, stepTutorial } from '../src/tutorial.ts'
import { hurt } from '../src/combat.ts'

const start = (role: Role = 'mage') => createTutorial({ id: 'me', name: 'Me', role, skin: 0 })
function act(g: Game, seconds: number, input: Partial<Input> = {}) {
  stepTutorial(g, { ...idle(), ...input }, seconds)
  return g.tutorial!.stage
}

for (const role of ['mage', 'ranger', 'warrior'] as const) {
  test(`${role} can complete the First Whiteout with normal controls`, () => {
    const g = start(role)
    const me = g.actors[0]
    assert.equal(act(g, 0.26, { mz: -1 }), 'dash')
    assert.equal(act(g, 0.02, { mz: -1, dash: true }), 'water')
    act(g, 1)
    for (const [key, next] of [
      ['x', 'steam'],
      ['bx', 'storm'],
      ['yx', 'meteor'],
    ] as const) {
      act(g, 0.08, { press: [...key] as Input['press'], light: true })
      assert.equal(act(g, 1.6), next)
    }
    act(g, 1.1, { press: ['y', 'b', 'b'], heavy: true })
    assert.equal(act(g, 0.35), 'meteor', 'opening volley or spin is not the delayed rock')
    assert.equal(act(g, 0.6), 'backfire')
    assert.deepEqual(Object.keys(g.tutorial!.hits), ['water', 'steam', 'storm', 'meteor'])
    assert.equal(act(g, 0.1, { clear: true }), 'backfire')
    act(g, 0.1, { press: ['y', 'a', 'y', 'a'] })
    assert.equal(act(g, 0.05, { clear: true }), 'duel')
    assert.deepEqual(me.queue, [])
    assert.equal(g.fields.length, 0)
    const foe = g.actors[1]
    act(g, 5)
    assert.ok(foe.casts > 0)
    assert.ok(me.hp < me.maxHp)
    hurt(g, foe.id, me, 500, 'x', 0, 0)
    assert.equal(me.hp, 1)
    for (let i = 0; i < 20 && g.phase === 'playing'; i++) {
      act(g, 0.08, { press: ['x', 'y'], light: true })
      act(g, 0.6)
    }
    assert.equal(g.phase, 'over')
    assert.equal(g.winner, 'me')
  })
}

test('early attacks, reactions, misses and undercharged Meteors cannot skip lessons', () => {
  const g = start()
  const me = g.actors[0]
  assert.equal(act(g, 0.2, { dash: true, light: true, press: ['b'] }), 'move')
  assert.equal(me.casts, 0)
  act(g, 0.25, { mx: 1 })
  act(g, 0.2, { dash: true, mx: -1 })
  act(g, 0.06, { press: ['a', 'x', 'b'], ax: 1, light: true })
  assert.deepEqual(me.queue, ['x'])
  assert.equal(act(g, 1.5, { ax: 1 }), 'water')
  assert.equal(g.tutorial!.feedback, 'miss')
  act(g, 0.05, { press: ['x'], light: true })
  assert.equal(act(g, 0.5), 'steam')
  act(g, 0.05, { press: ['b'], light: true })
  assert.equal(act(g, 0.5), 'steam')
  assert.ok(g.events.some((e) => e.kind === 'hit' && e.spell === 'xb' && e.castSpell === 'b'))
  g.tutorial!.stage = 'meteor'
  act(g, 0.25, { press: ['b', 'b', 'y'], heavy: true })
  assert.equal(act(g, 1.2), 'meteor')
  assert.equal(g.tutorial!.feedback, 'short')
})

test('Backfire must be cleared, even after a harmless training misfire', () => {
  const g = start()
  g.tutorial!.stage = 'backfire'
  act(g, 0.05, { press: ['x', 'b', 'b', 'x'], heavy: true })
  assert.equal(act(g, 0.1), 'backfire')
  assert.equal(g.tutorial!.feedback, 'dud')
  assert.equal(g.actors[0].hp, g.actors[0].maxHp)
  act(g, 1)
  act(g, 0.1, { press: ['a', 'x', 'b', 'y'] })
  assert.equal(act(g, 0.05, { clear: true }), 'backfire')
  act(g, 0.1, { press: ['a', 'a', 'b', 'b'], light: true })
  assert.equal(act(g, 0.05, { clear: true, light: true }), 'duel')
  assert.equal(g.actors[0].attack, null)
})
