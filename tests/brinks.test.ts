import assert from 'node:assert/strict'
import type { BufferGeometry } from 'three'
import { test } from 'vite-plus/test'
import { SHUT } from '../src/brinks.ts'
import { setLook } from '../src/looks.ts'
import { gather, settling } from '../src/settle.ts'
import { chapterCover, vessel } from '../src/stageProps.ts'
import { gate, Sculpt, type V } from '../src/stands.ts'

const corners = (g: BufferGeometry) => {
  const { position, normal, brink, finish } = g.attributes
  return Array.from({ length: position.count }, (_, i) => ({
    at: [position.getX(i), position.getY(i), position.getZ(i)] as V,
    up: normal.getY(i),
    out: Math.abs(normal.getX(i)) + Math.abs(normal.getZ(i)),
    brink: [brink.getX(i), brink.getY(i), brink.getZ(i), brink.getW(i)],
    lip: finish.getW(i),
  }))
}

test('every corner knows how far the edges of its face are, and how far below open sky', () => {
  const m = new Sculpt()
  m.brick(0, 0, 0, 3, 1, 2, 200)
  const all = corners(m.geometry())
  const top = all.filter((c) => c.up > 0.9)
  assert.equal(top.length, 4)
  for (const c of top) {
    const far = c.brink.map((d) => +Math.abs(d).toFixed(2)).sort((a, b) => a - b)
    assert.deepEqual(far, [0, 0, 2, 3])
    assert.equal(c.lip, 0)
  }
  const sides = all.filter((c) => c.out > 0.9)
  // The box has no floor, so all of its edges stand proud.
  assert.ok(sides.every((c) => c.brink.every((d) => d > 0)))
  for (const c of sides) assert.ok(Math.abs(c.lip - (1 - c.at[1])) < 1e-3)
})

test('nothing settles under a ledge, and an inside corner never chips', () => {
  const m = new Sculpt()
  m.brick(0, 0, 0, 2, 1, 2, 200)
  // A wide slab two metres above it all.
  m.brick(0, 3, 0, 6, 0.2, 6, 200)
  const under = corners(m.geometry()).filter((c) => c.at[1] <= 1)
  assert.ok(under.filter((c) => c.up > 0.9).every((c) => c.lip === 1))
  assert.ok(under.filter((c) => c.out > 0.9).every((c) => c.lip === SHUT))

  // The same top with a post on each corner is still open in the middle.
  const posts = new Sculpt()
  posts.brick(0, 0, 0, 4, 1, 4, 200)
  for (const x of [-1.8, 1.8]) for (const z of [-1.8, 1.8]) posts.brick(x, 1, z, 0.4, 1, 0.4, 200)
  const table = corners(posts.geometry()).filter((c) => c.up > 0.9 && c.at[1] === 1)
  assert.ok(table.length && table.every((c) => c.lip === 0))

  const step = new Sculpt()
  const wall: V[] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ]
  const floor: V[] = [
    [0, 0, 1],
    [1, 0, 1],
    [1, 0, 0],
    [0, 0, 0],
  ]
  step.face(wall, 200)
  step.face(floor, 200)
  const folded = corners(step.geometry()).filter((c) => c.brink.some((d) => d < 0))
  assert.equal(folded.length, 8)
})

test('tops cut finer for snow keep their shape, and keep the plain one for rays', () => {
  for (const g of [chapterCover('Spillway'), vessel('Floodgate'), gate()]) {
    const lean = g.userData.lean as number[]
    assert.ok(g.index!.count > lean.length)
    const area = (index: ArrayLike<number>) => {
      const p = g.attributes.position
      let sum = 0
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
        const u = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)]
        const v = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)]
        sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
      }
      return sum
    }
    assert.ok(Math.abs(area(g.index!.array) - area(lean)) < 1e-2)
    // Two more come with the batch. More than seven, and Three writes a shader
    // for every size of batch.
    assert.ok(Object.keys(g.attributes).length <= 5)
  }
})

test('snow builds up over a stay, starts again on the next floor, and stops when it is off', () => {
  const deep = () => gather('freeze', 0)
  const first = deep()
  assert.ok(first > 0 && first < 1)
  let last = first
  for (let i = 0; i < 30; i++) {
    const now = gather('freeze', 4)
    assert.ok(now > last)
    last = now
  }
  assert.ok(last > 0.9 && last <= 1)
  assert.equal(gather('calm', 1), 0)
  assert.equal(gather(undefined, 1), 0)
  assert.equal(deep(), first)
  setLook(settling.name, { on: false })
  assert.equal(gather('freeze', 30), first)
  setLook(settling.name, { on: true })
})
