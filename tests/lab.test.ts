import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { bossFor, isBoss } from '../src/enemies.ts'
import type { Game, Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { bossWave, clear, cull, jump, spawn, wipe, KINDS } from '../src/lab/sim.ts'
import '../src/lab/bosses.ts'
import type { LabApi } from '../src/lab/index.ts'
import { labEntriesFor } from '../src/lab/registry.ts'
import { KILN } from '../src/systems/bosses/kiln.ts'
import { bossRun } from './bossRun.ts'
import { settleDraft, walkToLift } from './climb.ts'

const player: Player = { id: 'p1', name: 'Kit', skin: 0, role: 'warrior' }
const foes = (game: Game) => game.actors.filter((a) => a.kind !== 'player')

// Clear each wave without a fight and sit out the break, as the tower test does.
function climbTo(game: Game, wave: number) {
  const w = ecs(game)
  while (game.wave < wave) {
    if (game.phase === 'intro') step(game, {}, game.timer)
    while (game.remaining > 0) {
      w.remove(foes(game))
      game.nextSpawn = game.time
      step(game, {}, 1 / 60)
    }
    w.remove(foes(game))
    w.remove([...w.swarm])
    step(game, {}, 1 / 60)
    if (game.phase === 'break') step(game, {}, game.timer + 0.02)
    else if (game.phase === 'draft') {
      settleDraft(game)
      game.cards = []
      walkToLift(game)
    }
  }
}

// The slots the wave start fixes: the boss, or the opener and a first sighting.
// The rest of a pack is rolled from the match generator, which a jump has not
// advanced as far as a climb, so those can differ.
const opening = (game: Game, slots: number) => ({
  layout: game.layout,
  wave: game.wave,
  size: game.remaining + foes(game).length,
  first: foes(game)
    .slice(0, slots)
    .map(({ kind, maxHp, maxArmor }) => ({ kind, maxHp, maxArmor })),
})

test('a lab jump starts the wave a climb reaches, with its boss, sightings and scaling', () => {
  for (const [wave, slots] of [
    [6, 2],
    [10, 1],
  ]) {
    const climbed = createGame('horde', [player], 41)
    climbed.actors[0].invuln = 1e4
    climbTo(climbed, wave)
    const jumped = createGame('horde', [player], 41)
    jump(jumped, wave)
    step(jumped, {}, 1 / 60)
    assert.deepEqual(opening(jumped, slots), opening(climbed, slots))
  }
  const game = createGame('horde', [player], 41)
  step(game, {}, 1 / 60)
  assert.equal(foes(game)[0].kind, 'grunt')
  const other = bossFor(41, 2) === 'overprint' ? 'monolith' : 'overprint'
  jump(game, bossWave(game, other))
  step(game, {}, 1 / 60)
  assert.equal(foes(game)[0].kind, other)
  assert.ok(isBoss(foes(game)[0].kind))
})

test('a lab cull deals credited damage that kills, sets off Wicks and spares bosses on request', () => {
  const game = createGame('horde', [player], 5)
  step(game, {}, game.timer)
  const me = game.actors[0]
  me.invuln = 1e4
  const w = ecs(game)
  w.remove(foes(game))
  game.remaining = 0
  const [boss] = spawn(game, 'monolith', 1, 'center')
  spawn(game, 'wick', 3, 'player')
  spawn(game, 'shellac', 1, 'player')
  assert.ok(boss.brood, 'the boss spawns with its brood')
  assert.ok(foes(game).every((a) => a.maxHp > 0) && foes(game)[4].maxArmor! > 0)
  for (let i = 0; i < 300 && !w.swarm.length; i++) step(game, {}, 1 / 60)
  assert.ok(w.swarm.length > 0, 'the boss released a brood')
  game.events = []
  assert.ok(cull(game, 'minions') >= 4)
  assert.deepEqual(
    foes(game).filter((a) => a.hp > 0),
    [boss],
  )
  assert.ok(w.swarm.every((r) => r.hp <= 0))
  assert.equal(me.kills - (me.swarmKills ?? 0), 4)
  assert.ok(me.swarmKills! > 0 && me.damage > 0)
  assert.ok(game.events.some((e) => e.kind === 'death' && e.target?.startsWith('mob-')))
  assert.ok(
    game.events.some((e) => e.owner === 'p1' && e.spell === 'bb'),
    'a Wick felled by fire blows for its killer',
  )
})

test('a forced clear and a forced wipe end the run through the objectives', () => {
  const won = createGame('horde', [player], 9)
  clear(won)
  step(won, {}, 1 / 60)
  assert.equal(won.phase, 'over')
  assert.equal(won.winner, 'p1')
  assert.ok(won.actors[0].kills > 0)
  const lost = createGame('horde', [player], 9)
  wipe(lost)
  step(lost, {}, 1 / 60)
  assert.equal(lost.phase, 'over')
  assert.equal(lost.winner, null)
  assert.equal(lost.actors[0].deaths, 1)
})

test('boss entries show while their boss lives and act through its own rules', () => {
  const tick = (game: Game) => step(game, {}, 1 / 60)
  const kinds = (game: Game) => game.events.map((e) => e.kind)
  const shown = (game: Game) => labEntriesFor(game).filter((e) => e.group === 'Bosses')
  const run = (game: Game, id: string) =>
    shown(game)
      .find((e) => e.id === id)!
      .run({ act: <T>(fn: (g: Game) => T) => fn(game) } as LabApi, [])
  assert.ok(!KINDS.some((k) => k === 'pylon' || k === 'pod'), 'props are not spawned alone')

  const kiln = bossRun('kiln', [player])
  kiln.actors[0].invuln = 1e4
  assert.deepEqual(
    shown(kiln).map((e) => e.id),
    ['kiln.phase2', 'kiln.whitehot', 'kiln.fire'],
  )
  const furnace = ecs(kiln).gimmicks.kiln[0]
  run(kiln, 'kiln.whitehot')
  assert.ok(furnace.kiln!.heat >= KILN.white && furnace.kiln!.firing === 0)
  run(kiln, 'kiln.fire')
  tick(kiln)
  assert.ok(furnace.kiln!.firing > 0 && kinds(kiln).includes('firing'))
  cull(kiln, 'all')
  tick(kiln)
  assert.equal(shown(kiln).length, 0)

  const dynamo = bossRun('dynamo', [player])
  dynamo.actors[0].invuln = 1e4
  const boss = ecs(dynamo).gimmicks.dynamo[0]
  const first = [...ecs(dynamo).props]
  assert.equal(run(dynamo, 'dynamo.break'), first.length)
  tick(dynamo)
  assert.ok(boss.dynamo!.overload > 0 && kinds(dynamo).includes('overload') && !ecs(dynamo).props.length)
  run(dynamo, 'dynamo.raise')
  tick(dynamo)
  assert.ok(boss.dynamo!.overload === 0 && boss.dynamo!.pylons > 0 && boss.stun === 0)
  assert.ok(ecs(dynamo).props.every((p) => !first.includes(p)))
  // A kill leaves the props to their boss: the minions go, the pylons stay.
  cull(dynamo, 'minions')
  tick(dynamo)
  assert.equal(ecs(dynamo).props.length, boss.dynamo!.pylons)

  const thicket = bossRun('thicket', [player])
  thicket.actors[0].invuln = 1e4
  const garden = ecs(thicket).gimmicks.thicket[0]
  garden.thicket!.next = thicket.time + 1e3
  run(thicket, 'thicket.plant')
  tick(thicket)
  const pods = ecs(thicket).props.length
  assert.ok(pods > 0 && garden.thicket!.pods === pods)
  assert.equal(run(thicket, 'thicket.ripen'), pods)
  tick(thicket)
  assert.equal(kinds(thicket).filter((k) => k === 'bloom').length, pods)
  assert.equal(ecs(thicket).props.length, 0)
})
