import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { isBoss } from '../src/enemies.ts'
import type { Game, Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { bossWave, clear, cull, jump, spawn, wipe, KINDS } from '../src/lab/sim.ts'
import '../src/lab/bosses.ts'
import type { LabApi } from '../src/lab/index.ts'
import { labEntriesFor } from '../src/lab/registry.ts'
import { BEACHED } from '../src/systems/bosses/undertow.ts'
import { HELLBOX } from '../src/systems/bosses/hellbox.ts'
import { bossRun } from './bossRun.ts'
import { settleDraft, walkToLift, watchFall } from './climb.ts'
import { isBossWave } from '../src/systems/tower.ts'
import { STAGES } from '../src/systems/stages.ts'
import { placeOf } from '../src/systems/tower.ts'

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
    if (isBossWave(game.wave) && game.phase === 'playing') watchFall(game)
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
  assert.equal(foes(game)[0].kind, STAGES[placeOf(game)!].lead)
  const other = 'hellbox'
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
  watchFall(won)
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
  assert.ok(!KINDS.some((k) => k === 'coil' || k === 'pod'), 'props are not spawned alone')

  const hellbox = bossRun('hellbox', [player])
  hellbox.actors[0].invuln = 1e4
  assert.deepEqual(
    shown(hellbox).map((e) => e.id),
    ['hellbox.phase2', 'hellbox.heat', 'hellbox.leap'],
  )
  const crate = ecs(hellbox).gimmick('hellbox')[0]
  run(hellbox, 'hellbox.heat')
  run(hellbox, 'hellbox.leap')
  tick(hellbox)
  assert.ok(crate.hellbox.heat >= HELLBOX.hot && crate.hellbox.leap > 0)
  cull(hellbox, 'all')
  tick(hellbox)
  assert.equal(shown(hellbox).length, 0)

  const undertow = bossRun('undertow', [player])
  undertow.actors[0].invuln = 1e4
  const eel = ecs(undertow).gimmick('undertow')[0]
  const length = ecs(undertow).props.length
  run(undertow, 'undertow.shed')
  tick(undertow)
  assert.ok(eel.undertow.coils === length - 1 && kinds(undertow).includes('shed'))
  assert.equal(run(undertow, 'undertow.beach'), length - 1)
  tick(undertow)
  assert.ok(eel.undertow.state === BEACHED && eel.exposed! > 0)

  const maker = bossRun('maker', [player])
  maker.actors[0].invuln = 1e4
  const hands = ecs(maker).props.length
  assert.equal(run(maker, 'maker.drop'), hands)
  run(maker, 'maker.lean')
  tick(maker)
  assert.ok(ecs(maker).gimmick('maker')[0].maker.lean > 0)
  // A kill leaves the props to their boss: the minions go, the hands stay.
  cull(maker, 'minions')
  tick(maker)
  assert.equal(ecs(maker).props.length, hands)

  const hush = bossRun('hush', [player])
  hush.actors[0].invuln = 1e4
  const singer = ecs(hush).gimmick('hush')[0]
  run(hush, 'hush.hang')
  tick(hush)
  assert.equal(ecs(hush).props.length, 3)
  run(hush, 'hush.chord')
  tick(hush)
  assert.ok(singer.exposed! > 0 && ecs(hush).props.length === 0)

  const thicket = bossRun('thicket', [player])
  thicket.actors[0].invuln = 1e4
  const garden = ecs(thicket).gimmick('thicket')[0]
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
