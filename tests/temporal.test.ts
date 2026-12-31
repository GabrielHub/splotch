import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { nudge } from '../src/temporal.ts'

test('pictures are drawn aside by less than half a dot, evenly on every side', () => {
  const all = Array.from({ length: 16 }, (_, i) => nudge(i))
  assert.equal(new Set(all.map(String)).size, 16)
  for (const at of all) for (const n of at) assert.ok(Math.abs(n) <= 0.5)
  for (const axis of [0, 1]) {
    const mean = all.reduce((sum, at) => sum + at[axis], 0) / all.length
    assert.ok(Math.abs(mean) < 0.05)
  }
  // Every quarter of the dot gets its share.
  for (const [x, y] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ])
    assert.ok(all.filter((at) => at[0] * x > 0 && at[1] * y > 0).length >= 2)
  assert.deepEqual(nudge(16), nudge(0))
})
