import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs, type PropRow } from '../src/ecs/world.ts'
import type { Game, Player } from '../src/model.ts'
import { idle } from '../src/model.ts'
import { createStateDecoder, createStateEncoder } from '../src/protocol.ts'
import { step } from '../src/sim.ts'
import { FLAT, GUARD, KINGPIN, dyeOf, standing } from '../src/systems/bosses/kingpin.ts'
import { propsOf, type Boss } from '../src/systems/bosses/kit.ts'
import { knock } from '../src/systems/rolling.ts'
import { bossRun } from './bossRun.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 2, role: 'mage' }
const ally: Player = { id: 'q', name: 'Ash', skin: 0, role: 'ranger' }

function alley() {
  const game = bossRun('kingpin', [me, ally])
  const world = ecs(game)
  world.remove(world.monsters.filter((a) => a.kind !== 'kingpin'))
  game.remaining = 0
  const boss = world.gimmick('kingpin')[0] as Boss<'kingpin'>
  boss.kingpin.next = 1e4
  for (const [i, a] of world.team.entries()) Object.assign(a, { invuln: 1e4, x: -11 + i, z: 5 })
  const props = [...propsOf(game, boss)]
  const balls = props.filter((p) => p.kind === 'inkball')
  // Out of the way until a test wants one.
  balls.forEach((b, i) => Object.assign(b, { x: 9, z: 2 + i * 2.6, vx: 0, vz: 0 }))
  return { game, world, boss, balls, pins: props.filter((p) => p.kind === 'pin') }
}
const run = (game: Game, seconds: number, until?: () => boolean) => {
  for (let t = 0; t < seconds && !until?.(); t += 1 / 60) step(game, {}, 1 / 60)
}
const send = (b: PropRow, x: number, z: number, vx: number, vz: number) =>
  Object.assign(b, { x, z, vx, vz, lastHit: me.id })

test('spells glance off Kingpin and its pins until it is on its back', () => {
  const { game, boss, pins } = alley()
  const hp = boss.hp
  hurt(game, me.id, boss, 100, 'b', 0, -1)
  assert.ok(hp - boss.hp < 6)
  for (const p of pins) hurt(game, me.id, p, 1e4, 'b', 0, -1)
  run(game, 0.2)
  assert.equal(boss.kingpin.pins, 6)
  assert.equal(pins.filter(standing).length, 6)
})

test('a spell cast at a ball rolls it the way it was aimed, and colors it', () => {
  const { game, world, balls } = alley()
  const [ball] = balls
  Object.assign(ball, { x: 0, z: 4 })
  const a = world.fighter(me.id)!
  Object.assign(a, { x: 0, z: 8, dx: 0, dz: -1 })
  const input = { ...idle(), az: -1 }
  step(game, { p: { ...input, press: ['b'] } }, 1 / 60)
  step(game, { p: { ...input, light: true } }, 1 / 60)
  for (let t = 0; t < 1 && !ball.vz; t += 1 / 60) step(game, { p: input }, 1 / 60)
  assert.ok(ball.vz < -4, `it rolls away: ${ball.vz}`)
  assert.ok(Math.abs(ball.vx) < 1)
  assert.equal(dyeOf(ball), 2)
  assert.equal(ball.lastHit, me.id)
})

test('a ball through the rack is a strike and puts Kingpin down', () => {
  const { game, boss, balls } = alley()
  send(balls[0], 0.3, 2, 0, -22)
  let clean = false
  run(game, 3, () => {
    clean ||= game.events.some((e) => e.kind === 'strike' && !!e.heavy)
    return boss.kingpin.state === FLAT
  })
  assert.ok(clean)
  assert.equal(boss.kingpin.state, FLAT)
  const hp = boss.hp
  hurt(game, me.id, boss, 40, 'b', 0, -1)
  assert.ok(hp - boss.hp > 20)
  run(game, 14, () => boss.kingpin.state === GUARD)
  assert.equal(propsOf(game, boss).filter(standing).length, 6)
})

test('vines haul a ball back to a mage, as hard on a heavy cast as a light one', () => {
  for (const attack of ['light', 'heavy'] as const) {
    const { game, world, balls } = alley()
    const [ball] = balls
    Object.assign(ball, { x: 0, z: 4 })
    Object.assign(world.fighter(me.id)!, { x: 0, z: 8, dx: 0, dz: -1 })
    const input = { ...idle(), az: -1, aimDistance: 4 }
    step(game, { p: { ...input, press: ['a'] } }, 1 / 60)
    let pace = 0
    for (let t = 0; t < 120; t++) {
      step(game, { p: { ...input, [attack]: t < (attack === 'heavy' ? 50 : 8) } }, 1 / 60)
      pace = Math.max(pace, ball.vz)
    }
    assert.ok(pace > 8, `${attack}: ${pace}`)
  }
})

test('a slow roll into the rack leaves some of it standing', () => {
  const { game, boss, balls, pins } = alley()
  send(balls[0], 0, 2, 0, -9)
  run(game, 3)
  assert.equal(boss.kingpin.state, GUARD)
  const left = pins.filter(standing).length
  assert.ok(left > 0 && left < 6, `${left} left`)
})

test('two balls trade momentum, and none ever leaves the court', () => {
  const { game, balls } = alley()
  const [a, b] = balls
  send(a, -3, 5, 12, 0)
  Object.assign(b, { x: 0, z: 5 })
  const hit = knock({ ...a, x: -1 } as PropRow, { ...b } as PropRow, 1, 1, 1)
  assert.ok(hit > 11)
  run(game, 0.6, () => b.vx > 1)
  assert.ok(b.vx > 7 && a.vx < 3, `${a.vx} ${b.vx}`)
  assert.equal(b.lastHit, me.id)
  // Break every wall, then drive them outward as hard as they go.
  for (let i = 0; i < 400; i++) game.damage[i] = 1e6
  for (let i = 0; i < 40; i++) {
    balls.forEach((c, j) =>
      Object.assign(c, { vx: 25 * Math.cos(i * 1.7 + j), vz: 25 * Math.sin(i * 1.7 + j) }),
    )
    run(game, 0.5)
    for (const c of balls) assert.ok(Math.hypot(c.x, c.z) <= KINGPIN.ball.pen + 1.2)
  }
})

test('a bowled ball hurts whoever it reaches, and a strike on it turns it round', () => {
  const { game, world, boss, balls } = alley()
  const p = world.fighter(me.id)!
  const bowl = () => {
    Object.assign(p, { x: 0, z: 7, invuln: 0, hp: p.maxHp })
    Object.assign(balls[0], { x: 0, z: 1.5, vx: 0, vz: 14, lastHit: '' })
    balls[0].prop.fill = 1
    balls[0].prop.px = 0
    balls[0].prop.pz = 14
  }
  bowl()
  run(game, 0.7)
  assert.ok(p.hp < p.maxHp)
  bowl()
  // As a projectile does: shove, then the blow.
  balls[0].vz -= 14
  hurt(game, me.id, balls[0], 10, 'x', 0, -1)
  assert.ok(balls[0].vz < -18, 'most of the pace it came with goes back')
  assert.notEqual(dyeOf(balls[0]), 5)
  p.x = 8
  run(game, 0.4)
  assert.equal(p.hp, p.maxHp)
  assert.ok(boss.hp > 0)
})

test('every client in a room sees the same balls and pins as the server', () => {
  const { game, boss, balls } = alley()
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  let seq = 0
  send(balls[0], 0.2, 3, 1, -20)
  send(balls[1], -4, 3, 15, 1)
  for (let i = 0; i < 80; i++) {
    const out = dec.decode(
      enc.encode({ type: 'state', first: !i, ack: { p: { seq: ++seq, held: 0 } }, data: game }),
    )
    assert.ok(out.type === 'state')
    assert.equal(out.data.actors.length, game.actors.length)
    game.actors.forEach((a, j) => {
      const seen = out.data.actors[j]
      assert.ok(seen.id === a.id && Math.hypot(seen.x - a.x, seen.z - a.z, seen.y - a.y) < 0.03, a.kind)
      assert.ok(Math.hypot(seen.vx - a.vx, seen.vz - a.vz) < 0.05, a.kind)
      if (a.prop?.owner === boss.id && a.kind === 'inkball')
        assert.equal(dyeOf(seen as PropRow), dyeOf(a as PropRow))
    })
    game.events = []
    // A packet every third tick, as a room sends them.
    for (let t = 0; t < 3; t++) step(game, {}, 1 / 60)
  }
  assert.ok(boss.kingpin.pins < 6)
})
