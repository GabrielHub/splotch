import type { Server as HTTPServer } from 'node:http'
import { randomInt, randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'
import { createGame, step } from '../src/sim.ts'
import {
  idle,
  ELEMENTS,
  type Input,
  type Game,
  type GameEvent,
  type Player,
  type Difficulty,
} from '../src/model.ts'
import {
  ROOM_KEYS,
  cleanName,
  type ClientMessage,
  type ServerMessage,
  type RoomMode,
} from '../src/protocol.ts'

type Peer = {
  socket: WebSocket
  player: Player
  room?: Room
  alive: boolean
  input: Input
  pending: Input[]
  last: number
  budget: number
}
type Room = {
  code: string
  mode: RoomMode
  difficulty: Difficulty
  peers: Peer[]
  game?: Game
  events: GameEvent[]
  lastPaint: number
  damage: Game['damage']
  frame: number
}
const axis = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0)
function filterInput(data: Input): Input {
  return {
    mx: axis(data.mx),
    mz: axis(data.mz),
    ax: axis(data.ax),
    az: axis(data.az),
    aimDistance:
      typeof data.aimDistance === 'number' && Number.isFinite(data.aimDistance)
        ? Math.min(18, Math.max(0, data.aimDistance))
        : undefined,
    press: Array.isArray(data.press) ? data.press.filter((k) => ELEMENTS.includes(k)).slice(-4) : [],
    light: !!data.light,
    heavy: !!data.heavy,
    dash: !!data.dash,
    clear: !!data.clear,
  }
}
function send(peer: Peer, message: ServerMessage) {
  peer.socket.send(JSON.stringify(message))
}
function lobby(room: Room) {
  const data = {
    code: room.code,
    mode: room.mode,
    difficulty: room.difficulty,
    host: room.peers[0].player.id,
    players: room.peers.map((p) => p.player),
  }
  for (const p of room.peers) send(p, { type: 'lobby', data, self: p.player.id })
}
function snapshot(room: Room, first = false) {
  const g = room.game!
  const paint = g.paint.filter((p) => p.id > room.lastPaint)
  if (paint.length) room.lastPaint = paint.at(-1)!.id
  const damage: Game['damage'] = {}
  for (const k in g.damage)
    if (g.damage[k] !== room.damage[k]) {
      damage[k] = room.damage[k] = g.damage[k]
    }
  const message: ServerMessage = { type: 'state', first, data: { ...g, paint, damage, events: room.events } }
  const payload = JSON.stringify(message, (key, v) =>
    typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v,
  )
  for (const p of room.peers) {
    if (p.socket.bufferedAmount > 1024 * 512) p.socket.terminate()
    else p.socket.send(payload)
  }
  room.events.length = 0
}
function tick(room: Room) {
  const g = room.game
  if (!g || g.phase === 'over') return
  const inputs: Record<string, Input> = {}
  for (const p of room.peers) {
    p.input =
      p.pending.shift() ??
      (Date.now() - p.last > 500 ? idle() : { ...p.input, press: [], dash: false, clear: false })
    inputs[p.player.id] = p.input
  }
  step(g, inputs, 1 / 60)
  room.events.push(...g.events)
  if (++room.frame % 3 === 0 || room.game?.phase === 'over') snapshot(room)
}

export function serveRooms(server: HTTPServer) {
  const rooms = new Map<string, Room>()
  const peers = new Set<Peer>()
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2048,
    perMessageDeflate: {
      // Snapshots repeat many keys within one frame. Skip small messages
      // and avoid keeping a compression dictionary for each peer between ticks.
      threshold: 1024,
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      zlibDeflateOptions: { level: 1 },
    },
  })
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/play') return
    const origin = req.headers.origin
    if (
      (origin && !['http://' + req.headers.host, 'https://' + req.headers.host].includes(origin)) ||
      peers.size >= 256
    ) {
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })
  wss.on('connection', (socket) => {
    const p: Peer = {
      socket,
      player: { id: randomUUID().slice(0, 8), name: '', role: 'mage', skin: 0 },
      alive: true,
      input: idle(),
      pending: [],
      last: Date.now(),
      budget: 180,
    }
    peers.add(p)
    socket.on('pong', () => {
      p.alive = true
    })
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      peers.delete(p)
      const r = p.room
      if (!r) return
      r.peers = r.peers.filter((q) => q !== p)
      if (!r.peers.length) {
        rooms.delete(r.code)
        return
      }
      if (!r.game) {
        lobby(r)
        return
      }
      if (r.game.phase === 'over') return
      r.game.actors = r.game.actors.filter((a) => a.id !== p.player.id)
      if (r.mode === 'pvp' && r.peers.length === 1) {
        r.game.phase = 'over'
        r.game.winner = r.peers[0].player.id
        snapshot(r)
      }
    })
    const error = (reason: string) => send(p, { type: 'error', reason })
    socket.on('message', (bytes) => {
      if (--p.budget < 0) {
        socket.close(1008)
        return
      }
      let msg: ClientMessage
      try {
        msg = JSON.parse(bytes.toString())
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'join' && !p.room && typeof msg.player?.name === 'string') {
        let code = String(msg.code ?? '')
          .trim()
          .toUpperCase()
        let room = rooms.get(code)
        if (!code) {
          do {
            code = Array.from({ length: 5 }, () => ROOM_KEYS[randomInt(ROOM_KEYS.length)]).join('')
          } while (rooms.has(code))
          room = {
            code,
            mode: msg.mode === 'pvp' ? 'pvp' : 'horde',
            difficulty: msg.difficulty === 'hard' || msg.difficulty === 'easy' ? msg.difficulty : 'normal',
            peers: [],
            events: [],
            lastPaint: -1,
            damage: {},
            frame: 0,
          }
          rooms.set(code, room)
        }
        if (!room) return error('Room not found')
        if (room.game) return error('Match already in progress')
        if (room.peers.length >= 4) return error('Room full')
        const { role, skin, face, name, avatar, gear, accessory } = msg.player
        const option = (n: number | undefined, count: number) =>
          n && Number.isInteger(n) && n > 0 && n < count ? n : 0
        p.player = {
          id: p.player.id,
          name: cleanName(name),
          avatar: option(avatar, 3),
          gear: option(gear, 3),
          accessory: option(accessory, 4),
          role: role === 'warrior' || role === 'ranger' ? role : 'mage',
          face: typeof face === 'number' && Number.isInteger(face) && face >= 0 && face < 4 ? face : 0,
          skin: Number.isInteger(skin) && skin >= 0 && skin < 6 ? skin : 0,
        }
        p.room = room
        room.peers.push(p)
        lobby(room)
        return
      }
      const r = p.room
      if (!r) return
      if (msg.type === 'start' && r.peers[0] === p && !r.game) {
        if (r.mode === 'pvp' && r.peers.length < 2) return error('Waiting for a rival')
        r.frame = 0
        r.damage = {}
        r.lastPaint = -1
        for (const q of r.peers) {
          q.input = idle()
          q.pending = []
        }
        r.game = createGame(
          r.mode,
          r.peers.map((q) => q.player),
          randomInt(1, 0x7fffffff),
          r.difficulty,
        )
        r.events.push(...r.game.events)
        snapshot(r, true)
      } else if (msg.type === 'lobby' && (!r.game || r.game.phase === 'over')) {
        r.game = undefined
        lobby(r)
      } else if (msg.type === 'input' && msg.data && r.game && r.game.phase !== 'over') {
        p.last = Date.now()
        const next = filterInput(msg.data)
        const prev = p.pending.at(-1)
        if (
          prev &&
          !prev.dash &&
          !prev.clear &&
          !prev.press.length &&
          prev.light === next.light &&
          prev.heavy === next.heavy
        )
          p.pending.pop()
        if (p.pending.length < 8) p.pending.push(next)
      }
    })
  })
  let last = performance.now()
  const loop = setInterval(() => {
    const now = performance.now()
    last = Math.max(last, now - 100)
    while (now - last >= 1000 / 60) {
      last += 1000 / 60
      for (const r of rooms.values()) tick(r)
    }
  }, 8)
  const replenish = setInterval(() => {
    for (const p of peers) p.budget = 180
  }, 1000)
  const heart = setInterval(() => {
    for (const p of peers) {
      if (!p.alive || (!p.room && Date.now() - p.last > 15000)) {
        p.socket.terminate()
        continue
      }
      p.alive = false
      p.socket.ping()
    }
  }, 15000)
  server.on('close', () => {
    clearInterval(loop)
    clearInterval(heart)
    clearInterval(replenish)
    wss.close()
  })
  return wss
}
