import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { BOSSES, enemies, enemyHp, isBoss, type EnemyKind } from '../src/enemies.ts'
import type { Game, Player } from '../src/model.ts'
import { jump, stageWave } from '../src/lab/sim.ts'
import { createBossPractice, createGame, step } from '../src/sim.ts'
import { STAGES } from '../src/systems/stages.ts'
import { settleDraft, walkToLift, watchFall } from './climb.ts'
import {
  FLOORS,
  FLOOR_WAVES,
  RUN_WAVES,
  CROWN,
  FEET,
  PLACES,
  climb as mix,
  floorOf,
  placeOf,
  isBossWave,
  turnsTo,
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
  if (isBossWave(game.wave)) watchFall(game)
  if (game.phase === 'break') step(game, {}, game.timer + 0.02)
  else if (game.phase === 'draft') {
    settleDraft(game)
    // The tower alone is under test here.
    game.cards = []
    walkToLift(game)
  }
  // On the top floor the page turns instead, and nobody has to walk anywhere.
  if (game.phase === 'ascend') step(game, {}, game.timer + 0.02)
  return sent
}

test('a run is seven floors of five waves and the fifth wave of each floor is the boss', () => {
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

test('each run climbs its own mix, opening gently and ending at the press', () => {
  const orders = new Set<string>(),
    first = new Set<string>(),
    seen = new Map<string, Set<number>>()
  for (let seed = 0; seed < 400; seed++) {
    const places = mix(seed * 7919)
    assert.equal(places.length, FLOORS)
    assert.equal(new Set(places).size, FLOORS, 'no stage twice')
    assert.equal(places.at(-1), CROWN[0])
    orders.add(places.join())
    first.add(places[0])
    places.forEach((place, i) => seen.set(place, (seen.get(place) ?? new Set()).add(i)))
  }
  // Two orders of each pair, until more stages join.
  assert.ok(orders.size >= 8)
  assert.deepEqual([...first].toSorted(), FEET.toSorted())
  // Every stage gets its turn, on both floors of its group. The crown has one
  // floor, and a low stage that can't open a run only ever takes the second.
  for (const place of PLACES) {
    if (CROWN.includes(place) && place !== CROWN[0]) {
      assert.ok(!seen.has(place), place + ' is only a page of the top floor')
      continue
    }
    const floors = seen.get(place)!
    const low = floors.has(1) && !FEET.includes(place)
    assert.equal(floors.size, place === CROWN[0] || low ? 1 : 2, place)
  }
  assert.deepEqual(mix(77), mix(77))
})

test('a boss is as tough as its floor, whichever boss it is', () => {
  for (const kind of BOSSES) {
    const hp = [5, 10, 15, 30].map((wave) => enemyHp(kind, wave, 1))
    assert.ok(hp[0] < hp[1] && hp[1] < hp[2] && hp[2] <= hp[3], kind)
    assert.ok(hp[0] > 1200 && hp[0] < 1700, kind)
  }
})

test('bosses guard the fifth wave of every floor, one to a stage, and clearing the last wins', () => {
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
      assert.equal(first.kind, STAGES[placeOf(game)!].boss)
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
      // The top floor never rests, so turning a page gives back more.
      else if (turnsTo(wave + 1)) assert.ok(healed > 0.35 && healed < 0.45)
      else assert.ok(healed > 0.2 && healed < 0.3)
    }
  }
  assert.equal(game.phase, 'over')
  assert.equal(game.winner, me.id)
  assert.equal(game.wave, RUN_WAVES)
  assert.equal(new Set(bosses).size, FLOORS)
  assert.equal(bosses.at(-1), 'maker')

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

test('every stage sends only its own residents, debuts each on its wave and keeps its own boss', () => {
  const below = PLACES.filter((place) => !CROWN.includes(place))
  assert.deepEqual([...below.map((place) => STAGES[place].boss), 'maker'].toSorted(), BOSSES.toSorted())
  for (const place of below) {
    const game = createGame('horde', [player, { ...player, id: 'q' }], 3, 'hard')
    for (const a of game.actors) a.invuln = 1e4
    const first = stageWave(game, place)
    if (first !== game.wave) {
      jump(game, first)
      step(game, {}, 1 / 60)
    }
    const stage = STAGES[place]
    const debuts = new Map<string, number>()
    for (let at = 1; at <= FLOOR_WAVES; at++) {
      assert.deepEqual([placeOf(game), waveInFloor(game.wave)], [place, at])
      for (const kind of climb(game)) if (!debuts.has(kind)) debuts.set(kind, at)
    }
    const parts = (kind: string) => 'prop' in enemies[kind as EnemyKind] || kind === 'roach'
    const own = [stage.lead, stage.boss, ...stage.residents.map((r) => r.kind)] as string[]
    for (const kind of debuts.keys()) assert.ok(own.includes(kind) || parts(kind), kind)
    for (const r of stage.residents) assert.equal(debuts.get(r.kind), r.from, r.kind)
    assert.equal(debuts.get(stage.boss), FLOOR_WAVES)
  }
})

test('the top floor lays a new page for each wave, and each sends its own residents', () => {
  const game = createGame('horde', [player, { ...player, id: 'q' }], 3, 'hard')
  for (const a of game.actors) a.invuln = 1e4
  jump(game, stageWave(game, CROWN[0]))
  step(game, {}, 1 / 60)
  let layout = -1
  for (const place of CROWN) {
    assert.equal(placeOf(game), place)
    assert.notEqual(game.layout, layout)
    layout = game.layout
    const stage = STAGES[place]
    const own = [stage.lead, stage.boss, ...stage.residents.map((r) => r.kind)] as string[]
    for (const kind of climb(game))
      assert.ok(own.includes(kind) || 'prop' in enemies[kind as EnemyKind], place + ': ' + kind)
  }
  assert.equal(game.phase, 'over')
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
