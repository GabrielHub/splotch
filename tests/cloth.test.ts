import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'vite-plus/test'
import { Mesh, Vector3 } from 'three'
import { GEAR, Hero, loadHero } from '../src/hero.ts'
import type { Field } from '../src/model.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))

function outfit(gear: number) {
  const hero = new Hero({ role: 'mage', skin: 1, gear })
  const mesh = hero.root.getObjectByName(GEAR[gear].replace(' ', '') + ' cloth')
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

test('all three outfits bend during a sideways dash without losing their sewn edge', () => {
  for (const gear of GEAR.keys()) {
    const { hero, position, uv, hem } = outfit(gear)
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
    assert.ok(hem().x < idle.x - 0.1, GEAR[gear] + ' must trail movement')
    for (let i = 0; i < 100; i++) hero.animate(1 / 60)
    assert.ok(Math.abs(hem().x - idle.x) < 0.07, 'the garment should settle')
    hero.dispose()
  }
})

test('a soaked scarf hangs lower, resists scorching until dry and keeps the damage through a fall', () => {
  const dry = outfit(1),
    wet = outfit(1)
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
