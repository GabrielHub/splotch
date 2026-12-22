import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { openings } from '../src/alchemy.ts'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { idle, type Element, type Game } from '../src/model.ts'
import { spawnFoe } from '../src/systems/match.ts'
import { createGame, step } from '../src/sim.ts'

// A Mage facing north in the open centre of a Horde court, with the spawner parked.
function court(...spots: [x: number, z: number][]) {
  const game = createGame('horde', [{ id: 'p', name: 'p', role: 'mage', skin: 0 }])
  step(game, {}, game.timer)
  const world = ecs(game)
  world.remove(game.actors.slice(1))
  game.nextSpawn = 1e3
  const [me] = game.actors
  Object.assign(me, { x: 0, z: 4, dx: 0, dz: -1, invuln: 0 })
  const foes = spots.map(([x, z]) => {
    const foe = spawnFoe(game, 'grunt', { x, z }, 99)
    foe.hp = foe.maxHp = 400
    foe.stun = 5
    foe.invuln = 0
    return foe
  })
  return { game, me, foes }
}
function hold(game: Game, press: Element[], seconds: number) {
  const casts: string[] = []
  for (let t = 0; t < seconds; t += 1 / 60) {
    step(game, { p: { ...idle(), light: true, az: -1, press: t ? [] : press } }, 1 / 60)
    casts.push(...game.events.map((e) => e.kind))
  }
  return casts
}

test('a held stream shoves until it is released or the mana runs out, as one cast', () => {
  const { game, me, foes } = court([0, 0])
  const kinds = hold(game, ['x'], 1)
  assert.equal(kinds.filter((k) => k === 'cast').length, 1)
  assert.ok(kinds.filter((k) => k === 'wash').length > 4)
  assert.ok(foes[0].z < -1.5 && foes[0].slow > 0)
  assert.equal(me.attack, 'light')
  hold(game, [], 6)
  assert.equal(me.attack, null)
  assert.equal(me.casts, 1, 'an empty stream does not turn into another spell while held')
  step(game, {}, 1)
  assert.ok(me.mana > 90)
})

test('a new color cuts a stream short, and fire then steams what the water soaked', () => {
  const { game, me, foes } = court([0, 1])
  hold(game, ['x'], 0.4)
  assert.equal(foes[0].mark, 'water')
  assert.deepEqual(Object.values(openings(game, foes[0], undefined)).sort(), ['xa', 'xb', 'xy'])
  Object.assign(foes[0], { x: 0, z: 1, vx: 0, vz: 0 })
  hold(game, ['b'], 0.3)
  assert.deepEqual(me.queue, ['b'])
  step(game, { p: { ...idle(), az: -1 } }, 1 / 60)
  assert.ok(game.events.some((e) => e.kind === 'reaction' && e.spell === 'xb'))
})

test('a lash catches only the first body and pulls it in, while a cone reaches everything close', () => {
  for (const spell of ['a', 'b'] as const) {
    const { game, foes } = court([0, 1], [0.8, -0.5])
    hold(game, [spell], 0.2)
    step(game, { p: { ...idle(), az: -1 } }, 1 / 60)
    assert.deepEqual(
      foes.map((f) => f.hp < f.maxHp),
      [true, spell === 'b'],
    )
    if (spell === 'a') assert.ok(foes[0].root > 0 && foes[0].vz > 0)
    else assert.ok(foes.every((f) => f.burn > 0 && f.stun > 0))
  }
})

test('a knockout carries the throw of the body, which is gone by the next tick', () => {
  const { game, me, foes } = court([0, 0])
  foes[0].vx = 12
  foes[0].vz = 0
  game.events = []
  hurt(game, me.id, foes[0], 999, 'b', 0, -1)
  const death = game.events.find((e) => e.kind === 'death')!
  assert.deepEqual([death.dx, death.dz, death.value], [1, 0, 12])
})
