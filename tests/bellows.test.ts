import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import type { Game, Player } from '../src/model.ts'
import { createStateDecoder, createStateEncoder } from '../src/protocol.ts'
import { step } from '../src/sim.ts'
import {
  BELLOWS,
  BRISTLE,
  BURST,
  FLAT,
  GULP,
  RISE,
  SWIM,
  sizeOf,
  spine,
} from '../src/systems/bosses/bellows.ts'
import type { Boss } from '../src/systems/bosses/kit.ts'
import { bossRun } from './bossRun.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 2, role: 'mage' }

function deep() {
  const game = bossRun('bellows', [me])
  const world = ecs(game)
  world.remove(world.monsters.filter((a) => a.kind !== 'bellows'))
  game.remaining = 0
  const boss = world.gimmick('bellows')[0] as Boss<'bellows'>
  boss.bellows.next = 1e4
  const hero = world.fighter(me.id)!
  Object.assign(boss, { x: 0, z: 0, dx: 0, dz: 1 })
  Object.assign(hero, { x: 0, z: 9, hp: 100, invuln: 0 })
  return { game, world, boss, b: boss.bellows, hero }
}
const run = (game: Game, seconds: number, until?: () => boolean) => {
  for (let t = 0; t < seconds && !until?.(); t += 1 / 60) step(game, {}, 1 / 60)
}

test('hits barely mark Bellows but fill it, Water fastest, and it grows with the air', () => {
  const { game, boss, b } = deep()
  const { hp, scale } = boss
  hurt(game, me.id, boss, 30, 'b', 0, -1)
  assert.ok(hp - boss.hp < 6)
  const dry = b.air - BELLOWS.start
  assert.ok(dry > 0.05)
  const before = b.air
  hurt(game, me.id, boss, 30, 'x', 0, -1)
  assert.ok(b.air - before > dry * 1.4)
  run(game, 0.05)
  assert.ok(boss.scale > scale)
  assert.equal(boss.scale, sizeOf(b.air))
})

test('left alone it lets its air go again', () => {
  const { game, b } = deep()
  b.air = 0.8
  b.struck = game.time
  run(game, 2)
  assert.equal(b.air, 0.8)
  run(game, 6)
  assert.ok(b.air < 0.75)
})

test('filled to the brim it bursts, tears round the court and lies flat and soft', () => {
  const { game, boss, b } = deep()
  b.air = 0.98
  hurt(game, me.id, boss, 60, 'b', 0, -1)
  assert.equal(b.state, BURST)
  assert.ok(game.events.some((e) => e.kind === 'pop'))
  let far = 0
  run(game, 6, () => {
    far = Math.max(far, Math.hypot(boss.x, boss.z))
    return b.state === FLAT
  })
  assert.equal(b.state, FLAT)
  assert.ok(far > 5 && far < 14, `it stays on the court: ${far}`)
  assert.ok((boss.exposed ?? 0) > 4)
  const hp = boss.hp
  hurt(game, me.id, boss, 40, 'b', 0, -1)
  assert.ok(hp - boss.hp > 25)
  run(game, 9, () => b.state === SWIM)
  assert.equal(b.state, SWIM)
  assert.equal(b.air, BELLOWS.start)
})

test('its gulp drags in whoever is in front and spares whoever is behind', () => {
  const { game, boss, b, hero } = deep()
  const pull = (z: number) => {
    Object.assign(boss, { x: 0, z: 0, dx: 0, dz: 1 })
    Object.assign(hero, { x: 0, z, vx: 0, vz: 0, invuln: 1e4 })
    b.state = GULP
    b.clock = 0.5
    step(game, {}, 1 / 60)
    return hero.vz
  }
  assert.ok(pull(6) < 0)
  assert.equal(pull(-6), 0)
})

test('a spell down its throat fills it more than one from behind', () => {
  const { game, boss, b, hero } = deep()
  const fill = (z: number) => {
    b.state = GULP
    b.air = 0.3
    hero.z = z
    hurt(game, me.id, boss, 40, 'b', 0, -1)
    return b.air - 0.3
  }
  assert.ok(fill(7) > fill(-7) * 1.8)
})

test('its spines catch who stands on a line and miss who stands between', () => {
  for (const [offset, hit] of [
    [0, true],
    [0.5, false],
  ] as const) {
    const { game, b, hero, boss } = deep()
    const a = spine(0.3, offset, false)
    Object.assign(hero, { x: Math.sin(a) * 8, z: Math.cos(a) * 8 })
    Object.assign(b, { state: BRISTLE, clock: 1 / 60, turn: 0.3, again: 0 })
    boss.dx = 0
    step(game, {}, 1 / 60)
    assert.equal(hero.hp < 100, hit, `at ${offset}`)
  }
})

test('nothing reaches it overhead, and it lands on whoever stays under it', () => {
  const { game, boss, b, hero } = deep()
  b.air = 0.8
  boss.bellows.next = 0
  b.beat = 1
  step(game, {}, 1 / 60)
  assert.equal(b.state, RISE)
  let high = 0
  run(game, 4, () => {
    high = Math.max(high, boss.y)
    return b.state !== RISE
  })
  assert.ok(high > 5)
  assert.equal(boss.y, 0)
  assert.ok(hero.hp < 100)
})

test('angry, it drops twice, and leaves the floor smoothly both times', () => {
  const { game, boss, b, hero } = deep()
  hero.invuln = 1e4
  Object.assign(b, { fury: 1, air: 0.8, beat: 1, next: 0 })
  boss.hp = boss.maxHp * 0.4
  let last = boss.y,
    drops = 0
  for (let i = 0; i < 400; i++) {
    b.struck = game.time
    if (drops) b.next = 1e4
    step(game, {}, 1 / 60)
    assert.ok(boss.y - last < 0.4, `it jumps ${boss.y - last} in one tick`)
    if (last > 0 && boss.y === 0) drops++
    last = boss.y
  }
  assert.equal(drops, 2)
})

test('dropped by the rim, it swims back in rather than snapping there', () => {
  const { game, boss, hero } = deep()
  hero.invuln = 1e4
  Object.assign(hero, { x: 0, z: -5 })
  Object.assign(boss, { x: -10.4, z: -12.4 })
  let x = boss.x,
    z = boss.z
  for (let i = 0; i < 240; i++) {
    step(game, {}, 1 / 60)
    assert.ok(Math.hypot(boss.x - x, boss.z - z) < 0.2, 'no jump')
    x = boss.x
    z = boss.z
  }
  assert.ok(Math.hypot(x, z) < 12)
})

test('a client sees its air, its size and what it is up to', () => {
  const { game, b, boss } = deep()
  const enc = createStateEncoder(),
    dec = createStateDecoder()
  let seq = 0
  const sync = () => {
    const out = dec.decode(
      enc.encode({ type: 'state', first: !seq, ack: { p: { seq: ++seq, held: 0 } }, data: game }),
    )
    assert.ok(out.type === 'state')
    return out.data.actors.find((a) => a.kind === 'bellows')!
  }
  sync()
  Object.assign(b, { state: RISE, clock: 1.2, air: 0.6, x: 3.1, z: -4.2 })
  boss.scale = sizeOf(0.6)
  const seen = sync()
  assert.equal(seen.bellows!.state, RISE)
  assert.ok(Math.abs(seen.bellows!.air - 0.6) < 0.01)
  assert.ok(Math.abs(seen.scale - boss.scale) < 0.02)
  assert.ok(Math.abs(seen.bellows!.x - 3.1) < 0.05)
})
