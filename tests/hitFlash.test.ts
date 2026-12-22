import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { HitFlash } from '../src/carved.ts'

// Blows land every `gap` seconds, and the renderer fades each one as it does in a match.
function under(gap: number, seconds = 4, dt = 1 / 60) {
  const flash = new HitFlash()
  const seen: number[] = []
  let hit = 0,
    next = 0
  for (let t = 0; t < seconds; t += dt) {
    if (t >= next) {
      hit = 1
      next += gap
    }
    hit = Math.max(0, hit - dt * 6)
    seen.push(flash.update(dt, hit))
  }
  return seen
}
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length

test('a lone hit prints bright and clears', () => {
  const seen = under(10, 1)
  assert.ok(Math.max(...seen) > 0.7)
  assert.ok(seen.at(-1)! < 0.01)
})

test('a boss under constant fire keeps its colors, and each blow still shows', () => {
  for (const gap of [0.03, 0.06, 0.1, 0.2]) {
    const steady = under(gap).slice(60)
    assert.ok(mean(steady) < 0.1, `${gap}: ${mean(steady)}`)
    // It clears fully between glints, with no film left over dark ink.
    assert.ok(steady.filter((v) => v < 0.02).length > steady.length / 2, `${gap}: film`)
    assert.ok(Math.max(...steady) < 0.45, `${gap}: ${Math.max(...steady)}`)
    assert.ok(Math.max(...steady) > 0.2, `${gap}: ${Math.max(...steady)}`)
  }
})

test('a hit never gets brighter again once it starts to fade', () => {
  for (const fps of [30, 60, 144, 240]) {
    const seen = under(10, 1, 1 / fps)
    const top = seen.indexOf(Math.max(...seen))
    for (let i = top + 1; i < seen.length; i++) assert.ok(seen[i] <= seen[i - 1], `${fps} fps, frame ${i}`)
  }
})

test('an opened boss still shivers', () => {
  const flash = new HitFlash()
  assert.equal(flash.update(1 / 60, 0.12), 0.12)
})
