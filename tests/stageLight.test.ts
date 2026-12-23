import { Color, Vector3 } from 'three'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { DAYLIGHT, daylight, StageLight } from '../src/stageLight.ts'
import { sunlight } from '../src/sunlight.ts'
import { CROWN, PLACES } from '../src/systems/tower.ts'

const luma = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b

test('every stage in the tower has light of its own', () => {
  const missing = PLACES.filter((place) => !DAYLIGHT[place])
  assert.deepEqual(missing, [])
  // The pages of the top floor lie under one sky.
  const skies = PLACES.filter((place) => !CROWN.includes(place) || place === CROWN[0])
  assert.equal(new Set(skies.map((place) => daylight(place).pattern)).size, skies.length)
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
  assert.ok(sunlight.veil.value > 0)
  const first = light.toSun.clone()
  light.set(from, to, 0.5)
  assert.equal(sunlight.veil.value, 0)
  light.set(from, to, 1)
  assert.ok(sunlight.veil.value > 0)
  assert.ok(light.toSun.distanceTo(first) > 0.1)
  light.leave()
  assert.equal(sunlight.veil.value, 0)
})
