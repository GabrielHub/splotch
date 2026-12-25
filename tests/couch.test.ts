import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { beforeEach, test } from 'vite-plus/test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { PARTS, count, price } from '../src/closet/parts.ts'
import { Lineup } from '../src/closet/lineup.ts'
import { Doorman } from '../src/emotes/casting.ts'
import { Couch, seatKey, selectedPart, tags } from '../src/couch.ts'
import { loadHero, type Hero } from '../src/hero.ts'
import { data, roles } from '../src/profile.ts'
import { WEAPONS } from '../src/wardrobe.ts'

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

test('class and weapon wrap independently in both directions', () => {
  const [seat] = couch.seats
  assert.equal(seat.row, 'class')
  couch.dress(0, 'swap', -1)
  assert.equal(seat.fighter.role, roles.at(-1))
  couch.dress(0, 'swap', 1)
  for (const role of roles) {
    assert.equal(seat.fighter.role, role)
    couch.dress(0, 'part', 1)
    assert.equal(seat.row, 'weapon')
    couch.dress(0, 'swap', -1)
    assert.equal(seat.fighter.weapon, WEAPONS[role].length - 1)
    assert.equal(seat.fighter.role, role)
    couch.dress(0, 'swap', 1)
    assert.equal(seat.fighter.weapon, 0)
    assert.equal(seat.fighter.role, role)
    couch.focus(0, 'class')
    couch.dress(0, 'swap', 1)
  }
  assert.equal(seat.fighter.role, roles[0])
})

test('the class shortcut keeps the variant and style focus local to the seat', () => {
  const profile = structuredClone(data)
  const others = structuredClone(couch.seats.slice(1))
  const [seat] = couch.seats
  couch.focus(0, 'weapon')
  couch.dress(0, 'swap', 1)
  couch.focus(0, 'gear')
  couch.dress(0, 'swap', 1)
  const dressed = { ...seat.fighter }
  assert.equal(dressed.weapon, 1)
  assert.notEqual(dressed.gear, data.gear)
  couch.dress(0, 'class', 1)
  assert.deepEqual([seat.row, seat.style], ['style', 'gear'])
  assert.deepEqual(couch.roster()[0], { ...dressed, role: roles[1], id: 'p1', name: 'P1' })
  assert.deepEqual(couch.seats.slice(1), others)
  assert.deepEqual(data, profile)
})

test('down visits each cosmetic once before returning to class', () => {
  const [seat] = couch.seats
  couch.dress(0, 'part', 1)
  const parts = PARTS.filter((p) => p !== 'weapon')
  const visited = parts.map(() => {
    couch.dress(0, 'part', 1)
    assert.equal(seat.row, 'style')
    return seat.style
  })
  assert.equal(visited[0], 'avatar')
  assert.deepEqual(new Set(visited), new Set(parts))
  couch.dress(0, 'part', 1)
  assert.equal(seat.row, 'class')
})

test('Versus adds a team row above class without changing the loadout', () => {
  couch.mode = 'pvp'
  const [seat] = couch.seats
  const fighter = { ...seat.fighter }
  couch.dress(0, 'part', -1)
  assert.equal(seat.row, 'team')
  couch.dress(0, 'swap', -1)
  assert.equal(seat.crew, tags.length - 1)
  couch.dress(0, 'part', 1)
  assert.equal(seat.row, 'class')
  couch.paint(0, 1)
  assert.equal(seat.row, 'team')
  assert.deepEqual(couch.roster()[0], { ...fighter, id: 'p1', name: 'P1', crew: 1 })
  couch.mode = 'horde'
  assert.equal(seat.row, 'class')
  assert.equal(couch.roster()[0].crew, undefined)
})

test('a seat can wear exactly the cosmetics the profile has earned', () => {
  for (const part of PARTS) {
    if (part === 'weapon') continue
    couch.focus(0, part)
    const owned = Array.from({ length: count(part) }, (_, i) => i).filter((i) => price(part, i) <= data.xp)
    for (const step of [-1, 1]) {
      const worn = owned.map((): number => {
        couch.dress(0, 'swap', step)
        return couch.seats[0].fighter[part]
      })
      assert.deepEqual(new Set(worn), new Set(owned), part)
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

test('browsing keeps the fighter on stage and a new class appears immediately', () => {
  const camera = new PerspectiveCamera(32, 16 / 9, 0.1, 100)
  const heroes: Hero[] = []
  const lineup = new Lineup(new Scene(), new Doorman(), { matches: false }, (hero) => heroes.push(hero))
  const [seat] = couch.seats
  const show = () => {
    lineup.show([{ color: tags[0], seat: { ...seat, part: selectedPart(seat) } }], camera)
    lineup.update(1 / 60, camera, false)
  }
  show()
  couch.focus(0, 'weapon')
  show()
  assert.equal(heroes.length, 1)
  couch.dress(0, 'class', 1)
  show()
  assert.equal(heroes.length, 2)
  assert.equal(heroes[0].root.parent, null)
  assert.ok(heroes[1].root.visible)
  lineup.leave()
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
