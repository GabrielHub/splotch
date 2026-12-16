import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test, { type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import { serveRooms } from '../server/rooms.ts'
import { idle } from '../src/model.ts'
import type { ClientMessage, RoomMode, ServerMessage } from '../src/protocol.ts'

type Packet<T> = Extract<ServerMessage, { type: T }>

async function roomServer(t: TestContext) {
  const server = createServer()
  const rooms = serveRooms(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const url = 'ws://127.0.0.1:' + addr.port + '/play'
  t.after(async () => {
    for (const socket of rooms.clients) socket.terminate()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  return async (mode: RoomMode, name: string, code?: string) => {
    const ws = new WebSocket(url)
    const inbox: ServerMessage[] = []
    ws.on('message', (bytes) => inbox.push(JSON.parse(bytes.toString())))
    const send = (packet: ClientMessage) => ws.send(JSON.stringify(packet))
    await once(ws, 'open')
    send({ type: 'join', mode, code, player: { name, id: 'local', role: 'warrior', skin: 2 } })
    return {
      ws,
      send,
      inbox,
      async next<T extends ServerMessage['type']>(
        type: T,
        check?: (msg: Packet<T>) => boolean,
      ): Promise<Packet<T>> {
        const signal = AbortSignal.timeout(4000)
        while (true) {
          if (!inbox.length) await once(ws, 'message', { signal })
          const packet = inbox.shift()!
          if (packet.type === type && (!check || check(packet as Packet<T>))) return packet as Packet<T>
          if (packet.type === 'error') throw Error(packet.reason)
        }
      },
    }
  }
}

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

  host.send({ type: 'start' })
  const first = await host.next('state')
  assert.ok(first.first)
  assert.deepEqual(await guest.next('state'), first)
  const extra = await join('pvp', 'Late', room.data.code)
  assert.match((await extra.next('error')).reason, /progress/i)
  extra.ws.close()

  host.send({ type: 'input', data: { ...idle(), heavy: true, press: ['b', 'x'] } })
  host.send({ type: 'input', data: idle() })
  const impact = await guest.next('state', (m) => m.data.paint.length > 0)
  assert.deepEqual(await host.next('state', (m) => m.data.paint.length > 0), impact)
  assert.ok(
    impact.data.events.some((e) => e.kind === 'cast' && e.owner === room.self && e.spell === 'xb' && e.heavy),
  )
  assert.ok(impact.data.paint.some((p) => p.spell === 'xb'))
  assert.ok(Object.keys(impact.data.damage).length > 0)
  const delta = await guest.next('state')
  assert.deepEqual(delta.data.paint, [])
  assert.deepEqual(delta.data.damage, {})

  host.ws.close()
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

test('horde caps a private lobby at four, migrates host, and continues co-op combat after a departure', async (t) => {
  const join = await roomServer(t)
  const host = await join('horde', 'Host')
  const { code } = (await host.next('lobby')).data
  const a = await join('horde', 'A', code)
  const id = (await a.next('lobby')).self
  const b = await join('horde', 'B', code)
  const c = await join('horde', 'C', code)
  await c.next('lobby', (m) => m.data.players.length === 4)
  const extra = await join('horde', 'Overflow', code)
  assert.match((await extra.next('error')).reason, /full/i)
  extra.ws.close()

  host.ws.close()
  const migrated = await a.next('lobby', (m) => m.data.host === id)
  assert.equal(migrated.data.players.length, 3)
  a.send({ type: 'start' })
  const first = await b.next('state')
  assert.equal(first.data.mode, 'horde')
  assert.ok(first.data.actors.some((p) => p.kind === 'grunt'))
  assert.deepEqual(await c.next('state'), first)
  a.ws.close()
  const remaining = await b.next('state', (m) => !m.data.actors.some((p) => p.id === id))
  assert.equal(remaining.data.phase, 'playing')
  assert.equal(remaining.data.actors.filter((p) => p.kind === 'player').length, 2)
  b.send({ type: 'input', data: { ...idle(), light: true, press: ['y', 'x'] } })
  b.send({ type: 'input', data: idle() })
  const packet = await b.next('state', (m) => m.data.paint.length > 0)
  assert.deepEqual(await c.next('state', (m) => m.data.paint.length > 0), packet)
  assert.ok(packet.data.paint.some((p) => p.spell === 'xy'))
  assert.ok(packet.data.actors.filter((a) => a.kind === 'player').every((a) => a.hp === a.maxHp))
})
