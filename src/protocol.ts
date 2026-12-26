import { enemies, roach, type EnemyKind } from './enemies.ts'
import {
  ELEMENTS,
  FINISHERS,
  GIMMICKS,
  GIMMICK_FIELDS,
  RECIPES,
  SWARM_LIMIT,
  blank,
  roachSide,
  type Actor,
  type Wire,
  type Difficulty,
  type Element,
  type EventKind,
  type Field,
  type Game,
  type GameEvent,
  type Hazard,
  type HazardKind,
  type Input,
  type Kind,
  type Mode,
  type Paint,
  type Player,
  type Point,
  type Projectile,
  type Reaction,
  type Reagent,
  type Roach,
  type Role,
  type Spell,
} from './model.ts'
import { CARD_IDS, type CardId } from './systems/cards.ts'
import type { Draft, Station } from './systems/chests.ts'
import { PLACES, type Place } from './systems/tower.ts'
import type { Choice } from './systems/venues.ts'
import { afloat, ashore, offsets, rolled, type Shift } from './pages.ts'

export const ROOM_KEYS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
// A tab left open across a deploy must reload before reading new delta rules.
export const ROOM_PROTOCOL = 26
export const REJOIN_MS = { lobby: 5000, match: 15000 }
export type RoomMode = Exclude<Mode, 'training'>
export type Lobby = {
  code: string
  mode: RoomMode
  difficulty: Difficulty
  host: string
  players: Player[]
  ready: string[]
  // Versus only. What the host asked for. Where the shuffle goes next stays a surprise.
  pick?: Choice
}
export type ClientMessage =
  | {
      type: 'join'
      mode: RoomMode
      difficulty?: Difficulty
      player: Player
      code?: string
      token?: string
      protocol?: number
    }
  | { type: 'input'; data: Input; seq?: number }
  // What a player waiting in the lobby wears now, and whether they are done.
  | { type: 'dress'; player: Player; ready: boolean }
  // The host picks a stage for Versus, or leaves it to the shuffle.
  | { type: 'stage'; pick: Choice }
  | { type: 'start' | 'lobby' }
export type ServerMessage =
  | { type: 'lobby'; data: Lobby; self: string; token: string; resuming?: boolean }
  | { type: 'state'; data: Game; first: boolean; ack: Record<string, { seq: number; held: number }> }
  | { type: 'error'; reason: string }
type StateMessage = Extract<ServerMessage, { type: 'state' }>
type AckMap = StateMessage['ack']
type InputMessage = Extract<ClientMessage, { type: 'input' }>

export function cleanName(name: string) {
  return (
    name
      .replace(/[^\p{L}\p{N} _.-]/gu, '')
      .trim()
      .slice(0, 14) || 'Rookie'
  )
}

// Wire frame magic tags. None starts with '{' (0x7b), so binary frames and
// JSON control messages are unambiguous on both browser and Node sockets.
const MAGIC_STATE_FULL = 0x01
const MAGIC_STATE_DELTA = 0x02
const MAGIC_CLIENT_INPUT = 0x10
const MAGIC_CLIENT_ANGLE = 0x11
const ACK_EXTENDED = 0x80
const ACK_HELD = 0x81

const ID_EMPTY = 0
const ID_MAX_TABLE = 252
const ID_INLINE = 253
const ID_MOB = 254

const POS_SCALE = 512
const VEL_SCALE = 128
// The furthest a field can move between packets and travel as two bytes.
const NUDGE = 127
const RAD_SCALE = 512
const HP_SCALE = 64
const TIMER_SCALE = 64
const VAL_SCALE = 16
const ARMOR_SCALE = 16
const ROACH_Y_SCALE = 64
const ROACH_V_SCALE = 10
const ANGLE_SCALE = 32767 / Math.PI
const NOMINAL_DT = 0.05

const MODES: readonly Mode[] = ['horde', 'pvp', 'training']
const DIFFS: readonly Difficulty[] = ['easy', 'normal', 'hard']
const PHASES: readonly Game['phase'][] = ['playing', 'break', 'over', 'intro', 'draft', 'ascend']
const ROLES: readonly Role[] = ['mage', 'ranger', 'warrior']
// Append only. Each actor sends its kind as a whole byte.
const KINDS = [
  'player',
  'grunt',
  'brute',
  'gunner',
  'pouncer',
  'arcwing',
  'sower',
  'monolith',
  'wick',
  'binder',
  'shellac',
  'thicket',
  'pod',
  'undertow',
  'coil',
  'hellbox',
  'maker',
  'tidehand',
  'emberhand',
  'sparkhand',
  'roothand',
  'drip',
  'misprint',
  'hush',
  'tidenote',
  'embernote',
  'sparknote',
  'rootnote',
  'kingpin',
  'pin',
  'inkball',
  'piggy',
  'magpie',
  'gutter',
  'bellows',
  'verdict',
  'pan',
  'dollop',
  'tideslime',
  'emberslime',
  'sparkslime',
  'rootslime',
  'lampblack',
  'moth',
] as const satisfies readonly Kind[]
const HAZARDS: readonly HazardKind[] = [
  'meteor',
  'bolt',
  'quake',
  'vortex',
  'bloom',
  'frost',
  'nova',
  'work',
  'echo',
  'cask',
  'press',
  'wash',
  'rub',
  'coin',
]
const FIELD_KINDS: readonly Field['kind'][] = ['water', 'fire', 'heal', 'growth', 'storm', 'steam']
const EVENT_KINDS: readonly EventKind[] = [
  'cast',
  'impact',
  'hit',
  'death',
  'break',
  'dash',
  'chain',
  'spawn',
  'heal',
  'wave',
  'beam',
  'reaction',
  'dud',
  'crack',
  // Index 15 and up spill into a second byte.
  'rake',
  'fury',
  'bloom',
  'lash',
  'shed',
  'erupt',
  'stamp',
  'quench',
  'slam',
  'pin',
  'wash',
  'draft',
  'ring',
  'chord',
  'voice',
  'bowl',
  'strike',
  'press',
  'sweep',
  'tumble',
  'shift',
  'tint',
  'mint',
  'coin',
  'broke',
  'snort',
  'sneeze',
  'jackpot',
  'plunge',
  'clamp',
  'snap',
  'rift',
  'pop',
  'spines',
  'thud',
  'recall',
  'weigh',
  'poise',
  'cleave',
  'doom',
  'bite',
  'shard',
  'swallow',
  'splat',
  'spit',
  'gulp',
  'kindle',
  'snuff',
  'lunge',
  'flare',
]
const REAGENTS: readonly Reagent[] = ['water', 'fire', 'spark', 'growth']
const REACTIONS = Object.keys(FINISHERS) as Reaction[]
const SPELLS = Object.keys(RECIPES) as Spell[]
const SPELL_IDX = new Map<Spell, number>(SPELLS.map((s, i) => [s, i]))
const KIND_IDX = new Map<Kind, number>(KINDS.map((k, i) => [k, i]))
const ROLE_IDX = new Map<Role, number>(ROLES.map((r, i) => [r, i]))
const HAZARD_IDX = new Map<HazardKind, number>(HAZARDS.map((h, i) => [h, i]))
const FIELD_IDX = new Map<Field['kind'], number>(FIELD_KINDS.map((k, i) => [k, i]))
const EVENT_IDX = new Map<EventKind, number>(EVENT_KINDS.map((k, i) => [k, i]))
const ELEM_IDX: Record<Element, number> = { x: 0, b: 1, y: 2, a: 3 }

const utf8Enc = new TextEncoder()
const utf8Dec = new TextDecoder()

const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : n)
const qI8 = (v: number) => clamp(Math.round(v), -128, 127)
const qI16 = (v: number) => clamp(Math.round(v), -32768, 32767)
const qU16 = (v: number) => clamp(Math.round(v), 0, 65535)
const qPos = (v: number) => qI16(v * POS_SCALE)
const qVel = (v: number) => qI16(v * VEL_SCALE)
const qRad = (v: number) => qU16(v * RAD_SCALE)
const qTimer = (v: number) => (v > 0 ? Math.max(1, Math.round(v * TIMER_SCALE)) : 0)
const qMs = (v: number) => Math.max(0, Math.round(v * 1000))
const qUnit1000 = (v: number) => clamp(Math.round(v * 1000), 0, 65535)
const qAngle = (dx: number, dz: number) => qI16(Math.atan2(dx, dz) * ANGLE_SCALE)
function qTurn(rad: number) {
  let a = rad
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return qI16(a * ANGLE_SCALE)
}
function qActorHp(hp: number, maxHp: number) {
  if (hp <= 0) return 0
  const qMax = Math.max(1, Math.round(maxHp) * HP_SCALE)
  if (hp >= maxHp) return qMax
  return clamp(Math.round(hp * HP_SCALE), 1, qMax - 1)
}
function decodeHp(qHp: number, maxHp: number) {
  const qMax = Math.max(1, Math.round(maxHp) * HP_SCALE)
  return qHp >= qMax ? maxHp : qHp / HP_SCALE
}
function encodeRoachFlags(a: Roach) {
  const hp = a.hp > 0 ? Math.max(1, Math.min(3, Math.round((a.hp / roach.hp) * 3))) : 0
  return (
    hp |
    (a.stun ? 4 : 0) |
    (a.fieldHeat ? 8 : 0) |
    (a.rush ? 16 : 0) |
    (a.slow ? 32 : 0) |
    (a.burn ? 64 : 0) |
    (a.root ? 128 : 0)
  )
}
function parseMobId(id: string): number {
  if (
    id.length <= 4 ||
    id.charCodeAt(0) !== 109 ||
    id.charCodeAt(1) !== 111 ||
    id.charCodeAt(2) !== 98 ||
    id.charCodeAt(3) !== 45
  )
    return -1
  let n = 0
  for (let i = 4; i < id.length; i++) {
    const c = id.charCodeAt(i) - 48
    if (c < 0 || c > 9) return -1
    if (i === 4 && c === 0 && id.length > 5) return -1
    n = n * 10 + c
  }
  return Number.isSafeInteger(n) ? n : -1
}

function mobIdNum(id: string): number {
  let n = 0
  for (let i = 4; i < id.length; i++) n = n * 10 + (id.charCodeAt(i) - 48)
  return n
}

class Writer {
  buf: Uint8Array<ArrayBuffer>
  view: DataView
  pos = 0
  constructor(initial = 8192) {
    this.buf = new Uint8Array(initial)
    this.view = new DataView(this.buf.buffer)
  }
  reset() {
    this.pos = 0
  }
  ensure(extra: number) {
    const need = this.pos + extra
    if (need <= this.buf.length) return
    let size = this.buf.length
    while (size < need) size *= 2
    const next = new Uint8Array(size)
    next.set(this.buf.subarray(0, this.pos))
    this.buf = next
    this.view = new DataView(next.buffer)
  }
  u8(v: number) {
    this.ensure(1)
    this.buf[this.pos++] = v & 0xff
  }
  i8(v: number) {
    this.ensure(1)
    this.buf[this.pos++] = v & 0xff
  }
  u16(v: number) {
    this.ensure(2)
    this.view.setUint16(this.pos, v, true)
    this.pos += 2
  }
  i16(v: number) {
    this.ensure(2)
    this.view.setInt16(this.pos, v, true)
    this.pos += 2
  }
  u32(v: number) {
    this.ensure(4)
    this.view.setUint32(this.pos, v >>> 0, true)
    this.pos += 4
  }
  varuint(v: number) {
    let x = v < 0 ? 0 : Math.floor(v)
    if (x < 0x80) {
      this.ensure(1)
      this.buf[this.pos++] = x
      return
    }
    this.ensure(9)
    while (x >= 0x80) {
      this.buf[this.pos++] = (x & 0x7f) | 0x80
      x = Math.floor(x / 128)
    }
    this.buf[this.pos++] = x
  }
  varint(v: number) {
    const z = v >= 0 ? v * 2 : -v * 2 - 1
    this.varuint(z)
  }
  str(s: string) {
    const len = s.length
    if (!len) {
      this.u8(0)
      return
    }
    let ascii = true
    for (let i = 0; i < len; i++) {
      if (s.charCodeAt(i) >= 0x80) {
        ascii = false
        break
      }
    }
    if (ascii) {
      this.varuint(len)
      this.ensure(len)
      const buf = this.buf
      let p = this.pos
      for (let i = 0; i < len; i++) buf[p++] = s.charCodeAt(i)
      this.pos = p
      return
    }
    const bytes = utf8Enc.encode(s)
    this.varuint(bytes.length)
    this.ensure(bytes.length)
    this.buf.set(bytes, this.pos)
    this.pos += bytes.length
  }
  finish(): Uint8Array<ArrayBuffer> {
    return this.buf.slice(0, this.pos)
  }
}

class Reader {
  buf: Uint8Array
  view: DataView
  pos = 0
  len: number
  constructor(buf: Uint8Array) {
    this.buf = buf
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    this.len = buf.byteLength
  }
  private need(n: number) {
    if (this.pos + n > this.len) throw RangeError('Truncated binary frame')
  }
  u8() {
    this.need(1)
    return this.buf[this.pos++]
  }
  i8() {
    this.need(1)
    const v = this.buf[this.pos++]
    return v > 127 ? v - 256 : v
  }
  u16() {
    this.need(2)
    const v = this.view.getUint16(this.pos, true)
    this.pos += 2
    return v
  }
  i16() {
    this.need(2)
    const v = this.view.getInt16(this.pos, true)
    this.pos += 2
    return v
  }
  u32() {
    this.need(4)
    const v = this.view.getUint32(this.pos, true)
    this.pos += 4
    return v
  }
  varuint() {
    let result = 0
    let factor = 1
    for (let i = 0; i < 8; i++) {
      this.need(1)
      const b = this.buf[this.pos++]
      result += (b & 0x7f) * factor
      if (b < 0x80) return result
      factor *= 128
    }
    throw RangeError('Varint overflow')
  }
  varint() {
    const z = this.varuint()
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2
  }
  str() {
    const len = this.varuint()
    if (!len) return ''
    this.need(len)
    const start = this.pos
    this.pos += len
    const buf = this.buf
    let ascii = true
    for (let i = 0; i < len; i++) {
      if (buf[start + i] >= 0x80) {
        ascii = false
        break
      }
    }
    if (ascii) {
      let out = ''
      for (let i = 0; i < len; i++) out += String.fromCharCode(buf[start + i])
      return out
    }
    return utf8Dec.decode(buf.subarray(start, start + len))
  }
}

// ---------------------------------------------------------------------------
// Binary Client -> Server input codec (0x10)
// ---------------------------------------------------------------------------
const inputWriter = new Writer(64)

export function encodeClientInput(message: InputMessage): Uint8Array<ArrayBuffer> {
  const { data, seq } = message
  const w = inputWriter
  w.reset()
  const mx = Number.isFinite(data.mx) ? clamp(data.mx, -1, 1) : 0
  const mz = Number.isFinite(data.mz) ? clamp(data.mz, -1, 1) : 0
  const ax = Number.isFinite(data.ax) ? clamp(data.ax, -1, 1) : 0
  const az = Number.isFinite(data.az) ? clamp(data.az, -1, 1) : 0
  const qMx = clamp(Math.round(mx * 127), -127, 127)
  const qMz = clamp(Math.round(mz * 127), -127, 127)
  const qAx = clamp(Math.round(ax * 32767), -32767, 32767)
  const qAz = clamp(Math.round(az * 32767), -32767, 32767)
  const hasMove = qMx !== 0 || qMz !== 0
  const hasAim = qAx !== 0 || qAz !== 0
  // Controls normalize pointer and stick aim. Keep the two-axis format
  // for arbitrary vectors so encoding never changes their magnitude.
  const angle = Math.abs(ax * ax + az * az - 1) < 1e-8
  const hasAimDist = typeof data.aimDistance === 'number' && Number.isFinite(data.aimDistance)
  const press = Array.isArray(data.press) ? data.press.filter((k) => ELEMENTS.includes(k)).slice(-4) : []
  const hasExt = hasAimDist || press.length > 0

  const flags =
    (data.light ? 1 : 0) |
    (data.heavy ? 2 : 0) |
    (data.dash ? 4 : 0) |
    (data.clear ? 8 : 0) |
    (data.mouse ? 16 : 0) |
    (hasMove ? 32 : 0) |
    (hasAim ? 64 : 0) |
    (hasExt ? 128 : 0)

  w.u8(angle ? MAGIC_CLIENT_ANGLE : MAGIC_CLIENT_INPUT)
  w.u8(flags)
  if (hasExt) {
    let ext = (hasAimDist ? 1 : 0) | (press.length << 1)
    if (press.length >= 1) ext |= ELEM_IDX[press[0]] << 4
    if (press.length >= 2) ext |= ELEM_IDX[press[1]] << 6
    w.u8(ext)
    if (press.length >= 3) {
      let extra = ELEM_IDX[press[2]]
      if (press.length >= 4) extra |= ELEM_IDX[press[3]] << 2
      w.u8(extra)
    }
  }
  w.varuint(Number.isSafeInteger(seq) && (seq as number) > 0 ? (seq as number) : 0)
  if (hasMove) {
    w.i8(qMx)
    w.i8(qMz)
  }
  if (angle) w.i16(qAngle(ax, az))
  else if (hasAim) {
    w.i16(qAx)
    w.i16(qAz)
  }
  if (hasAimDist) {
    w.u16(Math.round(clamp(data.aimDistance!, 0, 18) * 1000))
  }
  return w.finish()
}

export function decodeClientInput(payload: Uint8Array): InputMessage | null {
  if (payload.byteLength < 3 || payload.byteLength > 64) return null
  const angle = payload[0] === MAGIC_CLIENT_ANGLE
  if (!angle && payload[0] !== MAGIC_CLIENT_INPUT) return null
  try {
    const r = new Reader(payload)
    r.u8() // magic
    const flags = r.u8()
    const light = !!(flags & 1)
    const heavy = !!(flags & 2)
    const dash = !!(flags & 4)
    const clear = !!(flags & 8)
    const mouse = !!(flags & 16)
    const hasMove = !!(flags & 32)
    const hasAim = !!(flags & 64)
    const hasExt = !!(flags & 128)
    let hasAimDist = false
    const press: Element[] = []
    if (hasExt) {
      const ext = r.u8()
      hasAimDist = !!(ext & 1)
      const pressLen = (ext >> 1) & 7
      if (pressLen > 4) return null
      if (pressLen >= 1) press.push(ELEMENTS[(ext >> 4) & 3])
      if (pressLen >= 2) press.push(ELEMENTS[(ext >> 6) & 3])
      if (pressLen >= 3) {
        const extra = r.u8()
        if (extra & 0xf0) return null
        press.push(ELEMENTS[extra & 3])
        if (pressLen >= 4) press.push(ELEMENTS[(extra >> 2) & 3])
      }
    }
    const seq = r.varuint()
    if (!Number.isSafeInteger(seq)) return null
    let mx = 0
    let mz = 0
    if (hasMove) {
      mx = r.i8() / 127
      mz = r.i8() / 127
    }
    let ax = 0
    let az = 0
    if (angle) {
      if (!hasAim) return null
      const radians = r.i16() / ANGLE_SCALE
      ax = Math.sin(radians)
      az = Math.cos(radians)
    } else if (hasAim) {
      ax = r.i16() / 32767
      az = r.i16() / 32767
    }
    let aimDistance: number | undefined
    if (hasAimDist) {
      const rawDist = r.u16()
      if (rawDist > 18000) return null
      aimDistance = rawDist / 1000
    }
    if (r.pos !== r.len) return null
    const data: Input = {
      mx: clamp(mx, -1, 1),
      mz: clamp(mz, -1, 1),
      ax: clamp(ax, -1, 1),
      az: clamp(az, -1, 1),
      press,
      light,
      heavy,
      dash,
      clear,
    }
    if (mouse) data.mouse = true
    if (aimDistance !== undefined) data.aimDistance = aimDistance
    return { type: 'input', data, seq }
  } catch {
    return null
  }
}

export function send(socket: { send(data: string | Uint8Array<ArrayBuffer>): void }, message: ClientMessage) {
  if (message.type === 'input') socket.send(encodeClientInput(message))
  else if (message.type === 'join') socket.send(JSON.stringify({ ...message, protocol: ROOM_PROTOCOL }))
  else socket.send(JSON.stringify(message))
}

// ---------------------------------------------------------------------------
// Queue packing: preserves exact order of 0..4 Element runes
// ---------------------------------------------------------------------------
function packQueue(w: Writer, queue: readonly Element[]) {
  const len = Math.min(4, queue.length)
  if (len === 0) {
    w.u8(0)
    return
  }
  const e0 = ELEM_IDX[queue[0]]
  if (len === 1) {
    w.u8(1 + e0)
    return
  }
  const e1 = ELEM_IDX[queue[1]]
  if (len === 2) {
    w.u8(5 + e0 + e1 * 4)
    return
  }
  const e2 = ELEM_IDX[queue[2]]
  if (len === 3) {
    w.u8(21 + e0 + e1 * 4 + e2 * 16)
    return
  }
  const e3 = ELEM_IDX[queue[3]]
  w.u8(85)
  w.u8(e0 | (e1 << 2) | (e2 << 4) | (e3 << 6))
}
function unpackQueue(r: Reader): Element[] {
  const tag = r.u8()
  if (tag === 0) return []
  if (tag <= 4) return [ELEMENTS[tag - 1]]
  if (tag <= 20) {
    const v = tag - 5
    return [ELEMENTS[v & 3], ELEMENTS[(v >> 2) & 3]]
  }
  if (tag <= 84) {
    const v = tag - 21
    return [ELEMENTS[v & 3], ELEMENTS[(v >> 2) & 3], ELEMENTS[(v >> 4) & 3]]
  }
  const v = r.u8()
  return [ELEMENTS[v & 3], ELEMENTS[(v >> 2) & 3], ELEMENTS[(v >> 4) & 3], ELEMENTS[(v >> 6) & 3]]
}
function queueKey(q: readonly Element[]) {
  const len = Math.min(4, q.length)
  if (!len) return 0
  let k = len
  for (let i = 0; i < len; i++) k = (k << 2) | ELEM_IDX[q[i]]
  return k
}

// ---------------------------------------------------------------------------
// Actor metadata & snapshot cache representation
// ---------------------------------------------------------------------------
type ActorMeta = {
  kind: Kind
  name: string
  role: Role
  skin: number
  face: number
  avatar: number
  gear: number
  accessory: number
  weapon: number
  tint: number
  finish: number
  charm: number
  crew: number
  bot: boolean
  scale: number
  maxHp: number
}
type CachedActor = {
  id: string
  meta: ActorMeta
  qx: number
  qz: number
  qy: number
  qvx: number
  qvz: number
  qvy: number
  qAng: number
  qHp: number
  qMana: number
  combo: number // 0 = none, else 1 + index in REACTIONS
  qComboUntil: number // absolute game time, in milliseconds
  attack: number // 0=null, 1=light, 2=heavy
  queue: Element[]
  qKey: number
  qCharge: number
  qWindup: number
  qRange: number // -1 = undefined
  qDash: number
  qDashCd: number
  qInvuln: number
  qRespawn: number
  qBurn: number
  qSlow: number
  qStun: number
  qRoot: number
  qFieldHeat: number // 0 = undefined
  hasLaunch: boolean
  hasBrood: boolean
  broodSent: number
  mark: number // 0 = none, else 1 + index in REAGENTS
  maxArmor: number // 0 = never plated
  qArmor: number
  exposed: boolean
  casts: number
  kills: number
  deaths: number
  qDamage: number
  swarmKills: number
  // The boss record: -1 none, 0 a prop, else 1 + the gimmick's index in GIMMICKS.
  gim: number
  gv: number[]
  gOwner: string
}

// A gimmick sends its non-local fields in declaration order. A prop sends its owner and fill.
const GIMMICK_WIRE = GIMMICKS.map(
  (kind) => Object.entries(GIMMICK_FIELDS[kind]).filter(([, wire]) => wire !== 'local') as [string, Wire][],
)
const PROP_WIRE: [string, Wire][] = [['fill', 'unit']]
const qWire = (v: number, wire: Wire) =>
  wire === 'coord'
    ? qPos(v)
    : wire === 'angle'
      ? qTurn(v)
      : wire === 'timer'
        ? qTimer(v)
        : wire === 'lean'
          ? qI8(v * 127)
          : clamp(Math.round(wire === 'unit' ? v * 255 : v), 0, 255)
const unWire = (q: number, wire: Wire) =>
  wire === 'coord'
    ? q / POS_SCALE
    : wire === 'angle'
      ? q / ANGLE_SCALE
      : wire === 'timer'
        ? q / TIMER_SCALE
        : wire === 'lean'
          ? q / 127
          : wire === 'unit'
            ? q / 255
            : q
const wireOf = (gim: number) => (gim ? GIMMICK_WIRE[gim - 1] : PROP_WIRE)

function quantizeGimmick(a: Actor, c: Pick<CachedActor, 'gim' | 'gv' | 'gOwner'>) {
  c.gim = -1
  c.gv = []
  c.gOwner = ''
  let state: Record<string, number> | undefined
  if (a.prop) {
    c.gim = 0
    c.gOwner = a.prop.owner
    state = { fill: a.prop.fill }
  } else
    for (let i = 0; i < GIMMICKS.length && !state; i++) {
      state = a[GIMMICKS[i]]
      if (state) c.gim = i + 1
    }
  if (state) for (const [field, wire] of wireOf(c.gim)) c.gv.push(qWire(state[field], wire))
}
function sameGimmick(a: Life, b: Life) {
  if (a.gim !== b.gim || a.gOwner !== b.gOwner) return false
  for (let i = 0; i < a.gv.length; i++) if (a.gv[i] !== b.gv[i]) return false
  return true
}
function writeGimmick(w: Writer, c: Life, ids: IdCodec) {
  w.u8(c.gim)
  if (c.gim === 0) ids.write(w, c.gOwner)
  const wire = wireOf(c.gim)
  for (let i = 0; i < wire.length; i++) {
    if (wire[i][1] === 'timer') w.varuint(c.gv[i])
    else if (wire[i][1] === 'coord' || wire[i][1] === 'angle') w.i16(c.gv[i])
    else w.u8(c.gv[i] & 255)
  }
}
function readGimmick(r: Reader, c: Pick<CachedActor, 'gim' | 'gv' | 'gOwner'>, ids: IdCodec) {
  c.gim = r.u8()
  c.gOwner = c.gim === 0 ? ids.read(r) : ''
  const wire = wireOf(c.gim)
  if (!wire) throw RangeError('Unknown gimmick ' + c.gim)
  c.gv = wire.map(([, kind]) =>
    kind === 'coord' || kind === 'angle'
      ? r.i16()
      : kind === 'timer'
        ? r.varuint()
        : kind === 'lean'
          ? (r.u8() << 24) >> 24
          : r.u8(),
  )
}
function materializeGimmick(c: CachedActor, out: Actor) {
  if (c.gim < 0) return
  const wire = wireOf(c.gim)
  const state: Record<string, number> = c.gim ? blank(GIMMICKS[c.gim - 1]) : {}
  for (let i = 0; i < wire.length; i++) state[wire[i][0]] = unWire(c.gv[i], wire[i][1])
  if (c.gim) Object.assign(out, { [GIMMICKS[c.gim - 1]]: state })
  else out.prop = { owner: c.gOwner, fill: state.fill }
}

function defaultMonsterMeta(kind: EnemyKind) {
  const s = enemies[kind]
  return { name: s.name, role: s.role as Role, scale: s.scale }
}
function isDefaultMonster(a: Actor) {
  if (a.kind === 'player') return false
  const def = defaultMonsterMeta(a.kind)
  return (
    a.name === def.name &&
    a.role === def.role &&
    Math.abs(a.scale - def.scale) < 1e-4 &&
    a.skin === 0 &&
    !!a.bot &&
    !a.face &&
    !a.avatar &&
    !a.gear &&
    !a.accessory &&
    !a.weapon &&
    !a.tint &&
    !a.finish &&
    !a.charm &&
    a.crew === undefined
  )
}
function extractMeta(a: Actor): ActorMeta {
  return {
    kind: a.kind,
    name: a.name,
    role: a.role,
    skin: a.skin,
    face: a.face ?? 0,
    avatar: a.avatar ?? 0,
    gear: a.gear ?? 0,
    accessory: a.accessory ?? 0,
    weapon: a.weapon ?? 0,
    tint: a.tint ?? 0,
    finish: a.finish ?? 0,
    charm: a.charm ?? 0,
    crew: a.crew ?? -1,
    bot: !!a.bot,
    scale: a.scale,
    maxHp: Math.max(1, Math.round(a.maxHp)),
  }
}
function sameMeta(a: ActorMeta, b: ActorMeta) {
  return (
    a.kind === b.kind &&
    a.name === b.name &&
    a.role === b.role &&
    a.skin === b.skin &&
    a.face === b.face &&
    a.avatar === b.avatar &&
    a.gear === b.gear &&
    a.accessory === b.accessory &&
    a.weapon === b.weapon &&
    a.tint === b.tint &&
    a.finish === b.finish &&
    a.charm === b.charm &&
    a.crew === b.crew &&
    a.bot === b.bot &&
    Math.abs(a.scale - b.scale) < 1e-4 &&
    a.maxHp === b.maxHp
  )
}
function quantizeActor(a: Actor): CachedActor {
  const meta = extractMeta(a)
  const attack = a.attack === 'light' ? 1 : a.attack === 'heavy' ? 2 : 0
  const queue = a.queue.length ? a.queue.slice(-4) : []
  const c: CachedActor = {
    id: a.id,
    meta,
    qx: qPos(a.x),
    qz: qPos(a.z),
    qy: qPos(a.y),
    qvx: qVel(a.vx),
    qvz: qVel(a.vz),
    qvy: qVel(a.vy),
    qAng: qAngle(a.dx, a.dz),
    qHp: qActorHp(a.hp, meta.maxHp),
    // Round down so the bar never promises a cast before it's affordable.
    qMana: a.kind === 'player' ? Math.floor(a.mana) : 0,
    combo: a.combo ? REACTIONS.indexOf(a.combo) + 1 : 0,
    qComboUntil: a.combo ? qMs(a.comboUntil ?? 0) : 0,
    attack,
    queue,
    qKey: queueKey(queue),
    qCharge: a.charge > 0 ? qUnit1000(a.charge) : 0,
    qWindup: qTimer(a.windup),
    qRange: a.range === undefined ? -1 : qMs(a.range),
    qDash: qTimer(a.dash),
    qDashCd: qTimer(a.dashCd),
    qInvuln: qTimer(a.invuln),
    qRespawn: qTimer(a.respawn),
    qBurn: qTimer(a.burn),
    qSlow: qTimer(a.slow),
    qStun: qTimer(a.stun),
    qRoot: qTimer(a.root),
    qFieldHeat:
      a.fieldHeat !== undefined && a.fieldHeat > 0 ? clamp(Math.round(a.fieldHeat * 255), 1, 255) : 0,
    hasLaunch: !!a.launch,
    hasBrood: !!a.brood,
    broodSent: a.brood ? qI8(a.brood.sent) : 0,
    mark: a.mark ? REAGENTS.indexOf(a.mark) + 1 : 0,
    maxArmor: Math.max(0, Math.round(a.maxArmor ?? 0)),
    qArmor: a.armor! > 0 ? Math.max(1, Math.round(a.armor! * ARMOR_SCALE)) : 0,
    exposed: a.exposed! > 0,
    casts: Math.max(0, Math.round(a.casts)),
    kills: Math.max(0, Math.round(a.kills)),
    deaths: Math.max(0, Math.round(a.deaths)),
    qDamage: Math.max(0, Math.round(a.damage * VAL_SCALE)),
    swarmKills: Math.max(0, Math.round(a.swarmKills ?? 0)),
    gim: -1,
    gv: [],
    gOwner: '',
  }
  quantizeGimmick(a, c)
  return c
}
function materializeActor(c: CachedActor): Actor {
  const { meta } = c
  const ang = c.qAng / ANGLE_SCALE
  const out: Actor = {
    id: c.id,
    name: meta.name,
    role: meta.role,
    skin: meta.skin,
    kind: meta.kind,
    scale: meta.scale,
    x: c.qx / POS_SCALE,
    z: c.qz / POS_SCALE,
    y: c.qy / POS_SCALE,
    vx: c.qvx / VEL_SCALE,
    vy: c.qvy / VEL_SCALE,
    vz: c.qvz / VEL_SCALE,
    dx: Math.sin(ang),
    dz: Math.cos(ang),
    hp: decodeHp(c.qHp, meta.maxHp),
    mana: c.qMana,
    combo: c.combo ? REACTIONS[c.combo - 1] : undefined,
    comboUntil: c.combo ? c.qComboUntil / 1000 : undefined,
    maxHp: meta.maxHp,
    invuln: c.qInvuln / TIMER_SCALE,
    burn: c.qBurn / TIMER_SCALE,
    burnBy: '',
    slow: c.qSlow / TIMER_SCALE,
    stun: c.qStun / TIMER_SCALE,
    root: c.qRoot / TIMER_SCALE,
    fieldHeat: c.qFieldHeat ? c.qFieldHeat / 255 : undefined,
    armor: c.qArmor / ARMOR_SCALE,
    maxArmor: c.maxArmor,
    mark: c.mark ? REAGENTS[c.mark - 1] : undefined,
    markTime: 0,
    exposed: c.exposed ? 1 : 0,
    rearm: 0,
    dash: c.qDash / TIMER_SCALE,
    dashCd: c.qDashCd / TIMER_SCALE,
    respawn: c.qRespawn / TIMER_SCALE,
    casts: c.casts,
    attack: c.attack === 1 ? 'light' : c.attack === 2 ? 'heavy' : null,
    charge: c.qCharge / 1000,
    cooldown: 0,
    queue: c.queue.length ? c.queue.slice() : [],
    aimHold: 0,
    windup: c.qWindup / TIMER_SCALE,
    kills: c.kills,
    deaths: c.deaths,
    damage: c.qDamage / VAL_SCALE,
    lastHit: '',
    lastHitAt: -10,
  }
  if (meta.kind === 'player') {
    out.face = meta.face
    out.avatar = meta.avatar
    out.gear = meta.gear
    out.accessory = meta.accessory
    out.weapon = meta.weapon
    out.tint = meta.tint
    out.finish = meta.finish
    out.charm = meta.charm
    if (meta.crew >= 0) out.crew = meta.crew
  } else {
    if (meta.face) out.face = meta.face
    if (meta.avatar) out.avatar = meta.avatar
    if (meta.gear) out.gear = meta.gear
    if (meta.accessory) out.accessory = meta.accessory
    if (meta.weapon) out.weapon = meta.weapon
    if (meta.tint) out.tint = meta.tint
    if (meta.finish) out.finish = meta.finish
    if (meta.charm) out.charm = meta.charm
    if (meta.crew >= 0) out.crew = meta.crew
  }
  if (meta.bot) out.bot = true
  if (c.qRange >= 0) out.range = c.qRange / 1000
  if (c.hasLaunch) out.launch = { owner: '', spell: 'ink', until: 0 }
  if (c.hasBrood) out.brood = { next: 0, ranks: 0, width: 0, sent: c.broodSent, interval: 0 }
  if (c.swarmKills > 0) out.swarmKills = c.swarmKills
  materializeGimmick(c, out)
  return out
}

// Only a player, and the Misprint that copies one, carries a weapon of their own.
const armed = (kind: Kind) => kind === 'player' || kind === 'misprint'
function writeActorMeta(w: Writer, meta: ActorMeta, isDefaultMon: boolean) {
  if (isDefaultMon) {
    w.varuint(meta.maxHp)
    return
  }
  w.str(meta.name)
  w.varuint(meta.maxHp)
  const defaultScale = meta.kind === 'player' ? 1 : enemies[meta.kind].scale
  const customScale = Math.abs(meta.scale - defaultScale) >= 1e-4
  const roleIdx = ROLE_IDX.get(meta.role) ?? 0
  const b0 = (roleIdx & 3) | (meta.bot ? 4 : 0) | (customScale ? 8 : 0) | ((meta.skin & 15) << 4)
  const b1 = (meta.avatar & 15) | ((meta.gear & 15) << 4)
  const b2 = (meta.accessory & 7) | ((meta.face & 15) << 3)
  w.u8(b0)
  w.u8(b1)
  w.u8(b2)
  if (armed(meta.kind)) {
    w.u8((meta.weapon & 15) | ((meta.tint & 15) << 4))
    w.u8((meta.finish & 15) | ((meta.charm & 15) << 4))
    // 0 is no color, which every mode but Versus sends.
    w.u8(meta.crew + 1)
  }
  if (customScale) w.u16(qRad(meta.scale))
}
function readActorMeta(r: Reader, kind: Kind, isDefaultMon: boolean): ActorMeta {
  if (isDefaultMon && kind !== 'player') {
    const def = defaultMonsterMeta(kind)
    const maxHp = r.varuint()
    return {
      kind,
      name: def.name,
      role: def.role,
      skin: 0,
      face: 0,
      avatar: 0,
      gear: 0,
      accessory: 0,
      weapon: 0,
      tint: 0,
      finish: 0,
      charm: 0,
      crew: -1,
      bot: true,
      scale: def.scale,
      maxHp,
    }
  }
  const name = r.str()
  const maxHp = r.varuint()
  const b0 = r.u8()
  const b1 = r.u8()
  const b2 = r.u8()
  const role = ROLES[b0 & 3] ?? 'mage'
  const bot = !!(b0 & 4)
  const customScale = !!(b0 & 8)
  const skin = (b0 >> 4) & 15
  const avatar = b1 & 15
  const gear = (b1 >> 4) & 15
  const accessory = b2 & 7
  const face = (b2 >> 3) & 15
  const b3 = armed(kind) ? r.u8() : 0
  const b4 = armed(kind) ? r.u8() : 0
  const crew = armed(kind) ? r.u8() - 1 : -1
  const defaultScale = kind === 'player' ? 1 : enemies[kind].scale
  const scale = customScale ? r.u16() / RAD_SCALE : defaultScale
  return {
    kind,
    name,
    role,
    skin,
    face,
    avatar,
    gear,
    accessory,
    weapon: b3 & 15,
    tint: b3 >> 4,
    finish: b4 & 15,
    charm: b4 >> 4,
    crew,
    bot,
    scale,
    maxHp,
  }
}

// ---------------------------------------------------------------------------
// ID table helper
// ---------------------------------------------------------------------------
class IdCodec {
  list: string[] = []
  map = new Map<string, number>()
  reset() {
    this.list.length = 0
    this.map.clear()
  }
  register(id: string): boolean {
    if (!id || parseMobId(id) >= 0) return false
    if (this.map.has(id) || this.list.length >= ID_MAX_TABLE) return false
    const idx = this.list.length + 1
    this.list.push(id)
    this.map.set(id, idx)
    return true
  }
  write(w: Writer, id: string) {
    if (!id) {
      w.u8(ID_EMPTY)
      return
    }
    const mob = parseMobId(id)
    if (mob >= 0) {
      w.u8(ID_MOB)
      w.varuint(mob)
      return
    }
    const idx = this.map.get(id)
    if (idx !== undefined) {
      w.u8(idx)
      return
    }
    w.u8(ID_INLINE)
    w.str(id)
  }
  read(r: Reader): string {
    const tag = r.u8()
    if (tag === ID_EMPTY) return ''
    if (tag === ID_MOB) return 'mob-' + r.varuint()
    if (tag === ID_INLINE) return r.str()
    const id = this.list[tag - 1]
    if (id === undefined) throw RangeError('Unknown ID ref ' + tag)
    return id
  }
}

function collectMessageIds(msg: StateMessage, codec: IdCodec, outAdded: string[]) {
  const add = (id: string | null | undefined) => {
    if (id && codec.register(id)) outAdded.push(id)
  }
  const g = msg.data
  add(g.winner)
  add(g.hitStop?.owner)
  add(g.hitStop?.target)
  for (const id in msg.ack) add(id)
  for (const a of g.actors) add(a.id)
  for (const p of g.projectiles) add(p.owner)
  for (const h of g.hazards) add(h.owner)
  for (const f of g.fields) add(f.owner)
  for (const e of g.events) {
    add(e.owner)
    add(e.target)
  }
}

// ---------------------------------------------------------------------------
// Actors encoding/decoding (full + delta)
// ---------------------------------------------------------------------------
// The sub-record behind ext bit 14: launch, brood, mark, plating, exposure
// and, behind bit 7, the boss record. Full frames and deltas share it.
function writeLife(w: Writer, c: Life, ids: IdCodec) {
  w.u8(
    (c.hasLaunch ? 1 : 0) |
      (c.hasBrood ? 2 : 0) |
      (c.mark << 2) |
      (c.maxArmor ? 32 : 0) |
      (c.exposed ? 64 : 0) |
      (c.gim >= 0 ? 128 : 0),
  )
  if (c.hasBrood) w.i8(c.broodSent)
  if (c.maxArmor) {
    w.varuint(c.maxArmor)
    w.varuint(c.qArmor)
  }
  if (c.gim >= 0) writeGimmick(w, c, ids)
}
type Life = Pick<
  CachedActor,
  | 'hasLaunch'
  | 'hasBrood'
  | 'broodSent'
  | 'mark'
  | 'maxArmor'
  | 'qArmor'
  | 'exposed'
  | 'gim'
  | 'gv'
  | 'gOwner'
>
const noLife = (): Life => ({
  hasLaunch: false,
  hasBrood: false,
  broodSent: 0,
  mark: 0,
  maxArmor: 0,
  qArmor: 0,
  exposed: false,
  gim: -1,
  gv: [],
  gOwner: '',
})
function readLife(r: Reader, c: Life, ids: IdCodec) {
  const lb = r.u8()
  c.hasLaunch = !!(lb & 1)
  c.hasBrood = !!(lb & 2)
  c.mark = (lb >> 2) & 7
  c.exposed = !!(lb & 64)
  c.broodSent = c.hasBrood ? r.i8() : 0
  c.maxArmor = lb & 32 ? r.varuint() : 0
  c.qArmor = lb & 32 ? r.varuint() : 0
  if (lb & 128) readGimmick(r, c, ids)
  else {
    c.gim = -1
    c.gv = []
    c.gOwner = ''
  }
}
// The reaction travels with score and mana. Its deadline only changes on a
// fresh reaction, so even a frozen clock needs no countdown corrections.
function writeCombo(w: Writer, c: CachedActor) {
  w.u8(c.combo)
  if (c.combo) w.varuint(c.qComboUntil)
}
function readCombo(r: Reader, c: Pick<CachedActor, 'combo' | 'qComboUntil'>) {
  c.combo = r.u8()
  c.qComboUntil = c.combo ? r.varuint() : 0
}

function writeFullActor(w: Writer, c: CachedActor, a: Actor, ids: IdCodec) {
  ids.write(w, c.id)
  const kindIdx = KIND_IDX.get(c.meta.kind) ?? 0
  const defMon = isDefaultMonster(a)
  const qMaxHp = c.meta.maxHp * HP_SCALE
  const fullHp = c.qHp >= qMaxHp
  const hasYOrVy = c.qy !== 0 || c.qvy !== 0
  const hasVel = c.qvx !== 0 || c.qvz !== 0
  const hasScore =
    c.casts !== 0 || c.kills !== 0 || c.deaths !== 0 || c.qDamage !== 0 || c.swarmKills !== 0 || c.combo !== 0
  const extMask =
    (c.attack !== 0 ? 1 : 0) |
    (c.queue.length !== 0 ? 2 : 0) |
    (c.qCharge !== 0 ? 4 : 0) |
    (c.qWindup !== 0 ? 8 : 0) |
    (c.qRange >= 0 ? 16 : 0) |
    (c.qDash !== 0 ? 32 : 0) |
    (c.qDashCd !== 0 ? 64 : 0) |
    (c.qInvuln !== 0 ? 128 : 0) |
    (c.qRespawn !== 0 ? 256 : 0) |
    (c.qBurn !== 0 ? 512 : 0) |
    (c.qSlow !== 0 ? 1024 : 0) |
    (c.qStun !== 0 ? 2048 : 0) |
    (c.qRoot !== 0 ? 4096 : 0) |
    (c.qFieldHeat !== 0 ? 8192 : 0) |
    (c.hasLaunch || c.hasBrood || c.mark || c.maxArmor || c.exposed || c.gim >= 0 ? 16384 : 0) |
    (hasScore ? 32768 : 0)

  // Bits 5-7 are free.
  w.u8((defMon ? 1 : 0) | (fullHp ? 2 : 0) | (hasYOrVy ? 4 : 0) | (hasVel ? 8 : 0) | (extMask ? 16 : 0))
  w.u8(kindIdx)
  writeActorMeta(w, c.meta, defMon)
  w.i16(c.qx)
  w.i16(c.qz)
  w.i16(c.qAng)
  if (!fullHp) w.varuint(c.qHp)
  if (c.meta.kind === 'player') w.u8(c.qMana)
  if (hasYOrVy) {
    w.u8((c.qy !== 0 ? 1 : 0) | (c.qvy !== 0 ? 2 : 0))
    if (c.qy !== 0) w.i16(c.qy)
    if (c.qvy !== 0) w.i16(c.qvy)
  }
  if (hasVel) {
    w.i16(c.qvx)
    w.i16(c.qvz)
  }
  if (extMask) {
    w.u16(extMask)
    if (extMask & 1) w.u8(c.attack)
    if (extMask & 2) packQueue(w, c.queue)
    if (extMask & 4) w.varuint(c.qCharge)
    if (extMask & 8) w.varuint(c.qWindup)
    if (extMask & 16) w.varuint(c.qRange + 1)
    if (extMask & 32) w.varuint(c.qDash)
    if (extMask & 64) w.varuint(c.qDashCd)
    if (extMask & 128) w.varuint(c.qInvuln)
    if (extMask & 256) w.varuint(c.qRespawn)
    if (extMask & 512) w.varuint(c.qBurn)
    if (extMask & 1024) w.varuint(c.qSlow)
    if (extMask & 2048) w.varuint(c.qStun)
    if (extMask & 4096) w.varuint(c.qRoot)
    if (extMask & 8192) w.u8(c.qFieldHeat)
    if (extMask & 16384) writeLife(w, c, ids)
    if (extMask & 32768) {
      const sm =
        (c.casts ? 1 : 0) |
        (c.kills ? 2 : 0) |
        (c.deaths ? 4 : 0) |
        (c.qDamage ? 8 : 0) |
        (c.swarmKills ? 16 : 0) |
        (c.combo ? 128 : 0)
      w.u8(sm)
      if (sm & 1) w.varuint(c.casts)
      if (sm & 2) w.varuint(c.kills)
      if (sm & 4) w.varuint(c.deaths)
      if (sm & 8) w.varuint(c.qDamage)
      if (sm & 16) w.varuint(c.swarmKills)
      if (sm & 128) writeCombo(w, c)
    }
  }
}

function readFullActor(r: Reader, ids: IdCodec): CachedActor {
  const id = ids.read(r)
  const b = r.u8()
  const kind = KINDS[r.u8()] ?? 'player'
  const defMon = !!(b & 1)
  const fullHp = !!(b & 2)
  const hasYOrVy = !!(b & 4)
  const hasVel = !!(b & 8)
  const hasExt = !!(b & 16)
  const meta = readActorMeta(r, kind, defMon)
  const qx = r.i16()
  const qz = r.i16()
  const qAng = r.i16()
  const qHp = fullHp ? meta.maxHp * HP_SCALE : r.varuint()
  const qMana = kind === 'player' ? r.u8() : 0
  let qy = 0
  let qvy = 0
  if (hasYOrVy) {
    const ym = r.u8()
    if (ym & 1) qy = r.i16()
    if (ym & 2) qvy = r.i16()
  }
  let qvx = 0
  let qvz = 0
  if (hasVel) {
    qvx = r.i16()
    qvz = r.i16()
  }
  let attack = 0
  let queue: Element[] = []
  let qCharge = 0
  let qWindup = 0
  let qRange = -1
  let qDash = 0
  let qDashCd = 0
  let qInvuln = 0
  let qRespawn = 0
  let qBurn = 0
  let qSlow = 0
  let qStun = 0
  let qRoot = 0
  let qFieldHeat = 0
  let casts = 0
  let kills = 0
  let deaths = 0
  let qDamage = 0
  let swarmKills = 0
  const combo = { combo: 0, qComboUntil: 0 }
  const life = noLife()
  if (hasExt) {
    const ext = r.u16()
    if (ext & 1) attack = r.u8()
    if (ext & 2) queue = unpackQueue(r)
    if (ext & 4) qCharge = r.varuint()
    if (ext & 8) qWindup = r.varuint()
    if (ext & 16) qRange = r.varuint() - 1
    if (ext & 32) qDash = r.varuint()
    if (ext & 64) qDashCd = r.varuint()
    if (ext & 128) qInvuln = r.varuint()
    if (ext & 256) qRespawn = r.varuint()
    if (ext & 512) qBurn = r.varuint()
    if (ext & 1024) qSlow = r.varuint()
    if (ext & 2048) qStun = r.varuint()
    if (ext & 4096) qRoot = r.varuint()
    if (ext & 8192) qFieldHeat = r.u8()
    if (ext & 16384) readLife(r, life, ids)
    if (ext & 32768) {
      const sm = r.u8()
      if (sm & 1) casts = r.varuint()
      if (sm & 2) kills = r.varuint()
      if (sm & 4) deaths = r.varuint()
      if (sm & 8) qDamage = r.varuint()
      if (sm & 16) swarmKills = r.varuint()
      if (sm & 128) readCombo(r, combo)
    }
  }
  return {
    id,
    meta,
    qx,
    qz,
    qy,
    qvx,
    qvz,
    qvy,
    qAng,
    qHp,
    qMana,
    ...combo,
    attack,
    queue,
    qKey: queueKey(queue),
    qCharge,
    qWindup,
    qRange,
    qDash,
    qDashCd,
    qInvuln,
    qRespawn,
    qBurn,
    qSlow,
    qStun,
    qRoot,
    qFieldHeat,
    ...life,
    casts,
    kills,
    deaths,
    qDamage,
    swarmKills,
  }
}

// Only advance the codec's private baseline. Quantization, hits and resets
// can all change a countdown by a different amount, so compare every tick.
function advanceTimers(c: CachedActor, ticks: number) {
  c.qWindup = Math.max(0, c.qWindup - ticks)
  c.qDash = Math.max(0, c.qDash - ticks)
  c.qDashCd = Math.max(0, c.qDashCd - ticks)
  c.qInvuln = Math.max(0, c.qInvuln - ticks)
  c.qRespawn = Math.max(0, c.qRespawn - ticks)
  c.qBurn = Math.max(0, c.qBurn - ticks)
  c.qSlow = Math.max(0, c.qSlow - ticks)
  c.qStun = Math.max(0, c.qStun - ticks)
  c.qRoot = Math.max(0, c.qRoot - ticks)
}

// Three integration steps per update, each using its ending velocity.
// Send the exact error in quantized position, usually two signed nibbles.
const travel = (before: number, after: number, dt: number) =>
  Math.round(((before + 2 * after) * dt * POS_SCALE) / (3 * VEL_SCALE))

function writeActorDelta(
  w: Writer,
  prev: CachedActor,
  curr: CachedActor,
  raw: Actor,
  ids: IdCodec,
  dt: number,
) {
  const dx = curr.qx - prev.qx - travel(prev.qvx, curr.qvx, dt)
  const dz = curr.qz - prev.qz - travel(prev.qvz, curr.qvz, dt)
  const posMode =
    dx === 0 && dz === 0
      ? 0
      : dx >= -8 && dx <= 7 && dz >= -8 && dz <= 7
        ? 3
        : dx >= -128 && dx <= 127 && dz >= -128 && dz <= 127
          ? 1
          : 2
  const dvx = curr.qvx - prev.qvx
  const dvz = curr.qvz - prev.qvz
  const velMode =
    dvx === 0 && dvz === 0
      ? 0
      : curr.qvx === 0 && curr.qvz === 0
        ? 1
        : dvx >= -128 && dvx <= 127 && dvz >= -128 && dvz <= 127
          ? 2
          : 3
  const dirChanged = curr.qAng !== prev.qAng
  const hpChanged = curr.qHp !== prev.qHp
  const yChanged = curr.qy !== prev.qy
  const vyChanged = curr.qvy !== prev.qvy
  const hasYOrVy = yChanged || vyChanged

  const metaChanged = !sameMeta(prev.meta, curr.meta)
  const scoreMask =
    (curr.casts !== prev.casts ? 1 : 0) |
    (curr.kills !== prev.kills ? 2 : 0) |
    (curr.deaths !== prev.deaths ? 4 : 0) |
    (curr.qDamage !== prev.qDamage ? 8 : 0) |
    (curr.swarmKills !== prev.swarmKills ? 16 : 0) |
    (metaChanged ? 32 : 0) |
    (curr.qMana !== prev.qMana ? 64 : 0) |
    (curr.combo !== prev.combo || curr.qComboUntil !== prev.qComboUntil ? 128 : 0)

  const diff1 =
    (curr.attack !== prev.attack ? 1 : 0) |
    (curr.qKey !== prev.qKey ? 2 : 0) |
    (curr.qCharge !== prev.qCharge ? 4 : 0) |
    (curr.qWindup !== prev.qWindup ? 8 : 0) |
    (curr.qRange !== prev.qRange ? 16 : 0) |
    (curr.qDash !== prev.qDash ? 32 : 0) |
    (curr.qDashCd !== prev.qDashCd ? 64 : 0) |
    (curr.qInvuln !== prev.qInvuln ? 128 : 0) |
    (curr.qRespawn !== prev.qRespawn ? 256 : 0) |
    (curr.qBurn !== prev.qBurn ? 512 : 0) |
    (curr.qSlow !== prev.qSlow ? 1024 : 0) |
    (curr.qStun !== prev.qStun ? 2048 : 0) |
    (curr.qRoot !== prev.qRoot ? 4096 : 0) |
    (curr.qFieldHeat !== prev.qFieldHeat ? 8192 : 0) |
    (curr.hasLaunch !== prev.hasLaunch ||
    curr.hasBrood !== prev.hasBrood ||
    curr.broodSent !== prev.broodSent ||
    curr.mark !== prev.mark ||
    curr.maxArmor !== prev.maxArmor ||
    curr.qArmor !== prev.qArmor ||
    curr.exposed !== prev.exposed ||
    !sameGimmick(curr, prev)
      ? 16384
      : 0) |
    (scoreMask !== 0 ? 32768 : 0)

  const diff0 =
    posMode |
    (velMode << 2) |
    (dirChanged ? 16 : 0) |
    (hpChanged ? 32 : 0) |
    (hasYOrVy ? 64 : 0) |
    (diff1 ? 128 : 0)

  w.u8(diff0)
  if (velMode === 2) {
    w.i8(dvx)
    w.i8(dvz)
  } else if (velMode === 3) {
    w.i16(curr.qvx)
    w.i16(curr.qvz)
  }
  if (posMode === 3) w.u8((dx + 8) | ((dz + 8) << 4))
  else if (posMode === 1) {
    w.i8(dx)
    w.i8(dz)
  } else if (posMode === 2) {
    w.i16(curr.qx)
    w.i16(curr.qz)
  }
  if (dirChanged) w.i16(curr.qAng)
  if (hpChanged) w.varuint(curr.qHp)
  if (hasYOrVy) {
    const ym = (yChanged ? (curr.qy === 0 ? 1 : 2) : 0) | (vyChanged ? (curr.qvy === 0 ? 4 : 8) : 0)
    w.u8(ym)
    if ((ym & 3) === 2) w.i16(curr.qy)
    if ((ym & 12) === 8) w.i16(curr.qvy)
  }
  if (diff1) {
    w.u16(diff1)
    if (diff1 & 1) w.u8(curr.attack)
    if (diff1 & 2) packQueue(w, curr.queue)
    if (diff1 & 4) w.varuint(curr.qCharge)
    if (diff1 & 8) w.varuint(curr.qWindup)
    if (diff1 & 16) w.varuint(curr.qRange + 1)
    if (diff1 & 32) w.varuint(curr.qDash)
    if (diff1 & 64) w.varuint(curr.qDashCd)
    if (diff1 & 128) w.varuint(curr.qInvuln)
    if (diff1 & 256) w.varuint(curr.qRespawn)
    if (diff1 & 512) w.varuint(curr.qBurn)
    if (diff1 & 1024) w.varuint(curr.qSlow)
    if (diff1 & 2048) w.varuint(curr.qStun)
    if (diff1 & 4096) w.varuint(curr.qRoot)
    if (diff1 & 8192) w.u8(curr.qFieldHeat)
    if (diff1 & 16384) writeLife(w, curr, ids)
    if (diff1 & 32768) {
      w.u8(scoreMask)
      if (scoreMask & 1) w.varuint(curr.casts)
      if (scoreMask & 2) w.varuint(curr.kills)
      if (scoreMask & 4) w.varuint(curr.deaths)
      if (scoreMask & 8) w.varuint(curr.qDamage)
      if (scoreMask & 16) w.varuint(curr.swarmKills)
      if (scoreMask & 32) {
        const defMon = isDefaultMonster(raw)
        const kindIdx = KIND_IDX.get(curr.meta.kind) ?? 0
        w.u8(kindIdx | (defMon ? 128 : 0))
        writeActorMeta(w, curr.meta, defMon)
      }
      if (scoreMask & 64) w.u8(curr.qMana)
      if (scoreMask & 128) writeCombo(w, curr)
    }
  }
  return diff0
}

function readActorDelta(r: Reader, prev: CachedActor, ids: IdCodec, dt: number): CachedActor {
  const diff0 = r.u8()
  const c = diff0 ? { ...prev } : prev
  const posMode = diff0 & 3
  const velMode = (diff0 >> 2) & 3
  if (velMode === 1) {
    c.qvx = 0
    c.qvz = 0
  } else if (velMode === 2) {
    c.qvx = prev.qvx + r.i8()
    c.qvz = prev.qvz + r.i8()
  } else if (velMode === 3) {
    c.qvx = r.i16()
    c.qvz = r.i16()
  }
  if (posMode === 2) {
    c.qx = r.i16()
    c.qz = r.i16()
  } else {
    c.qx += travel(prev.qvx, c.qvx, dt)
    c.qz += travel(prev.qvz, c.qvz, dt)
    if (posMode === 3) {
      const packed = r.u8()
      c.qx += (packed & 15) - 8
      c.qz += (packed >> 4) - 8
    } else if (posMode === 1) {
      c.qx += r.i8()
      c.qz += r.i8()
    }
  }
  if (diff0 & 16) c.qAng = r.i16()
  if (diff0 & 32) c.qHp = r.varuint()
  if (diff0 & 64) {
    const ym = r.u8()
    if ((ym & 3) === 1) c.qy = 0
    else if ((ym & 3) === 2) c.qy = r.i16()
    if ((ym & 12) === 4) c.qvy = 0
    else if ((ym & 12) === 8) c.qvy = r.i16()
  }
  if (diff0 & 128) {
    const diff1 = r.u16()
    if (diff1 & 1) c.attack = r.u8()
    if (diff1 & 2) {
      c.queue = unpackQueue(r)
      c.qKey = queueKey(c.queue)
    }
    if (diff1 & 4) c.qCharge = r.varuint()
    if (diff1 & 8) c.qWindup = r.varuint()
    if (diff1 & 16) c.qRange = r.varuint() - 1
    if (diff1 & 32) c.qDash = r.varuint()
    if (diff1 & 64) c.qDashCd = r.varuint()
    if (diff1 & 128) c.qInvuln = r.varuint()
    if (diff1 & 256) c.qRespawn = r.varuint()
    if (diff1 & 512) c.qBurn = r.varuint()
    if (diff1 & 1024) c.qSlow = r.varuint()
    if (diff1 & 2048) c.qStun = r.varuint()
    if (diff1 & 4096) c.qRoot = r.varuint()
    if (diff1 & 8192) c.qFieldHeat = r.u8()
    if (diff1 & 16384) readLife(r, c, ids)
    if (diff1 & 32768) {
      const sm = r.u8()
      if (sm & 1) c.casts = r.varuint()
      if (sm & 2) c.kills = r.varuint()
      if (sm & 4) c.deaths = r.varuint()
      if (sm & 8) c.qDamage = r.varuint()
      if (sm & 16) c.swarmKills = r.varuint()
      if (sm & 32) {
        const mb = r.u8()
        c.meta = readActorMeta(r, KINDS[mb & 127] ?? 'player', !!(mb & 128))
      }
      if (sm & 64) c.qMana = r.u8()
      if (sm & 128) readCombo(r, c)
    }
  }
  return c
}

// ---------------------------------------------------------------------------
// Projectiles, Hazards, Fields (full + closed-loop predictive delta)
// ---------------------------------------------------------------------------
function writeProjectile(w: Writer, p: Projectile, prevId: number, ids: IdCodec): Projectile {
  w.varint(p.id - prevId)
  ids.write(w, p.owner)
  const spellIdx = SPELL_IDX.get(p.spell) ?? 0
  const customColor = p.color !== RECIPES[p.spell].color
  const hasCharge = p.charge > 0
  const qvy = qVel(p.vy)
  const hasVy = qvy !== 0
  w.u8(
    (p.heavy ? 1 : 0) |
      (p.lob ? 2 : 0) |
      (p.placed ? 4 : 0) |
      (hasCharge ? 8 : 0) |
      (hasVy ? 16 : 0) |
      (customColor ? 32 : 0),
  )
  w.u8(spellIdx)
  if (customColor) w.str(p.color)
  const qx = qPos(p.x)
  const qy = qPos(p.y)
  const qz = qPos(p.z)
  const qvx = qVel(p.vx)
  const qvz = qVel(p.vz)
  const qr = qRad(p.r)
  const qSplash = qRad(p.splash)
  const lifeMs = qMs(p.life)
  const chargeQ = hasCharge ? qUnit1000(p.charge) : 0
  w.i16(qx)
  w.i16(qy)
  w.i16(qz)
  w.i16(qvx)
  w.i16(qvz)
  if (hasVy) w.i16(qvy)
  w.u16(qr)
  w.u16(qSplash)
  w.varuint(lifeMs)
  if (hasCharge) w.u16(chargeQ)
  const out: Projectile = {
    id: p.id,
    owner: p.owner,
    spell: p.spell,
    color: customColor ? p.color : RECIPES[p.spell].color,
    heavy: !!p.heavy,
    charge: chargeQ / 1000,
    x: qx / POS_SCALE,
    y: qy / POS_SCALE,
    z: qz / POS_SCALE,
    vx: qvx / VEL_SCALE,
    vy: qvy / VEL_SCALE,
    vz: qvz / VEL_SCALE,
    r: qr / RAD_SCALE,
    life: lifeMs / 1000,
    power: 0,
    splash: qSplash / RAD_SCALE,
  }
  if (p.lob) out.lob = true
  if (p.placed) out.placed = true
  return out
}

function readProjectile(r: Reader, prevId: number, ids: IdCodec): Projectile {
  const id = prevId + r.varint()
  const owner = ids.read(r)
  const flags = r.u8()
  const spell = SPELLS[r.u8()] ?? 'ink'
  const color = flags & 32 ? r.str() : RECIPES[spell].color
  const x = r.i16() / POS_SCALE
  const y = r.i16() / POS_SCALE
  const z = r.i16() / POS_SCALE
  const vx = r.i16() / VEL_SCALE
  const vz = r.i16() / VEL_SCALE
  const vy = flags & 16 ? r.i16() / VEL_SCALE : 0
  const rVal = r.u16() / RAD_SCALE
  const splash = r.u16() / RAD_SCALE
  const life = r.varuint() / 1000
  const charge = flags & 8 ? r.u16() / 1000 : 0
  const out: Projectile = {
    id,
    owner,
    spell,
    color,
    heavy: !!(flags & 1),
    charge,
    x,
    y,
    z,
    vx,
    vy,
    vz,
    r: rVal,
    life,
    power: 0,
    splash,
  }
  if (flags & 2) out.lob = true
  if (flags & 4) out.placed = true
  return out
}

function predictProjectile(prev: Projectile, dt: number): Projectile {
  const out: Projectile = {
    ...prev,
    x: prev.x + prev.vx * dt,
    y: prev.lob ? prev.y + prev.vy * dt - 14 * dt * dt : prev.y,
    z: prev.z + prev.vz * dt,
    vy: prev.lob ? prev.vy - 28 * dt : prev.vy,
    life: Math.max(0, prev.life - dt),
  }
  return out
}
function projectileMatchesPredicted(actual: Projectile, pred: Projectile) {
  return (
    actual.owner === pred.owner &&
    actual.spell === pred.spell &&
    actual.color === pred.color &&
    !!actual.heavy === !!pred.heavy &&
    !!actual.lob === !!pred.lob &&
    !!actual.placed === !!pred.placed &&
    Math.abs(actual.vx - pred.vx) < 0.02 &&
    Math.abs(actual.vz - pred.vz) < 0.02 &&
    Math.abs(actual.vy - pred.vy) < 0.05 &&
    Math.abs(actual.x - pred.x) < 0.02 &&
    Math.abs(actual.y - pred.y) < 0.02 &&
    Math.abs(actual.z - pred.z) < 0.02 &&
    Math.abs(actual.life - pred.life) < 0.01 &&
    Math.abs(actual.r - pred.r) < 0.005 &&
    Math.abs(actual.splash - pred.splash) < 0.005
  )
}

function writeHazard(w: Writer, h: Hazard, prevId: number, ids: IdCodec): Hazard {
  w.varint(h.id - prevId)
  ids.write(w, h.owner)
  const kindIdx = HAZARD_IDX.get(h.kind) ?? 0
  const spellIdx = SPELL_IDX.get(h.spell) ?? 0
  const customColor = h.color !== RECIPES[h.spell].color
  const hasCharge = h.charge > 0
  // The kind's fourth bit rides above the flags.
  w.u8(
    (kindIdx & 7) |
      ((kindIdx & 8) << 3) |
      (h.heavy ? 8 : 0) |
      (hasCharge ? 16 : 0) |
      (customColor ? 32 : 0) |
      (h.raft ? 128 : 0),
  )
  w.u8(spellIdx)
  if (h.raft) w.u8(h.raft.page)
  if (customColor) w.str(h.color)
  const qx = qPos(h.x)
  const qz = qPos(h.z)
  const qr = qRad(h.r)
  const qAng = qAngle(h.dx, h.dz)
  const durMs = qMs(h.duration)
  const lifeMs = qMs(h.life)
  const chargeQ = hasCharge ? qUnit1000(h.charge) : 0
  w.i16(qx)
  w.i16(qz)
  w.u16(qr)
  w.i16(qAng)
  w.varuint(durMs)
  w.varuint(lifeMs)
  if (hasCharge) w.u16(chargeQ)
  const ang = qAng / ANGLE_SCALE
  return {
    ...(h.raft && { raft: { page: h.raft.page, x: 0, z: 0 } }),
    id: h.id,
    owner: h.owner,
    kind: h.kind,
    spell: h.spell,
    color: customColor ? h.color : RECIPES[h.spell].color,
    x: qx / POS_SCALE,
    z: qz / POS_SCALE,
    r: qr / RAD_SCALE,
    dx: Math.sin(ang),
    dz: Math.cos(ang),
    duration: durMs / 1000,
    life: lifeMs / 1000,
    heavy: !!h.heavy,
    charge: chargeQ / 1000,
    power: 0,
  }
}

function readHazard(r: Reader, prevId: number, ids: IdCodec): Hazard {
  const id = prevId + r.varint()
  const owner = ids.read(r)
  const flags = r.u8()
  const kind = HAZARDS[(flags & 7) | ((flags >> 3) & 8)] ?? 'meteor'
  const spell = SPELLS[r.u8()] ?? 'ink'
  const raft = flags & 128 ? { page: r.u8() & 3, x: 0, z: 0 } : undefined
  const color = flags & 32 ? r.str() : RECIPES[spell].color
  const x = r.i16() / POS_SCALE
  const z = r.i16() / POS_SCALE
  const rVal = r.u16() / RAD_SCALE
  const ang = r.i16() / ANGLE_SCALE
  const duration = r.varuint() / 1000
  const life = r.varuint() / 1000
  const charge = flags & 16 ? r.u16() / 1000 : 0
  return {
    ...(raft && { raft }),
    id,
    owner,
    kind,
    spell,
    color,
    x,
    z,
    r: rVal,
    dx: Math.sin(ang),
    dz: Math.cos(ang),
    duration,
    life,
    heavy: !!(flags & 8),
    charge,
    power: 0,
  }
}

function writeField(w: Writer, f: Field, prevId: number, gameTime: number, ids: IdCodec): Field {
  w.varint(f.id - prevId)
  ids.write(w, f.owner)
  const kindIdx = FIELD_IDX.get(f.kind) ?? 0
  const spellIdx = SPELL_IDX.get(f.spell) ?? 0
  const hasTurn = f.turn !== undefined
  const customColor = f.color !== RECIPES[f.spell].color
  w.u8(kindIdx | (hasTurn ? 8 : 0) | (customColor ? 16 : 0) | (f.spent ? 32 : 0) | (f.raft ? 64 : 0))
  w.u8(spellIdx)
  if (f.raft) w.u8(f.raft.page)
  if (customColor) w.str(f.color)
  const qx = qPos(f.x)
  const qz = qPos(f.z)
  const qr = qRad(f.r)
  const qT = hasTurn ? qTurn(f.turn!) : 0
  const durMs = qMs(f.duration)
  const lifeMs = qMs(f.life)
  w.i16(qx)
  w.i16(qz)
  w.u16(qr)
  if (hasTurn) w.i16(qT)
  w.varuint(durMs)
  w.varuint(lifeMs)
  const duration = durMs / 1000
  const life = lifeMs / 1000
  const out: Field = {
    id: f.id,
    owner: f.owner,
    kind: f.kind,
    spell: f.spell,
    color: customColor ? f.color : RECIPES[f.spell].color,
    x: qx / POS_SCALE,
    z: qz / POS_SCALE,
    r: qr / RAD_SCALE,
    time: gameTime - (duration - life),
    duration,
    life,
  }
  if (hasTurn) out.turn = qT / ANGLE_SCALE
  if (f.spent) out.spent = true
  if (f.raft) out.raft = { page: f.raft.page, x: 0, z: 0 }
  return out
}

function readField(r: Reader, prevId: number, gameTime: number, ids: IdCodec): Field {
  const id = prevId + r.varint()
  const owner = ids.read(r)
  const flags = r.u8()
  const kind = FIELD_KINDS[flags & 7] ?? 'water'
  const spell = SPELLS[r.u8()] ?? 'ink'
  const page = flags & 64 ? r.u8() & 3 : -1
  const color = flags & 16 ? r.str() : RECIPES[spell].color
  const x = r.i16() / POS_SCALE
  const z = r.i16() / POS_SCALE
  const rVal = r.u16() / RAD_SCALE
  const turn = flags & 8 ? r.i16() / ANGLE_SCALE : undefined
  const duration = r.varuint() / 1000
  const life = r.varuint() / 1000
  const out: Field = {
    id,
    owner,
    kind,
    spell,
    color,
    x,
    z,
    r: rVal,
    time: gameTime - (duration - life),
    duration,
    life,
  }
  if (turn !== undefined) out.turn = turn
  if (flags & 32) out.spent = true
  if (page >= 0) out.raft = { page, x: 0, z: 0 }
  return out
}

function writeBitset(w: Writer, bits: readonly boolean[]) {
  const byteLen = (bits.length + 7) >> 3
  w.ensure(byteLen)
  let pos = w.pos
  const buf = w.buf
  for (let i = 0; i < byteLen; i++) buf[pos + i] = 0
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) buf[pos + (i >> 3)] |= 1 << (i & 7)
  }
  w.pos = pos + byteLen
}
function readBitset(r: Reader, count: number): Uint8Array {
  const byteLen = (count + 7) >> 3
  if (r.pos + byteLen > r.len) throw RangeError('Truncated bitset')
  const slice = r.buf.subarray(r.pos, r.pos + byteLen)
  r.pos += byteLen
  return slice
}

// Actors and timed collections keep survivors in spawn order and append newcomers.
function planOrderedDelta<T extends { id: number | string }>(
  prev: readonly { id: T['id'] }[],
  curr: readonly T[],
) {
  const survived = Array.from({ length: prev.length }, () => false)
  const pairs: { prevIdx: number; item: T }[] = []
  let pi = 0
  let ci = 0
  while (pi < prev.length && ci < curr.length) {
    const pid = prev[pi].id
    const cid = curr[ci].id
    if (pid === cid) {
      survived[pi] = true
      pairs.push({ prevIdx: pi, item: curr[ci] })
      pi++
      ci++
    } else {
      // Check if curr[ci] exists later in prev (i.e. prev[pi] died).
      let found = -1
      for (let k = pi + 1; k < prev.length; k++) {
        if (prev[k].id === cid) {
          found = k
          break
        }
      }
      if (found >= 0) {
        pi = found
      } else {
        break
      }
    }
  }
  // Remaining curr[ci..] must all be new (not in prev).
  for (let k = ci; k < curr.length; k++) {
    for (let j = 0; j < prev.length; j++) {
      if (prev[j].id === curr[k].id) return null // reordered -> fall back to full list
    }
  }
  return { survived, pairs, addedStart: ci, allSurvived: pairs.length === prev.length }
}

// ---------------------------------------------------------------------------
// Paint, Damage, Events
// ---------------------------------------------------------------------------
function writePaintList(w: Writer, list: readonly Paint[]) {
  w.varuint(list.length)
  let prevId = 0
  for (const p of list) {
    w.varint(p.id - prevId)
    prevId = p.id
    const spellIdx = SPELL_IDX.get(p.spell) ?? 0
    const hasTurn = p.turn !== undefined
    const customColor = p.color !== RECIPES[p.spell].color
    const hasExt = !!p.death || !hasTurn || customColor
    w.u8(spellIdx | (hasExt ? 128 : 0))
    if (hasExt) {
      w.u8((p.death ? 1 : 0) | (hasTurn ? 2 : 0) | (customColor ? 4 : 0))
      if (customColor) w.str(p.color)
    }
    w.i16(qPos(p.x))
    w.i16(qPos(p.z))
    w.u16(qRad(p.r))
    if (hasTurn) w.i16(qTurn(p.turn!))
  }
}
function readPaintList(r: Reader, gameTime: number): Paint[] {
  const n = r.varuint()
  const out: Paint[] = []
  let prevId = 0
  for (let i = 0; i < n; i++) {
    const id = prevId + r.varint()
    prevId = id
    const sb = r.u8()
    const spell = SPELLS[sb & 127] ?? 'ink'
    let death = false
    let hasTurn = true
    let color = RECIPES[spell].color
    if (sb & 128) {
      const ext = r.u8()
      death = !!(ext & 1)
      hasTurn = !!(ext & 2)
      if (ext & 4) color = r.str()
    }
    const x = r.i16() / POS_SCALE
    const z = r.i16() / POS_SCALE
    const rVal = r.u16() / RAD_SCALE
    const turn = hasTurn ? r.i16() / ANGLE_SCALE : undefined
    const item: Paint = { id, x, z, r: rVal, color, owner: '', spell, time: gameTime }
    if (turn !== undefined) item.turn = turn
    if (death) item.death = true
    out.push(item)
  }
  return out
}

function writeDamage(w: Writer, damage: Record<number, number>) {
  const keys = Object.keys(damage)
  if (!keys.length) {
    w.u8(0)
    return
  }
  const nums = keys.map(Number).sort((a, b) => a - b)
  w.varuint(nums.length)
  let prev = 0
  for (const id of nums) {
    w.varuint(id - prev)
    prev = id
    w.varuint(Math.max(0, Math.round(damage[id])))
  }
}
function readDamage(r: Reader): Record<number, number> {
  const n = r.varuint()
  const out: Record<number, number> = {}
  let prev = 0
  for (let i = 0; i < n; i++) {
    const id = prev + r.varuint()
    prev = id
    out[id] = r.varuint()
  }
  return out
}

function writeEvents(w: Writer, events: readonly GameEvent[], ids: IdCodec) {
  w.varuint(events.length)
  let prevId = 0
  for (const e of events) {
    w.varint(e.id - prevId)
    prevId = e.id
    const kindIdx = EVENT_IDX.get(e.kind) ?? 0
    const spellIdx = SPELL_IDX.get(e.spell) ?? 0
    const hasPos = e.x !== 0 || e.z !== 0
    const hasY = e.y !== 0
    const hasDir = e.dx !== 0 || e.dz !== 0
    const customColor = e.color !== RECIPES[e.spell].color
    const extMask =
      (Math.abs(e.r - 1) >= 1e-4 ? 1 : 0) |
      (e.target !== undefined ? 2 : 0) |
      (e.block !== undefined ? 4 : 0) |
      (e.heavy ? 8 : 0) |
      (e.charge !== undefined ? 16 : 0) |
      (e.value !== undefined ? 32 : 0) |
      (e.hazard !== undefined ? 64 : 0) |
      (e.friendly ? 128 : 0) |
      (e.shock ? 256 : 0) |
      (e.small ? 512 : 0) |
      (e.castSpell !== undefined ? 1024 : 0) |
      (customColor ? 2048 : 0) |
      (e.weak ? 4096 : 0) |
      (e.resist ? 8192 : 0)

    w.u8(
      Math.min(kindIdx, 15) | (hasPos ? 16 : 0) | (hasY ? 32 : 0) | (hasDir ? 64 : 0) | (extMask ? 128 : 0),
    )
    if (kindIdx >= 15) w.u8(kindIdx - 15)
    ids.write(w, e.owner)
    w.u8(spellIdx)
    if (hasPos) {
      w.i16(qPos(e.x))
      w.i16(qPos(e.z))
    }
    if (hasY) w.i16(qPos(e.y))
    if (hasDir) w.i16(qAngle(e.dx, e.dz))
    if (extMask) {
      w.u16(extMask)
      if (extMask & 1) w.u16(qRad(e.r))
      if (extMask & 2) ids.write(w, e.target!)
      if (extMask & 4) w.varuint(e.block!)
      if (extMask & 16) w.u16(qUnit1000(e.charge!))
      if (extMask & 32) w.varuint(Math.max(0, Math.round(e.value! * VAL_SCALE)))
      if (extMask & 64) w.u8(HAZARD_IDX.get(e.hazard!) ?? 0)
      if (extMask & 1024) w.u8(SPELL_IDX.get(e.castSpell!) ?? 0)
      if (extMask & 2048) w.str(e.color)
    }
  }
}

function readEvents(r: Reader, ids: IdCodec): GameEvent[] {
  const n = r.varuint()
  const out: GameEvent[] = []
  let prevId = 0
  for (let i = 0; i < n; i++) {
    const id = prevId + r.varint()
    prevId = id
    const hb = r.u8()
    const kind = EVENT_KINDS[(hb & 15) === 15 ? 15 + r.u8() : hb & 15] ?? 'cast'
    const owner = ids.read(r)
    const spell = SPELLS[r.u8()] ?? 'ink'
    let x = 0
    let z = 0
    if (hb & 16) {
      x = r.i16() / POS_SCALE
      z = r.i16() / POS_SCALE
    }
    const y = hb & 32 ? r.i16() / POS_SCALE : 0
    let dx = 0
    let dz = 0
    if (hb & 64) {
      const ang = r.i16() / ANGLE_SCALE
      dx = Math.sin(ang)
      dz = Math.cos(ang)
    }
    let rVal = 1
    let color = RECIPES[spell].color
    const ev: GameEvent = { id, kind, owner, spell, color, x, y, z, dx, dz, r: rVal }
    if (hb & 128) {
      const ext = r.u16()
      if (ext & 1) ev.r = r.u16() / RAD_SCALE
      if (ext & 2) ev.target = ids.read(r)
      if (ext & 4) ev.block = r.varuint()
      if (ext & 8) ev.heavy = true
      if (ext & 16) ev.charge = r.u16() / 1000
      if (ext & 32) ev.value = r.varuint() / VAL_SCALE
      if (ext & 64) ev.hazard = HAZARDS[r.u8()] ?? 'meteor'
      if (ext & 128) ev.friendly = true
      if (ext & 256) ev.shock = true
      if (ext & 512) ev.small = true
      if (ext & 1024) ev.castSpell = SPELLS[r.u8()] ?? 'ink'
      if (ext & 2048) ev.color = r.str()
      if (ext & 4096) ev.weak = true
      if (ext & 8192) ev.resist = true
    }
    out.push(ev)
  }
  return out
}

// ---------------------------------------------------------------------------
// Swarm SoA Keyframe & Closed-Loop 2nd-Order Predictive Delta
// ---------------------------------------------------------------------------
type SwarmCache = {
  count: number
  ids: Uint32Array
  qx: Int16Array
  qz: Int16Array
  qdx: Int32Array
  qdz: Int32Array
  qy: Int8Array
  flags: Uint8Array
  dx: Float32Array
  dz: Float32Array
}
// Most rooms never spawn a swarm. Grow the two buffers on first use.
function createSwarmCache(cap = 0): SwarmCache {
  return {
    count: 0,
    ids: new Uint32Array(cap),
    qx: new Int16Array(cap),
    qz: new Int16Array(cap),
    qdx: new Int32Array(cap),
    qdz: new Int32Array(cap),
    qy: new Int8Array(cap),
    flags: new Uint8Array(cap),
    dx: new Float32Array(cap),
    dz: new Float32Array(cap),
  }
}
function ensureSwarmCap(c: SwarmCache, need: number) {
  if (need <= c.ids.length) return
  let cap = Math.max(c.ids.length, 64)
  while (cap < need) cap *= 2
  if (need <= SWARM_LIMIT) cap = Math.min(cap, SWARM_LIMIT)
  const grow = <T extends Uint32Array | Int32Array | Int16Array | Int8Array | Uint8Array | Float32Array>(
    arr: T,
    Ctor: new (n: number) => T,
  ) => {
    const next = new Ctor(cap)
    next.set(arr)
    return next
  }
  c.ids = grow(c.ids, Uint32Array)
  c.qx = grow(c.qx, Int16Array)
  c.qz = grow(c.qz, Int16Array)
  c.qdx = grow(c.qdx, Int32Array)
  c.qdz = grow(c.qdz, Int32Array)
  c.qy = grow(c.qy, Int8Array)
  c.flags = grow(c.flags, Uint8Array)
  c.dx = grow(c.dx, Float32Array)
  c.dz = grow(c.dz, Float32Array)
}

// Reusable scratch arrays for swarm encoding (avoids per-frame allocation)
let scratchDdx = new Int32Array(SWARM_LIMIT)
let scratchDdz = new Int32Array(SWARM_LIMIT)
let scratchSurvPrev = new Int32Array(SWARM_LIMIT)
let scratchSurvCurr = new Int32Array(SWARM_LIMIT)
let scratchIds = new Uint32Array(SWARM_LIMIT)
let scratchFlags = new Uint8Array(SWARM_LIMIT)
let scratchQy = new Int8Array(SWARM_LIMIT)
function ensureScratch(n: number) {
  if (n <= scratchDdx.length) return
  let cap = scratchDdx.length
  while (cap < n) cap *= 2
  scratchDdx = new Int32Array(cap)
  scratchDdz = new Int32Array(cap)
  scratchSurvPrev = new Int32Array(cap)
  scratchSurvCurr = new Int32Array(cap)
  scratchIds = new Uint32Array(cap)
  scratchFlags = new Uint8Array(cap)
  scratchQy = new Int8Array(cap)
}

function makeRoach(
  id: number,
  qx: number,
  qz: number,
  qy: number,
  vx: number,
  vz: number,
  dx: number,
  dz: number,
  flags: number,
): Roach {
  return {
    kind: 'roach',
    scale: roach.scale,
    id: 'mob-' + id,
    x: qx / POS_SCALE,
    z: qz / POS_SCALE,
    y: qy / ROACH_Y_SCALE,
    vx,
    vy: 0,
    vz,
    dx,
    dz,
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
  }
}

function writeFullSwarm(
  w: Writer,
  swarm: readonly Roach[],
  startIdx: number,
  baseId: number,
  outCache: SwarmCache | null,
  cacheOffset: number,
) {
  const n = swarm.length - startIdx
  w.varuint(n)
  if (!n) return
  ensureScratch(n)
  if (outCache) ensureSwarmCap(outCache, cacheOffset + n)

  let ascending = true
  let prevId = baseId
  let nonZeroY = 0
  let flagRuns = 1
  let lastFlag = -1
  for (let i = 0; i < n; i++) {
    const a = swarm[startIdx + i]
    const id = mobIdNum(a.id)
    scratchIds[i] = id
    if (id <= prevId) ascending = false
    prevId = id
    const qy = qI8(a.y * ROACH_Y_SCALE)
    scratchQy[i] = qy
    if (qy !== 0) nonZeroY++
    const fl = encodeRoachFlags(a)
    scratchFlags[i] = fl
    if (i > 0 && fl !== lastFlag) flagRuns++
    lastFlag = fl
  }

  const hasY = nonZeroY > 0
  const sparseY = hasY && nonZeroY * 3 < n
  const rleFlags = flagRuns * 2 + 2 < n
  w.u8((ascending ? 1 : 0) | (hasY ? 2 : 0) | (sparseY ? 4 : 0) | (rleFlags ? 8 : 0))

  // 1. IDs: RLE (gap, consecutive_+1_run) when strictly ascending
  if (ascending) {
    let i = 0
    let last = baseId
    while (i < n) {
      const firstId = scratchIds[i]
      const gap = firstId - last
      let run = 1
      while (i + run < n && scratchIds[i + run] === firstId + run) run++
      w.varuint(gap)
      w.varuint(run)
      last = firstId + run - 1
      i += run
    }
  } else {
    let last = baseId
    for (let i = 0; i < n; i++) {
      const id = scratchIds[i]
      w.varint(id - last)
      last = id
    }
  }

  // 2. Positions: byte-transposed x_hi[], x_lo[], z_hi[], z_lo[] (scale 512)
  // 3. Velocities: vx[], vz[] (int8, scale 10)
  w.ensure(n * 6)
  const buf = w.buf
  const offXHi = w.pos
  const offXLo = offXHi + n
  const offZHi = offXLo + n
  const offZLo = offZHi + n
  const offVx = offZLo + n
  const offVz = offVx + n
  for (let i = 0; i < n; i++) {
    const a = swarm[startIdx + i]
    const qx = qPos(a.x)
    const qz = qPos(a.z)
    const qvx = qI8(a.vx * ROACH_V_SCALE)
    const qvz = qI8(a.vz * ROACH_V_SCALE)
    buf[offXHi + i] = (qx >> 8) & 0xff
    buf[offXLo + i] = qx & 0xff
    buf[offZHi + i] = (qz >> 8) & 0xff
    buf[offZLo + i] = qz & 0xff
    buf[offVx + i] = qvx & 0xff
    buf[offVz + i] = qvz & 0xff
    if (outCache) {
      const ci = cacheOffset + i
      const vxQ = qvx / ROACH_V_SCALE
      const vzQ = qvz / ROACH_V_SCALE
      const speed = Math.sqrt(vxQ * vxQ + vzQ * vzQ) || 1
      outCache.ids[ci] = scratchIds[i]
      outCache.qx[ci] = qx
      outCache.qz[ci] = qz
      outCache.qdx[ci] = qI16(vxQ * NOMINAL_DT * POS_SCALE)
      outCache.qdz[ci] = qI16(vzQ * NOMINAL_DT * POS_SCALE)
      outCache.qy[ci] = scratchQy[i]
      outCache.flags[ci] = scratchFlags[i]
      outCache.dx[ci] = vxQ / speed
      outCache.dz[ci] = vzQ / speed
    }
  }
  w.pos = offVz + n

  // 4. Elevation y (omitted when all 0, sparse when rare, dense otherwise)
  if (hasY) {
    if (sparseY) {
      w.varuint(nonZeroY)
      let prev = 0
      for (let i = 0; i < n; i++) {
        if (scratchQy[i] !== 0) {
          w.varuint(i - prev)
          prev = i
          w.i8(scratchQy[i])
        }
      }
    } else {
      w.ensure(n)
      w.buf.set(scratchQy.subarray(0, n), w.pos)
      w.pos += n
    }
  }

  // 5. Flags (RLE or dense)
  if (rleFlags) {
    let i = 0
    while (i < n) {
      const val = scratchFlags[i]
      let run = 1
      while (i + run < n && scratchFlags[i + run] === val) run++
      w.varuint(run)
      w.u8(val)
      i += run
    }
  } else {
    w.ensure(n)
    w.buf.set(scratchFlags.subarray(0, n), w.pos)
    w.pos += n
  }
}

function readFullSwarm(
  r: Reader,
  baseId: number,
  outBugs: Roach[],
  outCache: SwarmCache | null,
  cacheOffset: number,
): number {
  const n = r.varuint()
  if (!n) return 0
  ensureScratch(n)
  if (outCache) ensureSwarmCap(outCache, cacheOffset + n)

  const sf = r.u8()
  const ascending = !!(sf & 1)
  const hasY = !!(sf & 2)
  const sparseY = !!(sf & 4)
  const rleFlags = !!(sf & 8)

  if (ascending) {
    let i = 0
    let last = baseId
    while (i < n) {
      const gap = r.varuint()
      const run = r.varuint()
      if (run <= 0 || i + run > n) throw RangeError('Invalid swarm ID RLE')
      const start = last + gap
      for (let k = 0; k < run; k++) scratchIds[i++] = start + k
      last = start + run - 1
    }
  } else {
    let last = baseId
    for (let i = 0; i < n; i++) {
      last += r.varint()
      scratchIds[i] = last
    }
  }

  if (r.pos + n * 6 > r.len) throw RangeError('Truncated swarm positions')
  const buf = r.buf
  const offXHi = r.pos
  const offXLo = offXHi + n
  const offZHi = offXLo + n
  const offZLo = offZHi + n
  const offVx = offZLo + n
  const offVz = offVx + n
  r.pos = offVz + n

  if (!hasY) {
    scratchQy.fill(0, 0, n)
  } else if (sparseY) {
    scratchQy.fill(0, 0, n)
    const count = r.varuint()
    let prev = 0
    for (let i = 0; i < count; i++) {
      prev += r.varuint()
      if (prev >= n) throw RangeError('Invalid sparse y index')
      scratchQy[prev] = r.i8()
    }
  } else {
    if (r.pos + n > r.len) throw RangeError('Truncated swarm y')
    for (let i = 0; i < n; i++) {
      const b = buf[r.pos + i]
      scratchQy[i] = b > 127 ? b - 256 : b
    }
    r.pos += n
  }

  if (rleFlags) {
    let i = 0
    while (i < n) {
      const run = r.varuint()
      const val = r.u8()
      if (run <= 0 || i + run > n) throw RangeError('Invalid swarm flags RLE')
      scratchFlags.fill(val, i, i + run)
      i += run
    }
  } else {
    if (r.pos + n > r.len) throw RangeError('Truncated swarm flags')
    scratchFlags.set(buf.subarray(r.pos, r.pos + n), 0)
    r.pos += n
  }

  for (let i = 0; i < n; i++) {
    const id = scratchIds[i]
    const qx = ((buf[offXHi + i] << 24) >> 16) | buf[offXLo + i]
    const qz = ((buf[offZHi + i] << 24) >> 16) | buf[offZLo + i]
    const vxByte = buf[offVx + i]
    const vzByte = buf[offVz + i]
    const vx = (vxByte > 127 ? vxByte - 256 : vxByte) / ROACH_V_SCALE
    const vz = (vzByte > 127 ? vzByte - 256 : vzByte) / ROACH_V_SCALE
    const speed = Math.sqrt(vx * vx + vz * vz) || 1
    const dx = vx / speed
    const dz = vz / speed
    const qy = scratchQy[i]
    const fl = scratchFlags[i]
    outBugs.push(makeRoach(id, qx, qz, qy, vx, vz, dx, dz, fl))
    if (outCache) {
      const ci = cacheOffset + i
      outCache.ids[ci] = id
      outCache.qx[ci] = qx
      outCache.qz[ci] = qz
      outCache.qdx[ci] = qI16(vx * NOMINAL_DT * POS_SCALE)
      outCache.qdz[ci] = qI16(vz * NOMINAL_DT * POS_SCALE)
      outCache.qy[ci] = qy
      outCache.flags[ci] = fl
      outCache.dx[ci] = dx
      outCache.dz[ci] = dz
    }
  }
  return n
}

function chooseResidualMode(arr: Int32Array, n: number): number {
  let allZero = true
  let escNibble = 0
  for (let i = 0; i < n; i++) {
    const v = arr[i]
    if (v !== 0) {
      allZero = false
      if (v < -7 || v > 7) escNibble++
    }
  }
  if (allZero) return 0
  // Only pack 4-bit nibbles when almost all residuals are tiny (e.g. steady rush),
  // where packing shrinks both raw bytes and post-deflate size.
  return escNibble * 10 <= n ? 1 : 2
}

function writeResiduals(w: Writer, arr: Int32Array, n: number, mode: number) {
  if (mode === 0) return
  if (mode === 1) {
    const packedLen = (n + 1) >> 1
    w.ensure(packedLen)
    const buf = w.buf
    let p = w.pos
    for (let i = 0; i < n; i += 2) {
      const v0 = arr[i]
      const lo = v0 >= -7 && v0 <= 7 ? v0 + 8 : 0
      let hi = 8
      if (i + 1 < n) {
        const v1 = arr[i + 1]
        hi = v1 >= -7 && v1 <= 7 ? v1 + 8 : 0
      }
      buf[p++] = lo | (hi << 4)
    }
    w.pos = p
    for (let i = 0; i < n; i++) {
      const v = arr[i]
      if (v < -7 || v > 7) w.varint(v)
    }
    return
  }
  w.ensure(n)
  const buf = w.buf
  let p = w.pos
  for (let i = 0; i < n; i++) {
    const v = arr[i]
    buf[p++] = v >= -127 && v <= 127 ? v & 0xff : 0x80
  }
  w.pos = p
  for (let i = 0; i < n; i++) {
    const v = arr[i]
    if (v < -127 || v > 127) w.varint(v)
  }
}

function readResiduals(r: Reader, out: Int32Array, n: number, mode: number) {
  if (mode === 0) {
    out.fill(0, 0, n)
    return
  }
  if (mode === 1) {
    const packedLen = (n + 1) >> 1
    if (r.pos + packedLen > r.len) throw RangeError('Truncated nibble residuals')
    const buf = r.buf
    const start = r.pos
    r.pos += packedLen
    for (let i = 0; i < n; i++) {
      const byte = buf[start + (i >> 1)]
      const nib = (i & 1) === 0 ? byte & 0xf : (byte >> 4) & 0xf
      out[i] = nib === 0 ? 0x7fffffff : nib - 8
    }
    for (let i = 0; i < n; i++) {
      if (out[i] === 0x7fffffff) out[i] = r.varint()
    }
    return
  }
  if (r.pos + n > r.len) throw RangeError('Truncated int8 residuals')
  const buf = r.buf
  const start = r.pos
  r.pos += n
  for (let i = 0; i < n; i++) {
    const b = buf[start + i]
    out[i] = b === 0x80 ? 0x7fffffff : b > 127 ? b - 256 : b
  }
  for (let i = 0; i < n; i++) {
    if (out[i] === 0x7fffffff) out[i] = r.varint()
  }
}

function writeDeltaSwarm(w: Writer, swarm: readonly Roach[], prev: SwarmCache, next: SwarmCache, dt: number) {
  const prevN = prev.count
  const currN = swarm.length
  if (currN === 0) {
    w.u8(0) // !isFull, !allAlive, !hasAdded, !hasSurvivors
    next.count = 0
    return
  }
  if (prevN === 0) {
    w.u8(1) // isFull
    writeFullSwarm(w, swarm, 0, 0, next, 0)
    next.count = currN
    return
  }
  ensureScratch(Math.max(prevN, currN))
  ensureSwarmCap(next, currN)

  // O(N) two-pointer merge on strictly ascending numeric IDs
  let pi = 0
  let ci = 0
  let sCount = 0
  let valid = true
  let lastCurrId = 0
  const lastPrevId = prev.ids[prevN - 1]
  while (ci < currN) {
    const cid = mobIdNum(swarm[ci].id)
    if (cid <= lastCurrId) {
      valid = false
      break
    }
    lastCurrId = cid
    if (pi < prevN) {
      while (pi < prevN && prev.ids[pi] < cid) pi++
      if (pi < prevN && prev.ids[pi] === cid) {
        scratchSurvPrev[sCount] = pi
        scratchSurvCurr[sCount] = ci
        sCount++
        pi++
        ci++
        continue
      }
      if (cid <= lastPrevId) {
        // Inserted an ID below tail of previous swarm -> fall back to full
        valid = false
        break
      }
    }
    break
  }
  if (valid) {
    for (let k = ci + 1; k < currN; k++) {
      const cid = mobIdNum(swarm[k].id)
      if (cid <= lastCurrId) {
        valid = false
        break
      }
      lastCurrId = cid
    }
  }
  if (!valid) {
    w.u8(1) // isFull
    writeFullSwarm(w, swarm, 0, 0, next, 0)
    next.count = currN
    return
  }

  const addedStart = ci
  const addedCount = currN - addedStart
  const allAlive = sCount === prevN
  const hasSurvivors = sCount > 0
  const hasAdded = addedCount > 0
  w.u8((allAlive ? 2 : 0) | (hasAdded ? 4 : 0) | (hasSurvivors ? 8 : 0))

  if (hasSurvivors) {
    if (!allAlive) {
      const byteLen = (prevN + 7) >> 3
      w.ensure(byteLen)
      const buf = w.buf
      const base = w.pos
      buf.fill(0, base, base + byteLen)
      for (let s = 0; s < sCount; s++) {
        const idx = scratchSurvPrev[s]
        buf[base + (idx >> 3)] |= 1 << (idx & 7)
      }
      w.pos = base + byteLen
    }

    let yDiffCount = 0
    let flagDiffCount = 0
    const invDt = dt > 0 ? 1 / (POS_SCALE * dt) : 0
    for (let s = 0; s < sCount; s++) {
      const pIdx = scratchSurvPrev[s]
      const a = swarm[scratchSurvCurr[s]]
      const qx = qPos(a.x)
      const qz = qPos(a.z)
      const predX = prev.qx[pIdx] + prev.qdx[pIdx]
      const predZ = prev.qz[pIdx] + prev.qdz[pIdx]
      scratchDdx[s] = qx - predX
      scratchDdz[s] = qz - predZ

      const qy = qI8(a.y * ROACH_Y_SCALE)
      const fl = encodeRoachFlags(a)
      scratchQy[s] = qy
      scratchFlags[s] = fl
      if (qy !== prev.qy[pIdx]) yDiffCount++
      if (fl !== prev.flags[pIdx]) flagDiffCount++

      const newQdx = qx - prev.qx[pIdx]
      const newQdz = qz - prev.qz[pIdx]
      next.ids[s] = prev.ids[pIdx]
      next.qx[s] = qx
      next.qz[s] = qz
      next.qdx[s] = newQdx
      next.qdz[s] = newQdz
      next.qy[s] = qy
      next.flags[s] = fl
      if (newQdx !== 0 || newQdz !== 0) {
        const vx = newQdx * invDt
        const vz = newQdz * invDt
        const speed = Math.sqrt(vx * vx + vz * vz) || 1
        next.dx[s] = vx / speed
        next.dz[s] = vz / speed
      } else {
        next.dx[s] = prev.dx[pIdx]
        next.dz[s] = prev.dz[pIdx]
      }
    }

    const xMode = chooseResidualMode(scratchDdx, sCount)
    const zMode = chooseResidualMode(scratchDdz, sCount)
    w.u8(xMode | (zMode << 2) | (yDiffCount > 0 ? 16 : 0) | (flagDiffCount > 0 ? 32 : 0))
    writeResiduals(w, scratchDdx, sCount, xMode)
    writeResiduals(w, scratchDdz, sCount, zMode)

    if (yDiffCount > 0) {
      w.varuint(yDiffCount)
      let lastS = 0
      for (let s = 0; s < sCount; s++) {
        if (scratchQy[s] !== prev.qy[scratchSurvPrev[s]]) {
          w.varuint(s - lastS)
          lastS = s
          w.i8(scratchQy[s])
        }
      }
    }
    if (flagDiffCount > 0) {
      w.varuint(flagDiffCount)
      let lastS = 0
      for (let s = 0; s < sCount; s++) {
        if (scratchFlags[s] !== prev.flags[scratchSurvPrev[s]]) {
          w.varuint(s - lastS)
          lastS = s
          w.u8(scratchFlags[s])
        }
      }
    }
  }

  if (hasAdded) {
    writeFullSwarm(w, swarm, addedStart, lastPrevId, next, sCount)
  }
  next.count = sCount + addedCount
}

function readDeltaSwarm(r: Reader, prev: SwarmCache, next: SwarmCache, dt: number): Roach[] {
  const df = r.u8()
  const isFull = !!(df & 1)
  if (isFull) {
    const bugs: Roach[] = []
    next.count = readFullSwarm(r, 0, bugs, next, 0)
    return bugs
  }
  const allAlive = !!(df & 2)
  const hasAdded = !!(df & 4)
  const hasSurvivors = !!(df & 8)
  const prevN = prev.count
  const lastPrevId = prevN > 0 ? prev.ids[prevN - 1] : 0
  const bugs: Roach[] = []
  let sCount = 0

  if (hasSurvivors) {
    ensureScratch(prevN)
    if (allAlive) {
      sCount = prevN
      for (let i = 0; i < prevN; i++) scratchSurvPrev[i] = i
    } else {
      const bitset = readBitset(r, prevN)
      for (let i = 0; i < prevN; i++) {
        if (bitset[i >> 3] & (1 << (i & 7))) scratchSurvPrev[sCount++] = i
      }
    }
    ensureSwarmCap(next, sCount)
    const modes = r.u8()
    const xMode = modes & 3
    const zMode = (modes >> 2) & 3
    const hasYDiff = !!(modes & 16)
    const hasFlagDiff = !!(modes & 32)
    readResiduals(r, scratchDdx, sCount, xMode)
    readResiduals(r, scratchDdz, sCount, zMode)

    for (let s = 0; s < sCount; s++) {
      const pIdx = scratchSurvPrev[s]
      scratchQy[s] = prev.qy[pIdx]
      scratchFlags[s] = prev.flags[pIdx]
    }
    if (hasYDiff) {
      const count = r.varuint()
      let idx = 0
      for (let i = 0; i < count; i++) {
        idx += r.varuint()
        if (idx >= sCount) throw RangeError('Invalid swarm y diff index')
        scratchQy[idx] = r.i8()
      }
    }
    if (hasFlagDiff) {
      const count = r.varuint()
      let idx = 0
      for (let i = 0; i < count; i++) {
        idx += r.varuint()
        if (idx >= sCount) throw RangeError('Invalid swarm flag diff index')
        scratchFlags[idx] = r.u8()
      }
    }

    const invDt = dt > 0 ? 1 / (POS_SCALE * dt) : 0
    for (let s = 0; s < sCount; s++) {
      const pIdx = scratchSurvPrev[s]
      const id = prev.ids[pIdx]
      const qx = prev.qx[pIdx] + prev.qdx[pIdx] + scratchDdx[s]
      const qz = prev.qz[pIdx] + prev.qdz[pIdx] + scratchDdz[s]
      const newQdx = qx - prev.qx[pIdx]
      const newQdz = qz - prev.qz[pIdx]
      const qy = scratchQy[s]
      const fl = scratchFlags[s]
      let vx = 0
      let vz = 0
      let dx = prev.dx[pIdx]
      let dz = prev.dz[pIdx]
      if (newQdx !== 0 || newQdz !== 0) {
        vx = newQdx * invDt
        vz = newQdz * invDt
        const speed = Math.sqrt(vx * vx + vz * vz) || 1
        dx = vx / speed
        dz = vz / speed
      }
      next.ids[s] = id
      next.qx[s] = qx
      next.qz[s] = qz
      next.qdx[s] = newQdx
      next.qdz[s] = newQdz
      next.qy[s] = qy
      next.flags[s] = fl
      next.dx[s] = dx
      next.dz[s] = dz
      bugs.push(makeRoach(id, qx, qz, qy, vx, vz, dx, dz, fl))
    }
  }

  let added = 0
  if (hasAdded) {
    added = readFullSwarm(r, lastPrevId, bugs, next, sCount)
  }
  next.count = sCount + added
  return bugs
}

// ---------------------------------------------------------------------------
// Stateful Encoder / Decoder + Stateless encodeState / decodeMessage
// ---------------------------------------------------------------------------
type AckEntry = { id: string; seq: number; held: number }

// The stage of a Versus round travels as its place in the list, from 1. The
// plain court is 0.
const venueKey = (venue?: Place) => (venue ? PLACES.indexOf(venue) + 1 : 0)
function venueAt(n: number): Place | undefined {
  if (n > PLACES.length) throw RangeError('Unknown stage')
  return PLACES[n - 1]
}

// The run's cards and any open draft, sent whole whenever either changes.
const deckKey = ({ cards, draft }: Pick<Game, 'cards' | 'draft'>) =>
  cards.length || draft
    ? cards.join() +
      (draft
        ? '|' +
          [
            draft.offer,
            draft.spots.map((p) => qPos(p.x) + ',' + qPos(p.z)),
            Object.entries(draft.votes),
          ].join('|') +
          (draft.won ?? '')
        : '')
    : ''
function writeDeck(w: Writer, { cards, draft }: Game, ids: IdCodec) {
  w.u8(cards.length | (draft ? 128 : 0))
  for (const id of cards) w.u8(CARD_IDS.indexOf(id))
  if (!draft) return
  for (const id of draft.offer) w.u8(CARD_IDS.indexOf(id))
  for (const p of draft.spots) {
    w.i16(qPos(p.x))
    w.i16(qPos(p.z))
  }
  w.u8(draft.won ?? 255)
  const votes = Object.entries(draft.votes)
  w.u8(votes.length)
  for (const [id, side] of votes) {
    ids.write(w, id)
    w.u8(side)
  }
}
function readCard(r: Reader): CardId {
  const id = CARD_IDS[r.u8()]
  if (!id) throw RangeError('Unknown card')
  return id
}
function station(n: number): Station {
  if (n > 2) throw RangeError('Unknown station')
  return n as Station
}
function readDeck(r: Reader, ids: IdCodec) {
  const head = r.u8()
  const cards = Array.from({ length: head & 127 }, () => readCard(r))
  if (!(head & 128)) return { cards }
  const spot = (): Point => ({ x: r.i16() / POS_SCALE, z: r.i16() / POS_SCALE })
  const draft: Draft = { offer: [readCard(r), readCard(r)], spots: [spot(), spot(), spot()], votes: {} }
  const won = r.u8()
  if (won !== 255) draft.won = station(won)
  const count = r.u8()
  for (let i = 0; i < count; i++) {
    const id = ids.read(r)
    draft.votes[id] = station(r.u8())
  }
  return { cards, draft }
}

// Where the pages of a loose floor are. Both ends roll a move forward, so it
// is sent only when it changes or strays.
const qShift = (s?: Shift): Shift | undefined => s && { from: s.from, to: s.to, t: qMs(s.t) / 1000 }
const sameShift = (a?: Shift, b?: Shift) =>
  a && b ? a.from === b.from && a.to === b.to && Math.abs(a.t - b.t) < 0.003 : a === b
function writeShift(w: Writer, s?: Shift) {
  w.u8(s ? s.from | (s.to << 4) : 0xff)
  if (s) w.varuint(qMs(s.t))
}
function readShift(r: Reader): Shift | undefined {
  const head = r.u8()
  return head === 0xff ? undefined : { from: head & 7, to: (head >> 4) & 7, t: r.varuint() / 1000 }
}
const ahead = (s: Shift | undefined, dt: number) => s && rolled(s, dt)

// The match clock stands still while this clock runs. Send the whole shot
// on each frozen packet so a rejoin can pick it up without the hit event.
const STOPS = ['smash', 'combo', 'ko'] as const
function writeStop(w: Writer, ids: IdCodec, stop: Game['hitStop']) {
  w.u8(stop ? STOPS.indexOf(stop.kind) + 1 : 0)
  if (!stop) return
  w.varuint(qMs(stop.left))
  w.varuint(qMs(stop.duration))
  w.i16(qPos(stop.x))
  w.i16(qPos(stop.y))
  w.i16(qPos(stop.z))
  w.i16(qPos(stop.dx))
  w.i16(qPos(stop.dz))
  w.u8(SPELL_IDX.get(stop.spell)!)
  ids.write(w, stop.owner)
  ids.write(w, stop.target)
}
function readStop(r: Reader, ids: IdCodec): Game['hitStop'] {
  const tag = r.u8()
  if (!tag) return
  return {
    kind: STOPS[tag - 1],
    left: r.varuint() / 1000,
    duration: r.varuint() / 1000,
    x: r.i16() / POS_SCALE,
    y: r.i16() / POS_SCALE,
    z: r.i16() / POS_SCALE,
    dx: r.i16() / POS_SCALE,
    dz: r.i16() / POS_SCALE,
    spell: SPELLS[r.u8()],
    owner: ids.read(r),
    target: ids.read(r),
  }
}

export class StateEncoder {
  private w = new Writer(8192)
  private ids = new IdCodec()
  private hasPrev = false
  private mode: Mode = 'horde'
  private difficulty: Difficulty = 'normal'
  private practiceBoss = false
  private venue?: Place
  private deck = ''
  private layout = 0
  private runSeed = 0
  private timeMs = 0
  private timerMs = 0
  private wave = 0
  private remaining = 0
  private winner: string | null = null
  private acks: AckEntry[] = []
  private actors: CachedActor[] = []
  private projectiles: Projectile[] = []
  private hazards: Hazard[] = []
  private fields: Field[] = []
  private shift?: Shift
  private swarmA = createSwarmCache()
  private swarmB = createSwarmCache()
  private swarmPrev = this.swarmA

  reset() {
    this.hasPrev = false
    this.ids.reset()
    this.acks = []
    this.actors = []
    this.projectiles = []
    this.hazards = []
    this.fields = []
    this.swarmA.count = 0
    this.swarmB.count = 0
    this.swarmPrev = this.swarmA
  }

  encode(message: StateMessage, stateless = false): Uint8Array<ArrayBuffer> {
    if (stateless || message.first || !this.hasPrev) {
      return this.encodeFull(message, stateless)
    }
    // Check if actor order preserves prev survivor subsequence
    const actorPlan = planOrderedDelta(this.actors, message.data.actors)
    if (!actorPlan) return this.encodeFull(message, false)
    return this.encodeDelta(message, actorPlan)
  }

  private encodeFull(message: StateMessage, stateless: boolean): Uint8Array<ArrayBuffer> {
    const w = this.w
    w.reset()
    const g = { ...message.data }
    if (g.shift) {
      g.hazards = g.hazards.map(ashore)
      g.fields = g.fields.map(ashore)
    }
    const ids = this.ids
    ids.reset()
    const tableList: string[] = []
    collectMessageIds(message, ids, tableList)

    const timeMs = qMs(g.time)
    const gameTime = timeMs / 1000
    const timerMs = qMs(g.timer)
    const phaseIdx = Math.max(0, PHASES.indexOf(g.phase))
    const modeIdx = Math.max(0, MODES.indexOf(g.mode))
    const diffIdx = Math.max(0, DIFFS.indexOf(g.difficulty))
    const ackKeys = Object.keys(message.ack)
    const hasTimer = timerMs !== 0
    const hasWaveRem = g.wave !== 0 || g.remaining !== 0
    const hasWinner = g.winner !== null
    const hasAck = ackKeys.length > 0
    const hasIds = tableList.length > 0

    const hasActors = g.actors.length > 0
    const hasProj = g.projectiles.length > 0
    const hasHaz = g.hazards.length > 0
    const hasFields = g.fields.length > 0
    const hasPaint = g.paint.length > 0
    const hasDamage = Object.keys(g.damage).length > 0
    const hasEvents = g.events.length > 0
    const hasSwarm = g.swarm.length > 0

    w.u8(MAGIC_STATE_FULL)
    w.u8(
      phaseIdx |
        (hasTimer ? 8 : 0) |
        (hasWaveRem ? 16 : 0) |
        (hasWinner ? 32 : 0) |
        (hasAck ? 64 : 0) |
        (hasIds ? 128 : 0),
    )
    w.u8(
      (hasActors ? 1 : 0) |
        (hasProj ? 2 : 0) |
        (hasHaz ? 4 : 0) |
        (hasFields ? 8 : 0) |
        (hasPaint ? 16 : 0) |
        (hasDamage ? 32 : 0) |
        (hasEvents ? 64 : 0) |
        (hasSwarm ? 128 : 0),
    )
    const deck = deckKey(g)
    w.u8(
      modeIdx |
        (diffIdx << 2) |
        (g.practiceBoss ? 16 : 0) |
        (message.first ? 32 : 0) |
        (deck ? 64 : 0) |
        (g.shift ? 128 : 0),
    )
    w.varuint(timeMs)
    w.u32(g.layout >>> 0)
    w.u32(g.runSeed >>> 0)
    if (g.mode === 'pvp') w.u8(venueKey(g.venue))
    if (hasIds) {
      w.u8(tableList.length)
      for (const s of tableList) w.str(s)
    }
    if (deck) writeDeck(w, g, ids)
    if (g.shift) writeShift(w, g.shift)
    writeStop(w, ids, g.hitStop)
    if (hasTimer) w.varuint(timerMs)
    if (hasWaveRem) {
      w.varuint(g.wave)
      w.varuint(g.remaining)
    }
    if (hasWinner) ids.write(w, g.winner!)

    const nextAcks: AckEntry[] = []
    if (hasAck) {
      w.u8(ackKeys.length)
      for (const id of ackKeys) {
        const entry = message.ack[id]
        const seq = Math.max(0, Math.round(entry.seq))
        const held = Math.max(0, Math.round(entry.held))
        ids.write(w, id)
        w.varuint(seq)
        w.varuint(held)
        nextAcks.push({ id, seq, held })
      }
    }

    const nextActors: CachedActor[] = []
    if (hasActors) {
      w.varuint(g.actors.length)
      for (const a of g.actors) {
        const c = quantizeActor(a)
        writeFullActor(w, c, a, ids)
        if (!stateless) nextActors.push(c)
      }
    }

    const nextProj: Projectile[] = []
    if (hasProj) {
      w.varuint(g.projectiles.length)
      let prevId = 0
      for (const p of g.projectiles) {
        const dec = writeProjectile(w, p, prevId, ids)
        prevId = p.id
        if (!stateless) nextProj.push(dec)
      }
    }

    const nextHaz: Hazard[] = []
    if (hasHaz) {
      w.varuint(g.hazards.length)
      let prevId = 0
      for (const h of g.hazards) {
        const dec = writeHazard(w, h, prevId, ids)
        prevId = h.id
        if (!stateless) nextHaz.push(dec)
      }
    }

    const nextFields: Field[] = []
    if (hasFields) {
      w.varuint(g.fields.length)
      let prevId = 0
      for (const f of g.fields) {
        const dec = writeField(w, f, prevId, gameTime, ids)
        prevId = f.id
        if (!stateless) nextFields.push(dec)
      }
    }

    if (hasPaint) writePaintList(w, g.paint)
    if (hasDamage) writeDamage(w, g.damage)
    if (hasEvents) writeEvents(w, g.events, ids)

    const swarmTarget = stateless ? null : this.swarmA
    if (hasSwarm) {
      writeFullSwarm(w, g.swarm, 0, 0, swarmTarget, 0)
      if (swarmTarget) swarmTarget.count = g.swarm.length
    } else if (swarmTarget) {
      swarmTarget.count = 0
    }

    if (!stateless) {
      this.hasPrev = true
      this.shift = qShift(g.shift)
      this.mode = g.mode
      this.difficulty = g.difficulty
      this.practiceBoss = !!g.practiceBoss
      this.venue = g.venue
      this.deck = deck
      this.layout = g.layout >>> 0
      this.runSeed = g.runSeed >>> 0
      this.timeMs = timeMs
      this.timerMs = timerMs
      this.wave = g.wave
      this.remaining = g.remaining
      this.winner = g.winner
      this.acks = nextAcks
      this.actors = nextActors
      this.projectiles = nextProj
      this.hazards = nextHaz
      this.fields = nextFields
      this.swarmPrev = this.swarmA
    }
    return w.finish()
  }

  private encodeDelta(
    message: StateMessage,
    actorPlan: NonNullable<ReturnType<typeof planOrderedDelta<Actor>>>,
  ): Uint8Array<ArrayBuffer> {
    const w = this.w
    w.reset()
    const g = { ...message.data }
    if (g.shift) {
      g.hazards = g.hazards.map(ashore)
      g.fields = g.fields.map(ashore)
    }
    const ids = this.ids
    const newIds: string[] = []
    collectMessageIds(message, ids, newIds)

    const timeMs = qMs(g.time)
    const dtMs = timeMs - this.timeMs
    const dt = dtMs / 1000
    const gameTime = timeMs / 1000
    const timerMs = qMs(g.timer)
    const phaseIdx = Math.max(0, PHASES.indexOf(g.phase))

    const modeChanged =
      g.mode !== this.mode ||
      g.difficulty !== this.difficulty ||
      !!g.practiceBoss !== this.practiceBoss ||
      g.venue !== this.venue
    const layoutChanged = g.layout >>> 0 !== this.layout || g.runSeed >>> 0 !== this.runSeed
    const deck = deckKey(g)
    const deckChanged = deck !== this.deck
    this.shift = ahead(this.shift, dt)
    const shiftChanged = !sameShift(this.shift, g.shift)
    if (shiftChanged) this.shift = qShift(g.shift)
    const hasMetaOrIds =
      newIds.length > 0 || modeChanged || layoutChanged || deckChanged || shiftChanged || !!g.hitStop
    const timerChanged = timerMs !== Math.max(0, this.timerMs - dtMs)
    const waveRemChanged = g.wave !== this.wave || g.remaining !== this.remaining
    const winnerChanged = g.winner !== this.winner

    const ackKeys = Object.keys(message.ack)
    const heldTicks = Math.round(dt * 60)
    let ackChanged = ackKeys.length !== this.acks.length
    let sameAckPeers = ackKeys.length === this.acks.length
    if (!ackChanged) {
      for (let i = 0; i < ackKeys.length; i++) {
        const id = ackKeys[i]
        const prev = this.acks[i]
        if (id !== prev.id) {
          sameAckPeers = false
          ackChanged = true
          break
        }
        const curr = message.ack[id]
        if (Math.round(curr.seq) !== prev.seq || Math.round(curr.held) !== prev.held + heldTicks) {
          ackChanged = true
        }
      }
    }

    const hasActors = g.actors.length > 0 || this.actors.length > 0
    const hasProj = g.projectiles.length > 0 || this.projectiles.length > 0
    const hasHaz = g.hazards.length > 0 || this.hazards.length > 0
    const hasFields = g.fields.length > 0 || this.fields.length > 0
    const hasPaint = g.paint.length > 0
    const hasDamage = Object.keys(g.damage).length > 0
    const hasEvents = g.events.length > 0
    const hasSwarm = g.swarm.length > 0 || this.swarmPrev.count > 0

    w.u8(MAGIC_STATE_DELTA)
    w.u8(
      phaseIdx |
        (timerChanged ? 8 : 0) |
        (waveRemChanged ? 16 : 0) |
        (winnerChanged ? 32 : 0) |
        (ackChanged ? 64 : 0) |
        (hasMetaOrIds ? 128 : 0),
    )
    const sections = w.pos
    w.u8(
      (hasActors ? 1 : 0) |
        (hasProj ? 2 : 0) |
        (hasHaz ? 4 : 0) |
        (hasFields ? 8 : 0) |
        (hasPaint ? 16 : 0) |
        (hasDamage ? 32 : 0) |
        (hasEvents ? 64 : 0) |
        (hasSwarm ? 128 : 0),
    )
    w.varint(dtMs)

    if (hasMetaOrIds) {
      w.u8(
        (newIds.length > 0 ? 1 : 0) |
          (modeChanged ? 2 : 0) |
          (layoutChanged ? 4 : 0) |
          (deckChanged ? 8 : 0) |
          (shiftChanged ? 16 : 0) |
          (g.hitStop ? 32 : 0),
      )
      if (newIds.length > 0) {
        w.u8(newIds.length)
        for (const s of newIds) w.str(s)
      }
      if (modeChanged) {
        const modeIdx = Math.max(0, MODES.indexOf(g.mode))
        const diffIdx = Math.max(0, DIFFS.indexOf(g.difficulty))
        w.u8(modeIdx | (diffIdx << 2) | (g.practiceBoss ? 16 : 0))
        if (g.mode === 'pvp') w.u8(venueKey(g.venue))
      }
      if (layoutChanged) {
        w.u32(g.layout >>> 0)
        w.u32(g.runSeed >>> 0)
      }
      if (deckChanged) writeDeck(w, g, ids)
      if (shiftChanged) writeShift(w, this.shift)
      if (g.hitStop) writeStop(w, ids, g.hitStop)
    }
    if (timerChanged) w.varuint(timerMs)
    if (waveRemChanged) {
      w.varuint(g.wave)
      w.varuint(g.remaining)
    }
    if (winnerChanged) ids.write(w, g.winner ?? '')

    if (ackChanged) {
      const nextAcks: AckEntry[] = []
      const prevById = sameAckPeers ? null : new Map(this.acks.map((a) => [a.id, a]))
      w.u8((sameAckPeers ? 128 : 0) | (ackKeys.length & 127))
      for (let i = 0; i < ackKeys.length; i++) {
        const id = ackKeys[i]
        const entry = message.ack[id]
        const seq = Math.max(0, Math.round(entry.seq))
        const held = Math.max(0, Math.round(entry.held))
        const prev = sameAckPeers ? this.acks[i] : prevById!.get(id)
        const seqDelta = seq - (prev?.seq ?? 0)
        if (!sameAckPeers) ids.write(w, id)
        if (prev && seqDelta === 0 && held === prev.held + heldTicks) {
          w.u8(ACK_HELD)
        } else if (held <= 3 && seqDelta >= 0 && seqDelta <= 31) {
          w.u8((held << 5) | seqDelta)
        } else {
          w.u8(ACK_EXTENDED)
          w.varint(seqDelta)
          w.varuint(held)
        }
        nextAcks.push({ id, seq, held })
      }
      this.acks = nextAcks
    } else {
      for (const ack of this.acks) ack.held += heldTicks
    }

    // 1. Actors delta
    if (hasActors) {
      const { survived, pairs, addedStart, allSurvived } = actorPlan
      const addedCount = g.actors.length - addedStart
      const hasAdded = addedCount > 0
      const start = w.pos
      let changed = !allSurvived || hasAdded
      const ticks = Math.round(dt * TIMER_SCALE)
      w.u8((allSurvived ? 1 : 0) | (hasAdded ? 2 : 0) | (pairs.length > 0 ? 4 : 0))
      if (pairs.length > 0 && !allSurvived) writeBitset(w, survived)
      const nextActors: CachedActor[] = []
      for (const { prevIdx, item: actor } of pairs) {
        const curr = quantizeActor(actor)
        const prev = this.actors[prevIdx]
        advanceTimers(prev, ticks)
        if (writeActorDelta(w, prev, curr, actor, ids, dt)) changed = true
        nextActors.push(curr)
      }
      if (hasAdded) {
        w.varuint(addedCount)
        for (let i = addedStart; i < g.actors.length; i++) {
          const a = g.actors[i]
          const c = quantizeActor(a)
          writeFullActor(w, c, a, ids)
          nextActors.push(c)
        }
      }
      // Omit the entire block when every actor matches the prediction.
      if (!changed) {
        w.pos = start
        w.buf[sections] &= ~1
      }
      this.actors = nextActors
    }

    // 2. Projectiles delta (ballistic prediction)
    if (hasProj) {
      const plan = this.projectiles.length ? planOrderedDelta(this.projectiles, g.projectiles) : null
      if (!plan) {
        w.u8(1) // fullList
        w.varuint(g.projectiles.length)
        const nextProj: Projectile[] = []
        let prevId = 0
        for (const p of g.projectiles) {
          nextProj.push(writeProjectile(w, p, prevId, ids))
          prevId = p.id
        }
        this.projectiles = nextProj
      } else {
        const nextProj: Projectile[] = []
        const overrides: { idx: number; item: Projectile }[] = []
        for (let i = 0; i < plan.pairs.length; i++) {
          const { prevIdx, item } = plan.pairs[i]
          const pred = predictProjectile(this.projectiles[prevIdx], dt)
          if (projectileMatchesPredicted(item, pred)) {
            nextProj.push(pred)
          } else {
            overrides.push({ idx: i, item })
            nextProj.push(item) // replaced below
          }
        }
        const addedCount = g.projectiles.length - plan.addedStart
        w.u8((plan.allSurvived ? 2 : 0) | (overrides.length > 0 ? 4 : 0) | (addedCount > 0 ? 8 : 0))
        if (!plan.allSurvived) writeBitset(w, plan.survived)
        if (overrides.length > 0) {
          w.varuint(overrides.length)
          for (const ov of overrides) {
            w.varuint(ov.idx)
            nextProj[ov.idx] = writeProjectile(w, ov.item, 0, ids)
          }
        }
        if (addedCount > 0) {
          w.varuint(addedCount)
          let prevId = nextProj.length ? nextProj[nextProj.length - 1].id : 0
          for (let i = plan.addedStart; i < g.projectiles.length; i++) {
            const p = g.projectiles[i]
            nextProj.push(writeProjectile(w, p, prevId, ids))
            prevId = p.id
          }
        }
        this.projectiles = nextProj
      }
    }

    // 3. Hazards delta (countdown prediction)
    if (hasHaz) {
      let plan = this.hazards.length ? planOrderedDelta(this.hazards, g.hazards) : null
      if (plan) {
        for (const { prevIdx, item } of plan.pairs) {
          const prev = this.hazards[prevIdx]
          if (
            item.owner !== prev.owner ||
            item.kind !== prev.kind ||
            item.spell !== prev.spell ||
            item.color !== prev.color ||
            item.raft?.page !== prev.raft?.page ||
            !!item.heavy !== !!prev.heavy ||
            Math.abs(item.x - prev.x) > NUDGE / POS_SCALE ||
            Math.abs(item.z - prev.z) > NUDGE / POS_SCALE ||
            Math.abs(item.r - prev.r) > 0.01 ||
            Math.abs(item.duration - prev.duration) > 0.005
          ) {
            plan = null
            break
          }
        }
      }
      if (!plan) {
        w.u8(1)
        w.varuint(g.hazards.length)
        const nextHaz: Hazard[] = []
        let prevId = 0
        for (const h of g.hazards) {
          nextHaz.push(writeHazard(w, h, prevId, ids))
          prevId = h.id
        }
        this.hazards = nextHaz
      } else {
        const nextHaz: Hazard[] = []
        const overrides: { idx: number; lifeMs: number }[] = []
        for (let i = 0; i < plan.pairs.length; i++) {
          const { prevIdx, item } = plan.pairs[i]
          const prev = this.hazards[prevIdx]
          const predLife = Math.max(0, prev.life - dt)
          if (Math.abs(item.life - predLife) < 0.005) {
            nextHaz.push({ ...prev, life: predLife })
          } else {
            const lifeMs = qMs(item.life)
            overrides.push({ idx: i, lifeMs })
            nextHaz.push({ ...prev, life: lifeMs / 1000 })
          }
        }
        const addedCount = g.hazards.length - plan.addedStart
        w.u8((plan.allSurvived ? 2 : 0) | (overrides.length > 0 ? 4 : 0) | (addedCount > 0 ? 8 : 0))
        if (!plan.allSurvived) writeBitset(w, plan.survived)
        if (overrides.length > 0) {
          w.varuint(overrides.length)
          for (const ov of overrides) {
            w.varuint(ov.idx)
            w.varuint(ov.lifeMs)
          }
        }
        if (addedCount > 0) {
          w.varuint(addedCount)
          let prevId = nextHaz.length ? nextHaz[nextHaz.length - 1].id : 0
          for (let i = plan.addedStart; i < g.hazards.length; i++) {
            const h = g.hazards[i]
            nextHaz.push(writeHazard(w, h, prevId, ids))
            prevId = h.id
          }
        }
        this.hazards = nextHaz
      }
    }

    // 4. Fields delta (zero-drift lifetime prediction via invariant f.time)
    if (hasFields) {
      let plan = this.fields.length ? planOrderedDelta(this.fields, g.fields) : null
      if (plan) {
        for (const { prevIdx, item } of plan.pairs) {
          const prev = this.fields[prevIdx]
          if (
            item.owner !== prev.owner ||
            item.kind !== prev.kind ||
            item.spell !== prev.spell ||
            item.color !== prev.color ||
            item.raft?.page !== prev.raft?.page ||
            Math.abs(item.x - prev.x) > 0.01 ||
            Math.abs(item.z - prev.z) > 0.01 ||
            Math.abs(item.r - prev.r) > 0.01 ||
            Math.abs(item.duration - prev.duration) > 0.005
          ) {
            plan = null
            break
          }
        }
      }
      if (!plan) {
        w.u8(1)
        w.varuint(g.fields.length)
        const nextFields: Field[] = []
        let prevId = 0
        for (const f of g.fields) {
          nextFields.push(writeField(w, f, prevId, gameTime, ids))
          prevId = f.id
        }
        this.fields = nextFields
      } else {
        const nextFields: Field[] = []
        const overrides: { idx: number; lifeMs: number }[] = []
        for (let i = 0; i < plan.pairs.length; i++) {
          const { prevIdx, item } = plan.pairs[i]
          const prev = this.fields[prevIdx]
          const predLife = Math.max(0, prev.duration - (gameTime - prev.time))
          if (Math.abs(item.life - predLife) < 0.005) {
            nextFields.push({ ...prev, life: predLife })
          } else {
            const lifeMs = qMs(item.life)
            const life = lifeMs / 1000
            overrides.push({ idx: i, lifeMs })
            nextFields.push({ ...prev, life, time: gameTime - (prev.duration - life) })
          }
        }
        // The wind carries a pool a few centimetres between packets.
        const moved: { idx: number; dx: number; dz: number }[] = []
        for (let i = 0; i < plan.pairs.length; i++) {
          const f = nextFields[i],
            { x, z } = plan.pairs[i].item
          const dx = Math.round((x - f.x) * POS_SCALE),
            dz = Math.round((z - f.z) * POS_SCALE)
          if (Math.abs(dx) + Math.abs(dz) < 6) continue
          moved.push({ idx: i, dx, dz })
          f.x += dx / POS_SCALE
          f.z += dz / POS_SCALE
        }
        const addedCount = g.fields.length - plan.addedStart
        w.u8(
          (plan.allSurvived ? 2 : 0) |
            (overrides.length > 0 ? 4 : 0) |
            (addedCount > 0 ? 8 : 0) |
            (moved.length > 0 ? 16 : 0),
        )
        if (!plan.allSurvived) writeBitset(w, plan.survived)
        if (moved.length > 0) {
          w.varuint(moved.length)
          for (const m of moved) {
            w.varuint(m.idx)
            w.u8(m.dx & 255)
            w.u8(m.dz & 255)
          }
        }
        if (overrides.length > 0) {
          w.varuint(overrides.length)
          for (const ov of overrides) {
            w.varuint(ov.idx)
            w.varuint(ov.lifeMs)
          }
        }
        if (addedCount > 0) {
          w.varuint(addedCount)
          let prevId = nextFields.length ? nextFields[nextFields.length - 1].id : 0
          for (let i = plan.addedStart; i < g.fields.length; i++) {
            const f = g.fields[i]
            nextFields.push(writeField(w, f, prevId, gameTime, ids))
            prevId = f.id
          }
        }
        this.fields = nextFields
      }
    }

    // 5. Paint, Damage, Events
    if (hasPaint) writePaintList(w, g.paint)
    if (hasDamage) writeDamage(w, g.damage)
    if (hasEvents) writeEvents(w, g.events, ids)

    // 6. Swarm 2nd-order predictive delta
    if (hasSwarm) {
      const nextSwarm = this.swarmPrev === this.swarmA ? this.swarmB : this.swarmA
      writeDeltaSwarm(w, g.swarm, this.swarmPrev, nextSwarm, dt)
      this.swarmPrev = nextSwarm
    }

    this.mode = g.mode
    this.difficulty = g.difficulty
    this.practiceBoss = !!g.practiceBoss
    this.venue = g.venue
    this.deck = deck
    this.layout = g.layout >>> 0
    this.runSeed = g.runSeed >>> 0
    this.timeMs = timeMs
    this.timerMs = timerMs
    this.wave = g.wave
    this.remaining = g.remaining
    this.winner = g.winner
    return w.finish()
  }
}

export class StateDecoder {
  private ids = new IdCodec()
  private hasPrev = false
  private mode: Mode = 'horde'
  private difficulty: Difficulty = 'normal'
  private practiceBoss = false
  private venue?: Place
  private deck: Pick<Game, 'cards' | 'draft'> = { cards: [] }
  private layout = 0
  private runSeed = 0
  private timeMs = 0
  private timerMs = 0
  private wave = 0
  private remaining = 0
  private winner: string | null = null
  private acks: AckEntry[] = []
  private actors: CachedActor[] = []
  private projectiles: Projectile[] = []
  private hazards: Hazard[] = []
  private fields: Field[] = []
  private shift?: Shift
  private swarmA = createSwarmCache()
  private swarmB = createSwarmCache()
  private swarmPrev = this.swarmA

  reset() {
    this.hasPrev = false
    this.ids.reset()
    this.acks = []
    this.actors = []
    this.projectiles = []
    this.hazards = []
    this.fields = []
    this.swarmA.count = 0
    this.swarmB.count = 0
    this.swarmPrev = this.swarmA
  }

  decode(payload: string | Uint8Array | ArrayBuffer): ServerMessage {
    if (typeof payload === 'string') return JSON.parse(payload)
    const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload)
    if (!bytes.byteLength) throw RangeError('Empty message')
    const magic = bytes[0]
    if (magic === MAGIC_STATE_FULL) return this.decodeFull(bytes)
    if (magic === MAGIC_STATE_DELTA) return this.decodeDelta(bytes)
    return JSON.parse(utf8Dec.decode(bytes))
  }

  private buildAckMap(): AckMap {
    const ack: AckMap = {}
    for (const a of this.acks) ack[a.id] = { seq: a.seq, held: a.held }
    return ack
  }

  private decodeFull(bytes: Uint8Array): StateMessage {
    const r = new Reader(bytes)
    r.u8() // magic
    const h0 = r.u8()
    const h1 = r.u8()
    const phase = PHASES[h0 & 7] ?? 'playing'
    const hasTimer = !!(h0 & 8)
    const hasWaveRem = !!(h0 & 16)
    const hasWinner = !!(h0 & 32)
    const hasAck = !!(h0 & 64)
    const hasIds = !!(h0 & 128)

    const mdb = r.u8()
    const mode = MODES[mdb & 3] ?? 'horde'
    const difficulty = DIFFS[(mdb >> 2) & 3] ?? 'normal'
    const practiceBoss = !!(mdb & 16)
    const first = !!(mdb & 32)
    const timeMs = r.varuint()
    const gameTime = timeMs / 1000
    const layout = r.u32()
    const runSeed = r.u32()
    const venue = mode === 'pvp' ? venueAt(r.u8()) : undefined

    const ids = this.ids
    ids.reset()
    if (hasIds) {
      const count = r.u8()
      for (let i = 0; i < count; i++) {
        const s = r.str()
        ids.list.push(s)
        ids.map.set(s, i + 1)
      }
    }

    const deck = mdb & 64 ? readDeck(r, ids) : { cards: [] }
    const shift = mdb & 128 ? readShift(r) : undefined
    const hitStop = readStop(r, ids)
    const timerMs = hasTimer ? r.varuint() : 0
    const wave = hasWaveRem ? r.varuint() : 0
    const remaining = hasWaveRem ? r.varuint() : 0
    const winner = hasWinner ? ids.read(r) || null : null

    const acks: AckEntry[] = []
    if (hasAck) {
      const count = r.u8()
      for (let i = 0; i < count; i++) {
        const id = ids.read(r)
        const seq = r.varuint()
        const held = r.varuint()
        acks.push({ id, seq, held })
      }
    }

    const cachedActors: CachedActor[] = []
    const actors: Actor[] = []
    if (h1 & 1) {
      const count = r.varuint()
      for (let i = 0; i < count; i++) {
        const c = readFullActor(r, ids)
        cachedActors.push(c)
        actors.push(materializeActor(c))
      }
    }

    const projectiles: Projectile[] = []
    if (h1 & 2) {
      const count = r.varuint()
      let prevId = 0
      for (let i = 0; i < count; i++) {
        const p = readProjectile(r, prevId, ids)
        prevId = p.id
        projectiles.push(p)
      }
    }

    const hazards: Hazard[] = []
    if (h1 & 4) {
      const count = r.varuint()
      let prevId = 0
      for (let i = 0; i < count; i++) {
        const h = readHazard(r, prevId, ids)
        prevId = h.id
        hazards.push(h)
      }
    }

    const fields: Field[] = []
    if (h1 & 8) {
      const count = r.varuint()
      let prevId = 0
      for (let i = 0; i < count; i++) {
        const f = readField(r, prevId, gameTime, ids)
        prevId = f.id
        fields.push(f)
      }
    }

    const paint = h1 & 16 ? readPaintList(r, gameTime) : []
    const damage = h1 & 32 ? readDamage(r) : {}
    const events = h1 & 64 ? readEvents(r, ids) : []

    const swarm: Roach[] = []
    if (h1 & 128) {
      this.swarmA.count = readFullSwarm(r, 0, swarm, this.swarmA, 0)
    } else {
      this.swarmA.count = 0
    }

    this.hasPrev = true
    this.shift = shift
    this.mode = mode
    this.difficulty = difficulty
    this.practiceBoss = practiceBoss
    this.venue = venue
    this.deck = deck
    this.layout = layout
    this.runSeed = runSeed
    this.timeMs = timeMs
    this.timerMs = timerMs
    this.wave = wave
    this.remaining = remaining
    this.winner = winner
    this.acks = acks
    this.actors = cachedActors
    this.projectiles = projectiles
    this.hazards = hazards
    this.fields = fields
    this.swarmPrev = this.swarmA

    const off = offsets(shift)
    const data: Game = {
      mode,
      difficulty,
      phase,
      hitStop,
      time: gameTime,
      timer: timerMs / 1000,
      wave,
      practiceBoss,
      ...(venue && { venue }),
      ...deck,
      winner,
      actors,
      swarm,
      projectiles: projectiles.map((p) => ({ ...p })),
      hazards: hazards.map((h) => afloat(h, off)),
      fields: fields.map((f) => afloat(f, off)),
      ...(shift && { shift: { ...shift } }),
      events,
      damage,
      paint,
      layout,
      seed: 0,
      runSeed,
      seq: 0,
      remaining,
      nextSpawn: 0,
    }
    return { type: 'state', first, ack: this.buildAckMap(), data }
  }

  private decodeDelta(bytes: Uint8Array): StateMessage {
    if (!this.hasPrev) throw Error('Received delta state frame before initial keyframe')
    const r = new Reader(bytes)
    r.u8() // magic
    const h0 = r.u8()
    const h1 = r.u8()
    const phase = PHASES[h0 & 7] ?? 'playing'
    const dtMs = r.varint()
    const dt = dtMs / 1000
    this.timeMs += dtMs
    const gameTime = this.timeMs / 1000

    const ids = this.ids
    this.shift = ahead(this.shift, dt)
    let hitStop: Game['hitStop']
    if (h0 & 128) {
      const mb = r.u8()
      if (mb & 1) {
        const count = r.u8()
        for (let i = 0; i < count; i++) {
          const s = r.str()
          ids.list.push(s)
          ids.map.set(s, ids.list.length)
        }
      }
      if (mb & 2) {
        const mdb = r.u8()
        this.mode = MODES[mdb & 3] ?? 'horde'
        this.difficulty = DIFFS[(mdb >> 2) & 3] ?? 'normal'
        this.practiceBoss = !!(mdb & 16)
        this.venue = this.mode === 'pvp' ? venueAt(r.u8()) : undefined
      }
      if (mb & 4) {
        this.layout = r.u32()
        this.runSeed = r.u32()
      }
      if (mb & 8) this.deck = readDeck(r, ids)
      if (mb & 16) this.shift = readShift(r)
      if (mb & 32) hitStop = readStop(r, ids)
    }
    this.timerMs = h0 & 8 ? r.varuint() : Math.max(0, this.timerMs - dtMs)
    if (h0 & 16) {
      this.wave = r.varuint()
      this.remaining = r.varuint()
    }
    if (h0 & 32) {
      const wId = ids.read(r)
      this.winner = wId || null
    }
    const heldTicks = Math.round(dt * 60)
    if (h0 & 64) {
      const ab = r.u8()
      const samePeers = !!(ab & 128)
      const count = ab & 127
      const prevById = samePeers ? null : new Map(this.acks.map((a) => [a.id, a]))
      const nextAcks: AckEntry[] = []
      for (let i = 0; i < count; i++) {
        const id = samePeers ? this.acks[i].id : ids.read(r)
        const prev = samePeers ? this.acks[i] : prevById!.get(id)
        const pack = r.u8()
        let seqDelta: number
        let held: number
        if (pack === ACK_HELD) {
          seqDelta = 0
          held = prev!.held + heldTicks
        } else if (pack === ACK_EXTENDED) {
          seqDelta = r.varint()
          held = r.varuint()
        } else {
          seqDelta = pack & 31
          held = (pack >> 5) & 3
        }
        nextAcks.push({ id, seq: (prev?.seq ?? 0) + seqDelta, held })
      }
      this.acks = nextAcks
    } else {
      for (const ack of this.acks) ack.held += heldTicks
    }

    // 1. Actors delta
    const ticks = Math.round(dt * TIMER_SCALE)
    for (const actor of this.actors) advanceTimers(actor, ticks)
    if (h1 & 1) {
      const af = r.u8()
      const allSurvived = !!(af & 1)
      const hasAdded = !!(af & 2)
      const hasSurv = !!(af & 4)
      const nextCached: CachedActor[] = []
      if (hasSurv) {
        if (allSurvived) {
          for (let i = 0; i < this.actors.length; i++) {
            nextCached.push(readActorDelta(r, this.actors[i], ids, dt))
          }
        } else {
          const bitset = readBitset(r, this.actors.length)
          for (let i = 0; i < this.actors.length; i++) {
            if (bitset[i >> 3] & (1 << (i & 7))) {
              nextCached.push(readActorDelta(r, this.actors[i], ids, dt))
            }
          }
        }
      }
      if (hasAdded) {
        const addCount = r.varuint()
        for (let i = 0; i < addCount; i++) {
          nextCached.push(readFullActor(r, ids))
        }
      }
      this.actors = nextCached
    } else {
      for (const c of this.actors) {
        c.qx += travel(c.qvx, c.qvx, dt)
        c.qz += travel(c.qvz, c.qvz, dt)
      }
    }
    const actors = this.actors.map(materializeActor)

    // 2. Projectiles delta
    if (h1 & 2) {
      const pf = r.u8()
      const nextProj: Projectile[] = []
      if (pf & 1) {
        const count = r.varuint()
        let prevId = 0
        for (let i = 0; i < count; i++) {
          const p = readProjectile(r, prevId, ids)
          prevId = p.id
          nextProj.push(p)
        }
      } else {
        const allSurv = !!(pf & 2)
        if (allSurv) {
          for (const prev of this.projectiles) nextProj.push(predictProjectile(prev, dt))
        } else {
          const bitset = readBitset(r, this.projectiles.length)
          for (let i = 0; i < this.projectiles.length; i++) {
            if (bitset[i >> 3] & (1 << (i & 7))) nextProj.push(predictProjectile(this.projectiles[i], dt))
          }
        }
        if (pf & 4) {
          const ovCount = r.varuint()
          for (let i = 0; i < ovCount; i++) {
            const idx = r.varuint()
            nextProj[idx] = readProjectile(r, 0, ids)
          }
        }
        if (pf & 8) {
          const addCount = r.varuint()
          let prevId = nextProj.length ? nextProj[nextProj.length - 1].id : 0
          for (let i = 0; i < addCount; i++) {
            const p = readProjectile(r, prevId, ids)
            prevId = p.id
            nextProj.push(p)
          }
        }
      }
      this.projectiles = nextProj
    } else {
      this.projectiles = []
    }

    // 3. Hazards delta
    if (h1 & 4) {
      const hf = r.u8()
      const nextHaz: Hazard[] = []
      if (hf & 1) {
        const count = r.varuint()
        let prevId = 0
        for (let i = 0; i < count; i++) {
          const h = readHazard(r, prevId, ids)
          prevId = h.id
          nextHaz.push(h)
        }
      } else {
        const allSurv = !!(hf & 2)
        if (allSurv) {
          for (const prev of this.hazards) nextHaz.push({ ...prev, life: Math.max(0, prev.life - dt) })
        } else {
          const bitset = readBitset(r, this.hazards.length)
          for (let i = 0; i < this.hazards.length; i++) {
            if (bitset[i >> 3] & (1 << (i & 7))) {
              const prev = this.hazards[i]
              nextHaz.push({ ...prev, life: Math.max(0, prev.life - dt) })
            }
          }
        }
        if (hf & 4) {
          const ovCount = r.varuint()
          for (let i = 0; i < ovCount; i++) {
            const idx = r.varuint()
            nextHaz[idx] = { ...nextHaz[idx], life: r.varuint() / 1000 }
          }
        }
        if (hf & 8) {
          const addCount = r.varuint()
          let prevId = nextHaz.length ? nextHaz[nextHaz.length - 1].id : 0
          for (let i = 0; i < addCount; i++) {
            const h = readHazard(r, prevId, ids)
            prevId = h.id
            nextHaz.push(h)
          }
        }
      }
      this.hazards = nextHaz
    } else {
      this.hazards = []
    }

    // 4. Fields delta
    if (h1 & 8) {
      const ff = r.u8()
      const nextFields: Field[] = []
      if (ff & 1) {
        const count = r.varuint()
        let prevId = 0
        for (let i = 0; i < count; i++) {
          const f = readField(r, prevId, gameTime, ids)
          prevId = f.id
          nextFields.push(f)
        }
      } else {
        const allSurv = !!(ff & 2)
        if (allSurv) {
          for (const prev of this.fields) {
            nextFields.push({ ...prev, life: Math.max(0, prev.duration - (gameTime - prev.time)) })
          }
        } else {
          const bitset = readBitset(r, this.fields.length)
          for (let i = 0; i < this.fields.length; i++) {
            if (bitset[i >> 3] & (1 << (i & 7))) {
              const prev = this.fields[i]
              nextFields.push({ ...prev, life: Math.max(0, prev.duration - (gameTime - prev.time)) })
            }
          }
        }
        if (ff & 16) {
          const count = r.varuint()
          for (let i = 0; i < count; i++) {
            const f = nextFields[r.varuint()]
            const dx = (r.u8() << 24) >> 24,
              dz = (r.u8() << 24) >> 24
            if (!f) throw RangeError('Unknown field')
            f.x += dx / POS_SCALE
            f.z += dz / POS_SCALE
          }
        }
        if (ff & 4) {
          const ovCount = r.varuint()
          for (let i = 0; i < ovCount; i++) {
            const idx = r.varuint()
            const life = r.varuint() / 1000
            const prev = nextFields[idx]
            nextFields[idx] = { ...prev, life, time: gameTime - (prev.duration - life) }
          }
        }
        if (ff & 8) {
          const addCount = r.varuint()
          let prevId = nextFields.length ? nextFields[nextFields.length - 1].id : 0
          for (let i = 0; i < addCount; i++) {
            const f = readField(r, prevId, gameTime, ids)
            prevId = f.id
            nextFields.push(f)
          }
        }
      }
      this.fields = nextFields
    } else {
      this.fields = []
    }

    const paint = h1 & 16 ? readPaintList(r, gameTime) : []
    const damage = h1 & 32 ? readDamage(r) : {}
    const events = h1 & 64 ? readEvents(r, ids) : []

    let swarm: Roach[]
    if (h1 & 128) {
      const nextSwarm = this.swarmPrev === this.swarmA ? this.swarmB : this.swarmA
      swarm = readDeltaSwarm(r, this.swarmPrev, nextSwarm, dt)
      this.swarmPrev = nextSwarm
    } else {
      swarm = []
    }

    const off = offsets(this.shift)
    const data: Game = {
      mode: this.mode,
      difficulty: this.difficulty,
      phase,
      hitStop,
      time: gameTime,
      timer: this.timerMs / 1000,
      wave: this.wave,
      practiceBoss: this.practiceBoss,
      ...(this.venue && { venue: this.venue }),
      ...this.deck,
      winner: this.winner,
      actors,
      swarm,
      projectiles: this.projectiles.map((p) => ({ ...p })),
      hazards: this.hazards.map((h) => afloat(h, off)),
      fields: this.fields.map((f) => afloat(f, off)),
      ...(this.shift && { shift: { ...this.shift } }),
      events,
      damage,
      paint,
      layout: this.layout,
      seed: 0,
      runSeed: this.runSeed,
      seq: 0,
      remaining: this.remaining,
      nextSpawn: 0,
    }
    return { type: 'state', first: false, ack: this.buildAckMap(), data }
  }
}

export function createStateEncoder() {
  return new StateEncoder()
}
export function createStateDecoder() {
  return new StateDecoder()
}

const statelessEncoder = new StateEncoder()
const statelessDecoder = new StateDecoder()

export function encodeState(message: StateMessage): Uint8Array<ArrayBuffer> {
  return statelessEncoder.encode(message, true)
}

export function decodeMessage(payload: string | Uint8Array | ArrayBuffer): ServerMessage {
  return statelessDecoder.decode(payload)
}
