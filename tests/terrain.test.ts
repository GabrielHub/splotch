import { ecs } from '../src/ecs/world.ts'
import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { contact, distance, ground, radius } from '../src/collision.ts'
import { fracture } from '../src/combat.ts'
import { broken, idle, type Game, type Player, type Block } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { active, CARDINAL, clampTarget, key, layout, tileAt } from '../src/terrain.ts'

const roster = Array.from({ length: 4 }, (_, i): Player => ({
  id: String(i),
  name: 'Seat ' + i,
  skin: i,
  role: 'mage',
}))
const smash = (g: Game, b: Block) => fracture(g, b, '0', 'x', b.hp, 0, -1)

test('seeded terrain survives a snapshot and starts four players, bots and horde clear of obstacles', () => {
  const shapes = new Set<string>()
  for (let seed = 0; seed < 64; seed++) {
    const g = createGame('horde', roster, seed)
    const map = layout(g)
    assert.equal(map.floors.length, map.tiles.size)
    shapes.add([...map.tiles.keys()].join(','))
    for (const game of [g, createGame('pvp', roster, seed), createGame('pvp', roster.slice(0, 3), seed)]) {
      const team = game.actors
      const standing = layout(game).structures.filter((b) => active(game, b) && !broken(game, b))
      for (const a of team) {
        assert.ok(tileAt(game, a))
        assert.ok(!standing.some((b) => contact(a, radius(a), b)))
        assert.ok(team.every((b) => b === a || distance(a, b) >= radius(a) + radius(b)))
      }
    }
    const bridge = map.floors.find((b) => b.link !== undefined)!
    assert.ok(!tileAt(g, bridge))
    smash(g, map.blocks[bridge.gate!])
    assert.ok(!tileAt(g, bridge), 'one lock cannot raise the shortcut')
    smash(g, map.blocks[bridge.link!])
    assert.equal(tileAt(g, bridge), bridge)
    const copy = JSON.parse(JSON.stringify(g))
    assert.deepEqual(tileAt(copy, bridge), bridge)
    assert.ok(!tileAt(createGame('horde', roster, seed), bridge), 'room damage is private')
    const queue = [tileAt(g, { x: 0, z: 0 })!],
      visited = new Set(queue)
    for (const b of queue)
      for (const [x, z] of CARDINAL) {
        const neighbor = map.tiles.get(key(b.x + x * 2, b.z + z * 2))
        if (neighbor && active(g, neighbor) && !visited.has(neighbor)) {
          visited.add(neighbor)
          queue.push(neighbor)
        }
      }
    assert.equal(visited.size, map.floors.filter((b) => active(g, b)).length, 'no isolated islands')
  }
  assert.equal(shapes.size, 64)
})

test('breaking a lock with directed casts raises a walkable district and catches an outward launch', () => {
  const g = createGame('training', roster.slice(0, 1))
  ecs(g).remove(g.actors.slice(1))
  const me = g.actors[0]
  const gate = layout(g).walls[2]
  const beyond = { x: gate.x, z: gate.z - 2 }
  const move = { ...idle(), mz: -1 }
  me.x = gate.x
  me.z = gate.z + 3
  step(g, { 0: move }, 0.6)
  assert.ok(me.z > gate.z && !tileAt(g, beyond))
  assert.ok(tileAt(g, clampTarget(g, beyond)))
  let snapped = false
  for (let i = 0; i < 3 && !broken(g, gate); i++) {
    step(g, { 0: { ...idle(), light: true, press: ['x', 'x'], az: -1 } }, 0.7)
    snapped ||= g.events.some((e) => e.kind === 'break' && e.block === gate.id)
    step(g, { 0: { ...idle(), az: -1 } }, 0.43)
    if (i === 0) assert.ok(!broken(g, gate) && g.damage[gate.id] > 0)
  }
  assert.ok(broken(g, gate) && tileAt(g, beyond))
  assert.ok(snapped)
  assert.ok(g.paint.some((p) => p.z < gate.z + 1))
  step(g, { 0: move }, 0.49)
  assert.ok(me.z < gate.z - 1)
  for (const b of layout(g).covers) smash(g, b)
  Object.assign(me, { vz: -40, vy: 6, launch: { owner: '0', spell: 'xx', until: g.time + 0.7 } })
  step(g, {}, 1)
  assert.ok(me.hp > 0 && tileAt(g, me))
  assert.ok(me.z < gate.z - 3 && me.vz === 0)
})

test('ground damage slows walking, blocks low projectiles and still permits dashing across the lip', () => {
  const flat = createGame('training', roster.slice(0, 1))
  ecs(flat).remove(flat.actors.slice(2))
  flat.actors[0].z = 0
  flat.actors[1].z = -5
  const hit = structuredClone(flat)
  smash(hit, tileAt(hit, { x: 0, z: 0 })!)
  step(hit, {}, 0.55)
  assert.ok(ground(hit, hit.actors[0]) < -1)
  assert.ok(ground(hit, { x: 1, z: 0 }) < -0.5 && ground(hit, { x: 2, z: 0 }) === 0)
  for (const dash of [false, true]) {
    const run = structuredClone(hit),
      control = structuredClone(flat)
    for (const g of [run, control]) step(g, { 0: { ...idle(), mx: 1, dash } }, 0.13)
    if (dash) assert.equal(run.actors[0].x, control.actors[0].x)
    else assert.ok(run.actors[0].x < control.actors[0].x * 0.8)
  }
  for (const g of [hit, flat]) {
    step(g, { 0: { ...idle(), az: -1, light: true, press: ['y'] } }, 0.12)
    step(g, {}, 0.38)
  }
  assert.equal(hit.actors[1].hp, hit.actors[1].maxHp)
  assert.ok(flat.actors[1].hp < flat.actors[1].maxHp)
  assert.ok(hit.paint.some((p) => p.z > -3 && p.z < 0))
})

test('horde pursuers break cover on a detour to chase a fighter on a raised skyway', () => {
  const g = createGame('horde', roster.slice(0, 1), 111)
  step(g, {}, g.timer)
  const { walls, covers, floors } = layout(g)
  for (const b of walls) smash(g, b)
  const player = g.actors[0],
    grunt = g.actors[1]
  const corner = floors
    .filter((b) => b.link !== undefined)
    .sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0]
  player.x = corner.x
  player.z = corner.z
  ecs(g).remove(g.actors.slice(2))
  g.remaining = 0
  grunt.x = grunt.z = 0
  step(g, {}, 24)
  assert.ok(covers.some((b) => broken(g, b)))
  assert.ok(player.hp < player.maxHp)
})
