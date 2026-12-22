import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { BOSSES, bossFor, enemies, isBoss, type EnemyKind } from '../src/enemies.ts'
import type { Game, Player } from '../src/model.ts'
import { createBossPractice, createGame, step } from '../src/sim.ts'
import { settleDraft, walkToLift } from './climb.ts'
import {
  FLOORS,
  FLOOR_WAVES,
  RUN_WAVES,
  deal,
  floorOf,
  isBossWave,
  waveInFloor,
} from '../src/systems/tower.ts'

const player: Player = { id: 'p', name: 'Kit', skin: 0, role: 'warrior' }

// Spawn the rest of the current wave without a fight, then clear it and
// sit out the break. Returns every kind the wave sent, in spawn order.
function climb(game: Game) {
  const w = ecs(game)
  if (game.phase === 'intro') step(game, {}, game.timer)
  const sent = game.actors.filter((a) => a.kind !== 'player').map((a) => a.kind)
  while (game.remaining > 0) {
    w.remove(game.actors.filter((a) => a.kind !== 'player'))
    game.nextSpawn = game.time
    step(game, {}, 1 / 60)
    for (const a of game.actors) if (a.kind !== 'player') sent.push(a.kind)
  }
  w.remove(game.actors.filter((a) => a.kind !== 'player'))
  w.remove([...w.swarm])
  step(game, {}, 1 / 60)
  if (game.phase === 'break') step(game, {}, game.timer + 0.02)
  else if (game.phase === 'draft') {
    settleDraft(game)
    // The tower alone is under test here.
    game.cards = []
    walkToLift(game)
  }
  return sent
}

test('a run is five floors of five waves and the fifth wave of each floor is the boss', () => {
  assert.equal(RUN_WAVES, FLOORS * FLOOR_WAVES)
  const waves = Array.from({ length: RUN_WAVES }, (_, i) => i + 1)
  assert.deepEqual(
    waves.filter(isBossWave),
    waves.filter((wave) => wave % 5 === 0),
  )
  assert.deepEqual(waves.slice(4, 7).map(floorOf), [1, 2, 2])
  assert.deepEqual(waves.slice(3, 7).map(waveInFloor), [4, 5, 1, 2])
  assert.equal(floorOf(RUN_WAVES), FLOORS)
})

test('bosses guard waves 5, 10, 15, 20 and 25 only, chosen by the run seed, and clearing 25 wins', () => {
  const game = createGame('horde', [player], 7)
  const me = game.actors[0]
  me.invuln = 1e4
  const bosses: EnemyKind[] = []
  let clone: Game | undefined
  for (let wave = 1; wave <= RUN_WAVES; wave++) {
    assert.equal(game.wave, wave)
    const [first] = game.actors.filter((a) => a.kind !== 'player')
    assert.equal(isBoss(first.kind), isBossWave(wave))
    if (isBoss(first.kind)) {
      bosses.push(first.kind)
      assert.equal(first.kind, bossFor(7, floorOf(wave)))
      assert.ok(game.actors.filter((a) => isBoss(a.kind)).length === 1 && game.remaining > 0)
    }
    if (wave === 3) clone = structuredClone(game)
    me.hp = 1
    const sent = climb(game)
    assert.ok(sent.filter((kind) => isBoss(kind)).length === (isBossWave(wave) ? 1 : 0))
    if (wave < RUN_WAVES) {
      // The landing after a boss heals more than an ordinary break.
      const healed = (me.hp - 1) / me.maxHp
      if (isBossWave(wave)) assert.ok(healed > 0.5)
      else assert.ok(healed > 0.2 && healed < 0.3)
    }
  }
  assert.equal(game.phase, 'over')
  assert.equal(game.winner, me.id)
  assert.equal(game.wave, RUN_WAVES)
  // Five floors meet all five guardians, and the first is an opener.
  assert.ok('opener' in enemies[bosses[0]])
  assert.deepEqual(bosses.toSorted(), BOSSES.toSorted())

  // A clone taken mid-run keeps the same guardians even after its
  // generator has drawn differently.
  clone!.actors[0].invuln = 1e4
  for (let i = 0; i < 7; i++) {
    clone!.seed++
    climb(clone!)
  }
  assert.equal(clone!.wave, 10)
  assert.equal(clone!.actors.find((a) => isBoss(a.kind))?.kind, bosses[1])
})

test('the boss order is a pure function of the seed that exhausts the roster before repeating', () => {
  for (const seed of [1, 7, 42, 2 ** 31 + 5]) {
    const order = Array.from({ length: FLOORS }, (_, i) => bossFor(seed, i + 1))
    assert.deepEqual(
      order,
      Array.from({ length: FLOORS }, (_, i) => bossFor(seed, i + 1)),
    )
    assert.ok('opener' in enemies[order[0]])
    assert.deepEqual(order.toSorted(), BOSSES.toSorted())
  }
  // Only Monolith and Overprint open a run. The three gimmick bosses wait for a later floor.
  assert.deepEqual(
    BOSSES.filter((kind) => 'opener' in enemies[kind]),
    ['monolith', 'overprint'],
  )
  assert.deepEqual(BOSSES.slice(2), ['kiln', 'dynamo', 'thicket'])
  // A longer roster shows the shuffle itself: every lap is a permutation that
  // starts with an opener on the first lap and never doubles up at a seam.
  const roster = ['a', 'b', 'c', 'd', 'e']
  const firsts = new Set<string>()
  for (let seed = 0; seed < 40; seed++) {
    const run = Array.from({ length: 15 }, (_, n) => deal(seed, n, roster, (t) => t !== 'a'))
    for (let lap = 0; lap < 3; lap++) assert.deepEqual(run.slice(lap * 5, lap * 5 + 5).toSorted(), roster)
    assert.notEqual(run[0], 'a')
    assert.ok(run.every((t, i) => i === 0 || t !== run[i - 1]))
    firsts.add(run.join(''))
  }
  assert.ok(firsts.size > 30)
})

test('each newcomer is first sighted on its stated wave', () => {
  const game = createGame('horde', [player, { ...player, id: 'q' }], 3, 'hard')
  for (const a of game.actors) a.invuln = 1e4
  const debut = new Map<string, number>()
  for (let wave = 1; wave <= 11; wave++) {
    for (const kind of climb(game)) if (!debut.has(kind)) debut.set(kind, wave)
  }
  const stated = { grunt: 1, pouncer: 1, arcwing: 2, sower: 3, brute: 4, wick: 6, binder: 7, shellac: 11 }
  for (const [kind, wave] of Object.entries(stated)) assert.equal(debut.get(kind), wave, kind)
})

test('swarm practice is still a lone Monolith with its brood', () => {
  const game = createBossPractice(player, 42, 'hard')
  assert.deepEqual(
    game.actors.map((a) => a.kind),
    ['player', 'monolith'],
  )
  assert.equal(ecs(game).spawners[0], game.actors[1])
  assert.equal(game.remaining, 0)
  assert.equal(game.difficulty, 'hard')
})
