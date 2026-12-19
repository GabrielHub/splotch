import { ecs } from '../src/ecs/world.ts'
import type { Server as HTTPServer } from 'node:http'
import { randomInt, randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket, type RawData } from 'ws'
import { createGame, step } from '../src/sim.ts'
import { ACCESSORIES, AVATARS, FACES, GEAR, SKINS } from '../src/wardrobe.ts'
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
  createStateEncoder,
  decodeClientInput,
  encodeState,
  cleanName,
  type ClientMessage,
  type ServerMessage,
  type RoomMode,
  type StateEncoder,
} from '../src/protocol.ts'

type Peer = {
  socket: WebSocket
  player: Player
  room?: Room
  alive: boolean
  input: Input
  token: string
  expires?: number
  ack: { seq: number; held: number }
  pending: { input: Input; seq: number }[]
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
  layout?: number
  damage: Game['damage']
  frame: number
  encoder: StateEncoder
}
function toUint8Array(data: RawData): Uint8Array | null {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (Array.isArray(data)) return Buffer.concat(data)
  return null
}
const axis = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0)
function filterInput(data: Input): Input {
  return {
    mouse: !!data.mouse,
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
  if (peer.expires) return
  // Keep private reconnect tokens in lobby messages out of compressed frames.
  if (message.type === 'state') peer.socket.send(encodeState(message))
  else peer.socket.send(JSON.stringify(message), { compress: false })
}
function lobby(room: Room, recipients = room.peers) {
  const data = {
    code: room.code,
    mode: room.mode,
    difficulty: room.difficulty,
    host: room.peers[0].player.id,
    players: room.peers.map((p) => p.player),
  }
  for (const p of recipients) send(p, { type: 'lobby', data, self: p.player.id, token: p.token })
}
function acknowledgements(room: Room) {
  return Object.fromEntries(room.peers.map((p) => [p.player.id, p.ack]))
}
function snapshot(room: Room, first = false) {
  const g = room.game!
  if (first || room.layout !== g.layout) {
    room.layout = g.layout
    room.damage = {}
    room.lastPaint = -1
    room.encoder.reset()
  }
  const paint = g.paint.filter((p) => p.id > room.lastPaint)
  if (paint.length) room.lastPaint = paint.at(-1)!.id
  const damage: Game['damage'] = {}
  for (const k in g.damage)
    if (g.damage[k] !== room.damage[k]) {
      damage[k] = room.damage[k] = g.damage[k]
    }
  const message: ServerMessage = {
    type: 'state',
    first,
    ack: acknowledgements(room),
    data: { ...g, paint, damage, events: room.events },
  }
  if (g.phase === 'over') room.encoder.reset()
  const payload = room.encoder.encode(message)
  for (const p of room.peers) {
    if (p.expires) continue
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
    const next = p.pending.shift()
    if (next) p.ack = { seq: next.seq, held: 0 }
    else p.ack.held++
    p.input =
      next?.input ??
      (Date.now() - p.last > 500 ? idle() : { ...p.input, press: [], dash: false, clear: false })
    inputs[p.player.id] = p.input
  }
  step(g, inputs, 1 / 60)
  room.events.push(...g.events)
  if (++room.frame % 3 === 0 || room.game?.phase === 'over') snapshot(room)
}

export function serveRooms(server: HTTPServer) {
  const rooms = new Map<string, Room>()
  function removePeer(r: Room, p: Peer) {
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
    const world = ecs(r.game)
    const actor = world.fighter(p.player.id)
    if (actor) world.remove([actor])
    if (r.mode === 'pvp' && r.peers.length === 1) {
      r.game.phase = 'over'
      r.game.winner = r.peers[0].player.id
      snapshot(r)
    }
  }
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
      token: randomUUID(),
      ack: { seq: 0, held: 0 },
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
    socket.on('close', (code) => {
      peers.delete(p)
      const r = p.room
      if (!r) return
      if (code !== 1000 && r.game && r.game.phase !== 'over') {
        p.expires = Date.now() + 15000
        p.pending = []
        p.input = { ...idle(), clear: true }
        const actor = ecs(r.game).fighter(p.player.id)
        if (actor) {
          actor.attack = null
          actor.charge = 0
          actor.tap = actor.dashRequest = undefined
        }
      } else {
        try {
          removePeer(r, p)
        } catch (e) {
          abandon(r, e)
        }
      }
    })
    const error = (reason: string) => send(p, { type: 'error', reason })
    socket.on('message', (bytes, isBinary) => {
      if (--p.budget < 0) {
        socket.close(1008)
        return
      }
      let msg: ClientMessage | null
      if (isBinary) {
        const raw = toUint8Array(bytes)
        msg = raw ? decodeClientInput(raw) : null
      } else {
        try {
          msg = JSON.parse(bytes.toString())
        } catch {
          return
        }
      }
      if (!msg || typeof msg !== 'object') return
      // A message that slips past validation costs its sender the connection,
      // never the process and everyone else's match.
      try {
        receive(msg)
      } catch (e) {
        console.error('Dropped a client after a failed message', e)
        socket.terminate()
      }
    })
    function receive(msg: ClientMessage) {
      if (msg.type === 'join' && !p.room && typeof msg.player?.name === 'string') {
        // Client fields are untrusted JSON. Only a string can name a room.
        let code = typeof msg.code === 'string' ? msg.code.trim().slice(0, 16).toUpperCase() : ''
        let room = rooms.get(code)
        if (msg.token !== undefined) {
          const old = room?.peers.find((q) => q.token === msg.token)
          if (!room?.game || !old) return error('Reconnect expired')
          old.room = undefined
          old.socket.terminate()
          p.room = room
          p.player = old.player
          p.token = old.token
          room.peers[room.peers.indexOf(old)] = p
          lobby(room, [p])
          send(p, {
            type: 'state',
            first: true,
            ack: acknowledgements(room),
            data: { ...room.game, events: [] },
          })
          // Emit a shared keyframe on the next tick so the reconnected peer
          // and existing peers stay on the exact same delta baseline.
          room.encoder.reset()
          return
        }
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
            encoder: createStateEncoder(),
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
          avatar: option(avatar, AVATARS.length),
          gear: option(gear, GEAR.length),
          accessory: option(accessory, ACCESSORIES.length),
          role: role === 'warrior' || role === 'ranger' ? role : 'mage',
          face: option(face, FACES.length),
          skin: option(skin, SKINS.length),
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
        for (const q of r.peers) {
          q.ack = { seq: 0, held: 0 }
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
        r.peers = r.peers.filter((q) => !q.expires)
        r.game = undefined
        r.encoder.reset()
        lobby(r)
      } else if (msg.type === 'input' && msg.data && r.game && r.game.phase !== 'over') {
        p.last = Date.now()
        const next = filterInput(msg.data)
        const prev = p.pending.at(-1)?.input
        if (
          prev &&
          !prev.dash &&
          !prev.clear &&
          !prev.press.length &&
          prev.light === next.light &&
          prev.heavy === next.heavy
        )
          p.pending.pop()
        if (p.pending.length < 8)
          p.pending.push({ input: next, seq: Number.isSafeInteger(msg.seq) ? msg.seq! : 0 })
      }
    }
  })
  // A room that fails mid-match returns its players to the lobby. Its game
  // state is discarded, and the other rooms keep playing.
  function abandon(r: Room, e: unknown) {
    console.error('Ended match in room ' + r.code + ' after a server error', e)
    r.game = undefined
    r.events.length = 0
    r.encoder.reset()
    try {
      r.peers = r.peers.filter((q) => !q.expires)
      for (const q of r.peers) send(q, { type: 'error', reason: 'Match ended by a server error' })
      if (r.peers.length) lobby(r)
      else rooms.delete(r.code)
    } catch {
      for (const q of r.peers) q.socket.terminate()
    }
  }
  let last = performance.now()
  const loop = setInterval(() => {
    const now = performance.now()
    last = Math.max(last, now - 100)
    while (now - last >= 1000 / 60) {
      last += 1000 / 60
      for (const r of rooms.values()) {
        try {
          for (const p of r.peers) if (p.expires && Date.now() >= p.expires) removePeer(r, p)
          tick(r)
        } catch (e) {
          abandon(r, e)
        }
      }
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
