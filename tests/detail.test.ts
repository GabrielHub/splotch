import { readFileSync } from 'node:fs'
import type { BufferGeometry, SkinnedMesh } from 'three'
import { beforeAll, describe, expect, test } from 'vite-plus/test'
import { STRAYS, stepFor } from '../src/detail.ts'
import { cutOf, fighterArt, loadHero, shapeOf, thinParts } from '../src/fighterArt.ts'
import { Hero } from '../src/hero.ts'

const kinds = ['grunt', 'gunner', 'brute', 'wick', 'shellac', 'pouncer', 'arcwing', 'thicket']
const geometryOf = (kind: string) => fighterArt('fighter', 0, kind, 0, 0, 0, 0).geometry
const count = (g: BufferGeometry) => g.index!.count / 3
const sides = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z])))
// How far a shape reaches each way.
function reach(g: BufferGeometry) {
  const { array } = g.attributes.position
  const corners = new Set(g.index!.array)
  return sides.map(([x, y, z]) => {
    let far = -Infinity
    for (const v of corners)
      far = Math.max(far, x * array[v * 3] + y * array[v * 3 + 1] + z * array[v * 3 + 2])
    return far / Math.max(1, Math.hypot(x, y, z))
  })
}
// Which inks show on which joints.
const inks = (g: BufferGeometry) => {
  const { art, skinIndex } = g.attributes
  return [
    ...new Set(Array.from(g.index!.array, (v) => skinIndex.getX(v) * 16 + (Math.round(art.getX(v)) % 16))),
  ].sort()
}

beforeAll(async () => {
  const glb = readFileSync(new URL('../public/fighter.glb', import.meta.url))
  await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer)
})

describe('thinned fighters', () => {
  test('everyone is drawn whole until the parts are ready', async () => {
    const geometry = geometryOf('grunt')
    expect(cutOf(geometry, 1)).toBeUndefined()
    const hero = new Hero({ role: 'fighter', skin: 0, kind: 'grunt' })
    hero.seen(1)
    expect(hero.model.geometry).toBe(geometry)
    await thinParts()
    hero.seen(1)
    expect(count(hero.model.geometry)).toBeLessThan(0.75 * count(geometry))
    // Up close it is whole again.
    hero.seen(1000)
    expect(hero.model.geometry).toBe(geometry)
  })

  test.each(kinds)('%s keeps its outline and its colors at every step', (kind) => {
    const geometry = geometryOf(kind)
    const whole = reach(geometry)
    let last = Infinity
    for (const step of [-1, ...STRAYS.keys()]) {
      const cut = cutOf(geometry, step)!
      // An outline is drawn six times over, so it is worth the most.
      expect(count(cut.edge)).toBeLessThan(0.62 * count(shapeOf(geometry)))
      expect(count(cut.whole)).toBeLessThanOrEqual(last)
      last = count(cut.whole)
      const near = (STRAYS[step] ?? 0) + 0.004
      for (const shape of [cut.whole, cut.edge])
        reach(shape).forEach((far, i) => expect(Math.abs(far - whole[i])).toBeLessThan(near))
      expect(inks(cut.whole)).toEqual(inks(geometry))
    }
  })

  test('a shadow is cast by a rougher body, and put back for the picture', () => {
    const hero = new Hero({ role: 'fighter', skin: 0, kind: 'grunt' })
    hero.seen(100)
    const drawn = hero.model.geometry
    const shadow = hero.model.onBeforeShadow as () => void
    shadow()
    expect(count(hero.model.geometry)).toBeLessThan(0.5 * count(drawn))
    ;(hero.model.onAfterShadow as () => void)()
    expect(hero.model.geometry).toBe(drawn)
  })
})

describe('which step is drawn', () => {
  test('stays within a pixel of the truth', () => {
    expect(stepFor(400)).toBe(-1)
    for (const pixels of [20, 40, 62, 83, 125]) {
      const step = stepFor(pixels)
      expect(STRAYS[step] * pixels).toBeLessThanOrEqual(1)
      expect((STRAYS[step + 1] ?? Infinity) * pixels).toBeGreaterThan(1)
    }
  })
  test("doesn't flicker when the camera drifts over the edge", () => {
    const edge = 1 / STRAYS[1]
    expect(stepFor(edge * 1.02)).toBe(0)
    expect(stepFor(edge * 1.02, 1)).toBe(1)
    expect(stepFor(edge * 1.3, 1)).toBe(0)
    expect(stepFor(edge * 0.98, 0)).toBe(1)
  })
})

test('a part hung up alone stays that part when its shadow is drawn', () => {
  const hero = new Hero({ role: 'mage', skin: 0 })
  const part = hero.model.geometry.clone()
  hero.model.geometry = part
  for (const draw of [hero.model.onBeforeShadow, hero.model.onAfterShadow])
    (draw as () => void).call(hero.model)
  expect(hero.model.geometry).toBe(part)
})

test('Three is told when a fighter that shows through cover is gone', () => {
  const hero = new Hero({ role: 'mage', skin: 0 })
  hero.trackThroughCover()
  const prints = hero.root.children.filter((o) => (o as SkinnedMesh).isSkinnedMesh && o !== hero.model)
  let told = 0
  for (const print of prints) (print as SkinnedMesh).addEventListener('dispose' as never, () => void told++)
  hero.dispose()
  expect([prints.length, told]).toEqual([1, 1])
})
