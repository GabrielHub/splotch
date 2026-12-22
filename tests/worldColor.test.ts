import { Color } from 'three'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { floorCards } from '../src/floorCards.ts'
import { RECIPES } from '../src/model.ts'
import { SCHEMES } from '../src/worldColor.ts'

const chroma = (hex: string) => {
  const { r, g, b } = new Color(hex).convertLinearToSRGB()
  return Math.max(r, g, b) - Math.min(r, g, b)
}

test('every floor and the open court have colors to bring back', () => {
  assert.equal(SCHEMES.length, floorCards.length + 1)
})

test('restored ground stays duller than the elements cast on it', () => {
  const live = Math.min(...(['x', 'b', 'y', 'a'] as const).map((s) => chroma(RECIPES[s].color)))
  for (const scheme of SCHEMES)
    for (const tone of Object.values(scheme)) assert.ok(chroma(tone) < live * 0.5, tone)
})
