import { loadSpell } from './finishers.ts'
import { ecs } from '../src/ecs/world.ts'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { cast, hurt, plannedSummon, preview } from '../src/combat.ts'
import { placeField } from '../src/alchemy.ts'
import { distance, ground } from '../src/collision.ts'
import {
  idle,
  comboOnly,
  RECIPES,
  type Actor,
  type Attack,
  type Element,
  type Game,
  type Role,
  type Spell,
} from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { layout } from '../src/terrain.ts'
import { clearProps } from './stageProps.ts'

// Keep three standing fighters in the open centre of a real map. No AI can
// alter the aim line or mask damage in the co-op cases.
function arena(mode: 'horde' | 'pvp' = 'pvp', role: Role = 'mage') {
  const game = createGame(
    mode,
    ['p', 'q', 'r'].map((id) => ({ id, name: id, role, skin: 0 })),
  )
  if (game.phase === 'intro') step(game, {}, game.timer)
  ecs(game).remove(game.actors.slice(3))
  game.nextSpawn = 100
  clearProps(game)
  const [a, b, c] = game.actors
  Object.assign(a, { x: 0, z: 4, dx: 0, dz: -1, invuln: 0 })
  Object.assign(b, { x: 0, z: -4, dx: 0, dz: 1, invuln: 0 })
  Object.assign(c, { x: 5, z: 0, dx: -1, dz: 0, invuln: 0 })
  return { game, a, b, c }
}
function aim(a: Actor, spell: Spell, attack: Attack = 'light', range = 8, charge = 0.5) {
  a.queue = [...spell] as Element[]
  a.attack = attack
  a.charge = charge
  a.range = range
}
function puddle(game: Game, a: Actor, x: number, z: number) {
  const { color } = RECIPES.x
  placeField(game, { id: ++game.seq, x, z, r: 2.65, owner: a.id, spell: 'x', color, time: game.time })
}
function release(game: Game, a: Actor, spell: Spell, attack: Attack = 'light', range = 8, charge = 0.5) {
  aim(a, spell, attack, range, charge)
  cast(game, a, attack)
}

test('crossing fire and water shots consume each other in one steam burst between the casters', () => {
  for (const first of ['b', 'x'] as const) {
    const { game, a, b } = arena('pvp', 'ranger')
    release(game, a, first)
    release(game, b, first === 'b' ? 'x' : 'b')
    step(game, {}, 0.5)
    assert.equal(game.projectiles.length, 0)
    assert.deepEqual(
      game.events.filter((e) => e.kind === 'reaction').map((e) => e.spell),
      ['xb'],
    )
    const impacts = game.events.filter((e) => e.kind === 'impact')
    assert.equal(impacts.length, 1)
    assert.ok(Math.abs(impacts[0].z) < 0.5)
    assert.equal(game.fields[0].kind, 'steam')
    assert.deepEqual(
      game.actors.filter((f) => f.combo).map((f) => f.id),
      [impacts[0].owner],
    )
    assert.equal(a.hp, a.maxHp)
    assert.equal(b.hp, b.maxHp)
  }
})

test('a beam conducts across fresh water, hits each enemy once and leaves the original stain intact', () => {
  const { game, a, b, c } = arena()
  release(game, a, 'x', 'heavy', 4)
  step(game, {}, 0.85)
  const [pool] = game.fields
  assert.equal(pool.kind, 'water')
  const before = structuredClone(game.paint)
  b.z = 0
  aim(a, 'y')
  const snapshot = structuredClone(game)
  const end = preview(game, a)!
  assert.deepEqual(game, snapshot, 'preview must not consume water or damage targets')
  cast(game, a, 'light')
  assert.equal(game.projectiles.length, 0)
  assert.equal(game.events.find((e) => e.kind === 'beam')!.r, distance(a, end))
  assert.ok(game.events.some((e) => e.kind === 'reaction' && e.spell === 'xy'))
  assert.ok(game.events.some((e) => e.kind === 'chain' && e.target === c.id))
  assert.ok(b.stun > 0 && c.stun > 0)
  assert.deepEqual(
    game.events.filter((e) => e.kind === 'hit' && e.shock).map((e) => e.target),
    [b.id, c.id],
  )
  assert.equal(game.events.filter((e) => e.kind === 'hit' && e.target === c.id).length, 1)
  assert.ok(game.fields.some((f) => f.kind === 'storm'))
  assert.ok(!game.fields.includes(pool))
  assert.deepEqual(game.paint.slice(0, before.length), before)
})

test('a delayed Spark catches lingering water and cooling fires, but never a dried stain', () => {
  for (const [spell, wait, result] of [
    ['x', 5, 'xy'],
    ['b', 3.5, 'by'],
    ['bb', 4.75, 'by'],
  ] as const) {
    for (const dry of [false, true]) {
      const { game, a } = arena()
      release(game, a, spell, 'heavy', 4)
      step(game, {}, 0.9)
      const [patch] = game.fields
      assert.equal(patch.spell, spell)
      step(game, {}, patch.time + wait + (dry ? 1 : 0) - game.time)
      assert.equal(game.fields.includes(patch), !dry)
      assert.ok(game.paint.some((s) => s.id === patch.id))
      release(game, a, 'y')
      assert.deepEqual(
        game.events.filter((e) => e.kind === 'reaction').map((e) => e.spell),
        dry ? [] : [result],
      )
      assert.ok(!game.fields.includes(patch))
    }
  }
})

test('overlapping flames cool without stacking and a late Water cast puts them out', () => {
  const { game, a, b } = arena()
  b.z = -9
  for (let i = 0; i < 2; i++) release(game, a, 'b', 'heavy', 4)
  step(game, {}, 0.9)
  assert.equal(game.fields.length, 1, 'fresh fire takes over the spot')
  const [patch] = game.fields
  b.x = patch.x
  b.z = patch.z
  b.y = ground(game, b)
  const start = b.hp
  step(game, {}, 0.5)
  const initial = start - b.hp
  assert.ok(Math.abs(initial - 4) < 0.01)
  const glow = b.fieldHeat
  assert.ok(glow && !b.burn, 'contact should glow without applying a second burn')
  step(game, {}, 1.8)
  const hot = b.hp
  step(game, {}, 0.5)
  assert.ok(b.hp < hot && hot - b.hp < initial)
  assert.ok(b.fieldHeat && b.fieldHeat < glow)
  release(game, a, 'x')
  // Field heat is sampled on the next live tick after the Steam hit.
  step(game, {}, 0.4 + (game.hitStop?.left ?? 0))
  assert.deepEqual(
    game.fields.map((f) => f.kind),
    ['steam'],
  )
  assert.equal(b.burn, 0)
  assert.equal(b.fieldHeat, undefined)
})

test('a beam counter intercepts a flying water shot, but cannot pass through intact cover', () => {
  const { game, a, b } = arena()
  release(game, b, 'x')
  step(game, {}, 0.15)
  release(game, a, 'y')
  assert.ok(game.events.some((e) => e.kind === 'reaction' && e.spell === 'xy'))
  step(game, {}, 0.2)
  assert.equal(game.projectiles.length, 0)
  const dry = arena()
  const wall = layout(dry.game).walls.find((w) => w.z < 0 && w.yaw === Math.PI)!
  Object.assign(dry.a, { x: wall.x, z: wall.z + 6 })
  Object.assign(dry.b, { x: wall.x, z: wall.z - 2 })
  release(dry.game, dry.a, 'y')
  const beam = dry.game.events.find((e) => e.kind === 'beam')!
  assert.ok(beam.r > 5 && beam.r < 6)
  assert.ok(dry.game.damage[wall.id] > 0)
  assert.equal(dry.b.hp, dry.b.maxHp)
})

test('touching puddles carry Storm across empty ground without double-hitting a shared target', () => {
  const { game, a, b, c } = arena()
  Object.assign(c, { x: -3, z: 6 })
  for (const x of [0, 4]) puddle(game, a, x, 0)
  assert.equal(game.fields.filter((f) => f.kind === 'water').length, 2)
  Object.assign(a, { dx: 0, dz: -1 })
  Object.assign(c, { x: 6, z: 0 })
  Object.assign(b, { x: 2, z: 0 })
  release(game, a, 'y')
  assert.equal(game.fields.filter((f) => f.kind === 'storm').length, 2)
  assert.ok(game.events.some((e) => e.kind === 'chain' && !e.target))
  for (const actor of [b, c]) {
    assert.ok(actor.stun > 0)
    assert.equal(game.events.filter((e) => e.kind === 'hit' && e.target === actor.id).length, 1)
  }
  assert.ok(b.maxHp - b.hp > c.maxHp - c.hp)
})

test('active statuses still react when a target moves off its original stain', () => {
  for (const [status, input, result] of [
    ['burn', 'x', 'xb'],
    ['slow', 'y', 'xy'],
    ['root', 'b', 'ba'],
    ['slow', 'a', 'xa'],
    ['burn', 'y', 'by'],
    ['root', 'y', 'ya'],
  ] as const) {
    const { game, a, b } = arena()
    b[status] = 1.5
    b.burnBy = a.id
    b.z = 1
    release(game, a, input)
    if (game.projectiles.length) step(game, {}, 0.45)
    assert.ok(
      game.events.some((e) => e.kind === 'reaction' && e.spell === result),
      result,
    )
    if (result === 'xb') assert.equal(b.burn + b.slow, 0)
    if (result === 'xy') assert.ok(b.stun > 0)
    if (result === 'ba') assert.ok(b.burn > 0 && b.root > 0)
    if (result === 'xa') assert.equal(game.fields[0].kind, 'heal')
    if (result === 'by') assert.ok(b.burn > 1.5)
    if (result === 'ya') assert.ok(b.vz > 0)
  }
})

test('direct Bloom respects cursor depth and the first body while a lob clears that same body', () => {
  for (const [attack, range, heal] of [
    ['light', 0.5, false],
    ['light', 9, true],
    ['heavy', 9, false],
  ] as const) {
    const { game, a, b } = arena('horde')
    b.z = -0.3
    b.hp = 35
    const point = { ...idle(), az: -1, aimDistance: range }
    step(game, { p: { ...point, [attack]: true, press: ['x', 'a'] } }, 0.25)
    assert.equal(a.lock, undefined)
    const end = preview(game, a)!
    assert.equal(end.friendly, false)
    step(game, { p: point }, 0.85)
    assert.equal(game.projectiles.length, 0)
    assert.equal(game.fields.length, 1)
    const patch = game.fields[0]
    assert.equal(patch.kind, 'heal')
    assert.ok(Math.abs(patch.z - end.z) < 0.13)
    if (heal) {
      assert.ok(patch.z > 0 && patch.z < 1)
      assert.ok(b.hp > 44)
    } else {
      assert.ok(Math.abs(patch.z - (4 - range)) < 0.05)
      assert.equal(b.hp, 35)
    }
  }
})

test('neutral Bloom targets an injured partner, then self when nobody else needs aid', () => {
  const { game, a, b } = arena('horde')
  b.hp -= 30
  const castBloom = { ...idle(), press: ['a', 'x'] as Element[], light: true }
  step(game, { p: castBloom }, 0.15)
  assert.equal(a.lock, b.id)
  const initial = b.hp
  step(game, {}, 1)
  assert.ok(b.hp > initial)
  b.hp = b.maxHp
  a.hp = 15
  step(game, { p: castBloom }, 0.15)
  assert.equal(a.range, 0)
  step(game, {}, 0.02)
  assert.ok(a.hp > 23)
  assert.equal(game.projectiles.length, 0)
})

test('co-op interception takes reduced, capped damage without awards, stun or a burn', () => {
  const { game, a, b, c } = arena('horde', 'ranger')
  Object.assign(c, { x: 0, z: 0 })
  aim(a, 'b', 'light', 8, 1)
  assert.ok(preview(game, a)?.friendly)
  cast(game, a, 'light')
  step(game, {}, 0.25)
  assert.equal(game.projectiles.length, 0)
  assert.equal(b.hp, b.maxHp)
  const hit = game.events.find((e) => e.kind === 'hit' && e.target === c.id)!
  assert.ok(hit.friendly)
  assert.ok(Math.abs(hit.value! - 34 * 0.28) < 0.001)
  assert.equal(c.burn + c.stun + c.root, 0)
  const hp = c.hp
  hurt(game, a.id, c, 300, 'b', 0, 1)
  assert.equal(c.hp, hp, 'overlapping hits share a single accident window')
  step(game, {}, 0.8)
  hurt(game, a.id, c, 300, 'b', 0, 1)
  assert.equal(c.hp, hp - 16)
  step(game, {}, 0.8)
  c.hp = 3
  hurt(game, a.id, c, 300, 'b', 0, 1)
  assert.equal(c.deaths, 1)
  assert.equal(a.damage + a.kills, 0)
  assert.ok(game.events.some((e) => e.kind === 'death' && e.friendly))
})

test('summon previews match every committed strike while older marks stay live', () => {
  for (const role of ['mage', 'ranger', 'warrior'] as const) {
    const { game, a, b } = arena('horde', role)
    release(game, b, 'bby', 'heavy', 4)
    for (const spell of ['bbby', 'xxa', 'xyy', 'byy', 'xxxy', 'xbya'] as const) {
      aim(a, spell, 'heavy', 4, 1)
      loadSpell(game, a, spell)
      const before = structuredClone(game)
      const marks = plannedSummon(game, a)
      assert.deepEqual(game, before)
      assert.ok(marks.length > 0)
      cast(game, a, 'heavy')
      assert.deepEqual(game.hazards.slice(before.hazards.length), marks)
    }
  }
})

test('fan previews mark friendly risk on the intercepted side only', () => {
  const { game, a, b } = arena('horde', 'ranger')
  const angle = 0.27
  b.x = 8 * Math.tan(angle)
  aim(a, 'b', 'heavy', 8, 1)
  const side = preview(game, a, angle)
  assert.ok(side?.friendly)
  assert.ok(!preview(game, a)?.friendly)
  assert.ok(!preview(game, a, -angle)?.friendly)
  cast(game, a, 'heavy')
  step(game, {}, 0.3)
  assert.ok(game.events.some((e) => e.kind === 'impact' && distance(e, side) < 0.13))
  assert.ok(b.hp < b.maxHp)
})

test('a close meteor can singe its caster but never inflicts full damage, status or a second burn', () => {
  const { game, a } = arena('horde')
  release(game, a, 'bby', 'heavy', 0.6, 1)
  step(game, {}, 0.4)
  assert.equal(a.hp, a.maxHp)
  step(game, {}, 0.5)
  assert.equal(a.hp, a.maxHp - 12)
  assert.equal(a.burn + a.stun, 0)
  step(game, {}, 1)
  assert.equal(a.hp, a.maxHp - 12)
  const melee = arena('horde', 'warrior')
  release(melee.game, melee.a, 'b', 'heavy', 2, 1)
  assert.equal(melee.a.hp, melee.a.maxHp)
})

test('a death paints a large inert stain even for spells that normally leave damaging ground', () => {
  const { game, a, b } = arena()
  hurt(game, a.id, b, 500, 'bb', 0, -1)
  assert.equal(a.kills, 1)
  assert.equal(a.damage, b.maxHp)
  assert.equal(game.paint.length, 1)
  const stain = game.paint[0]
  assert.ok(stain.death && stain.r >= 3)
  assert.equal(game.fields.length, 0)
})

test('a failed mix does to its caster what those colors would, and never touches anyone else', () => {
  const duds = (Object.keys(RECIPES) as Spell[]).filter((key) => RECIPES[key].dud)
  // Overloading and three-color conflicts have different consequences.
  for (const spell of Object.keys(RECIPES) as Spell[])
    assert.equal(
      !!RECIPES[spell].dud,
      spell === 'oops' || (new Set(spell).size === 3 && spell !== 'ink' && !comboOnly(spell)),
      spell,
    )
  for (const role of ['mage', 'warrior', 'ranger'] as const)
    for (const dud of duds) {
      const { game, a, b } = arena('horde', role)
      const damage = { ...game.damage }
      b.z = 2.5
      a.hp = 4
      step(
        game,
        {
          p: {
            ...idle(),
            press: Array.from(dud === 'oops' ? 'xxbb' : dud).reverse() as Element[],
            heavy: true,
          },
        },
        0.2,
      )
      step(game, {}, 0.02)
      assert.ok(game.events.some((e) => e.kind === 'dud'))
      const kind = RECIPES[dud].dud
      const hurts = kind === 'burst' || kind === 'shock'
      assert.equal(a.hp, hurts ? 1 : 4, dud)
      assert.equal(a.stun > 0, hurts, dud)
      assert.equal(a.root > 0, kind === 'snare', dud)
      assert.equal(a.queue.length, 0)
      assert.ok(a.cooldown > 0.3)
      assert.equal(b.hp, b.maxHp)
      assert.equal(game.projectiles.length + game.hazards.length + game.paint.length, 0)
      assert.deepEqual(game.damage, damage)
    }
})
