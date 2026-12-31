import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { placeField } from '../src/alchemy.ts'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { roach } from '../src/enemies.ts'
import { RECIPES, roachSide, vitality, type Difficulty, type Game, type Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { layout } from '../src/terrain.ts'
import { bossRun } from './bossRun.ts'
import { bosses, botPlan } from '../src/systems/bosses/index.ts'
import { THICKET, rootTime, vineTip } from '../src/systems/bosses/thicket.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 0, role: 'mage' }
// A second human, so no bot plays the garden unless a test asks.
const ally: Player = { id: 'q', name: 'Ash', skin: 0, role: 'ranger' }
const third: Player = { id: 'r', name: 'Tok', skin: 0, role: 'warrior', bot: true }

// Thicket with its first planting in, players spared and escorts held still.
function garden(roster = [me, ally], difficulty: Difficulty = 'normal') {
  const game = bossRun('thicket', roster, 3, difficulty)
  const world = ecs(game)
  for (const a of world.team) a.invuln = 1e4
  const boss = world.gimmick('thicket')[0]
  for (const a of world.monsters) if (a !== boss) a.stun = 1e4
  // Bare of vines unless a test raises them.
  boss.thicket!.until = 1e4
  boss.thicket!.next = game.time
  step(game, {}, 1 / 60)
  boss.thicket!.next = game.time + 1e3
  return { game, world, boss, pods: [...world.props] }
}
const run = (game: Game, seconds: number) => {
  const seen = []
  for (let t = 0; t < seconds; t += 1 / 30) {
    step(game, {}, 1 / 30)
    seen.push(...game.events)
  }
  return seen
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

test('Thicket arrives bare and plants pods', () => {
  const game = bossRun('thicket', [me])
  game.actors[0].invuln = 1e4
  const thicket = game.actors.find((a) => a.kind === 'thicket')!
  assert.ok(
    thicket.thicket &&
      ecs(game)
        .gimmick('thicket')
        .some((b) => b === thicket),
  )
  assert.equal(thicket.thicket.pods, 0)
  thicket.thicket.next = game.time
  step(game, {}, 1 / 30)
  const pods = ecs(game).props.filter((p) => p.prop.owner === thicket.id)
  assert.ok(pods.length > 0 && pods.every((p) => p.kind === 'pod'))
  assert.equal(thicket.thicket.pods, pods.length)
})

test('a ripe pod heals Thicket, roots the players on its ground and is gone', () => {
  const { game, world, boss, pods } = garden()
  const [pod, other] = pods
  assert.equal(pods.length, THICKET.plant)
  const hero = world.fighter(me.id)!,
    bot = world.fighter(ally.id)!
  const escort = world.monsters.find((a) => a !== boss)!
  // The hero stands on the pod with an escort and a roach. The bot stands clear.
  Object.assign(hero, { x: pod.x + 1, z: pod.z, invuln: 0 })
  Object.assign(bot, { x: other.x, z: other.z + 1.2, invuln: 0 })
  Object.assign(escort, { x: pod.x - 1, z: pod.z })
  const crawler = bug(game, pod.x, pod.z + 1)
  boss.hp = boss.maxHp / 2
  pod.prop.fill = 0.999
  other.prop.fill = 0.5
  const events = run(game, 1 / 30)
  const bloom = events.find((e) => e.kind === 'bloom')!
  assert.equal(bloom.target, pod.id)
  assert.equal(bloom.r, THICKET.radius)
  assert.ok(Math.abs(boss.hp - boss.maxHp * (0.5 + THICKET.heal)) < 1e-6)
  assert.ok(Math.abs(bloom.value! - boss.maxHp * THICKET.heal) < 1e-6)
  assert.ok(hero.root > rootTime(game) - 0.1)
  assert.equal(bot.root, 0)
  assert.equal(escort.root, 0)
  assert.equal(crawler.root, 0)
  assert.ok(!world.props.includes(pod) && world.props.includes(other))
  assert.equal(boss.thicket!.pods, 1)
  // A bloom never lifts Thicket past full health.
  boss.hp = boss.maxHp - 1
  other.prop.fill = 0.999
  const last = run(game, 1 / 30).find((e) => e.kind === 'bloom')!
  assert.equal(boss.hp, boss.maxHp)
  assert.equal(last.value, 1)
})

test('a pod felled first heals nothing, and fire fells it fastest', () => {
  const { game, world, boss, pods } = garden()
  const [pod, other] = pods
  const hp = pod.hp
  hurt(game, me.id, pod, 10, 'b', 0, 1)
  const burned = hp - pod.hp
  hurt(game, me.id, other, 10, 'a', 0, 1)
  assert.equal(burned, 3 * (hp - other.hp))
  hurt(game, me.id, pod, 1e4, 'b', 0, 1)
  hurt(game, me.id, other, 1e4, 'b', 0, 1)
  boss.hp = boss.maxHp / 2
  // A Binder among the reinforcements would mend it.
  game.nextSpawn = Infinity
  const events = run(game, THICKET.ripen * 2)
  assert.equal(world.props.length, 0)
  assert.ok(!events.some((e) => e.kind === 'bloom' || (e.kind === 'heal' && e.target === boss.id)))
  assert.equal(boss.hp, boss.maxHp / 2)
})

test('burning ground chars a pod before it ripens', () => {
  const { game, world, pods } = garden()
  const [pod] = pods
  placeField(game, {
    id: ++game.seq,
    x: pod.x,
    z: pod.z,
    r: 1.6,
    color: RECIPES.bb.color,
    owner: me.id,
    spell: 'bb',
    time: game.time,
  })
  const events = run(game, THICKET.ripen * 1.2)
  assert.ok(!world.props.includes(pod))
  assert.ok(!events.some((e) => e.kind === 'bloom' && e.target === pod.id))
})

test('plantings keep under the live cap, grow with the team and ripen on Easy as on Normal', () => {
  const { game, world, boss } = garden()
  for (let i = 0; i < 3; i++) {
    boss.thicket!.next = game.time
    step(game, {}, 1 / 60)
  }
  assert.equal(world.props.length, THICKET.cap)
  assert.equal(boss.thicket!.pods, THICKET.cap)
  // Pods stand away from Thicket and apart from each other, well inside the rim.
  for (const p of world.props)
    assert.ok(Math.hypot(p.x - boss.x, p.z - boss.z) > 3 && Math.hypot(p.x, p.z) <= 9.5)
  const four = garden([me, ally, third, { ...third, id: 's' }])
  assert.equal(four.pods.length, THICKET.plant + 1)
  // Easy asks the question as soon as Normal and Hard sooner. Only the root is gentler.
  const [easy, normal, hard] = (['easy', 'normal', 'hard'] as const).map((d) => garden([me, ally], d))
  for (const g of [easy, normal, hard]) run(g.game, 2)
  assert.equal(easy.pods[0].prop.fill, normal.pods[0].prop.fill)
  assert.ok(hard.pods[0].prop.fill > normal.pods[0].prop.fill + 0.01)
  assert.ok(rootTime(easy.game) < rootTime(normal.game))
})

test('a team bot burns the ripest pod nearest it, after a monster on it and never during an opening', () => {
  const { game, world, boss, pods } = garden([me, { ...third, id: 'q' }, third])
  const [near, far] = pods
  const bot = world.fighter('q')!,
    mate = world.fighter(third.id)!
  Object.assign(bot, { x: near.x + 2, z: near.z })
  Object.assign(mate, { x: far.x + 2, z: far.z })
  assert.equal(botPlan(game, bot, boss)?.target, near)
  assert.equal(botPlan(game, mate, boss)?.target, far)
  // A pod about to bloom draws every free bot.
  far.prop.fill = 0.9
  assert.equal(botPlan(game, bot, boss)?.target, far)
  // A roach on the bot comes first, a distant one does not.
  assert.equal(botPlan(game, bot, bug(game, bot.x + 1, bot.z)), undefined)
  assert.equal(botPlan(game, bot, bug(game, bot.x + 12, bot.z))?.target, far)
  // An opening on Thicket beats the garden.
  boss.exposed = 2
  assert.equal(botPlan(game, bot, boss), undefined)
  boss.exposed = 0
  hurt(game, me.id, near, 1e4, 'b', 0, 1)
  hurt(game, me.id, far, 1e4, 'b', 0, 1)
  step(game, {}, 1 / 60)
  assert.equal(botPlan(game, bot, boss), undefined)
})

test('vines warn, sweep every player they pass, spare a dash and cover, and turn back', () => {
  const { game, world, boss } = garden()
  const t = boss.thicket!
  const hero = world.fighter(me.id)!
  const at = (bearing: number, d = 5) =>
    Object.assign(hero, { x: Math.sin(bearing) * d, z: Math.cos(bearing) * d, invuln: 0, dash: 0 })
  world.fighter(ally.id)!.invuln = 1e4
  Object.assign(t, { vines: 2, turn: 0, way: 1, warn: 0.5, until: game.time + 50 })
  game.damage = Object.fromEntries(layout(game).structures.map((b) => [b.id, b.hp]))
  // Standing under a vine that has not moved yet is safe.
  at(0)
  bosses(game, 0.25)
  assert.equal(t.turn, 0)
  assert.equal(hero.hp, hero.maxHp)
  t.warn = 0
  at(0.1)
  hero.dash = 0.2
  bosses(game, 0.2)
  assert.equal(hero.hp, hero.maxHp)
  hero.dash = 0
  bosses(game, 0.02)
  assert.ok(hero.hp < hero.maxHp && hero.vx > 0)
  assert.ok(game.events.some((e) => e.kind === 'lash' && e.target === hero.id))
  // Stone in the way ends the vine there.
  const open = Math.hypot(vineTip(game, boss, 0).x, vineTip(game, boss, 0).z)
  assert.equal(Math.round(open * 10), THICKET.reach * 10)
  game.damage = {}
  const [stone] = layout(game).covers.filter((b) => b.gate === undefined)
  const end = vineTip(game, boss, Math.atan2(stone.x, stone.z))
  assert.ok(Math.hypot(end.x, end.z) < Math.hypot(stone.x, stone.z))
  t.until = game.time
  bosses(game, 0.02)
  assert.ok(t.way === 2 && t.warn > 1)
})

test('burning the whole crop drops the vines and leaves Thicket open', () => {
  const { game, boss, pods } = garden()
  for (const p of pods) hurt(game, me.id, p, 1e4, 'b', 0, 1)
  step(game, {}, 1 / 60)
  assert.ok(boss.stun > 3 && boss.exposed! > 3 && !boss.thicket!.vines)
  run(game, boss.stun + 1)
  assert.equal(boss.thicket!.vines, 2)
  boss.hp = boss.maxHp / 2
  run(game, 0.1)
  assert.equal(boss.thicket!.vines, 3)
})

test('the garden stays out of Versus and training', () => {
  for (const mode of ['pvp', 'training'] as const) {
    const game = createGame(mode, [me, ally], 3)
    run(game, 3)
    assert.equal(ecs(game).props.length, 0, mode)
    assert.equal(ecs(game).gimmick('thicket').length, 0, mode)
  }
})

test('a garden mid-bloom replays exactly from a clone', () => {
  const { game, pods } = garden()
  pods[0].prop.fill = 0.9
  const resumed = structuredClone(game)
  const events = run(game, 2)
  run(resumed, 2)
  assert.ok(events.some((e) => e.kind === 'bloom'))
  assert.deepEqual(resumed, game)
})
