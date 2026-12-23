import assert from 'node:assert/strict'
import { Color } from 'three'
import { test } from 'vite-plus/test'
import { distance, hasContactMeta, radius } from '../src/collision.ts'
import { fracture, hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import type { Glow } from '../src/effects/draw.ts'
import { enemies } from '../src/enemies.ts'
import { brightness, LampLight, outlined } from '../src/lampLight.ts'
import { bossWave, jump, spawn } from '../src/lab/sim.ts'
import { idle, type Game, type Spell } from '../src/model.ts'
import { decodeMessage, encodeState } from '../src/protocol.ts'
import { step } from '../src/sim.ts'
import {
  AIM,
  CAUGHT,
  LAMPBLACK,
  LUNGE,
  PROWL,
  SMOTHER,
  STALK,
  lungeLength,
  shaded,
} from '../src/systems/bosses/lampblack.ts'
import type { Boss } from '../src/systems/bosses/kit.ts'
import { LAMP } from '../src/systems/courts.ts'
import { fuel, glowing, kindle, lit, snuff } from '../src/systems/lamps.ts'
import { clampTarget, layout } from '../src/terrain.ts'
import { bossRun } from './bossRun.ts'

const dt = 1 / 60
const lead = { id: 'p1', name: 'p1', role: 'mage' as const, skin: 0 }

// The boss alone with one mage, holding still until a case says otherwise.
function room(seed = 3) {
  const game = bossRun('lampblack', [lead], seed)
  const world = ecs(game)
  const boss = world.gimmick('lampblack')[0] as Boss<'lampblack'>
  world.remove(world.monsters.filter((a) => a !== boss))
  game.nextSpawn = 1e4
  boss.lampblack.next = 1e4
  boss.armor = 0
  const me = game.actors[0]
  Object.assign(me, { x: 0, z: 6, hp: 1e4, maxHp: 1e4 })
  return { game, boss, me, lamps: layout(game).lamps }
}
const strike = (game: Game, b: ReturnType<typeof layout>['lamps'][number], spell: Spell) =>
  fracture(game, b, 'p1', spell, 400, 0, 1)
function dealt(game: Game, boss: Boss<'lampblack'>, spell: Spell) {
  Object.assign(boss, { hp: boss.maxHp, armor: 0, mark: undefined, exposed: boss.exposed })
  hurt(game, 'p1', boss, 40, spell, 0, 1)
  return boss.maxHp - boss.hp
}
// It waits at a lamp with its snuffer over it.
function smothering() {
  const all = room()
  const { game, boss, lamps } = all
  for (const b of lamps) snuff(game, b, '')
  kindle(game, lamps[0], '')
  Object.assign(boss, { x: lamps[0].x + (lamps[0].x > 0 ? -2.2 : 2.2), z: lamps[0].z })
  Object.assign(boss.lampblack, { state: STALK, lamp: 1, clock: 6 })
  step(game, {}, dt)
  assert.equal(boss.lampblack.state, SMOTHER)
  return all
}

test('Fire and Spark light a lamp, Water puts it out, and nothing breaks one', () => {
  const { game, lamps } = room()
  assert.equal(lamps.length, LAMP.count)
  const [b] = lamps
  snuff(game, b, '')
  strike(game, b, 'ink')
  strike(game, b, 'a')
  assert.ok(!lit(game, b))
  for (const spell of ['b', 'y'] as const) {
    strike(game, b, spell)
    assert.equal(fuel(game, b), LAMP.full)
    strike(game, b, 'x')
    assert.ok(!lit(game, b))
  }
})

test('a lamp burns down on its own, and flames at its foot keep it going', () => {
  const { game, lamps } = room()
  for (const b of lamps) kindle(game, b, '')
  ecs(game).spawnField({
    id: ++game.seq,
    x: lamps[1].x,
    z: lamps[1].z,
    r: 2,
    color: '',
    owner: 'p1',
    spell: 'b',
    time: 0,
    kind: 'fire',
    life: 99,
    duration: 99,
  })
  for (let i = 0; i < 40 * 60; i++) step(game, {}, dt)
  assert.ok(!lit(game, lamps[0]))
  assert.ok(lit(game, lamps[1]))
})

test('a hit lands on Lampblack where light falls and passes through it in the dark', () => {
  const { game, boss, lamps } = room()
  for (const b of lamps) snuff(game, b, '')
  assert.ok(shaded(game, boss))
  const dark = dealt(game, boss, 'a'),
    spark = dealt(game, boss, 'y')
  Object.assign(boss, { x: lamps[0].x + 1.5, z: lamps[0].z })
  kindle(game, lamps[0], '')
  assert.ok(!shaded(game, boss))
  const seen = dealt(game, boss, 'a')
  assert.ok(spark > dark * 2, `${spark} ${dark}`)
  assert.ok(seen > dark * 6, `${seen} ${dark}`)
})

test('left alone it puts the lamp out and hits whoever stands under the snuffer', () => {
  const { game, boss, me, lamps } = smothering()
  Object.assign(me, { x: lamps[0].x, z: lamps[0].z + 1.6 })
  const hp = me.hp
  for (let i = 0; i < 240 && boss.lampblack.state === SMOTHER; i++) step(game, {}, dt)
  assert.equal(boss.lampblack.state, PROWL)
  assert.ok(!lit(game, lamps[0]))
  assert.ok(me.hp < hp)
})

test('the flame under the snuffer lasts until it comes down', () => {
  for (let late = 0; late < 4; late += 0.25) {
    const { game, boss, me, lamps } = smothering()
    game.time += late
    Object.assign(me, { x: lamps[0].x, z: lamps[0].z + 1.6 })
    const hp = me.hp
    while (boss.lampblack.state === SMOTHER) step(game, {}, dt)
    assert.ok(me.hp < hp, `no slam ${late} s into a step of oil`)
  }
})

test('feeding the lamp it is smothering catches it in the flare', () => {
  const { game, boss, lamps } = smothering()
  for (let i = 0; i < 4; i++) {
    assert.equal(boss.lampblack.state, SMOTHER)
    strike(game, lamps[0], i % 2 ? 'y' : 'b')
    step(game, {}, dt)
  }
  assert.equal(boss.lampblack.state, CAUGHT)
  assert.equal(fuel(game, lamps[0]), LAMP.full)
  assert.ok(boss.stun > 3 && boss.exposed! > 3)
  assert.ok(game.events.some((e) => e.kind === 'flare' && e.target === boss.id))
  while (boss.lampblack.clock) step(game, {}, dt)
  step(game, {}, dt)
  assert.equal(boss.lampblack.state, PROWL)
})

test('Water on the lamp helps nobody: it goes out and the boss moves on', () => {
  const { game, boss, lamps } = smothering()
  strike(game, lamps[0], 'x')
  step(game, {}, dt)
  assert.equal(boss.lampblack.state, PROWL)
})

test('it lunges along the line it drew, and a dash slips it', () => {
  for (const dashes of [false, true]) {
    const { game, boss, me, lamps } = room()
    for (const b of lamps) snuff(game, b, '')
    Object.assign(boss, { x: 0, z: 0 })
    Object.assign(me, { x: 0, z: 5 })
    boss.lampblack.next = 0
    step(game, {}, dt)
    const k = boss.lampblack
    assert.equal(k.state, AIM)
    assert.ok(distance(boss, k) <= lungeLength + 0.01)
    const end = { x: k.x, z: k.z }
    while (k.state === AIM) {
      Object.assign(me, { x: 0, z: 5, vx: 0, vz: 0, invuln: 0 })
      step(game, {}, dt)
    }
    const hp = me.hp
    for (let i = 0; i < 32; i++) {
      if (dashes) me.dash = 0.2
      step(game, { p1: idle() }, dt)
    }
    assert.equal(me.hp < hp, !dashes)
    // A body in the way slows it.
    if (dashes) assert.ok(distance(boss, end) < 1.5)
  }
})

test('it only lunges where its lane can be seen', () => {
  const { game, boss, me } = room()
  let waited = 0
  for (const b of layout(game).covers) {
    if (b.lamp || Math.hypot(b.x, b.z) > 12) continue
    // The cover stands between them, a step ahead of the boss.
    Object.assign(boss, { x: b.x, z: b.z - b.d / 2 - radius(boss) - 1 })
    Object.assign(me, { x: b.x, z: b.z + b.d / 2 + 3 })
    Object.assign(boss.lampblack, { state: PROWL, beat: 0, next: 0, again: 0 })
    step(game, {}, dt)
    if (boss.lampblack.state !== AIM) waited++
    else assert.ok(distance(boss, boss.lampblack) > LAMPBLACK.lunge.least - 0.5)
  }
  assert.ok(waited > 3)
})

test('nothing on the court is a safe place from it', () => {
  for (const seed of [3, 7, 12])
    for (const hides of [false, true])
      for (let i = 0; i < 40; i += i < 5 ? 1 : 3) {
        const { game, boss, me } = room(seed)
        const b = layout(game).covers[i]
        if (!b) break
        boss.lampblack.next = 0
        let quiet = 0
        for (let t = 0; t < 45 && quiet < 15; t += dt) {
          // Behind it, standing still or keeping it between them.
          const d = hides ? distance(boss, b) || 1 : 1
          const ux = hides ? (b.x - boss.x) / d : 0,
            uz = hides ? (b.z - boss.z) / d : 1
          const r = (hides ? Math.max(b.w, b.d) : b.d) / 2 + 0.8
          const x = b.x + ux * r - me.x,
            z = b.z + uz * r - me.z
          const by = t ? Math.min(1, (6 * dt) / (Math.hypot(x, z) || 1)) : 1
          Object.assign(me, { x: me.x + x * by, z: me.z + z * by, hp: 1e4, stun: 0 })
          step(game, {}, dt)
          quiet = [SMOTHER, LUNGE].includes(boss.lampblack.state) ? 0 : quiet + dt
        }
        assert.ok(quiet < 15, `seed ${seed}, cover ${b.id}, ${hides ? 'hiding' : 'standing'}`)
      }
})

test('at half health it swallows every light once', () => {
  const { game, boss, lamps } = room()
  for (const b of lamps) kindle(game, b, '')
  boss.hp = boss.maxHp / 2 - 1
  for (let i = 0; i < 150; i++) step(game, {}, dt)
  assert.equal(glowing(game), 0)
  assert.equal(boss.lampblack.gulped, 1)
  for (const b of lamps) kindle(game, b, '')
  for (let i = 0; i < 150; i++) step(game, {}, dt)
  assert.equal(glowing(game), LAMP.count)
})

test('its fight reaches a client that joins late', () => {
  const { game, boss, lamps } = smothering()
  strike(game, lamps[0], 'b')
  step(game, {}, dt)
  const wire = decodeMessage(encodeState({ type: 'state', data: game, first: true, ack: {} }))
  assert.ok(wire.type === 'state')
  const there = wire.data.actors.find((a) => a.kind === 'lampblack')!.lampblack!
  assert.equal(there.state, SMOTHER)
  assert.ok(Math.abs(there.clock - boss.lampblack.clock) < 0.02)
  assert.ok(Math.abs(there.flare - LAMPBLACK.feed) < 0.01)
  assert.deepEqual(
    layout(wire.data).lamps.map((b) => fuel(wire.data, b)),
    lamps.map((b) => fuel(game, b)),
  )
})

test('the lamps come back on when it falls', () => {
  const { game, boss, lamps } = room()
  for (const b of lamps) snuff(game, b, '')
  boss.hp = 1
  kindle(game, lamps[0], '')
  Object.assign(boss, { x: lamps[0].x + 1.5, z: lamps[0].z })
  hurt(game, 'p1', boss, 999, 'b', 0, 1)
  for (let i = 0; i < 10; i++) step(game, {}, dt)
  assert.equal(glowing(game), LAMP.count)
})

test('a moth smothers the nearest flame, a stun stops it, and in the dark it bites', () => {
  const { game, me } = room()
  jump(game, bossWave(game, 'lampblack') - 4)
  step(game, {}, dt)
  step(game, {}, game.timer)
  const world = ecs(game)
  world.remove([...world.monsters])
  game.nextSpawn = 1e4
  const house = layout(game).lamps
  for (const b of house) snuff(game, b, '')
  const [flame] = house
  kindle(game, flame, '')
  spawn(game, 'moth')
  const moth = world.monsters[0]
  assert.equal(moth.kind, 'moth')
  Object.assign(moth, { x: flame.x, z: flame.z + (flame.z > 0 ? -3 : 3), y: 0 })
  for (let i = 0; i < 300 && !moth.windup; i++) step(game, {}, dt)
  assert.equal(moth.attack, 'heavy')
  moth.stun = 0.3
  step(game, {}, dt)
  assert.equal(moth.windup, 0)
  for (let i = 0; i < 600 && lit(game, flame); i++) step(game, {}, dt)
  assert.equal(glowing(game), 0)
  me.invuln = 0
  Object.assign(me, { x: moth.x, z: moth.z + 1.4, hp: 1e4 })
  for (let i = 0; i < 400 && (moth.attack as string) !== 'light'; i++) step(game, {}, dt)
  assert.equal(moth.attack as string, 'light')
  assert.ok(moth.windup <= enemies.moth.windup * 1.2)
})

test('the room is black until a lamp or a spell lights it', () => {
  const { game, lamps } = room()
  const light = new LampLight()
  const lamp = lamps[0]
  for (const b of lamps) game.damage[b.id] = 0
  const look = (glows: Glow[] = []) => {
    light.update(game, 1, 0, glows, true)
    return brightness(lamp.x, lamp.z)
  }
  assert.ok(look() < 0.02)
  assert.equal(outlined(lamp.x, lamp.z), 0)
  assert.ok(look([{ x: lamp.x, z: lamp.z, intensity: 40, color: new Color('#ff7122') }]) > 0.9)
  game.damage[lamp.id] = LAMP.full
  assert.ok(look() > 0.9)
})

test('wherever somebody stands, it finds a way to them', () => {
  for (const seed of [3, 12, 21])
    for (let x = -14; x <= 14; x += 4)
      for (let z = -14; z <= 14; z += 4) {
        const { game, boss, me } = room(seed)
        const at = clampTarget(game, { x, z })
        if (distance(at, { x, z }) || layout(game).structMeta.some((m) => hasContactMeta(at, 0.4, m)))
          continue
        boss.lampblack.next = 0
        let quiet = 0
        for (let t = 0; t < 60 && quiet < 15; t += dt) {
          Object.assign(me, { ...at, vx: 0, vz: 0, hp: 1e4 })
          step(game, {}, dt)
          quiet = [SMOTHER, LUNGE].includes(boss.lampblack.state) ? 0 : quiet + dt
        }
        assert.ok(quiet < 15, `seed ${seed} at ${x}, ${z}`)
      }
})
