import { test } from 'vite-plus/test'
import assert from 'node:assert/strict'
import { nextQuality, QUALITIES, Resolution, type Quality } from '../src/resolution.ts'

const heights = (quality: Quality) => {
  const r = new Resolution()
  r.quality = quality
  return [
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
  ].map(([w, h]) => Math.round(h * r.fit(w, h, 1)))
}

function play(r: Resolution, seconds: number, frame: number) {
  let resized = 0
  for (let t = 0; t < seconds; t += frame) if (r.measure(frame)) resized++
  return resized
}

test('Auto and Ultra draw every pixel of the display while Low keeps a fixed budget', () => {
  assert.deepEqual(heights('auto'), [1080, 1440, 2160])
  assert.deepEqual(heights('ultra'), [1080, 1440, 2160])
  for (const h of heights('low')) assert.ok(Math.abs(h - 731) <= 1)
  // A high-density phone never draws more than it can show.
  const r = new Resolution()
  assert.equal(r.fit(400, 800, 2), 2)
  assert.ok(Math.abs(r.fit(3840, 2160, 2) - 1) < 1e-9)
})

test('Auto steps down for sustained slow frames and sheds detail before it goes soft', () => {
  const r = new Resolution()
  r.fit(3840, 2160, 1)
  r.begin()
  assert.equal(play(r, 10, 1 / 60), 0)
  assert.equal(r.pixels, 3840 * 2160)
  assert.ok(play(r, 1, 1 / 30) === 1)
  const once = r.pixels
  assert.ok(once < 3840 * 2160)
  assert.equal(play(r, 10, 1 / 60), 0)
  assert.equal(r.pixels, once)
  play(r, 20, 0.12)
  assert.equal(r.fullEffects, false)
  assert.equal(r.pixels, 1200000)
  assert.equal(play(r, 20, 0.12), 0)
  r.begin()
  assert.ok(r.pixels > 2450000)
})

test('a small picture is enlarged well until there is no time left for that either', () => {
  const r = new Resolution()
  const fit = () => r.fit(1920, 1080, 1)
  const slower = () => {
    for (let i = 0; i < 200; i++) if (r.measure(1 / 20)) return fit()
    throw new Error('Never drew any less')
  }
  fit()
  r.begin()
  assert.ok(slower() < 1)
  slower()
  assert.equal(r.pixels, 1200000)
  assert.equal(r.sharpest, 1)
  assert.equal(slower(), r.sharpest)
  assert.equal(r.pixels, 1200000)
  assert.equal(play(r, 10, 1 / 20), 0)
  r.begin()
  fit()
  assert.equal(r.sharpest, 1)
})

test('a lone stall or a fixed setting never changes the picture', () => {
  for (const quality of QUALITIES) {
    const r = new Resolution()
    r.quality = quality
    r.fit(2560, 1440, 1)
    const before = r.pixels
    for (let i = 0; i < 20; i++) {
      assert.equal(r.measure(0.09), false)
      assert.equal(play(r, 1, 1 / 60), 0)
    }
    if (quality !== 'auto') assert.equal(play(r, 5, 0.05), 0)
    assert.equal(r.pixels, before)
  }
  assert.equal(new Set(QUALITIES.map(nextQuality)).size, 3)
})

test('steps larger than the display are skipped', () => {
  const r = new Resolution()
  r.fit(2560, 1440, 1)
  assert.equal(play(r, 1, 1 / 30), 1)
  assert.equal(r.pixels, 2450000)
  const small = new Resolution()
  small.fit(1920, 1080, 1)
  assert.equal(play(small, 1, 1 / 20), 0)
  const phone = new Resolution()
  phone.fit(390, 844, 2)
  assert.equal(play(phone, 2.4, 1 / 20), 1)
  assert.equal(phone.pixels, 1200000)
})

test('at the pixel floor Auto can shed detail without resizing or changing fixed presets', () => {
  const r = new Resolution()
  r.fit(1920, 1080, 1)
  r.begin()
  play(r, 3, 1 / 60)
  r.measure(0.09)
  assert.equal(r.fullEffects, true)
  assert.equal(play(r, 0.8, 1 / 30), 0)
  assert.equal(r.fullEffects, false)
  assert.equal(r.pixels, 1920 * 1080)
  // Keeping pace from here leaves the picture sharp.
  assert.equal(play(r, 10, 1 / 60), 0)
  assert.equal(r.pixels, 1920 * 1080)
  r.quality = 'ultra'
  play(r, 3, 1 / 30)
  assert.equal(r.fullEffects, true)
  r.quality = 'low'
  assert.equal(r.fullEffects, false)
  r.quality = 'auto'
  r.begin()
  assert.equal(r.fullEffects, true)
})

test('A computer counts as busy before Auto has to shed any detail', () => {
  const r = new Resolution()
  r.fit(1920, 1080, 1)
  r.begin()
  play(r, 4, 1 / 60)
  assert.equal(r.busy, false)
  play(r, 2, 1 / 52)
  assert.equal(r.fullEffects, true)
  assert.equal(r.busy, true)
  play(r, 2, 1 / 60)
  assert.equal(r.busy, false)
  // Ultra is a choice, so nothing is left out.
  r.quality = 'ultra'
  play(r, 2, 1 / 30)
  assert.equal(r.busy, false)
  r.quality = 'low'
  assert.equal(r.busy, true)
})

test('a computer that had to give up detail in two matches starts the next without it', () => {
  const r = new Resolution()
  r.fit(1280, 720, 1)
  for (const full of [true, true, false, false]) {
    r.begin()
    assert.equal(r.fullEffects, full)
    play(r, 6, 1 / 30)
    assert.equal(r.fullEffects, false)
  }
  r.quality = 'ultra'
  assert.ok(r.fullEffects)
})

test('one that starts without the detail still tries the sharp steps first', () => {
  // A computer that needs so many milliseconds for every million dots.
  const drawn = (r: Resolution) => {
    for (let i = 0; i < 4000; i++) r.measure(0.003 + r.pixels * (r.fullEffects ? 7.5e-9 : 5e-9))
    return r.pixels
  }
  const r = new Resolution()
  r.fit(3840, 2160, 1)
  const matches = Array.from({ length: 6 }, () => (r.begin(), drawn(r)))
  assert.ok(
    matches.every((dots) => dots >= 2450000),
    matches.join(' '),
  )
})
