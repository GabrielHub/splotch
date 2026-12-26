import assert from 'node:assert/strict'
import { Color, PointLight } from 'three'
import { test } from 'vite-plus/test'
import { setLook } from '../src/looks.ts'
import { SpellMap } from '../src/spellMap.ts'

const red = new Color('#ff3020')
const lamp = (x: number, intensity: number) => {
  const l = new PointLight('#ff3020', intensity)
  l.position.set(x, 1, 0)
  return l
}
const point = (map: SpellMap, x: number, power: number) => map.shed([x, 1, 0], [x, 1, 0], red, power)

test('the map only draws what the lamps leave out, and all of it once a lamp has gone', () => {
  const map = new SpellMap()
  const lamps = [lamp(0, 15), lamp(5, 0), lamp(10, 0)]
  point(map, 0, 15)
  assert.equal(map.share(lamps), 0)
  // A brighter spell elsewhere takes the lamp.
  lamps[0].position.x = 20
  assert.equal(map.share(lamps), 1)
  assert.deepEqual(map.drawn, [15])
})

test('a long light goes on as one light, and dies away when nobody asks for it', () => {
  const map = new SpellMap()
  for (let frame = 0; frame < 5; frame++) {
    map.dim(0.9)
    map.shed([0, 1, 0], [8 + frame * 0.05, 1, 0], red, 20)
    // A spark in the middle of it is a light of its own.
    point(map, 4, 6)
  }
  assert.equal(map.all.length, 2)
  // No lamp can stand in for a whole line.
  assert.deepEqual(new Set((map.share([lamp(0, 30)]), map.drawn)), new Set([20, 6]))
  for (let frame = 0; frame < 80; frame++) map.dim(0.9)
  assert.equal(map.all.length, 0)
  assert.equal(map.share([]), 0)
})

test('a crowd of spells never drops a bright one for a dim one', () => {
  const map = new SpellMap()
  for (let i = 0; i < 60; i++) point(map, i * 2, 60 - i)
  map.share([])
  assert.ok(map.drawn.length <= 32)
  assert.ok(map.drawn.includes(60) && map.drawn.includes(45))
  assert.ok(Math.min(...map.drawn) >= 28)
})

test('switched off, it keeps nothing', () => {
  setLook('spellMap', { on: false })
  const map = new SpellMap()
  point(map, 0, 15)
  assert.equal(map.all.length, 0)
  setLook('spellMap', { on: true })
})
