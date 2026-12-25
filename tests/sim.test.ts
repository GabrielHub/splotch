import { ecs } from '../src/ecs/world.ts'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import {
  ELEMENTS,
  FINISHERS,
  idle,
  MAX_MIX,
  PVP_KILLS,
  recipe,
  RECIPES,
  type Element,
  type Game,
  type Input,
  type Player,
  type Role,
} from '../src/model.ts'
import { Prediction } from '../src/prediction.ts'
import { createGame, step } from '../src/sim.ts'
import { MANA } from '../src/systems/rules.ts'
import { isBoss } from '../src/enemies.ts'
import { distance, ground } from '../src/collision.ts'
import { tileAt } from '../src/terrain.ts'
import { WORKS } from '../src/works.ts'
import { opening } from './climb.ts'

const player = (role: Role = 'mage', id = 'p', bot = false): Player => ({ id, name: id, role, skin: 0, bot })
const act = (g: Game, seconds: number, action: Partial<Input> = {}) =>
  step(g, { p: { ...idle(), ...action } }, seconds)

test('every sequence resolves to a reachable recipe and every summon lands on a playable slab', () => {
  const seen = new Set<string>()
  function visit(queue: Element[]) {
    const key = recipe(queue)
    const mix = RECIPES[key]
    const colors = new Set(queue).size
    assert.equal(!!mix.dud, colors >= 3 || (queue.length === MAX_MIX && colors > 1), queue.join(''))
    assert.ok(mix, queue.join(''))
    assert.equal(key, recipe(queue.toReversed()))
    if (mix.dud) {
      assert.ok(queue.length >= 3)
      seen.add(key)
    } else if (queue.length >= 3 && !seen.has(key)) {
      assert.ok(mix.summon)
      const g = createGame('training', [player()])
      act(g, 1.1, { heavy: true, press: queue })
      act(g, 0.02)
      assert.ok(g.hazards.length > 0)
      const marks = g.hazards.slice()
      const kind = WORKS[key] ? 'work' : mix.summon?.kind
      assert.ok(marks.every((h) => h.spell === key && h.kind === kind && tileAt(g, h)))
      const duration = Math.max(...marks.map((h) => h.duration)) + 0.1
      const end = g.time + duration
      act(g, duration)
      if (g.time < end - 1e-6) act(g, end - g.time + (g.hitStop?.left ?? 0) + 1 / 60)
      assert.equal(g.hazards.length, 0)
      assert.ok(g.events.filter((e) => e.hazard).every((e) => tileAt(g, e)))
    }
    seen.add(key)
    if (queue.length < MAX_MIX) for (const button of ELEMENTS) visit([...queue, button])
  }
  visit([])
  for (const row of Object.values(FINISHERS))
    for (const spell of Object.values(row)) {
      assert.ok(!seen.has(spell))
    }
  const earned = new Set(Object.values(FINISHERS).flatMap((row) => Object.values(row)))
  assert.equal(earned.size, 23)
  assert.deepEqual(new Set([...seen, ...earned]), new Set(Object.keys(RECIPES)))
})

test('an aimed Meteor lands on the chosen ground in front of a distant rival', () => {
  const g = createGame('training', [player()])
  const mage = g.actors[0]
  const mark = { az: -1, aimDistance: 2 }
  act(g, 0.6, { ...mark, heavy: true, press: ['b', 'b', 'y'] })
  assert.equal(mage.lock, undefined)
  act(g, 0.02, mark)
  assert.equal(g.hazards.length, 1)
  assert.ok(Math.abs(g.hazards[0].z - (mage.z - 2)) < 0.001)
  assert.equal(g.hazards[0].kind, 'meteor')
})

test('mixing keeps four inputs in order and clears a held cast without leaking a shot', () => {
  const g = createGame('training', [player()])
  const me = g.actors[0]
  act(g, 0.03, { press: ['a'] })
  act(g, 0.12, { press: ['b', 'x', 'a', 'y'], light: true })
  assert.deepEqual(me.queue, ['b', 'x', 'a', 'y'])
  assert.equal(recipe(me.queue), recipe(['x', 'b', 'y', 'a']))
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
  assert.equal(target.burn, 0)
  assert.ok(g.events.some((e) => e.kind === 'reaction' && e.spell === 'xb'))
  assert.ok(g.fields.some((f) => f.kind === 'steam'))
  // The stream shoved it out of the group.
  Object.assign(target, { x: 0, z: -2, vx: 0, vz: 0 })
  act(g, 0.12, { light: true, press: ['x', 'y'] })
  act(g, 0.41)
  const chains = g.events.filter((e) => e.kind === 'chain')
  assert.ok(chains.length > 0)
  assert.equal(new Set(chains.map((e) => e.target)).size, chains.length)
  assert.ok(g.actors.some((a) => a.stun > 0))
})

test('Meteor leaves the arena untouched until impact, then launches foes and tears a crater', () => {
  const g = createGame('training', [player()])
  const [, target, dodger] = g.actors
  target.hp = target.maxHp = 350
  act(g, 1.1, { press: ['b', 'y', 'b'], heavy: true })
  act(g, 0.2)
  const [zone] = g.hazards
  assert.equal(zone.kind, 'meteor')
  assert.ok(zone.life > 0 && zone.life < zone.duration)
  assert.ok(distance(target, zone) < 0.01)
  assert.ok(distance(dodger, zone) < zone.r)
  assert.equal(g.paint.length, 0)
  assert.ok(ground(g, zone) === 0)
  dodger.x = -7
  act(g, zone.life + 0.03)
  assert.ok(g.events.some((e) => e.kind === 'impact' && e.hazard === 'meteor'))
  assert.ok(g.paint.some((p) => p.color === RECIPES.bby.color))
  assert.ok(ground(g, zone) < -0.9)
  assert.equal(dodger.hp, dodger.maxHp)
  assert.equal(g.hitStop?.kind, 'smash')
  act(g, g.hitStop!.left + 0.04)
  assert.ok(target.hp < target.maxHp - 95 && target.y > 0 && target.vy > 0 && target.launch)
})

test('charge widens a meteor shower and class determines delivery and reach', () => {
  const volley = (role: Role, duration: number) => {
    const g = createGame('training', [player(role)])
    g.actors[1].z = -7
    ecs(g).remove(g.actors.slice(2))
    Object.assign(g.actors[0], { combo: 'by', comboUntil: 4 })
    act(g, duration, { press: ['b'], heavy: true })
    act(g, 0.02)
    return g
  }
  const mage = volley('mage', 1.1)
  const tap = volley('mage', 0.05)
  assert.ok(mage.hazards[0].r > tap.hazards[0].r)
  assert.ok(mage.hazards.some((h) => distance(h, mage.actors[1]) < 0.01))
  assert.equal(mage.projectiles.length, 0)
  const ranger = volley('ranger', 1.1)
  assert.equal(ranger.projectiles.length, 5)
  assert.ok(ranger.hazards[0].r < mage.hazards[0].r)
  const warrior = volley('warrior', 1.1)
  assert.ok(warrior.hazards.every((h) => distance(h, warrior.actors[0]) < 4))
  act(warrior, 2)
  assert.equal(warrior.actors[1].hp, warrior.actors[1].maxHp)
})

test('Supernova draws targets inward before the blast, and an Oasis roots them in place', () => {
  const g = createGame('training', [player()])
  const [, , target] = g.actors
  target.hp = target.maxHp = 500
  Object.assign(g.actors[0], { combo: 'xb', comboUntil: 4 })
  act(g, 1.1, { press: ['a', 'y'], heavy: true })
  act(g, 0.02)
  const [zone] = g.hazards
  const before = distance(target, zone)
  act(g, 0.52)
  assert.ok(distance(target, zone) < before / 2)
  assert.equal(target.hp, target.maxHp)
  act(g, 0.35)
  assert.ok(target.hp < target.maxHp && target.vy > 0)
  const snare = createGame('training', [player()])
  snare.actors[1].hp = 200
  act(snare, 0.3, { press: ['a', 'x', 'a'], heavy: true })
  act(snare, 0.6)
  assert.ok(snare.actors[1].root > 0)
})

test('movement faces travel until a cast, stays locked as rivals cross and keeps airborne momentum', () => {
  const g = createGame('training', [player()])
  const [me, first, second] = g.actors
  act(g, 0.16, { mx: 1 })
  assert.ok(me.vx > 5 && me.dx > 0.99)
  act(g, 0.1, { light: true })
  assert.equal(me.lock, first.id)
  second.x = me.x + 1.2
  second.z = first.z + 0.55
  assert.ok(distance(me, second) < distance(me, first))
  act(g, 0.1, { light: true })
  assert.equal(me.lock, first.id)
  Object.assign(me, {
    y: 1,
    vy: 4,
    vx: 15,
    vz: 0,
    launch: { until: g.time + 0.5, owner: first.id, spell: 'bby' },
  })
  const copy = structuredClone(g)
  act(g, 0.2, { mx: -1, dash: true, clear: true })
  act(copy, 0.2, { clear: true })
  assert.equal(me.vx, copy.actors[0].vx)
  assert.ok(me.x > 3 && me.dashCd === 0)
})

test('Ranger stops at the first aligned target and changes to a fan on charged heavy', () => {
  const g = createGame('training', [player('ranger')])
  const [me, front, back] = g.actors
  back.x = 0
  back.z = -6
  act(g, 0.75, { light: true, press: ['a'], az: -1 })
  act(g, 0.42, { az: -1 })
  assert.ok(front.hp < front.maxHp)
  assert.equal(back.hp, back.maxHp)
  assert.equal(g.projectiles.length, 0)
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
  assert.equal(g.paint.length, 0, 'missing with a swipe leaves no stain')
  step(g, { foe: { ...idle(), light: true, press: ['x', 'b'] } }, 0.16)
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

test('fresh Bloom heals allies, then dries without removing the visible stain', () => {
  const g = createGame('horde', [player('warrior'), player('mage', 'ally')])
  step(g, {}, g.timer)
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
  const g = createGame(
    'horde',
    [player('mage', 'p', true), player('ranger', 'ally', true)],
    opening('Floodgate', 12),
  )
  const [first, second] = g.actors
  second.hp = 0
  for (let n = 0; n < 9000 && !g.actors.some((a) => isBoss(a.kind) && a.windup > 0); n++) step(g, {}, 1 / 30)
  assert.ok(second.hp > 0)
  assert.ok(g.wave === 5 && g.actors.some((a) => isBoss(a.kind) && a.windup > 0))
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
  // A single final blast can simultaneously score more than one knockout.
  assert.ok(a.actors.find((p) => p.id === a.winner)!.kills >= PVP_KILLS)
  assert.deepEqual(a.actors, b.actors)
  assert.deepEqual(a.paint, b.paint)
  assert.deepEqual(a.damage, b.damage)
})

test('Mage bolts intercept a crossing rival at eight metres and respect deliberate mouse aim', () => {
  for (const speed of [2.4, 3.05]) {
    for (const mouse of [false, true]) {
      const g = createGame('pvp', [player(), player('mage', 'q')], 1)
      const [a, b] = g.actors
      Object.assign(a, { x: 0, z: 4 })
      Object.assign(b, { x: 0, z: -4, vx: speed, invuln: 0 })
      for (let i = 0; i < 32; i++) {
        const p = { ...idle(), mouse, light: i === 0, ax: mouse ? 0.12 : 0, az: mouse ? -1 : 0 }
        step(g, { p, q: { ...idle(), mx: speed / 6.8 } }, 1 / 60)
        if (i === 1 && mouse) assert.ok(Math.abs(a.dx / -a.dz - 0.12) < 1e-6)
      }
      assert.ok(b.hp < b.maxHp)
    }
  }
})

test('rapid taps keep their normal cadence for a burst, then wait briefly for mana', () => {
  for (const attack of ['light', 'heavy'] as const) {
    const g = createGame('training', [player('ranger')])
    const me = g.actors[0]
    const cost = MANA[attack]
    const burst = Math.floor(MANA.max / cost)
    assert.ok(burst >= 8 && burst <= 16)
    // Release during recovery, then advance just past the end of that cooldown.
    const tap = () => {
      act(g, 1 / 60, { [attack]: true })
      act(g, me.cooldown + 1 / 120)
    }
    for (let i = 0; i < burst; i++) {
      tap()
      assert.equal(me.casts, i + 1)
      assert.equal(me.mana, MANA.max - me.casts * cost)
    }
    tap()
    assert.equal(me.cooldown, 0)
    assert.equal(me.casts, burst)
    assert.equal(me.attack, attack)
    act(g, 0.2)
    assert.equal(me.casts, burst + 1)
    assert.ok(me.mana >= 0 && me.mana < cost)
    act(g, 2.5)
    assert.equal(me.casts, burst + 1)
    assert.equal(me.mana, MANA.max)
  }
})

test('empty mana still allows dashing, mixing, charging and cancelling a queued release', () => {
  const g = createGame('pvp', [player(), player('ranger', 'q')])
  const [me, other] = g.actors
  me.mana = 0
  act(g, 1 / 60, { dash: true, mx: 1, heavy: true, press: ['b', 'b'] })
  act(g, 1 / 60, { press: ['y'] })
  assert.ok(me.dashCd > 0 && me.charge > 0 && me.casts === 0)
  assert.deepEqual(me.queue, ['b', 'b', 'y'])
  assert.equal(g.hazards.length, 0)
  act(g, 0.2, { clear: true })
  assert.equal(me.attack, null)
  assert.equal(me.casts, 0)
  assert.deepEqual(me.queue, [])
  act(g, 0.5, { heavy: true, press: ['b', 'b', 'y'] })
  const before = me.mana
  assert.ok(before > MANA.heavy && before < MANA.max)
  act(g, 1 / 60)
  assert.equal(me.casts, 1)
  assert.ok(me.mana < before && g.hazards.length > 0)
  assert.equal(other.mana, MANA.max)
})

test('a wave break restores mana for both survivors and revived players', () => {
  const g = createGame('horde', [player(), player('ranger', 'q')])
  step(g, {}, g.timer)
  const [me, ally] = g.actors
  me.mana = ally.mana = ally.hp = 0
  g.remaining = 0
  ecs(g).remove([...ecs(g).monsters])
  step(g, {}, 1 / 60)
  assert.equal(g.phase, 'break')
  assert.equal(me.mana, MANA.max)
  assert.equal(ally.mana, MANA.max)
})

test('early dash and released attack survive short lockouts once, expire, and respect cancel', () => {
  for (const wait of [0.034, 0.12, 0.25]) {
    const g = createGame('training', [player()], 2)
    const a = g.actors[0]
    a.dashCd = a.stun = wait
    act(g, 1 / 60, { dash: true, mx: 1, heavy: true })
    act(g, 0.3)
    assert.equal(a.dashCd > 0, wait < 0.15)
    assert.equal(a.casts, wait < 0.15 ? 1 : 0)
  }
  const g = createGame('training', [player()], 2)
  g.actors[0].stun = 0.08
  act(g, 1 / 60, { light: true })
  act(g, 0.2, { clear: true })
  assert.equal(g.actors[0].casts, 0)
})

test('prediction moves immediately, replays only unacknowledged motion and accepts corrections', () => {
  const server = createGame('pvp', [player(), player('mage', 'q')], 2)
  const client = structuredClone(server)
  const prediction = new Prediction()
  const input = { ...idle(), mx: 1 }
  prediction.reconcile(client, 'p', { seq: 0, held: 0 })
  const seq = prediction.sample(client, 'p', input, 1 / 60)
  assert.notEqual(client.actors[0].x, server.actors[0].x)
  assert.deepEqual(client.actors[1], server.actors[1])
  act(server, 2 / 60, input)
  prediction.sample(client, 'p', input, 1 / 60)
  const dash = { ...input, dash: true }
  prediction.sample(client, 'p', dash, 1 / 60)
  server.actors[0].x -= 0.4
  const update = structuredClone(server)
  prediction.reconcile(update, 'p', { seq, held: 1 })
  prediction.sample(update, 'p', input, 1 / 60)
  act(server, 1 / 60, dash)
  act(server, 1 / 60, input)
  assert.equal(update.actors[0].x, server.actors[0].x)
  assert.equal(update.actors[0].dashCd, 0)
})

test('a held-input acknowledgement cannot erase a dash still in flight', () => {
  const game = createGame('pvp', [player(), player('mage', 'q')], 2)
  const client = structuredClone(game)
  const prediction = new Prediction()
  const dt = 1 / 60
  prediction.reconcile(client, 'p', { seq: 0, held: 0 })
  const seq = prediction.sample(client, 'p', idle(), dt)
  const dash = { ...idle(), mx: 1, dash: true }
  const dashSeq = prediction.sample(client, 'p', dash, dt)
  act(game, dt * 3)
  const update = structuredClone(game)
  prediction.reconcile(update, 'p', { seq, held: 2 })
  prediction.sample(update, 'p', idle(), dt)
  act(game, dt, dash)
  act(game, dt)
  assert.equal(update.actors[0].x, game.actors[0].x)
  const confirmed = structuredClone(game)
  prediction.reconcile(confirmed, 'p', { seq: dashSeq, held: 1 })
  prediction.sample(confirmed, 'p', idle(), dt)
  act(game, dt)
  assert.equal(confirmed.actors[0].x, game.actors[0].x)
})
