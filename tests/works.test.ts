import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { loadSpell } from './finishers.ts'
import { cast } from '../src/combat.ts'
import { distance } from '../src/collision.ts'
import { ecs } from '../src/ecs/world.ts'
import { RECIPES, type Game, type GameEvent, type Role, type Spell } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { spawnFoe } from '../src/systems/match.ts'
import { WORKS } from '../src/works.ts'

type Spot = readonly [x: number, z: number]
function release(spell: Spell, spots: readonly Spot[], role: Role = 'mage') {
  const game = createGame('horde', [
    { id: 'p', name: 'p', role, skin: 0 },
    { id: 'q', name: 'q', role: 'warrior', skin: 0 },
  ])
  step(game, {}, game.timer)
  ecs(game).remove(game.actors.slice(2))
  game.nextSpawn = 1e3
  const [me, ally] = game.actors
  Object.assign(me, { x: 0, z: 5, dx: 0, dz: -1, invuln: 0, hp: 60 })
  Object.assign(ally, { x: 0.5, z: 6.5, invuln: 0, hp: 60 })
  const foes = spots.map(([x, z]) => {
    const foe = spawnFoe(game, 'grunt', { x, z }, 99)
    Object.assign(foe, { hp: 5000, maxHp: 5000, invuln: 0, stun: 30 })
    return foe
  })
  loadSpell(game, me, spell)
  Object.assign(me, { charge: 1, mana: 100, range: 5, attack: 'heavy' })
  cast(game, me, 'heavy')
  return { game, me, ally, foes }
}
function run(game: Game, seconds: number, each?: () => void) {
  const events: GameEvent[] = []
  const end = game.time + seconds
  while (game.phase !== 'over' && game.time < end - 1e-9) {
    step(game, {}, 1 / 60)
    events.push(...game.events)
    game.events = []
    each?.()
  }
  return events
}
const harmed = (events: GameEvent[], id: string) => events.filter((e) => e.kind === 'hit' && e.target === id)

test('every big mix plays its own script, ends, and only full explosions can hurt the team', () => {
  const scripts = new Set<string>()
  for (const spell of Object.keys(RECIPES) as Spell[]) {
    const { summon, dud } = RECIPES[spell]
    if (!summon || dud || !WORKS[spell]) continue
    scripts.add(JSON.stringify(WORKS[spell]))
    const { game, ally, foes } = release(spell, [
      [0, 0],
      [1.4, 1.2],
      [-1.5, 2.6],
    ])
    const events = run(game, game.hazards[0].duration + 0.2)
    assert.equal(game.hazards.length, 0, spell)
    assert.ok(
      foes.some((f) => f.hp < f.maxHp),
      spell,
    )
    if (!WORKS[spell].blows.some((b) => b.loud)) assert.equal(harmed(events, ally.id).length, 0, spell)
  }
  assert.equal(scripts.size, Object.keys(WORKS).length)
})

test('water carries, a net gathers and vines reel the catch back to the caster', () => {
  const tsunami = release('xxx', [[0, 2]])
  run(tsunami.game, 1.8)
  assert.ok(tsunami.foes[0].z < -3)

  const net = release('yyaa', [
    [2.6, 0],
    [-2.6, 0],
  ])
  const gap = distance(net.foes[0], net.foes[1])
  run(net.game, 2)
  assert.ok(distance(net.foes[0], net.foes[1]) < gap / 2)

  const vines = release('yaaa', [[0, -1]])
  const far = distance(vines.foes[0], vines.me)
  run(vines.game, 1.6)
  assert.ok(distance(vines.foes[0], vines.me) < far / 2)
})

test('a seed waits for a foe, and only the one stepped on goes off', () => {
  const { game, foes } = release('bba', [[0, -8]])
  run(game, 3)
  assert.equal(game.hazards.length, 5)
  assert.equal(foes[0].hp, foes[0].maxHp)
  const [seed] = game.hazards
  Object.assign(foes[0], { x: seed.x, z: seed.z, vx: 0, vz: 0 })
  run(game, 0.3)
  assert.equal(game.hazards.length, 4)
  assert.ok(foes[0].hp < foes[0].maxHp)
})

test('a healing cloud follows its caster, and dies with them', () => {
  const { game, me, ally } = release('xxa', [[0, -8]])
  run(game, 0.5)
  const before = me.hp
  assert.ok(before > 60 && ally.hp > 60)
  Object.assign(me, { x: -6, z: 5 })
  const left = ally.hp
  run(game, 1.5)
  assert.ok(me.hp > before)
  assert.equal(ally.hp, left)
  me.hp = 0
  step(game, {}, 1 / 60)
  assert.equal(game.hazards.length, 0)
})

test('a leaping bolt visits each foe in turn and stops when nobody is near', () => {
  const { game, foes } = release('xyyy', [
    [0, 0],
    [0, -3],
    [0, -6],
  ])
  const events = run(game, 1.6)
  const order = [...new Set(events.filter((e) => e.kind === 'hit').map((e) => e.target))]
  assert.deepEqual(
    order,
    foes.map((f) => f.id),
  )
})

test('a flooded lane carries the spark that follows it into a Storm', () => {
  const { game, foes } = release('xxy', [
    [0, 2.6],
    [0, 0.4],
  ])
  const events = run(game, 1.6)
  assert.ok(events.some((e) => e.kind === 'reaction' && e.spell === 'xy'))
  assert.ok(foes.every((f) => f.hp < f.maxHp))
})

test('a whirlpool turns foes around it, draws them in and then throws them up', () => {
  const { game, foes } = release('xxxx', [
    [3.4, 0],
    [-3.4, 0],
  ])
  let turned = 0
  run(game, 2.2, () => (turned = Math.max(turned, Math.abs(foes[0].z))))
  assert.ok(turned > 0.8)
  for (const f of foes) assert.ok(distance(f, { x: 0, z: 0 }) < 2.6)
  let top = 0
  run(game, 1.8, () => (top = Math.max(top, foes[0].y)))
  assert.ok(top > 1)
})

test('a whirlwind walks across the crowd and catches foes on both sides at different times', () => {
  const { game, foes } = release('yyy', [
    [2.8, 0],
    [-2.8, 0],
  ])
  const caught: number[] = []
  let time = 0
  run(game, 4, () => {
    time += 1 / 60
    foes.forEach((f, i) => f.hp < f.maxHp && (caught[i] ??= time))
  })
  assert.ok(caught[0] && caught[1] && Math.abs(caught[0] - caught[1]) > 0.5)
})

test('three eels fan out, wet the foes in their way and set off a Storm', () => {
  const { game, foes } = release('xxxy', [
    [0, 1],
    [-2.4, -0.5],
    [2.4, -0.5],
  ])
  const events = run(game, 2.4)
  assert.ok(foes.every((f) => f.hp < f.maxHp))
  assert.ok(events.some((e) => e.kind === 'reaction' && e.spell === 'xy'))
})

test('Supernova outdamages direct three-slot spells on a tight pack', () => {
  const pack = Array.from({ length: 12 }, (_, i): Spot => {
    const d = 2.2 * Math.sqrt((i + 0.3) / 12)
    return [d * Math.cos(i * 2.4), d * Math.sin(i * 2.4)]
  })
  const total = (spell: Spell) => {
    const { game, foes } = release(spell, pack)
    run(game, 6)
    return foes.reduce((sum, f) => sum + f.maxHp - f.hp, 0)
  }
  const best = total('xbya')
  for (const spell of Object.keys(WORKS) as Spell[])
    if (spell.length === 3) assert.ok(total(spell) < best, spell)
})
