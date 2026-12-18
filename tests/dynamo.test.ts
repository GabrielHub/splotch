import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { cast, hurt } from '../src/combat.ts'
import { radius } from '../src/collision.ts'
import { ecs, type PropRow } from '../src/ecs/world.ts'
import { enemies, roach } from '../src/enemies.ts'
import {
  roachSide,
  vitality,
  type Actor,
  type Difficulty,
  type Element,
  type Game,
  type Player,
} from '../src/model.ts'
import { actor, createGame, step } from '../src/sim.ts'
import { bossRun } from './bossRun.ts'
import { busy, propsOf, type Boss } from '../src/systems/bosses/index.ts'
import { beams, circuit, DYNAMO, dynamo, offLine } from '../src/systems/bosses/dynamo.ts'
import { RESIST_SCALE, WEAK_BOOST } from '../src/systems/rules.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 0, role: 'warrior' }
const mate: Player = { id: 'q', name: 'Ivy', skin: 1, role: 'mage' }
const far: Player = { id: 'r', name: 'Rue', skin: 2, role: 'ranger' }
const dt = 1 / 30
const run = (game: Game, seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += dt) step(game, {}, dt)
}

// Dynamo with its pylons and no escort. The spawner is parked, so every
// monster and insect in a case is placed on purpose.
function arena(roster: Player[] = [me, mate], difficulty: Difficulty = 'normal', escort = false) {
  const game = bossRun('dynamo', roster, 3, difficulty)
  const world = ecs(game)
  const boss = game.actors.find((a) => a.kind === 'dynamo') as Boss<'dynamo'>
  if (!escort) {
    world.remove(world.monsters.filter((a) => a !== boss))
    game.nextSpawn = 1e9
  }
  boss.cooldown = 1e9
  const players = roster.map((p) => world.fighter(p.id)!)
  for (const a of players) a.invuln = 0
  return { game, world, boss, players }
}
function grunt(game: Game, x: number, z: number) {
  const a = actor(
    { id: 'mob-' + ++game.seq, name: 'Smudge', role: 'warrior', bot: true, skin: 0 },
    { x, z },
    'grunt',
    400,
  )
  a.stun = 1e3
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
    stun: 1e3,
    dash: 0,
    side: roachSide(id),
  })
}
const pylons = (game: Game, boss: Actor) => [...propsOf(game, boss)]
const fell = (game: Game, ps: readonly PropRow[]) => {
  for (const p of ps) hurt(game, 'p', p, 1e5, 'a', 0, 1)
  step(game, {}, dt)
}
// Run until the next volley and return its zaps and every hit the boss landed.
function volley(game: Game, boss: Boss<'dynamo'>) {
  boss.dynamo.next = game.time
  const zaps = [],
    hits = []
  let telegraph = 0
  for (let i = 0; i < 600 && !zaps.length; i++) {
    step(game, {}, dt)
    if (boss.dynamo.beam > 0) telegraph += dt
    for (const e of game.events) {
      if (e.kind === 'zap') zaps.push(e)
      if (e.kind === 'hit' && e.owner === boss.id) hits.push(e)
    }
  }
  return { zaps, hits, telegraph }
}

test('Dynamo arrives with its pylons standing, one fewer for a lone player', () => {
  const game = bossRun('dynamo', [mate])
  const dynamo = game.actors.find((a) => a.kind === 'dynamo')!
  assert.ok(dynamo.dynamo && ecs(game).gimmicks.dynamo.some((b) => b === dynamo))
  const pylons = ecs(game).props.filter((p) => p.prop.owner === dynamo.id)
  assert.ok(pylons.length === DYNAMO.pylons - 1 && pylons.every((p) => p.kind === 'pylon'))
  // Well inside the rim, where the HUD covers the shared camera.
  assert.ok(pylons.every((p) => Math.hypot(p.x, p.z) <= 7.5))
  assert.equal(dynamo.dynamo.pylons, pylons.length)
})

test('while a pylon stands Dynamo takes a sliver, reads resisted and can be neither marked nor cracked', () => {
  const { game, boss, players } = arena()
  const [hero] = players
  const [pylon] = pylons(game, boss)
  // Growth is Dynamo's weakness, yet only a sliver gets through, and the hit reads resisted.
  game.events = []
  let hp = boss.hp
  hurt(game, hero.id, boss, 100, 'a', 0, 1)
  assert.ok(Math.abs(hp - boss.hp - 100 * WEAK_BOOST * DYNAMO.sliver) < 1e-6)
  const shot = game.events.find((e) => e.kind === 'hit' && e.target === boss.id)!
  assert.ok(shot.resist && !shot.weak)
  // A reaction neither wears the plating nor cracks it.
  const armor = boss.armor
  hurt(game, hero.id, boss, 500, 'ba', 0, 1, { reaction: 'ba' })
  assert.equal(boss.armor, armor)
  assert.equal(boss.exposed, 0)
  assert.ok(!game.events.some((e) => e.kind === 'crack'))
  // A pylon shares the affinity and takes the full weak hit.
  hp = pylon.hp
  hurt(game, hero.id, pylon, 20, 'a', 0, 1)
  assert.ok(Math.abs(hp - pylon.hp - 20 * WEAK_BOOST) < 1e-6)
  // One sweep across Dynamo and a grunt marks only the grunt.
  Object.assign(hero, { x: boss.x, z: boss.z + 2.2, dx: 0, dz: -1 })
  const beside = grunt(game, boss.x + 1, boss.z + 1.2)
  hero.queue = ['a'] as Element[]
  hero.attack = 'light'
  hero.charge = 0.5
  const before = boss.hp
  cast(game, hero, 'light')
  assert.ok(beside.hp < beside.maxHp && boss.hp < before)
  assert.equal(beside.mark, 'growth')
  assert.equal(boss.mark, undefined)
})

test('beams join neighbouring pylons, hit each player on a line once, and fewer pylons fire fewer', () => {
  const { game, world, boss, players } = arena([me, mate, far])
  const [hero, ally, safe] = players
  const ring = [...circuit(pylons(game, boss))]
  assert.ok(ring.length >= 3)
  const [a, b, c] = ring
  // The hero mid-line, the ally in the corner where two lines meet, one player clear.
  Object.assign(hero, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })
  const inward = { x: (a.x + c.x) / 2 - b.x, z: (a.z + c.z) / 2 - b.z }
  const l = Math.hypot(inward.x, inward.z)
  Object.assign(ally, { x: b.x + (inward.x / l) * 1.2, z: b.z + (inward.z / l) * 1.2 })
  Object.assign(safe, { x: boss.x, z: boss.z + 3 })
  for (let i = 0; i < ring.length; i++)
    assert.ok(offLine(safe, ring[i], ring[(i + 1) % ring.length]) > DYNAMO.beam.width + 1)
  // A monster and an insect on the same line are left alone.
  const bystander = grunt(game, a.x + (b.x - a.x) * 0.3, a.z + (b.z - a.z) * 0.3)
  const insect = bug(game, a.x + (b.x - a.x) * 0.7, a.z + (b.z - a.z) * 0.7)
  const { zaps, hits, telegraph } = volley(game, boss)
  // The telegraph runs its full time, then one zap per neighbouring pair.
  assert.ok(Math.abs(telegraph - DYNAMO.beam.telegraph * 1.12) < 2 * dt)
  assert.equal(zaps.length, beams(ring.length))
  assert.deepEqual(
    zaps.map((z) => z.target),
    ring.map((_, i) => ring[(i + 1) % ring.length].id),
  )
  assert.deepEqual(hits.map((h) => h.target).sort(), [hero.id, ally.id].sort())
  assert.ok(hero.stun > 0 && ally.stun > 0 && safe.stun === 0)
  assert.equal(safe.hp, safe.maxHp)
  assert.equal(bystander.hp, bystander.maxHp)
  assert.ok(insect.hp > 0 && world.swarm.includes(insect))
  // A pylon falling mid-telegraph starts the warning over for the line that is
  // left. Two pylons make one line, one pylon makes none.
  boss.dynamo.next = game.time
  run(game, 1)
  assert.ok(boss.dynamo.beam > 0)
  fell(game, ring.slice(2))
  assert.ok(Math.abs(boss.dynamo.beam - DYNAMO.beam.telegraph * 1.12) < 2 * dt)
  assert.equal(volley(game, boss).zaps.length, 1)
  fell(game, ring.slice(1, 2))
  boss.dynamo.next = game.time
  run(game, 3)
  assert.equal(boss.dynamo.beam, 0)
})

test('the last pylon overloads Dynamo open, then it raises a new set elsewhere', () => {
  const { game, boss } = arena()
  const old = pylons(game, boss)
  const window = DYNAMO.overload * 1.12
  game.events = []
  fell(game, old)
  assert.ok(game.events.some((e) => e.kind === 'overload' && e.target === boss.id))
  assert.ok(game.events.some((e) => e.kind === 'crack' && e.target === boss.id))
  assert.ok(Math.abs(boss.dynamo.overload - window) < 2 * dt)
  assert.ok(busy(boss) && boss.stun > window - 2 * dt && boss.exposed! > window - 2 * dt)
  assert.equal(boss.armor, 0)
  // Open: a resisted Spark hit lands in full, with the exposed bonus.
  const hp = boss.hp
  hurt(game, 'p', boss, 100, 'y', 0, 1)
  assert.ok(hp - boss.hp > 100 * RESIST_SCALE)
  const at = { x: boss.x, z: boss.z }
  run(game, window - 0.5)
  assert.deepEqual({ x: boss.x, z: boss.z }, at)
  assert.equal(pylons(game, boss).length, 0)
  run(game, 0.6)
  // A fresh set, every pylon clear of where the last set stood.
  const fresh = pylons(game, boss)
  assert.equal(fresh.length, old.length)
  assert.equal(boss.dynamo.pylons, fresh.length)
  assert.ok(!busy(boss) && boss.dynamo.overload === 0)
  for (const p of fresh)
    for (const q of old) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 1.5, `${p.id} ${q.id}`)
  assert.ok(boss.armor! > 0)
})

test('Easy gives longer beam telegraphs and overload windows, and more players raise more pylons', () => {
  const seen = (difficulty: Difficulty) => {
    const { game, boss } = arena([me, mate], difficulty)
    const { telegraph } = volley(game, boss)
    fell(game, pylons(game, boss))
    return { telegraph, open: boss.dynamo.overload }
  }
  const easy = seen('easy'),
    normal = seen('normal'),
    hard = seen('hard')
  assert.ok(easy.telegraph > normal.telegraph && normal.telegraph > hard.telegraph)
  assert.ok(easy.open > normal.open && normal.open > hard.open)
  const pair = arena()
  const crowd = arena([me, mate, far, { ...far, id: 's' }])
  assert.equal(pair.boss.dynamo.pylons, DYNAMO.pylons)
  assert.equal(crowd.boss.dynamo.pylons, DYNAMO.pylons + 1)
  assert.ok(pylons(crowd.game, crowd.boss)[0].maxHp > pylons(pair.game, pair.boss)[0].maxHp)
})

test('team bots split over the pylons, step off a telegraphed line and turn on Dynamo when it opens', () => {
  const bots = [me, mate, far].map((p) => ({ ...p, bot: true }))
  const { game, boss, players } = arena(bots)
  const ring = [...circuit(pylons(game, boss))]
  for (const a of players) Object.assign(a, { x: 0, z: 0 })
  const picks = players.map((a) => dynamo.bot!(game, boss, a, boss)!.target)
  assert.equal(new Set(picks).size, players.length)
  assert.ok(picks.every((t) => ring.includes(t as PropRow)))
  // An escort at arm's length is answered first.
  const close = grunt(game, 1, 0)
  assert.equal(dynamo.bot!(game, boss, players[0], close)!.target, close)
  // A bot standing on a line walks off it once the telegraph has been showing a moment.
  const [a, b] = ring
  const bot = players[1]
  Object.assign(bot, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })
  boss.dynamo.beam = DYNAMO.beam.telegraph * 1.12
  assert.equal(dynamo.bot!(game, boss, bot, boss)!.move, undefined)
  boss.dynamo.beam = 0.4
  const move = dynamo.bot!(game, boss, bot, boss)!.move!
  assert.ok(offLine(move, a, b) > DYNAMO.beam.width + radius(bot))
  boss.dynamo.overload = 3
  assert.equal(dynamo.bot!(game, boss, bot, ring[0])!.target, boss)
})

test('the gimmick belongs to Horde: Versus and training raise no pylons', () => {
  for (const mode of ['pvp', 'training'] as const) {
    const game = createGame(mode, [me, { ...mate, bot: true }], 3)
    run(game, 2)
    assert.equal(ecs(game).props.length, 0)
    assert.equal(ecs(game).gimmicks.dynamo.length, 0)
  }
  assert.equal(enemies.pylon.affinity, enemies.dynamo.affinity)
})

test('a Dynamo fight with escorts, bots, beams and an overload replays exactly from a clone', () => {
  const { game, boss } = arena([me, { ...mate, bot: true }, { ...far, bot: true }], 'normal', true)
  boss.cooldown = 0
  run(game, 2)
  const ring = pylons(game, boss)
  fell(game, ring.slice(1))
  const resumed = structuredClone(game)
  const rest = (g: Game) => {
    const b = g.actors.find((a) => a.id === boss.id) as Boss<'dynamo'>
    b.dynamo.next = g.time
    run(g, 2.5)
    fell(g, pylons(g, b))
    run(g, 9)
  }
  rest(game)
  rest(resumed)
  assert.ok(boss.dynamo.pylons > 0 && boss.dynamo.overload === 0)
  assert.deepEqual(resumed, game)
})
