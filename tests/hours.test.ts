import assert from 'node:assert/strict'
import { Color, Vector3 } from 'three'
import { test } from 'vite-plus/test'
import { hourOf, kelvin, passHours } from '../src/hours.ts'
import { setLook } from '../src/looks.ts'
import type { Player } from '../src/model.ts'
import { createGame } from '../src/sim.ts'
import { DAYLIGHT } from '../src/stageLight.ts'

const luma = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const one: Player[] = [{ id: 'a', name: 'A', role: 'mage', skin: 0 } as Player]

test('a floor goes from morning to evening and starts over on the next', () => {
  const game = createGame('horde', one, 1)
  const at = (wave: number) => ((game.wave = wave), hourOf(game))
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(at), [0, 0.25, 0.5, 0.75, 1, 0])
  assert.equal(hourOf(createGame('pvp', one, 1)), 0.5)
  setLook('hours', { on: false })
  assert.equal(at(5), 0.5)
  setLook('hours', { on: true })
})

test('the evening lasts until the ride has left the floor behind', () => {
  const game = createGame('horde', one, 1)
  Object.assign(game, { wave: 5, phase: 'ascend', timer: 4.9 })
  assert.equal(hourOf(game), 1)
  game.timer = 1
  assert.equal(hourOf(game), 0)
})

test('at any hour the sun keeps its height and its light stays near white', () => {
  for (const [name, { sun, key }] of Object.entries(DAYLIGHT))
    for (const hour of [0, 0.5, 1]) {
      const toward = new Vector3(...sun).normalize()
      const { y } = toward
      const light = new Color(key)
      passHours(toward, light, hour)
      assert.ok(Math.abs(toward.y - y) < 1e-6, name)
      assert.ok(luma(light) > 0.72, `${name} at ${hour}: ${luma(light)}`)
    }
})

test('a cooler flame is redder', () => {
  const [candle, noon, shade] = [1900, 6600, 12000].map((k) => kelvin(k))
  assert.ok(candle.b < 0.05 && candle.r === 1)
  assert.ok(noon.r > 0.98 && noon.g > 0.95 && noon.b > 0.95)
  assert.ok(shade.b === 1 && shade.r < 0.6)
})
