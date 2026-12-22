import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { reagent } from '../src/alchemy.ts'
import { ecs } from '../src/ecs/world.ts'
import { affinity, enemies, enemyArmor, enemyHp, horde, type EnemyKind } from '../src/enemies.ts'
import { idle, lane, type Actor, type Element, type Game, type Reagent, type Role } from '../src/model.ts'
import { actor, createGame, step } from '../src/sim.ts'
import { BEATS } from '../src/systems/rules.ts'

// A balance check on Horde's mark and detonate rules, not a unit test. One
// scripted hero fights real monsters with light taps and auto-aim, and ways
// of choosing the next rune are timed against each other. The margins are
// wide on purpose. If one fails, retune the rules rather than the margin.
// Print every measurement with:
//   HORDE_TABLE=1 vp test run --dir tests horde-strategy --reporter=verbose
const ROLES: Role[] = ['mage', 'ranger', 'warrior']
const RUNES: Element[] = ['x', 'b', 'y', 'a']
const RUNE: Record<Reagent, Element> = { water: 'x', fire: 'b', spark: 'y', growth: 'a' }
const AFFINE: EnemyKind[] = ['gunner', 'pouncer', 'arcwing', 'sower']
const DT = 1 / 60
const LIMIT = 90

type Policy = (game: Game, me: Actor, focus: Actor) => Element

const own = (focus: Actor) => affinity(focus.kind as EnemyKind)
const counter = (focus: Actor) => RUNES.find((rune) => BEATS[reagent(rune)!] === own(focus))

// PLAN opens on the rune its target is weak to, or Fire, and sets the mark
// off with a second rune: Storm after Water or Spark, Wildfire otherwise.
const SECOND: Record<Element, Element> = { x: 'y', y: 'x', b: 'a', a: 'b' }
const PLAN: Policy = (game, me, focus) => {
  const open = counter(focus) ?? 'b'
  // An orb still in the air will have marked or spent the target on arrival.
  let mark = focus.mark
  for (const shot of game.projectiles) {
    if (shot.owner !== me.id || shot.life <= 0) continue
    const element = reagent(shot.spell)
    mark = mark && mark !== element ? undefined : element
  }
  return !mark || RUNE[mark] !== open ? open : SECOND[open]
}
const policies = {
  PLAN,
  // SPAM taps one rune for the whole fight.
  x: () => 'x',
  b: () => 'b',
  y: () => 'y',
  a: () => 'a',
  // One Fire, then a single rune for the rest of the fight.
  'b>y': (_game, me) => (me.casts ? 'y' : 'b'),
  'b>a': (_game, me) => (me.casts ? 'a' : 'b'),
  // Affine targets only: always the rune it is weak to, or the one it shrugs off.
  COUNTER: (_game, _me, focus) => counter(focus)!,
  RESISTED: (_game, _me, focus) => RUNE[own(focus)!],
} satisfies Record<string, Policy>
type Name = keyof typeof policies
const LABELS: Partial<Record<Name, string>> = {
  x: 'Water',
  b: 'Fire',
  y: 'Spark',
  a: 'Growth',
  'b>y': 'Fire then Spark',
  'b>a': 'Fire then Growth',
}

function nearest(game: Game, me: Actor) {
  let best = Infinity,
    focus: Actor | undefined
  for (const a of ecs(game).monsters) {
    const d = Math.hypot(a.x - me.x, a.z - me.z)
    if (a.hp > 0 && d < best) {
      best = d
      focus = a
    }
  }
  return focus
}

// Every policy shares the footwork: close to working range, then stand and
// tap as fast as the cooldown allows. The hero is topped up after each step,
// so a slow policy is timed to the end instead of dying early.
function fight(game: Game, policy: Policy) {
  const me = game.actors[0]
  const melee = me.role === 'warrior'
  let taken = 0
  for (let focus = nearest(game, me); focus; focus = nearest(game, me)) {
    assert.ok(game.time < LIMIT && game.phase === 'playing', 'the fight must finish')
    const input = idle()
    const dx = focus.x - me.x,
      dz = focus.z - me.z
    const d = Math.hypot(dx, dz)
    // A Mage's strips are shorter than an orb, so it steps in for those.
    const rune = me.attack ? me.queue[0] : policy(game, me, focus)
    const strip = me.role === 'mage' && rune ? lane(rune, false, 0) : undefined
    const reach = melee ? 3.2 : strip ? strip.length : 8.5
    if (d > (melee ? 2.4 : Math.min(7, reach * 0.8))) {
      input.mx = dx / d
      input.mz = dz / d
    }
    if (!me.attack && d < reach) {
      input.press = [rune!]
      input.light = true
    }
    step(game, { [me.id]: input }, DT)
    taken += me.maxHp - me.hp
    me.hp = me.maxHp
  }
  return { time: game.time, taken, casts: me.casts }
}
type Result = ReturnType<typeof fight>
const total = (results: Result[]) =>
  results.reduce((sum, r) => ({
    time: sum.time + r.time,
    taken: sum.taken + r.taken,
    casts: sum.casts + r.casts,
  }))

const hero = (role: Role) => ({ id: 'p', name: 'p', role, skin: 0 })
// The opening pack of the first wave, exactly as the match deals it:
// Smudges and one Pouncer. Reinforcements are held back.
function pack(role: Role, seed: number) {
  const game = createGame('horde', [hero(role)], seed)
  step(game, {}, game.timer)
  game.nextSpawn = 1e3
  return game
}
// One monster on the open centre court, built the way the wave spawner
// builds it for a lone hero on the normal tier.
function duel(role: Role, kind: EnemyKind, wave: number) {
  const game = createGame('horde', [hero(role)])
  step(game, {}, game.timer)
  const world = ecs(game)
  world.remove(game.actors.slice(1))
  game.nextSpawn = 1e3
  game.wave = wave
  Object.assign(game.actors[0], { x: 0, z: 4, dx: 0, dz: -1 })
  const { name, role: job } = enemies[kind]
  const tier = horde[game.difficulty].hp
  const foe = actor(
    { id: 'mob-' + ++game.seq, name, role: job, bot: true, skin: 0 },
    { x: 0, z: role === 'warrior' ? 1.5 : -2 },
    kind,
    Math.round(enemyHp(kind, wave, 1) * tier),
  )
  foe.armor = foe.maxArmor = Math.round(enemyArmor(kind, wave, 1) * tier)
  world.spawnFighter(foe)
  return game
}

const SEEDS = [1, 2, 3, 4, 5, 6]
const scenes = {
  pack: (role: Role, policy: Policy) => total(SEEDS.map((seed) => fight(pack(role, seed), policy))),
  blot: (role: Role, policy: Policy) => fight(duel(role, 'brute', 2), policy),
  boss: (role: Role, policy: Policy) => fight(duel(role, 'monolith', 3), policy),
  // Every fixed rune meets one weak, one resisting and two indifferent bodies.
  // Wave 4 of seven floors has grown about as far as wave 3 of the first five.
  affine: (role: Role, policy: Policy) => total(AFFINE.map((kind) => fight(duel(role, kind, 4), policy))),
}
type Scene = keyof typeof scenes

const memo = new Map<string, Result>()
function measure(scene: Scene, role: Role, name: Name) {
  const key = `${scene} ${role} ${name}`
  let result = memo.get(key)
  if (!result) memo.set(key, (result = scenes[scene](role, policies[name])))
  return result
}
// `slow` must take at least `margin` times as long as `fast`. Returns the
// shortfall, so one run lists every matchup that misses.
function slower(scene: Scene, role: Role, slow: Name, fast: Name, margin: number) {
  const a = measure(scene, role, slow).time,
    b = measure(scene, role, fast).time
  if (a >= b * margin) return []
  const label = (name: Name, time: number) => `${LABELS[name] ?? name} ${time.toFixed(2)}s`
  return [`${scene}, ${role}: ${label(slow, a)} is ${(a / b).toFixed(2)}x ${label(fast, b)}, want ${margin}x`]
}

test('a plan breaks a Blot and the Monolith far sooner than any one rune', () => {
  const short = (['blot', 'boss'] as const).flatMap((scene) =>
    ROLES.flatMap((role) => RUNES.flatMap((rune) => slower(scene, role, rune, 'PLAN', 1.3))),
  )
  assert.deepEqual(short, [])
})

// A Blot cracks on the first blast, so only the Monolith can tell a plan
// from one primer and a favourite rune.
test('each blast needs a fresh mark: one Fire and then a single rune is no faster than the plan', () => {
  const short = ROLES.flatMap((role) =>
    (['b>y', 'b>a'] as const).flatMap((primed) => slower('boss', role, primed, 'PLAN', 1)),
  )
  assert.deepEqual(short, [])
})

test('reading affinities beats any one rune, and the resisted rune is clearly the worst choice', () => {
  const short = ROLES.flatMap((role) => {
    const blind = RUNES.reduce((sum, rune) => sum + measure('affine', role, rune).time, 0) / RUNES.length
    const resisted = measure('affine', role, 'RESISTED').time
    return [
      ...RUNES.flatMap((rune) => slower('affine', role, rune, 'PLAN', 1.3)),
      ...RUNES.flatMap((rune) => slower('affine', role, 'RESISTED', rune, 1)),
      ...slower('affine', role, 'RESISTED', 'COUNTER', 1.3),
      ...(resisted >= blind * 1.3
        ? []
        : [`affine, ${role}: resisted ${resisted.toFixed(2)}s, a rune picked blind ${blind.toFixed(2)}s`]),
    ]
  })
  assert.deepEqual(short, [])
})

test('tapping Fire still clears the opening Smudges about as fast as the plan', () => {
  assert.deepEqual(
    ROLES.flatMap((role) => slower('pack', role, 'PLAN', 'b', 1 / 1.25)),
    [],
  )
})

test('every fight finishes, and the table of times, casts and damage taken prints on request', () => {
  const table: Record<string, Record<string, string>> = {}
  for (const scene of Object.keys(scenes) as Scene[]) {
    for (const role of ROLES) {
      const row: Record<string, string> = (table[`${scene} ${role}`] = {})
      for (const name of Object.keys(policies) as Name[]) {
        if (scene !== 'affine' && (name === 'COUNTER' || name === 'RESISTED')) continue
        const { time, casts, taken } = measure(scene, role, name)
        row[name] = `${time.toFixed(2)}s ${casts}c -${Math.round(taken)}hp`
      }
    }
  }
  if (process.env.HORDE_TABLE) console.table(table)
})
