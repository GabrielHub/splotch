import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { distance } from '../src/collision.ts'
import {
  ELEMENTS,
  form,
  idle,
  recipe,
  type Actor,
  type Element,
  type Game,
  type Input,
} from '../src/model.ts'
import { StateDecoder, StateEncoder } from '../src/protocol.ts'
import { createGame, predictMotion, step } from '../src/sim.ts'
import { MANA } from '../src/systems/rules.ts'
import { calling, codeOf, isDropping, isSplotch, isWhole, REVIVE } from '../src/systems/revive.ts'

const player = (id: string, role: Actor['role'] = 'mage', bot = false) => ({
  id,
  name: id,
  role,
  skin: 0,
  bot,
})

// A quiet court: a wave still to come, and nobody on it yet.
function court(count = 2) {
  const g = createGame(
    'horde',
    ['p', 'q', 'r', 's'].slice(0, count).map((id) => player(id)),
    7,
  )
  step(g, {}, g.timer + 0.01)
  ecs(g).remove([...ecs(g).monsters])
  g.nextSpawn = Infinity
  for (const a of g.actors) a.invuln = 0
  return g
}
function fell(g: Game, a: Actor) {
  a.invuln = 0
  hurt(g, 'mob-1', a, 9999, 'ink', 1, 0)
  assert.equal(a.hp, 0)
}
function hold(g: Game, seconds: number, inputs: Record<string, Partial<Input>> = {}) {
  const full = Object.fromEntries(Object.entries(inputs).map(([id, i]) => [id, { ...idle(), ...i }]))
  for (let t = 0; t < Math.round(seconds * 60); t++) step(g, full, 1 / 60)
}
function type(g: Game, id: string, keys: readonly Element[], more: Partial<Input> = {}) {
  step(g, { [id]: { ...idle(), press: [...keys], light: true, ...more } }, 1 / 60)
  step(g, { [id]: { ...idle(), ...more } }, 1 / 60)
}

test('a fallen fighter shows three different colors, and no two teammates share a code', () => {
  for (let floor = 0; floor < 40; floor++) {
    const g = court(4)
    g.layout = floor * 7919
    for (const a of g.actors) a.deaths = (floor * 3) % 7
    const codes = g.actors.map((a) => codeOf(g, a))
    assert.equal(new Set(codes.map((c) => c.join(''))).size, 4)
    for (const code of codes) {
      assert.equal(new Set(code).size, 3)
      assert.equal(form(recipe(code), 'mage', 'light'), 'dud')
    }
  }
  assert.equal(ELEMENTS.length, 4)
})

test('a splotch gathers by itself, faster beside a teammate and slower after every fall', () => {
  const time = (falls: number, near: boolean) => {
    const g = court()
    const [p, q] = g.actors
    fell(g, q)
    q.falls = falls
    Object.assign(q, { x: 0, z: 0 })
    let t = 0
    while (!isWhole(q) && t < 60) {
      Object.assign(p, { x: near ? 1.5 : 6, z: 0 })
      hold(g, 1 / 60)
      t += 1 / 60
    }
    return t
  }
  assert.ok(Math.abs(time(1, false) - REVIVE.wait[0]) < 0.1)
  assert.ok(Math.abs(time(1, true) - REVIVE.wait[0] / REVIVE.haste) < 0.1)
  assert.ok(time(3, false) > time(2, false) && time(2, false) > time(1, false))
  assert.ok(Math.abs(time(9, false) - REVIVE.wait.at(-1)!) < 0.1)
})

test('the right colors in order drop a teammate where the caller aims, and the landing hits hard', () => {
  const g = court()
  const [p, q] = g.actors
  Object.assign(p, { x: 0, z: 4 })
  fell(g, q)
  q.charge = 1
  type(g, 'p', codeOf(g, q), { ax: 0, az: -1 })
  assert.ok(isDropping(q))
  assert.ok(Math.abs(q.x) < 0.1 && Math.abs(q.z - (4 - REVIVE.reach)) < 0.2)
  assert.equal(p.queue.length, 0)
  assert.ok(p.mana < MANA.max)
  // It comes down on somebody.
  const foe = ecs(g)
  const other = createGame('horde', [player('z')], 3)
  step(other, {}, other.timer)
  const body = ecs(other).monsters[0]
  Object.assign(body, { id: 'mob-9001', x: q.x + 1, z: q.z, hp: 500, maxHp: 500, invuln: 0, stun: 9 })
  foe.spawnFighter(body)
  hold(g, REVIVE.drop + 0.05)
  assert.ok(q.hp > 0 && q.hp <= q.maxHp * REVIVE.health + 0.01)
  assert.ok(q.invuln > 1)
  assert.ok(body.hp < 500)
  assert.equal(p.hp, p.maxHp)
})

test('a wrong order fizzles, and a call that comes too early keeps the colors and costs nothing', () => {
  const g = court()
  const [p, q] = g.actors
  fell(g, q)
  const code = codeOf(g, q)
  type(g, 'p', code)
  assert.ok(isSplotch(g, q) && !isDropping(q))
  assert.deepEqual(p.queue, [...code])
  assert.equal(p.mana, MANA.max)
  assert.equal(calling(g, p), q)
  hold(g, 0.5)
  q.charge = 1
  type(g, 'p', [])
  assert.ok(isDropping(q))

  const h = court()
  const [a, b] = h.actors
  fell(h, b)
  b.charge = 1
  type(h, 'p', [...codeOf(h, b)].reverse())
  assert.ok(!isDropping(b))
  assert.equal(a.queue.length, 0)
})

test('the fallen crawl towards the team and steer their own landing', () => {
  const g = court()
  const [, q] = g.actors
  fell(g, q)
  Object.assign(q, { x: 0, z: 0 })
  hold(g, 1, { q: { mx: 1 } })
  assert.ok(q.x > 1.5 && q.x < REVIVE.crawl)
  hold(g, 40, { q: { mx: 1 } })
  const edge = { x: q.x, z: q.z }
  assert.ok(Math.abs(edge.x) < 30)
  Object.assign(q, { x: 0, z: 0, vx: 0, charge: 1, windup: REVIVE.drop })
  hold(g, 0.8, { q: { mz: -1 } })
  assert.ok(q.z < -3)
})

test('a run is not lost while somebody is still in the air', () => {
  const g = court()
  const [p, q] = g.actors
  fell(g, q)
  q.charge = 1
  type(g, 'p', codeOf(g, q))
  fell(g, p)
  hold(g, 0.5)
  assert.equal(g.phase, 'playing')
  hold(g, REVIVE.drop)
  assert.equal(g.phase, 'playing')
  assert.ok(q.hp > 0)
  fell(g, q)
  hold(g, 0.1)
  assert.equal(g.phase, 'over')
})

test('alone there is nobody to call, so a knockout ends the run', () => {
  const g = court(1)
  fell(g, g.actors[0])
  hold(g, 0.1)
  assert.equal(g.phase, 'over')
})

test('bots go to a fallen teammate and call them back', () => {
  const g = createGame('horde', [player('p'), player('q', 'ranger', true)], 7)
  step(g, {}, g.timer + 0.01)
  const [p] = g.actors
  p.invuln = 0
  hurt(g, 'mob-1', p, 9999, 'ink', 1, 0)
  let t = 0
  while (p.hp <= 0 && g.phase === 'playing' && t++ < 900) step(g, {}, 1 / 60)
  assert.ok(p.hp > 0, 'back within fifteen seconds')
})

test('bots leave a call to the people standing for a moment, then make it', () => {
  for (const seed of [7, 8, 9, 10]) {
    const g = createGame('horde', [player('p'), player('q', 'ranger', true), player('r')], seed)
    step(g, {}, g.timer + 0.01)
    const [p, , r] = g.actors
    p.invuln = 0
    hurt(g, 'mob-1', p, 9999, 'ink', 1, 0)
    p.charge = 1
    let t = 0
    while (p.hp <= 0 && t < 12) {
      r.hp = r.maxHp
      g.actors[1].hp = g.actors[1].maxHp
      step(g, {}, 1 / 60)
      t += 1 / 60
    }
    assert.ok(t > REVIVE.turn + REVIVE.drop, 'a person had the first go')
    assert.ok(t < 9, `called back after ${t.toFixed(1)} s`)
  }
})

test('a room sends a splotch, its progress and its fall, and the client predicts the crawl', () => {
  const g = court()
  const [, q] = g.actors
  const enc = new StateEncoder(),
    dec = new StateDecoder()
  const send = (first = false): Game => {
    const m = dec.decode(enc.encode({ type: 'state', data: g, first, ack: {} }))
    assert.ok(m.type === 'state')
    return m.data
  }
  send(true)
  fell(g, q)
  Object.assign(q, { x: 0, z: 0 })
  for (let i = 0; i < 20; i++) {
    hold(g, 0.05, { q: { mx: 1 } })
    const r = send()
    const mine = r.actors.find((a) => a.id === 'q')!
    assert.ok(distance(mine, q) < 0.02)
    assert.ok(Math.abs(mine.charge - q.charge) < 0.002)
    assert.deepEqual(codeOf(r, mine), codeOf(g, q))
  }
  const ahead = { ...send().actors.find((a) => a.id === 'q')! }
  predictMotion(g, ahead, { ...idle(), mx: 1 }, 0.1, g.time)
  hold(g, 0.1, { q: { mx: 1 } })
  assert.ok(distance(ahead, q) < 0.03)
  q.charge = 1
  type(g, 'p', codeOf(g, q))
  assert.ok(isDropping(send().actors.find((a) => a.id === 'q')!))
})
