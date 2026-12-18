import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { placeField } from '../src/alchemy.ts'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { enemies, horde, roach } from '../src/enemies.ts'
import {
  RECIPES,
  roachSide,
  vitality,
  type Actor,
  type Difficulty,
  type Game,
  type Player,
  type Spell,
} from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { bossRun } from './bossRun.ts'
import { botPlan, type Boss } from '../src/systems/bosses/index.ts'
import { KILN, kiln, shelter } from '../src/systems/bosses/kiln.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 0, role: 'mage' }
const mate: Player = { id: 'q', name: 'Ash', skin: 1, role: 'warrior' }

// Kiln with two players, its escort held still and no more on the way, and a
// roach underfoot. The furnace starts no ordinary attack.
function arena(difficulty: Difficulty = 'normal') {
  const game = bossRun('kiln', [me, mate], 3, difficulty)
  const world = ecs(game)
  const boss = game.actors.find((a) => a.kind === 'kiln') as Boss<'kiln'>
  game.remaining = 0
  for (const a of world.monsters) if (a !== boss) a.stun = 1e4
  Object.assign(boss, { x: 0, z: -6, cooldown: 1e4 })
  const [hero, ally] = world.team
  Object.assign(hero, { x: -5, z: 4 })
  Object.assign(ally, { x: 5, z: 4 })
  const escort = world.monsters.find((a) => a !== boss)!
  Object.assign(escort, { x: -9, z: -9 })
  const id = ++game.seq
  const bug = world.spawnBiter({
    id: 'mob-' + id,
    kind: 'roach',
    scale: roach.scale,
    x: 9,
    z: -9,
    y: 0,
    dx: 0,
    dz: 1,
    vx: 0,
    vy: 0,
    vz: 0,
    ...vitality(roach.hp),
    stun: 1e4,
    dash: 0,
    side: roachSide(id),
  })
  return { game, world, boss, hero, ally, escort, bug }
}
const run = (game: Game, seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += 1 / 30) step(game, {}, 1 / 30)
}
const strike = (game: Game, boss: Actor, spell: Spell, power = 10, silent = false) =>
  hurt(game, me.id, boss, power, spell, 0, -1, {
    silent,
    reaction: spell.length === 2 && spell[0] !== spell[1] ? (spell as 'xb') : undefined,
  })
const pool = (game: Game, at: { x: number; z: number }, spent = false) =>
  placeField(
    game,
    { ...at, r: 1.4, id: ++game.seq, owner: me.id, spell: 'x', color: RECIPES.x.color, time: game.time },
    spent,
  )
const moments = (game: Game, kind: 'quench' | 'firing') => game.events.filter((e) => e.kind === kind)

test('heat starts warm, climbs on its own, Fire feeds it, a burn barely does and Water cools it', () => {
  const { game, boss } = arena()
  const k = boss.kiln
  assert.equal(k.heat, KILN.warm)
  run(game, 1)
  assert.ok(k.heat > KILN.warm + 0.05 && k.heat < KILN.warm + 0.1)
  // Easy asks the question as soon as Normal does.
  const easy = arena('easy').boss.kiln
  assert.equal(easy.heat, KILN.warm)
  let h = k.heat
  strike(game, boss, 'b')
  assert.ok(Math.abs(k.heat - h - KILN.fire) < 1e-9)
  h = k.heat
  strike(game, boss, 'b', 0.2, true)
  assert.ok(k.heat > h && k.heat - h < KILN.fire / 20)
  // A Fire reaction feeds it too. One with Water in it cools.
  h = k.heat
  strike(game, boss, 'ba')
  assert.ok(Math.abs(k.heat - h - KILN.fire) < 1e-9)
  h = k.heat
  strike(game, boss, 'x')
  assert.ok(Math.abs(h - k.heat - KILN.water) < 1e-9)
  h = k.heat
  strike(game, boss, 'xy')
  assert.ok(Math.abs(h - k.heat - KILN.water) < 1e-9)
})

test('a Water hit on white-hot glaze quenches it open once, with or without a reaction', () => {
  for (const spell of ['x', 'xb'] as const) {
    const { game, boss } = arena()
    const k = boss.kiln
    k.heat = KILN.white
    const armor = boss.armor!
    assert.ok(armor > 0 && !boss.exposed)
    // A silent Water tick does nothing to the glaze.
    game.events = []
    strike(game, boss, 'x', 1, true)
    assert.equal(k.heat, KILN.white)
    Object.assign(boss, { windup: 0.5, attack: 'light', queue: ['b'] })
    strike(game, boss, spell)
    strike(game, boss, 'x')
    assert.equal(moments(game, 'quench').length, 1, spell)
    assert.equal(moments(game, 'quench')[0].target, me.id)
    assert.equal(k.heat, 0)
    assert.equal(boss.armor, 0)
    assert.equal(boss.windup, 0)
    assert.ok(Math.abs(boss.exposed! - KILN.exposed * horde.normal.windup) < 1e-9)
    assert.ok(boss.stun >= KILN.stun * horde.normal.windup)
    assert.equal(k.shock, boss.exposed)
    // The shocked glaze takes every hit harder, on top of the opening.
    const hp = boss.hp
    strike(game, boss, 'y', 10)
    assert.ok(Math.abs(hp - boss.hp - 10 * KILN.shatter * 1.25) < 1e-9, spell)
    // The window closes, the plating grows back and the heat climbs again.
    run(game, boss.rearm! + 0.1)
    assert.ok(k.shock === 0 && boss.exposed === 0 && boss.armor! > 0 && k.heat > 0)
  }
})

test('at full heat it fires the floor: only a live Water pool shelters, and the pools boil away', () => {
  const { game, world, boss, hero, ally, escort, bug } = arena()
  pool(game, ally)
  pool(game, hero, true)
  Object.assign(boss, { windup: 0.5, attack: 'heavy', queue: ['b', 'b'] })
  boss.kiln.heat = 0.999
  step(game, {}, 1 / 30)
  const telegraph = KILN.telegraph * horde.normal.windup
  assert.ok(boss.kiln.firing <= telegraph && boss.kiln.firing > telegraph - 1 / 30)
  assert.deepEqual(
    moments(game, 'firing').map((e) => e.charge),
    [0],
  )
  assert.equal(boss.windup, 0)
  const at = { x: boss.x, z: boss.z }
  const hp = [hero.hp, ally.hp, escort.hp, bug.hp, boss.hp]
  run(game, telegraph - 0.1)
  assert.ok(boss.kiln.firing > 0)
  assert.deepEqual({ x: boss.x, z: boss.z }, at)
  let blast
  for (let t = 0; t < 0.3 && !blast; t += 1 / 30) {
    step(game, {}, 1 / 30)
    blast = moments(game, 'firing').find((e) => e.charge === 1)
  }
  assert.ok(blast)
  assert.equal(blast.value, 1)
  assert.ok(hero.hp < hp[0] && hero.burn > 0)
  assert.deepEqual([ally.hp, escort.hp, bug.hp, boss.hp], hp.slice(1))
  assert.ok(!world.fields.some((f) => f.kind === 'water'))
  assert.equal(boss.kiln.firing, 0)
  assert.ok(Math.abs(boss.kiln.heat - KILN.after) < 0.01)
})

test('on Easy a pool marked safe when the telegraph starts still shelters when the blast lands', () => {
  const { game, world, boss, hero, ally } = arena('easy')
  // Its own life is shorter than Easy's telegraph, so the firing keeps it.
  pool(game, hero)
  assert.ok(KILN.telegraph * horde.easy.windup > world.fields[0].duration)
  boss.kiln.heat = 0.999
  const hp = [hero.hp, ally.hp]
  let blast
  for (let t = 0; t < 7 && !blast; t += 1 / 30) {
    step(game, {}, 1 / 30)
    blast = moments(game, 'firing').find((e) => e.charge === 1)
    if (!blast && boss.kiln.firing > 0) assert.ok(world.fields.some((f) => shelter(f, game.time)))
  }
  assert.ok(blast && hero.hp === hp[0] && ally.hp < hp[1])
})

test('a quench during the telegraph calls the firing off', () => {
  const { game, boss, hero } = arena()
  boss.kiln.heat = 0.999
  step(game, {}, 1 / 30)
  assert.ok(boss.kiln.firing > 0)
  run(game, 1)
  strike(game, boss, 'x')
  assert.equal(boss.kiln.firing, 0)
  const hp = hero.hp
  let fired = false
  for (let t = 0; t < 6; t += 1 / 30) {
    step(game, {}, 1 / 30)
    fired ||= moments(game, 'firing').length > 0
  }
  assert.ok(!fired && hero.hp === hp)
})

test('Easy telegraphs the firing longer and leaves a quench open longer than Hard', () => {
  const measure = (difficulty: Difficulty) => {
    const { game, boss } = arena(difficulty)
    boss.kiln.heat = 1
    step(game, {}, 1 / 30)
    const firing = boss.kiln.firing
    strike(game, boss, 'x')
    return [firing, boss.exposed!, boss.stun]
  }
  const easy = measure('easy'),
    hard = measure('hard')
  for (let i = 0; i < 3; i++) assert.ok(easy[i] > hard[i] * 1.4, String(i))
})

test('the furnace keeps no heat and takes no quench outside Horde', () => {
  for (const mode of ['training', 'pvp'] as const) {
    const game = createGame(mode, [me, mate], 3)
    const host = game.actors[game.actors.length - 1]
    host.kind = 'kiln'
    kiln.equip(game, host)
    const furnace = host as Boss<'kiln'>
    run(game, 2)
    assert.equal(furnace.kiln.heat, 0, mode)
    furnace.kiln.heat = 0.9
    game.events = []
    hurt(game, me.id, furnace, 5, 'x', 0, 1)
    assert.ok(furnace.kiln.heat === 0.9 && !moments(game, 'quench').length, mode)
  }
})

test('team bots hold Water for the white-hot glaze and feed the furnace until then', () => {
  const { game, boss, ally, escort, bug } = arena()
  boss.kiln.heat = 0.3
  // On the furnace a bot never cools it early. Elsewhere it plays as usual.
  const cold = botPlan(game, ally, boss)
  assert.ok(cold?.rune && cold.rune !== 'x' && !cold.target)
  boss.mark = 'fire'
  assert.equal(botPlan(game, ally, boss)?.rune, 'a')
  assert.equal(botPlan(game, ally, bug), undefined)
  assert.equal(botPlan(game, ally, escort), undefined)
  // White-hot, every bot turns Water on the furnace, whatever it was fighting.
  boss.kiln.heat = KILN.white
  for (const own of [bug, escort, boss, undefined]) {
    const plan = botPlan(game, ally, own)
    assert.ok(plan?.target === boss && plan.rune === 'x')
  }
  assert.ok(enemies.kiln.affinity === 'fire')
})

test('a fight through a quench and a firing replays exactly from a clone', () => {
  const { game, boss } = arena()
  for (const a of ecs(game).team) a.invuln = 0
  boss.kiln.heat = 0.97
  run(game, 1)
  const resumed = structuredClone(game)
  const play = (g: Game) => {
    const b = g.actors.find((a) => a.kind === 'kiln')! as Boss<'kiln'>
    const seen: string[] = []
    for (let t = 0; t < 7; t += 1 / 30) {
      step(g, {}, 1 / 30)
      if (Math.abs(t - 2) < 1e-6) {
        b.kiln.heat = KILN.white
        hurt(g, me.id, b, 10, 'x', 0, -1)
        b.kiln.heat = 0.999
      }
      for (const e of g.events) if (e.kind === 'quench' || e.kind === 'firing') seen.push(e.kind + e.charge)
    }
    return seen
  }
  const seen = play(game)
  assert.ok(seen.includes('quenchundefined') && seen.includes('firing1'), seen.join())
  assert.deepEqual(play(resumed), seen)
  assert.deepEqual(resumed, game)
})
