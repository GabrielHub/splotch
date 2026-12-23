import { Color } from 'three'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { RECIPES } from '../src/model.ts'
import { PLACES } from '../src/systems/tower.ts'
import { SCHEMES } from '../src/worldColor.ts'

const chroma = (hex: string) => {
  const { r, g, b } = new Color(hex).convertLinearToSRGB()
  return Math.max(r, g, b) - Math.min(r, g, b)
}

test('every stage in the tower has a picture of its own to bring back', () => {
  const motifs = PLACES.map((place) => SCHEMES[place]?.motif)
  assert.ok(motifs.every(Boolean), 'missing: ' + PLACES.filter((place) => !SCHEMES[place]))
  assert.equal(new Set(motifs).size, PLACES.length)
})

test('restored ground stays duller than the elements cast on it', () => {
  const live = Math.min(...(['x', 'b', 'y', 'a'] as const).map((s) => chroma(RECIPES[s].color)))
  for (const { ground, second, accent } of Object.values(SCHEMES))
    for (const tone of [ground, second, accent]) assert.ok(chroma(tone) < live * 0.5, tone)
})
