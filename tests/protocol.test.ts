import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { test } from 'vite-plus/test'
import { ecs } from '../src/ecs/world.ts'
import { distance } from '../src/collision.ts'
import { actor, createBossPractice, createGame, step } from '../src/sim.ts'
import { cast, hurt } from '../src/combat.ts'
import { enemies, enemyArmor, type EnemyKind } from '../src/enemies.ts'
import {
  ELEMENTS,
  RECIPES,
  SWARM_LIMIT,
  idle,
  type Actor,
  type Element,
  type Game,
  type Input,
  type Player,
} from '../src/model.ts'
import { EXPOSED_SECONDS, MARK_SECONDS } from '../src/systems/rules.ts'
import {
  createStateDecoder,
  createStateEncoder,
  decodeClientInput,
  decodeMessage,
  encodeClientInput,
  encodeState,
  send,
  type ServerMessage,
} from '../src/protocol.ts'

const dt = 1 / 60

function wireSize(buf: Uint8Array | string) {
  const raw =
    typeof buf === 'string'
      ? Buffer.from(buf, 'utf8')
      : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
  const wire = raw.length >= 1024 ? deflateRawSync(raw, { level: 1 }).length : raw.length
  return { raw: raw.length, wire }
}

// Legacy JSON+base64 reference size (matching the previous protocol) for regression bounds.
function legacyJsonSize(msg: Extract<ServerMessage, { type: 'state' }>) {
  const swarmBytes = new Uint8Array(msg.data.swarm.length * 12)
  const view = new DataView(swarmBytes.buffer)
  let i = 0
  for (const a of msg.data.swarm) {
    view.setUint32(i, Number(a.id.slice(4)))
    view.setInt16(i + 4, Math.round(a.x * 1024))
    view.setInt16(i + 6, Math.round(a.z * 1024))
    view.setInt8(i + 8, Math.min(127, Math.max(-128, Math.round(a.y * 64))))
    view.setInt8(i + 9, Math.min(127, Math.max(-128, Math.round(a.vx * 10))))
    view.setInt8(i + 10, Math.min(127, Math.max(-128, Math.round(a.vz * 10))))
    swarmBytes[i + 11] = a.hp > 0 ? 3 : 0
    i += 12
  }
  const packed = swarmBytes.length ? Buffer.from(swarmBytes).toString('base64') : ''
  const wire = { ...msg, data: { ...msg.data, swarm: packed } }
  const json = JSON.stringify(wire, (_k, v) =>
    typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v,
  )
  return wireSize(json)
}

test('binary client input round-trips precision, ordered presses, and rejects malformed frames', () => {
  const samples: { seq?: number; data: Input }[] = [
    { seq: 0, data: idle() },
    {
      seq: 42,
      data: {
        mx: 1,
        mz: -1,
        ax: 0.99945,
        az: -0.03316,
        mouse: true,
        aimDistance: 14.325,
        press: ['y', 'b', 'x', 'a'],
        light: false,
        heavy: true,
        dash: true,
        clear: false,
      },
    },
    {
      seq: 987654,
      data: {
        mx: -0.5,
        mz: 0.75,
        ax: -0.34202,
        az: 0.93969,
        aimDistance: 0,
        press: ['x', 'a', 'b'],
        light: true,
        heavy: false,
        dash: false,
        clear: true,
      },
    },
    {
      seq: 7,
      data: { ...idle(), press: ['a'] },
    },
  ]
  for (const s of samples) {
    const encoded = encodeClientInput({ type: 'input', ...s })
    assert.ok(encoded instanceof Uint8Array)
    assert.equal(encoded[0], 0x10)
    assert.ok(encoded.byteLength <= 16)
    const decoded = decodeClientInput(encoded)
    assert.ok(decoded && decoded.type === 'input')
    assert.equal(decoded.seq, s.seq ?? 0)
    assert.deepEqual(decoded.data.press, s.data.press)
    assert.equal(decoded.data.light, s.data.light)
    assert.equal(decoded.data.heavy, s.data.heavy)
    assert.equal(decoded.data.dash, s.data.dash)
    assert.equal(decoded.data.clear, s.data.clear)
    assert.equal(!!decoded.data.mouse, !!s.data.mouse)
    assert.ok(Math.abs(decoded.data.mx - s.data.mx) < 0.01)
    assert.ok(Math.abs(decoded.data.mz - s.data.mz) < 0.01)
    // Mouse aim snap cone requires dot >= 0.9994; int16 preserves < 0.0001 axis error.
    assert.ok(Math.abs(decoded.data.ax - s.data.ax) < 0.0001)
    assert.ok(Math.abs(decoded.data.az - s.data.az) < 0.0001)
    if (s.data.aimDistance === undefined) assert.equal(decoded.data.aimDistance, undefined)
    else assert.ok(Math.abs(decoded.data.aimDistance! - s.data.aimDistance) < 0.002)
  }

  // send() routes inputs to binary and control messages to JSON
  const sent: (string | Uint8Array)[] = []
  const fakeSocket = { send: (data: string | Uint8Array) => sent.push(data) }
  send(fakeSocket, { type: 'input', seq: 1, data: idle() })
  send(fakeSocket, { type: 'start' })
  assert.ok(sent[0] instanceof Uint8Array && sent[0][0] === 0x10)
  assert.equal(typeof sent[1], 'string')

  // Malformed / fuzzed binary input frames return null without throwing
  const malformed = [
    new Uint8Array(0),
    new Uint8Array([0x10]),
    new Uint8Array([0x10, 0x00]),
    new Uint8Array([0x7b, 0x7d, 0x00]), // JSON '{}\0'
    new Uint8Array([0x10, 0x00, 0x01, 0x00]), // trailing byte
    new Uint8Array([0x10, 0x20, 0x01, 0x00]), // truncated move
    new Uint8Array([0x10, 0x40, 0x01, 0x00, 0x00]), // truncated aim
    new Uint8Array([0x10, 0x80, 0x0a, 0x01]), // pressLen=5 (> 4)
    new Uint8Array([0x10, 0x80, 0x06, 0x10, 0x01]), // pressLen=3 with reserved high bits set
    new Uint8Array([0x10, 0x80, 0x01, 0x01, 0x51, 0x46]), // aimDistance = 18001 (> 18000)
    new Uint8Array([0x10, 0x00, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x01]), // varint overflow
    new Uint8Array(65).fill(0x10), // > 64 bytes
  ]
  for (const frame of malformed) assert.equal(decodeClientInput(frame), null)
})

test('unit aim uses two bytes across the full circle and keeps the release distance and presses', () => {
  for (let i = -180; i <= 180; i++) {
    const theta = (i * Math.PI) / 180
    const data: Input = {
      ...idle(),
      mouse: true,
      ax: Math.sin(theta),
      az: Math.cos(theta),
      aimDistance: 7.125,
      mx: 1,
      press: ['b', 'x', 'a'],
    }
    const encode = (input: Input) => encodeClientInput({ type: 'input', seq: 800, data: input })
    const packet = encode(data)
    assert.equal(packet.length, encode({ ...data, ax: 0, az: 0 }).length + 2)
    const sample = decodeClientInput(packet)!
    assert.ok(Math.hypot(sample.data.ax - data.ax, sample.data.az - data.az) < 0.00005)
    assert.deepEqual({ ...sample.data, ax: data.ax, az: data.az }, data)
    assert.equal(decodeClientInput(packet.slice(0, -1)), null)
  }
  assert.equal(decodeClientInput(new Uint8Array([0x11, 0, 1])), null)
})

test('delta motion, countdowns and held inputs match fresh keyframes through corrections and departures', () => {
  const game = createGame(
    'horde',
    [
      { id: 'p', name: 'P', skin: 0, role: 'warrior' },
      { id: 'q', name: 'Q', skin: 1, role: 'mage' },
    ],
    99,
  )
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  const ack: Record<string, { seq: number; held: number }> = {
    p: { seq: 1, held: 0 },
    q: { seq: 500, held: 0 },
  }
  const [p, q] = game.actors
  game.timer = 12
  p.vx = 5
  p.vz = -2.5
  p.dashCd = 1.5
  game.events = []
  function check(first: boolean) {
    // Rooms send only the damage that changed.
    const data = { ...game, damage: first ? game.damage : {} }
    const msg = { type: 'state' as const, data, first, ack }
    const packet = enc.encode(msg)
    const out = dec.decode(packet)
    assert.deepEqual(out, decodeMessage(encodeState(msg)))
    assert.equal(out.type, 'state')
    // A render prediction must never mutate the next delta's baseline.
    out.data.actors[0].x = 30
    out.ack.p.held = 77
    return packet.length
  }
  check(true)
  for (let i = 1; i <= 100; i++) {
    const elapsed = i % 11 === 0 ? 1 / 60 : 0.05
    game.time += elapsed
    game.timer -= elapsed
    p.x += p.vx * elapsed
    p.z += p.vz * elapsed
    p.dashCd = Math.max(0, p.dashCd - elapsed)
    for (const entry of Object.values(ack)) entry.held += Math.round(elapsed * 60)
    if (i === 10) p.vx = -5
    if (i === 15) p.z += 0.09
    if (i === 25) {
      p.x = 9
      p.root = 0.4
      ack.p = { seq: 870, held: 0 }
    }
    if (i === 30) {
      ecs(game).remove([q])
      delete ack.q
    }
    if (i === 40) enc.reset()
    if (i === 50) {
      ack.p = { seq: 1, held: 0 }
      p.vx = p.vz = p.root = 0
    }
    const bytes = check(false)
    if (i === 1 || i === 100) assert.equal(bytes, 4, 'only the frame headers and elapsed time')
  }
})

test('stopped time and earned reactions agree on deltas, reconnects and the first live frame', () => {
  const g = createGame('training', [{ id: 'p', name: 'P', role: 'ranger', skin: 0 }])
  const [me, target] = g.actors
  g.time = 12.25
  me.vx = 5
  cast(g, me, 'light')
  g.events = []
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  const reconnect = createStateDecoder()
  const sync = (first = false) => {
    const msg = { type: 'state' as const, first, data: g, ack: {} }
    const packet = enc.encode(msg)
    const frame = dec.decode(packet)
    assert.equal(frame.type, 'state')
    assert.deepEqual(frame, decodeMessage(encodeState(msg)))
    assert.deepEqual(frame.data.hitStop, g.hitStop)
    assert.equal(frame.data.time, g.time)
    assert.equal(ecs(frame.data).shots.length, 1)
    assert.equal(ecs(frame.data).dummies[0].combo, undefined)
    const caster = ecs(frame.data).humans[0]
    assert.equal(caster.combo, me.combo)
    assert.equal(caster.comboUntil, me.comboUntil)
    return { frame, packet }
  }
  sync(true)
  me.combo = 'xb'
  me.comboUntil = g.time + 4
  g.hitStop = {
    kind: 'combo',
    owner: me.id,
    target: target.id,
    spell: 'xb',
    duration: 0.34,
    left: 0.3,
    x: -1.25,
    y: 0.75,
    z: 2.5,
    dx: 0,
    dz: -1,
  }
  sync()
  // A reconnect resets the shared baseline. Only the newcomer gets `first`.
  enc.reset()
  const key = sync()
  const joined = reconnect.decode(encodeState({ type: 'state', first: true, data: g, ack: {} }))
  assert.deepEqual(joined, { ...key.frame, first: true })
  key.frame.data.hitStop!.left = 0
  key.frame.data.actors[0].combo = undefined
  g.hitStop.left = 0.15
  const frozen = sync()
  assert.deepEqual(reconnect.decode(frozen.packet), frozen.frame)
  g.hitStop = undefined
  g.time += 0.05
  me.comboUntil = g.time + 4
  const resumed = sync()
  assert.deepEqual(reconnect.decode(resumed.packet), resumed.frame)
  me.combo = me.comboUntil = undefined
  sync()
})

test('decodeMessage and StateDecoder seamlessly handle JSON control messages and binary state frames', () => {
  const dec = createStateDecoder()
  const lobbyJson = JSON.stringify({
    type: 'lobby',
    self: 'p1',
    token: 'secret-token',
    data: { code: 'ABCDE', mode: 'pvp', difficulty: 'normal', host: 'p1', players: [] },
  })
  const errJson = JSON.stringify({ type: 'error', reason: 'Room full' })
  // String, Buffer (Node ws), and ArrayBuffer (browser) inputs all decode cleanly
  assert.equal(decodeMessage(lobbyJson).type, 'lobby')
  assert.equal(dec.decode(lobbyJson).type, 'lobby')
  assert.equal(dec.decode(Buffer.from(errJson)).type, 'error')
  assert.equal(dec.decode(new TextEncoder().encode(lobbyJson).buffer).type, 'lobby')

  const kit = { weapon: 3, tint: 7, finish: 4, charm: 4 }
  const g = createGame(
    'pvp',
    [{ id: 'p1', name: 'Sören', role: 'mage', skin: 2, avatar: 5, gear: 4, accessory: 2, face: 7, ...kit }],
    123,
  )
  const buf = encodeState({ type: 'state', first: true, ack: { p1: { seq: 3, held: 0 } }, data: g })
  assert.ok(buf instanceof Uint8Array && buf[0] === 0x01)
  const fromArrayBuf = dec.decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
  assert.equal(fromArrayBuf.type, 'state')
  assert.equal(fromArrayBuf.data.actors[0].name, 'Sören')
  const { weapon, tint, finish, charm } = fromArrayBuf.data.actors[0]
  assert.deepEqual({ weapon, tint, finish, charm }, kit)
})

test('stateful delta swarm maintains <0.002 precision through spawns, kills, knockbacks, craters, status, and full clear', () => {
  const player: Player = {
    id: 'p1',
    name: '太郎',
    role: 'ranger',
    skin: 1,
    avatar: 3,
    gear: 2,
    accessory: 1,
    face: 5,
  }
  const g = createBossPractice(player, 35, 'hard')
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  const [me, boss] = g.actors
  me.invuln = 60

  let seq = 0
  const sync = (first: boolean) => {
    const msg = {
      type: 'state' as const,
      first,
      ack: { [me.id]: { seq: ++seq, held: 0 } },
      data: g,
    }
    const wire = enc.encode(msg)
    assert.equal(wire[0], first ? 0x01 : 0x02)
    const out = dec.decode(wire)
    assert.equal(out.type, 'state')
    return { wire, out }
  }

  // Initial keyframe with boss brood readying
  const init = sync(true)
  assert.equal(init.out.data.actors[0].name, '太郎')
  assert.equal(init.out.data.actors[1].name, 'Monolith')
  assert.ok(init.out.data.actors[1].brood)

  // Step through windup (brood.sent === 0) and full volley spawning up to SWARM_LIMIT
  boss.brood!.next = g.time
  boss.brood!.width = 256
  for (let i = 0; i < 120; i++) {
    step(g, {}, dt)
    if (i % 3 === 0) {
      const { out } = sync(false)
      assert.equal(out.data.swarm.length, g.swarm.length)
      for (let j = 0; j < g.swarm.length; j++) {
        assert.equal(out.data.swarm[j].id, g.swarm[j].id)
        assert.ok(distance(out.data.swarm[j], g.swarm[j]) < 0.002)
      }
      assert.equal(ecs(out.data).swarm.length, g.swarm.length)
    }
  }
  assert.ok(g.swarm.length >= 1000)

  // Inject edge conditions on specific bugs: crater elevation y < 0, huge knockback spike (|ddx| > 127),
  // fieldHeat without burn, burn, slow, stun, root, and partial HP > 0.
  const b0 = g.swarm[0]
  const b1 = g.swarm[1]
  const b2 = g.swarm[2]
  b0.y = -0.375
  b0.x = Math.max(-18, Math.min(18, b0.x + 2.5)) // forces residual escape (> 127)
  b1.hp = 0.02 // tiny nonzero HP must not round to 0
  b1.fieldHeat = 0.8
  b1.burn = 0
  b2.burn = 1.5
  b2.slow = 1.2
  b2.stun = 0.5
  b2.root = 0.9

  const edge = sync(false).out.data
  assert.ok(Math.abs(edge.swarm[0].y - b0.y) < 0.02)
  assert.ok(distance(edge.swarm[0], b0) < 0.002)
  assert.ok(edge.swarm[1].hp > 0 && edge.swarm[1].fieldHeat && edge.swarm[1].burn === 0)
  assert.ok(
    edge.swarm[2].burn > 0 && edge.swarm[2].slow > 0 && edge.swarm[2].stun > 0 && edge.swarm[2].root > 0,
  )

  // Kill half the swarm + mix with fighter damage
  for (let i = 0; i < g.swarm.length; i += 2) hurt(g, me.id, g.swarm[i], 1, 'xb', 1, 0)
  step(g, {}, dt)
  const half = sync(false).out.data
  assert.equal(half.swarm.length, g.swarm.length)
  assert.ok(half.actors[0].swarmKills && half.actors[0].swarmKills > 0)
  for (let j = 0; j < g.swarm.length; j++) {
    assert.equal(half.swarm[j].id, g.swarm[j].id)
    assert.ok(distance(half.swarm[j], g.swarm[j]) < 0.002)
  }

  // Clear all remaining bugs in one sweep (N -> 0)
  for (const b of g.swarm) hurt(g, me.id, b, 1, 'bb', 0, 1)
  step(g, {}, dt)
  assert.equal(g.swarm.length, 0)
  const cleared = sync(false).out.data
  assert.equal(cleared.swarm.length, 0)
  assert.equal(ecs(cleared).swarm.length, 0)
})

test('delta codec handles projectile deflection, actor wipe/respawn, Hellbox boss, dummies, and custom colors', () => {
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  const g = createGame('training', [{ id: 'p1', name: 'Hero', role: 'warrior', skin: 0 }], 7)
  // Training includes non-default monster dummies ('Target', bot: undefined)
  const first = dec.decode(
    enc.encode({ type: 'state', first: true, ack: { p1: { seq: 1, held: 0 } }, data: g }),
  )
  assert.equal(first.type, 'state')
  const dummy = first.data.actors.find((a) => a.id === 'dummy-0')!
  assert.equal(dummy.name, 'Target')
  assert.equal(dummy.bot, undefined)
  assert.equal(dummy.maxHp, 72)

  // Spawn an enemy projectile, step, then simulate warrior deflection mid-flight
  ecs(g).spawnShot({
    id: 500,
    owner: 'mob-99',
    spell: 'b',
    color: RECIPES.b.color,
    heavy: false,
    charge: 0,
    x: 4,
    y: 1.1,
    z: 0,
    vx: -10,
    vy: 0,
    vz: 0,
    r: 0.2,
    life: 2,
    power: 10,
    splash: 0.5,
    lob: true,
  })
  g.time += 0.05
  let res = dec.decode(enc.encode({ type: 'state', first: false, ack: { p1: { seq: 2, held: 0 } }, data: g }))
  assert.equal(res.type, 'state')
  assert.equal(res.data.projectiles.length, 1)
  assert.equal(res.data.projectiles[0].owner, 'mob-99')
  assert.equal(res.data.projectiles[0].lob, true)

  // Deflect it in-place: owner, spell, color, vel, lob, life all change!
  const orb = g.projectiles[0]
  orb.owner = 'p1'
  orb.spell = 'xy'
  orb.color = '#123456' // custom non-recipe color too!
  orb.vx = 20
  orb.vz = 5
  orb.vy = 0
  orb.lob = false
  orb.life = 1.25
  g.time += 0.05
  res = dec.decode(enc.encode({ type: 'state', first: false, ack: { p1: { seq: 3, held: 0 } }, data: g }))
  assert.equal(res.type, 'state')
  assert.equal(res.data.projectiles[0].owner, 'p1')
  assert.equal(res.data.projectiles[0].spell, 'xy')
  assert.equal(res.data.projectiles[0].color, '#123456')
  assert.equal(res.data.projectiles[0].lob, undefined)
  assert.ok(Math.abs(res.data.projectiles[0].vx - 20) < 0.02)

  // Hellbox name derivation from its kind & removing all actors then adding one back
  const emptyActorsGame: Game = { ...g, time: g.time + 0.05, wave: 10, actors: [], projectiles: [] }
  res = dec.decode(enc.encode({ type: 'state', first: false, ack: {}, data: emptyActorsGame }))
  assert.equal(res.type, 'state')
  assert.equal(res.data.actors.length, 0)
  assert.equal(res.data.projectiles.length, 0)

  const hellbox = {
    ...g.actors[0],
    id: 'mob-777',
    kind: 'hellbox' as const,
    name: enemies.hellbox.name,
    role: enemies.hellbox.role,
    scale: enemies.hellbox.scale,
    skin: 0,
    bot: true,
    face: 0,
    avatar: 0,
    gear: 0,
    accessory: 0,
    maxHp: 480,
    hp: 480,
  }
  const withBoss: Game = { ...emptyActorsGame, time: emptyActorsGame.time + 0.05, actors: [hellbox] }
  res = dec.decode(enc.encode({ type: 'state', first: false, ack: {}, data: withBoss }))
  assert.equal(res.type, 'state')
  assert.equal(res.data.actors[0].name, 'Hellbox')
  assert.equal(res.data.actors[0].kind, 'hellbox')
  assert.equal(res.data.actors[0].scale, enemies.hellbox.scale)
})

test('binary protocol reduces wire bytes by >70% raw and post-deflate across PvP, Horde, 3072-bug Swarm, Reconnect, and inputs', () => {
  const runScenario = (game: Game, steps: number, inputFn: (g: Game, i: number) => Record<string, Input>) => {
    const enc = createStateEncoder()
    const dec = createStateDecoder()
    let lastPaint = -1
    const sentDmg: Record<number, number> = {}
    const events: Game['events'] = []
    let oldRaw = 0,
      oldWire = 0,
      newRaw = 0,
      newWire = 0
    let count = 0
    const emit = (first: boolean) => {
      const paint = game.paint.filter((p) => p.id > lastPaint)
      if (paint.length) lastPaint = paint.at(-1)!.id
      const damage: Record<number, number> = {}
      for (const k in game.damage) {
        if (game.damage[k] !== sentDmg[k]) damage[k] = sentDmg[k] = game.damage[k]
      }
      const ack = Object.fromEntries(
        game.actors
          .filter((a) => a.kind === 'player')
          .map((a, idx) => [a.id, { seq: count + idx + 1, held: 0 }]),
      )
      const msg = { type: 'state' as const, first, ack, data: { ...game, paint, damage, events } }
      const leg = legacyJsonSize(msg)
      const bin = enc.encode(msg)
      const decoded = dec.decode(bin)
      assert.equal(decoded.type, 'state')
      const cur = wireSize(bin)
      oldRaw += leg.raw
      oldWire += leg.wire
      newRaw += cur.raw
      newWire += cur.wire
      count++
      events.length = 0
    }
    emit(true)
    for (let i = 0; i < steps; i++) {
      step(game, inputFn(game, i), dt)
      events.push(...game.events)
      if ((i + 1) % 3 === 0 || game.phase === 'over') emit(false)
      if (game.phase === 'over') break
    }
    return { rawRatio: newRaw / oldRaw, wireRatio: newWire / oldWire }
  }

  // 1. 4-player PvP
  const pvp = createGame(
    'pvp',
    [
      { id: 'a1b2c3d4', name: 'Nova', role: 'mage', skin: 1, bot: true },
      { id: 'e5f6g7h8', name: 'Blitz', role: 'ranger', skin: 2, bot: true },
      { id: 'i9j0k1l2', name: 'Slash', role: 'warrior', skin: 3, bot: true },
      { id: 'm3n4o5p6', name: 'Drip', role: 'mage', skin: 4, bot: true },
    ],
    42,
    'hard',
  )
  const pvpStats = runScenario(pvp, 180, () => ({}))
  assert.ok(pvpStats.rawRatio < 0.1, `PvP raw ratio ${pvpStats.rawRatio}`)
  assert.ok(pvpStats.wireRatio < 0.2, `PvP wire ratio ${pvpStats.wireRatio}`)

  // 2. 4-player Horde
  const hordePlayers: Player[] = [
    { id: 'p1a2b3c4', name: 'Host', role: 'mage', skin: 0 },
    { id: 'p2a2b3c4', name: 'Ally1', role: 'ranger', skin: 1 },
    { id: 'p3a2b3c4', name: 'Ally2', role: 'warrior', skin: 2 },
    { id: 'p4a2b3c4', name: 'Ally3', role: 'mage', skin: 3 },
  ]
  const horde = createGame('horde', hordePlayers, 99, 'normal')
  step(horde, {}, horde.timer)
  const hordeStats = runScenario(horde, 240, (_g, i) =>
    Object.fromEntries(
      hordePlayers.map((p, idx) => {
        const c = (i + idx * 17) % 60
        return [
          p.id,
          {
            ...idle(),
            mx: Math.cos(i * 0.05 + idx),
            mz: Math.sin(i * 0.05 + idx),
            ax: Math.sin(i * 0.03 + idx),
            az: Math.cos(i * 0.03 + idx),
            mouse: true,
            aimDistance: 6.5,
            press: c === 0 ? [ELEMENTS[0], ELEMENTS[1]] : [],
            light: c < 10,
            heavy: c >= 30 && c < 42,
          },
        ]
      }),
    ),
  )
  assert.ok(hordeStats.rawRatio < 0.1, `Horde raw ratio ${hordeStats.rawRatio}`)
  assert.ok(hordeStats.wireRatio < 0.2, `Horde wire ratio ${hordeStats.wireRatio}`)

  // 3. Full 3072-bug Swarm (stateful delta + stateless)
  const sw = createBossPractice({ id: 'p1a2b3c4', name: 'Kit', role: 'warrior', skin: 0 }, 35, 'hard')
  const [boss] = ecs(sw).spawners
  sw.actors[0].invuln = 60
  boss.brood.next = sw.time
  boss.brood.width = SWARM_LIMIT
  step(sw, {}, 1.6)
  assert.equal(sw.swarm.length, SWARM_LIMIT)
  const swStats = runScenario(sw, 60, () => ({}))
  assert.ok(swStats.rawRatio < 0.2, `Swarm stateful raw ratio ${swStats.rawRatio}`)
  assert.ok(swStats.wireRatio < 0.25, `Swarm stateful wire ratio ${swStats.wireRatio}`)
  const statelessBuf = encodeState({
    type: 'state',
    first: false,
    ack: { p1a2b3c4: { seq: 1, held: 0 } },
    data: sw,
  })
  assert.ok(statelessBuf.byteLength < 25000, `Stateless 3072 swarm was ${statelessBuf.byteLength} B`)

  // 4. Reconnect full snapshot
  const reconMsg = {
    type: 'state' as const,
    first: true,
    ack: { p1a2b3c4: { seq: 50, held: 0 } },
    data: { ...horde, events: [] },
  }
  const reconOld = legacyJsonSize(reconMsg)
  const reconNew = wireSize(encodeState(reconMsg))
  assert.ok(reconNew.raw / reconOld.raw < 0.2, `Reconnect raw ratio ${reconNew.raw / reconOld.raw}`)
  assert.ok(reconNew.wire / reconOld.wire < 0.4, `Reconnect wire ratio ${reconNew.wire / reconOld.wire}`)

  // 5. Client input
  const inMsg = {
    type: 'input' as const,
    seq: 102,
    data: {
      ...idle(),
      mx: 1,
      mz: -1,
      ax: 0.707,
      az: 0.707,
      mouse: true,
      aimDistance: 9.5,
      press: ['x', 'b'] as ('x' | 'b')[],
      heavy: true,
    },
  }
  const inNew = encodeClientInput(inMsg).byteLength
  const inOld = Buffer.byteLength(JSON.stringify(inMsg))
  assert.ok(inNew / inOld < 0.15, `Input ratio ${inNew}/${inOld}`)
})

test('marks, plating, a crack, spent ground and affinity flags cross full frames and deltas, and clear again', () => {
  const g = createBossPractice({ id: 'p1', name: 'Kit', role: 'warrior', skin: 0 }, 35)
  const world = ecs(g)
  const [me, boss] = g.actors
  me.invuln = 60
  const monster = (kind: 'gunner' | 'brute') => {
    const { name, role } = enemies[kind]
    const a = actor({ id: 'mob-' + ++g.seq, name, role, bot: true, skin: 0 }, { x: 0, z: 0 }, kind, 500)
    a.armor = a.maxArmor = enemyArmor(kind, g.wave, 1)
    a.stun = 60
    return world.spawnFighter(a)
  }
  // One swing meets a plated body and one that resists Fire.
  const spit = monster('gunner')
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  const events: Game['events'] = []
  let seq = 0
  const ward = (a: Actor) => [a.mark, a.armor, a.maxArmor, !!a.exposed]
  const sync = (first = false) => {
    const msg = {
      type: 'state' as const,
      first,
      ack: { [me.id]: { seq: ++seq, held: 0 } },
      data: { ...g, events: events.splice(0) },
    }
    const wire = enc.encode(msg)
    assert.equal(wire[0], first ? 0x01 : 0x02)
    const out = dec.decode(wire)
    const keyframe = decodeMessage(encodeState(msg))
    assert.ok(out.type === 'state' && keyframe.type === 'state')
    assert.equal(out.data.actors.length, g.actors.length)
    for (const [i, real] of g.actors.entries()) {
      const seen: Actor = out.data.actors[i]
      assert.deepEqual(ward(seen), ward(keyframe.data.actors[i]), 'the delta and a keyframe agree')
      assert.equal(seen.mana, Math.floor(real.mana))
      assert.equal(seen.mana, keyframe.data.actors[i].mana)
      assert.equal(seen.mark, real.mark)
      assert.equal(seen.maxArmor, real.maxArmor)
      assert.ok(Math.abs(seen.armor! - real.armor!) <= 1 / 32)
      assert.equal(seen.armor === 0, real.armor === 0)
      assert.equal(!!seen.exposed, real.exposed! > 0)
    }
    const spent = g.fields.map((f) => [f.id, f.spent])
    assert.deepEqual(
      out.data.fields.map((f) => [f.id, f.spent]),
      spent,
    )
    assert.deepEqual(
      keyframe.data.fields.map((f) => [f.id, f.spent]),
      spent,
    )
    return out.data
  }
  const swing = (spell: Element) => {
    world.clearSpells()
    Object.assign(spit, { x: boss.x + 1.7, z: boss.z, vx: 0, vz: 0 })
    Object.assign(me, { x: boss.x + 0.8, z: boss.z + 2.4, dx: 0, dz: -1 })
    g.events = []
    me.queue = [spell]
    me.attack = 'light'
    cast(g, me, 'light')
    events.push(...g.events)
    step(g, {}, dt)
    events.push(...g.events)
  }
  const run = (seconds: number) => {
    let last = sync()
    // Marks and plating count down in combat time, including across a stop.
    const until = g.time + seconds
    for (let i = 1; g.time < until - 1e-9 && g.phase !== 'over'; i++) {
      step(g, {}, dt)
      events.push(...g.events)
      if (i % 3 === 0) last = sync()
    }
    return last
  }
  const find = (data: Game, a: Actor) => data.actors.find((b) => b.id === a.id)!
  const hit = (data: Game, a: Actor) => data.events.find((e) => e.kind === 'hit' && e.target === a.id)!

  const init = sync(true)
  assert.equal(find(init, boss).armor, boss.maxArmor)
  assert.ok(boss.maxArmor! > 0)
  assert.deepEqual(ward(find(init, spit)), [undefined, 0, 0, false])
  assert.deepEqual(ward(find(init, me)), [undefined, 0, 0, false])

  swing('b')
  const primed = sync()
  assert.deepEqual([find(primed, boss).mark, find(primed, spit).mark], ['fire', 'fire'])
  assert.equal(find(primed, boss).armor, boss.maxArmor)
  assert.deepEqual([hit(primed, spit).resist, hit(primed, spit).weak], [true, undefined])
  assert.deepEqual([hit(primed, boss).resist, hit(primed, boss).weak], [undefined, undefined])

  // Steam spends both marks, bites into the plate and is weak against Fire.
  swing('x')
  const blast = sync()
  assert.ok(blast.events.some((e) => e.kind === 'reaction' && e.spell === 'xb'))
  assert.deepEqual([find(blast, boss).mark, find(blast, spit).mark], [undefined, undefined])
  assert.ok(boss.armor! > 0 && find(blast, boss).armor! < boss.maxArmor!)
  assert.deepEqual([hit(blast, spit).weak, hit(blast, spit).resist], [true, undefined])
  // The mist it leaves is spent ground, on its first frame and on later deltas.
  assert.ok(primed.fields.length > 0 && primed.fields.every((f) => !f.spent))
  assert.ok(blast.fields.length > 0 && blast.fields.every((f) => f.spent))
  assert.ok(run(0.2).fields.some((f) => f.spent))

  // A mark that nobody sets off fades on the replica too.
  swing('y')
  assert.equal(find(sync(), spit).mark, 'spark')
  assert.equal(find(run(MARK_SECONDS + 0.1), spit).mark, undefined)

  let cracked: Game | undefined
  for (let i = 0; i < 16 && !cracked; i++) {
    swing(i % 2 ? 'y' : 'b')
    const data = sync()
    if (data.events.some((e) => e.kind === 'crack')) cracked = data
  }
  assert.ok(cracked)
  const crack = cracked.events.find((e) => e.kind === 'crack')!
  assert.deepEqual([crack.target, crack.owner], [boss.id, me.id])
  assert.ok(Math.abs(crack.x - boss.x) < 0.1 && crack.y > 0)
  assert.deepEqual(ward(find(cracked, boss)), [undefined, 0, boss.maxArmor, true])

  // A reinforcement arrives plated in the middle of the stream.
  const blot = monster('brute')
  Object.assign(blot, { x: 6, z: 6 })
  assert.deepEqual(ward(find(sync(), blot)), [undefined, blot.maxArmor, blot.maxArmor, false])

  const closed = run(EXPOSED_SECONDS + 0.1)
  assert.deepEqual(ward(find(closed, boss)), [undefined, 0, boss.maxArmor, false])
  const rearmed = run(enemies.monolith.rearm - EXPOSED_SECONDS)
  assert.deepEqual(ward(find(rearmed, boss)), [undefined, boss.maxArmor, boss.maxArmor, false])
  assert.equal(boss.armor, boss.maxArmor)
})

test('kinds past the first eight and every phase survive full and delta frames', () => {
  const g = createGame('horde', [{ id: 'p1', name: 'Hero', role: 'mage', skin: 0 }], 5)
  const w = ecs(g)
  w.remove(g.actors.filter((a) => a.kind !== 'player'))
  // Every enemy kind, so a kind missing from the wire table fails here.
  for (const [i, kind] of (Object.keys(enemies) as EnemyKind[]).entries()) {
    const { name, role } = enemies[kind]
    const foe = actor(
      { id: 'mob-' + (900 + i), name, role, bot: true, skin: 0 },
      { x: i - 5, z: -4 },
      kind,
      50,
    )
    w.spawnFighter(foe)
  }
  const enc = createStateEncoder()
  const dec = createStateDecoder()
  let seq = 0
  const sync = (first: boolean) => {
    g.time += 0.05
    const wire = enc.encode({ type: 'state', first, ack: { p1: { seq: ++seq, held: 0 } }, data: g })
    const out = dec.decode(wire)
    assert.ok(out.type === 'state')
    return { frame: wire[0], out }
  }
  const view = (game: Game) => game.actors.map((a) => [a.kind, a.name, a.role, a.scale])
  const full = sync(true)
  assert.equal(full.frame, 0x01)
  assert.equal(full.out.first, true)
  assert.deepEqual(view(full.out.data), view(g))

  // A live actor that changes kind travels in the delta meta byte.
  const { name, role, scale } = enemies.shellac
  Object.assign(g.actors[1], { kind: 'shellac', name, role, scale })
  for (const phase of ['break', 'over', 'playing', 'intro', 'draft', 'ascend'] as const) {
    g.phase = phase
    const delta = sync(false)
    assert.equal(delta.frame, 0x02)
    assert.equal(delta.out.data.phase, phase)
    assert.deepEqual(view(delta.out.data), view(g))
    const keyframe = decodeMessage(encodeState({ type: 'state', first: false, ack: {}, data: g }))
    assert.ok(keyframe.type === 'state')
    assert.equal(keyframe.first, false)
    assert.equal(keyframe.data.phase, phase)
    assert.deepEqual(view(keyframe.data), view(g))
  }
})
