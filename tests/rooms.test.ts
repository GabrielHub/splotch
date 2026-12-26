import assert from 'node:assert/strict'
import { STAGES } from '../src/systems/stages.ts'
import { placeOf } from '../src/systems/tower.ts'
import { once } from 'node:events'
import { test, vi } from 'vite-plus/test'
import { WebSocket } from 'ws'
import { cull, jump } from '../src/lab/sim.ts'
import { idle, PVP_TIME, type Element, type Game, type Player } from '../src/model.ts'
import { ROOM_PROTOCOL, type ClientMessage } from '../src/protocol.ts'
import { MANA } from '../src/systems/rules.ts'
import { layout, tileAt } from '../src/terrain.ts'
import { roomServer, type Packet } from './roomServer.ts'

// The match the room last started, so a test can put it at a late wave. The
// room still owns every tick, vote and packet.
const live = vi.hoisted(() => ({}) as { game: Game })
vi.mock('../src/sim.ts', async (original) => {
  const sim = await original<typeof import('../src/sim.ts')>()
  return {
    ...sim,
    createGame: (...args: Parameters<typeof sim.createGame>) => (live.game = sim.createGame(...args)),
  }
})

test('private PvP requires a rival and the host, replicates a quick tap, declares the survivor and supports replay', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const room = await host.next('lobby')
  assert.equal(room.data.host, room.self)
  host.send({ type: 'start' })
  assert.match((await host.next('error')).reason, /rival/i)

  const guest = await join('horde', 'Guest', room.data.code.toLowerCase())
  const lobby = await guest.next('lobby')
  assert.equal(lobby.data.mode, 'pvp', 'the host chooses the mode')
  assert.equal(lobby.data.players.length, 2)
  assert.notEqual(room.self, lobby.self)
  guest.send({ type: 'start' })
  // The ping is ordered after start on this connection. Pong acts as a
  // barrier so this assertion does not rely on a timing guess.
  guest.ws.ping()
  await once(guest.ws, 'pong')
  assert.ok(!guest.inbox.some((msg) => msg.type === 'state'))

  // Exact numbers are compared below, so leave the stages out of it.
  host.send({ type: 'stage', pick: 'court' })
  host.send({ type: 'start' })
  const first = await host.next('state')
  assert.ok(first.first)
  assert.deepEqual(await guest.next('state'), first)
  assert.equal(first.data.phase, 'intro', 'rivals wait for the round to be called')
  const called = await host.next('state', (s) => s.data.phase === 'playing')
  assert.equal(called.data.timer, PVP_TIME, 'the wait does not come out of the round')
  assert.equal(called.data.time, first.data.time, 'nothing moved before it')
  const extra = await join('pvp', 'Late', room.data.code)
  assert.match((await extra.next('error')).reason, /progress/i)
  extra.ws.close(1000)

  host.send({ type: 'input', data: { ...idle(), heavy: true, press: ['b', 'x'] } })
  host.send({ type: 'input', data: idle() })
  const impact = await guest.next('state', (m) => m.data.paint.length > 0)
  assert.deepEqual(await host.next('state', (m) => m.data.paint.length > 0), impact)
  assert.equal(impact.data.actors[0].mana, MANA.max - MANA.heavy)
  assert.equal(impact.data.actors[1].mana, MANA.max)
  assert.ok(
    impact.data.events.some((e) => e.kind === 'cast' && e.owner === room.self && e.spell === 'xb' && e.heavy),
  )
  assert.ok(impact.data.paint.some((p) => p.spell === 'xb'))
  assert.ok(impact.data.fields.some((f) => f.kind === 'steam'))
  assert.ok(Object.keys(impact.data.damage).length > 0)
  const delta = await guest.next('state')
  assert.deepEqual(delta.data.paint, [])
  assert.deepEqual(delta.data.damage, {})
  assert.ok(delta.data.fields.some((f) => f.kind === 'steam' && f.life < impact.data.fields[0].life))

  host.ws.close(1000)
  const result = await guest.next('state', (m) => m.data.phase === 'over')
  assert.equal(result.data.winner, lobby.self)
  guest.send({ type: 'lobby' })
  const back = await guest.next('lobby')
  assert.equal(back.data.code, room.data.code)
  assert.equal(back.data.host, lobby.self)
  const rival = await join('pvp', 'Rival', room.data.code)
  await rival.next('lobby')
  guest.send({ type: 'start' })
  const replay = await rival.next('state')
  assert.ok(replay.first)
  assert.equal(replay.data.time, 0)
  assert.deepEqual(replay.data.paint, [])
  assert.deepEqual(replay.data.damage, {})
})

test('four clients see the same outfits, queued runes, Thunderclap and terrain deltas', async (t) => {
  const join = await roomServer(t)
  const looks = Array.from({ length: 4 }, (_, i) => ({
    avatar: 7 - i,
    gear: [8, 5, 0, 7][i],
    accessory: i,
    face: 8 - i,
    weapon: i,
    tint: 7 - i,
    finish: 4 - i,
    charm: i + 1,
  }))
  const host = await join('pvp', 'Nova', undefined, { ...looks[0], role: 'mage' })
  const {
    self,
    data: { code },
  } = await host.next('lobby')
  const clients = [host]
  for (let i = 1; i < 4; i++) clients.push(await join('pvp', 'Rival ' + i, code, looks[i]))
  const outfit = ({ avatar, gear, accessory, face, weapon, tint, finish, charm }: Player) => ({
    avatar,
    gear,
    accessory,
    face,
    weapon,
    tint,
    finish,
    charm,
  })
  for (const client of clients) {
    const lobby = await client.next('lobby', (m) => m.data.players.length === 4)
    assert.deepEqual(lobby.data.players.map(outfit), looks)
  }
  async function shared(check?: (data: Packet<'state'>['data']) => boolean) {
    const [first, ...others] = await Promise.all(
      clients.map((client) => client.next('state', (m) => !check || check(m.data))),
    )
    for (const packet of others) assert.deepEqual(packet, first)
    return first.data
  }
  host.send({ type: 'stage', pick: 'court' })
  host.send({ type: 'start' })
  const first = await shared()
  assert.ok(first.layout > 0)
  assert.deepEqual(first.actors.map(outfit), looks)
  await shared((g) => g.phase === 'playing')
  const press: Element[] = ['y', 'y', 'y', 'y']
  host.send({ type: 'input', data: { ...idle(), az: -1, heavy: true, press } })
  const queued = await shared((g) => g.actors[0].attack === 'heavy')
  assert.deepEqual(queued.actors[0].queue, press)
  assert.equal(queued.paint.length, 0)
  host.send({ type: 'input', data: { ...idle(), az: -1 } })
  const cast = await shared((g) => g.hazards.length > 0)
  const [mark] = cast.hazards
  assert.equal(mark.kind, 'work')
  assert.equal(mark.owner, self)
  assert.equal(mark.spell, 'yyyy')
  assert.deepEqual(cast.actors[0].queue, [])
  const tile = tileAt(first, mark)
  assert.ok(tile)
  const hit = await shared((g) => g.events.some((e) => e.hazard === 'bolt'))
  assert.equal(hit.layout, first.layout)
  assert.ok(hit.damage[tile.id] > 0)
  assert.ok(hit.actors.some((a) => a.hp < a.maxHp))
  assert.ok(hit.paint.some((p) => p.spell === 'yyyy'))
  assert.equal(hit.hitStop?.kind, 'smash')
  assert.equal(hit.hitStop.owner, self)
  assert.equal(hit.hitStop.spell, 'yyyy')
  const frozen = await shared()
  assert.equal(frozen.time, hit.time)
  assert.equal(frozen.timer, hit.timer)
  assert.ok(frozen.hitStop && frozen.hitStop.left < hit.hitStop.left)
  // The shock ring follows the central bolt and can still break cover.
  await shared((g) => !g.hazards.length)
  const delta = await shared()
  assert.deepEqual(delta.damage, {})
  assert.deepEqual(delta.paint, [])
  assert.equal(delta.layout, first.layout)
})

test('two people with one name can still be told apart', async (t) => {
  const join = await roomServer(t)
  const host = await join('horde', 'Fourteen chars')
  const { code } = (await host.next('lobby')).data
  await join('horde', 'Fourteen chars', code)
  await join('horde', 'Fourteen chars', code)
  const { data } = await host.next('lobby', (m) => m.data.players.length === 3)
  assert.deepEqual(
    data.players.map((p) => p.name),
    ['Fourteen chars', 'Fourteen cha 2', 'Fourteen cha 3'],
  )
})

test('a waiting player changes their look and ready mark for everyone in the room', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const { data } = await host.next('lobby')
  const guest = await join('pvp', 'Guest', data.code)
  const { self } = await guest.next('lobby')
  const player = {
    id: 'p9',
    name: 'Impostor',
    role: 'warrior' as const,
    skin: 2,
    weapon: 3,
    tint: 1,
    gear: 999,
  }
  guest.send({ type: 'dress', player, ready: true })
  const seen = await host.next('lobby', (m) => m.data.ready.length > 0)
  assert.deepEqual(seen.data.ready, [self])
  const { id, name, role, skin, weapon, tint, gear } = seen.data.players[1]
  // Only the look changes, and only to pieces that exist.
  assert.deepEqual(
    { id, name, role, skin, weapon, tint, gear },
    { id: self, name: 'Guest', role: 'warrior', skin: 2, weapon: 3, tint: 1, gear: 0 },
  )
  host.send({ type: 'start' })
  const first = await host.next('state')
  assert.equal(first.data.actors.find((a) => a.id === self)!.weapon, 3)
  // A match keeps the looks it started with.
  guest.send({ type: 'dress', player: { ...player, weapon: 1 }, ready: false })
  guest.ws.ping()
  await once(guest.ws, 'pong')
  const later = await host.next('state')
  assert.equal(later.data.actors.find((a) => a.id === self)?.weapon ?? 3, 3)
})

test('horde caps a private lobby at four, migrates host, and continues co-op combat after a departure', async (t) => {
  const join = await roomServer(t)
  const host = await join('horde', 'Host', undefined, {}, 'easy')
  const { code } = (await host.next('lobby')).data
  const a = await join('horde', 'A', code, {}, 'hard')
  const id = (await a.next('lobby')).self
  const b = await join('horde', 'B', code, {}, undefined, { perMessageDeflate: false })
  const c = await join('horde', 'C', code)
  assert.equal(b.ws.extensions, '')
  assert.equal(c.ws.extensions, 'permessage-deflate')
  await c.next('lobby', (m) => m.data.players.length === 4)
  const extra = await join('horde', 'Overflow', code)
  assert.match((await extra.next('error')).reason, /full/i)
  extra.ws.close(1000)

  host.ws.close(1000)
  const migrated = await a.next('lobby', (m) => m.data.host === id)
  assert.equal(migrated.data.players.length, 3)
  assert.equal(migrated.data.difficulty, 'easy')
  a.send({ type: 'start' })
  const first = await b.next('state')
  assert.equal(first.data.mode, 'horde')
  assert.equal(first.data.difficulty, 'easy')
  // The server rolls which stage the run opens on, and the client knows it too.
  assert.ok(first.data.actors.some((p) => p.kind === STAGES[placeOf(first.data)!].lead))
  assert.deepEqual(await c.next('state'), first)
  a.ws.close(1000)
  assert.equal(first.data.phase, 'intro')
  const mid = await b.next('state', (m) => m.data.timer < first.data.timer / 2)
  assert.equal(mid.data.phase, 'intro')
  assert.equal(mid.data.time, first.data.time)
  assert.ok(!mid.data.actors.some((p) => p.id === id))
  const remaining = await b.next('state', (m) => m.data.phase === 'playing')
  assert.equal(remaining.data.phase, 'playing')
  assert.equal(remaining.data.actors.filter((p) => p.kind === 'player').length, 2)
  // The slam strikes the floor even before the first enemies close to melee.
  b.send({ type: 'input', data: { ...idle(), heavy: true, press: ['y', 'x'] } })
  b.send({ type: 'input', data: idle() })
  const packet = await b.next('state', (m) => m.data.paint.length > 0)
  assert.deepEqual(await c.next('state', (m) => m.data.paint.length > 0), packet)
  assert.ok(packet.data.paint.some((p) => p.spell === 'xy'))
  const team = packet.data.actors.filter((a) => a.kind === 'player')
  const friendly = packet.data.events.find((e) => e.kind === 'hit' && e.friendly)
  assert.ok(friendly && friendly.owner !== friendly.target)
  assert.ok(team.some((a) => a.id === friendly.target && a.hp < a.maxHp && a.hp >= a.maxHp - 16))
  assert.ok(team.some((a) => a.id === friendly.owner && a.hp === a.maxHp))
})

test(
  'a room votes at the chests, and a player who drops mid-vote comes back to it',
  { timeout: 20000 },
  async (t) => {
    const join = await roomServer(t)
    const host = await join('horde', 'Host')
    const { self, token, data } = await host.next('lobby')
    const guest = await join('horde', 'Guest', data.code)
    const other = (await guest.next('lobby')).self
    host.send({ type: 'start' })
    await guest.next('state')
    jump(live.game, 5)
    await guest.next('state', (m) => m.data.phase === 'intro' && m.data.wave === 5)
    live.game.timer = 0.05
    await guest.next('state', (m) => m.data.phase === 'playing' && m.data.wave === 5)
    live.game.remaining = 0
    cull(live.game)
    // The boss takes its time to fall. Skip to the end of it.
    await guest.next('state', (m) => m.data.phase === 'playing' && m.data.timer > 1)
    live.game.timer = 0.05
    const opened = await guest.next('state', (m) => m.data.phase === 'draft')
    const { offer, spots } = opened.data.draft!
    const visit = (id: string) => {
      const a = live.game.actors.find((a) => a.id === id)!
      Object.assign(a, { x: spots[1].x, z: spots[1].z + 1.6 })
    }
    visit(other)
    await guest.next('state', (m) => m.data.draft?.votes[other] === 1)
    host.ws.terminate()
    const back = await join('horde', 'Host', data.code, {}, undefined, { token })
    const resumed = await back.next('state')
    assert.ok(resumed.first)
    assert.deepEqual(resumed.data.draft, { offer, spots, votes: { [other]: 1 } })
    visit(self)
    await back.next('state', (m) => m.data.draft?.votes[self] === 1)
    for (const peer of [back, guest]) {
      const settled = await peer.next('state', (m) => m.data.draft?.won !== undefined)
      assert.deepEqual(settled.data.cards, [offer[1]])
      const left = await peer.next('state', (m) => m.data.phase === 'ascend')
      assert.equal(left.data.draft, undefined)
    }
  },
)

test('a dropped host reclaims its lobby seat and can start with the original roster', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const {
    self,
    token,
    data: { code },
  } = await host.next('lobby')
  const guest = await join('pvp', 'Rival', code)
  const room = await guest.next('lobby')
  host.ws.terminate()
  await once(host.ws, 'close')
  const back = await join('pvp', 'Other', code, {}, undefined, { token })
  const restored = await back.next('lobby')
  assert.equal(restored.self, self)
  assert.equal(restored.data.host, self)
  assert.deepEqual(restored.data.players, room.data.players)
  assert.ok(!restored.resuming)
  back.send({ type: 'start' })
  assert.deepEqual(await back.next('state'), await guest.next('state'))
})

test('a dropped fighter reclaims the same seat and full terrain with its private token', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const {
    self,
    token,
    data: { code },
  } = await host.next('lobby')
  const guest = await join('pvp', 'Guest', code)
  assert.notEqual((await guest.next('lobby')).token, token)
  host.send({ type: 'stage', pick: 'court' })
  host.send({ type: 'start' })
  await host.next('state', (s) => s.data.phase === 'playing')
  host.send({ type: 'input', seq: 7, data: { ...idle(), heavy: true, press: ['b', 'x'] } })
  host.send({ type: 'input', seq: 8, data: idle() })
  const hit = await host.next('state', (m) => m.data.paint.length > 0)
  assert.equal(hit.ack[self].seq, 8)
  host.ws.terminate()
  const invalid = await join('pvp', 'Host', code, {}, undefined, { token: 'wrong' })
  assert.match((await invalid.next('error')).reason, /expired/i)
  const back = await join('pvp', 'Different', code, {}, undefined, { token })
  assert.equal((await back.next('lobby')).self, self)
  const state = await back.next('state')
  assert.ok(state.first)
  assert.equal(state.data.actors[0].name, 'Host')
  assert.ok(state.data.paint.length && Object.keys(state.data.damage).length)
  assert.equal(state.data.actors[0].casts, 1)
  back.send({ type: 'input', seq: 1, data: { ...idle(), dash: true, mx: 1 } })
  const guestDelta = await guest.next('state', (m) => m.ack[self].seq === 1 && m.data.actors[0].dashCd > 0)
  const backDelta = await back.next('state', (m) => m.ack[self].seq === 1 && m.data.actors[0].dashCd > 0)
  assert.deepEqual(backDelta, guestDelta)
  // Subsequent delta frames stay in lockstep for both peers.
  assert.deepEqual(await back.next('state'), await guest.next('state'))
})

test('a live socket can be replaced mid-charge without a ghost cast or a duplicate snapshot', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const {
    self,
    token,
    data: { code },
  } = await host.next('lobby')
  const guest = await join('pvp', 'Guest', code)
  await guest.next('lobby')
  host.send({ type: 'stage', pick: 'court' })
  host.send({ type: 'start' })
  await host.next('state', (s) => s.data.phase === 'playing')
  host.send({ type: 'input', seq: 10, data: { ...idle(), heavy: true, press: ['x', 'b'] } })
  const charging = await host.next('state', (s) => s.data.actors[0].charge > 0)
  const closed = once(host.ws, 'close')
  const resumed = await join('pvp', 'Host', code, {}, undefined, { token })
  await closed
  const first = await resumed.next('state')
  assert.ok(first.first)
  assert.ok(first.data.time > charging.data.time)
  assert.equal(first.ack[self].seq, 0)
  const actor = first.data.actors[0]
  assert.equal(actor.charge, 0)
  assert.equal(actor.attack, null)
  assert.equal(actor.casts, 0)
  assert.deepEqual(actor.queue, ['x', 'b'])
  const other = await guest.next('state', (s) => s.data.time === first.data.time)
  assert.deepEqual(other, { ...first, first: false })
  assert.deepEqual(await guest.next('state'), await resumed.next('state'))

  // An upstream outage can also leave the socket open while only the
  // snapshots are flowing. Stale held triggers must not count as releases.
  resumed.send({ type: 'input', seq: 1, data: { ...idle(), heavy: true } })
  await resumed.next('state', (s) => s.data.actors[0].charge > 0)
  const stopped = await resumed.next('state', (s) => !s.data.actors[0].attack)
  assert.equal(stopped.data.actors[0].casts, 0)
  assert.deepEqual(stopped.data.actors[0].queue, ['x', 'b'])
  resumed.send({ type: 'input', seq: 2, data: { ...idle(), heavy: true } })
  resumed.send({ type: 'input', seq: 3, data: idle() })
  const cast = await guest.next('state', (s) => s.ack[self].seq === 3)
  assert.equal(cast.data.actors[0].casts, 1)
})

test('a duplicate input cannot replay queued runes or revive a released trigger', async (t) => {
  const join = await roomServer(t)
  const host = await join('horde', 'Host')
  const { self } = await host.next('lobby')
  host.send({ type: 'start' })
  await host.next('state', (s) => s.data.phase === 'playing')
  const press: ClientMessage = { type: 'input', seq: 4, data: { ...idle(), press: ['x'], heavy: true } }
  host.send(press)
  host.send(press)
  const queued = await host.next('state', (s) => s.ack[self].seq === 4)
  assert.deepEqual(queued.data.actors[0].queue, ['x'])
  host.send({ type: 'input', seq: 5, data: idle() })
  host.send(press)
  const released = await host.next('state', (s) => s.ack[self].seq === 5)
  host.send(press)
  const later = await host.next('state', (s) => s.data.time > released.data.time + 0.1)
  assert.equal(later.ack[self].seq, 5)
  assert.equal(later.data.actors[0].casts, 1)
  assert.equal(later.data.actors[0].attack, null)
  assert.deepEqual(later.data.actors[0].queue, [])
})

test('a stale browser is asked to refresh before receiving an incompatible delta', async (t) => {
  const join = await roomServer(t)
  const host = await join('horde', 'Host')
  const {
    data: { code },
  } = await host.next('lobby')
  const old = new WebSocket(host.ws.url)
  await once(old, 'open')
  old.send(JSON.stringify({ type: 'join', code, player: { name: 'Old' } }))
  const [reply] = await once(old, 'message')
  assert.match(JSON.parse(reply.toString()).reason, /refresh/i)
  old.close(1000)
  host.send({ type: 'start' })
  const first = await host.next('state')
  assert.equal(first.data.actors.filter((a) => a.kind === 'player').length, 1)
})

test('malformed client messages cannot disturb a match in progress', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const { code } = (await host.next('lobby')).data
  const guest = await join('pvp', 'Guest', code)
  await host.next('lobby', (m) => m.data.players.length === 2)
  host.send({ type: 'start' })
  await host.next('state', (s) => s.data.phase === 'playing')

  const url = host.ws.url
  async function raw(...messages: unknown[]) {
    const ws = new WebSocket(url)
    await once(ws, 'open')
    for (const message of messages)
      ws.send(
        JSON.stringify(
          message && typeof message === 'object' && 'type' in message && message.type === 'join'
            ? { ...message, protocol: ROOM_PROTOCOL }
            : message,
        ),
      )
    // Pong is ordered after the messages, so the server has handled them.
    ws.ping()
    await Promise.race([once(ws, 'pong'), once(ws, 'close')])
    ws.terminate()
  }
  const player = { name: 'Probe' }
  // Fields of the wrong type must not reach the room logic.
  for (const value of [{ toString: 1 }, { valueOf: 1, toString: 1 }, ['A'], 12345, true, null, {}])
    await raw({ type: 'join', mode: 'pvp', code: value, player })
  for (const odd of [null, 'x', 7, { name: 4 }, { name: 'X', role: {}, skin: '2', face: [], gear: {} }])
    await raw({ type: 'join', mode: { toString: 1 }, difficulty: [], code, player: odd })
  for (const token of [{}, { toString: 1 }, 5, null])
    await raw({ type: 'join', mode: 'pvp', code: { toString: 1 }, token, player })
  await raw(
    { type: 'join', mode: 'horde', player },
    ...[null, 'x', 7, [], { press: 'abcd', mx: '1' }, { press: [{}, null], aimDistance: {} }].map((data) => ({
      type: 'input',
      data,
    })),
    { type: 'input', seq: { valueOf: 1 }, data: idle() },
    { type: 'start', code: { toString: 1 } },
    { type: 'stage', pick: { toString: 1 } },
    { type: 'stage', pick: '__proto__' },
    { type: 'stage' },
    { type: { toString: 1 } },
    [],
    'join',
  )

  async function rawBinary(...frames: Uint8Array[]) {
    const ws = new WebSocket(url)
    await once(ws, 'open')
    for (const frame of frames) ws.send(frame)
    ws.ping()
    await Promise.race([once(ws, 'pong'), once(ws, 'close')])
    ws.terminate()
  }
  await rawBinary(
    new Uint8Array(0),
    new Uint8Array([0x10]),
    new Uint8Array([0x10, 0x00]),
    new Uint8Array([0x10, 0xff, 0xff, 0xff, 0xff]),
    new Uint8Array([0x10, 0x80, 0x0e, 0x00]), // pressLen = 7 (invalid)
    new Uint8Array([0x10, 0x00, 0x01, 0x99]), // trailing garbage
    new Uint8Array([0x10, 0x80, 0x01, 0x01, 0xff, 0xff]), // aimDistance > 18000
    new Uint8Array([0x10, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), // varint overflow
    new Uint8Array([0x01, 0x02, 0x03, 0x04]), // wrong magic
    new Uint8Array(1500).fill(0x10), // oversized binary frame
  )

  host.send({ type: 'input', data: { ...idle(), heavy: true, press: ['b', 'x'] } })
  host.send({ type: 'input', data: idle() })
  await guest.next('state', (m) => m.data.paint.length > 0)
  assert.equal(host.ws.readyState, WebSocket.OPEN)
  assert.equal(guest.ws.readyState, WebSocket.OPEN)
})

test('a match still runs after every earlier room has emptied', async (t) => {
  const join = await roomServer(t)
  const first = await join('horde', 'First')
  await first.next('lobby')
  first.ws.close(1000)
  await once(first.ws, 'close')
  // Long enough for an empty server to stop ticking.
  await new Promise((resolve) => setTimeout(resolve, 50))
  const second = await join('horde', 'Second')
  await second.next('lobby')
  second.send({ type: 'start' })
  const start = await second.next('state')
  const later = await second.next('state', (m) => m.data.time > start.data.time + 0.2)
  assert.ok(later.data.time < start.data.time + 1)
})

test('the host picks the stage, a guest cannot, and the shuffle moves on once a round', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const { code, pick } = (await host.next('lobby')).data
  assert.equal(pick, 'shuffle')
  const guest = await join('pvp', 'Guest', code)
  await guest.next('lobby')

  // Only what exists, and only from the host.
  guest.send({ type: 'stage', pick: 'Spillway' })
  guest.ws.ping()
  await once(guest.ws, 'pong')
  for (const junk of ['Final Proof', 'constructor', null, 7, ['Bindery'], undefined])
    host.send({ type: 'stage', pick: junk } as unknown as ClientMessage)
  host.send({ type: 'stage', pick: 'Bindery' })
  const told = await guest.next('lobby', (m) => m.data.pick !== 'shuffle')
  assert.equal(told.data.pick, 'Bindery')

  async function round() {
    host.send({ type: 'start' })
    const [first, seen] = [
      await host.next('state', (s) => s.first),
      await guest.next('state', (s) => s.first),
    ]
    assert.equal(seen.data.venue, first.data.venue)
    // Nobody changes the ground under a match.
    host.send({ type: 'stage', pick: 'Spillway' })
    live.game.phase = 'playing'
    live.game.timer = 0
    await Promise.all([host, guest].map((c) => c.next('state', (s) => s.data.phase === 'over')))
    // Both press their way back.
    host.send({ type: 'lobby' })
    guest.send({ type: 'lobby' })
    await host.next('lobby')
    await host.next('lobby')
    return first.data.venue
  }
  assert.equal(await round(), 'Bindery')
  assert.equal(await round(), 'Bindery', 'a pick stays')
  host.send({ type: 'stage', pick: 'shuffle' })
  await host.next('lobby', (m) => m.data.pick === 'shuffle')
  const seen = ['Bindery']
  for (let i = 0; i < 6; i++) seen.push((await round())!)
  assert.equal(new Set(seen.slice(1)).size, 6, 'no stage twice: ' + seen.join())
  seen.forEach((place, i) => i && assert.notEqual(place, seen[i - 1]))
}, 20000)

test('a rival who drops out mid-round comes back to the same stage', async (t) => {
  const join = await roomServer(t)
  const host = await join('pvp', 'Host')
  const { code } = (await host.next('lobby')).data
  const guest = await join('pvp', 'Guest', code)
  const { token } = await guest.next('lobby')
  host.send({ type: 'stage', pick: 'Lamp House' })
  host.send({ type: 'start' })
  await guest.next('state', (s) => s.data.phase === 'playing')
  guest.ws.terminate()
  const back = await join('pvp', 'Guest', code, {}, undefined, { token })
  const { data } = await back.next('state')
  assert.equal(data.venue, 'Lamp House')
  assert.deepEqual(data.damage, live.game.damage)
  assert.equal(layout(data), layout(live.game))
})
