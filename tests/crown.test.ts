import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { hurt } from '../src/combat.ts'
import { broken, idle, type Game, type Hazard, type Input, type Player } from '../src/model.ts'
import { asBoss, cull, jump, stageWave } from '../src/lab/sim.ts'
import { createGame, step } from '../src/sim.ts'
import { colored, IN_PERSON, MAKER, TAKES } from '../src/systems/bosses/maker.ts'
import {
  BLANKED,
  fading,
  hole,
  inked,
  isBare,
  PLATES,
  plateOf,
  sendPress,
  sendRub,
  sendWash,
  sheltered,
  spared,
  splash,
} from '../src/systems/crown.ts'
import { CROWN, RUN_WAVES, TURN, placeOf, type Place } from '../src/systems/tower.ts'
import { FALL, ledge, ON_EDGE, upright } from '../src/systems/upright.ts'
import { layout } from '../src/terrain.ts'

const dt = 1 / 60
const one: Player = { id: 'p1', name: 'Kit', skin: 0, role: 'warrior' }
const team: Player[] = [one, { ...one, id: 'p2' }, { ...one, id: 'p3' }]

// A page with nothing on it but the team, ready to be fought on.
function page(place: Place, players = [one], seed = 5) {
  const game = createGame('horde', players, seed)
  jump(game, stageWave(game, place))
  step(game, {}, dt)
  step(game, {}, game.timer + 0.02)
  assert.equal(placeOf(game), place)
  for (const a of game.actors) a.invuln = 0
  if (place !== 'Final Proof') {
    ecs(game).remove(game.actors.filter((a) => a.kind !== 'player'))
    // More are always on their way, so the page never counts as won.
    game.remaining = 5
    game.nextSpawn = Infinity
  }
  return game
}
const run = (game: Game, seconds: number, input: Record<string, Input> = {}) => {
  for (let i = 0; i < seconds * 60; i++) step(game, input, dt)
}
const sent = (game: Game, kind: Hazard['kind']) => {
  for (const h of game.hazards) if (h.kind !== kind) h.life = 0
  return game.hazards.find((h) => h.kind === kind && h.life > 0)!
}

test('a plate prints everything on the page but what stands in one of its holes', () => {
  const game = page('Crown Press', team)
  sendPress(game)
  const h = sent(game, 'press')
  const [safe, flat, quick] = game.actors
  const at = hole(h, plateOf(h)[0])
  Object.assign(safe, at)
  const open = [-9, -6, 0, 6, 9]
    .flatMap((x) => [-9, -6, 0, 6, 9].map((z) => ({ x, z })))
    .find((p) => !spared(h, p, 1.5))!
  Object.assign(flat, open)
  Object.assign(quick, { x: open.x + 0.4, z: open.z, hp: quick.maxHp })
  h.life = dt / 2
  quick.dash = 0.1
  step(game, {}, dt)
  assert.equal(safe.hp, safe.maxHp)
  assert.ok(flat.hp < flat.maxHp * 0.75)
  assert.equal(quick.hp, quick.maxHp, 'a dash goes through')
})

test('every hole of every plate stays over the page, whichever way it is turned', () => {
  for (const plate of PLATES)
    for (const cut of plate)
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        const { x, z, r } = hole({ dx: Math.sin(a), dz: Math.cos(a) }, cut)
        assert.ok(Math.max(Math.abs(x), Math.abs(z)) + r * 0.5 < 12.5, `${x}, ${z}`)
      }
})

test('a wave carries off whoever has no house to hide behind', () => {
  const game = page('High Water', team)
  sendWash(game)
  const h = sent(game, 'wash')
  const house = layout(game).covers.find((b) => !b.holds && !broken(game, b) && Math.hypot(b.x, b.z) < 9)!
  const [dry, wet, out] = game.actors
  const back = (house.w + house.d) / 4 + 1
  Object.assign(dry, { x: house.x + h.dx * back, z: house.z + h.dz * back })
  assert.ok(sheltered(game, h, dry))
  let spot = { x: 0, z: 0 }
  for (let x = -5; x <= 5; x++)
    for (let z = -5; z <= 5; z++) if (!sheltered(game, h, { x, z })) spot = { x, z }
  Object.assign(wet, spot)
  Object.assign(out, spot)
  const from = { ...spot }
  while (h.life > 0 && game.hazards.includes(h)) step(game, {}, dt)
  assert.equal(dry.hp, dry.maxHp)
  assert.ok(wet.hp < wet.maxHp)
  assert.ok((wet.x - from.x) * h.dx + (wet.z - from.z) * h.dz > 2, 'it went the way of the water')
})

test('an eraser takes the ink off its row, and bare paper wears a fighter down but never kills', () => {
  const game = page('Clean Sheet')
  const [me] = game.actors
  splash(game, { x: 0, z: 0 }, 4)
  assert.ok(isBare(game) && inked(game, me) && !fading(game, me))
  run(game, 1)
  assert.equal(me.hp, me.maxHp)
  sendRub(game, { x: 0, z: 0 })
  const h = sent(game, 'rub')
  me.invuln = 99
  while (h.life > 0 && game.hazards.includes(h)) step(game, {}, dt)
  Object.assign(me, { x: 0, z: 0, invuln: 0, vx: 0, vz: 0 })
  assert.ok(!inked(game, me) && fading(game, me))
  game.time += 100
  for (let i = 0; i < 60 * 70; i++) {
    for (const x of game.hazards) x.life = 0
    step(game, {}, dt)
    Object.assign(me, { x: -11, z: 11 })
  }
  assert.equal(me.hp, 1)
})

test('on a page stood on its edge everyone falls, lands, climbs and is tossed back when they miss', () => {
  const game = page('Loose Leaf')
  const [me] = game.actors
  assert.ok(upright(game))
  run(game, 2)
  assert.ok(ledge(game, me), 'it comes to rest on a ledge')
  const rest = me.z
  // Up is a jump. It comes down again on something.
  step(game, { p1: { ...idle(), mz: -1 } }, dt)
  let top = rest
  for (let i = 0; i < 90; i++) {
    step(game, {}, dt)
    top = Math.min(top, me.z)
  }
  assert.ok(rest - top > 2.8, `jumped ${rest - top}`)
  assert.ok(ledge(game, me))
  // Over the side is not the end of anyone.
  const hp = me.hp
  Object.assign(me, { x: FALL.side + 1, invuln: 0 })
  step(game, {}, dt)
  assert.ok(me.hp < hp && me.hp > 0)
  assert.ok(Math.abs(me.x) < 8 && me.z < 0)
})

test('every ledge can be reached from the one below it', () => {
  for (let seed = 0; seed < 40; seed++) {
    const rows = new Map<number, { x: number; w: number }[]>()
    for (const b of layout(page('Loose Leaf', [one], seed * 7919)).covers)
      rows.set(Math.round(b.z - b.d / 2), [...(rows.get(Math.round(b.z - b.d / 2)) ?? []), b])
    const levels = [...rows].toSorted((a, b) => b[0] - a[0])
    assert.equal(levels.length, 5)
    const rise = FALL.jump ** 2 / (2 * FALL.gravity)
    for (let i = 1; i < levels.length; i++) {
      assert.ok(levels[i - 1][0] - levels[i][0] < rise, 'within one jump')
      for (const b of levels[i][1])
        assert.ok(
          levels[i - 1][1].some((c) => Math.abs(b.x - c.x) - (b.w + c.w) / 2 < 5.6),
          `seed ${seed}: nothing under the ledge at ${b.x}`,
        )
    }
  }
})

test('the page turns between the waves of the top floor, and the wave after it is on new ground', () => {
  const game = page(CROWN[0])
  const { layout: before, wave } = game
  game.remaining = 0
  step(game, {}, dt)
  assert.equal(game.phase, 'ascend')
  assert.ok(Math.abs(game.timer - TURN) < 0.05)
  assert.equal(game.layout, before)
  step(game, {}, game.timer + 0.01)
  assert.equal(game.wave, wave + 1)
  assert.equal(placeOf(game), CROWN[1])
  assert.notEqual(game.layout, before)
})

test('the Maker cannot be hurried past its four acts, and falls only once it holds every color', () => {
  const game = page('Final Proof', team)
  const maker = () => game.actors.find((a) => a.maker)!
  const boss = maker()
  const acts: number[] = []
  for (let i = 0; i < 60 * 90 && boss.maker!.act < IN_PERSON; i++) {
    for (const a of game.actors) if (a.kind === 'player') a.invuln = 99
    if (acts.at(-1) !== boss.maker!.act) acts.push(boss.maker!.act)
    if (!boss.maker!.shift && !boss.maker!.lean) boss.maker!.pins = MAKER.pins[boss.maker!.act]
    if (boss.maker!.lean) hurt(game, 'p1', boss as never, 1e6, 'b', 0, 0)
    assert.equal(upright(game), boss.maker!.act === ON_EDGE)
    assert.equal(isBare(game), boss.maker!.act === BLANKED)
    step(game, {}, dt)
  }
  assert.deepEqual(acts, [0, ON_EDGE, BLANKED])
  assert.equal(boss.maker!.act, IN_PERSON)
  step(game, {}, dt)
  // One element alone fills one part of it, and no more than that.
  for (let i = 0; i < 40; i++) hurt(game, 'p1', boss as never, 500, 'b', 0, 0)
  assert.equal(colored(boss.maker!), 1)
  assert.ok(boss.hp > 0)
  for (const spell of TAKES)
    for (let i = 0; i < 40 && boss.hp > 0; i++) hurt(game, 'p1', boss as never, 500, spell, 0, 0)
  assert.ok(boss.hp <= 0)
})

test('whoever is down gets up again when the Maker tries something else', () => {
  const game = page('Final Proof', team)
  const boss = game.actors.find((a) => a.maker)!
  const down = game.actors.find((a) => a.id === 'p2')!
  for (const a of game.actors) if (a.kind === 'player') a.invuln = 99
  down.hp = 0
  Object.assign(boss.maker!, { act: 0, shift: dt / 2 })
  step(game, {}, dt)
  assert.equal(boss.maker!.act, 1)
  assert.ok(down.hp > down.maxHp * 0.4)
})

test('clearing the last page wins the run', () => {
  const game = page('Final Proof')
  assert.equal(asBoss('maker'), 'maker')
  game.remaining = 0
  cull(game)
  step(game, {}, dt)
  step(game, {}, 9)
  assert.equal(game.phase, 'over')
  assert.equal(game.wave, RUN_WAVES)
  assert.equal(game.winner, 'p1')
})
