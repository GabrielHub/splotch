import assert from 'node:assert/strict'
import { Color, Texture } from 'three'
import { uniform } from 'three/tsl'
import { test } from 'vite-plus/test'
import { printMaterial } from '../src/printMaterial.ts'
import { worldColor } from '../src/worldColor.ts'

// Three draws a thing that stands still with the numbers it had at first, unless its
// material holds a shader node of its own. The rain on the paving, the light that
// falls on it and the gears around it all live in such numbers.
test('the stone tells Three to send its numbers for every picture', () => {
  const clock = { value: 0 }
  const court = { map: new Texture(), spot: new Color() }
  const [depth, splatter, ground, map] = Array.from({ length: 4 }, () => new Texture())
  const paint = { depth, splatter, ground, occlusion: { map }, wane: uniform(1), tide: uniform(0) }
  const stone = printMaterial(paint as never, court, worldColor(), new Texture(), new Texture(), clock, clock)
  assert.ok(Object.values(stone).some((v) => (v as { isNode?: boolean } | undefined)?.isNode))
})
