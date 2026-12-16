import assert from 'node:assert/strict'
import test from 'node:test'
import {
  broken,
  idle,
  MAP,
  PVP_KILLS,
  recipe,
  RECIPES,
  type Game,
  type Input,
  type Player,
  type Role,
} from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'

const player = (role: Role = 'mage', id = 'p', bot = false): Player => ({ id, name: id, role, skin: 0, bot })
const act = (g: Game, seconds: number, action: Partial<Input> = {}) =>
  step(g, { p: { ...idle(), ...action } }, seconds)

test('mixing is commutative, drops the oldest pigment and clears a held cast without leaking a shot', () => {
  const g = createGame('training', [player()])
  const me = g.actors[0]
  act(g, 0.03, { press: ['a'] })
  act(g, 0.12, { press: ['b', 'x'], light: true })
  assert.equal(recipe(me.queue), 'xb')
  assert.equal(recipe(me.queue), recipe(['x', 'b']))
  assert.equal(me.attack, 'light')
  act(g, 0.03, { light: true, clear: true })
  act(g, 0.4, { light: true })
  act(g, 0.4)
  assert.equal(me.casts, 0)
  assert.deepEqual(me.queue, [])
  act(g, 0.04, { press: ['x'], heavy: true })
  act(g, 1.15, { press: ['b'], heavy: true })
  assert.equal(me.charge, 1)
  act(g, 0.08)
  assert.equal(me.casts, 1)
  assert.equal(g.projectiles[0]?.spell, 'xb')
  assert.ok(g.projectiles[0].y > 1.1)
  assert.deepEqual(me.queue, [])
  act(g, 0.55)
  assert.ok(g.paint.some((p) => p.color === RECIPES.xb.color))
  assert.ok(
    g.actors.slice(1).every((a) => a.hp < a.maxHp),
    'a charged Steam lob reaches the whole group',
  )
})

test('successive single pigments react on a wet foe, while Storm chains to nearby foes', () => {
  const g = createGame('training', [player()])
  const target = g.actors[1]
  act(g, 0.12, { light: true, press: ['x'], az: -1 })
  act(g, 0.4, { az: -1 })
  assert.ok(target.slow > 0)
  act(g, 0.1, { light: true, press: ['b'], az: -1 })
  act(g, 0.4, { az: -1 })
  assert.equal(target.slow, 0)
  assert.ok(target.burn > 0)
  assert.ok(g.events.some((e) => e.kind === 'impact' && e.spell === 'xb'))
  act(g, 0.12, { light: true, press: ['x', 'y'] })
  act(g, 0.41)
  const chains = g.events.filter((e) => e.kind === 'chain')
  assert.ok(chains.length > 0)
  assert.equal(new Set(chains.map((e) => e.target)).size, chains.length)
  assert.ok(g.actors.some((a) => a.stun > 0))
})

test('Ranger pierces aligned targets and changes to a fan on charged heavy', () => {
  const g = createGame('training', [player('ranger')])
  const [me, front, back] = g.actors
  back.x = 0
  back.z = -6
  act(g, 0.75, { light: true, press: ['a'], az: -1 })
  act(g, 0.42, { az: -1 })
  assert.ok(front.hp < front.maxHp && back.hp < back.maxHp)
  assert.equal(me.kills, 0)
  act(g, 1.2, { heavy: true, press: ['b', 'y'] })
  act(g, 0.02)
  assert.equal(g.projectiles.length, 5)
  assert.equal(new Set(g.projectiles.map((p) => p.vx)).size, 5)
  assert.ok(g.projectiles.every((p) => p.spell === 'by'))
})

test('Warrior has limited reach, can turn an incoming projectile back on its caster, and strikes in a circle', () => {
  const g = createGame('pvp', [player('warrior'), player('mage', 'foe')])
  const [me, foe] = g.actors
  me.z = 3
  foe.z = -3
  act(g, 0.7, { light: true, press: ['a'] })
  act(g, 0.4)
  assert.equal(foe.hp, foe.maxHp)
  assert.equal(g.projectiles.length, 0)
  step(g, { foe: { ...idle(), light: true, press: ['x'] } }, 0.16)
  act(g, 0.17, { light: true, press: ['b'] })
  assert.equal(g.projectiles[0].owner, 'foe')
  act(g, 0.04)
  assert.equal(g.projectiles[0].owner, me.id)
  assert.equal(g.projectiles[0].spell, 'b')
  act(g, 0.37)
  assert.ok(foe.hp < foe.maxHp && me.hp === me.maxHp)
  const hp = foe.hp
  foe.z = 1
  act(g, 0.4, { heavy: true, az: 1 })
  act(g, 0.04, { az: 1 })
  assert.ok(foe.hp < hp, 'back of the heavy swing connects')
  assert.ok(foe.y > 0)
})

test('shots are stopped by cover until it breaks, then breach the outer wall', () => {
  const g = createGame('training', [player()])
  g.actors.length = 1
  g.actors[0].z = 0
  const post = MAP.find((b) => b.kind === 'cover' && b.z < -10)!
  const wall = MAP.find((b) => b.kind === 'wall' && b.z < -16.4)!
  for (let i = 0; i < 4; i++) {
    act(g, 0.7, { light: true, press: ['x', 'x'], az: -1 })
    act(g, 1, { az: -1 })
    if (i < 2) assert.equal(g.damage[wall.id], undefined)
    if (i === 0) assert.ok(g.damage[post.id] > 0 && !broken(g, post))
  }
  assert.ok(broken(g, post) && broken(g, wall))
  assert.ok(g.events.some((e) => e.kind === 'break' && e.block === wall.id))
  assert.ok(g.paint.some((p) => p.z < -15))
  act(g, 3, { mz: -1 })
  assert.ok(
    g.actors[0].z < -14 && g.actors[0].z > -16,
    'walking can pass broken cover and stops at an open lip',
  )
})

test('a heavy impact collapses floor slabs. A breach allows a knockout even through high health', () => {
  const g = createGame('training', [player()])
  g.actors.length = 2
  const [me, foe] = g.actors
  const angle = Math.PI / 8
  Object.assign(me, { x: 8.5 * Math.sin(angle), z: 8.5 * Math.cos(angle) })
  Object.assign(foe, { x: 13.8 * Math.sin(angle), z: 13.8 * Math.cos(angle), hp: 200, maxHp: 200 })
  act(g, 1.1, { heavy: true, press: ['x', 'x'] })
  act(g, 1)
  assert.equal(foe.hp, 0)
  assert.ok(Math.hypot(foe.x, foe.z) > 16)
  assert.equal(me.kills, 1)
  assert.ok(MAP.some((b) => b.kind === 'wall' && broken(g, b)))
  for (let i = 0; i < 3; i++) {
    act(g, 1.1, { heavy: true, press: ['b', 'b'], az: -1 })
    act(g, 1, { az: -1 })
  }
  assert.ok(MAP.some((b) => b.kind === 'floor' && broken(g, b)))
  assert.ok(foe.hp > 0, 'the practice target returned')
})

test('fresh Bloom heals allies, then dries without removing the visible stain', () => {
  const g = createGame('horde', [player('warrior'), player('mage', 'ally')])
  const [me, ally] = g.actors
  ally.z = 0
  ally.hp = 50
  act(g, 0.15, { heavy: true, press: ['x', 'a'] })
  act(g, 0.5)
  assert.ok(ally.hp > 50 && ally.damage === 0)
  const patch = g.paint.find((p) => p.owner === me.id && p.spell === 'xa')!
  assert.ok(patch)
  g.time += 4
  const hp = ally.hp
  act(g, 0.1)
  assert.equal(ally.hp, hp)
  assert.ok(g.paint.includes(patch))
})

test('horde revives fallen allies between waves, reaches a telegraphed boss, then ends on a wipe', () => {
  const g = createGame('horde', [player('mage', 'p', true), player('ranger', 'ally', true)], 12)
  const [first, second] = g.actors
  second.hp = 0
  for (let n = 0; n < 2400 && !g.actors.some((a) => a.kind === 'boss' && a.windup > 0); n++)
    step(g, {}, 1 / 30)
  assert.ok(second.hp > 0)
  assert.ok(g.wave >= 3 && g.actors.some((a) => a.kind === 'boss' && a.windup > 0))
  assert.ok(first.kills > 0 && second.kills > 0)
  first.hp = second.hp = 0
  step(g, {}, 1 / 60)
  assert.equal(g.phase, 'over')
})

test('a seeded PvP match resolves to a winner and paints identically at two input sampling rates', () => {
  const roster = [player('mage', 'p', true), player('warrior', 'w', true), player('ranger', 'r', true)]
  const a = createGame('pvp', roster, 92)
  const b = createGame('pvp', roster, 92)
  while (a.phase !== 'over' && a.time < 181) {
    step(a, {}, 1 / 30)
    step(b, {}, 1 / 60)
    step(b, {}, 1 / 60)
  }
  assert.equal(a.phase, 'over')
  assert.equal(a.winner, b.winner)
  assert.equal(a.actors.find((p) => p.id === a.winner)?.kills, PVP_KILLS)
  assert.deepEqual(a.actors, b.actors)
  assert.deepEqual(a.paint, b.paint)
  assert.deepEqual(a.damage, b.damage)
})
