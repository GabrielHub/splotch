import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { cardGlyph } from '../src/cardArt.ts'
import { cast, crack, hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { enemies, enemyHp, horde, type EnemyKind } from '../src/enemies.ts'
import { cull, jump, spawn } from '../src/lab/sim.ts'
import { idle, type Actor, type Element, type Game, type Input, type Player } from '../src/model.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { actor, createGame, predictMotion, step } from '../src/sim.ts'
import { CARDS, CARD_IDS, DRAFT, mods, offerFor, openDraft, type CardId } from '../src/systems/cards.ts'
import { takeCard } from '../src/systems/match.ts'
import { DASH_COOLDOWN, EXPOSED_SECONDS, MARK_SECONDS } from '../src/systems/rules.ts'
import { bossFall, FLOORS } from '../src/systems/tower.ts'
import { settleDraft, watchFall, opening } from './climb.ts'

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
    assert.ok(run.flat().filter((id) => id.startsWith('surge')).length <= 1)
    for (const id of run.flat()) seen.add(id)
  }
  assert.equal(seen.size, CARD_IDS.length)
})

test('each boss but the last opens a draft, and solo one press settles it', () => {
  for (let floor = 1; floor < FLOORS; floor++) {
    const game = drafting([player], floor)
    assert.equal(game.phase, 'draft')
    assert.deepEqual(game.draft!.offer, offerFor(game.runSeed, floor))
    const spot = { x: game.actors[0].x, z: game.actors[0].z }
    // The cast still in hand as the boss falls is not a vote, and nobody walks off.
    step(game, { p1: { ...press('b'), mx: 1, dash: true } }, dt)
    assert.deepEqual(game.draft!.votes, {})
    assert.ok(Math.hypot(game.actors[0].x - spot.x, game.actors[0].z - spot.z) < 0.2)
    assert.equal(settleDraft(game, 1), offerFor(game.runSeed, floor)[1])
    assert.equal(game.draft, undefined)
    assert.deepEqual(game.actors[0].queue, [])
  }
  assert.equal(drafting([player], FLOORS).phase, 'over')
})

test('a felled boss gets its moment before the cards, and nothing can undo the win', () => {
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

test('a majority wins, a vote can change, and silence or a tie goes to the seed', () => {
  const vote = (game: Game, keys: (Element | undefined)[]) =>
    step(game, Object.fromEntries(keys.flatMap((k, i) => (k ? [['p' + (i + 1), press(k)]] : []))), dt)

  const majority = drafting(roster(3))
  const { offer } = majority.draft!
  step(majority, {}, DRAFT.settle)
  vote(majority, ['x', 'b'])
  step(majority, {}, 5)
  assert.equal(majority.phase, 'draft')
  // The first player comes round to the other card.
  vote(majority, ['b', undefined, 'x'])
  step(majority, {}, DRAFT.linger + dt)
  assert.equal(majority.phase, 'exit')
  assert.deepEqual(majority.cards, [offer[1]])

  const outcomes = new Set<number>()
  for (let seed = 1; seed < 30; seed++) {
    const tie = drafting(roster(2), 1, seed)
    const sides = tie.draft!.offer
    step(tie, {}, DRAFT.settle)
    vote(tie, ['x', 'b'])
    const replay = structuredClone(tie)
    // Long enough for someone to notice and switch.
    for (const g of [tie, replay]) {
      step(g, {}, DRAFT.linger + dt)
      assert.equal(g.phase, 'draft')
      step(g, {}, DRAFT.tie - DRAFT.linger)
    }
    assert.deepEqual(tie, replay)
    outcomes.add(sides.indexOf(tie.cards[0]))
  }
  assert.equal(outcomes.size, 2)

  const lone = drafting(roster(2))
  step(lone, {}, DRAFT.settle)
  vote(lone, [undefined, 'b'])
  step(lone, {}, DRAFT.seconds - DRAFT.settle - 1)
  assert.equal(lone.phase, 'draft')
  step(lone, {}, 1)
  assert.deepEqual(lone.cards, [offerFor(9, 1)[1]])

  const silent = drafting(roster(2))
  step(silent, {}, DRAFT.seconds + dt)
  assert.equal(silent.cards.length, 1)
})

test('a leaver takes their vote along, and bots follow the people', () => {
  const game = drafting([
    ...roster(3),
    { ...player, id: 'cpu', bot: true },
    { ...player, id: 'cpu2', bot: true },
  ])
  const [left, right] = game.draft!.offer
  assert.notEqual(left, right)
  step(game, {}, DRAFT.settle)
  step(game, { p1: press('b'), p2: press('x') }, dt)
  assert.deepEqual(game.draft!.votes, { p1: 1, p2: 0 })
  const world = ecs(game)
  world.remove([world.fighter('p2')!])
  step(game, {}, dt)
  const { cpu, cpu2 } = { ...game.draft!.votes } as Record<string, number>
  assert.deepEqual([cpu, cpu2], [1, 1])
  assert.equal(game.phase, 'draft')
  // The last undecided player leaves too, which completes the vote.
  world.remove([world.fighter('p3')!])
  step(game, {}, DRAFT.linger + dt)
  assert.deepEqual(game.cards, [right])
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
  step(game, {}, DRAFT.settle)
  sync()
  step(game, { p2: press('b') }, dt)
  assert.deepEqual(sync().draft!.votes, { p2: 1 })
  // A replica waiting on the vote does not predict its own footsteps.
  const wire = sync()
  const hero = { ...wire.actors[0] }
  predictMotion(wire, hero, { ...idle(), mx: 1, dash: true }, 0.2, wire.time)
  assert.ok(Math.hypot(hero.x - wire.actors[0].x, hero.z - wire.actors[0].z) < 0.05)
  assert.equal(hero.dash, 0)
  step(game, { p1: press('b') }, dt)
  step(game, {}, DRAFT.linger + dt)
  assert.equal(game.phase, 'exit')
  sync()
  takeCard(game, 'glass')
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

test('Glass Cannon trades health for damage, and keeps the trade across a revive', () => {
  const { game, me } = court()
  const full = me.maxHp
  me.hp = full / 2
  takeCard(game, 'glass')
  assert.equal(me.maxHp, Math.round(full * 0.6))
  near(me.hp / me.maxHp, 0.5)
  near(hit(game, foe(game), 'y'), 15)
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
  assert.equal(me.hp, 56)
  game.remaining = 0
  cull(game)
  step(game, {}, dt)
  assert.equal(game.phase, 'break')
  assert.equal(me.hp, 56)
})

test('Conductor adds a link to the chain, and live water bites the team', () => {
  const links = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    for (const [i, x] of [0, 2.5, 5, 7.5].entries()) foe(game, 'grunt', x, -2 - (i % 2))
    tap(game, me, 'y')
    return game.events.filter((e) => e.kind === 'chain').length
  }
  assert.equal(links('conductor'), links() + 1)
  const wade = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const r = 3
    const at = { x: me.x, z: me.z, r, time: game.time, life: 1, duration: 1 }
    ecs(game).spawnField({ ...at, id: ++game.seq, owner: me.id, spell: 'xy', color: '', kind: 'storm' })
    step(game, {}, 0.5)
    return me.maxHp - me.hp
  }
  assert.equal(wade(), 0)
  assert.ok(wade('conductor') > 2)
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

test('Crack Shot holds a crack open twice as long on enemies that all wear plating', () => {
  const { game } = court('crackshot')
  const target = foe(game)
  crack(game, 'p1', target, 'y', 0, 1)
  assert.equal(target.exposed, EXPOSED_SECONDS * 2)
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

test('Tithe thins bosses and thickens ordinary waves', () => {
  const wave = (n: number, ...cards: CardId[]) => {
    const game = createGame('horde', [player], 4)
    for (const card of cards) takeCard(game, card)
    jump(game, n)
    step(game, {}, dt)
    const [first] = ecs(game).monsters
    return { size: ecs(game).monsters.length + game.remaining, hp: first.maxHp, kind: first.kind, game }
  }
  assert.ok(wave(7, 'tithe').size > wave(7).size)
  assert.equal(wave(7, 'tithe').hp, wave(7).hp)
  const { hp, kind, size, game } = wave(10, 'tithe')
  assert.equal(size, wave(10).size)
  assert.equal(hp, Math.round(enemyHp(kind as EnemyKind, 10, 1) * horde[game.difficulty].hp * 0.7))
})

test('Heavy Ink charges heavies faster and softens lights only', () => {
  const run = (attack: 'light' | 'heavy', ...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const target = foe(game)
    step(game, { p1: { ...idle(), [attack]: true } }, 0.3)
    const { charge } = me
    tap(game, me, 'y', attack)
    return { charge, damage: target.maxHp - target.hp }
  }
  near(run('heavy', 'heavy').charge, run('heavy').charge * 1.6)
  near(run('light', 'heavy').charge, run('light').charge)
  near(run('heavy', 'heavy').damage, run('heavy').damage)
  near(run('light', 'heavy').damage, run('light').damage * 0.7)
})

test('Featherweight halves the dash timer and doubles the knockback a hit deals', () => {
  const shove = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    step(game, { p1: { ...idle(), dash: true, mx: 1 } }, dt)
    const { dashCd } = me
    Object.assign(me, { x: 0, z: 0, vx: 0, vz: 0, invuln: 0, dash: 0, launch: undefined })
    const brute = foe(game, 'brute', 0, -1.5)
    Object.assign(brute, { stun: 0, dx: 0, dz: 1, attack: 'heavy', windup: 1e-9, charge: 1 })
    step(game, {}, dt)
    assert.ok(me.hp < me.maxHp)
    return { dashCd, speed: Math.hypot(me.vx, me.vz) }
  }
  const plain = shove(),
    light = shove('feather')
  near(plain.dashCd, DASH_COOLDOWN)
  near(light.dashCd, DASH_COOLDOWN / 2)
  assert.ok(light.speed > plain.speed * 1.7)
})

test('Break Shot throws monsters farther and lets them hit harder', () => {
  const trade = (...cards: CardId[]) => {
    const { game, me } = court(...cards)
    const target = foe(game)
    target.stun = 30
    tap(game, me, 'x', 'light')
    step(game, {}, 0.6)
    const thrown = -2 - target.z
    assert.ok(thrown > 0.1)
    const before = me.hp
    me.invuln = 0
    hurt(game, target.id, me, 10, 'ink', 0, 1)
    return { thrown, lost: before - me.hp }
  }
  const plain = trade(),
    card = trade('breakShot')
  assert.ok(card.thrown > plain.thrown * 1.4)
  near(card.lost, plain.lost * 1.15)
})

test('Surge heats one element and cools the one that beats it, reactions included', () => {
  const { game } = court('surgeFire')
  const target = foe(game)
  near(hit(game, target, 'b'), 14)
  near(hit(game, target, 'x'), 6)
  near(hit(game, target, 'y'), 10)
  const before = target.hp
  hurt(game, 'p1', target, 10, 'by', 0, 1, { reaction: 'by' })
  near(before - target.hp, 14)
})

test('a run with every card replays exactly and finishes its waves with bots at the wheel', () => {
  const bots = roster(3).map((p, i) => ({
    ...p,
    bot: true,
    role: (['mage', 'ranger', 'warrior'] as const)[i],
  }))
  const game = createGame('horde', bots, 12, 'easy')
  for (const id of Object.keys(CARDS) as CardId[]) if (id !== 'glass') takeCard(game, id)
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
  openDraft(game)
  step(game, {}, DRAFT.settle + DRAFT.linger + 0.1)
  assert.notEqual(game.phase, 'draft')
})

test('every card has a drawing', () => {
  for (const id of CARD_IDS) assert.match(cardGlyph(id), /d="M[^"]+"/, id)
})
