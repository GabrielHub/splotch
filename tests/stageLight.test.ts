import { Color, Vector3 } from 'three'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { floorCards } from '../src/floorCards.ts'
import { DAYLIGHT, daylight, StageLight } from '../src/stageLight.ts'
import { sunlight } from '../src/sunlight.ts'

const luma = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b

test('every stage in the tower has light of its own', () => {
  const missing = floorCards.filter((c) => !DAYLIGHT[c.name]).map((c) => c.name)
  assert.deepEqual(missing, [])
  assert.equal(new Set(floorCards.map((c) => daylight(c.name).pattern)).size, floorCards.length)
})

test('level stone stays fully lit and close to white under every sun', () => {
  for (const [name, { sun, key }] of Object.entries(DAYLIGHT)) {
    // The court shader stops filling a face whose normal is further from the sun.
    assert.ok(new Vector3(...sun).normalize().y > 0.7, name)
    assert.ok(luma(new Color(key)) > 0.82, name)
  }
})

test('one shadow pattern leaves before the next arrives', () => {
  const light = new StageLight()
  const from = daylight('Floodgate'),
    to = daylight('Spillway')
  light.set(from, to, 0)
  const full = sunlight.veil.value
  assert.ok(full > 0)
  const first = light.toSun.clone()
  light.set(from, to, 0.5)
  assert.equal(sunlight.veil.value, 0)
  light.set(from, to, 1)
  assert.equal(sunlight.veil.value, full)
  assert.ok(light.toSun.distanceTo(first) > 0.1)
  light.leave()
  assert.equal(sunlight.veil.value, 0)
})
