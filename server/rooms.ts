import { assign, contested, CREWS } from '../src/crews.ts'
import { ecs } from '../src/ecs/world.ts'
import type { Server as HTTPServer } from 'node:http'
import { randomInt, randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket, type RawData } from 'ws'
import { createGame, standoff, step } from '../src/sim.ts'
import { isChoice, Tour } from '../src/systems/venues.ts'
import { ACCESSORIES, AVATARS, FACES, GEAR, KIT, SKINS } from '../src/wardrobe.ts'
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
  ROOM_PROTOCOL,
  REJOIN_MS,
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
  ready?: boolean
  room?: Room
  alive: boolean
  input: Input
  token: string
  expires?: number
  resuming?: boolean
  blockedSince?: number
  ack: { seq: number; held: number }
  pending: { input: Input; seq: number }[]
  last: number
  budget: number
}
type Room = {
  code: string
  mode: RoomMode
  difficulty: Difficulty
  // Versus goes from stage to stage for as long as the room is open.
  tour?: Tour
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
// Client fields are untrusted JSON. Keep only looks that exist.
// Two people may pick one name. The later one gets a number after it.
function unique(name: string, taken: string[]) {
  let free = name
  for (let n = 2; taken.includes(free); n++) free = name.slice(0, 12).trimEnd() + ' ' + n
  return free
}
function fighter(wanted: Player, id: string, name: string): Player {
  const option = (n: number | undefined, count: number) =>
    n && Number.isInteger(n) && n > 0 && n < count ? n : 0
  const { role } = wanted
  return {
    id,
    name,
    role: role === 'warrior' || role === 'ranger' ? role : 'mage',
    skin: option(wanted.skin, SKINS.length),
    face: option(wanted.face, FACES.length),
    avatar: option(wanted.avatar, AVATARS.length),
    gear: option(wanted.gear, GEAR.length),
    accessory: option(wanted.accessory, ACCESSORIES.length),
    weapon: option(wanted.weapon, KIT.weapon),
    tint: option(wanted.tint, KIT.tint),
    finish: option(wanted.finish, KIT.finish),
    charm: option(wanted.charm, KIT.charm),
    ...(option(wanted.crew, CREWS) || wanted.crew === 0 ? { crew: wanted.crew } : {}),
  }
}
function send(peer: Peer, message: ServerMessage) {
  if (peer.expires || peer.socket.readyState !== WebSocket.OPEN) return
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
    ready: room.peers.filter((p) => p.ready).map((p) => p.player.id),
    ...(room.tour && { pick: room.tour.pick }),
  }
  for (const p of recipients)
    send(p, { type: 'lobby', data, self: p.player.id, token: p.token, resuming: !!room.game })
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
  if (room.peers.every((p) => p.expires)) {
    room.events.length = 0
    return
  }
  let start = g.paint.length
  while (start && g.paint[start - 1].id > room.lastPaint) start--
  const paint = g.paint.slice(start)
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
  let resume: Uint8Array | undefined
  for (const p of room.peers) {
    if (p.expires || p.socket.readyState !== WebSocket.OPEN) continue
    // Deltas cannot be dropped individually. Bound both lag and memory,
    // then let just the blocked peer resume from a fresh keyframe.
    const queued = p.socket.bufferedAmount
    if (queued) p.blockedSince ??= Date.now()
    else p.blockedSince = undefined
    if (queued > 512 * 1024 || (p.blockedSince && Date.now() - p.blockedSince > 2500)) {
      p.socket.terminate()
    } else if (p.resuming) {
      // Both keyframes must have identical IDs (including event owners),
      // clocks and entities. Only the returning clients need old terrain.
      resume ??= encodeState({ ...message, first: true, data: { ...g, events: room.events } })
      p.socket.send(resume)
      p.resuming = false
    } else p.socket.send(payload)
  }
  room.events.length = 0
}
const neutral = idle()
function stopInput(game: Game, p: Peer) {
  p.pending.length = 0
  p.input = neutral
  // Cancel the charge on a lost input stream. Keep queued runes.
  const actor = ecs(game).fighter(p.player.id)
  if (actor) {
    actor.attack = null
    actor.charge = 0
    actor.tap = actor.dashRequest = actor.buffered = undefined
  }
}
function tick(room: Room) {
  const g = room.game
  if (!g || g.phase === 'over') return
  const inputs: Record<string, Input> = {}
  const now = Date.now()
  for (const p of room.peers) {
    const next = p.pending.shift()
    if (next) {
      p.ack.seq = next.seq
      p.ack.held = 0
      p.input = next.input
    } else {
      p.ack.held++
      if (p.input !== neutral && now - p.last > 500) stopInput(g, p)
      else if (p.input.dash || p.input.clear || p.input.press.length)
        p.input = { ...p.input, press: [], dash: false, clear: false }
    }
    inputs[p.player.id] = p.input
  }
  const floor = g.layout
  step(g, inputs, 1 / 60)
  // Events wait up to three ticks for a broadcast. Those from the floor just
  // left would play at their old positions, and name its blocks, on the new one.
  if (g.layout !== floor) room.events.length = 0
  room.events.push(...g.events)
  if (++room.frame % 3 === 0 || room.game?.phase === 'over') snapshot(room)
}

// `begun` sees each match as it starts, for tools that need it further along.
export function serveRooms(server: HTTPServer, begun?: (game: Game) => void) {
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
      r.game.hitStop = undefined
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
      // Skip small deltas and avoid a compression dictionary per peer.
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
      input: neutral,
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
      if (code !== 1000 && r.game?.phase !== 'over') {
        // Keep a lobby seat briefly across a network switch. Explicit
        // departures still transfer host immediately.
        p.expires = Date.now() + (r.game ? REJOIN_MS.match : REJOIN_MS.lobby)
        if (r.game) stopInput(r.game, p)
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
        receive(msg, isBinary)
      } catch (e) {
        console.error('Dropped a client after a failed message', e)
        socket.terminate()
      }
    })
    function receive(msg: ClientMessage, isBinary: boolean) {
      if (msg.type === 'join' && !p.room && typeof msg.player?.name === 'string') {
        if (msg.protocol !== ROOM_PROTOCOL) return error('Game updated. Refresh to play online.')
        // Client fields are untrusted JSON. Only a string can name a room.
        let code = typeof msg.code === 'string' ? msg.code.trim().slice(0, 16).toUpperCase() : ''
        let room = rooms.get(code)
        if (msg.token !== undefined) {
          const old = room?.peers.find((q) => q.token === msg.token)
          if (!room || !old || (old.expires && old.expires <= Date.now())) return error('Reconnect expired')
          // The browser may detect a stall before the old TCP socket closes.
          if (room.game && room.game.phase !== 'over') stopInput(room.game, old)
          old.room = undefined
          old.socket.terminate()
          p.room = room
          p.player = old.player
          p.token = old.token
          p.ready = old.ready
          room.peers[room.peers.indexOf(old)] = p
          lobby(room, [p])
          if (!room.game) return
          if (room.game.phase === 'over') {
            send(p, {
              type: 'state',
              first: true,
              ack: acknowledgements(room),
              data: { ...room.game, events: [] },
            })
          } else {
            p.resuming = true
            room.encoder.reset()
          }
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
          if (room.mode === 'pvp') room.tour = new Tour(randomInt(1, 0x7fffffff))
          rooms.set(code, room)
          wake()
        }
        if (!room) return error('Room not found')
        if (room.game) return error('Match already in progress')
        if (room.peers.length >= 4) return error('Room full')
        const taken = room.peers.map((q) => q.player.name)
        p.player = fighter(msg.player, p.player.id, unique(cleanName(msg.player.name), taken))
        // Everybody walks in with a color of their own, and can change it.
        delete p.player.crew
        if (room.mode === 'pvp') p.player.crew = assign([...room.peers.map((q) => q.player), p.player]).at(-1)
        p.room = room
        room.peers.push(p)
        lobby(room)
        return
      }
      const r = p.room
      if (!r) return
      if (msg.type === 'start' && r.peers[0] === p && !r.game) {
        if (r.peers.some((q) => q.expires)) return error('Waiting for a player to reconnect')
        if (r.mode === 'pvp' && r.peers.length < 2) return error('Waiting for a rival')
        if (r.mode === 'pvp' && !contested(r.peers.map((q) => q.player)))
          return error('Somebody pick another color')
        r.frame = 0
        for (const q of r.peers) {
          q.ack = { seq: 0, held: 0 }
          q.input = neutral
          q.resuming = false
          q.pending = []
        }
        r.game = createGame(
          r.mode,
          r.peers.map((q) => q.player),
          randomInt(1, 0x7fffffff),
          r.difficulty,
          r.tour?.stage,
        )
        if (r.mode === 'pvp') standoff(r.game)
        begun?.(r.game)
        r.events.push(...r.game.events)
        snapshot(r, true)
      } else if (msg.type === 'dress' && !r.game && msg.player && typeof msg.player === 'object') {
        const { crew } = p.player
        p.player = fighter(msg.player, p.player.id, p.player.name)
        if (r.mode === 'pvp') p.player.crew ??= crew
        else delete p.player.crew
        p.ready = !!msg.ready
        lobby(r)
      } else if (msg.type === 'stage' && r.tour && r.peers[0] === p && !r.game) {
        if (!isChoice(msg.pick)) return
        r.tour.choose(msg.pick)
        lobby(r)
      } else if (msg.type === 'lobby' && (!r.game || r.game.phase === 'over')) {
        // Everybody may press their way back. The first of them moves the room on.
        if (r.game) {
          r.tour?.move()
          r.peers = r.peers.filter((q) => !q.expires)
          for (const q of r.peers) q.ready = false
        }
        r.game = undefined
        r.encoder.reset()
        lobby(r)
      } else if (msg.type === 'input' && msg.data && r.game && r.game.phase !== 'over') {
        // A duplicate must not replay a discrete press or revive a released
        // trigger. A new socket and a new round both start at sequence zero.
        const seq = msg.seq && Number.isSafeInteger(msg.seq) && msg.seq > 0 ? msg.seq : 0
        const tail = p.pending.at(-1)
        if (seq && seq <= (tail?.seq ?? p.ack.seq)) return
        p.last = Date.now()
        const next = isBinary ? msg.data : filterInput(msg.data)
        const prev = tail?.input
        if (
          prev &&
          !prev.dash &&
          !prev.clear &&
          !prev.press.length &&
          prev.light === next.light &&
          prev.heavy === next.heavy
        )
          p.pending.pop()
        if (p.pending.length < 8) p.pending.push({ input: next, seq })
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
    // Whatever went wrong may be the stage, so don't go straight back to it.
    r.tour?.move()
    try {
      r.peers = r.peers.filter((q) => !q.expires)
      for (const q of r.peers) send(q, { type: 'error', reason: 'Match ended by a server error' })
      if (r.peers.length) lobby(r)
      else rooms.delete(r.code)
    } catch {
      for (const q of r.peers) q.socket.terminate()
    }
  }
  let last = 0
  let loop: ReturnType<typeof setInterval> | undefined
  // Ticking an empty server would keep a processor busy all month.
  function wake() {
    if (loop) return
    last = performance.now()
    loop = setInterval(beat, 8)
  }
  function beat() {
    if (!rooms.size) {
      clearInterval(loop)
      loop = undefined
      return
    }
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
  }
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
