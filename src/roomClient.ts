import type { Game, Input, Player } from './model.ts'
import { REJOIN_MS, createStateDecoder, send, type ClientMessage, type ServerMessage } from './protocol.ts'
import type { Seat } from './seat.ts'
import type { Choice } from './systems/venues.ts'

type Join = Extract<ClientMessage, { type: 'join' }>
type Hooks = {
  message: (message: ServerMessage) => void
  retrying: () => void
  lost: (reason: string) => void
}

const RETRY_MS = 450
const STALL_MS = 3000
const CHECK_MS = 500
// A gap this long between checks or updates means the page itself froze.
const FROZEN_MS = 1000

// Room updates carry only new paint and damage. Keep both across updates on
// one floor and start clean on the next, whatever carried the party there.
export function advance(game: Game, update: Game): Game {
  const same = game.layout === update.layout
  const damage = same ? Object.assign(game.damage, update.damage) : update.damage
  const paint = same ? game.paint : []
  paint.push(...update.paint)
  if (paint.length > 600) paint.splice(0, paint.length - 600)
  return { ...update, paint, damage }
}

// Compare at movement wire precision. Tiny camera shifts also move a stationary
// pointer in world space, even when the player hasn't changed their aim.
const move = (v: number) => Math.round(v * 127)
export class InputStream {
  private last?: Input
  private sentAt = 0

  sample(input: Input, now: number) {
    const last = this.last
    const elapsed = now - this.sentAt
    if (
      last &&
      elapsed < 150 &&
      !input.press.length &&
      !input.dash &&
      !input.clear &&
      input.light === last.light &&
      input.heavy === last.heavy
    ) {
      const moving = move(input.mx) !== move(last.mx) || move(input.mz) !== move(last.mz)
      const aiming =
        Math.abs(input.ax - last.ax) > 0.001 ||
        Math.abs(input.az - last.az) > 0.001 ||
        !!input.mouse !== !!last.mouse ||
        Math.abs((input.aimDistance ?? -1) - (last.aimDistance ?? -1)) > 0.01
      // Send movement at up to the simulation rate and aim-only updates at
      // 30 Hz. Trigger changes always carry the exact current aim immediately.
      if (moving ? elapsed < 16 : !aiming || elapsed < 32) return false
    }
    this.sentAt = now
    this.last = input
    return true
  }
}

// A match can outlive several sockets. Each attempt gets a fresh decoder,
// and only a new initial state (not the lobby reply) completes a resume.
export class RoomClient {
  private url: string
  private join: Join
  private hooks: Hooks
  private ws?: WebSocket
  private timer?: ReturnType<typeof setTimeout>
  private deadline = 0
  private playing = false
  private inputs = new InputStream()
  private unackedSince = 0

  // With a seat, a fresh page resumes the way a dropped connection does.
  constructor(url: string, join: Join, hooks: Hooks, seat?: Seat) {
    this.url = url
    this.join = seat ? { ...join, code: seat.code, token: seat.token } : join
    this.hooks = hooks
    if (seat) {
      this.playing = seat.match
      this.deadline = seat.until
    }
    this.open()
  }

  private open() {
    const ws = (this.ws = new WebSocket(this.url))
    ws.binaryType = 'arraybuffer'
    const decoder = createStateDecoder()
    const started = Date.now()
    let joined = false
    let self = ''
    let lastState = started
    let checked = started
    let deferred = false
    let lastAck = 0
    const dropped = (reason: string) => {
      if (this.ws !== ws) return
      this.ws = undefined
      clearTimeout(this.timer)
      // Don't wait for TCP to time out, or signal an intentional forfeit.
      if (ws.readyState < WebSocket.CLOSING) ws.close(4000)
      if (!this.join.token) return this.hooks.lost(reason)
      if (!this.deadline) {
        this.deadline = this.held()
        this.hooks.retrying()
      }
      if (Date.now() + RETRY_MS >= this.deadline) return this.hooks.lost('Connection lost')
      this.timer = setTimeout(() => this.open(), RETRY_MS)
    }
    const check = () => {
      const now = Date.now()
      // Building a floor can freeze a slow device for seconds. This timer
      // then runs ahead of the updates that queued up meanwhile. Let them in
      // before judging the connection, once, since hidden tabs are always late.
      deferred = !deferred && now - checked > CHECK_MS + FROZEN_MS
      checked = now
      if (deferred && !(this.deadline && now >= this.deadline)) {
        this.timer = setTimeout(check, CHECK_MS)
        return
      }
      const expired = this.deadline && (now >= this.deadline || now - started >= 3500)
      if (expired || (!joined && now - started >= 9000)) return dropped('Connection timed out')
      if (this.playing && !this.deadline && now - lastState >= STALL_MS) return dropped('Connection stalled')
      this.timer = setTimeout(check, CHECK_MS)
    }
    check()
    ws.onopen = () => {
      if (this.ws === ws) send(ws, this.join)
    }
    ws.onclose = () => dropped('Connection lost')
    ws.onmessage = (event) => {
      if (this.ws !== ws) return
      let msg: ServerMessage
      try {
        msg = decoder.decode(event.data)
      } catch {
        return dropped('Could not read room update')
      }
      if (msg.type === 'error' && this.deadline && !joined) return this.hooks.lost(msg.reason)
      if (msg.type === 'lobby') {
        self = msg.self
        this.join = { ...this.join, token: msg.token, code: msg.data.code, mode: msg.data.mode }
        joined = true
        if (!msg.resuming) {
          this.playing = false
          this.deadline = 0
        }
      } else if (msg.type === 'state') {
        if (!msg.ack[self]) return dropped('Missing player acknowledgement')
        if (msg.first) {
          this.inputs = new InputStream()
          this.deadline = 0
        }
        this.playing = msg.data.phase !== 'over'
        if (!this.playing) this.join.token = undefined
        const now = Date.now()
        // Inputs sent before a freeze are acknowledged behind older updates.
        if (this.unackedSince && now - lastState > FROZEN_MS) this.unackedSince = now
        lastState = now
        const ack = msg.ack[self].seq
        if (msg.first || ack !== lastAck) this.unackedSince = 0
        lastAck = ack
        if (
          this.playing &&
          this.unackedSince &&
          lastState - this.unackedSince >= STALL_MS &&
          !document.hidden
        )
          return dropped('Inputs stalled')
      }
      this.hooks.message(msg)
    }
  }
  // When the room would give this seat away if the connection ended now.
  private held() {
    return Date.now() + (this.playing ? REJOIN_MS.match : REJOIN_MS.lobby) - 500
  }
  seat(): Seat | undefined {
    const { code, token, mode } = this.join
    if (!code || !token) return
    return { code, token, mode, match: this.playing, until: this.deadline || this.held() }
  }
  send(type: 'start' | 'lobby') {
    if (this.ws?.readyState === WebSocket.OPEN) send(this.ws, { type })
  }
  // The host's stage for the rounds to come.
  stage(pick: Choice) {
    if (this.ws?.readyState === WebSocket.OPEN) send(this.ws, { type: 'stage', pick })
  }
  // The next match, or a new connection, starts from the latest look.
  dress(player: Player, ready: boolean) {
    this.join = { ...this.join, player }
    if (this.ws?.readyState === WebSocket.OPEN) send(this.ws, { type: 'dress', player, ready })
  }
  input(data: Input, seq: number, now: number) {
    if (!this.playing || this.deadline || this.ws?.readyState !== WebSocket.OPEN) return
    if (this.inputs.sample(data, now)) {
      this.unackedSince ||= Date.now()
      send(this.ws, { type: 'input', data, seq })
    }
  }
  close() {
    clearTimeout(this.timer)
    this.ws?.close(1000)
    this.ws = undefined
  }
}
