import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'vite-plus/test'
import { Mesh, Vector3 } from 'three'
import { ACCESSORIES, GEAR, Hero, loadHero } from '../src/hero.ts'
import type { Field } from '../src/model.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))

function outfit(gear: number, accessory = 0, role = 'mage') {
  const hero = new Hero({ role, skin: 1, gear, accessory })
  const panels: Mesh[] = []
  hero.root.traverse((part) => {
    if (part instanceof Mesh && part.geometry.attributes.fabric) panels.push(part)
  })
  assert.equal(panels.length, 1, 'only one set of free panels should be simulated')
  const [mesh] = panels
  assert.ok(mesh instanceof Mesh)
  const { position, uv, fabric } = mesh.geometry.attributes
  function hem() {
    const point = new Vector3()
    let n = 0
    for (let i = 0; i < position.count; i++) {
      if (uv.getY(i) !== 1) continue
      point.add(new Vector3().fromBufferAttribute(position, i))
      n++
    }
    assert.ok(n)
    return point.divideScalar(n)
  }
  return { hero, mesh, position, uv, fabric, hem }
}

test('a fitted outfit keeps sleeve motion without adding a loose jacket hem', () => {
  const hero = new Hero({ role: 'ranger', skin: 0, gear: 3 })
  hero.root.traverse((part) => {
    if (part instanceof Mesh) assert.equal(part.geometry.attributes.fabric, undefined)
  })
  const cuff = hero.root.getObjectByName('sleeveL')!
  const rest = cuff.position.clone()
  hero.root.position.x += 0.15
  hero.animate(1 / 60, { vx: 9 })
  assert.ok(cuff.position.distanceTo(rest) > 0.01)
  hero.reset()
  assert.ok(cuff.position.distanceTo(rest) < 1e-5)
  hero.dispose()
})

test('scarves and capes stay behind the shoulders when a dash reverses', () => {
  // The widest sleeves occupy this volume in chest space. Test the free
  // corners too, since they can swing across an arm even with the pins fixed.
  for (let gear = 0; gear < GEAR.length; gear++) {
    for (let accessory = 1; accessory < ACCESSORIES.length; accessory++) {
      const { hero, position } = outfit(gear, accessory, 'warrior')
      hero.attack(true)
      for (let frame = 0; frame < 24; frame++) {
        if (frame === 15) hero.root.rotation.y = Math.PI
        const vz = frame < 15 ? 5 : -19
        hero.root.position.z += vz / 60
        hero.animate(1 / 60, { vx: 0, vz, dash: Number(frame >= 15) })
        for (let i = 0; i < position.count; i++) {
          if (position.getY(i) < 0 || Math.abs(position.getX(i)) > 0.61) continue
          assert.ok(position.getZ(i) < -0.32, GEAR[gear] + ' / ' + ACCESSORIES[accessory])
        }
      }
      hero.dispose()
    }
  }
})

test.each([
  [0, 0, 'Jacket'],
  [2, 0, 'Flightsuit'],
  [0, 1, 'Scarf'],
  [1, 2, 'BoltCape'],
  [2, 3, 'SplitCape'],
  [8, 2, 'BoltCape'],
] as const)(
  'outfit %i with back %i trails a dash without losing its sewn edge (%s)',
  (gear, accessory, name) => {
    const { hero, mesh, position, uv, hem } = outfit(gear, accessory, 'ranger')
    assert.equal(mesh.name, name + ' cloth')
    const rest = position.clone()
    const pins = new Vector3()
    for (let i = 0; i < 60; i++) hero.animate(1 / 60)
    const idle = hem()
    for (let i = 0; i < 9; i++) {
      hero.root.position.x += 20 / 60
      hero.animate(1 / 60, { vx: 20, dash: 1 })
      for (let j = 0; j < position.count; j++) {
        if (uv.getY(j) !== 0) continue
        assert.ok(
          pins.fromBufferAttribute(position, j).distanceTo(new Vector3().fromBufferAttribute(rest, j)) < 1e-5,
        )
      }
    }
    assert.ok(hem().x < idle.x - 0.1, mesh.name + ' must trail movement')
    for (let i = 0; i < 100; i++) hero.animate(1 / 60)
    assert.ok(Math.abs(hem().x - idle.x) < 0.07, 'the garment should settle')
    hero.dispose()
  },
)

test('a soaked scarf hangs lower, resists scorching until dry and keeps the damage through a fall', () => {
  const dry = outfit(1, 1),
    wet = outfit(1, 1)
  for (let i = 0; i < 90; i++) {
    dry.hero.animate(1 / 60)
    wet.hero.animate(1 / 60, { slow: 1 })
  }
  assert.ok(wet.hem().y < dry.hem().y - 0.06)
  const tip = wet.fabric.count - 1
  for (let i = 0; i < 24; i++) {
    dry.hero.animate(1 / 60, { heat: 1 })
    wet.hero.animate(1 / 60, { heat: 1 })
  }
  assert.ok(wet.fabric.getX(tip) > 0 && wet.fabric.getX(tip) < 1)
  assert.ok(wet.fabric.getY(tip) < dry.fabric.getY(tip) * 0.5)
  for (let i = 0; i < 60; i++) wet.hero.animate(1 / 60, { heat: 1 })
  const mark = wet.fabric.getY(tip)
  assert.ok(mark > 0 && wet.fabric.getX(tip) === 0)
  wet.hero.fall(3, 0, 4, () => 0)
  for (let i = 0; i < 100; i++) wet.hero.animate(1 / 60)
  assert.equal(wet.fabric.getY(tip), mark)
  wet.hero.reset()
  assert.ok(wet.fabric.array.every((n: number) => n === 0))
  wet.hero.dispose()
  dry.hero.dispose()
})

test('a shallow pool wets only the lower hem and the garment dries once the pool expires', () => {
  const { hero, fabric } = outfit(0)
  const pool: Field = {
    kind: 'water',
    spell: 'x',
    x: 0,
    z: 0,
    r: 2,
    time: 0,
    life: 1,
    duration: 1,
    color: '#00c9ff',
    id: 1,
    owner: 'p',
  }
  for (let i = 0; i < 30; i++) hero.animate(1 / 60, { fields: [pool] })
  assert.equal(fabric.getX(0), 0)
  assert.ok(fabric.getX(fabric.count - 1) > 0)
  pool.life = 0
  for (let i = 0; i < 180; i++) hero.animate(1 / 30, { fields: [pool] })
  assert.ok(fabric.array.every((n: number) => n === 0))
  hero.dispose()
})
