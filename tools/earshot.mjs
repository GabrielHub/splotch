// node tools/earshot.mjs <outdir> [clip,clip] [--root <checkout>]
//
// Plays short pieces of a real match through the game's own sound, faster than they
// last, and writes each to a WAV. Prints what can be measured without ears: how loud,
// how near to clipping, how bright, and how far apart the two sides are.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

const args = process.argv.slice(2)
const at = args.indexOf('--root')
const root = path.resolve(at < 0 ? '.' : args.splice(at, 2)[1])
const [out = 'output/earshot', only] = args
mkdirSync(out, { recursive: true })
const cacheDir = mkdtempSync(path.join(tmpdir(), 'splotch-earshot-'))
const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  cacheDir,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
})

// Runs in the page. `clip` says what to stage, and comes back as samples and numbers.
async function render(clip) {
  const { Sound } = await import('/src/audio.ts')
  const { createGame, step } = await import('/src/sim.ts')
  const { idle, RECIPES } = await import('/src/model.ts')
  const { ecs } = await import('/src/ecs/world.ts')
  const { layout } = await import('/src/terrain.ts')
  const rate = 48000
  let s = 7
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0
    const t = Math.imul(s ^ (s >>> 15), 1 | s)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const ctx = new OfflineAudioContext(2, rate * clip.seconds, rate)
  Object.defineProperty(ctx, 'state', { get: () => 'running' })
  window.AudioContext = function () {
    return ctx
  }
  const sound = new Sound({
    sound: true,
    musicVolume: clip.music ?? 0,
    effectsVolume: 90,
    track: 'classic',
    headphones: !!clip.phones,
  })
  sound.enable()
  // Headphones are measured before they are used.
  if (clip.phones) while (!sound.synth.phones) await new Promise((r) => setTimeout(r, 10))
  const one = { id: 'p1', name: 'Kit', skin: 0, role: 'warrior' }
  const team = clip.bots
    ? [
        { ...one, bot: true },
        ...[1, 2, 3].map((i) => ({
          ...one,
          id: 'b' + i,
          bot: true,
          role: clip.bots[i - 1],
        })),
      ]
    : [one, { ...one, id: 'foe', role: 'ranger' }]
  const game = createGame('pvp', team, 7)
  const w = ecs(game)
  const me = w.fighter('p1')
  game.phase = 'playing'
  const foe = w.fighter('foe')
  if (!clip.bots) {
    Object.assign(me, { x: 0, z: 0, vx: 0, vz: 0, invuln: 99 })
    Object.assign(foe, { x: 12, z: -12, invuln: 99 })
  }
  sound.begin(game, 'p1', false)
  if (clip.open) for (const b of layout(game).covers) game.damage[b.id] = b.hp
  const wall = layout(game).covers.find((b) => Math.hypot(b.x, b.z) < 11)
  const fire = ({ x, z, vx, vz, r = 0.15, life = 2, spell = 'ink' }) =>
    w.spawnShot({
      id: ++game.seq,
      x,
      z,
      y: 1,
      vx,
      vz,
      vy: 0,
      owner: 'foe',
      spell,
      color: RECIPES[spell].color,
      heavy: false,
      charge: 0,
      power: 1,
      r,
      splash: 0.3,
      life,
    })
  const bang = ({ x, z, kind = 'impact', spell = 'b', owner = 'foe', target, heavy }) => {
    const e = { id: ++game.seq, kind, owner, target, heavy, spell, color: '', x, y: 0, z, dx: 0, dz: 1 }
    sound.event(e, game, me.x)
  }
  let mostVoices = 0
  const tick = (i) => {
    for (const c of clip.cues ?? [])
      if (c.at === i) {
        if (c.shot) fire(c.shot)
        if (c.bang) bang(c.bang)
        if (c.wall) {
          // Stand on one side of it with the blow on the other.
          const d = Math.hypot(wall.x, wall.z) || 1
          Object.assign(me, { x: wall.x + (wall.x / d) * 3, z: wall.z + (wall.z / d) * 3 })
          game.damage[wall.id] = c.wall === 'gone' ? wall.hp : 0
          bang({ x: wall.x - (wall.x / d) * 3, z: wall.z - (wall.z / d) * 3, kind: c.kind })
        }
      }
    step(game, clip.bots ? {} : { p1: idle(), foe: idle() }, 1 / 60)
    if (clip.bots) for (const e of game.events) sound.event(e, game, me.x)
    if (!clip.still) sound.track(game, undefined, me.x)
    mostVoices = Math.max(mostVoices, sound.flybys?.voices.size ?? 0)
  }
  tick(0)
  for (let i = 1; i < clip.seconds * 60 - 2; i++)
    void ctx.suspend(Math.floor((i / 60) * (rate / 128)) * (128 / rate)).then(() => {
      tick(i)
      ctx.resume()
    })
  const from = performance.now()
  const mixed = await ctx.startRendering()
  const took = performance.now() - from
  const sides = [mixed.getChannelData(0), mixed.getChannelData(1)]

  const db = (v) => +(20 * Math.log10(Math.max(1e-6, v))).toFixed(1)
  const span = (a, b) => [Math.floor(a * rate), Math.min(mixed.length, Math.floor(b * rate))]
  const level = (side, a, b) => {
    const [i, j] = span(a, b)
    let sum = 0
    for (let k = i; k < j; k++) sum += side[k] * side[k]
    return Math.sqrt(sum / Math.max(1, j - i))
  }
  // Power in third-octave steps around a moment, for the center and the loudest pitch.
  const spectrum = (at, size = 4096) => {
    const start = Math.max(0, Math.min(mixed.length - size, Math.floor(at * rate - size / 2)))
    const bins = []
    for (let hz = 60; hz < 14000; hz *= 2 ** (1 / 6)) {
      let re = 0,
        im = 0
      for (let k = 0; k < size; k++) {
        const v =
          (sides[0][start + k] + sides[1][start + k]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / size))
        re += v * Math.cos((2 * Math.PI * hz * k) / rate)
        im += v * Math.sin((2 * Math.PI * hz * k) / rate)
      }
      bins.push([hz, (re * re + im * im) * hz])
    }
    const total = bins.reduce((n, [, p]) => n + p, 1e-30)
    // The clearest note, to a fortieth of an octave.
    let note = 0,
      most = 0
    for (let hz = 250; hz < 2400; hz *= 2 ** (1 / 40)) {
      let re = 0,
        im = 0
      for (let k = 0; k < size; k++) {
        const v =
          (sides[0][start + k] + sides[1][start + k]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / size))
        re += v * Math.cos((2 * Math.PI * hz * k) / rate)
        im += v * Math.sin((2 * Math.PI * hz * k) / rate)
      }
      if (re * re + im * im > most) [note, most] = [hz, re * re + im * im]
    }
    return {
      note: Math.round(note),
      center: Math.round(2 ** (bins.reduce((n, [hz, p]) => n + Math.log2(hz) * p, 0) / total)),
      above2k: +((100 * bins.reduce((n, [hz, p]) => n + (hz > 2000 ? p : 0), 0)) / total).toFixed(1),
    }
  }
  // How many samples later the right side hears it, by the best match.
  const later = (a, b) => {
    const most = Math.round(rate / 1000)
    const [i, j] = span(a, b)
    let best = -1,
      lag = 0
    for (let d = -most; d <= most; d++) {
      let sum = 0
      for (let k = i + most; k < j - most; k++) sum += sides[0][k] * sides[1][k + d]
      if (sum > best) [best, lag] = [sum, d]
    }
    return Math.round((lag / rate) * 1e6)
  }
  let peak = 0,
    over = 0
  for (const side of sides)
    for (const v of side) {
      peak = Math.max(peak, Math.abs(v))
      if (Math.abs(v) >= 1) over++
    }
  const report = {
    'peak (dB)': db(peak),
    'samples clipped': over,
    'level (dB)': db(
      Math.hypot(level(sides[0], 0, clip.seconds), level(sides[1], 0, clip.seconds)) / Math.SQRT2,
    ),
    'time to render (ms per second)': +(took / clip.seconds).toFixed(1),
  }
  if (mostVoices) report['shots heard at once'] = mostVoices
  const moments = (clip.listen ?? []).map(([name, at, wide = 0.1]) => {
    const a = at - wide / 2,
      b = at + wide / 2
    const [l, r] = sides.map((side) => level(side, a, b))
    return {
      name,
      'level (dB)': db(Math.hypot(l, r) / Math.SQRT2),
      'right over left (dB)': +(db(r) - db(l)).toFixed(1),
      'right later by (us)': later(a, b),
      'clearest note (Hz)': spectrum(at).note,
      'center (Hz)': spectrum(at).center,
      'above 2 kHz (%)': spectrum(at).above2k,
    }
  })
  const pcm = new Int16Array(mixed.length * 2)
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, sides[i % 2][i >> 1])) * 32767
  const bytes = new Uint8Array(pcm.buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return { pcm: btoa(text), report, moments }
}

const shotAt = 30
// A dart at 38 m/s crossing the screen 1.5 m ahead. It is level with the player 0.4 s on.
const dart = { at: shotAt, shot: { x: -15.2, z: -1.5, vx: 38, vz: 0 } }
const spit = { at: shotAt, shot: { x: -6, z: -1.2, vx: 10, vz: 0, r: 0.19 } }
const passing = [
  ['coming', 0.7],
  ['level', 0.9],
  ['going', 1.1],
]
const ways = ['ahead', 'right', 'behind', 'left']
const around = ways.map((_, i) => ({
  at: 20 + i * 60,
  bang: { x: 6 * Math.sin((i * Math.PI) / 2), z: -6 * Math.cos((i * Math.PI) / 2) },
}))
// The same places, with the full weight of a boss's warning.
const heavy = around.map(({ at, bang }) => ({ at, bang: { ...bang, kind: 'slam' } }))
const cover = (kind, still) => ({
  seconds: 2.4,
  still,
  cues: [
    { at: 20, wall: 'there', kind },
    { at: 80, wall: 'gone', kind },
  ],
  listen: [
    ['behind cover', 0.42, 0.18],
    ['in the open', 1.42, 0.18],
  ],
})
const CLIPS = {
  // What a passing dart has to sit between.
  levels: {
    seconds: 5,
    still: true,
    cues: [
      { at: 20, bang: { x: 0, z: -3, owner: 'p1' } },
      { at: 80, bang: { x: 0, z: 0, kind: 'hit', target: 'p1' } },
      { at: 140, bang: { x: 3, z: -5 } },
      { at: 200, bang: { x: 1, z: 0, kind: 'dash', owner: 'p1' } },
    ],
    listen: ['own blow', 'struck', 'somebody else’s blow', 'own dodge'].map((n, i) => [n, 0.4 + i, 0.16]),
  },
  'dart-speakers': { open: true, seconds: 1.6, cues: [dart], listen: passing },
  'dart-headphones': { open: true, seconds: 1.6, cues: [dart], listen: passing, phones: true },
  'spit-speakers': {
    open: true,
    seconds: 2,
    cues: [spit],
    listen: passing.map(([n, at], i) => [n, 0.7 + 0.4 * i]),
  },
  'around-speakers': {
    seconds: 4.5,
    still: true,
    cues: around,
    listen: ways.map((n, i) => [n, 0.4 + i, 0.16]),
  },
  'around-headphones': {
    seconds: 4.5,
    still: true,
    phones: true,
    cues: around,
    listen: ways.map((n, i) => [n, 0.4 + i, 0.16]),
  },
  'heavy-speakers': {
    seconds: 4.5,
    still: true,
    cues: heavy,
    listen: ways.map((n, i) => [n, 0.4 + i, 0.16]),
  },
  'heavy-headphones': {
    seconds: 4.5,
    still: true,
    phones: true,
    cues: heavy,
    listen: ways.map((n, i) => [n, 0.4 + i, 0.16]),
  },
  cover: cover('impact', true),
  'cover-warning': cover('slam', true),
  'fight-speakers': { seconds: 14, bots: ['mage', 'ranger', 'mage'], music: 70 },
  'fight-headphones': { seconds: 14, bots: ['mage', 'ranger', 'mage'], music: 70, phones: true },
  volleys: { seconds: 14, bots: ['ranger', 'ranger', 'ranger'] },
  'court-speakers': { seconds: 4 },
  'court-headphones': { seconds: 4, phones: true },
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
  })
  const rows = {}
  for (const name of only?.split(',') ?? Object.keys(CLIPS)) {
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.log('ERROR', e.message))
    // A page of the game with no game running on it.
    await page.goto(server.resolvedUrls.local[0] + 'src/profile.ts')
    const { pcm, report, moments } = await page.evaluate(render, CLIPS[name])
    await page.close()
    rows[name] = report
    const data = Buffer.from(pcm, 'base64')
    const head = Buffer.alloc(44)
    head.write('RIFF', 0)
    head.writeUInt32LE(36 + data.length, 4)
    head.write('WAVEfmt ', 8)
    head.writeUInt32LE(16, 16)
    head.writeUInt16LE(1, 20)
    head.writeUInt16LE(2, 22)
    head.writeUInt32LE(48000, 24)
    head.writeUInt32LE(192000, 28)
    head.writeUInt16LE(4, 32)
    head.writeUInt16LE(16, 34)
    head.write('data', 36)
    head.writeUInt32LE(data.length, 40)
    writeFileSync(path.join(out, name + '.wav'), Buffer.concat([head, data]))
    if (moments.length) {
      console.log(name)
      console.table(Object.fromEntries(moments.map(({ name, ...rest }) => [name, rest])))
    }
  }
  console.table(rows)
} finally {
  await browser?.close()
  await server.close()
  rmSync(cacheDir, { recursive: true, force: true })
}
process.exit(0)
