import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { jump, spawn, stageWave } from '../src/lab/sim.ts'
import { idle, type Game, type Input, type Player, type Role } from '../src/model.ts'
import { pageOver, PART } from '../src/pages.ts'
import { Prediction } from '../src/prediction.ts'
import { createStateDecoder, createStateEncoder, encodeState, decodeMessage } from '../src/protocol.ts'
import { createGame, step } from '../src/sim.ts'
import { send } from '../src/systems/drift.ts'
import { strays } from '../src/systems/swarm.ts'
import { FALL, GRACE, ledge, slipped } from '../src/systems/upright.ts'
import { layout } from '../src/terrain.ts'

const dt = 1 / 60
const person = (id: string, role: Role = 'warrior', bot = false): Player => ({
  id,
  name: id,
  skin: 0,
  role,
  bot,
})
const press = (input: Partial<Input>): Input => ({ ...idle(), ...input })
const right = press({ mx: 1 })
const up = press({ mx: 1, mz: -1 })

// The page on its edge, with nobody on it but the team.
function page(team = [person('p1')], seed = 5) {
  const game = createGame('horde', team, seed)
  jump(game, stageWave(game, 'Loose Leaf'))
  step(game, {}, dt)
  step(game, {}, game.timer + 0.02)
  ecs(game).remove(game.actors.filter((a) => a.kind !== 'player'))
  game.remaining = 5
  game.nextSpawn = Infinity
  for (const a of game.actors) a.invuln = 0
  return game
}
// A ledge with nothing under its right end for a good way down.
const cliff = (game: Game) => {
  const { covers } = layout(game)
  return covers
    .filter((b) => b.d < 1.2 && Math.abs(b.x + b.w / 2) < 12)
    .toSorted((a, b) => b.x + b.w / 2 - (a.x + a.w / 2))
    .find((b) => {
      const edge = b.x + b.w / 2 + 1
      return !covers.some(
        (c) => c !== b && c.z > b.z - 1 && c.z < b.z + 2 && Math.abs(c.x - edge) < c.w / 2 + 1,
      )
    })!
}
// Put `id` near the end of that ledge, on its feet and running off it.
function running(game: Game, id = 'p1') {
  const a = ecs(game).fighter(id)!
  const shelf = cliff(game)
  Object.assign(a, {
    x: shelf.x + shelf.w / 2 - 0.6,
    z: shelf.z - 3,
    vx: 0,
    vz: 0,
    hp: a.maxHp,
    launch: undefined,
  })
  for (let i = 0; i < 120 && !ledge(game, a); i++) step(game, {}, dt)
  assert.ok(ledge(game, a), 'on its feet')
  for (let i = 0; i < 60 && ledge(game, a); i++) step(game, { [id]: right }, dt)
  assert.ok(!ledge(game, a) && a.vz > 0, 'just off the end')
  return a
}

test('a jump pressed a moment after the edge still counts, once', () => {
  const caught: number[] = []
  for (let late = 0; late < 12; late++) {
    const game = page()
    const a = running(game)
    for (let i = 0; i < late; i++) step(game, { p1: right }, dt)
    const from = a.z
    step(game, { p1: up }, dt)
    if (a.vz > 0) continue
    caught.push(late)
    // It is a whole jump, and holding on doesn't earn a second one in the air.
    let top = a.z
    for (let i = 0; i < 90 && a.z <= from; i++) {
      step(game, { p1: up }, dt)
      top = Math.min(top, a.z)
    }
    const rise = FALL.jump ** 2 / (2 * FALL.gravity)
    assert.ok(from - top > rise * 0.9 && from - top < rise * 1.05, `rose ${from - top}`)
  }
  // The first step off the ledge has already been taken.
  assert.deepEqual(caught, [0, 1, 2, 3, 4, 5])
  assert.equal(caught.length, Math.floor(GRACE / dt))
})

test('the same press is judged the same however finely the time is cut', () => {
  for (const rate of [60, 75, 120, 144, 240]) {
    const game = page()
    const a = running(game)
    // As a client on a faster screen would step it.
    for (let t = 0; t < GRACE - 0.035; t += 1 / rate) step(game, { p1: right }, 1 / rate)
    assert.ok(slipped(game, a), `${rate} Hz`)
    step(game, { p1: up }, 1 / rate)
    assert.ok(a.vz < 0, `${rate} Hz`)
  }
})

test('no grace after dropping through, being knocked off, falling long or for a monster', () => {
  const game = page()
  let a = running(game)
  const shelf = cliff(game)
  // Down through the ledge on purpose, then straight back up.
  Object.assign(a, { x: shelf.x, z: shelf.z - 2, vx: 0, vz: 0 })
  for (let i = 0; i < 120 && !ledge(game, a); i++) step(game, {}, dt)
  step(game, { p1: press({ mz: 1 }) }, dt)
  step(game, { p1: press({ mz: -1 }) }, dt)
  assert.ok(a.vz > 0, 'dropped')

  a = running(game)
  a.launch = { owner: 'x', spell: 'ink', until: game.time + 1 }
  step(game, { p1: up }, dt)
  assert.ok(a.vz > 0, 'knocked')

  a = running(game)
  for (let i = 0; i < 10; i++) step(game, { p1: right }, dt)
  assert.equal(slipped(game, a), undefined)

  a = running(game)
  assert.ok(slipped(game, a))
  assert.equal(slipped(game, { ...a, kind: 'pouncer' }), undefined, 'monsters look first')
})

test('a ledge that tears away underfoot gives the same moment', () => {
  const game = page()
  const a = ecs(game).fighter('p1')!
  const shelf = cliff(game)
  Object.assign(a, { x: shelf.x, z: shelf.z - 2, vx: 0, vz: 0 })
  for (let i = 0; i < 120 && !ledge(game, a); i++) step(game, {}, dt)
  game.damage[shelf.id] = shelf.hp
  step(game, {}, dt)
  step(game, {}, dt)
  assert.ok(!ledge(game, a))
  step(game, { p1: press({ mz: -1 }) }, dt)
  assert.ok(a.vz < 0)
})

test('a dodge begun just past the edge of a loose page still carries over the gap', () => {
  for (const [late, over, worn] of [
    [2, true, 0],
    [5, true, 0],
    [11, false, 0],
    [2, true, 0.6],
    [5, true, 0.6],
    [11, false, 0.6],
  ] as const) {
    const game = createGame('horde', [person('p')], 5)
    jump(game, stageWave(game, 'Bindery'))
    step(game, {}, dt)
    step(game, {}, game.timer + 0.05)
    ecs(game).remove(game.actors.filter((a) => a.kind !== 'player'))
    game.remaining = 5
    game.nextSpawn = Infinity
    send(game, PART)
    for (let i = 0; i < 132; i++) step(game, {}, dt)
    const p = ecs(game).fighter('p')!
    const { pages } = layout(game)
    Object.assign(p, { x: pages!.x + 1.8, z: pages!.z + 5, y: 0, vx: 0, vz: 0, dashCd: 0 })
    // Stone that has taken this much of what it can bear lies lower.
    for (const b of layout(game).floors) game.damage[b.id] = b.hp * worn
    let gone = 0
    let low = 0
    for (let i = 0; i < 70; i++) {
      if (pageOver(layout(game).pages!, p.x, p.z) < 0) gone++
      step(game, { p: press({ mx: gone > late + 1 ? 0 : -1, dash: gone === late }) }, dt)
      low = Math.min(low, p.y)
    }
    assert.equal(low > -0.45, over, `${late} steps late fell to ${low}`)
  }
})

// A room that has everybody in it: three classes, a bot, monsters that walk and one
// that flies, and a swarm. Packets take a few steps to arrive either way.
function mixed(seed: number) {
  const game = page(
    [person('p1'), person('p2', 'mage'), person('p3', 'ranger'), person('b', 'mage', true)],
    seed,
  )
  spawn(game, 'pouncer', 2, 'center')
  spawn(game, 'arcwing', 1, 'center')
  strays(game, 6)
  assert.equal(game.swarm.length, 6)
  return game
}

test('in a mixed room the client and the server give the same grace to the same press', () => {
  for (const [id, late] of [
    ['p1', 0],
    ['p2', 3],
    ['p3', 5],
    ['p1', 9],
  ] as const) {
    const game = mixed(11 + late)
    const me = running(game, id)
    for (const a of game.actors) a.invuln = 99
    const encoder = createStateEncoder()
    const decoder = createStateDecoder()
    const prediction = new Prediction()
    const ack = { [id]: { seq: 0, held: 0 } }
    const frame = (first: boolean) =>
      decoder.decode(
        encoder.encode({ type: 'state', first, ack, data: { ...game, damage: first ? game.damage : {} } }),
      )
    const open = frame(true)
    assert.ok(open.type === 'state')
    let view = open.data
    prediction.reconcile(view, id, ack[id])
    const inputs: { at: number; seq: number; input: Input }[] = []
    const packets: { at: number; msg: typeof open }[] = []
    let worst = 0
    let guessed = false
    let jumped = false
    for (let i = 0; i < 40; i++) {
      const input = i === late ? up : right
      const seq = prediction.sample(view, id, input, dt)
      const shown = view.actors.find((a) => a.id === id)!
      guessed ||= shown.vz < 0
      inputs.push({ at: i + 3, seq, input })
      // The room, three steps behind what was pressed.
      const next = inputs[0]?.at <= i ? inputs.shift() : undefined
      if (next) ack[id] = { seq: next.seq, held: 0 }
      else ack[id] = { ...ack[id], held: ack[id].held + 1 }
      if (next) step(game, { [id]: next.input }, dt)
      jumped ||= me.vz < 0
      if (next && i % 3 === 0) {
        const msg = frame(false)
        assert.ok(msg.type === 'state')
        packets.push({ at: i + 3, msg })
      }
      if (packets[0]?.at > i || !packets.length) continue
      const { msg } = packets.shift()!
      const before = { x: shown.x, z: shown.z }
      view = { ...msg.data, layout: view.layout }
      prediction.reconcile(view, id, msg.ack[id])
      prediction.sample(view, id, input, 0)
      const own = view.actors.find((a) => a.id === id)!
      worst = Math.max(worst, Math.hypot(own.x - before.x, own.z - before.z))
    }
    assert.equal(guessed, late < 6, `${late} steps late, as guessed`)
    assert.equal(jumped, guessed, `${late} steps late, as judged`)
    assert.ok(worst < 0.12, `${late} steps late: corrected by ${worst}`)
  }
})

test('a late joiner reads the same grace from a full frame as the room does', () => {
  const game = mixed(3)
  const a = running(game)
  for (let i = 0; i < 9; i++) {
    const msg = decodeMessage(encodeState({ type: 'state', first: true, ack: {}, data: game }))
    assert.ok(msg.type === 'state')
    const copy = msg.data.actors.find((b) => b.id === a.id)!
    assert.equal(!!slipped(msg.data, copy), !!slipped(game, a), `${i} steps`)
    step(game, { p1: right }, dt)
  }
})
