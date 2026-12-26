import { strict as assert } from 'node:assert'
import { afterEach, test } from 'vite-plus/test'
import { Vector3, type SkinnedMesh } from 'three'
import { Dollop, Slime } from '../src/creatures/dollop'
import { setLook } from '../src/looks'

afterEach(() => setLook('dents', { on: true }))

// How far the skin reaches along the way each of these faces, as it is posed now.
function reach(body: Slime | Dollop, ...ways: [number, number][]) {
  body.root.updateMatrixWorld(true)
  const skin = body.root.children[0] as SkinnedMesh
  const p = new Vector3()
  const far = ways.map(() => 0)
  for (let i = 0; i < skin.geometry.attributes.position.count; i++) {
    skin.getVertexPosition(i, p).applyMatrix4(skin.matrixWorld)
    if (p.y < 0.35 || p.y > 0.75) continue
    ways.forEach(([x, z], k) => (far[k] = Math.max(far[k], p.x * x + p.z * z)))
  }
  return far
}

test('a slime dents on the side it is struck, bulges to make room and comes back round', () => {
  for (const make of [() => new Slime('emberslime'), () => new Dollop()]) {
    const [struck, calm] = [make(), make()]
    for (const body of [struck, calm]) body.root.rotation.y = 1.1
    struck.buffet(1, 0, 8)
    let dent = 0,
      bulge = 0
    for (let i = 0; i < 180; i++) {
      for (const body of [struck, calm]) body.animate(1 / 60)
      const [near, side] = reach(struck, [-1, 0], [0, 1])
      const [round, wide] = reach(calm, [-1, 0], [0, 1])
      dent = Math.max(dent, round - near)
      bulge = Math.max(bulge, side - wide)
      if (i === 179) assert.ok(Math.abs(round - near) < 0.01 && Math.abs(side - wide) < 0.01)
    }
    assert.ok(dent > 0.1, `the near side goes in by ${dent}`)
    assert.ok(bulge > 0.03, `the sides come out by ${bulge}`)
    struck.dispose()
    calm.dispose()
  }
})

test('with the look off a blow leaves the jelly as it was carved', () => {
  setLook('dents', { on: false })
  const [struck, calm] = [new Slime('rootslime'), new Slime('rootslime')]
  struck.buffet(1, 0, 8)
  for (const body of [struck, calm]) body.animate(1 / 60)
  assert.deepEqual(reach(struck, [-1, 0]), reach(calm, [-1, 0]))
})
