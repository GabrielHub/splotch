import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, type BufferGeometry } from 'three'
import { expect, test } from 'vite-plus/test'
import { Rays } from '../src/rays'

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
