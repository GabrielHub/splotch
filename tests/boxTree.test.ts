import { PointLight } from 'three'
import { describe, expect, test } from 'vite-plus/test'
import { plant, refit } from '../src/boxTree.ts'
import { reachOf } from '../src/rays.ts'

let seed = 7
const random = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const spread = (n: number) => (random() - 0.5) * n

// `count` boxes, with a few piled on one spot.
function crowd(count: number) {
  const boxes = new Float32Array(count * 6)
  for (let i = 0; i < count; i++) {
    const at = i % 9 ? [spread(20), random() * 2, spread(20)] : [1, 1, 1]
    for (let k = 0; k < 3; k++) {
      const half = i % 9 ? random() * 0.4 : 0.2
      boxes[i * 6 + k] = at[k] - half
      boxes[i * 6 + 3 + k] = at[k] + half
    }
  }
  return boxes
}
const meets = (list: Float32Array, lo: number, hi: number, from: number[], way: number[]) => {
  let [near, far] = [0, 1]
  for (let k = 0; k < 3; k++) {
    const a = (list[lo + k] - from[k]) / way[k]
    const b = (list[hi + k] - from[k]) / way[k]
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
  }
  return near <= far
}

describe('the tree that rays walk', () => {
  test.each([1, 2, 5, 40, 700])('a ray finds every one of %i boxes it meets', (count) => {
    const boxes = crowd(count)
    const nodes = new Float32Array(count * 2 * 8)
    const held: number[][] = []
    const end = plant(nodes, 0, boxes, count, 3, (ids) => held.push([...ids]) - 1)
    expect(end).toBeLessThanOrEqual(count * 2)
    expect(held.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i))
    let visits = 0
    for (let n = 0; n < 200; n++) {
      const from = [spread(24), 0.02, spread(24)]
      const way = [spread(20), 1 + random(), spread(20)]
      const found: number[] = []
      for (let i = 0; i < nodes[3]; visits++) {
        if (!meets(nodes, i * 8, i * 8 + 4, from, way)) {
          i = nodes[i * 8 + 3]
          continue
        }
        const leaf = nodes[i++ * 8 + 7]
        if (leaf >= 0) found.push(...held[leaf].filter((id) => meets(boxes, id * 6, id * 6 + 3, from, way)))
      }
      const all = Array.from({ length: count }, (_, i) => i)
      expect(found.sort((a, b) => a - b)).toEqual(
        all.filter((id) => meets(boxes, id * 6, id * 6 + 3, from, way)),
      )
    }
    // Asking each box in turn would take `count` visits.
    if (count === 700) expect(visits / 200).toBeLessThan(count / 8)
  })
})

test('a tree follows boxes that move', () => {
  const count = 60
  const boxes = crowd(count)
  const nodes = new Float32Array(count * 2 * 8)
  plant(nodes, 0, boxes, count, 1, ([id]) => id)
  for (let i = 0; i < boxes.length; i++) boxes[i] += (i % 6 < 3 ? -0.2 : 0.3) * random()
  refit(nodes, boxes, count)
  for (let n = 0; n < nodes[3]; n++) {
    // Everything up to the next node lies inside this one.
    for (let m = n; m < nodes[n * 8 + 3]; m++) {
      const id = nodes[m * 8 + 7]
      if (id < 0) continue
      for (let k = 0; k < 3; k++) {
        expect(nodes[n * 8 + k]).toBeLessThanOrEqual(boxes[id * 6 + k])
        expect(nodes[n * 8 + 4 + k]).toBeGreaterThanOrEqual(boxes[id * 6 + 3 + k])
      }
    }
  }
})

describe('how far a spell throws shadows', () => {
  const lamp = (intensity: number) => {
    const light = new PointLight(0xffffff, intensity, 10, 1.62)
    light.position.y = 1
    return light
  }
  test('a bright one reaches further, and none past its own light', () => {
    const [dim, plain, bright] = [0.05, 5, 40].map((i) => reachOf(lamp(i)))
    expect(dim).toBeLessThan(1)
    expect(plain).toBeGreaterThan(4)
    expect(bright).toBeGreaterThan(plain)
    expect(bright).toBeLessThanOrEqual(10)
  })
})
