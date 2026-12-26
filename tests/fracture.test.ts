import { strict as assert } from 'node:assert'
import { afterEach, test, vi } from 'vite-plus/test'
import {
  BoxGeometry,
  Float32BufferAttribute,
  Object3D,
  Vector3,
  type BufferGeometry,
  type InstancedMesh,
} from 'three'
import { shatter } from '../src/fracture.ts'
import { Rubble } from '../src/rubble.ts'
import { createGame } from '../src/sim.ts'
import { chapterCover, vessel } from '../src/stageProps.ts'
import { bumper, gate } from '../src/stands.ts'
import { PLACES } from '../src/systems/tower.ts'

afterEach(() => void vi.restoreAllMocks())

// The volume inside a closed skin.
function volume({ attributes: { position }, index }: BufferGeometry) {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  let sum = 0
  for (let i = 0; i < index!.count; i += 3) {
    a.fromBufferAttribute(position, index!.getX(i))
    b.fromBufferAttribute(position, index!.getX(i + 1))
    c.fromBufferAttribute(position, index!.getX(i + 2))
    sum += a.dot(b.cross(c))
  }
  return sum / 6
}

test('a box breaks into closed pieces that fill it again', () => {
  const box = new BoxGeometry(3, 2, 1)
  for (const name of ['finish', 'brink'])
    box.setAttribute(name, new Float32BufferAttribute(new Float32Array(box.attributes.position.count * 4), 4))
  const pieces = shatter(box, 9)
  assert.equal(pieces.length, 9)
  const whole = pieces.reduce((sum, p) => sum + volume(p.geometry), 0)
  assert.ok(Math.abs(whole - 6) < 0.05, `${whole}`)
  for (const { geometry, center, half } of pieces) {
    assert.ok(volume(geometry) > 0.05)
    assert.ok(half.x < 1.5 && Math.abs(center.x) < 1.5)
  }
})

test('every kind of cover, prop and gate can be cut', () => {
  for (const place of [
    undefined,
    'Drowned Quarter',
    'High Court',
    'Color Kitchen',
    'Loose Leaf',
    'Bindery',
  ]) {
    for (const [model, count] of [
      [chapterCover(place), 13],
      [vessel(place), 6],
      [gate(), 12],
    ] as const) {
      const pieces = shatter(model, count)
      assert.equal(pieces.length, count)
      for (const { geometry } of pieces) {
        assert.ok(geometry.index!.count > 12, place)
        // The whole and its pieces wear the same print, so they need the same.
        assert.deepEqual(Object.keys(geometry.attributes).sort(), Object.keys(model.attributes).sort())
        for (const v of geometry.attributes.position.array) assert.ok(Number.isFinite(v))
      }
    }
  }
})

test('no broken face lies over the skin of the whole', () => {
  for (const place of PLACES)
    for (const model of [chapterCover(place), gate()]) {
      const flats = (g: BufferGeometry, index: ArrayLike<number>) => {
        const { position, brink } = g.attributes
        const at = (i: number) => new Vector3().fromBufferAttribute(position, i)
        return Array.from({ length: index.length / 3 }, (_, t) => {
          const corners = [0, 1, 2].map((k) => at(index[t * 3 + k]))
          const n = corners[1].clone().sub(corners[0]).cross(corners[2].clone().sub(corners[0]))
          const middle = corners[0].clone().add(corners[1]).add(corners[2]).divideScalar(3)
          return {
            corners,
            size: n.length() / 2,
            n: n.normalize(),
            middle,
            cut: brink.getX(index[t * 3]) <= -99,
          }
        })
      }
      const skin = flats(model, model.userData.lean ?? model.index!.array)
      const holds = ({ corners: [a, b, c], n }: (typeof skin)[number], p: Vector3) =>
        [
          [a, b],
          [b, c],
          [c, a],
        ].every(([u, v]) => v.clone().sub(u).cross(p.clone().sub(u)).dot(n) > -1e-4)
      let [laid, over] = [0, 0]
      for (const { geometry } of shatter(model, 13))
        for (const face of flats(geometry, geometry.index!.array)) {
          if (!face.cut || face.size < 1e-4) continue
          laid += face.size
          if (
            skin.some(
              (s) =>
                s.n.dot(face.n) > 0.999 &&
                Math.abs(s.n.dot(face.middle) - s.n.dot(s.corners[0])) < 0.004 &&
                holds(s, face.middle),
            )
          )
            over += face.size
        }
      assert.ok(laid > 0.5, place)
      assert.ok(over < laid * 0.03, `${place}: ${over.toFixed(2)} of ${laid.toFixed(2)} square metres`)
    }
})

test('the pieces of a fallen cover land on the stone, lie still and are gone', () => {
  const at = new Vector3()
  const lively: number[] = []
  for (let throws = 1; throws <= 8; throws++) {
    let roll = throws
    vi.spyOn(Math, 'random').mockImplementation(() => (roll = (roll * 16807) % 2147483647) / 2147483647)
    const game = createGame('pvp', [{ id: 'a', name: 'A', role: 'mage', skin: 0 }], 4)
    const rubble = new Rubble({} as never)
    rubble.learn('cover', bumper(), 13, 1)
    const whole = new Object3D()
    whole.position.set(1, 0, 2)
    rubble.burst('cover', whole, undefined, { dx: 1, dz: 0 })
    assert.ok(rubble.busy)
    const spots = () =>
      rubble.root.children.flatMap((mesh) => {
        const { count, instanceMatrix } = mesh as InstancedMesh
        return Array.from({ length: count }, (_, i) =>
          at.fromArray(instanceMatrix.array, i * 16 + 12).toArray(),
        )
      })
    const run = (frames: number) => {
      for (let i = 0; i < frames; i++) rubble.update(1 / 60, game, [], false)
    }
    run(66)
    const settled = spots()
    assert.equal(settled.length, 13)
    run(6)
    lively.push(spots().filter((p, i) => Math.hypot(...p.map((v, k) => v - settled[i][k])) > 0.05).length)
    run(60)
    assert.ok(!rubble.busy)
    assert.equal(spots().length, 0)
    vi.restoreAllMocks()
  }
  // A few still roll after a second, whichever way they were thrown.
  const mean = lively.reduce((a, b) => a + b) / lively.length
  assert.ok(mean < 6, `${lively.join(' ')} of 13 pieces are still on the move`)
})
