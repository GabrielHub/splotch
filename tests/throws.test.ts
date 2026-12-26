import { strict as assert } from 'node:assert'
import { test } from 'vite-plus/test'
import { BOOKS } from '../src/effects/flipbook.ts'
import { STUFFS, stuffOf, throwOf, THROWS } from '../src/effects/throws.ts'
import { RECIPES, type GameEvent, type Spell } from '../src/model.ts'
import { school } from '../src/recipes.ts'

const event = (kind: GameEvent['kind'], more: Partial<GameEvent> = {}) => ({ kind, ...more }) as GameEvent

test('every spell throws something, and the four elements each throw their own', () => {
  for (const spell of Object.keys(RECIPES) as Spell[])
    assert.ok(BOOKS.includes(stuffOf(school(spell))), spell)
  const own = (['x', 'b', 'y', 'a'] as Spell[]).map((spell) => stuffOf(school(spell)))
  assert.equal(new Set(own).size, 4)
})

test('water throws ice where it freezes, and nothing else changes', () => {
  assert.equal(stuffOf('tide'), 'drop')
  assert.equal(stuffOf('tide', true), 'flake')
  for (const s of ['flame', 'bolt', 'vine']) assert.equal(stuffOf(s, true), stuffOf(s))
})

test('a heavy landing calls for the big throw, and quiet events for none', () => {
  assert.equal(throwOf(event('impact')), 'impact')
  assert.equal(throwOf(event('impact', { heavy: true })), 'blast')
  assert.equal(throwOf(event('impact', { hazard: 'meteor' })), 'blast')
  assert.equal(throwOf(event('spawn')), undefined)
  assert.equal(throwOf(event('spawn', { heavy: true })), 'back')
  assert.equal(throwOf(event('heal')), undefined)
  for (const name of ['hit', 'cast', 'dash', 'death', 'crack', 'break', 'dud'] as const)
    assert.equal(throwOf(event(name)), name)
})

test('nothing thrown outlasts the moment it belongs to', () => {
  for (const [name, { life }] of Object.entries(STUFFS)) assert.ok(life > 0 && life < 1.5, name)
  for (const [name, { count, chips }] of Object.entries(THROWS)) assert.ok(count + chips < 400, name)
})
