import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { buzz, strain, weight } from '../src/haptics.ts'
import { HitHold } from '../src/hitHold.ts'
import type { GameEvent } from '../src/model.ts'

const tick = 1 / 60
const run = (hold: HitHold, body: { x: number; z: number }, frames: number, vx = 0) => {
  let drawn = 0
  for (let i = 0; i < frames; i++) {
    hold.restore(body)
    body.x += vx * tick
    drawn += hold.update(tick, vx * tick, 0)
    hold.place(body)
  }
  return drawn
}

test('a struck body holds its pose and place, then catches up exactly', () => {
  const hold = new HitHold()
  const body = { x: 0, z: 0 }
  hold.hit(30, 1, 0, 1)
  assert.ok(run(hold, body, 3, 6) < 0.5)
  assert.ok(Math.abs(body.x) < 0.1, 'still at the point of contact')
  assert.ok(run(hold, body, 30, 6) > 25)
  hold.restore(body)
  assert.ok(Math.abs(body.x - 33 * tick * 6) < 1e-6)
})

test('heavy bodies and the local fighter keep their place, and streams of hits do not stack', () => {
  const hold = new HitHold()
  const body = { x: 0, z: 0 }
  hold.hit(40, 1, 0, 0)
  run(hold, body, 2, 6)
  assert.ok(Math.abs(body.x - 0.2) < 1e-9)
  let slowed = 0
  const stream = new HitHold()
  for (let i = 0; i < 60; i++) {
    if (i % 3 === 0) stream.hit(8, 1, 0, 1)
    if (stream.update(tick, 0, 0) < 1) slowed++
  }
  assert.ok(slowed < 20, String(slowed))
})

test('a pad tells a blow taken from a cast, and one element from another', () => {
  const e = { kind: 'hit', target: 'me', owner: 'foe', value: 30, x: 0, z: 0, r: 1, spell: 'b' } as GameEvent
  const game = { actors: [] }
  const taken = buzz(e, 'me', game)!
  assert.ok(weight(taken) > weight(buzz({ ...e, target: 'foe', owner: 'me' }, 'me', game)!))
  assert.equal(buzz({ ...e, target: 'other' }, 'me', game), undefined)
  const cast = (spell: 'b' | 'y') =>
    buzz({ ...e, kind: 'cast', owner: 'me', heavy: true, spell }, 'me', game)!
  assert.ok(cast('y').ms < cast('b').ms && cast('y').high > cast('b').high)
  assert.ok(weight(strain(1)) < weight(taken))
})
