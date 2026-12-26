import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'vite-plus/test'
import { SkinnedMesh, Vector3, type Bone } from 'three'
import { arsenal, mounts } from '../src/arsenal.ts'
import { joints, palm } from '../src/fighterArt.ts'
import { Hero, loadHero } from '../src/hero.ts'
import { CHARMS, KIT, WEAPONS } from '../src/wardrobe.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))
const roles = ['mage', 'ranger', 'warrior'] as const

test('every carved piece faces outward and every weapon has a mount', () => {
  const { runs, positions, normals } = arsenal((name) => joints.indexOf(name))
  const at = (data: Float32Array, i: number) => new Vector3().fromArray(data, i * 3)
  for (const run of runs) {
    assert.ok(run.vertCount < 65536 && run.indices.length % 3 === 0)
    for (let i = 0; i < run.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => run.vertOffset + run.indices[i + k])
      const face = at(positions, b)
        .sub(at(positions, a))
        .cross(at(positions, c).sub(at(positions, a)))
      if (face.length() < 1e-8) continue
      assert.ok(face.normalize().dot(at(normals, a)) > 0.2, run.filter + ' has a face turned inside out')
    }
  }
  const made = new Set(runs.map((run) => run.filter))
  for (const role of roles) {
    assert.equal(WEAPONS[role].length, KIT.weapon)
    for (const [i, { name }] of WEAPONS[role].entries()) {
      assert.ok(mounts[name], name)
      // The first of each class comes with the fighter model.
      if (i) assert.ok(made.has(name), name)
    }
  }
  for (const charm of CHARMS.slice(1)) assert.ok(made.has(charm), charm)
})

test('a charm trails a whipping arm, never tips over and settles straight down', { timeout: 20000 }, () => {
  for (const role of roles)
    for (let weapon = 0; weapon < KIT.weapon; weapon++) {
      const hero = new Hero({ role, skin: 0, weapon, charm: 1 })
      const rig = (hero.root.children[0] as SkinnedMesh).skeleton
      const swinging = (WEAPONS[role][weapon].name === 'Ink lantern' ? ['charm', 'lamp'] : ['charm']).map(
        (name) => rig.getBoneByName(name) as Bone,
      )
      const lean = (bone: Bone) => {
        hero.root.updateMatrixWorld(true)
        return new Vector3(0, -1, 0).transformDirection(bone.matrixWorld).y
      }
      let most = -1
      hero.attack(true)
      for (let i = 0; i < 60; i++) {
        hero.root.position.x = 0.4 * Math.sin(i / 4)
        hero.animate(1 / 60, { vx: 5 })
        for (const bone of swinging) most = Math.max(most, lean(bone))
      }
      assert.ok(most > -0.97 && most < -0.25, `${WEAPONS[role][weapon].name} swung to ${most}`)
      for (let i = 0; i < 400; i++) hero.animate(1 / 60, {})
      for (const bone of swinging) assert.ok(lean(bone) < -0.97)
      hero.dispose()
    }
})

test('the casting hand stays forward while water pours and lowers on release', () => {
  const hero = new Hero({ role: 'mage', skin: 0 })
  const hand = (hero.root.children[0] as SkinnedMesh).skeleton.getBoneByName('handR')!
  const reach = () => hand.localToWorld(palm.handR.clone().divideScalar(375)).z
  const rest = reach()
  hero.attack(false)
  for (let frame = 0; frame < 90; frame++) {
    hero.animate(1 / 60, { pouring: true, charge: Math.min(1, frame / 54) })
    if (frame >= 12) assert.ok(reach() > rest + 0.2, 'the fist dropped behind the stream')
  }
  for (let frame = 0; frame < 30; frame++) hero.animate(1 / 60)
  assert.ok(Math.abs(reach() - rest) < 0.05, 'the fist stayed extended after release')
  hero.dispose()
})

test('a dodge ends the stroke it interrupts, and only that one', () => {
  for (const role of roles)
    // Early in a stroke, and with a spin more than half way round.
    for (const [heavy, at] of [
      [false, 6],
      [true, 6],
      [true, 20],
    ] as const) {
      const heroes = [0, 1, 2].map(() => new Hero({ role, skin: 0 }))
      const [struck, still, both] = heroes
      const fist = (hero: Hero) => {
        hero.root.updateMatrixWorld(true)
        const hand = (hero.root.children[0] as SkinnedMesh).skeleton.getBoneByName('handR')!
        return hand.localToWorld(palm.handR.clone().divideScalar(375))
      }
      const apart = (hero: Hero) => fist(hero).distanceTo(fist(still))
      struck.attack(heavy)
      let most = 0
      for (let i = 0; i < at; i++) {
        for (const hero of heroes) hero.animate(1 / 60, { vx: 6 })
        most = Math.max(most, apart(struck))
      }
      assert.ok(most > 0.25, `${role} strikes`)
      // The third throws its blow on the frame it starts to dodge.
      both.attack(heavy)
      let last = fist(struck)
      let shown = 0
      for (let i = 0; i < 9; i++) {
        for (const hero of heroes) hero.animate(1 / 60, { vx: 20, dash: Math.min(1, (0.145 - i / 60) * 7) })
        const now = fist(struck)
        assert.ok(now.distanceTo(last) < 0.45, `${role} jumped ${now.distanceTo(last)}`)
        last = now
        shown = Math.max(shown, apart(both))
      }
      assert.ok(apart(struck) < 0.04, `${role} still ${apart(struck)} into its stroke`)
      assert.ok(shown > 0.2, `${role} threw and dodged at once`)
      // The next blow is a whole one again.
      for (const hero of heroes) for (let i = 0; i < 60; i++) hero.animate(1 / 60, { vx: 6 })
      struck.attack(heavy)
      let again = 0
      for (let i = 0; i < 12; i++) {
        for (const hero of heroes) hero.animate(1 / 60, { vx: 6 })
        again = Math.max(again, apart(struck))
      }
      assert.ok(again > 0.25)
      for (const hero of heroes) hero.dispose()
    }
})

test('a weapon out of range falls back to the class default', () => {
  const [odd, plain] = [9, 0].map((weapon) => new Hero({ role: 'warrior', skin: 0, weapon }))
  assert.equal(odd.model.geometry, plain.model.geometry)
  odd.dispose()
  plain.dispose()
})
