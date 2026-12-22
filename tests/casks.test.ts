import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { fracture } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { bossWave, jump } from '../src/lab/sim.ts'
import { broken, type Game, type Player } from '../src/model.ts'
import { createStateDecoder, createStateEncoder } from '../src/protocol.ts'
import { createGame, step } from '../src/sim.ts'
import { CASK } from '../src/systems/casks.ts'
import { layout } from '../src/terrain.ts'

const lead: Player = { id: 'p1', name: 'Lead', role: 'ranger', skin: 0 }
const dt = 1 / 60
const FIRST = bossWave('kingpin') - 4
// An alley with one cask, one player and one monster, all held still.
function alley(seed = 5) {
  const game = createGame('horde', [lead], seed)
  jump(game, FIRST)
  step(game, {}, dt)
  step(game, {}, game.timer)
  game.remaining = 0
  const { vessels } = layout(game)
  for (const b of vessels) game.damage[b.id] = b.hp
  const cask = vessels[0]
  game.damage[cask.id] = 0
  const world = ecs(game)
  world.remove(world.monsters.slice(1))
  const foe = world.monsters[0]
  Object.assign(foe, { hp: 400, maxHp: 400, armor: 0, stun: 99, x: 0, z: 0 })
  const me = game.actors[0]
  Object.assign(me, { x: 0, z: 3, invuln: 0 })
  const d = Math.hypot(cask.x, cask.z)
  return { game, cask, foe, me, dx: -cask.x / d, dz: -cask.z / d }
}
const rolling = (game: Game) => game.hazards.filter((h) => h.kind === 'cask')
const until = (game: Game, done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) step(game, {}, dt)
}

test('a blow sends a cask rolling, and it bursts on the first monster it reaches', () => {
  const { game, cask, foe, dx, dz } = alley()
  const damage = game.actors[0].damage
  fracture(game, cask, 'p1', 'ink', 10, dx, dz)
  assert.ok(broken(game, cask))
  assert.equal(rolling(game).length, 1)
  assert.equal(foe.hp, 400)
  until(game, () => !rolling(game).length)
  assert.ok(foe.hp < 400)
  assert.ok(game.actors[0].damage > damage, 'the hitter gets the credit')
  assert.equal(foe.mark, cask.holds)
})

test('a monster bowls one at the team, and rolls it past its own side', () => {
  const { game, cask, foe, me, dx, dz } = alley()
  Object.assign(foe, { x: cask.x + dx * 2.5, z: cask.z + dz * 2.5 })
  Object.assign(me, { x: 0, z: 0 })
  fracture(game, cask, foe.id, 'ink', 10, dx, dz)
  until(game, () => !rolling(game).length)
  assert.equal(foe.hp, 400)
  assert.ok(me.hp < me.maxHp)
})

test('a rolling cask stays on the court, banks off what it meets and knocks the next one on', () => {
  for (let seed = 0; seed < 24; seed++) {
    const { game, cask, foe } = alley(seed)
    ecs(game).remove([foe])
    game.nextSpawn = 1e3
    game.remaining = 1
    const other = layout(game).vessels[1]
    const a = seed * 0.7
    fracture(game, cask, 'p1', 'ink', 10, Math.sin(a), Math.cos(a))
    let time = 0
    while (rolling(game).length && time < 4) {
      step(game, {}, dt)
      time += dt
      for (const h of rolling(game)) assert.ok(Math.hypot(h.x, h.z) < 24 && Number.isFinite(h.dx))
    }
    assert.ok(time <= CASK.life + 0.1)

    game.damage[cask.id] = game.damage[other.id] = 0
    const d = Math.hypot(other.x - cask.x, other.z - cask.z)
    fracture(game, cask, 'p1', 'ink', 10, (other.x - cask.x) / d, (other.z - cask.z) / d)
    if (d > 6 || layout(game).covers.some((b) => !b.rolls && between(b, cask, other))) continue
    until(game, () => broken(game, other))
    assert.ok(broken(game, other), `seed ${seed}`)
  }
})
const between = (b: { x: number; z: number }, p: { x: number; z: number }, q: { x: number; z: number }) =>
  Math.hypot(b.x - (p.x + q.x) / 2, b.z - (p.z + q.z) / 2) < 5

test('a mixing element still sets a cask off where it stands', () => {
  const { game, cask, dx, dz } = alley()
  const spell = cask.holds === 'fire' ? 'x' : 'b'
  fracture(game, cask, 'p1', spell, 10, dx, dz)
  step(game, {}, dt)
  assert.equal(rolling(game).length, 0)
  assert.ok(broken(game, cask))
  assert.ok(game.events.some((e) => e.kind === 'reaction'))
})

test('a client follows a rolling cask', () => {
  const { game, cask, foe, dx, dz } = alley()
  ecs(game).remove([foe])
  game.remaining = 1
  game.nextSpawn = 1e3
  const encoder = createStateEncoder(),
    decoder = createStateDecoder()
  decoder.decode(encoder.encode({ type: 'state', data: game, first: true, ack: {} }))
  fracture(game, cask, 'p1', 'ink', 10, dx, dz)
  for (let i = 0; i < 12; i++) {
    step(game, {}, 0.05)
    const wire = decoder.decode(encoder.encode({ type: 'state', data: game, first: false, ack: {} }))
    assert.ok(wire.type === 'state')
    const [here] = rolling(game),
      [there] = wire.data.hazards.filter((h) => h.kind === 'cask')
    assert.equal(!!here, !!there)
    if (!here) break
    assert.ok(Math.hypot(here.x - there.x, here.z - there.z) < 0.03)
    assert.equal(there.spell, here.spell)
  }
})
