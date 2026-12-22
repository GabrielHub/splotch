import { test } from 'vite-plus/test'
import assert from 'node:assert/strict'
import { covers, family, outline, REACH, SHAPES, type Footprint } from '../src/footprint.ts'
import { GroundFields } from '../src/groundFields.ts'
import { FIELD } from '../src/sunlight.ts'
import { RECIPES, type Field, type Spell } from '../src/model.ts'

const spells = Object.keys(RECIPES) as Spell[]
const around = Array.from({ length: 360 }, (_, i) => (i * Math.PI) / 180)
const places = Array.from({ length: 40 }, (_, i) => ({ x: (i * 7.3) % 20, z: (i * 3.9) % 20, r: 2, turn: i }))

test('every element has its own uneven outline without changing the reach of a spell overall', () => {
  // Ice has no recipe. Only a cold stage makes it.
  assert.deepEqual(new Set([...spells.map(family), 'frost']), new Set(Object.keys(SHAPES)))
  for (const spell of spells)
    for (const place of places) {
      const edge = around.map((a) => outline({ ...place, spell }, a))
      const area = edge.reduce((sum, r) => sum + r * r, 0) / edge.length
      assert.ok(Math.abs(area - 1) < 0.04, `${spell} covers ${area}`)
      assert.ok(Math.max(...edge) - Math.min(...edge) > 0.2, `${spell} is nearly round`)
      assert.ok(Math.min(...edge) >= REACH.min && Math.max(...edge) <= REACH.max)
      // The outline closes where the angle wraps.
      assert.ok(
        Math.abs(outline({ ...place, spell }, -Math.PI) - outline({ ...place, spell }, Math.PI)) < 1e-9,
      )
    }
  const [here, there] = places
  assert.notEqual(outline({ ...here, spell: 'b' }, 1), outline({ ...there, spell: 'b' }, 1))
})

test('standing inside the drawn edge is what counts, plus the width of a body', () => {
  const f: Footprint = { x: 3, z: -2, r: 2, spell: 'b', turn: 1 }
  for (const a of around) {
    const at = (d: number) => ({ x: f.x + Math.sin(a) * d, z: f.z + Math.cos(a) * d })
    const edge = f.r * outline(f, a)
    assert.ok(covers(f, at(edge - 0.01)))
    assert.ok(!covers(f, at(edge + 0.01)))
    assert.ok(covers(f, at(edge + 0.39), 0.4))
    assert.ok(!covers(f, at(edge + 0.41), 0.4))
  }
})

test('a live field is drawn out to the edge that the rules use', () => {
  const ground = new GroundFields()
  for (const spell of ['x', 'b', 'a', 'xa', 'xxy'] as const) {
    const field: Field = {
      x: 4.2,
      z: -6.1,
      r: 2.6,
      turn: 2,
      spell,
      kind: 'water',
      life: 2,
      duration: 4,
      id: 1,
      color: '#fff',
      owner: 'p1',
      time: 0,
    }
    ground.update([field], 0, () => {})
    const { width, data } = ground.texture.image
    assert.ok(data)
    const drawn = (x: number, z: number) => {
      const at = (n: number) => Math.floor((n / FIELD + 0.5) * width)
      return data[4 * (at(z) * width + at(x)) + 1] > 128
    }
    for (const a of around) {
      const edge = field.r * outline(field, a)
      assert.ok(drawn(field.x + Math.sin(a) * (edge - 0.3), field.z + Math.cos(a) * (edge - 0.3)))
      assert.ok(!drawn(field.x + Math.sin(a) * (edge + 0.5), field.z + Math.cos(a) * (edge + 0.5)))
    }
  }
})

test('a splash spreads out as it lands', () => {
  const ground = new GroundFields()
  const field: Field = {
    ...places[0],
    spell: 'x',
    kind: 'water',
    life: 4,
    duration: 4,
    id: 1,
    color: '#fff',
    owner: 'p1',
    time: 0,
  }
  const coverage = (age: number) => {
    ground.update([field], age, () => {})
    const data = ground.texture.image.data
    assert.ok(data)
    let n = 0
    for (let i = 1; i < data.length; i += 4) if (data[i]) n++
    return n
  }
  const [early, middle, settled] = [0.03, 0.12, 0.4].map(coverage)
  assert.ok(early < middle && middle < settled)
  assert.equal(coverage(1), settled)
})
