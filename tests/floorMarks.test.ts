import assert from 'node:assert/strict'
import { Color } from 'three'
import { test } from 'vite-plus/test'
import { FloorMarks, LEAVE } from '../src/floorMarks.ts'

const red = new Color('red')
const DANGER = 12
const setup = () => new FloorMarks({ vertexShader: '', fragmentShader: '', uniforms: {} }, 8, 7)
const put = (m: FloorMarks, x: number, age = 0.5) => m.put(DANGER, x, 0, 1, red, 1, age, 0, 0)
const life = (m: FloorMarks, i: number) => {
  const a = m.mesh.geometry.getAttribute('life')
  return { drawn: a.getX(i), gone: a.getY(i) }
}

test('a warning draws itself in, then clears away after its owner is done with it', () => {
  const m = setup()
  m.begin(1)
  m.cue('a')
  put(m, 0)
  m.end()
  assert.deepEqual(life(m, 0), { drawn: 0, gone: -1 })
  // A paused game draws the same moment again.
  for (const t of [1, 1.1, 1.3]) {
    m.begin(t)
    m.cue('a')
    put(m, 0.1)
    m.end()
    assert.equal(m.mesh.count, 1)
  }
  assert.equal(life(m, 0).drawn, 1)
  m.begin(1.4)
  m.end()
  m.begin(1.4 + LEAVE / 2)
  m.end()
  assert.equal(m.mesh.count, 1)
  assert.ok(Math.abs(life(m, 0).gone - 0.5) < 1e-5)
  m.begin(1.5 + LEAVE)
  m.end()
  assert.equal(m.mesh.count, 0)
})

test('one of several warnings can end while the others stay', () => {
  const m = setup()
  m.begin(1)
  m.cue('boss', 3)
  put(m, -5)
  put(m, 5)
  m.end()
  m.begin(1.2)
  m.cue('boss', 3)
  put(m, 5)
  m.end()
  assert.equal(m.mesh.count, 2)
  assert.deepEqual(life(m, 0), { drawn: 1, gone: -1 })
  assert.equal(life(m, 1).gone, 0)
})

test('the next blow on the same spot starts over', () => {
  const m = setup()
  m.begin(1)
  m.cue('a')
  put(m, 0, 0.99)
  m.end()
  m.begin(1.1)
  m.cue('a')
  put(m, 0, 0.05)
  m.end()
  assert.equal(m.mesh.count, 2)
  assert.equal(life(m, 0).drawn, 0)
})

test('marks without an owner simply come and go', () => {
  const m = setup()
  m.begin(1)
  put(m, 0)
  m.end()
  assert.deepEqual(life(m, 0), { drawn: 1, gone: -1 })
  m.begin(1.01)
  m.end()
  assert.equal(m.mesh.count, 0)
})
