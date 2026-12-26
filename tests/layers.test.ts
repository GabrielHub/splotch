import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { contact, radius } from '../src/collision.ts'
import { fracture } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { isBoss } from '../src/enemies.ts'
import { bossWave, jump } from '../src/lab/sim.ts'
import { broken, type Game, type Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { COURTS, meet, type Layer } from '../src/systems/courts.ts'
import { STAGES } from '../src/systems/stages.ts'
import { FLOOR_WAVES, PLACES, placeOf, type Place } from '../src/systems/tower.ts'
import { layout } from '../src/terrain.ts'

const me: Player = { id: 'p1', name: 'Kit', skin: 0, role: 'mage' }
const layered = PLACES.filter((place) => COURTS[place].layers)
const dt = 1 / 60
// A run that has reached one wave of a stage.
function reach(place: Place, wave: number, seed = 5) {
  const game = createGame('horde', [me], seed)
  jump(game, bossWave(game, STAGES[place].boss) - FLOOR_WAVES + wave)
  step(game, {}, dt)
  assert.equal(placeOf(game), place)
  for (const a of game.actors) a.invuln = 1e5
  return game
}
const up = (game: Game, name: string) =>
  layout(game)
    .layered.filter(({ layer }) => layer.name === name)
    .flatMap(({ blocks }) => blocks)
    .filter((b) => !broken(game, b)).length
const run = (game: Game, seconds: number) => {
  for (let t = 0; t < seconds; t += dt) step(game, {}, dt)
}

test('every set stands for its own waves, and only then', () => {
  assert.ok(layered.length > 0)
  for (const place of layered)
    for (let wave = 1; wave <= FLOOR_WAVES; wave++) {
      const game = reach(place, wave)
      for (const { name, waves, act = 1 } of COURTS[place].layers!) {
        const due = wave >= waves[0] && wave <= waves[1] && act === 1
        assert.equal(up(game, name) > 0, due, `${name} on wave ${wave}`)
      }
    }
})

test('a set for the second act comes in when the boss is at half health', () => {
  for (const place of layered)
    for (const { name, act } of COURTS[place].layers!) {
      if (!act) continue
      const game = reach(place, FLOOR_WAVES)
      run(game, game.timer + 0.1)
      const boss = ecs(game).monsters.find((a) => isBoss(a.kind))!
      assert.equal(up(game, name) > 0, act === 1)
      boss.hp = boss.maxHp / 2 - 1
      // Out of the way of whatever is coming up.
      for (const a of game.actors) if (a !== boss) Object.assign(a, { x: 0, z: 3.2 })
      run(game, 0.1)
      assert.equal(up(game, name) > 0, act === 2, name)
    }
})

test('a boss that heals keeps the second half of its court, and nothing broken comes back', () => {
  for (const place of layered)
    for (const { name, act } of COURTS[place].layers!) {
      if (act !== 2) continue
      const game = reach(place, FLOOR_WAVES)
      run(game, game.timer + 0.1)
      const boss = ecs(game).monsters.find((a) => isBoss(a.kind))!
      const health = (share: number) => {
        boss.hp = boss.maxHp * share
        for (const a of game.actors) if (a !== boss) Object.assign(a, { x: 0, z: 3.2 })
        run(game, 0.1)
      }
      health(0.45)
      health(0.7)
      const standing = up(game, name)
      assert.ok(standing > 0, name)
      const { blocks } = layout(game).layered.find(({ layer }) => layer.name === name)!
      fracture(game, blocks[0], 'p1', 'x', blocks[0].hp, 0, 1)
      const left = up(game, name)
      assert.ok(left < standing)
      health(0.4)
      health(0.7)
      health(0.4)
      assert.equal(up(game, name), left)
    }
})

test('a set changes from one wave to the next, and what somebody broke stays broken', () => {
  const place = layered.find((p) => COURTS[p].layers!.some((l) => l.waves[1] === 2))!
  const [leaving, coming] = COURTS[place].layers!
  const game = reach(place, 2)
  const [first] = layout(game).layered[0].blocks
  assert.ok(up(game, leaving.name) > 1)
  fracture(game, first, 'p1', 'x', first.hp, 0, 1)
  run(game, 0.2)
  assert.ok(broken(game, first), 'it is not printed again')
  jump(game, game.wave + 1)
  run(game, 0.2)
  assert.equal(up(game, leaving.name), 0)
  assert.ok(up(game, coming.name) > 0)
  const next = layout(game).layered[1].blocks.find((b) => !broken(game, b))!
  fracture(game, next, 'p1', 'x', next.hp, 0, 1)
  run(game, 0.5)
  assert.ok(broken(game, next))
  // The room sends the damage and nothing else, so a client sees the same ones.
  const copy: Game = JSON.parse(JSON.stringify(game))
  assert.equal(up(copy, coming.name), up(game, coming.name))
})

test('a piece never comes up through somebody', () => {
  const place = layered.find((p) => COURTS[p].layers!.some((l) => l.waves[1] === 2))!
  const game = reach(place, 2)
  const spot = layout(game).layered[1].blocks[0]
  const fighter = ecs(game).fighter('p1')!
  Object.assign(fighter, { x: spot.x, z: spot.z })
  const hold = () => Object.assign(fighter, { x: spot.x, z: spot.z, vx: 0, vz: 0 })
  jump(game, game.wave + 1)
  for (let i = 0; i < 40; i++) {
    hold()
    step(game, {}, dt)
    assert.ok(broken(game, spot))
  }
  Object.assign(fighter, { x: 0, z: 0 })
  run(game, 0.1)
  assert.ok(!broken(game, spot))
  assert.ok(!ecs(game).bodies.some((a) => contact(a, radius(a), spot)))
})

test('sets that never meet may share ground, and those that do keep a way between them', () => {
  const set = (waves: Layer['waves'], act?: 1 | 2): Layer => ({ name: '', waves, act, count: 1 })
  assert.ok(!meet(set([1, 2]), set([3, 5])) && meet(set([1, 3]), set([3, 5])))
  assert.ok(!meet(set([5, 5], 1), set([5, 5], 2)) && meet(set([5, 5]), set([5, 5], 2)))
  let shared = 0
  for (const place of layered)
    for (let seed = 0; seed < 60; seed++) {
      const game = createGame('pvp', [me, { ...me, id: 'p2' }], seed * 7919, 'normal', place)
      const { layered: sets, covers } = layout(game)
      assert.ok(
        sets.every(({ layer, blocks }) => blocks.length >= Math.max(1, layer.count - 1)),
        place + ' ' + seed,
      )
      for (const { layer, blocks } of sets)
        for (const b of blocks)
          for (const o of covers) {
            if (o === b || o.gate !== undefined) continue
            const other = sets.find((s) => s.blocks.includes(o))?.layer
            const close = Math.hypot(o.x - b.x, o.z - b.z) < 1.9 + Math.min(b.d, o.d)
            if (other && !meet(layer, other)) shared += Number(close)
            else assert.ok(!close, `${place}, seed ${seed}`)
          }
      // Rivals get the first wave's court, for the whole round.
      for (const { layer } of sets) assert.equal(up(game, layer.name) > 0, layer.waves[0] === 1)
    }
  assert.ok(shared > 0)
})
