import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, type BufferGeometry } from 'three'
import { expect, test } from 'vite-plus/test'
import { plant, Rays } from '../src/rays'

const roll = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647

test('a ray that walks the tree meets the same boxes as one that tries them all', () => {
  const next = roll(7)
  const items = Array.from({ length: 200 }, (_, id) => {
    const lo = [next() * 20, next() * 3, next() * 20]
    return { id, lo, hi: lo.map((v) => v + next() * 2) }
  })
  const nodes = new Float32Array(items.length * 2 * 8)
  const leaves: number[][] = []
  const all = items.map((i) => ({ ...i }))
  plant(nodes, 0, items, 4, (ids) => leaves.push(ids) - 1)
  for (let n = 0; n < 300; n++) {
    const at = [next() * 20, next() * 3, next() * 20]
    const way = [next() - 0.5, next() - 0.5, next() - 0.5]
    const meets = (lo: ArrayLike<number>, hi: ArrayLike<number>) => {
      let near = 0
      let far = Infinity
      for (let k = 0; k < 3; k++) {
        const a = (lo[k] - at[k]) / way[k]
        const b = (hi[k] - at[k]) / way[k]
        near = Math.max(near, Math.min(a, b))
        far = Math.min(far, Math.max(a, b))
      }
      return near <= far
    }
    const found = new Set<number>()
    for (let i = 0; i < nodes[3];) {
      const o = i * 8
      if (!meets(nodes.subarray(o, o + 3), nodes.subarray(o + 4, o + 7))) i = nodes[o + 3]
      else {
        if (nodes[o + 7] >= 0) for (const id of leaves[nodes[o + 7]]) found.add(id)
        i++
      }
    }
    for (const { id, lo, hi } of all)
      if (
        meets(
          lo.map((v) => v + 1e-5),
          hi.map((v) => v - 1e-5),
        )
      )
        expect(found).toContain(id)
  }
})

const placed = (shape: BufferGeometry, copies = 1) => {
  const mesh = new InstancedMesh(shape, new MeshBasicMaterial(), copies)
  for (let i = 0; i < copies; i++) mesh.setMatrixAt(i, new Matrix4().makeTranslation(i * 3, 0, 0))
  return { mesh }
}

test('everyone a ray can meet is counted, and those folded away are not', () => {
  const rays = new Rays()
  const crates = placed(new BoxGeometry(), 5)
  const gone = { mesh: new Mesh(new BoxGeometry(), new MeshBasicMaterial()) }
  gone.mesh.matrixWorld.makeScale(0, 0, 0)
  rays.update([crates])
  expect(rays.count.value).toBe(0)
  rays.study([crates, gone], 1000)
  rays.update([crates, gone])
  expect(rays.count.value).toBe(5)
})

test('a full memory leaves newcomers out until it is tidied', () => {
  const rays = new Rays()
  const heavy = () => placed(new BoxGeometry(1, 1, 1, 60, 60, 60))
  const crowd = Array.from({ length: 5 }, heavy)
  rays.study(crowd, 60000)
  rays.update(crowd)
  expect(rays.count.value).toBeLessThan(5)
  const newcomer = heavy()
  rays.tidy()
  expect(rays.count.value).toBe(0)
  rays.study([newcomer], 60000)
  rays.update([newcomer])
  expect(rays.count.value).toBe(1)
})
