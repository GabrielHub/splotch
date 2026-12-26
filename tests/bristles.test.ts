import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'vite-plus/test'
import { Quaternion, type SkinnedMesh } from 'three'
import { Hero, loadHero } from '../src/hero.ts'
import { setLook } from '../src/looks.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))
afterEach(() => setLook('bristles', { on: true }))

const still = new Quaternion()
function brush() {
  const hero = new Hero({ role: 'mage', skin: 0, weapon: 1 })
  const { skeleton } = hero.root.children[0] as SkinnedMesh
  const lean = () => skeleton.getBoneByName('tuft')!.quaternion.angleTo(still)
  const run = (seconds: number) => {
    let most = 0
    for (let i = 0; i < seconds * 60; i++) {
      hero.animate(1 / 60)
      most = Math.max(most, lean())
    }
    return most
  }
  return { hero, lean, run }
}

test('the hair of a brush whips as the staff is swung, then hangs straight again', () => {
  const { hero, lean, run } = brush()
  run(1)
  assert.ok(lean() < 0.05)
  hero.attack(false)
  const most = run(0.5)
  assert.ok(most > 0.3 && most < 1.2, `${most}`)
  run(1.5)
  assert.ok(lean() < 0.05)
  setLook('bristles', { on: false })
  hero.attack(true)
  assert.equal(run(0.5), 0)
})
