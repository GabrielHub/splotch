import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { SkinnedMesh, Vector3 } from 'three'
import { Hero, loadHero } from '../src/hero.ts'

test('a rotated, scaled fighter tumbles along the world impulse then revives in the rig', async () => {
  const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
  await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))
  const hero = new Hero({ role: 'warrior', skin: 0 })
  hero.root.rotation.y = Math.PI * 0.5
  hero.root.scale.setScalar(1.8)
  hero.root.position.set(-5, 0.74, 3)
  const body = hero.root.children[0]
  assert.ok(body instanceof SkinnedMesh)
  const chest = body.skeleton.getBoneByName('chest')!
  const head = body.skeleton.getBoneByName('head')!
  const wrist = body.skeleton.getBoneByName('handR')!
  hero.attack(true)
  hero.animate(0.08, { speed: 4 })
  const start = chest.getWorldPosition(new Vector3())
  const before = wrist.getWorldPosition(new Vector3())
  const neckLength = head.getWorldPosition(new Vector3()).distanceTo(start)
  hero.fall(4, 0)
  hero.animate(0)
  assert.ok(
    wrist.getWorldPosition(new Vector3()).distanceTo(before) < 1e-5,
    'handoff must preserve the current attack pose',
  )
  for (let i = 0; i < 120; i++) {
    hero.animate(1 / 60)
    const hip = chest.getWorldPosition(new Vector3())
    const neck = head.getWorldPosition(new Vector3())
    assert.ok(hip.y >= 0 && neck.y >= 0)
    assert.ok(Math.abs(hip.distanceTo(neck) - neckLength) < 1e-5)
  }
  const landed = chest.getWorldPosition(new Vector3())
  assert.ok(landed.x > start.x + 1 && landed.y < 1)
  hero.root.position.set(0, 0, 0)
  hero.reset()
  assert.ok(chest.getWorldPosition(new Vector3()).length() > 1)
  assert.ok(Math.abs(chest.position.x) + Math.abs(chest.position.z) < 1e-6)
  assert.ok(head.getWorldPosition(new Vector3()).y > 2)
  hero.dispose()
})
