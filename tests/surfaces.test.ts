import assert from 'node:assert/strict'
import { afterEach, test } from 'vite-plus/test'
import { blow, draught, gust, gusts, stillAir } from '../src/gusts.ts'
import type { GameEvent } from '../src/model.ts'
import { CLIMATES } from '../src/systems/climate.ts'
import { Soles } from '../src/tracks.ts'
import { weather } from '../src/weather.ts'

const blast: GameEvent = {
  id: 1,
  kind: 'impact',
  owner: 'p1',
  x: 0,
  y: 0,
  z: 0,
  dx: 0,
  dz: 1,
  r: 4,
  heavy: true,
  color: '#ffffff',
  spell: 'b',
}

afterEach(() => {
  stillAir()
  weather.value = 0
})

test('a blast pushes outward, reaches further things later, and dies away', () => {
  gust(blast)
  const air = { x: 0, z: 0 }
  blow(0.06)
  assert.ok(draught(1, 0, air).x > 0)
  assert.equal(draught(5, 0, air).x, 0)
  blow(0.2)
  assert.notEqual(draught(5, 0, air).x, 0)
  assert.equal(draught(40, 0, air).x, 0)
  blow(2)
  assert.equal(draught(1, 0, air).x, 0)
})

test('small shots stir nothing, and a barrage never cuts a live gust short', () => {
  gust({ ...blast, heavy: false, r: 1 })
  gust({ ...blast, kind: 'wash', heavy: false })
  assert.ok(gusts.value.every((g) => g.w === 0))
  for (let i = 0; i < 30; i++) {
    const before = gusts.value.map((g) => g.clone())
    gust({ ...blast, x: i })
    before.forEach((g, j) => g.w && assert.deepEqual(gusts.value[j], g))
    blow(0.05)
  }
  blow(2)
  gust(blast)
  assert.equal(gusts.value.filter((g) => g.w).length, 1)
})

test('boots carry water and soot out with them until they are clean', () => {
  const soles = new Soles()
  assert.equal(soles.step('p1'), undefined)
  soles.wade('p1', 'water')
  soles.wade('p1', 'stone')
  const first = soles.step('p1')!
  const second = soles.step('p1')!
  assert.equal(first.track, 'wet')
  assert.ok(second.strength < first.strength)
  assert.equal(soles.step('p2'), undefined)
  soles.wade('p1', 'fire')
  assert.equal(soles.step('p1')?.track, 'soot')
  for (let i = 0; i < 9; i++) soles.step('p1')
  assert.equal(soles.step('p1'), undefined)
  soles.wade('p1', 'water')
  soles.wade('p1', 'growth')
  assert.equal(soles.step('p1'), undefined)
})

test('frost keeps the print of a clean boot', () => {
  weather.value = CLIMATES.indexOf('freeze') + 1
  assert.equal(new Soles().step('p1')?.track, 'rime')
})
