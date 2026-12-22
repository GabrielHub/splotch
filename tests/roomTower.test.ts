import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test, vi, type TestContext } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { isBoss } from '../src/enemies.ts'
import { cull, jump, shield } from '../src/lab/sim.ts'
import { idle, type Game, type Input } from '../src/model.ts'
import { decodeMessage, encodeState } from '../src/protocol.ts'
import { advance } from '../src/roomClient.ts'
import { DRAFT, VOTE_KEYS } from '../src/systems/cards.ts'
import { onlyProps } from './stageProps.ts'
import { roomServer, type Packet } from './roomServer.ts'

// Reach into the room's own match to skip waves. Sockets, ticks, broadcasts
// and rejoining are all the real server's.
const room = vi.hoisted(() => ({ game: undefined as unknown, stepped: () => {} }))
vi.mock('../src/sim.ts', async (original) => {
  const sim = await original<typeof import('../src/sim.ts')>()
  return {
    ...sim,
    createGame: (...args: Parameters<typeof sim.createGame>) => (room.game = sim.createGame(...args)),
    step: (...args: Parameters<typeof sim.step>) => {
      sim.step(...args)
      room.stepped()
    },
  }
})

type Join = Awaited<ReturnType<typeof roomServer>>
type State = Packet<'state'>

// A client that keeps its match the way the browser does.
async function seat(join: Join, name: string, code?: string, token?: string) {
  const link = await join('horde', name, code, { gear: 3 }, 'easy', { token })
  const lobby = await link.next('lobby')
  let seq = 0
  const client = {
    ...link,
    self: lobby.self,
    token: lobby.token,
    code: lobby.data.code,
    game: undefined as Game | undefined,
    // Follow every update up to the first that passes the check.
    async until(check: (msg: State) => boolean) {
      return link.next('state', (msg) => {
        assert.ok(msg.first || client.game, 'a stream opens with a keyframe')
        client.game = msg.first ? msg.data : advance(client.game!, msg.data)
        return check(msg)
      })
    },
    input: (data: Partial<Input>) => link.send({ type: 'input', seq: ++seq, data: { ...idle(), ...data } }),
  }
  return client
}
type Client = Awaited<ReturnType<typeof seat>>

async function party(t: TestContext, names: string[]) {
  const join = await roomServer(t)
  const clients: Client[] = []
  for (const name of names) clients.push(await seat(join, name, clients[0]?.code))
  clients[0].send({ type: 'start' })
  await Promise.all(clients.map((c) => c.until((m) => m.first)))
  const game = room.game as Game
  room.stepped = () => shield(game)
  t.onTestFinished(() => {
    room.stepped = () => {}
  })
  const rejoin = (c: Client) => seat(join, 'Back', c.code, c.token)
  return { clients, game, rejoin }
}

async function drop(client: Client) {
  client.ws.terminate()
  await once(client.ws, 'close')
}

// Everything a player can see or stand on, including what built up over
// many updates, matches a fresh copy of the server's match.
async function inSync(game: Game, clients: Client[]) {
  const truth = new Map<string, Game>()
  const key = (g: Game) => [g.time, g.timer].map((s) => Math.round(s * 1000)).join()
  const guard = room.stepped
  room.stepped = () => {
    guard()
    const copy = decodeMessage(encodeState({ type: 'state', first: true, ack: {}, data: game }))
    assert.ok(copy.type === 'state')
    truth.set(key(copy.data), copy.data)
  }
  const view = (g: Game) => ({
    phase: g.phase,
    wave: g.wave,
    layout: g.layout,
    remaining: g.remaining,
    damage: g.damage,
    paint: g.paint.map((p) => p.id),
    fields: g.fields.map((f) => f.id),
    actors: g.actors.map((a) => [a.id, a.kind, a.hp, a.gear, a.kills]),
    places: g.actors.map((a) => [a.x, a.z].map((v) => Math.round(v * 10) / 10)),
  })
  for (const client of clients) {
    await client.until((m) => truth.has(key(m.data)))
    const actual = view(client.game!)
    const expected = view(truth.get(key(client.game!))!)
    // Deltas predict motion, so allow a rounding step in position only.
    for (const [i, at] of actual.places.entries())
      for (const k of [0, 1]) assert.ok(Math.abs(at[k] - expected.places[i][k]) < 0.21)
    assert.deepEqual({ ...actual, places: 0 }, { ...expected, places: 0 })
  }
  room.stepped = guard
}

// Start the first floor's boss wave and skip most of its entrance.
async function meetBoss(game: Game, clients: Client[]) {
  jump(game, 5)
  await clients[0].until((m) => m.data.phase === 'intro' && m.data.wave === 5)
  game.timer = Math.min(game.timer, 0.6)
  await Promise.all(clients.map((c) => c.until((m) => m.data.phase === 'playing' && m.data.wave === 5)))
}

// Fell the wave through the damage path. The room's own rules call the clear
// and the draft that follows it.
async function clearBoss(game: Game, by: Client, clients: Client[]) {
  game.remaining = 0
  cull(game, 'all', by.self)
  await Promise.all(clients.map((c) => c.until((m) => m.data.phase === 'draft')))
  // Everyone backs the left card, so the vote ends early.
  const [card] = game.draft!.offer
  await by.until((m) => m.data.timer < DRAFT.seconds - DRAFT.settle)
  for (const c of clients) c.input({ press: [VOTE_KEYS[0]] })
  await Promise.all(clients.map((c) => c.until((m) => m.data.phase === 'exit')))
  for (const c of clients) assert.equal(c.game!.cards.at(-1), card)
}

// Step onto the ring in the middle and ride up. The ride needs no input.
async function climb(game: Game, leader: Client, extra: Partial<Input> = {}) {
  const wave = game.wave
  while (game.phase === 'exit') {
    const me = leader.game!.actors.find((a) => a.id === leader.self)!
    const d = Math.hypot(me.x, me.z) || 1
    leader.input({ mx: -me.x / d, mz: -me.z / d, ...extra })
    await leader.until(() => true)
  }
  assert.equal(game.phase, 'ascend')
  leader.input({})
  while (leader.game!.wave === wave) await leader.until(() => true)
}

test(
  'a party fights a boss and climbs together, with a player dropping in each part',
  { timeout: 40000 },
  async (t) => {
    const { clients, game, rejoin } = await party(t, ['Host', 'Guest', 'Third'])
    const [host] = clients
    await meetBoss(game, clients)
    const boss = game.actors.find((a) => isBoss(a.kind))!
    assert.equal(host.game!.actors.find((a) => a.id === boss.id)?.kind, boss.kind)

    // Break ground beside the boss so the floor has a history to replay.
    Object.assign(ecs(game).fighter(host.self)!, { x: 0, z: 4 })
    Object.assign(boss, { x: 0, z: 5.5, armor: 0 })
    const before = boss.hp
    host.input({ az: 1, heavy: true, press: ['b', 'x'] })
    host.input({ az: 1 })
    await host.until((m) => m.data.actors.some((a) => a.id === boss.id && a.hp < before))
    assert.ok(host.game!.paint.length && Object.keys(host.game!.damage).length)

    await drop(clients[1])
    clients[1] = await rejoin(clients[1])
    assert.ok((await clients[1].until(() => true)).first)
    await inSync(game, clients)

    await clearBoss(game, host, clients)
    await inSync(game, clients)
    const old = game.layout
    const { gear, damage, kills } = ecs(game).fighter(clients[2].self)!

    // The third player is away while the others climb.
    await drop(clients[2])
    await climb(game, host)
    await clients[1].until((m) => m.data.wave === 6)
    assert.notEqual(host.game!.layout, old)
    assert.deepEqual(host.game!.paint, [])
    onlyProps(host.game!)
    clients[2] = await rejoin(clients[2])
    const back = await clients[2].until(() => true)
    assert.ok(back.first)
    assert.equal(back.data.layout, game.layout)
    const seatBack = back.data.actors.find((a) => a.id === clients[2].self)!
    assert.deepEqual([seatBack.gear, seatBack.damage, seatBack.kills], [gear, damage, kills])
    await inSync(game, clients)

    // Drop again during the arrival and return once the new floor is live.
    await drop(clients[1])
    game.timer = Math.min(game.timer, 0.3)
    await host.until((m) => m.data.phase === 'playing')
    host.input({ az: 1, heavy: true, press: ['b', 'x'] })
    host.input({ az: 1 })
    await host.until(() => !!host.game!.paint.length)
    clients[1] = await rejoin(clients[1])
    await clients[1].until(() => true)
    await inSync(game, clients)

    // The returned player still steers their own fighter.
    const x = ecs(game).fighter(clients[1].self)!.x
    clients[1].input({ mx: 1 })
    await clients[1].until((m) => m.data.actors.find((a) => a.id === clients[1].self)!.x > x + 0.2)
  },
)

test(
  'nothing from the old floor reaches the update that opens the next one',
  { timeout: 20000 },
  async (t) => {
    const { clients, game } = await party(t, ['Host', 'Guest'])
    await meetBoss(game, clients)
    await clearBoss(game, clients[0], clients)
    const [host, guest] = clients
    // Add an event on every tick of the approach so one is always in flight.
    const guard = room.stepped
    const { layout: old } = game
    room.stepped = () => {
      guard()
      if (game.layout === old) game.events.push({ ...structuredClone(marker), id: ++game.seq })
    }
    const marker = {
      id: 0,
      kind: 'cast',
      owner: guest.self,
      spell: 'x',
      color: '#fff',
      x: 0,
      y: 0,
      z: 0,
      dx: 0,
      dz: 1,
      r: 1,
    } as const
    await climb(game, host)
    const arrival = await guest.until((m) => m.data.layout !== old)
    assert.ok(arrival.data.events.some((e) => e.kind === 'wave'))
    assert.ok(!arrival.data.events.some((e) => e.kind === 'cast'))
  },
)

test('a party that loses everyone, or a player for good, still climbs', { timeout: 40000 }, async (t) => {
  const { clients, game, rejoin } = await party(t, ['Host', 'Guest', 'Third'])
  await meetBoss(game, clients)
  await clearBoss(game, clients[0], clients)
  await climb(game, clients[0])
  // Every socket drops at once, on arrival. The room holds the seats.
  await Promise.all(clients.map(drop))
  game.timer = Math.min(game.timer, 0.3)
  await vi.waitFor(() => assert.equal(game.phase, 'playing'), 3000)
  for (const i of [1, 0]) {
    clients[i] = await rejoin(clients[i])
    assert.ok((await clients[i].until(() => true)).first)
  }
  await inSync(game, clients.slice(0, 2))

  // The third seat runs out while the pair fights the second boss.
  const [host, guest, gone] = clients
  jump(game, 10)
  await host.until((m) => m.data.wave === 10)
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now + 16000)
  await host.until((m) => !m.data.actors.some((a) => a.id === gone.self))
  clock.mockRestore()
  game.timer = Math.min(game.timer, 0.3)
  await host.until((m) => m.data.phase === 'playing')
  await clearBoss(game, guest, [host, guest])
  await climb(game, guest)
  await host.until((m) => m.data.wave === 11)
  assert.equal(ecs(game).team.length, 2)
  await inSync(game, [host, guest])
  await assert.rejects(rejoin(gone), /expired/i)
})
