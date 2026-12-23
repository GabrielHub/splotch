import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { contact } from '../src/collision.ts'
import { fracture, preview } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { bossWave, cull, jump, stageWave } from '../src/lab/sim.ts'
import { broken, idle, type Block, type Game, type Player, type Spell } from '../src/model.ts'
import { createStateDecoder, createStateEncoder } from '../src/protocol.ts'
import { createGame, step } from '../src/sim.ts'
import { contents, FALL, REFILL, STOCK } from '../src/systems/props.ts'
import { COURTS } from '../src/systems/courts.ts'
import { CROWN, PLACES, type Place } from '../src/systems/tower.ts'
import { CARDINAL, key, layout, tileAtXY } from '../src/terrain.ts'

const lead: Player = { id: 'p1', name: 'Lead', role: 'ranger', skin: 0 }
const dt = 1 / 60
const standing = (game: Game) => layout(game).vessels.filter((b) => !broken(game, b))
const open = (game: Game) =>
  layout(game).covers.filter((b) => b.gate === undefined && !b.holds && !b.blank && !b.lamp)

function on(place: Place, seed = 5) {
  const game = createGame('horde', [lead], seed)
  jump(game, stageWave(game, place))
  step(game, {}, dt)
  step(game, {}, game.timer)
  game.remaining = 0
  return game
}
// One monster beside a prop, and nobody else near it.
function beside(game: Game, b: Block, gap = 1.6) {
  const foe = ecs(game).monsters[0]
  ecs(game).remove(ecs(game).monsters.slice(1))
  const d = Math.hypot(b.x, b.z)
  Object.assign(foe, { x: b.x - (b.x / d) * gap, z: b.z - (b.z / d) * gap, hp: 400, maxHp: 400, armor: 0 })
  return foe
}
const setOff = (game: Game, b: Block, spell: Spell, by = 'p1') => {
  game.events = []
  fracture(game, b, by, spell, 1, 0, 1)
  step(game, {}, dt)
}

// Steps to a metre when walking a court. Two is too coarse to find a way that
// slants between a prop and a rack.
const FINE = 3

// One test for each stage, so that every new one brings its own time limit.
// The two pages that are stood on their edge have ledges. See crown.test.ts.
for (const place of PLACES.filter((place) => !['Loose Leaf', 'Final Proof'].includes(place)))
  test(`every run lays its own court in ${place}, with room to walk around everything in it`, () => {
    const edges = new Set<string>(),
      sets = new Set<string>()
    for (let seed = 0; seed < 40; seed++) {
      const game = createGame('horde', [lead], seed * 7919)
      jump(game, stageWave(game, place))
      step(game, {}, dt)
      const map = layout(game)
      edges.add(
        map.floors
          .filter((b) => b.gate === undefined)
          .map((b) => key(b.x, b.z))
          .join(),
      )
      sets.add(JSON.stringify(open(game).map((b) => [b.x, b.z, b.yaw])))
      assert.ok(open(game).length >= COURTS[place].cover.least, `cover in ${place}, seed ${seed}`)
      assert.ok(standing(game).length >= Math.min(STOCK, map.vessels.length) - 1)
      assert.ok(map.vessels.length >= 3)
      // A player's body reaches every open stone from the middle, with every
      // place for a prop filled.
      const solid = map.structures.filter((b) => b.gate === undefined)
      const free = (x: number, z: number) =>
        tileAtXY(game, map, x, z) && !solid.some((b) => contact({ x, z }, 0.55, b))
      const seen = new Set([key(0, 0)]),
        queue: [number, number][] = [[0, 0]]
      for (const [i, j] of queue)
        for (const [u, v] of CARDINAL) {
          const k = key(i + u, j + v)
          if (seen.has(k) || !free((i + u) / FINE, (j + v) / FINE)) continue
          seen.add(k)
          queue.push([i + u, j + v])
        }
      for (const b of map.floors)
        if (b.gate === undefined && free(b.x, b.z))
          assert.ok(seen.has(key(b.x * FINE, b.z * FINE)), `${place}, seed ${seed}: ${b.x}, ${b.z}`)
    }
    // A page is a sheet of paper, so its edge has less to say.
    assert.ok(edges.size >= (CROWN.includes(place) ? 12 : 40), `${edges.size} edges`)
    assert.ok(sets.size >= (CROWN.includes(place) ? 38 : 40), `${sets.size} sets`)
  })

test('a broken prop spills what it holds, and an element that mixes sets it off at a touch', () => {
  const plain = on('Floodgate')
  const [barrel] = standing(plain)
  const foe = beside(plain, barrel)
  setOff(plain, barrel, 'x')
  assert.ok(!broken(plain, barrel), 'a touch of its own element only chips it')
  fracture(plain, barrel, 'p1', 'x', barrel.hp, 0, 1)
  step(plain, {}, dt)
  assert.ok(broken(plain, barrel))
  assert.ok(plain.fields.some((f) => f.kind === 'water' && Math.hypot(f.x - barrel.x, f.z - barrel.z) < 0.1))
  assert.equal(foe.mark, 'water')
  const soaked = 400 - foe.hp

  const lit = on('Floodgate')
  const target = beside(lit, barrel)
  setOff(lit, barrel, 'b')
  assert.ok(broken(lit, barrel))
  assert.ok(lit.events.some((e) => e.kind === 'reaction' && e.spell === 'xb'))
  assert.ok(400 - target.hp > soaked * 1.5, 'the reaction is the bigger payoff')
  assert.ok(lit.actors[0].damage > 0, 'and it counts for whoever set it off')
})

test('a prop a monster breaks turns on the team', () => {
  const game = on('Type Foundry')
  const [ladle] = standing(game)
  const me = game.actors[0]
  const foe = beside(game, ladle, 5)
  Object.assign(me, { x: ladle.x * 0.82, z: ladle.z * 0.82, invuln: 0 })
  setOff(game, ladle, 'x', foe.id)
  assert.ok(me.hp < me.maxHp)
  assert.equal(foe.hp, 400)
})

test('aiming a mixing element at a prop previews what it would do', () => {
  const game = on('Floodgate')
  const [barrel] = standing(game)
  ecs(game).remove(ecs(game).monsters.slice())
  const me = game.actors[0]
  const d = Math.hypot(barrel.x, barrel.z)
  const dx = barrel.x / d,
    dz = barrel.z / d
  Object.assign(me, { x: barrel.x - dx * 3, z: barrel.z - dz * 3, dx, dz, attack: 'light', charge: 0.5 })
  me.queue = ['b']
  const aimed = preview(game, me)!
  assert.equal(aimed.mark.spell, 'xb')
  assert.equal(aimed.mark.x, barrel.x)
  me.queue = ['x']
  assert.notEqual(preview(game, me)!.mark.spell, 'xb')
})

test('empty places fill between waves, never under a fighter, and reach a client in the damage map', () => {
  const game = on('Floodgate')
  const { wave } = game
  const before = standing(game)
  assert.ok(before.length <= STOCK)
  for (const b of before) game.damage[b.id] = b.hp
  const encoder = createStateEncoder(),
    decoder = createStateDecoder()
  decoder.decode(encoder.encode({ type: 'state', data: game, first: true, ack: {} }))
  cull(game)
  step(game, {}, dt)
  assert.equal(game.phase, 'break')
  const [spot] = layout(game).vessels
  Object.assign(game.actors[0], { x: spot.x, z: spot.z + 0.9 })
  step(game, {}, game.timer + dt)
  assert.equal(game.wave, wave + 1)
  const after = standing(game)
  assert.ok(after.length >= Math.min(STOCK, layout(game).vessels.length - 1))
  assert.ok(!after.includes(spot))
  const wire = decoder.decode(encoder.encode({ type: 'state', data: game, first: false, ack: {} }))
  assert.ok(wire.type === 'state')
  for (const b of layout(game).vessels) assert.equal(broken(wire.data as Game, b), broken(game, b))
  assert.deepEqual(layout(wire.data as Game).vessels, layout(game).vessels)
})

test('the same seed stands the same props up again', () => {
  const ids = () => {
    const game = on('Glasshouse', 91)
    cull(game)
    step(game, { p1: idle() }, dt)
    step(game, {}, game.timer + dt)
    return standing(game).map((b) => b.id)
  }
  assert.deepEqual(ids(), ids())
})

test('tall cover topples away from the blow, after a warning, on whatever is behind it', () => {
  const game = on('Type Foundry')
  for (const b of standing(game)) game.damage[b.id] = b.hp
  const rack = open(game)[0]
  const nx = Math.sin(rack.yaw),
    nz = Math.cos(rack.yaw)
  const near = beside(game, rack)
  Object.assign(near, { x: rack.x + nx * 2, z: rack.z + nz * 2, stun: 9 })
  fracture(game, rack, 'p1', 'x', rack.hp, nx, nz)
  step(game, {}, dt)
  assert.ok(broken(game, rack))
  assert.equal(near.hp, 400, 'the shadow comes first')
  const [mark] = game.hazards
  assert.ok((mark.x - rack.x) * nx + (mark.z - rack.z) * nz > 1)
  step(game, {}, FALL)
  assert.ok(near.hp < 360)
  assert.equal(game.hazards.length, 0)

  // From the other side it falls the other way, and a monster's blow is the
  // team's problem.
  const other = on('Type Foundry')
  for (const b of standing(other)) other.damage[b.id] = b.hp
  const me = other.actors[0]
  const foe = beside(other, rack)
  Object.assign(foe, { x: rack.x + nx * 2, z: rack.z + nz * 2, stun: 9 })
  Object.assign(me, { x: rack.x - nx * 2, z: rack.z - nz * 2, invuln: 0 })
  fracture(other, rack, foe.id, 'ink', rack.hp, -nx, -nz)
  step(other, {}, FALL + dt * 2)
  assert.equal(foe.hp, 400)
  assert.ok(me.hp < me.maxHp)
})

test('straw burns faster than it breaks', () => {
  const game = on('Floodgate')
  const [wet, dry] = open(game)
  fracture(game, wet, 'p1', 'x', 25, 0, 1)
  fracture(game, dry, 'p1', 'b', 25, 0, 1)
  assert.ok(!broken(game, wet) && broken(game, dry))
})

test('a blank fork takes the first element, and only one that mixes sets it off', () => {
  const game = on('Choir Loft')
  const [fork] = standing(game)
  const foe = beside(game, fork)
  setOff(game, fork, 'ink')
  assert.equal(contents(game, fork), undefined)
  setOff(game, fork, 'x')
  assert.equal(contents(game, fork), 'water')
  for (const spell of ['x', 'ink'] as const) setOff(game, fork, spell)
  assert.equal(contents(game, fork), 'water')
  assert.equal(foe.hp, 400)
  setOff(game, fork, 'b')
  assert.ok(broken(game, fork))
  assert.ok(game.events.some((e) => e.kind === 'reaction' && e.spell === 'xb'))
  assert.ok(foe.hp < 400)
})

test('Hush gets a whole floor for its music, with no forks on it', () => {
  for (let seed = 0; seed < 40; seed++) {
    const game = createGame('horde', [lead], seed * 7919)
    jump(game, bossWave(game, 'hush'))
    step(game, {}, dt)
    const map = layout(game)
    assert.equal(standing(game).length, 0)
    for (let x = -11; x <= 11; x++) for (let z = -8; z <= 8; z++) assert.ok(tileAtXY(game, map, x, z))
    const covers = open(game)
    assert.ok(covers.length <= 4)
    for (let z = -4.8; z < 5; z += 0.4)
      for (const x of [-11.6, -9.2, 9.2, 11.6]) assert.ok(!covers.some((b) => contact({ x, z }, 0.01, b)))
  }
})

test('Kingpin gets a whole floor round its posts, no props, and bumpers clear of all three', () => {
  for (let seed = 0; seed < 40; seed++) {
    const game = createGame('horde', [lead], seed * 7919)
    jump(game, bossWave(game, 'kingpin'))
    step(game, {}, dt)
    const map = layout(game)
    assert.equal(standing(game).length, 0)
    const covers = open(game)
    for (let x = -11; x <= 11; x += 0.5)
      for (let z = -11; z <= 11; z += 0.5) {
        const far = Math.hypot(x, z)
        if (far < 10.9) assert.ok(tileAtXY(game, map, x, z), `a hole at ${x}, ${z}, seed ${seed}`)
        const near = [180, 300, 60].some((turn) => {
          const a = (turn * Math.PI) / 180
          return Math.hypot(x - 6.6 * Math.sin(a), z - 6.6 * Math.cos(a)) < 4.9
        })
        if (far < 8.4 || near) assert.ok(!covers.some((b) => contact({ x, z }, 0.01, b)))
      }
  }
})

test('another prop comes up every few seconds of a wave, and none once it is over', () => {
  const game = on('Floodgate')
  const { vessels } = layout(game)
  for (const b of vessels) game.damage[b.id] = b.hp
  for (const a of ecs(game).monsters) a.stun = 99
  step(game, {}, REFILL)
  assert.equal(standing(game).length, 1)
  step(game, {}, REFILL)
  assert.equal(standing(game).length, 2)
  cull(game)
  step(game, {}, dt)
  assert.equal(game.phase, 'break')
  step(game, {}, REFILL * 0.99)
  if (game.phase === 'break') assert.equal(standing(game).length, 2)
})

test('a new prop never comes straight back up where one just broke', () => {
  for (let seed = 0; seed < 20; seed++) {
    const game = on('Floodgate', seed)
    for (const a of ecs(game).monsters) a.stun = 99
    const [b] = standing(game)
    fracture(game, b, 'p1', 'x', b.hp, 0, 1)
    const turn = Math.floor(game.time / REFILL)
    while (Math.floor(game.time / REFILL) === turn) step(game, {}, dt)
    assert.ok(broken(game, b))
  }
})
