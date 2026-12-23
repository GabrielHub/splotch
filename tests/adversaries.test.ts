import { ecs } from '../src/ecs/world.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'vite-plus/test'
import { Quaternion, SkinnedMesh } from 'three'
import { distance } from '../src/collision.ts'
import { Hero, loadHero } from '../src/hero.ts'
import type { EnemyKind } from '../src/enemies.ts'
import { spawn } from '../src/lab/sim.ts'
import { createGame, step } from '../src/sim.ts'
import { idle, type Difficulty, type Player } from '../src/model.ts'
import { opening } from './climb.ts'

const player: Player = { id: 'p', name: 'Rae', role: 'mage', skin: 0 }
const tiers: Difficulty[] = ['easy', 'normal', 'hard']

test('each creature ships distinct geometry and keeps its spine orientation when a KO starts', async () => {
  const asset = await readFile(new URL('../public/fighter.glb', import.meta.url))
  await loadHero(asset.buffer.slice(asset.byteOffset, asset.byteOffset + asset.byteLength))
  const occupied = new Set<number>()
  for (const kind of ['pouncer', 'arcwing', 'sower', 'wick', 'binder', 'shellac', 'thicket']) {
    const hero = new Hero({ ...player, kind })
    const body = hero.root.children[0] as SkinnedMesh
    const triangles = body.geometry.index!
    assert.ok(triangles.count > 0)
    assert.ok(triangles.array.some((ix) => !occupied.has(ix)))
    for (const ix of triangles.array) occupied.add(ix)
    hero.animate(0.1, { speed: 3, charge: 0.55, ground: (x, z) => x * 0.3 + z * 0.15 })
    const spine = body.skeleton.getBoneByName('chest')!
    // The shoulders carry the whole lean. The hips only take a share of it.
    const before = body.skeleton.getBoneByName('ribs')!.getWorldQuaternion(new Quaternion())
    hero.fall(2, 1)
    hero.animate(0)
    assert.ok(before.angleTo(spine.getWorldQuaternion(new Quaternion())) < 1e-5)
    hero.dispose()
  }
})

// Open the first wave and isolate its newcomer, or one of another kind, in
// clear space so another attacker cannot accidentally satisfy an assertion.
function encounter(kind?: EnemyKind, difficulty: Difficulty = 'normal') {
  const game = createGame('horde', [player], opening('Floodgate', 42), difficulty)
  step(game, {}, game.timer)
  const me = game.actors[0]
  const foe = kind ? spawn(game, kind)[0] : game.actors[2]
  const count = game.remaining + game.actors.length - 1
  game.remaining = 0
  ecs(game).remove(game.actors.filter((a) => a !== me && a !== foe))
  Object.assign(foe, { x: 0, z: -3, vx: 0, vz: 0, cooldown: 0 })
  step(game, {}, 1 / 60)
  return { game, me, foe, count }
}

test('Pouncer commits to the warning, wets a stationary victim, and can be sidestepped or interrupted', () => {
  const { game, me, foe } = encounter()
  assert.equal(foe.kind, 'pouncer')
  const landing = { x: foe.x + foe.dx * foe.range!, z: foe.z + foe.dz * foe.range! }
  step(game, {}, foe.windup - 0.24)
  assert.ok(foe.leaping && foe.y > 0.45)
  step(game, {}, 0.27)
  assert.ok(distance(landing, foe) < 0.22)
  assert.ok(me.slow > 0 && me.hp < me.maxHp)
  const dodge = encounter()
  step(dodge.game, { p: { ...idle(), mx: 1 } }, dodge.foe.windup + 0.03)
  assert.equal(dodge.me.hp, dodge.me.maxHp)
  assert.ok(distance(dodge.foe, landing) < 0.22)
  const interrupt = encounter()
  interrupt.foe.root = 0.5
  step(interrupt.game, {}, 0.3)
  assert.equal(interrupt.foe.attack, null)
  assert.equal(interrupt.foe.windup, 0)
})

test('Arcwing fires a spreading spark fan and banks away, while Sower arcs a rooting seed', () => {
  const moth = encounter('arcwing')
  assert.equal(moth.foe.kind, 'arcwing')
  step(moth.game, {}, moth.foe.windup + 0.1)
  const shots = moth.game.projectiles
  assert.equal(shots.length, 3)
  assert.ok(shots.every((p) => p.spell === 'y' && !p.lob && p.vz > 0))
  assert.ok(shots.some((p) => p.vx > 0) && shots.some((p) => p.vx < 0))
  assert.ok(Math.abs(moth.foe.vx) > 1)

  const { game, foe, me } = encounter('sower')
  assert.equal(foe.kind, 'sower')
  step(game, {}, foe.windup + 0.1)
  const [seed] = game.projectiles
  assert.equal(seed.spell, 'aa')
  assert.ok(seed.lob && seed.vy > 0)
  step(game, {}, seed.life + 0.03)
  assert.ok(me.hp < me.maxHp && me.root > 0)
})

test('Horde difficulty changes the size, strength and warning time of the first pack', () => {
  const packs = tiers.map((tier) => encounter(undefined, tier))
  const [easy, normal, hard] = packs
  assert.ok(easy.count < normal.count && normal.count < hard.count)
  assert.ok(easy.foe.windup > normal.foe.windup && normal.foe.windup > hard.foe.windup)
  for (const { game, foe } of packs) step(game, {}, foe.windup + 0.02)
  assert.ok(easy.me.hp > normal.me.hp && normal.me.hp > hard.me.hp)
})

test('Versus tiers preserve human stats and change how long a bot tracks a sidestep', () => {
  const runs = tiers.map((tier) => {
    const game = createGame('pvp', [player, { ...player, id: 'rival', bot: true }], 11, tier)
    const [me, bot] = game.actors
    Object.assign(me, { x: 2, z: 3 })
    Object.assign(bot, { x: 0, z: -3, dx: 0, dz: 1, attack: 'heavy', charge: 0.16, queue: ['b'] })
    step(game, {}, 1 / 60)
    const first = bot.dx
    me.x = -2
    bot.charge = 0.4
    step(game, {}, 1 / 60)
    return { me, bot, first }
  })
  const [easy, normal, hard] = runs
  assert.equal(easy.me.maxHp, hard.me.maxHp)
  assert.ok(easy.bot.maxHp < normal.bot.maxHp && normal.bot.maxHp < hard.bot.maxHp)
  assert.equal(easy.first, 0)
  assert.ok(normal.first > 0 && normal.bot.dx === normal.first)
  assert.ok(hard.first > 0 && hard.bot.dx < 0)
})

test('an element pressed on release changes targeting from an offensive shot to neutral-stick Bloom', () => {
  const { game, me } = encounter()
  me.hp = 50
  step(game, { p: { ...idle(), light: true, press: ['a'] } }, 0.15)
  assert.ok(me.lock)
  step(game, { p: { ...idle(), press: ['x'] } }, 1 / 60)
  assert.equal(me.range, 0)
  assert.ok(me.hp > 50)
  assert.equal(game.projectiles.length, 0)
})
