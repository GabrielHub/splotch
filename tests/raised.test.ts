import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { contact, CRATER, distance, ground, groundFromGrid, syncSubsidence } from '../src/collision.ts'
import { fracture } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { isBoss } from '../src/enemies.ts'
import { sculpt, unitAt } from '../src/lab/ground.ts'
import { bossWave, jump, spawn, stageWave } from '../src/lab/sim.ts'
import { broken, idle, type Game, type Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { COURTS } from '../src/systems/courts.ts'
import { STAGES } from '../src/systems/stages.ts'
import { predictMotion } from '../src/systems/motion.ts'
import { DECK, PLACES, type Place } from '../src/systems/tower.ts'
import { STEP, STEPS, turned, UNITS } from '../src/systems/units.ts'
import { layout, tileAt } from '../src/terrain.ts'

const roster: Player[] = ['0', '1', '2', '3'].map((id) => ({ id, name: 'Seat ' + id, skin: 0, role: 'mage' }))
const hills = PLACES.filter((place) => COURTS[place].units)
// A quiet match on a stage, with the ground as the match has it.
function meet(place: Place, seed: number) {
  const game = createGame('pvp', roster.slice(0, 2), seed, 'normal', place)
  return { game, map: layout(game) }
}

test('a unit is whole after any turn, with a stone in its middle and none too high', () => {
  for (const [name, unit] of Object.entries(UNITS)) {
    assert.ok(unit.stones.length % 2 && unit.stones[0].length % 2, name)
    assert.ok(
      unit.stones.every((row) => row.length === unit.stones[0].length && /^[.0-9]+$/.test(row)),
      name,
    )
    const still = turned(unit, 0)
    for (const turns of [0, 1, 2, 3, 4]) {
      const { stones, cover } = turned(unit, turns)
      assert.equal(new Set(stones.map((s) => s.i + ',' + s.j)).size, still.stones.length)
      assert.ok(stones.every((s) => s.rise <= STEP * STEPS + 1e-9))
      // A piece still stands on the stone it was put on.
      cover.forEach((p, n) => {
        const under = (at: typeof still, q = p) =>
          at.stones.find((s) => s.i === Math.round(q.x / 2) && s.j === Math.round(q.z / 2))?.rise
        assert.equal(under({ stones, cover }), under(still, still.cover[n]))
      })
    }
  }
})

test('only a stage that asks for them has raised stones, and they stay off the lift and out of the walls', () => {
  assert.ok(hills.length > 0)
  for (const place of PLACES)
    for (let seed = 0; seed < 40; seed++) {
      const { map } = meet(place, seed * 7919)
      if (!COURTS[place].units) {
        assert.equal(map.crest, 0)
        assert.ok(map.blocks.every((b) => !('rise' in b)))
        continue
      }
      const high = map.floors.filter((b) => b.rise)
      assert.ok(high.length > 0, place + ' ' + seed)
      assert.ok(high.every((b) => Math.hypot(b.x, b.z) > DECK + 1.4 && b.gate === undefined))
      const near = (b: { x: number; z: number }) =>
        high.some((h) => Math.max(Math.abs(h.x - b.x), Math.abs(h.z - b.z)) < 1)
      for (const b of map.covers) if (b.gate === undefined && !b.rise) assert.ok(!near(b), 'cover on a slope')
      const { least, most } = COURTS[place].cover
      const cover = map.covers.filter(
        (b) => b.gate === undefined && !b.holds && !b.blank && !b.lamp && !b.layer,
      ).length
      assert.ok(cover >= least - 1 && cover <= most, `${cover} pieces`)
    }
})

test('no prop hangs in the air on the side of a hill', () => {
  for (const place of hills)
    for (let seed = 0; seed < 60; seed++) {
      const { game, map } = meet(place, seed * 7919)
      for (const b of map.vessels) {
        const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)]
        for (const [i, j] of [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ]) {
          const [x, z] = [(i * b.w) / 2, (j * b.d) / 2]
          const under = ground(game, { x: b.x + x * c + z * s, z: b.z + z * c - x * s })
          assert.ok(under > (b.rise ?? 0) - 0.01, `${place}, seed ${seed}: ${under} under ${b.rise}`)
        }
      }
    }
})

test('rivals and the keeper of a hilly stage start with their feet on the ground', () => {
  for (const place of hills)
    for (let seed = 0; seed < 60; seed++) {
      const rivals = createGame('pvp', roster, seed * 7919, 'normal', place)
      for (const a of rivals.actors)
        assert.ok(Math.abs(a.y - ground(rivals, a)) < 0.01, `${place}, seed ${seed}: ${a.id} at ${a.y}`)
      const climb = createGame('horde', roster.slice(0, 1), seed * 7919)
      jump(climb, bossWave(climb, STAGES[place].boss))
      step(climb, {}, 1 / 60)
      const boss = climb.actors.find((a) => isBoss(a.kind))!
      assert.ok(Math.abs(boss.y - ground(climb, boss)) < 0.01, `${place}, seed ${seed}: boss at ${boss.y}`)
    }
})

test('a level shot from the top of a hill hits what stands on worn stone below', () => {
  let shots = 0
  for (const place of hills)
    for (let seed = 0; seed < 60 && shots < 12; seed++) {
      const game = createGame('horde', [{ ...roster[0], role: 'ranger' }], seed * 7919 + 1)
      jump(game, stageWave(game, place))
      step(game, {}, 1 / 60)
      step(game, {}, game.timer + 0.02)
      const map = layout(game)
      const world = ecs(game)
      world.remove(game.actors.filter((a) => a.kind !== 'player'))
      game.remaining = 5
      game.nextSpawn = Infinity
      const top = map.floors.find((b) => b.rise === STEP * STEPS)
      const at =
        top &&
        map.floors.find((b) => {
          const far = Math.hypot(b.x - top.x, b.z - top.z)
          return !b.rise && b.gate === undefined && far > 6 && far < 9
        })
      if (!at) continue
      for (const b of map.structures) if (b.kind === 'cover') game.damage[b.id] = b.hp
      for (const b of map.floors)
        if (!b.rise && Math.hypot(b.x - at.x, b.z - at.z) < 3) game.damage[b.id] = b.hp * 0.5
      const far = Math.hypot(at.x - top.x, at.z - top.z)
      const [dx, dz] = [(at.x - top.x) / far, (at.z - top.z) / far]
      const me = world.fighter('0')!
      Object.assign(me, { x: top.x, z: top.z, y: top.rise, dx, dz, vx: 0, vz: 0, cooldown: 0 })
      const [foe] = spawn(game, 'grunt', 1, 'center')
      const left = () => foe.hp + (foe.armor ?? 0)
      const health = left()
      for (let i = 0; i < 60; i++) {
        Object.assign(foe, { x: at.x, z: at.z, vx: 0, vz: 0, stun: 9 })
        step(game, { 0: { ...idle(), ax: dx, az: dz, light: i < 4, press: i ? [] : ['x'] } }, 1 / 60)
      }
      shots++
      assert.ok(left() < health, `${place}, seed ${seed}: it flew over`)
    }
  assert.ok(shots >= 8, `${shots}`)
})

test('movement, spells and the client agree on the height of a hill, whole or broken', () => {
  for (const place of hills)
    for (let seed = 1; seed < 9; seed++) {
      const { game, map } = meet(place, seed)
      const top = map.floors.reduce((a, b) => ((b.rise ?? 0) > (a.rise ?? 0) ? b : a))
      const copy: Game = JSON.parse(JSON.stringify(game))
      const at = (g: Game, x: number, z: number) => [
        ground(g, { x, z }),
        groundFromGrid(syncSubsidence(g), x, z),
      ]
      for (const g of [game, copy]) assert.ok(Math.abs(at(g, top.x, top.z)[0] - top.rise!) < 1e-9)
      for (let i = 0; i < 40; i++) {
        const x = top.x + 5 * Math.sin(i * 2.4),
          z = top.z + 5 * Math.cos(i * 1.7)
        const [a, b] = at(game, x, z)
        assert.ok(Math.abs(a - b) < 1e-9)
        assert.ok(a >= 0 && a <= map.crest + 1e-9)
        assert.equal(a, at(copy, x, z)[0])
      }
      // A hill can be blown into a crater, by as much as level ground.
      fracture(game, top, '0', 'x', top.hp, 0, -1)
      assert.ok(broken(game, top))
      assert.ok(Math.abs(at(game, top.x, top.z)[0] - (top.rise! - CRATER)) < 1e-9)
      assert.ok(Math.abs(at(game, top.x, top.z)[1] - (top.rise! - CRATER)) < 1e-9)
    }
})

// A clear run up a hill and down the far side.
function climbUp() {
  for (let seed = 1; seed < 400; seed++) {
    const { game, map } = meet(hills[0], seed)
    for (const top of map.floors.filter((b) => b.rise === STEP * STEPS)) {
      const way = [6, 4, 2, 0, -2, -4].map((z) => ({ x: top.x, z: top.z + z }))
      const clear = way.every(
        (p) => tileAt(game, p) && map.structures.every((b) => broken(game, b) || !contact(p, 1.1, b)),
      )
      if (clear && ground(game, way[0]) < 0.05 && ground(game, way[5]) < 0.2)
        return { game, top, from: way[0] }
    }
  }
  throw new Error('No open hill')
}

test('a fighter walks over a hill as a client predicts it, and level shots clear the top', () => {
  const { game, top, from } = climbUp()
  const [me, rival] = game.actors
  ecs(game).remove(game.actors.slice(2))
  game.phase = 'playing'
  game.timer = 90
  Object.assign(me, from, { y: 0, vx: 0, vz: 0, invuln: 0 })
  Object.assign(rival, { x: top.x, z: top.z - 6, y: 0, invuln: 0, stun: 9, vx: 0, vz: 0 })
  const seer = structuredClone(me)
  const watched = structuredClone(game)
  const input = { ...idle(), mz: -1 }
  let highest = 0
  for (let i = 0; i < 80; i++) {
    predictMotion(watched, seer, input, 1 / 60, game.time)
    step(game, { 0: input }, 1 / 60)
    highest = Math.max(highest, me.y)
    // It never sinks into the slope, and only leaves it for a moment at the crest.
    assert.ok(me.y >= ground(game, me) - 1e-6 && me.y < ground(game, me) + 0.35)
    if (i < 60) assert.ok(distance(seer, me) < 0.02 && Math.abs(seer.y - me.y) < 0.02, 'step ' + i)
  }
  assert.ok(highest > STEP * STEPS * 0.9 && me.z < top.z)
  // Level shots go over it, from the foot of one side to the foot of the other.
  const [near, far] = [top.z + 3.2, top.z - 3.2]
  Object.assign(me, {
    x: top.x,
    z: near,
    y: 0,
    vx: 0,
    vz: 0,
    dx: 0,
    dz: -1,
    attack: null,
    queue: [],
    cooldown: 0,
  })
  Object.assign(rival, { x: top.x, z: far, y: 0, vx: 0, vz: 0, stun: 9, invuln: 0, hp: rival.maxHp })
  step(game, { 0: { ...idle(), az: -1, light: true, press: ['y'] } }, 0.12)
  for (let i = 0; i < 40; i++) step(game, {}, 1 / 60)
  assert.ok(rival.hp < rival.maxHp, 'the hill stopped it')
})

test('a hill shaped in the lab can be copied as a unit and set down the same', () => {
  const { game, map } = meet('Counting House', 3)
  const at = map.floors.find((b) => b.x === 0 && b.z === 0)!
  assert.ok(sculpt(game, at, STEPS, 1) > 4)
  assert.equal(ground(game, at), STEP * STEPS)
  assert.equal(groundFromGrid(syncSubsidence(game), at.x, at.z), STEP * STEPS)
  const row = unitAt(game, at)
  const stones = /stones: \[(.*?)\]/.exec(row)![1].replaceAll("'", '').split(', ')
  const high = turned({ stones }, 0).stones.filter((s) => s.rise)
  const raised = map.floors.filter((b) => b.rise)
  assert.equal(high.length, raised.length)
  for (const { i, j, rise } of high)
    assert.equal(map.floors.find((b) => b.x === 2 * i && b.z === 2 * j)!.rise, rise)
  // The table is shared, so leave the court as it was.
  sculpt(game, at, -STEPS, 3)
  assert.equal(map.crest, 0)
  assert.equal(ground(game, at), 0)
})
