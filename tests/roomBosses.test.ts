import assert from 'node:assert/strict'
import { test, vi, type TestContext } from 'vite-plus/test'
import { isBoss, type BossKind } from '../src/enemies.ts'
import { bossWave, jump, shield } from '../src/lab/sim.ts'
import { GIMMICK_FIELDS, idle, type Actor, type Game } from '../src/model.ts'
import { decodeMessage, encodeState } from '../src/protocol.ts'
import { advance } from '../src/roomClient.ts'
import { roomServer, type Packet } from './roomServer.ts'

// The room's own match, reached only to open it on a boss wave.
const room = vi.hoisted(() => ({ game: undefined as unknown, stepped: () => {} }))
vi.mock('../src/sim.ts', async (original) => {
  const sim = await original<typeof import('../src/sim.ts')>()
  return {
    ...sim,
    createGame: (...args: Parameters<typeof sim.createGame>) => (room.game = sim.createGame(...args)),
    step: (...args: Parameters<typeof sim.step>) => {
      sim.step(...args)
      room.stepped()
    },
  }
})

const key = (g: Game) => Math.round(g.time * 1000) + ':' + Math.round(g.timer * 1000)
// What a client draws of a boss: its own state, and every part it owns.
function view(g: Game, kind: BossKind) {
  const boss = g.actors.find((a) => isBoss(a.kind))
  if (!boss) return undefined
  return {
    kind: boss.kind,
    hp: boss.hp,
    state: kind in GIMMICK_FIELDS ? boss[kind as keyof Actor] : undefined,
    parts: g.actors.filter((a) => a.prop).map((a) => [a.id, a.kind, a.hp, a.prop, a.x, a.y, a.z]),
  }
}

async function meet(t: TestContext, kind: BossKind) {
  const join = await roomServer(t)
  const host = await join('horde', 'Host', undefined, { role: 'mage' }, 'normal')
  const code = (await host.next('lobby')).data.code
  const guest = await join('horde', 'Guest', code, { role: 'ranger' })
  await guest.next('lobby')
  host.send({ type: 'start' })
  const seats = [host, guest].map((link) => ({ link, game: undefined as Game | undefined }))
  const follow = async (s: (typeof seats)[number]) => {
    const m: Packet<'state'> = await s.link.next('state')
    s.game = m.first ? m.data : advance(s.game!, m.data)
    return s.game
  }
  await Promise.all(seats.map(follow))
  const game = room.game as Game
  const truth = new Map<string, ReturnType<typeof view>>()
  room.stepped = () => {
    shield(game)
    // Skip the entrance.
    if (game.phase === 'intro') game.timer = Math.min(game.timer, 0.1)
    // Undertow swims a while before its first charge. Bring it forward.
    const u = game.actors.find((a) => a.undertow)?.undertow
    if (u) u.next = Math.min(u.next, 1)
    // Kingpin bowls at once, so its balls are rolling while they are compared.
    const k = game.actors.find((a) => a.kingpin)?.kingpin
    if (k) k.next = Math.min(k.next, game.time + 0.2)
    const copy = decodeMessage(encodeState({ type: 'state', first: true, ack: {}, data: game }))
    assert.ok(copy.type === 'state')
    truth.set(key(copy.data), view(copy.data, kind))
  }
  t.onTestFinished(() => {
    room.stepped = () => {}
  })
  jump(game, bossWave(game, kind))
  let compared = 0
  const states = new Set<string>()
  const places = new Set<string>()
  const end = Date.now() + 4000
  while (Date.now() < end) {
    host.send({ type: 'input', seq: compared + 1, data: { ...idle(), mx: Math.sin(compared / 9) } })
    for (const s of seats) {
      const g = await follow(s)
      if (g.phase !== 'playing' || !truth.has(key(g))) continue
      const seen = view(g, kind)
      if (!seen) continue
      assert.deepEqual(seen, truth.get(key(g)), `${kind} at ${g.time}`)
      states.add(JSON.stringify(seen.state))
      places.add(JSON.stringify(seen.parts.map((p) => p.slice(4))))
      compared++
    }
  }
  return { compared, states: states.size, places: places.size }
}

for (const kind of [
  'undertow',
  'thicket',
  'kingpin',
  'bellows',
  'dollop',
  'hellbox',
  'hush',
  'verdict',
  'maker',
] as const)
  test(`both players in a room see the same ${kind} the server does`, { timeout: 15000 }, async (t) => {
    const { compared, states, places } = await meet(t, kind)
    assert.ok(compared > 60 && states > 3, `${compared} updates, ${states} states`)
    if (kind === 'kingpin') assert.ok(places > 10, `${places} arrangements of balls and pins`)
  })
