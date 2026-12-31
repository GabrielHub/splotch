import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'vite-plus/test'
import { Vector3, type SkinnedMesh } from 'three'
import { palm } from '../src/fighterArt.ts'
import { Hero, loadHero } from '../src/hero.ts'
import { setLook } from '../src/looks.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))
afterEach(() => setLook('shoves', { on: true }))

function fighter(role: string) {
  const hero = new Hero({ role, skin: 0 })
  hero.root.rotation.y = 0.7
  const { skeleton } = hero.root.children[0] as SkinnedMesh
  const at = (name: string, x = 0, y = 0, z = 0) =>
    skeleton.getBoneByName(name)!.localToWorld(new Vector3(x, y, z).divideScalar(375))
  return {
    hero,
    at,
    fist: (side: 'L' | 'R') => at('hand' + side, palm[`hand${side}`].x, palm[`hand${side}`].y),
    sole: (side: 'L' | 'R') => at('foot' + side, 0, -121, 0),
  }
}
const ground = () => 0

test('a blow throws the head and arms along its path, then the muscles bring them home', () => {
  for (const role of ['mage', 'warrior', 'ranger'])
    for (const [dx, dz] of [
      [1, 0],
      [0, 1],
      [-0.6, -0.8],
    ]) {
      const [hurt, calm] = [fighter(role), fighter(role)]
      const both = (pose = {}) =>
        [hurt, calm].forEach(({ hero }) => hero.animate(1 / 60, { ground, ...pose }))
      for (let i = 0; i < 30; i++) both()
      const arm = (f: typeof hurt) => f.at('armL').distanceTo(f.at('handL'))
      hurt.hero.buffet(dx, dz, 6)
      let most = 0,
        slip = 0
      for (let i = 0; i < 150; i++) {
        both()
        const off = hurt.at('head', 0, 150).sub(calm.at('head', 0, 150))
        most = Math.max(most, off.x * dx + off.z * dz)
        for (const side of ['L', 'R'] as const)
          slip = Math.max(slip, hurt.sole(side).distanceTo(calm.sole(side)))
        assert.ok(Math.abs(arm(hurt) - arm(calm)) < 0.01, 'an arm keeps its length')
        assert.ok(hurt.fist('R').y > 0.1, 'a fist stays off the floor')
      }
      assert.ok(most > 0.12 && most < 0.9, `${role} head thrown ${most}`)
      assert.ok(slip < 0.02, `${role} boots slid ${slip}`)
      for (const side of ['L', 'R'] as const)
        assert.ok(hurt.fist(side).distanceTo(calm.fist(side)) < 0.01, `${role} is back in its pose`)
      hurt.hero.dispose()
      calm.hero.dispose()
    }
})

test('with the look off a blow leaves the pose alone', () => {
  setLook('shoves', { on: false })
  const [hurt, calm] = [fighter('mage'), fighter('mage')]
  hurt.hero.buffet(1, 0, 9)
  for (let i = 0; i < 10; i++) {
    for (const { hero } of [hurt, calm]) hero.animate(1 / 60, { ground })
    assert.equal(hurt.fist('L').distanceTo(calm.fist('L')), 0)
  }
})
