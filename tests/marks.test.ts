import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { versus } from '../src/alchemy.ts'
import { radius } from '../src/collision.ts'
import { cast, hurt, preview, REACTION_BOOST } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { DRILL, affinity, enemies, enemyArmor, horde, roach, type EnemyKind } from '../src/enemies.ts'
import {
  roachSide,
  vitality,
  type Actor,
  type Attack,
  type Element,
  type Game,
  type GameEvent,
  type Mode,
  type Reagent,
  type Role,
  type Spell,
} from '../src/model.ts'
import { actor, createBossPractice, createGame, step } from '../src/sim.ts'
import { clearProps } from './stageProps.ts'
import {
  BEATS,
  CRACK_STUN,
  DETONATION_BOOST,
  EXPOSED_BOOST,
  EXPOSED_SECONDS,
  MARK_SECONDS,
  RESIST_SCALE,
  WEAK_BOOST,
  matchup,
} from '../src/systems/rules.ts'
import { opening } from './climb.ts'

const RUNES: [Element, Reagent][] = [
  ['x', 'water'],
  ['b', 'fire'],
  ['y', 'spark'],
  ['a', 'growth'],
]
const GLANCE = horde.normal.glance
const near = (a: number, b: number, message?: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, message ?? `${a} is not ${b}`)

// Two humans in the open centre of a real map. The spawner is parked, so
// every monster, insect and teammate in a case is placed on purpose.
function court(mode: Mode = 'horde', role: Role = 'mage') {
  const game = createGame(mode, [
    { id: 'p', name: 'p', role, skin: 0 },
    { id: 'q', name: 'q', role: 'mage', skin: 0 },
  ])
  if (game.phase === 'intro') step(game, {}, game.timer)
  const world = ecs(game)
  world.remove(game.actors.slice(2))
  game.nextSpawn = 1e3
  clearProps(game)
  const [me, ally] = game.actors
  Object.assign(me, { x: 0, z: 4, dx: 0, dz: -1, invuln: 0 })
  Object.assign(ally, { x: 5, z: 4, dx: 0, dz: -1, invuln: 0 })
  return { game, world, me, ally }
}
// A real monster of the wave, held still so the aim line stays put.
function foe(game: Game, kind: EnemyKind, x = 0, z = -2, hp = 400) {
  const { name, role } = enemies[kind]
  const a = actor({ id: 'mob-' + ++game.seq, name, role, bot: true, skin: 0 }, { x, z }, kind, hp)
  a.armor = a.maxArmor = enemyArmor(kind, game.wave, 1)
  a.stun = 30
  return ecs(game).spawnFighter(a)
}
function bug(game: Game, x: number, z: number) {
  const id = ++game.seq
  return ecs(game).spawnBiter({
    id: 'mob-' + id,
    kind: 'roach',
    scale: roach.scale,
    x,
    z,
    y: 0,
    dx: 0,
    dz: 1,
    vx: 0,
    vy: 0,
    vz: 0,
    ...vitality(roach.hp),
    stun: 30,
    dash: 0,
    side: roachSide(id),
  })
}
// The previous step's events are still on the match. Start a fresh list.
function release(game: Game, a: Actor, spell: Spell, attack: Attack = 'light', charge = 0.5) {
  game.events = []
  a.queue = [...spell] as Element[]
  a.attack = attack
  a.charge = charge
  cast(game, a, attack)
  return game.events
}
// A beam lands inside the cast and an orb a moment later. Keep both.
function shoot(game: Game, a: Actor, spell: Spell, attack: Attack = 'light') {
  const events = [...release(game, a, spell, attack)]
  step(game, {}, 0.45)
  return events.concat(game.events)
}
// Double Fire from a Ranger arcs onto the centre line and splashes.
function lob(game: Game, a: Actor) {
  a.range = 6
  const events = [...release(game, a, 'bb')]
  step(game, {}, 1)
  return events.concat(game.events)
}
// Dry the court so only the mark, never a puddle, can set off the next hit.
function dry(game: Game) {
  ecs(game).clearSpells()
}
// Knockback carries a struck body away. Put it back on the aim line.
function park(a: Actor, x: number, z: number) {
  Object.assign(a, { x, z, vx: 0, vz: 0 })
}
const hits = (events: GameEvent[], target: Actor) =>
  events.filter((e) => e.kind === 'hit' && e.target === target.id)
const reactions = (events: GameEvent[]) => events.filter((e) => e.kind === 'reaction').map((e) => e.spell)
// Mage taps at half charge: an orb, or a beam for Spark.
const ORB = 20 + 18 * 0.5
// What a Mage's strip of water, fire or vines sets off.
const BLAST = ORB * 1.45
// A Ranger's dart keeps one shape for every element.
const DART = 18 + 16 * 0.5
const BEAM = 17 + 14 * 0.5

test('the counter wheel halves a matching element, boosts the one that beats it and flags both hits', () => {
  assert.deepEqual(BEATS, { water: 'fire', fire: 'growth', growth: 'spark', spark: 'water' })
  assert.deepEqual(
    (['grunt', 'brute', 'gunner', 'pouncer', 'arcwing', 'sower', 'monolith', 'hellbox'] as const).map(
      affinity,
    ),
    [undefined, undefined, 'fire', 'water', 'spark', 'growth', undefined, undefined],
  )
  let weak = 0,
    resisted = 0
  for (const kind of ['grunt', 'gunner', 'pouncer', 'arcwing', 'sower'] as const) {
    for (const [rune, element] of RUNES) {
      const { game, me } = court('horde', 'ranger')
      const target = foe(game, kind)
      const [hit, ...rest] = hits(shoot(game, me, rune), target)
      const own = affinity(kind)
      const verdict = own === element ? 'resist' : own && BEATS[element] === own ? 'weak' : undefined
      assert.equal(matchup(own, element), verdict)
      assert.equal(versus(kind, rune), verdict)
      assert.equal(rest.length, 0)
      near(
        hit.value!,
        (rune === 'y' ? BEAM * 0.85 : DART) * (verdict === 'weak' ? WEAK_BOOST : verdict ? RESIST_SCALE : 1),
        `${rune} on ${kind}`,
      )
      assert.equal(hit.weak, verdict === 'weak' ? true : undefined)
      assert.equal(hit.resist, verdict === 'resist' ? true : undefined)
      weak += +!!hit.weak
      resisted += +!!hit.resist
    }
  }
  assert.deepEqual([weak, resisted], [4, 4])
  // Ink carries no element, and a reaction is judged by its two ingredients.
  assert.equal(versus('gunner', 'ink'), undefined)
  assert.equal(versus('gunner', 'by', 'by'), undefined)
  assert.equal(versus('gunner', 'xb', 'xb'), 'weak')
  assert.equal(versus('sower', 'ba', 'ba'), 'weak')
  assert.equal(versus('sower', 'ya', 'ya'), undefined)
})

test('affinity belongs to Horde: the same shot is plain in training', () => {
  for (const kind of ['gunner', 'sower'] as const) {
    const { game, me } = court('training', 'ranger')
    const target = foe(game, kind)
    const [hit] = hits(shoot(game, me, 'b'), target)
    near(hit.value!, DART)
    assert.equal(hit.weak ?? hit.resist, undefined)
    assert.equal(target.mark, undefined)
  }
})

test('a sweep marks the monster beside insects and a teammate, then the mark refreshes and fades', () => {
  const { game, me, ally } = court('horde', 'warrior')
  Object.assign(me, { z: 3 })
  Object.assign(ally, { x: -1.2, z: 1.2 })
  const target = foe(game, 'grunt', 0, 1)
  const bugs = [bug(game, 0.6, 1.3), bug(game, 0.9, 0.8)]
  const shell = Object.keys(bugs[0])
  const events = [...release(game, me, 'b')]
  assert.deepEqual([target.mark, target.markTime], ['fire', MARK_SECONDS])
  assert.equal(hits(events, target).length, 1)
  // The insects die as they always did, and friendly fire leaves no mark.
  assert.deepEqual(
    bugs.map((b) => b.hp),
    [0, 0],
  )
  assert.equal(me.swarmKills, 2)
  assert.deepEqual(Object.keys(bugs[0]), shell)
  assert.ok(ally.hp < ally.maxHp && hits(events, ally)[0].friendly)
  assert.equal(ally.mark, undefined)
  assert.equal(me.mark, undefined)
  assert.deepEqual(reactions(events), [])

  const swing = (spell: Spell) => {
    dry(game)
    park(target, 0, 1)
    return reactions(release(game, me, spell))
  }
  step(game, {}, 1)
  near(target.markTime!, MARK_SECONDS - 1)
  assert.deepEqual(swing('b'), [])
  assert.deepEqual([target.mark, target.markTime], ['fire', MARK_SECONDS])
  step(game, {}, MARK_SECONDS - 0.1)
  assert.equal(target.mark, 'fire')
  step(game, {}, 0.2)
  assert.deepEqual([target.mark, target.markTime], [undefined, 0])
  // Too late: the same Spark that would have detonated only leaves a new mark.
  assert.deepEqual(swing('y'), [])
  assert.equal(target.mark, 'spark')
})

test('a splash of another element sets off a marked bystander, and an arc leaves a mark alone', () => {
  const { game, me } = court('horde', 'ranger')
  const marked = foe(game, 'grunt', 0.95, -2)
  me.x = 0.95
  shoot(game, me, 'x')
  assert.equal(marked.mark, 'water')
  dry(game)
  park(marked, 0.95, -2)
  const struck = foe(game, 'grunt', 0, -2)
  me.x = 0
  me.queue = ['b', 'b']
  me.range = 6
  me.attack = 'light'
  const snapshot = structuredClone(game)
  assert.equal(preview(game, me)!.mark.spell, 'xb')
  assert.deepEqual(game, snapshot)
  const events = lob(game, me)
  assert.deepEqual(reactions(events), ['xb'])
  assert.deepEqual([hits(events, struck).length, hits(events, marked).length], [1, 1])
  assert.deepEqual([struck.mark, marked.mark], [undefined, undefined])

  // Beyond the splash the same mark is out of reach, and the orb only primes.
  const far = court('horde', 'ranger')
  const distant = foe(far.game, 'grunt', 4.6, -2)
  const hit = foe(far.game, 'grunt', 0, -2)
  distant.mark = 'water'
  distant.markTime = 2
  assert.deepEqual(reactions(lob(far.game, far.me)), [])
  assert.deepEqual([hit.mark, distant.mark], ['fire', 'water'])

  // A Spark arc is conduction, not a strike. It neither primes nor detonates.
  const arc = court()
  const first = foe(arc.game, 'grunt')
  const linked = foe(arc.game, 'grunt', 3, -2)
  linked.mark = 'fire'
  linked.markTime = 2
  const beam = shoot(arc.game, arc.me, 'y')
  assert.deepEqual(reactions(beam), [])
  assert.ok(hits(beam, linked)[0].shock)
  assert.deepEqual([first.mark, linked.mark], ['spark', 'fire'])
})

test('Spark then Water and Growth then Fire detonate a marked monster in Horde only', () => {
  for (const [first, second, result] of [
    ['y', 'x', 'xy'],
    ['a', 'b', 'ba'],
  ] as const) {
    const { game, me } = court('horde', 'ranger')
    const target = foe(game, 'grunt')
    shoot(game, me, first)
    dry(game)
    const aimed = structuredClone(game)
    me.queue = [second]
    me.attack = 'light'
    const snapshot = structuredClone(game)
    assert.equal(preview(game, me)!.mark.spell, result)
    assert.deepEqual(game, snapshot, 'preview must not spend the mark')
    me.queue = []
    me.attack = null
    assert.deepEqual(game, aimed)
    const events = shoot(game, me, second)
    assert.deepEqual(reactions(events), [result])
    assert.equal(me.combo, result)
    near(hits(events, target)[0].value!, DART * DETONATION_BOOST)
    assert.equal(target.mark, undefined)

    for (const mode of ['pvp', 'training'] as const) {
      const other = court(mode, 'ranger')
      const victim = mode === 'pvp' ? other.ally : foe(other.game, 'grunt')
      if (mode === 'pvp') Object.assign(victim, { x: 0, z: -2, dz: 1 })
      const opening = shoot(other.game, other.me, first)
      assert.equal(hits(opening, victim).length, 1)
      dry(other.game)
      const followUp = shoot(other.game, other.me, second)
      assert.deepEqual(reactions(followUp), [], mode)
      near(hits(followUp, victim)[0].value!, DART)
      assert.equal(victim.mark, undefined)
    }
  }
})

test('a detonation spends every mark in the blast and cannot be repeated without a new one', () => {
  const { game, me } = court('horde', 'warrior')
  me.z = 3
  const targets = [foe(game, 'grunt', -0.6, 1), foe(game, 'grunt', 0.6, 1)]
  const cycle = (spell: Spell) => {
    dry(game)
    park(targets[0], -0.6, 1)
    park(targets[1], 0.6, 1)
    return [...release(game, me, spell)]
  }
  const plain = hits(cycle('b'), targets[0])[0].value!
  assert.deepEqual(
    targets.map((t) => t.mark),
    ['fire', 'fire'],
  )
  const blast = cycle('y')
  assert.deepEqual(reactions(blast), ['by'])
  assert.deepEqual(
    targets.map((t) => t.mark),
    [undefined, undefined],
  )
  assert.ok(hits(blast, targets[0])[0].value! > plain * 1.5)
  // Both still burn. That lingering status was enough to Flare again before.
  assert.ok(targets.every((t) => t.burn > 0))
  assert.deepEqual(reactions(cycle('y')), [])
  assert.deepEqual(
    targets.map((t) => t.mark),
    ['spark', 'spark'],
  )
  assert.deepEqual(reactions(cycle('y')), [])
  assert.deepEqual(reactions(cycle('b')), ['by'])

  // The drills keep the old rule and the old bonus.
  const drill = court('training', 'warrior')
  drill.me.z = 3
  const dummy = foe(drill.game, 'grunt', -0.6, 1)
  const again = (spell: Spell) => {
    dry(drill.game)
    park(dummy, -0.6, 1)
    return [...release(drill.game, drill.me, spell)]
  }
  again('b')
  const first = again('y')
  assert.deepEqual(reactions(first), ['by'])
  assert.deepEqual(reactions(again('y')), ['by'])
  assert.equal(dummy.mark, undefined)
  near(hits(blast, targets[0])[0].value! / hits(first, dummy)[0].value!, DETONATION_BOOST / REACTION_BOOST)
})

test('a prepared pool pays the Horde bonus, a soaked insect or a monster shot does not', () => {
  // The insect was spawned first, so the sweep meets its wet shell before
  // the monster. That is still the old status rule at the old bonus.
  const wet = court('horde', 'warrior')
  wet.me.z = 3
  const shell = bug(wet.game, 0.5, 1.4)
  shell.slow = 1
  const beside = foe(wet.game, 'grunt', 0, 1)
  const swarmed = [...release(wet.game, wet.me, 'y')]
  assert.deepEqual(reactions(swarmed), ['xy'])
  assert.equal(shell.hp, 0)

  const marked = court('horde', 'warrior')
  marked.me.z = 3
  const target = foe(marked.game, 'grunt', 0, 1)
  target.mark = 'water'
  target.markTime = 1
  const planned = [...release(marked.game, marked.me, 'y')]
  assert.deepEqual(reactions(planned), ['xy'])
  near(hits(planned, target)[0].value! / hits(swarmed, beside)[0].value!, DETONATION_BOOST / REACTION_BOOST)

  // A pool the team laid down is a plan too, with or without a mark.
  const surge = (mode: Mode) => {
    const { game, me } = court(mode)
    const soaked = foe(game, 'grunt', 0, -8)
    me.range = 6
    shoot(game, me, 'x', 'heavy')
    step(game, {}, 0.5)
    const [pool] = game.fields
    assert.equal(pool.kind, 'water')
    park(soaked, pool.x, pool.z)
    assert.equal(soaked.mark, undefined)
    const events = shoot(game, me, 'y')
    assert.deepEqual(reactions(events), ['xy'])
    return hits(events, soaked)[0].value!
  }
  near(surge('horde') / surge('training'), DETONATION_BOOST / REACTION_BOOST)

  // A Spit's stray bolt into a marked packmate is not the team's detonation.
  const stray = court()
  const packmate = foe(stray.game, 'grunt')
  const spit = foe(stray.game, 'gunner', 0, -8)
  packmate.mark = 'water'
  packmate.markTime = 2
  ecs(stray.game).spawnShot({
    id: ++stray.game.seq,
    owner: spit.id,
    spell: 'b',
    color: '#fff',
    heavy: false,
    charge: 0,
    x: 0,
    y: 1,
    z: -6,
    vx: 0,
    vy: 0,
    vz: 10,
    r: 0.19,
    life: 2,
    power: 10,
    splash: 0.53,
  })
  step(stray.game, {}, 0.6)
  assert.equal(stray.game.projectiles.length, 0)
  assert.deepEqual(reactions(stray.game.events), [])
  assert.equal(packmate.mark, 'water')
  assert.equal(packmate.hp, packmate.maxHp)
})

test('plating turns plain hits, a detonation strips it, and the crack stuns and exposes for a while', () => {
  const { game, me } = court()
  const brute = foe(game, 'brute')
  const armor = enemyArmor('brute', 1, 1)
  assert.deepEqual([brute.armor, brute.maxArmor, armor], [24, 24, 24])
  brute.stun = 0
  brute.cooldown = 99
  brute.root = 99

  const glance = shoot(game, me, 'y')
  near(hits(glance, brute)[0].value!, BEAM * GLANCE)
  assert.equal(brute.armor, armor)
  assert.equal(brute.mark, 'spark')
  assert.ok(!glance.some((e) => e.kind === 'crack'))

  // One planned reaction outweighs the plate. Its own damage is not glanced.
  const blast = shoot(game, me, 'x')
  assert.deepEqual(reactions(blast), ['xy'])
  near(hits(blast, brute)[0].value!, BLAST * DETONATION_BOOST)
  const cracks = blast.filter((e) => e.kind === 'crack')
  assert.equal(cracks.length, 1)
  assert.deepEqual([cracks[0].target, cracks[0].owner], [brute.id, me.id])
  assert.ok(blast.indexOf(cracks[0]) < blast.indexOf(hits(blast, brute)[0]))
  assert.equal(brute.armor, 0)
  // The orb landed partway through the step. Storm's own stun is shorter.
  assert.ok(brute.stun > CRACK_STUN - 0.45 && brute.stun <= CRACK_STUN)
  assert.ok(brute.exposed! > EXPOSED_SECONDS - 0.45 && brute.exposed! <= EXPOSED_SECONDS)

  dry(game)
  near(hits(shoot(game, me, 'ink'), brute)[0].value!, ORB * 0.8 * EXPOSED_BOOST)
  step(game, {}, EXPOSED_SECONDS)
  assert.equal(brute.exposed, 0)
  near(hits(shoot(game, me, 'ink'), brute)[0].value!, ORB * 0.8)
  // Only the boss grows its plate back.
  step(game, {}, 10)
  assert.deepEqual([brute.armor, brute.maxArmor, brute.rearm], [0, armor, 0])
})

test('a reaction chips thick plating by its damage and a weak plain hit by half of what it dealt', () => {
  const { game, me } = court()
  const thick = foe(game, 'brute')
  thick.armor = thick.maxArmor = 200
  shoot(game, me, 'y')
  const blast = shoot(game, me, 'x')
  const dealt = hits(blast, thick)[0].value!
  near(dealt, BLAST * DETONATION_BOOST)
  near(thick.armor!, 200 - dealt)
  assert.ok(!blast.some((e) => e.kind === 'crack'))

  // No plated kind has an affinity yet, so plate a Sower to pin the rule.
  const sower = foe(game, 'sower', 3, -2)
  sower.armor = sower.maxArmor = 30
  hurt(game, me.id, sower, 10, 'b', 0, -1)
  near(sower.maxHp - sower.hp, 10 * WEAK_BOOST * GLANCE)
  near(sower.armor!, 30 - (10 * WEAK_BOOST * GLANCE) / 2)
  hurt(game, me.id, sower, 10, 'a', 0, -1)
  near(sower.armor!, 30 - (10 * WEAK_BOOST * GLANCE) / 2)
  // A wall slam, a field or a chain link reaches the plate the same way.
  const before = sower.hp
  hurt(game, me.id, sower, 10, 'ink', 0, -1, { silent: true })
  near(before - sower.hp, 10 * GLANCE)
})

test('each link of a chain meets its own target: resisted, weak, or turned by plating', () => {
  const { game, me } = court()
  const first = foe(game, 'grunt')
  const pack = [foe(game, 'arcwing', 2, -2), foe(game, 'pouncer', -2, -2.5), foe(game, 'brute', 0, -5)]
  const events = shoot(game, me, 'yy')
  assert.deepEqual(reactions(events), [])
  const links = events.filter((e) => e.kind === 'hit' && e.shock && e.target !== first.id)
  assert.deepEqual(links.map((e) => e.target).sort(), pack.map((a) => a.id).sort())
  const scale = { arcwing: RESIST_SCALE, pouncer: WEAK_BOOST, brute: GLANCE }
  const direct = hits(events, first)[0].value!
  for (const [i, link] of links.entries()) {
    const target = pack.find((a) => a.id === link.target)!
    near(link.value!, direct * 0.56 * 0.86 ** i * scale[target.kind as keyof typeof scale])
    assert.deepEqual(
      [link.weak, link.resist],
      [target.kind === 'pouncer' || undefined, target.kind === 'arcwing' || undefined],
    )
    // An arc is not a strike of its own, so it leaves no mark behind.
    assert.equal(target.mark, undefined)
  }
  assert.equal(first.mark, 'spark')
  assert.equal(pack[2].armor, pack[2].maxArmor)
})

test('the practice Monolith spawns plated, cracks under detonations amid its brood and re-arms', () => {
  const game = createBossPractice({ id: 'p', name: 'p', role: 'warrior', skin: 0 }, 42)
  const [me, boss] = game.actors
  const plate = Math.round(enemyArmor('monolith', 3, 1) * horde.normal.hp * DRILL)
  assert.ok(plate > 0)
  assert.deepEqual([boss.armor, boss.maxArmor], [plate, plate])
  assert.deepEqual([me.armor, me.maxArmor], [0, 0])
  me.invuln = 60
  step(game, {}, 2.35)
  assert.ok(game.swarm.length >= 500)

  const strike = (spell: Spell) => {
    ecs(game).clearSpells()
    Object.assign(me, { x: boss.x, z: boss.z + 2.4, dx: 0, dz: -1 })
    return [...release(game, me, spell)]
  }
  const hp = boss.hp
  const glance = hits(strike('b'), boss)[0].value!
  near(hp - boss.hp, glance)
  let cracked: GameEvent | undefined
  for (let i = 0; i < 12 && !cracked; i++) {
    const before = boss.armor!
    const events = strike(i % 2 ? 'b' : 'y')
    assert.deepEqual(reactions(events), i % 2 ? [] : ['by'])
    if (i % 2) assert.equal(boss.armor, before)
    else assert.ok(boss.armor! < before && hits(events, boss)[0].value! > glance * 2)
    cracked = events.find((e) => e.kind === 'crack')
  }
  assert.equal(cracked?.target, boss.id)
  assert.deepEqual([boss.armor, boss.exposed, boss.rearm], [0, EXPOSED_SECONDS, enemies.monolith.rearm])
  assert.equal(boss.stun, enemies.monolith.crackStun)
  assert.ok(enemies.monolith.crackStun < CRACK_STUN)
  assert.ok(game.swarm.length > 0 && game.swarm.every((b) => !('armor' in b) && !('mark' in b)))

  step(game, {}, EXPOSED_SECONDS + 0.1 + (game.hitStop?.left ?? 0))
  assert.deepEqual([boss.armor, boss.exposed], [0, 0])
  assert.ok(boss.hp > 0)
  step(game, {}, enemies.monolith.rearm - EXPOSED_SECONDS)
  assert.deepEqual([boss.armor, boss.rearm], [plate, 0])
  const turned = strike('b')
  assert.ok(!turned.some((e) => e.kind === 'reaction'))
  near(hits(turned, boss)[0].value!, glance)
})

test('a real fourth wave arms its Blots by tier and leaves every other body bare', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const game = createGame(
      'horde',
      [{ id: 'p', name: 'p', role: 'mage', skin: 0 }],
      opening('Floodgate', 13),
      difficulty,
    )
    step(game, {}, game.timer)
    const world = ecs(game)
    for (let wave = 1; wave < 4; wave++) {
      world.remove(game.actors.slice(1))
      world.remove([...world.swarm])
      game.remaining = 0
      step(game, {}, 3.56)
    }
    assert.equal(game.wave, 4)
    let brute: Actor | undefined
    for (let i = 0; i < 1200 && !brute; i++) {
      game.actors[0].invuln = 1
      step(game, {}, 1 / 30)
      brute = game.actors.find((a) => a.kind === 'brute')
    }
    assert.ok(brute, 'a Blot is first sighted in wave four')
    const plate = Math.round(enemyArmor('brute', 4, 1) * horde[difficulty].hp)
    assert.deepEqual([brute.armor, brute.maxArmor], [plate, plate])
    assert.ok(game.actors.every((a) => a.kind === 'brute' || (a.armor === 0 && a.maxArmor === 0)))
  }
  assert.ok(enemyArmor('brute', 9, 1) > enemyArmor('brute', 1, 1))
  assert.ok(enemyArmor('monolith', 3, 4) > enemyArmor('monolith', 3, 1))
  assert.equal(enemyArmor('grunt', 9, 4), 0)
})

test('a burn ticks against affinity like the fire that lit it', () => {
  const lit = (mode: Mode) => {
    const { game, me } = court(mode)
    const pack = (['grunt', 'gunner', 'sower'] as const).map((kind, i) => foe(game, kind, 3 * i - 3, -3))
    for (const a of pack) Object.assign(a, { burn: 1, burnBy: me.id })
    step(game, {}, 0.5)
    return pack.map((a) => a.maxHp - a.hp)
  }
  const [plain, resisted, weak] = lit('horde')
  near(plain, 3)
  near(resisted, 3 * RESIST_SCALE)
  near(weak, 3 * WEAK_BOOST)
  for (const loss of lit('training')) near(loss, 3)
})

test('insects ignore marks, affinity and plating', () => {
  const { game, me } = court()
  const shell = bug(game, 2, -2)
  const keys = Object.keys(shell)
  hurt(game, me.id, shell, 0.25, 'b', 0, -1)
  assert.equal(shell.hp, 0.75)
  hurt(game, me.id, shell, 0.25, 'xb', 0, -1, {
    strike: { owner: me.id, spell: 'xb', power: 1, heavy: false, charge: 0, dx: 0, dz: -1, reaction: 'xb' },
  })
  assert.equal(shell.hp, 0.5)
  assert.deepEqual(Object.keys(shell), keys)
  assert.equal(me.damage, 0.5)
  assert.ok(!game.events.some((e) => e.kind === 'hit' || e.kind === 'crack'))
})

test('marks, plating and an open crack replay exactly from a cloned match', () => {
  const { game, me, ally } = court()
  const pouncer = foe(game, 'pouncer', -2, -2)
  const brute = foe(game, 'brute', 2, -3)
  const spit = foe(game, 'gunner', 0, -7)
  for (const a of [pouncer, brute, spit]) a.stun = 0
  for (let i = 0; i < 24; i++) bug(game, -3 + 0.25 * i, -4).stun = 0
  me.invuln = ally.invuln = 30
  // Alternate Spark and Water at whichever monster is closest.
  const play = (g: Game, seconds: number) => {
    const seen: GameEvent[] = []
    for (let t = 0; t < seconds; t += 1 / 30) {
      const [hero] = g.actors
      const target = g.actors
        .filter((a) => a.kind !== 'player' && a.hp > 0)
        .sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z))[0]
      const ax = target ? target.x - hero.x : 0,
        az = target ? target.z - hero.z : -1
      const beat = Math.floor(g.time * 2)
      const tap = g.time * 2 - beat < 0.2
      step(
        g,
        {
          p: {
            mx: 0,
            mz: 0,
            ax,
            az,
            press: tap && !hero.queue.length ? [beat % 2 ? 'x' : 'y'] : [],
            light: tap,
            heavy: false,
            dash: false,
            clear: false,
          },
        },
        1 / 30,
      )
      seen.push(...g.events)
    }
    return seen
  }
  const opening = play(game, 4)
  assert.ok(opening.some((e) => e.kind === 'reaction'))
  assert.ok(opening.some((e) => e.kind === 'hit' && (e.weak || e.resist)))
  assert.ok(game.actors.some((a) => a.mark || a.exposed || (a.maxArmor && a.armor! < a.maxArmor)))
  const resumed = structuredClone(game)
  assert.deepEqual(
    ecs(resumed).bodies.map((a) => a.id),
    ecs(game).bodies.map((a) => a.id),
  )
  const live = play(game, 4)
  const replay = play(resumed, 4)
  assert.deepEqual(replay, live)
  assert.deepEqual(resumed, game)
})

test('one primer and a favourite rune: the pool a blast leaves behind cannot set off the next', () => {
  for (const [first, second, result] of [
    ['b', 'y', 'by'],
    ['b', 'a', 'ba'],
    ['y', 'x', 'xy'],
  ] as const) {
    for (const role of ['mage', 'ranger', 'warrior'] as const) {
      const spam = (mode: Mode) => {
        const { game, me } = court(mode, role)
        const blade = role === 'warrior'
        if (blade) me.z = 3
        const target = foe(game, 'grunt', 0, blade ? 1 : -2, 4000)
        shoot(game, me, first)
        const seen: string[][] = []
        for (let i = 0; i < 6; i++) {
          park(target, 0, blade ? 1 : -2)
          seen.push(reactions(shoot(game, me, second)))
        }
        return { game, seen }
      }
      // Nothing is dried here. The first blast leaves its own fire or storm.
      const { game, seen } = spam('horde')
      assert.deepEqual(seen, [[result], [], [], [], [], []], `${first} then ${second}, ${role}`)
      assert.ok(game.paint.some((p) => p.spell === result))
      // The drills keep every pool live, so the same habit keeps reacting.
      const drill = spam('training')
      if (first === 'b')
        assert.ok(drill.seen.filter((r) => r.length).length > 1, `${first} then ${second}, ${role}, training`)
      assert.ok(drill.game.fields.every((f) => !('spent' in f)))
    }
  }

  // A Flare cast from the bar leaves a live pool: a plan, good for one blast.
  const { game, me } = court()
  me.range = 6
  shoot(game, me, 'by', 'heavy')
  step(game, {}, 0.5)
  const [pool] = game.fields
  assert.deepEqual([pool.spell, pool.kind, pool.spent], ['by', 'fire', undefined])
  const target = foe(game, 'grunt', pool.x, pool.z, 4000)
  const blast = shoot(game, me, 'y')
  assert.deepEqual(reactions(blast), ['by'])
  near(hits(blast, target)[0].value!, BEAM * DETONATION_BOOST)
  assert.ok(game.fields.length > 0 && game.fields.every((f) => f.spent))
  // Spent ground still burns whoever stands in it.
  const hp = target.hp
  target.burn = 0
  step(game, {}, 0.3)
  assert.ok(target.hp < hp)
  park(target, pool.x, pool.z)
  assert.deepEqual(reactions(shoot(game, me, 'y')), [])
})

test('the Horde payoff lands on monsters only: a teammate and an insect in the blast take the old bonus', () => {
  const { game, me, ally } = court()
  const target = foe(game, 'grunt')
  target.mark = 'water'
  target.markTime = 1
  const beside = foe(game, 'grunt', 1.2, -2.4)
  const shell = bug(game, -1.2, -2.4)
  shell.hp = 500
  Object.assign(ally, { x: 0, z: -3.3 })
  const events = release(game, me, 'y')
  assert.deepEqual(reactions(events), ['xy'])
  const blast = events.find((e) => e.kind === 'impact')!
  const share = (a: { x: number; z: number }) =>
    1 - 0.5 * Math.min(1, Math.hypot(a.x - blast.x, a.z - blast.z) / blast.r)
  near(hits(events, target)[0].value!, BEAM * DETONATION_BOOST)
  near(hits(events, beside)[0].value!, BEAM * DETONATION_BOOST * share(beside))
  near(500 - shell.hp, BEAM * REACTION_BOOST * share(shell))
  const [burned] = hits(events, ally)
  assert.ok(burned.friendly)
  near(burned.value!, BEAM * REACTION_BOOST * share(ally) * 0.28)

  // An arc out of a planned Storm pays a monster the same way.
  const far = court()
  const first = foe(far.game, 'grunt')
  first.mark = 'water'
  first.markTime = 1
  const linked = foe(far.game, 'grunt', 0, -7)
  const insect = bug(far.game, 4.5, -2)
  insect.hp = 500
  const arcs = release(far.game, far.me, 'y')
  const links = arcs.filter((e) => e.kind === 'chain').map((e) => e.target)
  const at = (id: string) => BEAM * 0.56 * 0.86 ** links.indexOf(id)
  assert.deepEqual([...links].sort(), [insect.id, linked.id].sort())
  near(hits(arcs, linked)[0].value!, at(linked.id) * DETONATION_BOOST)
  near(500 - insect.hp, at(insect.id) * REACTION_BOOST)
})

test('a hazard only detonates a mark its own outline reaches', () => {
  let rim = 0
  for (const spell of ['bbb', 'xxx', 'aaa', 'yyy'] as const) {
    for (let k = 0; k < 24; k++) {
      const { game } = court()
      const target = foe(game, 'grunt', 0, 0)
      const turn = (k / 24) * Math.PI * 2
      // Inside the circle around the meteor, where its outline may fall short.
      const d = 2.4 + radius(target) - 0.03
      Object.assign(target, { x: Math.sin(turn) * d, z: Math.cos(turn) * d })
      target.mark = spell === 'xxx' ? 'fire' : 'water'
      target.markTime = 2
      ecs(game).spawnMark({
        id: ++game.seq,
        owner: 'p',
        kind: 'meteor',
        spell,
        color: '#fff',
        r: 2.4,
        life: 0.001,
        duration: 1,
        dx: 0,
        dz: -1,
        power: 30,
        heavy: false,
        charge: 0.5,
        x: 0,
        z: 0,
      })
      step(game, {}, 1 / 60)
      const struck = hits(game.events, target).length > 0
      assert.equal(reactions(game.events).length > 0, struck, `${spell} at ${k}`)
      assert.equal(target.mark === undefined, struck)
      rim += +!struck
    }
  }
  assert.ok(rim > 0 && rim < 96)
})

test('Growth drinks what the hit dealt, and a slam is judged like the blast that threw the body', () => {
  const sip = (kind: EnemyKind, mode: Mode = 'horde') => {
    const { game, me } = court(mode, 'ranger')
    const target = foe(game, kind)
    me.hp = 50
    const events = shoot(game, me, 'a')
    const dealt = hits(events, target)[0].value!
    near(events.find((e) => e.kind === 'heal')!.value!, dealt * 0.19, kind)
    return dealt
  }
  near(sip('grunt'), DART)
  near(sip('sower'), DART * RESIST_SCALE)
  near(sip('arcwing'), DART * WEAK_BOOST)
  near(sip('brute'), DART * GLANCE)
  near(sip('sower', 'training'), DART)

  // A heavy spin throws a body. Only a blast leaves its name on the launch.
  const blade = court('horde', 'warrior')
  blade.me.z = 3
  const thrown = foe(blade.game, 'grunt', 0, 1)
  assert.deepEqual(reactions(release(blade.game, blade.me, 'by', 'heavy')), [])
  assert.deepEqual(Object.keys(thrown.launch!), ['owner', 'spell', 'until'])
  dry(blade.game)
  park(thrown, 0, 1)
  assert.deepEqual(reactions(release(blade.game, blade.me, 'y', 'heavy')), ['by'])
  assert.equal(thrown.launch!.reaction, 'by')

  // The wall hit of such a launch, as the motion system issues it.
  const { game, me } = court('horde', 'ranger')
  const spit = foe(game, 'gunner')
  const brute = foe(game, 'brute', 3, -2)
  game.events = []
  hurt(game, me.id, spit, 10, 'by', 0, -1, { reaction: 'by' })
  hurt(game, me.id, brute, 10, 'by', 0, -1, { reaction: 'by' })
  assert.deepEqual(
    game.events.filter((e) => e.kind === 'hit').map((e) => [e.value, e.resist]),
    [
      [10, undefined],
      [10, undefined],
    ],
  )
  near(brute.armor!, brute.maxArmor! - 10)
  // The same slam out of a plain Explosion from the bar is still a fire hit.
  hurt(game, me.id, spit, 10, 'by', 0, -1)
  assert.equal(game.events.at(-1)!.resist, true)
})

test('plating is kinder on the easy tier', () => {
  assert.ok(horde.easy.glance > horde.normal.glance && horde.normal.glance === horde.hard.glance)
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const { game, me } = court()
    game.difficulty = difficulty
    const brute = foe(game, 'brute')
    near(hits(shoot(game, me, 'y'), brute)[0].value!, BEAM * horde[difficulty].glance)
    assert.equal(brute.armor, brute.maxArmor)
  }
})
