import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { Registry } from '../src/ecs/registry.ts'
import { createGame, createBossPractice, step } from '../src/sim.ts'
import { hurt, fracture, preview, tickPaint } from '../src/combat.ts'
import { CRATER, distance, ground, groundFromGrid, syncSubsidence } from '../src/collision.ts'
import { idle, recipe, SWARM_LIMIT, vitality, type Element, type Input, type Player } from '../src/model.ts'
import { encodeState, decodeMessage } from '../src/protocol.ts'
import { tileAt } from '../src/terrain.ts'
import { statuses } from '../src/systems/status.ts'
import { opening, watchFall } from './climb.ts'

const player: Player = { id: 'p', name: 'Kit', skin: 0, role: 'warrior' }
const dt = 1 / 60

test('component changes update existing joins, and batch destruction preserves survivor order', () => {
  const world = new Registry<{ position: { x: number }; health: { hp: number }; seeking: object }>()
  const active = world.query('position', 'seeking')
  const a = world.spawn({ id: 'a', x: 1, hp: 3 }, 'position', 'health')
  const b = world.spawn({ id: 'b', x: 2 }, 'position')
  const c = world.spawn({ id: 'c', x: 3, hp: 5 }, 'position', 'health')
  const damageable = world.query('health')
  assert.deepEqual(damageable, [a, c])
  world.add(b, 'seeking', {})
  assert.deepEqual(active, [b])
  active[0].x += 2
  assert.equal(world.get('b', 'position')?.x, 4)
  world.detach(b, 'seeking')
  assert.equal(active.length, 0)
  world.add(b, 'health', { hp: 4 })
  assert.deepEqual(damageable, [a, b, c])
  for (const row of damageable) if (row.hp <= 4) world.destroy(row)
  assert.equal(damageable.length, 3)
  world.flush()
  assert.deepEqual(damageable, [c])
  assert.equal(world.size, 1)
  const replacement = world.spawn({ id: 'b', x: 7 }, 'position')
  world.remove([b])
  assert.equal(world.get('b', 'position'), replacement)
})

test('the first boss wave locks its aim, releases individual bodies and keeps spawning regular foes', () => {
  const game = createGame('horde', [player], opening('Floodgate', 42))
  step(game, {}, game.timer)
  const w = ecs(game)
  for (let n = 0; n < 4; n++) {
    w.remove(w.monsters)
    w.remove([...w.swarm])
    game.remaining = 0
    step(game, {}, 3.56)
  }
  step(game, {}, game.timer + dt)
  const [boss] = w.spawners
  assert.equal(boss.name, 'Monolith')
  assert.equal(boss.brood.sent, 0)
  const pending = game.remaining,
    bearing = [boss.dx, boss.dz]
  step(game, { p: { ...idle(), mx: 1 } }, boss.windup * 0.55)
  assert.deepEqual([boss.dx, boss.dz], bearing)
  assert.equal(w.swarm.length, 0)
  step(game, {}, boss.windup + 0.06)
  assert.ok(w.rushing.length > 1 && !w.hunters.length)
  step(game, {}, 1.25)
  assert.ok(game.remaining < pending)
  assert.ok(w.swarm.length >= 500 && w.hunters.length > 0)
  assert.equal(new Set(w.swarm.map((b) => b.id)).size, w.swarm.length)
  assert.ok(w.swarm.every((b) => b.maxHp === 1 && tileAt(game, b) && !('queue' in b)))
  assert.equal(w.solid.length, game.actors.length)
  assert.equal(w.bodies.length, w.solid.length + w.swarm.length)

  // Rebuild mid-volley, with a reinforcement between ranks and some
  // insects already hunting. Contacts and cover breaks must replay exactly.
  const resumed = structuredClone(game)
  assert.deepEqual(
    ecs(resumed).bodies.map((a) => a.id),
    w.bodies.map((a) => a.id),
  )
  step(game, {}, 2)
  step(resumed, {}, 2)
  assert.deepEqual(resumed, game)
})

test('a one-HP body can die alone, survivors converge and bite, and all of them fall with the boss', () => {
  const g = createBossPractice(player, 42)
  const [me, boss] = g.actors
  step(g, {}, 2.35)
  const [first, second] = g.swarm
  const total = g.swarm.length
  assert.ok(total >= 500)
  hurt(g, me.id, first, 1, 'ink', 0, 1)
  hurt(g, me.id, first, 1, 'ink', 0, 1)
  assert.equal(first.hp, 0)
  assert.equal(second.hp, 1)
  assert.equal(me.kills, 1)
  step(g, {}, 2.4)
  assert.equal(g.swarm.length, total - 1)
  assert.ok(me.hp < me.maxHp)
  assert.deepEqual([me.x, me.z], [0, 2])
  assert.ok(g.swarm.filter((b) => distance(b, me) < 3).length > total * 0.95)
  step(g, { p: { ...idle(), press: ['x', 'b'], heavy: true } }, 0.2)
  step(g, {}, dt)
  const spun = me.swarmKills ?? 0
  const splashes = g.events.reduce((sum, e) => sum + (e.small ? e.value! : 0), 0)
  assert.ok(spun > total * 0.9)
  // A plain strike glances off the Monolith's plating, so overkill.
  hurt(g, me.id, boss, boss.maxHp * 3, 'ink', 0, 1)
  step(g, {}, dt)
  assert.equal(g.swarm.length, 0)
  assert.equal(ecs(g).spawners.length, 0)
  // Nobody is credited for the ones that went with it.
  assert.equal(me.swarmKills, spun)
  watchFall(g)
  assert.equal(me.damage, spun + boss.maxHp)
  assert.equal(g.winner, me.id)
  assert.equal(g.phase, 'over')
  assert.ok(g.paint.length < total / 4)
  assert.equal(splashes, total - 1)
  assert.equal(ecs(g).hunters.length, 0)
})

test('a Ranger can pick off a few bugs, scorch a group with Fire and clear the cluster with Double Fire', () => {
  const g = createBossPractice({ ...player, role: 'ranger' }, 42)
  step(g, {}, 2.05)
  const count = g.swarm.length
  const dart = structuredClone(g)
  step(dart, { p: { ...idle(), light: true } }, 0.08)
  step(dart, {}, 0.11)
  // The pack is dense, so a dart can take a bug or two beside the one it hits.
  assert.ok(dart.swarm.length < count && dart.swarm.length >= count - 5)

  step(g, { p: { ...idle(), light: true, press: ['b'] } }, 0.08)
  step(g, {}, 0.11)
  const afterImpact = g.swarm.length
  assert.ok(afterImpact < count)
  const scorched = g.swarm.find((b) => b.fieldHeat && b.hp < 1)
  assert.ok(scorched && scorched.hp > 0)
  assert.ok(g.swarm.some((b) => b.hp === 1))
  const packet = decodeMessage(
    encodeState({ type: 'state', data: g, first: false, ack: { p: { seq: 7, held: 1 } } }),
  )
  assert.ok(packet.type === 'state')
  const remote = packet.data.swarm.find((b) => b.id === scorched.id)
  assert.ok(remote && remote.hp > 0 && remote.fieldHeat)
  assert.equal(remote.burn, 0) // Heat alone must not preview a fire reaction.
  step(g, {}, 0.35)
  assert.ok(g.swarm.length > 0 && g.swarm.length < afterImpact)
  const fireAlone = structuredClone(g)
  step(fireAlone, {}, 0.38)
  step(fireAlone, {}, 2)
  assert.ok(fireAlone.swarm.length > 0)
  step(g, { p: { ...idle(), heavy: true, press: ['b', 'b'] } }, 0.38)
  step(g, {}, 2)
  assert.equal(g.swarm.length, 0)
  assert.equal(g.actors[0].swarmKills, count)
})

test('overlapping volleys retain the old swarm, cap the crowd, and produce compact aimable snapshots', () => {
  const g = createBossPractice({ ...player, role: 'ranger' }, 35)
  const w = ecs(g),
    [boss] = w.spawners
  const [me] = g.actors
  me.invuln = 30
  step(g, {}, 2.45)
  const original = [...w.swarm]
  boss.brood.next = g.time
  boss.brood.width = SWARM_LIMIT
  step(g, {}, 1.36)
  assert.equal(w.swarm.length, SWARM_LIMIT)
  assert.ok(original.every((b, i) => b === w.swarm[i]))
  assert.ok(w.rushing.length > 0 && w.hunters.length > 0)
  const payload = encodeState({ type: 'state', data: g, first: false, ack: { p: { seq: 7, held: 1 } } })
  assert.ok(payload.length < 65536)
  const packet = decodeMessage(payload)
  assert.ok(packet.type === 'state')
  assert.deepEqual(packet.ack.p, { seq: 7, held: 1 })
  const view = packet.data
  assert.equal(view.swarm.length, SWARM_LIMIT)
  for (const [i, b] of view.swarm.entries()) {
    assert.equal(b.id, w.swarm[i].id)
    assert.ok(distance(b, w.swarm[i]) < 0.002)
    assert.equal(b.hp, 1)
  }
  const target = view.swarm[0],
    shooter = view.actors[0]
  const d = distance(shooter, target)
  Object.assign(shooter, { attack: 'light', dx: (target.x - shooter.x) / d, dz: (target.z - shooter.z) / d })
  const end = preview(view, shooter)!
  assert.ok(end && distance(shooter, end) <= d)
  assert.equal(ecs(view).swarm.length, SWARM_LIMIT)
})

test('detach, re-add, and single- vs batch-entity flush preserve spawn order across mixed queries', () => {
  const reg = new Registry<{
    position: { x: number }
    health: { hp: number }
    rush: { rush?: number }
    seeking: object
    lifetime: { life: number }
  }>()
  const bodies = reg.query('position', 'health')
  const rushing = reg.query('position', 'rush')
  const seeking = reg.query('position', 'seeking')
  const timed = reg.query('lifetime')

  const rushMask = reg.maskOf('position', 'health', 'rush')
  const a = reg.spawnByMask({ id: 'a', x: 1, hp: 5, rush: 0.5 }, rushMask)
  const b = reg.spawnByMask({ id: 'b', x: 2, hp: 5, rush: 0.4 }, rushMask)
  const c = reg.spawnByMask({ id: 'c', x: 3, hp: 5, rush: 0.3 }, rushMask)
  const d = reg.spawn({ id: 'd', x: 4, hp: 5 }, 'position', 'health')
  const fx = reg.spawn({ id: 'fx', life: 1 }, 'lifetime')

  // Detach sets field to undefined without dropping spawn order or breaking serialization.
  reg.detach(b, 'rush', 'rush')
  assert.equal(b.rush, undefined)
  assert.equal(JSON.parse(JSON.stringify(b)).rush, undefined)
  assert.deepEqual(rushing, [a, c])

  // Re-adding in the middle (b) and at the tail (d) restores exact spawn order.
  reg.add(b, 'seeking', {})
  reg.add(d, 'seeking', {})
  assert.deepEqual(seeking, [b, d])
  reg.add(b, 'rush', { rush: 0.9 })
  reg.add(d, 'rush', { rush: 0.8 })
  assert.deepEqual(rushing, [a, b, c, d])
  assert.equal(reg.getByMask('b', rushMask), b)

  // Single-entity flush on an unrelated query leaves body queries intact.
  reg.destroy(fx)
  reg.flush()
  assert.equal(timed.length, 0)
  assert.deepEqual(bodies, [a, b, c, d])

  // Single-entity flush at tail and middle preserves remaining order.
  reg.destroy(d)
  reg.flush()
  assert.deepEqual(bodies, [a, b, c])
  assert.deepEqual(rushing, [a, b, c])
  assert.deepEqual(seeking, [b])

  reg.destroy(b)
  reg.flush()
  assert.deepEqual(bodies, [a, c])
  assert.deepEqual(rushing, [a, c])
  assert.equal(seeking.length, 0)

  // Batch flush removes multiple entities cleanly and allows subsequent single removals.
  const e = reg.spawn({ id: 'e', x: 5, hp: 5 }, 'position', 'health')
  reg.destroy(a)
  reg.destroy(c)
  reg.flush()
  assert.deepEqual(bodies, [e])
  reg.destroy(e)
  reg.flush()
  assert.equal(reg.size, 0)
  assert.equal(bodies.length, 0)
})

test('hoisted ground fields partition allegiance across mixed entities including non-fighter targets', () => {
  const g = createBossPractice(player, 19)
  const w = ecs(g)
  const [hero, boss] = g.actors
  hero.x = 0
  hero.z = 0
  hero.hp = 100
  hero.invuln = 0
  hero.burn = 1
  hero.burnBy = boss.id
  boss.x = 4
  boss.z = 0
  boss.hp = boss.maxHp - 40
  boss.burn = 1
  boss.burnBy = hero.id

  // Spawn a custom non-fighter damageable body without loadout, role or puppet.
  const targetMask = w.maskOf('position', 'elevation', 'velocity', 'facing', 'health', 'body', 'conditions')
  const crate = w.spawnByMask(
    {
      id: 'mob-crate',
      kind: 'grunt' as const,
      scale: 1,
      x: 4,
      z: 0,
      y: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      dx: 0,
      dz: 1,
      dash: 0,
      ...vitality(50),
    },
    targetMask,
  )
  // Also spawn an affected-only entity so statuses() covers the non-fused path too.
  const ticker = w.spawn({ id: 'status-only', ...vitality(10), slow: 0.5 }, 'health', 'conditions')

  const baseField = { id: 900, r: 2, color: '#fff', time: g.time, life: 4, duration: 4 }
  // Enemy fire & water at (0, 0) hurt/slow the player, enemy fire at (4, 0) ignores mobs.
  w.spawnField({ ...baseField, id: 901, x: 0, z: 0, owner: boss.id, spell: 'bb', kind: 'fire' })
  w.spawnField({ ...baseField, id: 902, x: 0, z: 0, owner: boss.id, spell: 'x', kind: 'water' })
  w.spawnField({ ...baseField, id: 903, x: 4, z: 0, owner: boss.id, spell: 'bb', kind: 'fire' })
  // Player fire at (4, 0) hurts both boss and custom non-fighter target; player heal at (0, 0) heals hero.
  w.spawnField({ ...baseField, id: 904, x: 4, z: 0, owner: hero.id, spell: 'bb', kind: 'fire' })
  w.spawnField({ ...baseField, id: 905, x: 0, z: 0, owner: hero.id, spell: 'xa', kind: 'heal' })
  // Growth field is ignored by statuses().
  w.spawnField({ ...baseField, id: 906, x: 4, z: 0, owner: hero.id, spell: 'a', kind: 'growth' })

  const heroBefore = hero.hp
  const bossBefore = boss.hp
  const crateBefore = crate.hp
  const standalone = structuredClone(g)
  statuses(g, 0.1)

  assert.ok(hero.slow >= 0.4, 'enemy water slows hero')
  assert.ok(hero.fieldHeat && hero.hp < heroBefore, 'enemy fire burns hero despite player heal')
  assert.ok(boss.fieldHeat && boss.hp < bossBefore, 'player fire hurts boss')
  assert.ok(crate.fieldHeat && crate.hp < crateBefore, 'player fire hurts non-fighter damageable body')
  assert.ok(ticker.slow < 0.5, 'non-body affected entity still ticks conditions')

  // Verify standalone tickPaint matches statuses() on hero and crate.
  tickPaint(standalone, standalone.actors[0], 0.1)
  assert.ok(Math.abs(standalone.actors[0].hp - hero.hp) < 1e-9)
  assert.equal(standalone.actors[0].fieldHeat, hero.fieldHeat)

  // Steam clears burn on both hero and enemy regardless of owner.
  w.spawnField({ ...baseField, id: 907, x: 0, z: 0, owner: hero.id, spell: 'xb', kind: 'steam' })
  w.spawnField({ ...baseField, id: 908, x: 4, z: 0, owner: boss.id, spell: 'xb', kind: 'steam' })
  statuses(g, 0.1)
  assert.equal(hero.burn, 0)
  assert.equal(boss.burn, 0)
})

test('subsidence grid stays exact after structuredClone and fracture with isolated per-game caches', () => {
  const base = createGame('training', [player], 7)
  ecs(base).remove(base.actors.slice(1))
  const hero = base.actors[0]
  hero.x = 0
  hero.z = 0
  step(base, {}, dt)
  assert.equal(ground(base, { x: 0, z: 0 }), 0)
  assert.equal(groundFromGrid(syncSubsidence(base), 0, 0), 0)

  const cloneA = structuredClone(base)
  const cloneB = structuredClone(base)
  const centerTile = tileAt(cloneA, { x: 0, z: 0 })!
  fracture(cloneA, centerTile, player.id, 'bb', centerTile.hp / 2, 0, 1)
  const expectedHalf = -CRATER * (cloneA.damage[centerTile.id] / centerTile.hp) ** 2
  assert.ok(Math.abs(ground(cloneA, { x: 0, z: 0 }) - expectedHalf) < 1e-9)
  assert.ok(Math.abs(groundFromGrid(syncSubsidence(cloneA), 0, 0) - expectedHalf) < 1e-9)
  assert.ok(Math.abs(groundFromGrid(syncSubsidence(cloneA), 1, 0) - expectedHalf * 0.5) < 1e-9)

  // Stepping cloneA settles hero into the crater while base and cloneB remain flat.
  step(cloneA, {}, 0.4)
  step(base, {}, 0.4)
  step(cloneB, {}, 0.4)
  assert.ok(Math.abs(cloneA.actors[0].y - expectedHalf) < 1e-6)
  assert.equal(base.actors[0].y, 0)
  assert.equal(cloneB.actors[0].y, 0)

  // Cloning after fracture copies existing craters and isolates subsequent fractures.
  const cloneC = structuredClone(cloneA)
  const eastTile = tileAt(cloneC, { x: 2, z: 0 })!
  fracture(cloneC, eastTile, player.id, 'bb', eastTile.hp, 1, 0)
  assert.ok(Math.abs(groundFromGrid(syncSubsidence(cloneC), 2, 0) - -CRATER) < 1e-9)
  assert.ok(Math.abs(groundFromGrid(syncSubsidence(cloneC), 1, 0) - (expectedHalf - CRATER) * 0.5) < 1e-9)
  assert.equal(groundFromGrid(syncSubsidence(cloneA), 2, 0), 0)
})

test('recipe lookup and mid-fight combat replay remain deterministic across fields, hazards, and swarm', () => {
  assert.equal(recipe([]), 'ink')
  assert.equal(recipe(['a']), 'a')
  assert.equal(recipe(['a', 'y', 'b', 'x']), 'oops')
  assert.equal(recipe(['a', 'y'], 'xb'), 'xbya')
  assert.equal(recipe(['x', 'x', 'a', 'y', 'b', 'a'] as Element[]), 'byaa')

  const g = createBossPractice({ ...player, role: 'mage' }, 27, 'hard')
  g.actors[0].invuln = 30
  step(g, {}, 2.5)
  // Put live fields, hazards, projectiles, craters, rushing and seeking roaches in flight.
  step(g, { p: { ...idle(), heavy: true, press: ['x', 'x', 'x', 'x'], az: -1 } }, 0.35)
  step(g, { p: { ...idle(), az: -1 } }, 0.2)
  step(g, { p: { ...idle(), light: true, press: ['b', 'b'], az: -1 } }, 0.2)
  step(g, { p: { ...idle(), az: -1 } }, 0.15)
  assert.ok(g.swarm.length > 100 && (g.fields.length > 0 || g.hazards.length > 0 || g.projectiles.length > 0))

  const resumed = structuredClone(g)
  for (let i = 0; i < 90; i++) {
    const input: Record<string, Input> =
      i === 20
        ? { p: { ...idle(), light: true, press: ['x', 'y'], az: -1 } }
        : i === 35
          ? { p: { ...idle(), az: -1 } }
          : {}
    step(g, input, dt)
    step(resumed, input, dt)
  }
  assert.deepEqual(resumed, g)
})
