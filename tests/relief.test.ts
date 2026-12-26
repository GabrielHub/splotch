import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { chiseled } from '../src/relief.ts'

test('the grain of the stone meets itself at every side', () => {
  const size = 96
  const high = chiseled(size)
  assert.ok(high.every((h) => h >= -1 && h <= 0.5))
  // A step across the seam is no steeper than the steps inside it.
  const steps = (next: (i: number) => number) =>
    Array.from({ length: size * size }, (_, i) => Math.abs(high[next(i)] - high[i]))
  const across = steps((i) => (i % size === size - 1 ? i - size + 1 : i + 1))
  const inside = across.filter((_, i) => i % size !== size - 1)
  const seam = across.filter((_, i) => i % size === size - 1)
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
  assert.ok(Math.max(...seam) <= Math.max(...inside))
  assert.ok(mean(seam) < 2 * mean(inside))
  assert.ok(new Set(high).size > 1000)
})
