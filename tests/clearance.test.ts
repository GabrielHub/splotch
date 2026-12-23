import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Matrix4, Vector3, type SkinnedMesh } from 'three'
import { beforeAll, test } from 'vite-plus/test'
import { joints, palm, shapeOf } from '../src/fighterArt.ts'
import { Hero, loadHero } from '../src/hero.ts'
import { AVATARS, GEAR, KIT } from '../src/wardrobe.ts'

beforeAll(async () => {
  const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
  await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer)
})

const roles = ['mage', 'ranger', 'warrior']
const body = ['chest', 'ribs', 'coat']
const held = ['handL', 'fistL', 'handR', 'fistR', 'prop']

// The closed pieces of a fighter carried by some bones, as triangles. The ink
// shells around them wind the other way and are left out.
function pieces(mesh: SkinnedMesh, bones: string[]) {
  const { position, skinIndex } = mesh.geometry.attributes
  const index = shapeOf(mesh.geometry).index!
  const at = (n: number) => new Vector3().fromBufferAttribute(position, n)
  const parent = new Map<string, string>()
  const top = (key: string): string => {
    const up = parent.get(key) ?? key
    return up === key ? key : top(up)
  }
  const faces: [string, number[]][] = []
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(i + k))
    if (!bones.includes(joints[skinIndex.getX(corners[0])])) continue
    const keys = corners.map((n) =>
      at(n)
        .toArray()
        .map((v) => Math.round(v * 1500))
        .join(),
    )
    for (const key of keys) parent.set(top(key), top(keys[0]))
    faces.push([keys[0], corners])
  }
  const found = new Map<string, number[]>()
  for (const [key, corners] of faces) {
    const piece = found.get(top(key)) ?? []
    piece.push(...corners)
    found.set(top(key), piece)
  }
  return [...found.values()].filter((piece) => {
    let volume = 0
    for (let i = 0; i < piece.length; i += 3)
      volume += at(piece[i]).dot(at(piece[i + 1]).cross(at(piece[i + 2])))
    return volume > 1e-5
  })
}

const rig = (mesh: SkinnedMesh, name: string) => mesh.skeleton.getBoneByName(name)!

function posed(mesh: SkinnedMesh) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  mesh.updateWorldMatrix(true, true)
  const bones = mesh.skeleton.bones.map((bone, i) =>
    new Matrix4().multiplyMatrices(bone.matrixWorld, mesh.skeleton.boneInverses[i]),
  )
  const done = new Map<number, Vector3>()
  return (n: number) => {
    let to = done.get(n)
    if (!to) {
      const rest = new Vector3().fromBufferAttribute(position, n)
      to = rest
        .clone()
        .applyMatrix4(bones[skinIndex.getX(n)])
        .multiplyScalar(skinWeight.getX(n))
        .addScaledVector(rest.applyMatrix4(bones[skinIndex.getY(n)]), skinWeight.getY(n))
      done.set(n, to)
    }
    return to
  }
}

// Whether a closed piece surrounds a point: seen from inside, it fills the view.
function inside(piece: number[], corner: (n: number) => Vector3, point: Vector3) {
  let view = 0
  for (let i = 0; i < piece.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) =>
      corner(piece[i + k])
        .clone()
        .sub(point),
    )
    const [x, y, z] = [a.length(), b.length(), c.length()]
    view += Math.atan2(a.dot(b.clone().cross(c)), x * y * z + a.dot(b) * z + b.dot(c) * x + c.dot(a) * y)
  }
  return Math.abs(view) > Math.PI
}

test('hands and weapons stay out of every outfit in a fight', { timeout: 60000 }, () => {
  const sunk: string[] = []
  for (let gear = 0; gear < GEAR.length; gear++) {
    const hero = new Hero({ role: roles[gear % 3], skin: 0, gear, weapon: gear % KIT.weapon })
    const mesh = hero.root.children[0] as SkinnedMesh
    const torso = pieces(mesh, body)
    const points = [...new Set(pieces(mesh, held).flat())].filter((_, i) => i % 6 === 0)
    let hits = 0,
      checks = 0
    for (const [vx, vz] of [
      [0, 0],
      [0, 4],
      [0, -4],
      [4, 0],
      [-4, 0],
    ])
      for (let frame = 0; frame < 50; frame++) {
        hero.animate(1 / 60, { vx, vz, ground: () => 0 })
        if (frame < 20 || frame % 10) continue
        const corner = posed(mesh)
        const boxes = torso.map((piece) => new Box3().setFromPoints(piece.map(corner)))
        for (const n of points) {
          checks++
          if (torso.some((piece, i) => boxes[i].containsPoint(corner(n)) && inside(piece, corner, corner(n))))
            hits++
        }
      }
    hero.dispose()
    if (hits > checks * 0.005) sunk.push(`outfit ${gear}: ${((100 * hits) / checks).toFixed(1)}%`)
  }
  assert.deepEqual(sunk, [])
})

test('a helmet stays out of the collar however it tilts', { timeout: 60000 }, () => {
  const sunk: string[] = []
  for (let avatar = 0; avatar < AVATARS.length; avatar++)
    for (const gear of [0, avatar + 1]) {
      const hero = new Hero({ role: 'ranger', skin: 0, gear, avatar })
      const mesh = hero.root.children[0] as SkinnedMesh
      const { position } = mesh.geometry.attributes
      // The neck is meant to end inside the helmet.
      const collar = pieces(mesh, body).filter((piece) =>
        piece.some((n) => Math.hypot(position.getX(n), position.getZ(n)) > 0.21),
      )
      const helmet = pieces(mesh, ['head'])
      const rim = [...new Set(collar.flat())].filter((n) => position.getY(n) > 1.2)
      const neck = rig(mesh, 'head').position.y
      let hits = 0,
        checks = 0
      const look = (secs: number, pose: object) => {
        for (let t = 0; t < secs; t += 1 / 60) hero.animate(1 / 60, { ground: () => 0, ...pose })
        const corner = posed(mesh)
        const boxes = helmet.map((piece) => new Box3().setFromPoints(piece.map(corner)))
        for (const n of rim) {
          checks++
          if (
            helmet.some((piece, i) => boxes[i].containsPoint(corner(n)) && inside(piece, corner, corner(n)))
          )
            hits++
        }
        assert.ok(rig(mesh, 'head').position.y - neck < 0.05, 'the neck stretches')
      }
      look(1, {})
      look(0.6, { vx: 0, vz: 4 })
      look(0.16, { vx: 0, vz: 11, dash: 1 })
      look(0.6, { vx: 0, vz: -4 })
      hero.dispose()
      if (hits > checks * 0.02)
        sunk.push(`helmet ${avatar} in outfit ${gear}: ${((100 * hits) / checks).toFixed(1)}%`)
    }
  assert.deepEqual(sunk, [])
})

test('arms never dart to a new side while walking', { timeout: 60000 }, () => {
  const darts: string[] = []
  const paths: [string, (t: number) => [number, number]][] = [
    ['ahead', () => [0, 4]],
    ['back', () => [0, -4]],
    ['left', () => [-4, 0]],
    ['round', (t) => [4 * Math.sin(t * 3), 4 * Math.cos(t * 3)]],
  ]
  for (const look of [
    { role: 'mage', weapon: 1, gear: 8 },
    { role: 'warrior', weapon: 2, gear: 6 },
    { role: 'warrior', weapon: 0, gear: 5 },
    { role: 'ranger', weapon: 1, gear: 4 },
  ])
    for (const [path, way] of paths)
      for (const rate of [60, 240]) {
        const hero = new Hero({ skin: 0, ...look })
        const bones = (hero.root.children[0] as SkinnedMesh).skeleton
        const marks = (['handL', 'handR'] as const).map((name) => ({
          bone: bones.getBoneByName(name)!,
          grip: palm[name].clone().divideScalar(375),
          at: new Vector3(),
          speed: new Vector3(),
        }))
        let worst = 0
        for (let frame = 0; frame < rate * 2; frame++) {
          const [vx, vz] = way(frame / rate)
          hero.animate(1 / rate, { vx, vz, ground: () => 0 })
          hero.root.updateMatrixWorld(true)
          for (const mark of marks) {
            const at = mark.bone.localToWorld(mark.grip.clone())
            const speed = at.clone().sub(mark.at).multiplyScalar(rate)
            if (frame > rate / 4) worst = Math.max(worst, speed.distanceTo(mark.speed))
            mark.at.copy(at)
            mark.speed.copy(speed)
          }
        }
        if (worst > 4.5)
          darts.push(`${look.role} in outfit ${look.gear} ${path} at ${rate} Hz: ${worst.toFixed(1)}`)
        hero.dispose()
      }
  assert.deepEqual(darts, [])
})
