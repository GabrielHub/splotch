import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'vite-plus/test'
import type { SkinnedMesh } from 'three'
import { Hero, loadHero } from '../src/hero.ts'
import { setLook } from '../src/looks.ts'
import { SIGNS } from '../src/visor.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))
afterEach(() => setLook('faces', { on: true }))

function visor(kind = 'player') {
  const hero = new Hero({ role: 'mage', skin: 0, kind })
  const { skeleton } = hero.root.children[0] as SkinnedMesh
  const bone = (name: string) => skeleton.getBoneByName(name)!
  return {
    hero,
    // Which sign is lit, if any, and how far open the fighter's own eyes are.
    sign: () => SIGNS.filter((name) => bone(name).scale.x > 0.5).join(),
    open: () => bone('eyes').scale.y,
    run: (seconds: number, pose = {}) => {
      for (let i = 0; i < seconds * 60; i++) hero.animate(1 / 60, pose)
    },
  }
}

test('a visor blinks, screws up when struck and is crossed out until the fighter stands again', () => {
  const { hero, sign, open, run } = visor()
  let least = 1
  for (let i = 0; i < 600; i++) {
    run(1 / 60)
    assert.equal(sign(), '')
    least = Math.min(least, open())
  }
  assert.ok(least < 0.2, 'an idle fighter blinks')
  hero.animate(1 / 60, { hit: 1 })
  assert.equal(sign(), 'wince')
  assert.ok(open() < 0.01, 'one face at a time')
  run(0.6)
  assert.equal(sign(), '')
  hero.fall(3, 0)
  run(0.5)
  assert.equal(sign(), 'out')
  hero.reset()
  assert.equal(sign(), '')
  hero.animate(1 / 60, { mood: 'win' })
  assert.equal(sign(), 'glad')
  hero.dispose()
})

test('a monster narrows the eyes it came with, and faces that are switched off stay as they were drawn', () => {
  const grunt = visor('grunt')
  grunt.run(0.2)
  grunt.hero.animate(1 / 60, { hit: 1 })
  grunt.run(0.1)
  assert.equal(grunt.sign(), '')
  assert.ok(grunt.open() < 0.6)
  setLook('faces', { on: false })
  const still = visor()
  for (let i = 0; i < 400; i++) {
    still.hero.animate(1 / 60, { hit: i % 50 ? 0 : 1 })
    assert.equal(still.sign(), '')
    assert.equal(still.open(), 1)
  }
})
