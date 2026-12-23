import assert from 'node:assert/strict'
import { MeshPhongMaterial } from 'three'
import { test } from 'vite-plus/test'
import { Surroundings } from '../src/surroundings.ts'
import { FLOORS } from '../src/systems/tower.ts'

test('every floor of the tower has its own surroundings', () => {
  const around = new Surroundings(new MeshPhongMaterial(), { value: 0 })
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
  // Floor 0 is the open court of Versus.
  for (let floor = 0; floor <= FLOORS; floor++) {
    around.build(floor, 7)
    assert.notEqual(shape(), '0:0', 'floor ' + floor)
    seen.add(shape())
  }
  assert.equal(seen.size, FLOORS + 1)
})
