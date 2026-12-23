import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { BOSSES, bossFor, isBoss } from '../src/enemies.ts'
import { bossWave, cull, jump } from '../src/lab/sim.ts'
import type { Game, Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { Director, slowed } from '../src/stagecraft/director.ts'
import { CUES } from '../src/stagecraft/cues.ts'
import { bossFall, ENTRANCE, floorOf, RUN_WAVES } from '../src/systems/tower.ts'

const roster: Player[] = [{ id: 'p', name: 'Kit', skin: 0, role: 'mage' }]
const tick = 1 / 60
function arrive(kind: (typeof BOSSES)[number]) {
  const game = createGame('horde', roster, 7)
  jump(game, bossWave(kind))
  step(game, {}, tick)
  assert.equal(game.phase, 'intro')
  assert.equal(bossFor(floorOf(game.wave)), kind)
  return game
}
const numbers = (o: object): number[] =>
  Object.values(o).flatMap((v) =>
    typeof v === 'number' ? [v] : v && typeof v === 'object' ? numbers(v) : [],
  )
function sound(d: Director, game: Game) {
  const { stage } = d
  assert.ok(
    numbers([stage.body, stage.rig, stage.eye, stage.look, stage.court, stage.dark]).every(Number.isFinite),
  )
  assert.ok(stage.eye.y > 0.5, 'the camera stays above the floor')
  for (const a of game.actors) {
    const placed = d.place(a.id)
    if (placed) assert.ok(numbers(placed.body).every(Number.isFinite), a.kind)
  }
}

for (const kind of BOSSES)
  test(`${kind} makes an entrance that ends where the fight begins, and a death that ends in time`, () => {
    const game = arrive(kind)
    const boss = game.actors.find((a) => isBoss(a.kind))!
    const d = new Director()
    let heard = 0
    while (game.phase === 'intro') {
      d.update(tick, game, false, false)
      sound(d, game)
      heard += d.beats.length
      if (game.timer <= tick * 1.5) {
        // The camera is back over the court, and nothing jumps as the fight starts.
        assert.ok(d.stage.court > 0.98)
        for (const a of game.actors) {
          const at = d.place(a.id)?.body
          if (!at) continue
          assert.ok(at.shown, a.kind)
          assert.ok(Math.hypot(at.x - a.x, at.y - a.y, at.z - a.z) < 0.3, a.kind + ' is out of place')
          assert.ok(Math.abs(at.pitch) + Math.abs(at.roll) < 0.08, a.kind + ' is tilted')
          assert.ok(Math.abs(at.tall - 1) + Math.abs(at.wide - 1) < 0.05, a.kind + ' is stretched')
        }
      }
      step(game, {}, tick)
    }
    assert.equal(heard, CUES[kind].enter.length)

    d.update(tick, game, false, false)
    assert.equal(d.act, undefined)
    // Struck in the middle of a leap.
    if (kind === 'hellbox') boss.y = 6
    cull(game)
    step(game, {}, tick)
    assert.ok(
      !game.actors.some((a) => a.kind !== 'player' && !a.prop && a.hp > 0),
      'its escorts fall with it',
    )
    assert.equal(game.swarm.length, 0)
    let fell = 0
    heard = 0
    while (game.phase === 'playing') {
      if (d.update(tick, game, false, false)) fell++
      if (d.act) sound(d, game)
      if (kind === 'hellbox' && d.stage.t > 0.2 && d.act)
        assert.ok(d.stage.body.y < 0.5, 'it comes down first')
      heard += d.beats.length
      assert.ok(d.holds(boss.id))
      if (game.timer && game.timer < 0.1) {
        assert.ok(d.stage.court > 0.95, 'the camera is back before the cards')
        assert.ok(!d.place(boss.id)?.body.shown, 'nothing is left of it')
      }
      step(game, {}, tick)
    }
    assert.equal(fell, 1)
    assert.equal(heard, CUES[kind].leave.length)
    d.update(tick, game, false, false)
    assert.ok(!d.cinema)
  })

test('every beat fits inside its act', () => {
  for (const kind of BOSSES) {
    const fall = slowed(bossFall(kind === 'maker' ? RUN_WAVES : 5))
    for (const { at } of CUES[kind].enter) assert.ok(at < ENTRANCE)
    for (const { at } of CUES[kind].leave) assert.ok(at < fall)
  }
})

test('reduced motion holds one picture of the boss, cuts to the court and stages no death', () => {
  const game = arrive('monolith')
  const d = new Director()
  d.update(tick, game, true, false)
  const { x, y, z } = d.stage.eye
  assert.equal(d.stage.court, 0)
  step(game, {}, 3)
  d.update(tick, game, true, false)
  assert.deepEqual([d.stage.eye.x, d.stage.eye.y, d.stage.eye.z], [x, y, z])
  assert.equal(d.stage.dark + d.stage.bugs.length, 0)
  game.timer = 0.5
  d.update(tick, game, true, false)
  assert.equal(d.stage.court, 1)
  game.timer = 0
  step(game, {}, tick)
  d.update(tick, game, true, false)
  cull(game)
  step(game, {}, tick)
  d.update(tick, game, true, false)
  assert.equal(d.act, undefined)
})

test('a late snapshot never sends an online entrance backwards', () => {
  const game = arrive('hellbox')
  const d = new Director()
  let last = -1
  for (let i = 0; i < 90; i++) {
    // The room speaks up every third frame.
    if (i % 3 === 0) step(game, {}, 3 * tick)
    d.update(tick, game, false, true)
    assert.ok(d.stage.t >= last)
    last = d.stage.t
  }
  assert.ok(Math.abs(last - (ENTRANCE - game.timer)) < 0.06)
})
