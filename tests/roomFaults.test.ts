import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test, vi } from 'vite-plus/test'
import { WebSocket } from 'ws'
import { serveRooms } from '../server/rooms.ts'
import {
  createStateDecoder,
  send as sendMessage,
  type ClientMessage,
  type ServerMessage,
} from '../src/protocol.ts'

// The next game created after `fault.armed` is set throws on every step. It
// stands in for any bug in the rules that surfaces during a server tick.
const fault = vi.hoisted(() => ({ armed: false, games: new WeakSet<object>() }))
vi.mock('../src/sim.ts', async (original) => {
  const sim = await original<typeof import('../src/sim.ts')>()
  return {
    ...sim,
    createGame: (...args: Parameters<typeof sim.createGame>) => {
      const game = sim.createGame(...args)
      if (fault.armed) fault.games.add(game)
      fault.armed = false
      return game
    },
    step: (...args: Parameters<typeof sim.step>) => {
      if (fault.games.has(args[0])) throw Error('simulated fault')
      return sim.step(...args)
    },
  }
})

test(
  'a room whose match fails returns to its lobby while other rooms keep playing',
  { timeout: 40000 },
  async (t) => {
    const server = createServer()
    const rooms = serveRooms(server)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert.ok(addr && typeof addr === 'object')
    const url = 'ws://127.0.0.1:' + addr.port + '/play'
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    t.onTestFinished(async () => {
      logged.mockRestore()
      for (const socket of rooms.clients) socket.terminate()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    })
    async function client() {
      const ws = new WebSocket(url)
      const inbox: ServerMessage[] = []
      const decoder = createStateDecoder()
      ws.on('message', (bytes) => inbox.push(decoder.decode(bytes as Buffer)))
      const send = (packet: ClientMessage) => sendMessage(ws, packet)
      await once(ws, 'open')
      send({ type: 'join', mode: 'horde', player: { id: '', name: 'P', role: 'mage', skin: 0 } })
      return {
        ws,
        send,
        async next<T extends ServerMessage['type']>(
          type: T,
          check?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
        ) {
          const signal = AbortSignal.timeout(25_000)
          while (true) {
            if (!inbox.length) await once(ws, 'message', { signal })
            const packet = inbox.shift()!
            if (packet.type === type && (!check || check(packet as Extract<ServerMessage, { type: T }>)))
              return packet as Extract<ServerMessage, { type: T }>
          }
        },
      }
    }
    const healthy = await client()
    await healthy.next('lobby')
    healthy.send({ type: 'start' })
    await healthy.next('state', (m) => m.first)

    const failing = await client()
    const { code } = (await failing.next('lobby')).data
    fault.armed = true
    failing.send({ type: 'start' })
    assert.match((await failing.next('error')).reason, /server error/i)
    const back = await failing.next('lobby')
    assert.equal(back.data.code, code)
    assert.ok(logged.mock.calls.some(([text]) => String(text).includes(code)))

    const before = (await healthy.next('state')).data.time
    const after = (await healthy.next('state', (m) => m.data.time > before + 0.2)).data.time
    assert.ok(after > before)
    assert.equal(healthy.ws.readyState, WebSocket.OPEN)

    // The room can start a fresh match afterwards.
    failing.send({ type: 'start' })
    assert.ok((await failing.next('state', (m) => m.first)).first)
  },
)
