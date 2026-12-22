import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { beforeEach, test } from 'vite-plus/test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { PARTS, price, worn } from '../src/closet/parts.ts'
import { Lineup } from '../src/closet/lineup.ts'
import { Doorman } from '../src/emotes/casting.ts'
import { Couch, seatKey, tags } from '../src/couch.ts'
import { loadHero } from '../src/hero.ts'
import { data } from '../src/profile.ts'

const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength))

let couch: Couch
beforeEach(() => {
  data.xp = 0
  couch = new Couch()
  for (const device of ['keys', 'arrows', 'pad0', 'pad1'] as const) couch.join(device)
})

test('a shared keyboard gives each seat its own keys', () => {
  assert.deepEqual(seatKey('KeyD', true), ['right', 'keys'])
  assert.deepEqual(seatKey('ArrowRight', true), ['right', 'arrows'])
  assert.deepEqual(seatKey('Space', true), ['ok', 'keys'])
  assert.deepEqual(seatKey('Enter', true), ['ok', 'arrows'])
  assert.deepEqual(seatKey('Backspace', true), ['back', 'arrows'])
  // Alone, one player may use either half.
  assert.deepEqual(seatKey('ArrowRight', false), ['right', 'keys'])
  assert.deepEqual(seatKey('Enter', false), ['ok', 'keys'])
  assert.equal(seatKey('KeyK', false), undefined)
})

test('each seat dresses its own fighter and keeps its own place', () => {
  const others = [0, 2, 3].map((i) => JSON.stringify(couch.seats[i]))
  const [, second] = couch.seats
  couch.dress(1, 'part', 1)
  assert.equal(second.part, PARTS[PARTS.indexOf('weapon') + 1])
  const before = worn(second.fighter, second.part)
  couch.dress(1, 'swap', 1)
  assert.notEqual(worn(second.fighter, second.part), before)
  const role = second.fighter.role
  couch.dress(1, 'class', 1)
  assert.notEqual(second.fighter.role, role)
  assert.deepEqual(
    [0, 2, 3].map((i) => JSON.stringify(couch.seats[i])),
    others,
  )
})

test('a seat steps over pieces the profile has not earned', () => {
  for (const part of PARTS) {
    couch.focus(0, part)
    for (let i = 0; i < 24; i++) {
      couch.dress(0, 'swap', i % 5 ? 1 : -1)
      assert.ok(price(part, worn(couch.seats[0].fighter, part)) <= data.xp, part)
    }
  }
})

test('everyone has to be ready, and changing something takes it back', () => {
  for (const seat of couch.seats) seat.ready = true
  assert.ok(couch.allReady)
  couch.dress(2, 'swap', 1)
  assert.equal(couch.allReady, false)
  assert.deepEqual(
    couch.seats.map((seat) => seat.ready),
    [true, true, false, true],
  )
})

test('four fighters fit side by side and a click finds the right one', { timeout: 20000 }, () => {
  const scene = new Scene()
  const lineup = new Lineup(scene, new Doorman(), { matches: true }, () => {})
  const spots = tags.map((color, i) => ({
    color,
    seat: i < 3 ? { ...couch.seats[i], twist: () => 0 } : undefined,
  }))
  for (const aspect of [16 / 9, 4 / 3, 0.5]) {
    const camera = new PerspectiveCamera(30, aspect, 0.1, 100)
    lineup.show(spots, camera)
    lineup.update(1, camera, true)
    camera.updateProjectionMatrix()
    scene.updateMatrixWorld(true)
    const at = (i: number) => new Vector3(scene.children[i].position.x, 0.75, 0).project(camera)
    for (let i = 0; i < 4; i++) {
      const { x, y } = at(i)
      assert.ok(Math.abs(x) < 0.85, `spot ${i} at ${aspect}`)
      assert.equal(lineup.pick(x, y, camera)?.index, i < 3 ? i : undefined)
    }
  }
  lineup.leave()
  assert.equal(scene.children.length, 0)
})
