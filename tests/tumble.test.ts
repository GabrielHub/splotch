import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'vite-plus/test'
import { SkinnedMesh, Vector3 } from 'three'
import { ACCESSORIES, AVATARS, FACES, GEAR, Hero, eyeGlyphs, loadHero } from '../src/hero.ts'
import { KIT } from '../src/wardrobe.ts'
import { equipmentTips, heldBy, palm } from '../src/fighterArt.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))

function equipped(role: string, kind = 'player', weapon = 0) {
  const hero = new Hero({ role, kind, skin: 0, weapon })
  const rig = (hero.root.children[0] as SkinnedMesh).skeleton
  const arm = rig.getBoneByName('handR')!
  const fist = () => arm.localToWorld(palm.handR.clone().divideScalar(375))
  const tip = () => arm.localToWorld(equipmentTips.get(heldBy(role, weapon).name)!.clone())
  return { hero, rig, fist, tip }
}

test('each stride reports the planted boot, then a landing sinks the hips without sliding the soles', () => {
  const { hero, rig } = equipped('mage')
  const ground = () => 0
  const run = { ground, vx: 0, vz: 5 }
  const steps: string[] = []
  const sole = (name: string) => rig.getBoneByName(name)!.localToWorld(new Vector3(0, -121 / 375, 0))
  for (let i = 0; i < 60; i++) {
    const boot = hero.animate(1 / 60, run)
    if (boot) {
      steps.push(boot.name)
      assert.ok(Math.abs(sole(boot.name).y) < 0.002)
    }
  }
  assert.deepEqual(steps, ['footR', 'footL', 'footR', 'footL'])
  hero.root.position.y = 1
  for (let i = 0; i < 24; i++) assert.equal(hero.animate(1 / 60, run), undefined)
  hero.root.position.y = 0
  for (let i = 0; i < 24; i++) assert.equal(hero.animate(1 / 60, { ...run, dash: 1 }), undefined)
  for (let i = 0; i < 40; i++) hero.animate(1 / 60, { ground })
  const hip = rig.getBoneByName('thighL')!
  const rest = hip.position.y
  const feet = ['footR', 'footL']
  const before = feet.map(sole)
  hero.animate(0, { ground, compression: 0.7 })
  assert.ok(hip.position.y < rest - 0.1)
  feet.forEach((name, i) => assert.ok(sole(name).distanceTo(before[i]) < 0.002))
  hero.dispose()
})

test('the equipped victory poses present the held item forward throughout the cheer', () => {
  for (const role of ['warrior', 'ranger'])
    for (let weapon = 0; weapon < KIT.weapon; weapon++) {
      const { hero, fist, tip } = equipped(role, 'player', weapon)
      for (let frame = 0; frame < 60; frame++) {
        hero.animate(1 / 60, { menu: true, mood: 'win' })
        const direction = tip().sub(fist()).normalize()
        // A slingshot stands up from the fist. The rest point ahead.
        const ahead = heldBy(role, weapon).name === 'Slingshot' ? -0.5 : 0.5
        assert.ok(direction.z > ahead && direction.y > 0, heldBy(role, weapon).name + ' must clear the fist')
      }
      hero.dispose()
    }
})

test('ranger and gunner keep the knuckles on aim through a moving release', () => {
  for (const kind of ['player', 'gunner']) {
    const { hero, rig, fist } = equipped('ranger', kind)
    hero.root.rotation.y = Math.PI / 2
    for (let i = 0; i < 30; i++) hero.animate(1 / 60, { vz: 5, charge: 1 })
    hero.attack(false)
    for (let i = 0; i < 8; i++) {
      hero.animate(1 / 60, { vz: 5 })
      const elbow = rig.getBoneByName('handR')!.getWorldPosition(new Vector3())
      assert.ok(fist().sub(elbow).normalize().x > 0.99)
    }
    hero.dispose()
  }
})

test('a slash crosses aim in front of the fighter and a spin turns all the way around', () => {
  const { hero, tip, rig } = equipped('warrior')
  const ground = (x: number, z: number) => 0.17 * x - 0.12 * z
  for (const heavy of [false, true]) {
    for (let i = 0; i < 30; i++) hero.animate(1 / 60, { ground, charge: 1 })
    assert.ok(tip().x < 0)
    hero.attack(heavy)
    let crossed = false,
      behind = false
    for (let i = 0; i < 36; i++) {
      hero.animate(1 / 60, { ground })
      const p = tip()
      if (p.x > 0 && p.z > 1) crossed = true
      if (p.z < -1) behind = true
      const soles = ['footR', 'footL'].map((name) => {
        const foot = rig.getBoneByName(name)!.localToWorld(new Vector3(0, -121 / 375, 0))
        return foot.y - ground(foot.x, foot.z)
      })
      assert.ok(Math.abs(Math.min(...soles)) < 0.002, 'keep one foot on the slope')
    }
    assert.ok(crossed)
    assert.equal(behind, heavy)
    assert.ok(tip().x < 0 && tip().z > 0, 'recover to guard')
  }
  hero.dispose()
})

test('an equipped fighter splits along the world impulse, lands inside a crater and reassembles', () => {
  const hero = new Hero({ role: 'warrior', skin: 0, avatar: 1, gear: 1, accessory: 1 })
  hero.root.rotation.y = Math.PI * 0.5
  hero.root.scale.setScalar(1.8)
  hero.root.position.set(-5, 0.74, 3)
  const body = hero.root.children[0]
  assert.ok(body instanceof SkinnedMesh)
  const chest = body.skeleton.getBoneByName('chest')!
  const head = body.skeleton.getBoneByName('head')!
  const wrist = body.skeleton.getBoneByName('handR')!
  const shoulder = body.skeleton.getBoneByName('armR')!
  const boot = body.skeleton.getBoneByName('footL')!
  const span = () => head.getWorldPosition(new Vector3()).distanceTo(chest.getWorldPosition(new Vector3()))
  // The helmet settles on this collar first.
  hero.animate(0)
  const upright = span()
  hero.attack(true)
  hero.animate(0.08, { speed: 4 })
  const start = chest.getWorldPosition(new Vector3())
  const before = wrist.getWorldPosition(new Vector3())
  const neckLength = head.getWorldPosition(new Vector3()).distanceTo(start)
  const armLength = shoulder.getWorldPosition(new Vector3()).distanceTo(before)
  const ground = (x: number, z: number) => (x > -4 && z > 0 ? -0.9 : 0)
  hero.fall(4, 0, 4.8, ground)
  hero.animate(0)
  assert.ok(
    wrist.getWorldPosition(new Vector3()).distanceTo(before) < 1e-5,
    'handoff must preserve the current attack pose',
  )
  for (let i = 0; i < 150; i++) {
    hero.animate(1 / 60)
    const hip = chest.getWorldPosition(new Vector3())
    const neck = head.getWorldPosition(new Vector3())
    assert.ok(hip.y >= ground(hip.x, hip.z) && neck.y >= ground(neck.x, neck.z))
    const length = shoulder.getWorldPosition(new Vector3()).distanceTo(wrist.getWorldPosition(new Vector3()))
    assert.ok(Math.abs(length - armLength) < 1e-5, 'each arm must still articulate at its own joint')
  }
  const landed = chest.getWorldPosition(new Vector3())
  assert.ok(landed.x > start.x + 1 && landed.y < 0)
  assert.ok(head.getWorldPosition(new Vector3()).distanceTo(landed) > neckLength + 1)
  assert.ok(boot.getWorldPosition(new Vector3()).distanceTo(landed) > 1.5)
  assert.ok(wrist.getWorldPosition(new Vector3()).distanceTo(landed) > 1.5)
  hero.root.position.set(0, 0, 0)
  hero.reset()
  assert.ok(chest.getWorldPosition(new Vector3()).length() > 1)
  assert.ok(Math.abs(chest.position.x) + Math.abs(chest.position.z) < 1e-6)
  assert.ok(head.getWorldPosition(new Vector3()).y > 2)
  // Breathing bends the spine a hair, and the helmet rides on the collar.
  assert.ok(Math.abs(span() - upright) < 4e-3)
  assert.ok(boot.getWorldPosition(new Vector3()).length() < 1, 'the detached leg rejoins at spawn')
  hero.dispose()
})

test('the wardrobe changes actual triangles while sharing the uploaded vertex data', () => {
  for (const name of FACES) assert.ok(eyeGlyphs.get(name), 'missing visor swatch for ' + name)
  const looks = [
    ...AVATARS.map((_, avatar) => ({ avatar })),
    ...FACES.slice(1).map((_, i) => ({ face: i + 1 })),
    ...GEAR.slice(1).map((_, i) => ({ gear: i + 1 })),
    ...ACCESSORIES.slice(1).map((_, i) => ({ accessory: i + 1 })),
  ].map((options) => new Hero({ role: 'mage', skin: 0, ...options }))
  const bodies = looks.map((hero) => hero.root.children[0] as SkinnedMesh)
  const base = bodies[0].geometry
  const sets = new Set()
  for (const body of bodies) {
    assert.equal(body.geometry.attributes.position, base.attributes.position)
    const index = body.geometry.index!
    assert.ok(index.count > 0)
    sets.add(index.array.join(','))
  }
  assert.equal(sets.size, looks.length)
  for (const hero of looks) hero.dispose()
})

test('opposite movement flips the stride without changing aim, and the planted sole stays level', () => {
  const heroes = [1, -1].map(() => new Hero({ role: 'mage', skin: 0 }))
  for (const hero of heroes) hero.root.rotation.y = Math.PI / 2
  const feet = heroes.map((hero) => (hero.root.children[0] as SkinnedMesh).skeleton.getBoneByName('footL')!)
  let longStride = false
  for (let frame = 0; frame < 90; frame++) {
    heroes[0].animate(1 / 60, { vx: 6, vz: 0 })
    heroes[1].animate(1 / 60, { vx: -6, vz: 0 })
    const [forward, back] = feet.map((f) => f.getWorldPosition(new Vector3()))
    if (Math.abs(forward.x) > 0.22) {
      longStride = true
      assert.ok(Math.abs(forward.x + back.x) < 1e-5)
    }
    const soles = heroes.map((hero) => {
      const skeleton = (hero.root.children[0] as SkinnedMesh).skeleton
      return ['footL', 'footR'].map(
        (name) => skeleton.getBoneByName(name)!.localToWorld(new Vector3(0, -121 / 375, 0)).y,
      )
    })
    for (const pair of soles) assert.ok(Math.abs(Math.min(...pair)) < 0.001)
  }
  assert.ok(longStride)
  for (const hero of heroes) hero.dispose()
})

test('both soles conform to the crater gradient, including rotated and scaled enemies', () => {
  const hero = new Hero({ role: 'mage', kind: 'brute', skin: 0 })
  const ground = (x: number, z: number) => 0.26 * x - 0.11 * z
  hero.root.position.set(1, ground(1, 4), 4)
  hero.root.rotation.y = 0.62
  hero.root.scale.setScalar(1.7)
  for (let i = 0; i < 36; i++) hero.animate(1 / 60, { ground })
  const skeleton = (hero.root.children[0] as SkinnedMesh).skeleton
  for (const name of ['footL', 'footR']) {
    const foot = skeleton.getBoneByName(name)!
    for (const z of [-0.12, 0.23]) {
      const p = foot.localToWorld(new Vector3(0, -121 / 375, z))
      assert.ok(Math.abs(p.y - ground(p.x, p.z)) < 0.002)
    }
  }
  hero.dispose()
})
