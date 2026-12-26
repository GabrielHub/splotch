import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { placeField } from '../src/alchemy.ts'
import { cardGlyph } from '../src/cardArt.ts'
import { contact, ground } from '../src/collision.ts'
import { cast, hurt, impact } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { enemies, type EnemyKind } from '../src/enemies.ts'
import { cull, jump, spawn } from '../src/lab/sim.ts'
import {
  RECIPES,
  broken,
  idle,
  recipe,
  type Actor,
  type Element,
  type Game,
  type Input,
  type Player,
  type Spell,
} from '../src/model.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { actor, createGame, predictMotion, step } from '../src/sim.ts'
import { CARDS, CARD_IDS, mods, offerFor, type CardId } from '../src/systems/cards.ts'
import { LEVER, openDraft, REVEAL, RINGS, VOTE, type Station } from '../src/systems/chests.ts'
import { footing } from '../src/systems/climate.ts'
import { respawn, takeCard } from '../src/systems/match.ts'
import { DASH_COOLDOWN, EXPOSED_SECONDS, MARK_SECONDS } from '../src/systems/rules.ts'
import { bossFall, DECK, FLOORS } from '../src/systems/tower.ts'
import { active, layout, tileAt } from '../src/terrain.ts'
import { opening, rideUp, settleDraft, watchFall } from './climb.ts'

const player: Player = { id: 'p1', name: 'Kit', role: 'mage', skin: 0 }
const roster = (n: number) => Array.from({ length: n }, (_, i) => ({ ...player, id: 'p' + (i + 1) }))
const dt = 1 / 60
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, b), `${a} is not ${b}`)
const press = (k: Element): Input => ({ ...idle(), press: [k] })

// A quiet court with one Horde fighter and the given cards.
function court(...cards: CardId[]) {
  const game = createGame('horde', [player], opening('Floodgate', 7))
  const world = ecs(game)
  if (game.phase === 'intro') step(game, {}, game.timer)
  world.remove([...world.monsters])
  game.remaining = 1
  game.nextSpawn = Infinity
  for (const card of cards) takeCard(game, card)
  const me = world.team[0]
  Object.assign(me, { x: 0, z: 0, dx: 0, dz: -1, invuln: 0 })
  game.events = []
  return { game, world, me }
}
function foe(game: Game, kind: EnemyKind = 'grunt', x = 0, z = -2, hp = 1000) {
  const { name, role } = enemies[kind]
  const a = actor({ id: 'mob-' + ++game.seq, name, role, bot: true, skin: 0 }, { x, z }, kind, hp)
  a.stun = 30
  return ecs(game).spawnFighter(a)
}
const hit = (game: Game, target: Actor, spell: Element, power = 10) => {
  const before = target.hp
  hurt(game, 'p1', target, power, spell, 0, 1)
  return before - target.hp
}
function tap(game: Game, a: Actor, spell: Element, attack: 'light' | 'heavy' = 'light') {
  Object.assign(a, { queue: [spell], attack, charge: 0.5, mana: 100 })
  cast(game, a, attack)
}
// The boss wave of a floor, cleared, with the draft open.
function drafting(team: Player[], floor = 1, seed = 9) {
  const game = createGame('horde', team, seed)
  jump(game, floor * 5)
  step(game, {}, dt)
  step(game, {}, game.timer)
  game.remaining = 0
  cull(game)
  step(game, {}, dt)
  watchFall(game)
  return game
}

test('the offer is a pure function of seed and floor, and no card comes round twice', () => {
  const seen = new Set<CardId>()
  for (let seed = 0; seed < 200; seed++) {
    const run = Array.from({ length: FLOORS - 1 }, (_, i) => offerFor(seed, i + 1))
    assert.deepEqual(
      run,
      Array.from({ length: FLOORS - 1 }, (_, i) => offerFor(seed, i + 1)),
    )
    assert.equal(new Set(run.flat()).size, 2 * (FLOORS - 1))
    for (const id of run.flat()) seen.add(id)
  }
  assert.equal(seen.size, CARD_IDS.length)
})

// Put someone beside a station, or out in the open.
function stand(game: Game, id: string, at?: Station) {
  const a = game.actors.find((a) => a.id === id)!
  const p = at === undefined ? { x: 0, z: 2.5 } : game.draft!.spots[at]
  Object.assign(a, { x: p.x, z: p.z + (at === undefined ? 0 : 1.4), vx: 0, vz: 0 })
}

test('each boss but the last leaves two chests, and one player settles it by walking over', () => {
  for (let floor = 1; floor < FLOORS; floor++) {
    const game = drafting([player], floor)
    assert.equal(game.phase, 'draft')
    assert.deepEqual(game.draft!.offer, offerFor(game.runSeed, floor))
    // Presses, casts and time alone settle nothing.
    step(game, { p1: { ...press('b'), light: true } }, 40)
    assert.deepEqual(game.draft!.votes, {})
    assert.deepEqual([game.actors[0].queue, game.projectiles.length, game.fields.length], [[], 0, 0])
    assert.equal(settleDraft(game, 1), offerFor(game.runSeed, floor)[1])
    rideUp(game)
  }
  assert.equal(drafting([player], FLOORS).phase, 'over')
})

test('the lever leaves both chests shut and the run climbs on without a card', () => {
  const game = drafting(roster(2))
  assert.equal(settleDraft(game, LEVER), undefined)
  assert.deepEqual(game.cards, [])
  rideUp(game)
})

test('the stations stand on level, open ground on every stage, clear of the lift and of each other', () => {
  for (let seed = 1; seed < 40; seed++)
    for (let floor = 1; floor < FLOORS; floor++) {
      const game = createGame('horde', roster(3), seed)
      jump(game, floor * 5)
      step(game, {}, dt)
      const map = layout(game)
      for (const tile of map.floors) if (tile.id % 3) game.damage[tile.id] = tile.hp
      openDraft(game)
      const { spots } = game.draft!
      for (const [i, p] of spots.entries()) {
        const at = `seed ${seed}, floor ${floor}, station ${i}`
        assert.ok(tileAt(game, p), at)
        assert.equal(ground(game, p), 0, at)
        assert.ok(Math.hypot(p.x, p.z) > DECK + 1, at)
        assert.ok(!map.structures.some((b) => active(game, b) && !broken(game, b) && contact(p, 1.4, b)), at)
        for (const o of spots.slice(i + 1))
          assert.ok(Math.hypot(p.x - o.x, p.z - o.z) >= RINGS[0] + RINGS[2], at)
      }
    }
})

test('nobody walks through a chest, online or on the way a client predicts it', () => {
  const game = drafting([player])
  const [me] = game.actors
  const [spot] = game.draft!.spots
  Object.assign(me, { x: spot.x, z: spot.z + 3, vx: 0, vz: 0, y: 0 })
  const guess = { ...me }
  const input = { ...idle(), mz: -1 }
  for (let i = 0; i < 90; i++) {
    predictMotion(game, guess, input, dt, game.time)
    step(game, { p1: input }, dt)
    for (const a of [me, guess]) assert.ok(Math.hypot(a.x - spot.x, a.z - spot.z) > 1.3)
  }
  assert.ok(Math.hypot(me.x - guess.x, me.z - guess.z) < 0.01)
})

test('a felled boss gets its moment before the chests, and nothing can undo the win', () => {
  const game = createGame('horde', roster(2), 9)
  jump(game, 5)
  step(game, {}, dt)
  step(game, {}, game.timer)
  const [hero] = game.actors
  Object.assign(hero, { hp: 1, burn: 3 })
  game.remaining = 0
  cull(game)
  step(game, {}, dt)
  assert.equal(game.phase, 'playing')
  const x = hero.x
  step(game, { [hero.id]: { ...press('x'), mx: 1 } }, bossFall(5) / 2)
  assert.equal(game.phase, 'playing')
  assert.ok(hero.hp > 0 && hero.x > x)
  step(game, {}, bossFall(5) / 2 + 0.05)
  assert.equal(game.phase, 'draft')
})

test('a majority wins, a vote can change, and a tie goes to the seed', () => {
  const majority = drafting(roster(3))
  const { offer } = majority.draft!
  stand(majority, 'p1', 0)
  stand(majority, 'p2', 1)
  stand(majority, 'p3')
  step(majority, {}, 5)
  assert.equal(majority.draft!.won, undefined)
  // The last player joins the second, so it is settled before patience runs out.
  stand(majority, 'p3', 1)
  step(majority, {}, VOTE.agreed + dt)
  assert.equal(majority.draft!.won, 1)
  assert.deepEqual(majority.cards, [offer[1]])

  const outcomes = new Set<number>()
  for (let seed = 1; seed < 30; seed++) {
    const tie = drafting(roster(2), 1, seed)
    stand(tie, 'p1', 0)
    stand(tie, 'p2', LEVER)
    const replay = structuredClone(tie)
    // Long enough for someone to notice and switch.
    for (const g of [tie, replay]) {
      step(g, {}, VOTE.agreed + 1)
      assert.equal(g.draft!.won, undefined)
      step(g, {}, VOTE.tied - VOTE.agreed)
    }
    assert.deepEqual(tie, replay)
    outcomes.add(tie.draft!.won!)
  }
  assert.deepEqual([...outcomes].sort(), [0, 2])
})

test('one player at a chest hurries the rest, and walking off winds the clock back', () => {
  const game = drafting(roster(2))
  stand(game, 'p1')
  stand(game, 'p2', 1)
  step(game, {}, VOTE.patience - 1)
  assert.equal(game.draft!.won, undefined)
  stand(game, 'p2')
  step(game, {}, dt)
  assert.equal(game.timer, VOTE.patience)
  stand(game, 'p1', 1)
  stand(game, 'p2', 1)
  step(game, {}, VOTE.agreed / 2)
  stand(game, 'p2')
  step(game, {}, VOTE.agreed)
  assert.equal(game.draft!.won, undefined)
  // Someone who never decides holds the others up only so long.
  step(game, {}, VOTE.patience)
  assert.equal(game.draft?.won ?? game.cards.length, 1)
})

test('a leaver takes their vote along, and bots walk with the people but do not count', () => {
  const game = drafting([
    ...roster(3),
    { ...player, id: 'cpu', bot: true },
    { ...player, id: 'cpu2', bot: true },
  ])
  const [, right] = game.draft!.offer
  stand(game, 'p1', 1)
  stand(game, 'p2', 0)
  stand(game, 'p3')
  step(game, {}, dt)
  assert.deepEqual(game.draft!.votes, { p1: 1, p2: 0 })
  const world = ecs(game)
  world.remove([world.fighter('p2')!])
  step(game, {}, 3)
  assert.deepEqual(game.draft!.votes, { p1: 1 })
  for (const id of ['cpu', 'cpu2']) {
    const a = world.fighter(id)!
    assert.ok(Math.hypot(a.x - game.draft!.spots[1].x, a.z - game.draft!.spots[1].z) < 2.6, id)
  }
  // The last undecided player leaves too, which completes the vote.
  world.remove([world.fighter('p3')!])
  step(game, {}, VOTE.agreed + dt)
  assert.deepEqual(game.cards, [right])
})

test('a team of bots makes up its own mind', () => {
  const game = drafting(roster(3).map((p) => ({ ...p, bot: true })))
  step(game, {}, 12)
  assert.equal(game.cards.length, 1)
})

test('the draft and the cards survive full frames, deltas and a rejoin', () => {
  const game = drafting(roster(2))
  const encoder = createStateEncoder()
  const decoder = createStateDecoder()
  const sync = (first = false) => {
    const live = decoder.decode(
      encoder.encode({ type: 'state', first, ack: {}, data: { ...game, paint: [] } }),
    )
    const full = decodeMessage(encodeState({ type: 'state', first: true, ack: {}, data: game }))
    for (const m of [live, full]) {
      assert.ok(m.type === 'state')
      assert.equal(m.data.phase, game.phase)
      assert.deepEqual(m.data.cards, game.cards)
      assert.deepEqual(m.data.draft, game.draft)
      assert.ok(Math.abs(m.data.timer - game.timer) < 0.002)
      assert.deepEqual(
        m.data.actors.map((a) => a.maxHp),
        game.actors.map((a) => a.maxHp),
      )
    }
    assert.ok(live.type === 'state')
    return live.data
  }
  sync(true)
  stand(game, 'p1')
  stand(game, 'p2', 1)
  step(game, {}, dt)
  assert.deepEqual(sync().draft!.votes, { p2: 1 })
  settleDraft(game, 1)
  assert.equal(sync().draft!.won, 1)
  step(game, {}, REVEAL[1] + dt)
  assert.equal(game.phase, 'ascend')
  sync()
  takeCard(game, 'giant')
  sync()
  for (const id of CARD_IDS) takeCard(game, id)
  assert.equal(sync().cards.length, CARD_IDS.length)
})

test('cards do nothing outside a Horde run', () => {
  for (const mode of ['pvp', 'training'] as const) {
    const game = createGame(mode, roster(2), 3)
    game.cards = [...CARD_IDS]
    assert.equal(mods(game), mods(createGame(mode, roster(2), 3)))
  }
})

test('Volatile Ink spreads a detonation to marks out of its reach, and marks fade sooner', () => {
  const blast = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const [lit, far, bare] = [foe(game), foe(game, 'grunt', 4, -3.5), foe(game, 'grunt', -4, -3.5)]
    // Growth and Spark, since a Storm would chain across the gap on its own.
    lit.mark = far.mark = 'growth'
    lit.markTime = far.markTime = 1
    tap(game, me, 'y')
    return { game, lit, far, bare }
  }
  const plain = blast()
  assert.deepEqual([plain.lit.mark, plain.far.mark], [undefined, 'growth'])
  const { game, far } = blast('volatile')
  assert.equal(far.mark, undefined)
  assert.ok(far.hp < plain.far.hp)
  assert.equal(game.events.filter((e) => e.kind === 'reaction').length, 2)

  const { game: fading, me } = court('volatile')
  const target = foe(fading)
  tap(fading, me, 'y')
  assert.ok(target.mark && target.markTime! < MARK_SECONDS)
})

test('Volatile Ink ends when a marked body cannot be touched', () => {
  const { game, me } = court('volatile')
  const near = foe(game, 'grunt', 0, -2)
  // Undertow under the floor and Hellbox in the air keep the mark they had.
  const out = foe(game, 'undertow', 0, -6)
  const dodging = foe(game, 'pouncer', 2, -5)
  near.mark = out.mark = dodging.mark = 'water'
  out.invuln = dodging.dash = 9
  tap(game, me, 'y')
  assert.equal(near.mark, undefined)
  assert.equal(out.mark, 'water')
  assert.equal(out.hp, out.maxHp)
})

test('Leech heals on a detonation and takes the rest between waves', () => {
  const { game, me } = court('leech')
  me.hp = 50
  // Out of reach of the mage's own backlash.
  const target = foe(game, 'grunt', 0, -5)
  tap(game, me, 'y')
  assert.equal(me.hp, 50)
  target.mark = 'water'
  tap(game, me, 'y')
  assert.equal(me.hp, 54)
  game.remaining = 0
  cull(game)
  step(game, {}, dt)
  assert.equal(game.phase, 'break')
  assert.equal(me.hp, 54)
})

// A pool of one element under the fighter, laid by them.
const lay = (game: Game, me: Actor, spell: Spell, at: { x: number; z: number } = me, r = 2.4) => {
  const spot = { x: at.x, z: at.z, r, id: ++game.seq, owner: me.id, spell, color: '', time: game.time }
  placeField(game, spot)
  return game.fields.at(-1)!
}

test('Everburning keeps the team fire through the break, and it burns them', () => {
  const plain = court()
  lay(plain.game, plain.me, 'b')
  step(plain.game, {}, 1)
  assert.equal(plain.me.hp, plain.me.maxHp)
  assert.ok(plain.game.fields.length)
  step(plain.game, {}, 9)
  assert.equal(plain.game.fields.length, 0)

  const { game, me } = court('everburn')
  const fire = lay(game, me, 'b')
  step(game, {}, 1)
  assert.ok(me.hp < me.maxHp)
  me.x = 8
  step(game, {}, 20)
  assert.ok(game.fields.includes(fire))
  // It outlasts the wave, but not the floor, and Water still puts it out.
  game.remaining = 0
  step(game, {}, dt)
  assert.equal(game.phase, 'break')
  assert.ok(game.fields.includes(fire))
  Object.assign(me, { x: fire.x, z: fire.z - 6 })
  placeField(game, { ...fire, spell: 'xb', id: ++game.seq, time: game.time })
  assert.ok(!game.fields.includes(fire))
  // A court full of fire drops the oldest.
  for (let i = 0; i < 40; i++)
    lay(game, me, 'b', { x: -12 + (i % 8) * 3.4, z: -9 + Math.floor(i / 8) * 4 }, 0.8)
  assert.ok(game.fields.filter((f) => f.kind === 'fire').length <= 12)
})

test('Cold Snap freezes dry enemies and the floor on any stage', () => {
  const freeze = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const target = foe(game)
    target.stun = 0
    tap(game, me, 'x')
    const { stun } = target
    const slick = lay(game, me, 'x')
    return { stun, grip: footing(game, { ...me, x: slick.x, z: slick.z }).grip }
  }
  const plain = freeze(),
    cold = freeze('coldSnap')
  assert.equal(plain.grip, 1)
  assert.ok(cold.grip < 0.3)
  assert.ok(cold.stun > plain.stun + 0.3)
})

test('Live Wire leaves live floor behind a Spark, and it bites both sides', () => {
  const spark = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const target = foe(game, 'grunt', 0, -4)
    tap(game, me, 'y')
    step(game, {}, 0.3)
    return { game, me, target, floor: game.fields.find((f) => f.kind === 'storm') }
  }
  assert.equal(spark().floor, undefined)
  const { game, me, target, floor } = spark('liveWire')
  assert.ok(floor && floor.duration > 3)
  const before = target.hp
  Object.assign(me, { x: floor.x, z: floor.z + 0.6 })
  Object.assign(target, { x: floor.x, z: floor.z - 0.6, vz: 0 })
  step(game, {}, 0.5)
  assert.ok(target.hp < before)
  assert.ok(me.hp < me.maxHp)
})

test('Man-Eaters bite the nearest body, prime it, and do not know their gardener', () => {
  const { game, me } = court('manEaters')
  const patch = lay(game, me, 'a', { x: 0, z: -6 })
  const target = foe(game, 'grunt', 0.5, -6)
  Object.assign(me, { x: 0, z: 0 })
  step(game, {}, 1)
  assert.ok(target.hp < target.maxHp)
  assert.equal(target.mark, 'growth')
  assert.ok(game.fields.includes(patch))
  assert.equal(me.hp, me.maxHp)
  Object.assign(target, { x: 9, z: -9 })
  Object.assign(me, { x: 0, z: -5.6, invuln: 0 })
  step(game, {}, 1)
  assert.ok(me.hp < me.maxHp)
})

test('Wildfire bursts what burns, and every body leaves a fire that hurts the team', () => {
  const { game, me } = court('wildfire')
  const [burning, beside] = [foe(game, 'grunt', 6, 0, 5), foe(game, 'grunt', 7, 0)]
  burning.burn = 1
  hit(game, burning, 'y')
  assert.ok(beside.hp < beside.maxHp)
  // Without a burn there is no burst, only the fire.
  const [cold, witness] = [foe(game, 'grunt', me.x, me.z, 5), foe(game, 'grunt', me.x - 1.5, me.z)]
  hit(game, cold, 'y')
  assert.equal(witness.hp, witness.maxHp)
  assert.ok(game.fields.some((f) => f.owner === cold.id && f.kind === 'fire'))
  step(game, {}, 0.5)
  assert.ok(me.hp < me.maxHp)
})

test('Shatter sends broken plating into the plating around it, on enemies that all wear some', () => {
  const { game } = court('shatter')
  const line = [0, 3, 6, 9].map((x) => foe(game, 'grunt', x, -3))
  for (const a of line) a.armor = a.maxArmor = 30
  const [first, , , last] = line
  first.armor = 1
  hurt(game, 'p1', first, 10, 'by', 0, 1, { reaction: 'by' })
  assert.deepEqual(
    line.map((a) => a.armor),
    [0, 0, 0, 0],
  )
  assert.equal(last.exposed, EXPOSED_SECONDS)
  const armor = (g: Game, kind: EnemyKind) => spawn(g, kind)[0].armor!
  assert.equal(armor(court().game, 'grunt'), 0)
  for (const kind of ['grunt', 'brute'] as const) assert.ok(armor(game, kind) > armor(court().game, kind))
})

test('Bounty adds one armored elite to every wave, and its fall heals the team', () => {
  const start = (...cards: CardId[]) => {
    const game = createGame('horde', roster(2), 4)
    for (const card of cards) takeCard(game, card)
    jump(game, 7)
    step(game, {}, dt)
    return game
  }
  const plain = start(),
    game = start('bounty')
  const [elite, ...others] = ecs(game).monsters.filter((a) => a.elite)
  assert.equal(others.length, 0)
  assert.equal(ecs(game).monsters.length + game.remaining, ecs(plain).monsters.length + plain.remaining + 1)
  assert.ok(elite.armor! > 0 && elite.maxHp > enemies[elite.kind as EnemyKind].hp)
  const packet = decodeMessage(encodeState({ type: 'state', first: true, ack: {}, data: game }))
  assert.ok(packet.type === 'state')
  assert.match(packet.data.actors.find((a) => a.id === elite.id)!.name, /^Bounty /)
  for (const a of ecs(game).team) a.hp = 10
  elite.armor = 0
  elite.hp = 1
  hit(game, elite, 'y')
  for (const a of ecs(game).team) near(a.hp, 10 + 0.2 * a.maxHp)
})

test('Second Printing fires every heavy again for free, and charges them slower', () => {
  const run = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    step(game, { p1: { ...idle(), heavy: true } }, 0.3)
    const { charge } = me
    me.charge = 0
    const target = foe(game, 'grunt', 0, -4)
    tap(game, me, 'b', 'heavy')
    const mana = me.mana
    const once = target.maxHp - target.hp
    me.queue = ['x']
    let casts = 0
    for (let i = 0; i < 60; i++) {
      // Held in place, so that both reach it.
      Object.assign(target, { x: 0, z: -4, vx: 0, vz: 0 })
      step(game, {}, dt)
      casts += game.events.filter((e) => e.kind === 'cast').length
    }
    assert.deepEqual(me.queue, ['x'])
    assert.ok(me.mana >= mana)
    return { charge, casts, once, damage: target.maxHp - target.hp }
  }
  const plain = run(),
    twice = run('encore')
  near(twice.charge, plain.charge * 0.7)
  assert.deepEqual([plain.casts, twice.casts], [0, 1])
  assert.ok(twice.damage > plain.damage * 1.5)
  // A light cast is over once it is cast.
  const { game, me } = court('encore')
  tap(game, me, 'b')
  assert.equal(me.again, undefined)
})

test('Paint Trail lays the loaded color behind a dash, which comes back slower', () => {
  const dash = (spell: Element | undefined, ...cards: CardId[]) => {
    const { game, me } = court(...cards)
    me.queue = spell ? [spell] : []
    step(game, { p1: { ...idle(), dash: true, mx: 1 } }, dt)
    const { dashCd } = me
    step(game, {}, 0.4)
    return { dashCd, kinds: game.fields.map((f) => f.kind), queue: me.queue }
  }
  assert.deepEqual(dash('b').kinds, [])
  const wet = dash('x', 'trail')
  assert.ok(wet.kinds.length >= 2)
  assert.deepEqual(new Set(wet.kinds), new Set(['water']))
  assert.deepEqual(wet.queue, ['x'])
  assert.deepEqual(new Set(dash('y', 'trail').kinds), new Set(['storm']))
  assert.deepEqual(dash(undefined, 'trail').kinds, [])
  assert.ok(wet.dashCd > DASH_COOLDOWN * 1.4)
})

test('Billiards slides a struck enemy into the next, and hits throw the team farther', () => {
  const bowl = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const [cue, ball] = [foe(game), foe(game, 'grunt', 0, -5)]
    tap(game, me, 'x', 'heavy')
    ball.hp = ball.maxHp
    ball.z = -6
    ball.vx = ball.vz = 0
    step(game, {}, 1.2)
    assert.ok(cue.z < -3)
    return ball.hp < ball.maxHp
  }
  assert.deepEqual([bowl(), bowl('billiards')], [false, true])
  assert.equal(mods(court('billiards').game).shove, 2)
})

test('Giant grows the team, its spells and its shadow, and survives a revive', () => {
  const swing = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    Object.assign(me, { role: 'warrior' })
    const target = foe(game, 'grunt', 0, -4.9)
    tap(game, me, 'b')
    return { hit: target.hp < target.maxHp, scale: me.scale, game, me }
  }
  assert.deepEqual([swing().hit, swing().scale], [false, 1])
  const { hit: reached, scale, game, me } = swing('giant')
  assert.ok(reached)
  assert.equal(scale, CARDS.giant.mods.giant)
  me.hp = 0
  respawn(game, me)
  assert.equal(me.scale, scale)
})

test('Black Hole drags in enemies and teammates that a heavy blow did not reach', () => {
  const heavy = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const far = foe(game, 'grunt', 4, -4)
    const hero = ecs(game).spawnFighter(actor({ ...player, id: 'p2' }, { x: -4, z: -4 }))
    foe(game, 'grunt', 0, -4)
    tap(game, me, 'b', 'heavy')
    assert.equal(far.hp, far.maxHp)
    step(game, {}, 0.7)
    assert.equal(hero.hp, hero.maxHp)
    return [Math.hypot(far.x, far.z + 4), Math.hypot(hero.x, hero.z + 4)]
  }
  for (const x of heavy()) assert.ok(x > 3.5)
  const [monster, friend] = heavy('blackHole')
  assert.ok(monster < 2.5 && friend < 3.5)
})

test('Second Printing repeats the earned spell without using a newer reaction', () => {
  const { game, me } = court('encore')
  me.combo = 'xb'
  me.comboUntil = game.time + 4
  tap(game, me, 'y', 'heavy')
  assert.equal(game.hazards[0].spell, 'xxby')
  me.combo = 'ba'
  me.comboUntil = game.time + 4
  step(game, {}, 0.6)
  assert.deepEqual(
    game.events.filter((e) => e.kind === 'cast').map((e) => e.spell),
    ['xxby'],
  )
  assert.equal(me.combo, 'ba')
  assert.equal(me.casts, 1)
})

test('a frozen Clear cannot reroll Wild Card or fire the cancelled hand', () => {
  const { game, me } = court('wildCard')
  me.casts = 3
  step(game, { p1: { ...idle(), heavy: true } }, dt)
  const hand = me.queue.slice()
  const victim = foe(game)
  impact(
    game,
    victim,
    { owner: me.id, spell: 'ink', heavy: true, charge: 1, power: 150, dx: 0, dz: -1 },
    1,
    victim,
  )
  assert.ok(game.hitStop)
  step(game, { p1: { ...idle(), heavy: true, clear: true } }, dt)
  step(game, { p1: idle() }, game.hitStop.left + 0.1)
  assert.equal(me.casts, 3)
  assert.deepEqual(me.queue, hand)
})

test('Wild Card waits for a held stream to end before it deals, and never fires by itself', () => {
  const { game, me } = court('wildCard')
  me.casts = 2
  me.queue = ['x']
  const held = { ...idle(), light: true }
  for (let i = 0; i < 30; i++) step(game, { p1: held }, dt)
  assert.deepEqual([me.casts, me.queue], [3, ['x']])
  step(game, {}, 1)
  assert.equal(me.queue.length, 4)
  assert.equal(me.casts, 3)
})

test('Wild Card deals every fourth hand, which cannot be changed or thrown away', () => {
  const { game, me } = court('wildCard')
  const hands: string[] = []
  for (let i = 0; i < 12; i++) {
    step(game, { p1: { ...idle(), press: ['b'] } }, dt)
    step(game, { p1: { ...idle(), press: ['b'], clear: true } }, dt)
    hands.push(me.queue.join(''))
    me.casts++
    me.queue = []
  }
  assert.deepEqual(
    hands.map((h) => h.length),
    [0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 4],
  )
  for (const h of hands.filter(Boolean)) assert.equal(RECIPES[recipe([...h] as Element[])].dud, undefined)
})

test('a run with every card replays exactly and finishes its waves with bots at the wheel', () => {
  const bots = roster(3).map((p, i) => ({
    ...p,
    bot: true,
    role: (['mage', 'ranger', 'warrior'] as const)[i],
  }))
  const game = createGame('horde', bots, 12, 'easy')
  for (const id of Object.keys(CARDS) as CardId[]) takeCard(game, id)
  jump(game, 6)
  step(game, {}, dt)
  for (let i = 0; i < 60 * 8; i++) step(game, {}, dt)
  const clone = structuredClone(game)
  for (let i = 0; i < 60 * 12; i++) {
    step(game, {}, dt)
    step(clone, {}, dt)
  }
  assert.deepEqual(clone, game)
  assert.ok(ecs(game).team.every((a) => Number.isFinite(a.hp)))
  // The chests only ever open once the fight is over.
  cull(game)
  openDraft(game)
  // Grown giant, three of them may not all fit in one ring. The clock settles it.
  step(game, {}, VOTE.patience + REVEAL[0] + 2)
  assert.notEqual(game.phase, 'draft')
})

test('every card has a drawing', () => {
  for (const id of CARD_IDS) assert.match(cardGlyph(id), /d="M[^"]+"/, id)
})
