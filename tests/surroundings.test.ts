import assert from 'node:assert/strict'
import { MeshPhongMaterial } from 'three'
import { test } from 'vite-plus/test'
import { Surroundings } from '../src/surroundings.ts'
import { PLACES } from '../src/systems/tower.ts'

test('every stage of the tower has its own surroundings', () => {
  const around = new Surroundings(new MeshPhongMaterial() as never, { value: 0 })
  const seen = new Set<string>()
  const shape = () => {
    let points = 0,
      pieces = 0
    around.root.traverse((o) => {
      if (!('count' in o) || !o.visible) return
      pieces += o.count as number
      points += (o as unknown as { geometry: { index: { count: number } } }).geometry.index.count
    })
    return pieces + ':' + points
  }
  // Versus has an open court of its own.
  for (const place of [undefined, ...PLACES]) {
    around.build(place, 7)
    assert.notEqual(shape(), '0:0', place)
    seen.add(shape())
  }
  assert.equal(seen.size, PLACES.length + 1)
})
