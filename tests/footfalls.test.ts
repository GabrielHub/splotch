import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { Footwork, plantedSide } from '../src/footfalls.ts'
import { actor } from '../src/systems/match.ts'

const mage = () => actor({ id: 'p1', name: 'Rook', role: 'mage', skin: 0 }, { x: 0, z: 0 })

test('the gait plants alternating boots at the same stride phases across frame rates', () => {
  for (const frames of [30, 60, 144]) {
    const sides = []
    for (let i = 0; i < frames; i++) {
      const side = plantedSide((18 * i) / frames, (18 * (i + 1)) / frames)
      if (side) sides.push(side)
    }
    assert.deepEqual(sides, [-1, 1, -1, 1, -1, 1])
  }
})

test('steps use the sole, dashes use travel, and a new dash can start at the last position', () => {
  const feet = new Footwork()
  const a = mage()
  a.vx = 5
  const sole = { x: 0.2, z: -0.3 }
  assert.equal(feet.contact(a, sole)?.x, sole.x)
  a.dash = 0.1
  assert.equal(feet.contact(a, sole)?.kind, 'dash')
  assert.equal(feet.contact(a, sole), undefined)
  a.x = 1
  assert.equal(feet.contact(a)?.x, 1)
  a.dash = 0
  assert.equal(feet.contact(a), undefined)
  a.dash = 0.1
  assert.equal(feet.contact(a)?.kind, 'dash')
})

test('a stride can finish between room snapshots and only sounds once', () => {
  const feet = new Footwork()
  const a = mage()
  a.vx = 5
  feet.contact(a)
  a.x += 0.3
  feet.contact(a)
  assert.equal(feet.contact(a, a)?.kind, 'step')
  assert.equal(feet.contact(a, a), undefined)
})

test('a hard fall lands once, compresses and recovers, ignoring small bumps and flying creatures', () => {
  const feet = new Footwork()
  const a = mage()
  for (const vy of [0, -1, 0, 5, -3, -6]) {
    a.vy = vy
    assert.equal(feet.contact(a), undefined)
  }
  a.vy = 0
  assert.equal(feet.contact(a)?.kind, 'land')
  assert.equal(feet.contact(a, a), undefined)
  assert.ok(feet.compression(0.06) > 0.4)
  assert.equal(feet.compression(0.3), 0)
  a.kind = 'arcwing'
  a.vy = -7
  assert.equal(feet.contact(a), undefined)
  a.vy = 0
  assert.equal(feet.contact(a), undefined)
})
