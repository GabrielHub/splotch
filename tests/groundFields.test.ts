import { test } from 'vite-plus/test'
import assert from 'node:assert/strict'
import { GroundFields } from '../src/groundFields.ts'
import type { Field } from '../src/model.ts'

const water: Field = {
  x: 0,
  z: 0,
  r: 2,
  kind: 'water',
  life: 1,
  duration: 2,
  id: 1,
  color: '#00c9ff',
  spell: 'x',
  owner: 'p1',
  time: 0,
}

test('boot contacts follow spreading, overlapping and disappearing fields', () => {
  const ground = new GroundFields()
  const underfoot = (fields: Field[], x = 0) => {
    ground.update(fields, 0, () => {})
    return ground.surfaceAt(x, 0)
  }
  assert.equal(underfoot([{ ...water, life: water.duration }], 1), 'stone')
  assert.equal(underfoot([water], 1), 'water')
  assert.equal(underfoot([water], 3), 'stone')
  assert.equal(underfoot([{ ...water, kind: 'storm' }]), 'water')
  const garden: Field = { ...water, id: 2, kind: 'growth', spell: 'a' }
  assert.equal(underfoot([garden, water]), 'growth')
  assert.equal(underfoot([{ ...water, id: 3, kind: 'fire' }, garden, water]), 'stone')
  assert.equal(underfoot([{ ...water, kind: 'steam' }]), 'stone')
  assert.equal(underfoot([{ ...water, life: 0.05 }]), 'stone')
  assert.equal(underfoot([]), 'stone')
})

test('a barrage cannot overrun the queue of ripples, and touching water leaves its mask alone', () => {
  const fields = new GroundFields()
  assert.equal(fields.flooded, false)
  fields.update([water], 0, () => {})
  assert.ok(fields.flooded)
  const version = fields.texture.version
  for (let i = 0; i < 400; i++) fields.disturb(i / 100, 0, 1)
  assert.equal(fields.waves.pending, 96)
  assert.equal(fields.texture.version, version)
  fields.waves.reset()
  assert.equal(fields.waves.pending, 0)
  // A body at rest makes no wake.
  fields.waves.wade(0, 0, 0.4, 0, 0.1, 1 / 60)
  assert.equal(fields.waves.pending, 0)
  fields.waves.wade(0, 0, 0.4, 5, 0, 1 / 60)
  assert.equal(fields.waves.pending, 1)
  fields.update([{ ...water, kind: 'fire' }], 0, () => {})
  assert.equal(fields.flooded, false)
})

test('overlapping casts share coverage without adding brightness or redrawing stable masks', () => {
  const ground = new GroundFields()
  const tiles: number[][] = []
  ground.update([water], 0, (...tile) => tiles.push(tile))
  assert.equal(tiles.length, 4)
  const data = ground.texture.image.data
  assert.ok(data)
  const one = data.slice()
  ground.update([water, { ...water, id: 2, kind: 'storm' }], 0, () => {})
  assert.deepEqual(data, one)
  const version = ground.texture.version
  ground.update([water, { ...water, id: 2, kind: 'storm', life: 0.9 }], 0.04, () => {})
  assert.equal(ground.texture.version, version)
})

test('fire and water fade independently and empty fields leave no live tiles', () => {
  const ground = new GroundFields()
  const fire: Field = { ...water, kind: 'fire', life: 0.2 }
  ground.update([water, fire], 0.04, () => {})
  const { width, data } = ground.texture.image
  assert.ok(data)
  const mid = (4 * (width + 1) * width) / 2
  assert.equal(data[mid + 1], 255)
  const cooling = data[mid + 3]
  assert.ok(cooling > 0 && cooling < 255)
  ground.update([water, fire], 0.12, () => {})
  assert.ok(data[mid + 3] > 0 && data[mid + 3] < cooling)
  ground.update([water, fire], 0.21, () => {})
  assert.equal(data[mid + 1], 255)
  assert.equal(data[mid + 3], 0)
  ground.update([{ ...water, kind: 'steam' }], 0, () => assert.fail('unexpected tile'))
  assert.ok(data.every((v) => v === 0))
})

test('growth and healing keep separate coverage when they overlap and expire', () => {
  const ground = new GroundFields()
  const growth: Field = { ...water, kind: 'growth' }
  const heal: Field = { ...water, kind: 'heal' }
  ground.update([growth, heal], 0, () => {})
  const { width, data } = ground.garden.image
  assert.ok(data)
  const mid = 2 * (width + 1) * width
  assert.deepEqual(Array.from(data.slice(mid, mid + 4)), [255, 255, 255, 255])
  ground.update([growth], 0, () => {})
  assert.deepEqual(Array.from(data.slice(mid, mid + 4)), [255, 255, 0, 0])
  ground.update([], 0, () => assert.fail('unexpected tile'))
  assert.ok(data.every((v) => v === 0))
})

test('water/fire and growth/heal dirty-track and upload their textures independently', () => {
  const ground = new GroundFields()
  const growth: Field = { ...water, id: 10, kind: 'growth', x: 6, z: -6 }
  ground.update([water, growth], 0, () => {})
  const texV1 = ground.texture.version
  const gardenV1 = ground.garden.version
  // Changing only fire/water leaves garden untouched.
  ground.update([{ ...water, life: 0.1 }, growth], 0, () => {})
  assert.ok(ground.texture.version > texV1)
  assert.equal(ground.garden.version, gardenV1)
  const texV2 = ground.texture.version
  // Changing only growth leaves the main water/fire texture untouched.
  ground.update(
    [
      { ...water, life: 0.1 },
      { ...growth, life: 0.08 },
    ],
    0,
    () => {},
  )
  assert.equal(ground.texture.version, texV2)
  assert.ok(ground.garden.version > gardenV1)
  // Expiring both leaves both textures completely zeroed via dirty-rect clearing.
  ground.update([], 0, () => assert.fail('unexpected tile'))
  assert.ok(ground.texture.image.data!.every((v) => v === 0))
  assert.ok(ground.garden.image.data!.every((v) => v === 0))
})
