import { roach } from './enemies.ts'
import {
  roachSide,
  type Roach,
  type Game,
  type Input,
  type Mode,
  type Player,
  type Difficulty,
} from './model.ts'

export const ROOM_KEYS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export type RoomMode = Exclude<Mode, 'training'>
export type Lobby = { code: string; mode: RoomMode; difficulty: Difficulty; host: string; players: Player[] }
export type ClientMessage =
  | { type: 'join'; mode: RoomMode; difficulty?: Difficulty; player: Player; code?: string; token?: string }
  | { type: 'input'; data: Input; seq?: number }
  | { type: 'start' | 'lobby' }
export type ServerMessage =
  | { type: 'lobby'; data: Lobby; self: string; token: string }
  | { type: 'state'; data: Game; first: boolean; ack: Record<string, { seq: number; held: number }> }
  | { type: 'error'; reason: string }
export function cleanName(name: string) {
  return (
    name
      .replace(/[^\p{L}\p{N} _.-]/gu, '')
      .trim()
      .slice(0, 14) || 'Rookie'
  )
}
export function send(socket: Pick<WebSocket, 'send'>, message: ClientMessage) {
  socket.send(JSON.stringify(message))
}

// Render-only snapshots. At 20 Hz a full actor record per fleck would
// dominate room traffic. Use 12 bytes per bug before base64. Position
// precision is below a screen pixel, and nonzero HP always stays alive.
// Authority retains full precision, timers, and damage attribution.
const stride = 12
const byte = (x: number) => Math.min(127, Math.max(-128, Math.round(x)))
function pack(swarm: readonly Roach[]) {
  if (!swarm.length) return ''
  const bytes = new Uint8Array(swarm.length * stride)
  const view = new DataView(bytes.buffer)
  let i = 0
  for (const a of swarm) {
    view.setUint32(i, Number(a.id.slice(4)))
    view.setInt16(i + 4, Math.round(a.x * 1024))
    view.setInt16(i + 6, Math.round(a.z * 1024))
    view.setInt8(i + 8, byte(a.y * 64))
    view.setInt8(i + 9, byte(a.vx * 10))
    view.setInt8(i + 10, byte(a.vz * 10))
    const hp = a.hp > 0 ? Math.max(1, Math.round((a.hp / roach.hp) * 3)) : 0
    bytes[i + 11] =
      hp |
      (a.stun ? 4 : 0) |
      (a.fieldHeat ? 8 : 0) |
      (a.rush ? 16 : 0) |
      (a.slow ? 32 : 0) |
      (a.burn ? 64 : 0) |
      (a.root ? 128 : 0)
    i += stride
  }
  return btoa(String.fromCharCode(...bytes))
}

function unpack(packed: string): Roach[] {
  if (!packed) return []
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  const bugs: Roach[] = []
  for (let i = 0; i < bytes.length; i += stride) {
    const id = view.getUint32(i)
    const vx = view.getInt8(i + 9) / 10,
      vz = view.getInt8(i + 10) / 10
    const speed = Math.sqrt(vx * vx + vz * vz) || 1
    const flags = bytes[i + 11]
    bugs.push({
      kind: 'roach',
      scale: roach.scale,
      id: 'mob-' + id,
      x: view.getInt16(i + 4) / 1024,
      z: view.getInt16(i + 6) / 1024,
      y: view.getInt8(i + 8) / 64,
      vx,
      vy: 0,
      vz,
      dx: vx / speed,
      dz: vz / speed,
      hp: ((flags & 3) / 3) * roach.hp,
      maxHp: roach.hp,
      side: roachSide(id),
      stun: flags & 4 ? 1 : 0,
      fieldHeat: flags & 8 ? 1 : undefined,
      rush: flags & 16 ? 1 : undefined,
      slow: flags & 32 ? 1 : 0,
      burn: flags & 64 ? 1 : 0,
      root: flags & 128 ? 1 : 0,
      burnBy: '',
      invuln: 0,
      dash: 0,
    })
  }
  return bugs
}

type State = Extract<ServerMessage, { type: 'state' }>
type WireState = Omit<State, 'data'> & { data: Omit<Game, 'swarm'> & { swarm: string } }
export function encodeState(message: State) {
  const { data } = message
  const wire: WireState = { ...message, data: { ...data, swarm: pack(data.swarm) } }
  return JSON.stringify(wire, (_key, v) =>
    typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v,
  )
}
export function decodeMessage(payload: string): ServerMessage {
  const msg: WireState | Exclude<ServerMessage, State> = JSON.parse(payload)
  if (msg.type !== 'state') return msg
  return { ...msg, data: { ...msg.data, swarm: unpack(msg.data.swarm) } }
}
