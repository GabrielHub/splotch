import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'vite-plus/test'
import { Sound } from '../src/audio.ts'
import { distance } from '../src/collision.ts'
import { bearing, behind, nearest } from '../src/earshot.ts'
import { ecs } from '../src/ecs/world.ts'
import { bend, Flybys, loudness, pass, PASS, passes } from '../src/flyby.ts'
import type { Game, GameEvent, Player, Projectile } from '../src/model.ts'
import { createGame } from '../src/sim.ts'
import type { Synth } from '../src/synth.ts'
import { layout } from '../src/terrain.ts'

const person = (id: string): Player => ({ id, name: id, skin: 0, role: 'mage' })
const both = new Set(['p1', 'p2'])
const one = new Set(['p1'])

// Player 1 on one side of a block and a sound on the other. Player 2 is beside it.
function court() {
  const game = createGame('pvp', [person('p1'), person('p2'), person('foe')], 7)
  game.phase = 'playing'
  const wall = layout(game).covers.find((b) => Math.hypot(b.x, b.z) < 11)!
  const d = Math.hypot(wall.x, wall.z) || 1
  const side = { x: (wall.x / d) * 3, z: (wall.z / d) * 3 }
  const far = { x: wall.x - side.x, z: wall.z - side.z }
  const [me, you] = ['p1', 'p2'].map((id) => ecs(game).fighter(id)!)
  Object.assign(me, { x: wall.x + side.x, z: wall.z + side.z })
  Object.assign(you, { x: far.x + 1, z: far.z })
  return { game, wall, far, me, you }
}
const shot = (game: Game, more: Partial<Projectile>): Projectile => {
  const p: Projectile = {
    id: ++game.seq,
    x: -10,
    z: 0,
    y: 1,
    vx: 38,
    vy: 0,
    vz: 0,
    owner: 'foe',
    spell: 'ink',
    color: '#000',
    heavy: false,
    charge: 0,
    r: 0.15,
    life: 1,
    power: 1,
    splash: 0.3,
    ...more,
  }
  ecs(game).spawnShot(p)
  return p
}

test('a sound is heard by the nearest player still standing', () => {
  const { game, far, me, you } = court()
  assert.equal(nearest(game, both, far), you)
  assert.equal(nearest(game, one, far), me)
  you.hp = 0
  assert.equal(nearest(game, both, far), me)
  me.hp = 0
  assert.equal(nearest(game, both, far), you, 'a team that is down still hears')
  assert.equal(nearest(game, new Set(), far), undefined)
})

test('cover hides a sound only from a screen where nobody has a clear line to it', () => {
  const { game, wall, far, me, you } = court()
  assert.ok(behind(game, one, far))
  assert.ok(!behind(game, both, far), 'the other half of the couch can see it')
  Object.assign(you, { x: me.x, z: me.z })
  assert.ok(behind(game, both, far))
  assert.ok(!behind(game, one, wall), 'what hits the cover itself is in the open')
  game.damage[wall.id] = wall.hp
  assert.ok(!behind(game, one, far), 'and so is everything once it has gone')
})

test('ahead is up the screen, and down a page on its edge is down', () => {
  const { game } = court()
  const ear = { x: 0, z: 0 }
  assert.deepEqual(bearing(game, ear, { x: 3, z: -4 }), { x: 3, y: 0, z: -4 })
  assert.equal(bearing(game, ear, { x: 0.5, z: 0.5 }), undefined, 'on top of the listener')
  game.venue = 'Loose Leaf'
  const below = bearing(game, ear, { x: 0, z: 6 })!
  assert.ok(below.y < 0 && below.z < 0)
})

test('a pitch is high on the way in, true alongside and low on the way out', () => {
  const ear = { x: 0, z: 0 }
  const at = (x: number, speed = 38) => bend({ x, z: 1.5, vx: speed, vz: 0 }, ear)
  assert.ok(Math.abs(at(0) - 1) < 1e-9)
  assert.ok(at(-8) > 1.5 && at(8) < 0.75)
  for (let x = -8; x < 8; x += 0.5) assert.ok(at(x + 0.5) < at(x), 'it only ever falls')
  // Slow shots bend less, and nothing bends without end.
  assert.ok(at(-8, 10) > 1.08 && at(-8, 10) < 1.2)
  assert.ok(at(-8, 1e4) < 2)
  assert.ok(loudness(1) > loudness(4) && loudness(0) === PASS.level)
})

test('only a shot that will go by close enough is worth a sound', () => {
  const { game } = court()
  const ear = { x: 0, z: 0 }
  assert.deepEqual(pass({ x: -10, z: 2, vx: 20, vz: 0 }, ear), { at: 0.5, by: 2 })
  assert.ok(passes(shot(game, { z: 1 }), ear))
  assert.ok(!passes(shot(game, { z: PASS.near + 1 }), ear), 'wide')
  assert.ok(!passes(shot(game, { x: 4 }), ear), 'already gone')
  assert.ok(!passes(shot(game, { life: 0.1 }), ear), 'lands short')
  assert.ok(!passes(shot(game, { vx: 5 }), ear), 'slow')
  assert.ok(!passes(shot(game, { lob: true }), ear))
})

test('shots start, follow and end their own sounds, a few at a time, and hold their breath in a pause', () => {
  const { game, me } = court()
  Object.assign(me, { x: 0, z: 0 })
  const log: { hz: number; levels: number[]; bends: number[]; ended: boolean }[] = []
  const synth = {
    ctx: { currentTime: 0 },
    whistle(hz: number) {
      const v = { hz, levels: [] as number[], bends: [] as number[], ended: false }
      log.push(v)
      return {
        move: (level: number, by: number) => (v.levels.push(level), v.bends.push(by)),
        end: () => (v.ended = true),
      }
    },
  }
  const flybys = new Flybys()
  const tick = (dt: number) => {
    synth.ctx.currentTime += dt
    flybys.update(game, one, 0, synth as unknown as Synth)
  }
  shot(game, { owner: 'p1' })
  tick(1 / 60)
  assert.equal(log.length, 0, 'a shot of their own only leaves')
  const darts = [1, 1.5, 2, 2.5, 3].map((z) => shot(game, { z }))
  const heavy = shot(game, { z: 1, r: 0.3 })
  tick(1 / 60)
  assert.equal(log.length, PASS.most)
  for (let i = 0; i < 20; i++) {
    for (const p of [...darts, heavy]) p.x += 38 / 60
    tick(1 / 60)
  }
  const [first] = log
  assert.ok(first.bends[0] > 1.3 && first.bends.at(-1)! < 0.8)
  assert.ok(Math.max(...first.levels) > first.levels[0] * 3)
  // The match stops, and so does the sound, without anybody telling it to.
  for (let i = 0; i < 12; i++) tick(1 / 60)
  assert.equal(first.levels.at(-1), 0)
  ecs(game).clearSpells()
  tick(1 / 60)
  assert.ok(log.every((v) => v.ended))
  shot(game, { z: 1, r: 0.3 })
  tick(1 / 60)
  assert.ok(log.at(-1)!.hz < first.hz, 'a big one is lower')
  flybys.stop()
  assert.ok(log.at(-1)!.ended)
})

const g = globalThis as unknown as { document?: unknown }
const was = g.document
beforeEach(() => void (g.document = { hidden: false }))
afterEach(() => void (g.document = was))

test('cover never muffles a warning or a blow of your own', () => {
  const { game, far } = court()
  const sound = new Sound({ sound: true, musicVolume: 0, effectsVolume: 90, track: 'classic' })
  let hidden: boolean | undefined
  const synth = {
    ctx: { currentTime: 0, state: 'running' },
    background: { gain: { cancelScheduledValues() {}, setTargetAtTime() {} } },
    voice: () => () => {},
    effectBus: (_: number, __: boolean, behind: boolean) => (hidden = behind),
  }
  sound.begin(game, 'p1', false)
  Object.assign(sound, { synth })
  const say = (kind: GameEvent['kind'], owner = 'foe', more: Partial<GameEvent> = {}) => {
    hidden = undefined
    synth.ctx.currentTime += 1
    sound.event(
      { id: 1, kind, owner, spell: 'b', color: '', x: far.x, y: 0, z: far.z, dx: 0, dz: 1, r: 1, ...more },
      game,
      0,
    )
    return hidden
  }
  assert.ok(distance(far, ecs(game).fighter('p1')!) > 4)
  assert.equal(say('impact'), true)
  assert.equal(say('cast'), true)
  for (const kind of ['slam', 'press', 'spines', 'plunge', 'crack', 'wave', 'draft'] as const)
    assert.equal(say(kind), false, kind)
  assert.equal(say('impact', 'p1'), false)
  ecs(game).fighter('foe')!.kind = 'monolith'
  assert.equal(say('impact'), false, 'nothing hides a boss')
  assert.equal(say('hit', 'foe', { target: 'p1' }), false)
})

// Just enough of an audio graph to see what is built. `rate` is the sound card's own.
function studio(rate: number) {
  const made: string[] = []
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} })
  const node = (kind: string) => () => {
    made.push(kind)
    const known: Record<string, unknown> = { connect: (to: unknown) => to, start() {}, stop() {} }
    return new Proxy(known, { get: (o, k: string) => (o[k] ??= param()) })
  }
  return class {
    static made = made
    state = 'running'
    currentTime = 0
    destination = {}
    sampleRate: number
    closed = false
    constructor(options?: { sampleRate: number } | number) {
      this.sampleRate = typeof options === 'object' ? options.sampleRate : rate
    }
    createGain = node('gain')
    createPanner = node('head')
    createStereoPanner = node('side')
    createConvolver = node('room')
    createBiquadFilter = node('filter')
    createOscillator = node('tone')
    createBufferSource = node('source')
    createDynamicsCompressor = node('press')
    createPeriodicWave = () => ({})
    createBuffer = (_: number, length: number) => ({
      duration: 1,
      getChannelData: () => new Float32Array(length),
    })
    startRendering = async () => ({ getChannelData: () => new Float32Array(9600).fill(1) })
    close = async () => void (this.closed = true)
  }
}

test('headphones place sounds with a head only once it has been measured, and only if still wanted', async () => {
  const w = globalThis as unknown as Record<string, unknown>
  const before = [w.AudioContext, w.OfflineAudioContext, w.window]
  const Studio = studio(192000)
  Object.assign(w, { AudioContext: Studio, OfflineAudioContext: Studio, window: { AudioContext: Studio } })
  try {
    const settings = {
      sound: true,
      musicVolume: 0,
      effectsVolume: 90,
      track: 'classic' as const,
      headphones: false,
    }
    const sound = new Sound(settings)
    sound.enable()
    const { synth } = sound as unknown as { synth: Synth }
    assert.equal(synth.ctx.sampleRate, 48000, 'a fast sound card is not worth five times the work')
    const right = { x: 5, y: 0, z: 0 }
    const uses = () => {
      Studio.made.length = 0
      synth.effectBus(Math.random(), false, false, { ...right, x: Math.random() * 9 - 4.5, z: 4 })
      return Studio.made.includes('head') ? 'head' : 'side'
    }
    assert.equal(uses(), 'side')
    // Switched on and straight off again, before the measuring was done.
    settings.headphones = true
    sound.configure()
    settings.headphones = false
    sound.configure()
    await new Promise((done) => setTimeout(done, 5))
    assert.equal(uses(), 'side')
    settings.headphones = true
    sound.configure()
    await new Promise((done) => setTimeout(done, 5))
    Studio.made.length = 0
    const lane = synth.effectBus(0.4, false, false, right)
    assert.ok(Studio.made.includes('head') && !Studio.made.includes('side'))
    assert.equal(synth.effectBus(-0.2, false, false, { x: 9, y: 0, z: 0.4 }), lane, 'the same way round')
    assert.notEqual(synth.effectBus(0.4, false, false, { x: -5, y: 0, z: 0 }), lane)
    assert.equal(synth.effectBus(0.4), synth.close, 'on top of the listener')
  } finally {
    ;[w.AudioContext, w.OfflineAudioContext, w.window] = before
  }
})
