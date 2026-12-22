import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { distance } from '../src/collision.ts'
import { cast, hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { enemies, enemyArmor, horde, lacquerTargets, roach, type EnemyKind } from '../src/enemies.ts'
import { aimRange, roachSide, vitality, type Actor, type Element, type Game } from '../src/model.ts'
import { decodeMessage, encodeState } from '../src/protocol.ts'
import { actor, createGame, step } from '../src/sim.ts'
import { grade } from '../src/systems/tower.ts'

// Two mages in the open centre of a real map with the spawner parked, so
// every monster and insect in a case is placed on purpose.
function court(wave = 11) {
  const game = createGame('horde', [
    { id: 'p', name: 'p', role: 'mage', skin: 0 },
    { id: 'q', name: 'q', role: 'mage', skin: 0 },
  ])
  step(game, {}, game.timer)
  const world = ecs(game)
  world.remove(game.actors.slice(2))
  game.nextSpawn = 1e3
  game.wave = wave
  const [me, ally] = game.actors
  Object.assign(me, { x: 0, z: 4, dx: 0, dz: -1, invuln: 0 })
  Object.assign(ally, { x: 9, z: 9, dx: 0, dz: -1, invuln: 0 })
  return { game, world, me, ally }
}
function foe(game: Game, kind: EnemyKind, x: number, z: number, hp: number = enemies[kind].hp) {
  const { name, role } = enemies[kind]
  const a = actor({ id: 'mob-' + ++game.seq, name, role, bot: true, skin: 0 }, { x, z }, kind, hp)
  a.armor = a.maxArmor = enemyArmor(kind, 1, 1)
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
    ...vitality(5),
    stun: 30,
    dash: 0,
    side: roachSide(id),
  })
}
function until(game: Game, done: () => boolean, limit = 600) {
  for (let i = 0; i < limit && !done(); i++) step(game, {}, 1 / 60)
  assert.ok(done(), 'timed out')
}
// The mage's orb at half charge, aimed down the line at the target.
function orb(game: Game, a: Actor, rune: Element) {
  a.queue = [rune]
  a.attack = 'light'
  a.charge = 0.5
  cast(game, a, 'light')
}
const blasts = (game: Game, owner: string) =>
  game.events.filter((e) => e.kind === 'impact' && e.owner === owner && e.spell === 'bb')

test('a Wick lights a fuse within its warning, burns the team, spares its pack and leaves fire', () => {
  const { game, me, ally } = court()
  Object.assign(me, { x: 0, z: 0 })
  const wick = foe(game, 'wick', 0, -1.3)
  const smudge = foe(game, 'grunt', 1.6, -1.6)
  smudge.stun = 30
  const insect = bug(game, -1, -1.3)
  until(game, () => wick.windup > 0)
  // The ground circle is the blast: same centre, same radius, drawn the whole fuse.
  assert.equal(wick.attack, 'heavy')
  assert.equal(aimRange(wick), enemies.wick.reach)
  until(game, () => wick.hp <= 0, 120)
  assert.ok(me.hp < me.maxHp, 'the player standing in the circle is burned')
  assert.equal(ally.hp, ally.maxHp)
  assert.equal(smudge.hp, smudge.maxHp)
  assert.equal(insect.hp, 5)
  assert.equal(me.kills, 0)
  assert.ok(game.fields.some((f) => f.owner === wick.id && f.kind === 'fire'))
})

test('a fire kill sets a line of Wicks off for the killer, hurting monsters and never the team', () => {
  const { game, me, ally } = court()
  const wicks = [0, 1.5, 3, 4.5].map((x) => foe(game, 'wick', -x, -2, 1))
  const smudge = foe(game, 'grunt', 2, -2)
  const insect = bug(game, -6, -2)
  me.role = 'ranger'
  for (const a of [...wicks, smudge]) a.stun = 30
  Object.assign(ally, { x: -2.2, z: -3.2 })
  orb(game, me, 'b')
  until(game, () => wicks.every((w) => w.hp <= 0), 60)
  assert.equal(blasts(game, me.id).length, wicks.length, 'every Wick blows once, credited to the killer')
  const burned = (id: string) =>
    game.events.some((e) => e.kind === 'hit' && e.target === id && e.owner === me.id && e.spell === 'bb')
  assert.ok(burned(smudge.id), 'the monster beside the first Wick is caught in its blast')
  assert.ok(insect.hp < 5, 'the last blast reaches the insect beside it')
  assert.equal(ally.hp, ally.maxHp)
  assert.ok(me.kills >= wicks.length)
})

test('water douses a Wick without a blast, and a stun snuffs a lit fuse', () => {
  const { game, me } = court()
  const wick = foe(game, 'wick', 0, -2, 1)
  const smudge = foe(game, 'grunt', 2, -2)
  wick.stun = smudge.stun = 30
  orb(game, me, 'x')
  until(game, () => wick.hp <= 0, 60)
  assert.equal(blasts(game, me.id).length, 0)
  assert.equal(smudge.hp, smudge.maxHp)

  const lit = court()
  Object.assign(lit.me, { x: 0, z: 0 })
  const fuse = foe(lit.game, 'wick', 0, -1.3)
  until(lit.game, () => fuse.windup > 0)
  fuse.stun = 0.4
  step(lit.game, {}, 1 / 60)
  assert.equal(fuse.windup, 0)
  assert.equal(fuse.attack, null)
  step(lit.game, {}, 0.5)
  assert.ok(fuse.hp > 0)
  assert.equal(lit.me.hp, lit.me.maxHp)
})

test('a Binder tethers the most hurt packmate, heals it to full at most, and a stun breaks the channel', () => {
  const { game } = court(7)
  const binder = foe(game, 'binder', 0, -5)
  const worst = foe(game, 'grunt', 2.5, -5, 100)
  const hurtLess = foe(game, 'brute', -2.5, -5, 100)
  const healthy = foe(game, 'grunt', 0, -7.5, 100)
  bug(game, 1, -6)
  for (const a of [worst, hurtLess, healthy]) a.stun = 30
  worst.hp = 70
  hurtLess.hp = 75
  until(game, () => binder.windup > 0)
  assert.equal(binder.attack, 'light')
  assert.equal(binder.lock, worst.id)
  // Replicas find the packmate along the facing at the replicated range.
  const remote = decodeMessage(encodeState({ type: 'state', data: game, first: false, ack: {} }))
  assert.ok(remote.type === 'state')
  const seen = remote.data.actors.find((a) => a.id === binder.id)!
  const end = { x: seen.x + seen.dx * seen.range!, z: seen.z + seen.dz * seen.range! }
  assert.ok(distance(end, worst) < 0.05)
  until(game, () => binder.windup === 0, 120)
  assert.equal(worst.hp, worst.maxHp)
  assert.equal(hurtLess.hp, 75)

  const cut = court(7)
  const mender = foe(cut.game, 'binder', 0, -5)
  const mate = foe(cut.game, 'grunt', 2.5, -5, 100)
  mate.stun = 30
  mate.hp = 40
  until(cut.game, () => mender.windup > 0)
  mender.stun = 0.3
  step(cut.game, {}, 1)
  assert.equal(mate.hp, 40)
})

test('Shellac coats the two nearest unplated packmates, who then glance plain hits until cracked', () => {
  const { game, me } = court()
  const shellac = foe(game, 'shellac', 0, -6)
  const near = foe(game, 'grunt', 1.5, -6)
  const next = foe(game, 'arcwing', -2, -6)
  const far = foe(game, 'sower', 4.5, -6)
  const plated = foe(game, 'brute', 0, -4.5)
  bug(game, 0.8, -6.5)
  for (const a of [near, next, far, plated]) a.stun = 30
  until(game, () => shellac.windup > 0)
  assert.equal(shellac.attack, 'light')
  assert.deepEqual(
    lacquerTargets(game.actors, shellac).map((a) => a.id),
    [near.id, next.id],
  )
  until(game, () => shellac.windup === 0, 120)
  const coat = Math.round(
    enemies.shellac.lacquer.armor * (1 + 0.055 * (grade(game.wave) - 1)) * horde.normal.hp,
  )
  for (const a of [near, next]) assert.deepEqual([a.armor, a.maxArmor], [coat, coat])
  assert.equal(far.armor, 0)
  assert.equal(plated.armor, plated.maxArmor)

  const before = near.hp
  hurt(game, me.id, near, 10, 'ink', 0, -1)
  assert.ok(Math.abs(before - near.hp - 10 * horde.normal.glance) < 1e-9)
  hurt(game, me.id, near, coat + 1, 'xb', 0, -1, { reaction: 'xb' })
  assert.equal(near.armor, 0)
  // A crack pays off: an exposed packmate and a cracked Blot stay bare.
  near.hp = near.maxHp
  assert.ok(near.exposed! > 0)
  plated.armor = 0
  assert.deepEqual(
    lacquerTargets(game.actors, shellac).map((a) => a.id),
    [far.id],
  )
  // Once the exposed window closes a coated packmate can be coated again.
  near.exposed = 0
  shellac.casts = 2
  shellac.cooldown = 0
  until(game, () => shellac.windup > 0 && shellac.attack === 'light')
  until(game, () => shellac.windup === 0, 120)
  assert.deepEqual([near.armor, far.armor, plated.armor], [coat, coat, 0])
})

test('a match with all three newcomers replays exactly from a clone', () => {
  const { game, me } = court()
  Object.assign(me, { x: 0, z: 1 })
  foe(game, 'wick', 3, -1)
  foe(game, 'binder', -4, -6)
  foe(game, 'shellac', 1, -5)
  const hurtMate = foe(game, 'grunt', -2, -5)
  hurtMate.hp = 10
  foe(game, 'grunt', 2, -6)
  for (let i = 0; i < 4; i++) bug(game, -1 + i * 0.5, -8)
  step(
    game,
    {
      p: { mx: 0, mz: 0, ax: 0, az: -1, press: ['b'], light: true, heavy: false, dash: false, clear: false },
    },
    0.2,
  )
  const resumed = structuredClone(game)
  for (const g of [game, resumed]) {
    step(
      g,
      {
        p: {
          mx: 0.3,
          mz: 0,
          ax: 0,
          az: -1,
          press: [],
          light: false,
          heavy: false,
          dash: false,
          clear: false,
        },
      },
      2,
    )
    step(g, {}, 2)
  }
  assert.deepEqual(resumed, game)
})
