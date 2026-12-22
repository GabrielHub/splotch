import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { TestContext } from 'vite-plus/test'
import { WebSocket } from 'ws'
import { serveRooms } from '../server/rooms.ts'
import type { Difficulty, Player } from '../src/model.ts'
import {
  createStateDecoder,
  send as sendMessage,
  type ClientMessage,
  type RoomMode,
  type ServerMessage,
} from '../src/protocol.ts'

export type Packet<T> = Extract<ServerMessage, { type: T }>

// A real room server on a local port, and clients that speak the wire protocol.
export async function roomServer(t: TestContext) {
  const server = createServer()
  const rooms = serveRooms(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const url = 'ws://127.0.0.1:' + addr.port + '/play'
  t.onTestFinished(async () => {
    for (const socket of rooms.clients) socket.terminate()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  return async (
    mode: RoomMode,
    name: string,
    code?: string,
    outfit: Partial<Player> = {},
    difficulty?: Difficulty,
    { token, perMessageDeflate = true }: { token?: string; perMessageDeflate?: boolean } = {},
  ) => {
    const ws = new WebSocket(url, { perMessageDeflate })
    const inbox: ServerMessage[] = []
    const decoder = createStateDecoder()
    ws.on('message', (bytes) => inbox.push(decoder.decode(bytes as Buffer)))
    const send = (packet: ClientMessage) => sendMessage(ws, packet)
    await once(ws, 'open')
    send({
      type: 'join',
      mode,
      code,
      difficulty,
      token,
      player: { name, id: 'local', role: 'warrior', skin: 2, ...outfit },
    })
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
