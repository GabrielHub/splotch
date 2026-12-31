import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'vite-plus/test'
import { Vector3, type SkinnedMesh } from 'three'
import { equipmentTips, heldBy, palm } from '../src/fighterArt.ts'
import { Hero, loadHero } from '../src/hero.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))
const ground = () => 0

// How near a light swing comes to a body at this bearing, and how far its boots slide.
function swing(role: string, kind: string, bearing: number, far: number, bent: boolean) {
  const hero = new Hero({ role, kind, skin: 0 })
  hero.root.rotation.y = 0.9
  const { skeleton } = hero.root.children[0] as SkinnedMesh
  const at = (name: string, p: Vector3) => skeleton.getBoneByName(name)!.localToWorld(p)
  const edge = palm.handR.clone().divideScalar(375)
  if (kind === 'player') edge.lerp(equipmentTips.get(heldBy(role, 0).name)!, 0.7)
  const soles = () => ['footL', 'footR'].map((name) => at(name, new Vector3(0, -121 / 375, 0)))
  const prey = {
    x: Math.sin(0.9 + bearing) * far,
    y: 0.9,
    z: Math.cos(0.9 + bearing) * far,
    r: 0.53,
  }
  const middle = new Vector3(prey.x, prey.y, prey.z)
  for (let i = 0; i < 40; i++) hero.animate(1 / 60, { ground })
  const before = soles()
  hero.attack(false)
  let near = Infinity,
    slip = 0
  for (let i = 0; i < 150; i++) {
    hero.animate(1 / 60, { ground, prey: bent ? prey : undefined })
    near = Math.min(near, at('handR', edge.clone()).distanceTo(middle))
    soles().forEach((p, side) => (slip = Math.max(slip, p.distanceTo(before[side]))))
  }
  const end = at('handR', edge.clone())
  hero.dispose()
  return { near, slip, end }
}

test('a swing bends to the body it strikes, on planted boots, and ends where it always did', () => {
  for (const [role, kind] of [
    ['warrior', 'player'],
    ['warrior', 'grunt'],
  ])
    for (const bearing of [-0.8, 0, 0.8]) {
      const far = kind === 'player' ? 1.9 : 1.25
      const plain = swing(role, kind, bearing, far, false)
      const bent = swing(role, kind, bearing, far, true)
      assert.ok(bent.near < 0.5, `${kind} at ${bearing} comes within ${bent.near}, not ${plain.near}`)
      // Off to a side the plain swing passes them by.
      if (bearing) assert.ok(bent.near < plain.near - 0.1)
      assert.ok(bent.slip < 0.03, `${kind} boots slid ${bent.slip}`)
      const off = bent.end.distanceTo(plain.end)
      assert.ok(off < 0.06, `${kind} at ${bearing} recovers ${off} away`)
    }
})

test('nobody swings backwards at what is behind them', () => {
  const plain = swing('warrior', 'player', Math.PI, 1.6, false)
  const bent = swing('warrior', 'player', Math.PI, 1.6, true)
  assert.ok(Math.abs(plain.near - bent.near) < 1e-6)
})
