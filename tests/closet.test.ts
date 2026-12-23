import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { beforeAll, describe, it } from 'vite-plus/test'
import {
  PARTS,
  count,
  hang,
  nextPart,
  price,
  swap,
  wear,
  worn,
  type Look,
  type Part,
} from '../src/closet/parts.ts'
import { Closet, partAt } from '../src/closet/scene.ts'
import { palm } from '../src/fighterArt.ts'
import { Hero, loadHero } from '../src/hero.ts'

const look: Look = {
  role: 'warrior',
  skin: 0,
  avatar: 0,
  face: 0,
  gear: 0,
  accessory: 0,
  weapon: 0,
  tint: 0,
  finish: 0,
  charm: 0,
}

describe('closet', () => {
  beforeAll(async () => {
    const asset = await readFile(new URL('../public/fighter.glb', import.meta.url))
    await loadHero(asset.buffer.slice(asset.byteOffset, asset.byteOffset + asset.byteLength) as ArrayBuffer)
  })

  it('tells the visor from the helmet around it', () => {
    const hero = new Hero(look)
    hero.root.updateMatrixWorld(true)
    const seen = new Set<Part>()
    for (let y = 1; y < 2.6; y += 0.05) {
      for (const from of [4, -4]) {
        const ray = new Raycaster(new Vector3(0, y, from), new Vector3(0, 0, -Math.sign(from)))
        const hit = ray.intersectObject(hero.model)[0]
        if (hit) seen.add(partAt(hit, hero, look, 'skin'))
      }
    }
    assert.ok(seen.has('face'), 'the visor picks the face')
    assert.ok(seen.has('avatar'), 'the helmet picks the avatar')
  })

  it('walks every choice of a part and comes back around', () => {
    for (const part of PARTS) {
      let next = look
      const seen = new Set<number>()
      for (let i = 0; i < count(part); i++) {
        seen.add(worn(next, part))
        next = swap(next, part, 1)
      }
      assert.equal(seen.size, count(part))
      assert.deepEqual(next, look)
      assert.deepEqual(swap(swap(look, part, -1), part, 1), look)
    }
    assert.equal(nextPart('avatar', -1), 'skin')
  })

  it('hangs each choice on its nearest side', () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((i) => hang(i, 0, 5)),
      [0, 1, 2, -2, -1],
    )
  })

  it('cuts a pickable piece for every choice, locked ones included', { timeout: 20000 }, () => {
    const camera = new PerspectiveCamera(32, 16 / 9, 0.1, 100)
    const hero = new Hero(look)
    const closet = new Closet()
    for (const part of PARTS) {
      closet.show(look, part, hero, 0)
      for (let i = 0; i < 40; i++) closet.update(0.05, camera, true)
      closet.root.updateMatrixWorld(true)
      const found = new Set<number>()
      for (let x = -0.95; x < 1; x += 0.05)
        for (let y = -0.2; y < 0.4; y += 0.2) {
          const hit = closet.pick(x, y, camera)
          if (hit && 'choice' in hit) found.add(hit.choice)
        }
      assert.equal(found.size, Math.min(4, count(part) - 1), part)
      assert.ok(!found.has(worn(look, part)))
    }
    closet.leave()
    hero.dispose()
  })

  it('steps through the places on a weapon as it is tapped again', () => {
    const camera = new PerspectiveCamera(32, 16 / 9, 0.1, 100)
    const hero = new Hero(look)
    const closet = new Closet()
    const seen: Part[] = []
    let part: Part = 'gear'
    for (let i = 0; i < 5; i++) {
      closet.show(look, part, hero, 0)
      closet.update(0.05, camera, true)
      hero.root.updateMatrixWorld(true)
      const fist = hero.model.skeleton
        .getBoneByName('handR')!
        .localToWorld(palm.handR.clone().divideScalar(375))
        .project(camera)
      const hit = closet.pick(fist.x, fist.y, camera)
      assert.ok(hit && 'part' in hit)
      seen.push((part = hit.part))
    }
    assert.deepEqual(seen, ['weapon', 'tint', 'finish', 'charm', 'weapon'])
    closet.leave()
    hero.dispose()
  })

  it('keeps prices with the pieces that have them', () => {
    assert.equal(price('gear', 3), 0)
    assert.ok(price('skin', count('skin') - 1) > 0)
    assert.equal(wear(look, 'weapon', 0).role, 'mage')
  })
})
