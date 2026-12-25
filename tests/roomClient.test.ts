import assert from 'node:assert/strict'
import { test, vi, type TestContext } from 'vite-plus/test'
import { idle, type Game } from '../src/model.ts'
import { Prediction, snapshotAge } from '../src/prediction.ts'
import { createStateEncoder, decodeClientInput, type ServerMessage } from '../src/protocol.ts'
import { InputStream, RoomClient, advance } from '../src/roomClient.ts'
import { keepSeat, takeSeat } from '../src/seat.ts'
import { createGame } from '../src/sim.ts'

test('remote motion stays continuous through uneven delivery and stops extrapolating on a stall', () => {
  let age = 0,
    previous = 0
  // 20 Hz updates arrive after four frames, then two, then three.
  for (const [i, time] of [0, 0, 0, 0, 0.05, 0.05, 0.1, 0.1, 0.1, 0.15].entries()) {
    age = snapshotAge(age, i ? 1 / 60 : 0, time - previous)
    assert.ok(Math.abs(time + age - i / 60) < 1e-6)
    previous = time
  }
  assert.equal(snapshotAge(age, 0.2, 0), 0.05)
  assert.equal(snapshotAge(0.05, 0.02, 0.2), 0)
  assert.equal(snapshotAge(0.05, 0.02, -1), 0)
})

test('prediction keeps sequencing controls through a stop without replaying frozen motion', () => {
  const game = createGame('training', [{ id: 'p', name: 'P', role: 'mage', skin: 0 }])
  const prediction = new Prediction()
  const ack = { seq: 0, held: 0 }
  const move = { ...idle(), mx: 1 }
  const dt = 1 / 60
  prediction.reconcile(game, 'p', ack)
  const seq = prediction.sample(game, 'p', move, dt)
  game.hitStop = {
    kind: 'smash',
    spell: 'yyyy',
    owner: 'p',
    target: 'dummy-0',
    x: 0,
    y: 1,
    z: 0,
    dx: 0,
    dz: 1,
    duration: 0.24,
    left: 0.2,
  }
  const before = structuredClone(game.actors)
  prediction.reconcile(game, 'p', ack)
  assert.equal(prediction.sample(game, 'p', { ...move, dash: true }, dt), seq + 1)
  assert.deepEqual(game.actors, before)
  game.hitStop = undefined
  const fresh = new Prediction()
  const expected = structuredClone(game)
  fresh.reconcile(expected, 'p', ack)
  fresh.sample(expected, 'p', idle(), dt)
  prediction.reconcile(game, 'p', ack)
  prediction.sample(game, 'p', idle(), dt)
  assert.deepEqual(game.actors, expected.actors)
})

test('continuous aim is coalesced but triggers, movement and one-shot inputs stay responsive', () => {
  const stream = new InputStream()
  const point = { ...idle(), ax: 1, mouse: true, aimDistance: 5 }
  assert.ok(stream.sample(point, 0))
  assert.ok(!stream.sample({ ...point, aimDistance: 5.001 }, 50))
  assert.ok(!stream.sample({ ...point, mx: 0.002 }, 100))
  assert.ok(stream.sample(point, 150), 'refresh held controls before the server idles them')
  assert.ok(stream.sample({ ...point, mx: 1 }, 167))
  assert.ok(stream.sample({ ...point, heavy: true }, 168))
  assert.ok(stream.sample({ ...point, az: 1 }, 169))
  assert.ok(stream.sample({ ...point, dash: true }, 170))
  assert.ok(stream.sample({ ...point, clear: true }, 171))
  assert.ok(stream.sample({ ...point, press: ['x'] }, 172))
  assert.ok(stream.sample({ ...point, press: ['x'] }, 173))
  assert.ok(!stream.sample(point, 190), 'one-shot inputs need no release packet')
  let sent = 0
  for (let i = 0; i < 120; i++) {
    if (stream.sample({ ...point, ax: Math.cos(i / 60), az: Math.sin(i / 60) }, 500 + (i * 1000) / 120))
      sent++
  }
  assert.equal(sent, 30)
})

function session(t: TestContext) {
  vi.useFakeTimers()
  const sockets: Socket[] = []
  class Socket {
    static OPEN = 1
    static CLOSING = 2
    readyState = 1
    sent: (string | Uint8Array)[] = []
    onmessage!: (event: { data: string | Uint8Array }) => void
    onopen!: () => void
    onclose!: () => void
    closed?: number
    constructor() {
      sockets.push(this)
    }
    send(value: string | Uint8Array) {
      this.sent.push(value)
    }
    close(code: number) {
      this.closed = code
      this.readyState = 2
      // Simulate a dead link where the close handshake never finishes.
    }
  }
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('document', { hidden: false })
  const player = { id: 'p', name: 'Host', role: 'mage' as const, skin: 0 }
  const game = createGame('horde', [player])
  const messages: ServerMessage[] = []
  const lost = vi.fn()
  const retrying = vi.fn()
  const client = new RoomClient(
    'ws://localhost/play',
    { type: 'join', mode: 'horde', player },
    {
      message: (msg) => messages.push(msg),
      lost,
      retrying,
    },
  )
  t.onTestFinished(() => {
    client.close()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  const encoder = createStateEncoder()
  const state = (socket: Socket, first: boolean, seq = 0) => {
    game.time += 0.05
    socket.onmessage({
      data: encoder.encode({ type: 'state', data: game, first, ack: { p: { seq, held: 0 } } }),
    })
  }
  const join = (socket: Socket, resuming = false) => {
    socket.onopen()
    socket.onmessage({
      data: JSON.stringify({
        type: 'lobby',
        self: 'p',
        token: 'seat',
        resuming,
        data: { code: 'TESTS', mode: 'horde' },
      }),
    })
  }
  join(sockets[0])
  state(sockets[0], true)
  return { client, sockets, join, state, messages, lost, retrying }
}

test('silent sockets retry without a close event, ignore late data and resume only on a keyframe', (t) => {
  const { client, sockets, join, state, messages, lost, retrying } = session(t)
  const [old] = sockets
  vi.advanceTimersByTime(3500)
  assert.equal(old.closed, 4000)
  assert.equal(retrying.mock.calls.length, 1)
  const resumed = sockets[1]
  join(resumed, true)
  const request = JSON.parse(resumed.sent[0] as string)
  assert.equal(request.token, 'seat')
  assert.equal(request.code, 'TESTS')
  old.onclose()
  state(old, false)
  assert.deepEqual(
    messages.map((msg) => msg.type),
    ['lobby', 'state', 'lobby'],
  )
  state(resumed, true)
  client.input({ ...idle(), dash: true }, 1, 100)
  const sample = decodeClientInput(resumed.sent[1] as Uint8Array)
  assert.ok(sample?.data.dash)
  state(resumed, false, 1)
  assert.deepEqual(
    messages.map((msg) => msg.type),
    ['lobby', 'state', 'lobby', 'state', 'state'],
  )
  assert.ok(!lost.mock.calls.length)
  client.close()
  assert.equal(resumed.closed, 1000)
  resumed.onclose()
  vi.advanceTimersByTime(20000)
  assert.equal(sockets.length, 2)
})

test('missing upstream acknowledgements trigger recovery, bounded even when only the lobby replies', (t) => {
  const { client, sockets, join, state, lost, retrying } = session(t)
  for (let i = 0; i < 16; i++) {
    client.input(idle(), i + 1, i * 200)
    vi.advanceTimersByTime(200)
    state(sockets[0], false)
  }
  assert.equal(retrying.mock.calls.length, 1)
  vi.advanceTimersByTime(450)
  join(sockets[1], true)
  vi.advanceTimersByTime(15000)
  assert.equal(lost.mock.calls.length, 1)
  assert.equal(retrying.mock.calls.length, 1)
  assert.ok(sockets.length > 2)
})

test('a page that freezes while a floor is built keeps its healthy connection', (t) => {
  const { client, sockets, state, retrying } = session(t)
  const [socket] = sockets
  vi.advanceTimersByTime(400)
  client.input({ ...idle(), mx: 1 }, 1, 0)
  // The clock moves but no timer or message runs, as when the main thread is
  // busy. The overdue check comes first, then the updates that queued up.
  vi.setSystemTime(Date.now() + 4000)
  vi.advanceTimersByTime(100)
  assert.equal(socket.closed, undefined)
  state(socket, false)
  state(socket, false, 1)
  vi.advanceTimersByTime(1000)
  assert.equal(retrying.mock.calls.length, 0)
  // A link that is still silent after the freeze is dropped as before.
  vi.setSystemTime(Date.now() + 4000)
  vi.advanceTimersByTime(1000)
  assert.equal(socket.closed, 4000)
  assert.equal(retrying.mock.calls.length, 1)
})

test('updates build up paint and damage on one floor and start clean on the next', () => {
  const base = createGame('horde', [{ id: 'p', name: 'Host', role: 'mage', skin: 0 }])
  const stain = (id: number) => ({ id, x: 0, z: 0, r: 1, color: '', owner: '', spell: 'x' as const, time: 0 })
  let game: Game = { ...base, damage: { 1: 5, 2: 7 }, paint: [stain(1)] }
  game = advance(game, { ...base, damage: { 2: 9 }, paint: [stain(2)] })
  assert.deepEqual(game.damage, { 1: 5, 2: 9 })
  assert.deepEqual(
    game.paint.map((p) => p.id),
    [1, 2],
  )
  game = advance(game, { ...base, layout: base.layout + 1, damage: { 3: 1 }, paint: [stain(3)] })
  assert.deepEqual(game.damage, { 3: 1 })
  assert.deepEqual(
    game.paint.map((p) => p.id),
    [3],
  )
})

test('a reloaded page takes its seat back once, and only while the room holds it', (t) => {
  const { client, sockets, join, state } = session(t)
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  })
  keepSeat(client.seat())
  const seat = takeSeat()
  assert.ok(seat?.match)
  assert.equal(takeSeat(), undefined, 'a second page cannot use the same pass')

  // The new page has no memory of the match, so the lobby reply names its fighter.
  const messages: ServerMessage[] = []
  const lost = vi.fn()
  const player = { id: 'p', name: 'Host', role: 'mage' as const, skin: 0 }
  const page = new RoomClient(
    'ws://localhost/play',
    { type: 'join', mode: seat.mode, player },
    { message: (msg) => messages.push(msg), lost, retrying: vi.fn() },
    seat,
  )
  join(sockets[1], true)
  const request = JSON.parse(sockets[1].sent[0] as string)
  assert.deepEqual([request.code, request.token], ['TESTS', 'seat'])
  assert.ok(messages[0].type === 'lobby' && messages[0].self === 'p' && messages[0].resuming)
  state(sockets[1], true)
  assert.ok(messages[1].type === 'state' && messages[1].first)
  page.input(idle(), 1, 0)
  assert.equal(sockets[1].sent.length, 2)
  page.close()

  keepSeat(seat)
  vi.advanceTimersByTime(15000)
  assert.equal(takeSeat(), undefined)
  store.set('splotch-seat', '{')
  assert.equal(takeSeat(), undefined)
  assert.equal(lost.mock.calls.length, 0)
})
