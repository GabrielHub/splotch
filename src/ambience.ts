import type { Bearing } from './earshot'
import type { Play } from './synth'

// How a place sounds when nobody is fighting in it. `air` layers are looped
// noise in a band around `hz`, swelling once every `swell` seconds. `hums` are
// steady tones. `calls` are single sounds at random moments. All of it sits
// far below the fight, and the effects volume moves it. Keep calls rare and
// uneven. One that comes round on a beat, or every few seconds, grates.
type Layer = { hz: number; q: number; level: number; swell: number; drift?: number }
type Hum = { hz: number; level: number; swell: number }
type Call = { every: [number, number]; play: (play: Play, r: () => number) => void }
export type Room = { seconds: number; tone: number; early: number }
export type Place = {
  // The echo of the walls: how long it rings, how dark it is, in Hz, and how
  // soon the first wall answers.
  room: Room
  air: readonly Layer[]
  hums?: readonly Hum[]
  calls?: readonly Call[]
  // What the floor is made of under a boot.
  sole: Sole
}
export type Sole = 'stone' | 'metal' | 'wood' | 'snow' | 'tile'

// Where the layers stand around somebody in headphones: ahead to the left, behind to
// the right, and straight behind. The hums are in the walls, and stay everywhere.
const AROUND: readonly Bearing[] = [
  { x: -0.8, y: 0.2, z: -0.6 },
  { x: 0.8, y: 0.2, z: 0.6 },
  { x: -0.2, y: 0, z: 1 },
]

// Under the band and the lightest footstep, over silence between waves.
const LEVEL = 1.5

// A place introduces itself, then becomes something you stop noticing. Its
// share of that level after `age` seconds there, lower still during a wave.
export const presence = (age: number, fighting: boolean) =>
  (1 - 0.45 * Math.min(1, Math.max(0, age - 8) / 40)) * (fighting ? 0.6 : 1)

const drip = (play: Play, r: () => number) => {
  const hz = 620 + 700 * r()
  const pan = r() * 1.6 - 0.8
  play('sine', hz, hz * 1.7, 0.09, 0.05, 0, 0.002, pan)
  if (r() < 0.4) play('sine', hz * 0.8, hz * 1.4, 0.07, 0.026, 0.13, 0.002, pan)
}
const COURT: Place = {
  room: { seconds: 0.68, tone: 9000, early: 0.018 },
  air: [
    { hz: 380, q: 0.6, level: 0.05, swell: 11, drift: 90 },
    { hz: 2100, q: 0.8, level: 0.012, swell: 7 },
  ],
  sole: 'stone',
}
// Looked up by the name on the stage's card, like its light and colors.
export const PLACES: Readonly<Record<string, Place>> = {
  // Water going over a sluice in a stone lock.
  Floodgate: {
    room: { seconds: 0.95, tone: 5200, early: 0.024 },
    air: [
      { hz: 520, q: 0.5, level: 0.056, swell: 6.5, drift: 120 },
      { hz: 1900, q: 0.7, level: 0.013, swell: 4.1 },
      { hz: 95, q: 0.7, level: 0.1, swell: 9 },
    ],
    calls: [{ every: [5, 14], play: drip }],
    sole: 'stone',
  },
  // Wind over ice, with a creak now and then.
  Spillway: {
    room: { seconds: 0.55, tone: 7000, early: 0.03 },
    air: [
      { hz: 640, q: 3.4, level: 0.1, swell: 8.3, drift: 260 },
      { hz: 1500, q: 4.5, level: 0.027, swell: 5.2, drift: 420 },
    ],
    calls: [
      {
        every: [14, 34],
        play: (play, r) => {
          const pan = r() - 0.5
          play('triangle', 210 + 60 * r(), 120, 0.5, 0.022, 0, 0.05, pan)
          play('glass', 0.5, 0.5, 0.34, 0.03, 0.12, 0.004, pan)
        },
      },
    ],
    sole: 'snow',
  },
  // Leaves, insects and the frame of the roof ticking in the sun.
  Glasshouse: {
    room: { seconds: 0.5, tone: 11000, early: 0.012 },
    air: [
      { hz: 3100, q: 0.7, level: 0.012, swell: 5.7, drift: 500 },
      { hz: 300, q: 0.6, level: 0.034, swell: 10 },
    ],
    calls: [
      {
        every: [8, 21],
        play: (play, r) => {
          const hz = 3900 + 900 * r()
          const pan = r() * 1.7 - 0.85
          for (let i = 0, n = 3 + Math.floor(r() * 5); i < n; i++)
            play('sine', hz, hz * 0.98, 0.035, 0.009, i * 0.058, 0.008, pan)
        },
      },
      { every: [18, 42], play: (play, r) => play('leaves', 0.7, 0.7, 0.5, 0.05, 0, 0.05, r() - 0.5) },
    ],
    sole: 'tile',
  },
  // A furnace breathing behind the wall, and a press somewhere below.
  'Type Foundry': {
    room: { seconds: 0.8, tone: 4200, early: 0.014 },
    air: [
      { hz: 130, q: 0.8, level: 0.11, swell: 3.4, drift: 30 },
      { hz: 900, q: 0.6, level: 0.012, swell: 2.6 },
    ],
    hums: [{ hz: 55, level: 0.014, swell: 3.4 }],
    calls: [
      {
        every: [9, 23],
        play: (play) => {
          play('sine', 78, 46, 0.24, 0.06, 0, 0.01, -0.35)
          play('wood', 0.52, 0.52, 0.2, 0.026, 0.03, 0.002, -0.35)
        },
      },
    ],
    sole: 'metal',
  },
  // The whole weight of the water, and something far off that sings.
  'Drowned Quarter': {
    room: { seconds: 1.15, tone: 1900, early: 0.02 },
    air: [
      { hz: 160, q: 0.6, level: 0.12, swell: 9.5, drift: 40 },
      { hz: 620, q: 1.4, level: 0.02, swell: 6.1, drift: 160 },
    ],
    calls: [
      {
        every: [7, 19],
        play: (play, r) => {
          const pan = r() * 1.6 - 0.8
          for (let i = 0, n = 2 + Math.floor(r() * 4); i < n; i++) {
            const hz = 260 + 340 * r()
            play('sine', hz, hz * 2.1, 0.08, 0.026, i * 0.075 + 0.03 * r(), 0.004, pan)
          }
        },
      },
      {
        every: [40, 95],
        play: (play, r) => {
          const pan = r() - 0.5
          play('sine', 174, 262, 1.6, 0.022, 0, 0.5, pan)
          play('sine', 262, 131, 2.4, 0.026, 1.5, 0.4, pan)
        },
      },
    ],
    sole: 'stone',
  },
  // A low hall with pins falling a few lanes over.
  'Skittle Alley': {
    room: { seconds: 0.6, tone: 3800, early: 0.011 },
    air: [
      { hz: 240, q: 0.7, level: 0.06, swell: 7 },
      { hz: 1250, q: 1.2, level: 0.012, swell: 4.4, drift: 200 },
    ],
    hums: [{ hz: 119.6, level: 0.006, swell: 13 }],
    calls: [
      {
        every: [19, 44],
        play: (play, r) => {
          const pan = r() < 0.5 ? -0.7 : 0.7
          play('noise', 210, 160, 1.5, 0.03, 0, 0.5, pan)
          for (let i = 0; i < 6; i++)
            play('wood', 0.8 + 0.5 * r(), 1, 0.16, 0.024, 1.5 + 0.22 * r(), 0.002, pan)
        },
      },
    ],
    sole: 'wood',
  },
  // Sheets turning on their lines, and thread drawn through paper.
  Bindery: {
    room: { seconds: 0.64, tone: 5600, early: 0.016 },
    air: [
      { hz: 420, q: 0.6, level: 0.05, swell: 7.8, drift: 110 },
      { hz: 2600, q: 0.9, level: 0.011, swell: 5.3, drift: 600 },
    ],
    calls: [
      { every: [11, 27], play: (play, r) => play('leaves', 0.55, 0.45, 0.4, 0.05, 0, 0.03, r() * 1.4 - 0.7) },
      {
        every: [23, 52],
        play: (play, r) => {
          const pan = r() - 0.5
          play('noise', 900, 2400, 0.7, 0.02, 0, 0.3, pan)
          play('wood', 0.7, 0.7, 0.12, 0.03, 0.72, 0.002, pan)
        },
      },
    ],
    sole: 'wood',
  },
  // Air standing in tall pipes. It has the longest echo in the tower.
  'Choir Loft': {
    room: { seconds: 1.45, tone: 4600, early: 0.034 },
    air: [
      { hz: 349, q: 9, level: 0.09, swell: 12.5 },
      { hz: 523, q: 11, level: 0.05, swell: 8.7 },
      { hz: 190, q: 0.7, level: 0.04, swell: 10 },
    ],
    sole: 'wood',
  },
  // A shut room full of soot. The dark is thick, and something ticks as it cools.
  'Lamp House': {
    room: { seconds: 0.45, tone: 2600, early: 0.009 },
    air: [
      { hz: 170, q: 0.7, level: 0.075, swell: 9.5, drift: 40 },
      { hz: 720, q: 1.4, level: 0.012, swell: 6.1, drift: 160 },
    ],
    calls: [
      {
        every: [16, 38],
        play: (play, r) => {
          const pan = r() * 1.4 - 0.7
          for (let i = 0, n = 2 + Math.floor(r() * 3); i < n; i++)
            play('wood', 1.9 + 0.4 * r(), 2, 0.05, 0.016, i * (0.16 + 0.1 * r()), 0.002, pan)
        },
      },
    ],
    sole: 'wood',
  },
  // Open sky. Soft wind, and a flag somewhere.
  'High Court': {
    room: { seconds: 0.35, tone: 9000, early: 0.04 },
    air: [
      { hz: 420, q: 0.8, level: 0.05, swell: 9.1, drift: 160 },
      { hz: 1700, q: 1.4, level: 0.01, swell: 6.3, drift: 420 },
    ],
    calls: [
      {
        every: [16, 38],
        play: (play, r) => {
          const pan = r() * 1.4 - 0.7
          for (let i = 0; i < 3; i++) play('leaves', 0.5, 0.4, 0.16, 0.03, i * 0.13, 0.02, pan)
        },
      },
    ],
    sole: 'tile',
  },
  // A paneled room. Somebody a few desks away is still counting.
  'Counting House': {
    room: { seconds: 0.7, tone: 3600, early: 0.01 },
    air: [
      { hz: 210, q: 0.7, level: 0.05, swell: 8.5 },
      { hz: 980, q: 1.3, level: 0.008, swell: 5.3, drift: 140 },
    ],
    calls: [
      {
        every: [18, 42],
        play: (play, r) => {
          const pan = r() * 1.4 - 0.7
          for (let i = 0, n = 3 + Math.floor(r() * 4); i < n; i++)
            play('glass', 2.2 + 0.2 * r(), 2.2, 0.09, 0.012, i * 0.19, 0.002, pan)
        },
      },
    ],
    sole: 'wood',
  },
  // Vats turning over slowly, with a fat bubble now and then.
  'Color Kitchen': {
    room: { seconds: 0.62, tone: 5600, early: 0.013 },
    air: [
      { hz: 170, q: 0.8, level: 0.085, swell: 5.6, drift: 40 },
      { hz: 760, q: 1.4, level: 0.016, swell: 3.7, drift: 190 },
    ],
    calls: [
      {
        every: [7, 19],
        play: (play, r) => {
          const pan = r() * 1.6 - 0.8
          const hz = 90 + 70 * r()
          play('sine', hz, hz * 2.3, 0.16, 0.05, 0, 0.03, pan)
          play('sine', hz * 2.1, hz * 3.6, 0.06, 0.028, 0.15, 0.002, pan)
        },
      },
    ],
    sole: 'tile',
  },
  // Weather round the top of the tower.
  'Crown Press': {
    room: { seconds: 0.75, tone: 6500, early: 0.028 },
    air: [
      { hz: 460, q: 1.6, level: 0.085, swell: 5.1, drift: 210 },
      { hz: 1300, q: 2.4, level: 0.019, swell: 3.3, drift: 380 },
      { hz: 80, q: 0.7, level: 0.09, swell: 7.7 },
    ],
    calls: [
      {
        every: [26, 58],
        play: (play, r) => {
          const pan = r() * 1.2 - 0.6
          play('noise', 260 + 160 * r(), 60, 2.6, 0.12, 0, 0.09, pan)
          play('noise', 120, 50, 3.4, 0.14, 0.35, 0.4, pan * 0.5)
        },
      },
    ],
    sole: 'metal',
  },
  // Wind along the edge of a page, and the page answering.
  'Loose Leaf': {
    room: { seconds: 0.3, tone: 9000, early: 0.009 },
    air: [
      { hz: 520, q: 1.8, level: 0.075, swell: 4.6, drift: 260 },
      { hz: 90, q: 0.8, level: 0.07, swell: 6.4 },
    ],
    calls: [{ every: [7, 18], play: (play, r) => play('leaves', 0.42, 0.36, 0.9, 0.06, 0, 0.2, r() - 0.5) }],
    sole: 'wood',
  },
  // Open sea over the roofs.
  'High Water': {
    room: { seconds: 0.4, tone: 8200, early: 0.02 },
    air: [
      { hz: 210, q: 0.6, level: 0.13, swell: 6.6, drift: 70 },
      { hz: 1700, q: 0.7, level: 0.022, swell: 4.8, drift: 500 },
    ],
    sole: 'tile',
  },
  // Almost nothing. The page is waiting.
  'Clean Sheet': {
    room: { seconds: 1.05, tone: 12000, early: 0.004 },
    air: [{ hz: 7200, q: 1.4, level: 0.004, swell: 9 }],
    sole: 'stone',
  },
  'Final Proof': {
    room: { seconds: 0.9, tone: 6000, early: 0.024 },
    air: [
      { hz: 70, q: 0.7, level: 0.11, swell: 8.2 },
      { hz: 420, q: 2, level: 0.04, swell: 5.3, drift: 160 },
    ],
    sole: 'wood',
  },
}
export const place = (stage?: string) => (stage && PLACES[stage]) || COURT

// The answer of the walls to one clap: a gap, two early slaps, then a tail that
// loses its edge as it dies.
export function impulse(ctx: BaseAudioContext, { seconds, tone, early }: Room) {
  const { sampleRate: rate } = ctx
  const buffer = ctx.createBuffer(2, Math.ceil(rate * seconds), rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    const start = Math.ceil(rate * early)
    let low = 0
    for (let i = start; i < data.length; i++) {
      const t = i / data.length
      const open = Math.min(1, (6.28 * tone * (1 - 0.7 * t)) / rate)
      low += open * (Math.random() * 2 - 1 - low)
      data[i] = low * Math.exp(-7 * t)
    }
    const slap = start + Math.round(rate * (0.007 + 0.004 * channel))
    if (slap < data.length) data[slap] += 0.5
  }
  return buffer
}

// Nodes for one place's air. They run until faded out.
export class Bed {
  private readonly gain: GainNode
  private readonly rest: GainNode
  private readonly since: number
  private share = 1
  private readonly sources: (AudioBufferSourceNode | OscillatorNode)[] = []
  private readonly next: number[]
  private readonly ctx: BaseAudioContext
  private readonly calls: readonly Call[]

  constructor(
    ctx: BaseAudioContext,
    { air, hums = [], calls = [] }: Place,
    noise: AudioBuffer,
    out: AudioNode,
    head?: (at: Bearing, out: AudioNode) => AudioNode,
  ) {
    this.ctx = ctx
    this.calls = calls
    const now = ctx.currentTime
    this.gain = ctx.createGain()
    this.gain.gain.setValueAtTime(0, now)
    this.gain.gain.linearRampToValueAtTime(LEVEL, now + 1.6)
    this.rest = ctx.createGain()
    this.gain.connect(this.rest).connect(out)
    this.since = now
    // Each layer reads its own part of the noise, so they never move together.
    air.forEach(({ hz, q, level, swell, drift = 0 }, i) => {
      const source = ctx.createBufferSource()
      source.buffer = noise
      source.loop = true
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = hz
      band.Q.value = q
      if (drift) this.sway(swell * 1.37, drift, band.frequency)
      source.connect(band)
      this.breathe(band, level, swell, i % 2 ? 0.45 : -0.45, head?.(AROUND[i % AROUND.length], this.gain))
      source.start(now, (i * 0.61) % noise.duration)
      this.sources.push(source)
    })
    hums.forEach(({ hz, level, swell }) => {
      const tone = ctx.createOscillator()
      tone.frequency.value = hz
      this.breathe(tone, level, swell, 0)
      tone.start(now)
      this.sources.push(tone)
    })
    this.next = calls.map(({ every: [from, to] }) => now + 0.8 + Math.random() * (from + to) * 0.5)
  }

  private sway(seconds: number, depth: number, target: AudioParam) {
    const wave = this.ctx.createOscillator()
    const amount = this.ctx.createGain()
    wave.frequency.value = 1 / seconds
    amount.gain.value = depth
    wave.connect(amount).connect(target)
    wave.start()
    this.sources.push(wave)
  }

  private breathe(from: AudioNode, level: number, seconds: number, pan: number, head?: AudioNode) {
    const gain = this.ctx.createGain()
    // A sound with a place of its own reaches both ears, so it needs less.
    if (head) level *= 0.9
    gain.gain.value = level
    this.sway(seconds, level * 0.45, gain.gain)
    if (head) return void from.connect(gain).connect(head)
    const stereo = this.ctx.createStereoPanner()
    stereo.pan.value = pan
    from.connect(gain).connect(stereo).connect(this.gain)
  }

  update(voice: (bus: AudioNode) => Play, fighting: boolean) {
    const now = this.ctx.currentTime
    const share = presence(now - this.since, fighting)
    if (Math.abs(share - this.share) > 0.015) {
      this.share = share
      this.rest.gain.setTargetAtTime(share, now, 0.7)
    }
    this.calls.forEach(({ every: [from, to], play }, i) => {
      if (now < this.next[i]) return
      this.next[i] = now + (from + Math.random() * (to - from)) * (fighting ? 1.6 : 1)
      play(voice(this.gain), Math.random)
    })
  }

  // Let the next place in underneath, then free everything.
  leave(seconds = 1.4) {
    const now = this.ctx.currentTime
    const { gain } = this.gain
    gain.cancelScheduledValues(now)
    gain.setTargetAtTime(0, now, seconds / 4)
    for (const source of this.sources) source.stop(now + seconds)
    this.sources[0]?.addEventListener('ended', () => this.rest.disconnect())
  }
}
