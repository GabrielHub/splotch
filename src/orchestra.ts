// Instruments made on the spot, so that a longer songbook adds nothing to
// download. Each one is a few notes rendered into memory the first time a song
// needs it, and moved to other pitches by playing them faster or slower.
import { hz } from './band'

const RATE = 32000
const TAU = 2 * Math.PI
type Render = (data: Float32Array, hz: number) => void
type Instrument = { seconds: number; roots: readonly number[]; render: Render }

const random = () => 2 * Math.random() - 1
// A gentle shoulder. Loud partials that line up round off instead of clipping.
const drive = (data: Float32Array, amount: number) => {
  for (let i = 0; i < data.length; i++) data[i] = Math.tanh(data[i] * amount)
}
const soften = (data: Float32Array, cutoff: number, passes = 1) => {
  const k = 1 - Math.exp((-TAU * cutoff) / RATE)
  while (passes--) {
    let y = 0
    for (let i = 0; i < data.length; i++) data[i] = y += k * (data[i] - y)
  }
}

// One struck bar, plate or skin: a handful of partials that die at their own pace.
type Mode = readonly [ratio: number, gain: number, decay: number]
const struck =
  (modes: readonly Mode[], click = 0, tremolo = 0): Render =>
  (data, f) => {
    for (const [ratio, gain, decay] of modes) {
      const w = (TAU * f * ratio) / RATE
      if (w > 2.9) continue
      // A rotating pair is far cheaper than a sine per sample.
      const c = Math.cos(w),
        s = Math.sin(w),
        fade = Math.exp(-1 / (decay * RATE))
      let x = gain,
        y = 0
      for (let i = 0; i < data.length; i++) {
        data[i] += y
        const next = (x * c - y * s) * fade
        y = (x * s + y * c) * fade
        x = next
      }
    }
    for (let i = 0; i < 0.012 * RATE; i++) data[i] += click * random() * Math.exp(-i / (0.0025 * RATE))
    if (tremolo)
      for (let i = 0; i < data.length; i++)
        data[i] *= 1 - tremolo * (0.5 - 0.5 * Math.cos((TAU * 5.1 * i) / RATE))
  }

// A burst of noise going round a string and losing its edge on every pass.
const plucked =
  (tone: number, sustain: number, at: number): Render =>
  (data, f) => {
    // The averaging in the loop is half a sample long, so the rest is read
    // between samples to keep the string in tune.
    const period = RATE / f - 0.5
    const size = Math.floor(period)
    const part = period - size
    const line = new Float32Array(size + 1)
    let low = 0
    for (let i = 0; i <= size; i++) line[i] = low += tone * (random() - low)
    // Picked away from the middle, which leaves a notch in the tone.
    const pick = Math.max(1, Math.round(size * at))
    const start = line.slice()
    let mean = 0
    for (let i = 0; i <= size; i++) mean += line[i] = start[i] - start[(i + pick) % (size + 1)]
    for (let i = 0; i <= size; i++) line[i] -= mean / (size + 1)
    let peak = 0.001
    for (const v of line) peak = Math.max(peak, Math.abs(v))
    const loss = 0.001 ** (1 / (f * sustain))
    let i = 0,
      last = 0
    for (let n = 0; n < data.length; n++) {
      const next = i === size ? 0 : i + 1
      const read = line[next] * (1 - part) + line[i] * part
      data[n] = line[i] / peak
      line[i] = loss * 0.5 * (read + last)
      last = read
      i = next
    }
  }

// Steady tones from one drawn period, for anything bowed, blown or held.
function period(partials: readonly number[], f: number) {
  const table = new Float32Array(2049)
  partials.forEach((gain, k) => {
    if (!gain || f * (k + 1) > RATE * 0.44) return
    for (let i = 0; i <= 2048; i++) table[i] += gain * Math.sin((TAU * (k + 1) * i) / 2048)
  })
  return table
}
type Held = {
  partials: readonly number[]
  // Several players a few cents apart.
  players?: readonly number[]
  vibrato?: number
  breath?: number
}
const held =
  ({ partials, players = [0], vibrato = 0, breath = 0 }: Held): Render =>
  (data, f) => {
    const table = period(partials, f)
    for (const [n, cents] of players.entries()) {
      const speed = (2048 * f * 2 ** (cents / 1200)) / RATE
      let phase = (n * 731) % 2048
      for (let i = 0; i < data.length; i++) {
        const sway =
          vibrato * Math.min(1, i / (0.45 * RATE)) * Math.sin((TAU * (4.9 + n * 0.31) * i) / RATE + n)
        phase += speed * (1 + sway)
        if (phase >= 2048) phase -= 2048
        const at = phase | 0
        data[i] += table[at] + (table[at + 1] - table[at]) * (phase - at)
      }
    }
    if (breath) {
      let low = 0,
        slow = 0
      for (let i = 0; i < data.length; i++) {
        low += 0.45 * (random() - low)
        slow += 0.12 * (low - slow)
        data[i] += breath * (low - slow)
      }
    }
  }

const saw = Array.from({ length: 40 }, (_, k) => 1 / (k + 1))
const dull = (from: number, slope: number) => saw.map((v, k) => v / (1 + ((k + 1) / from) ** slope))
// Peaks of a voice singing "ah", laid over a buzz.
const sung = (f: number) =>
  saw.map((v, k) => {
    const at = f * (k + 1)
    const peak = (hz: number, width: number, gain: number) => gain * Math.exp(-(((at - hz) / width) ** 2))
    return v * (0.09 + peak(680, 190, 1) + peak(1120, 210, 0.8) + peak(2700, 380, 0.5))
  })
// A filter that opens on the attack and closes again.
const squelch =
  (from: number, to: number, decay: number, bite: number, players: readonly number[] = [0]): Render =>
  (data, f) => {
    held({ partials: saw, players })(data, f)
    let low = 0,
      band = 0
    for (let i = 0; i < data.length; i++) {
      const cutoff = to + (from - to) * Math.exp(-i / (decay * RATE))
      const k = 2 * Math.sin((Math.PI * Math.min(cutoff, 5200)) / RATE)
      low += k * band
      band += k * (data[i] - low - bite * band)
      data[i] = low
    }
    drive(data, 0.9)
  }

export const orchestra = {
  // Strings
  nylon: { seconds: 1.8, roots: [45, 50, 55, 60, 65, 70, 75], render: plucked(0.42, 2.6, 0.24) },
  upright: {
    seconds: 1.5,
    roots: [28, 33, 38, 43],
    render: (data, f) => {
      plucked(0.13, 2.2, 0.3)(data, f)
      struck([[1, 0.55, 0.42]], 0.05)(data, f)
      soften(data, 1500)
    },
  },
  twang: {
    seconds: 1.9,
    roots: [48, 53, 58, 63, 68, 73],
    render: (data, f) => {
      plucked(0.9, 3, 0.11)(data, f)
      drive(data, 1.6)
      // The amp's own tremolo.
      for (let i = 0; i < data.length; i++) data[i] *= 0.82 + 0.18 * Math.cos((TAU * 7.2 * i) / RATE)
    },
  },
  // A root, its fifth and its octave through one overdriven amp.
  power: {
    seconds: 2.2,
    roots: [31, 35, 39, 43, 47],
    render: (data, f) => {
      const string = new Float32Array(data.length)
      for (const ratio of [1, 1.4983, 2.003]) {
        string.fill(0)
        plucked(0.75, 7, 0.17)(string, f * ratio)
        for (let i = 0; i < data.length; i++) data[i] += string[i]
      }
      drive(data, 5)
      soften(data, 2900, 2)
      let low = 0
      for (let i = 0; i < data.length; i++) data[i] -= low += 0.014 * (data[i] - low)
    },
  },
  clav: {
    seconds: 0.8,
    roots: [50, 56, 62, 68],
    render: (data, f) => {
      plucked(1, 0.9, 0.06)(data, f)
      drive(data, 1.3)
    },
  },
  // Bars and bells
  marimba: {
    seconds: 1.1,
    roots: [53, 59, 65, 71, 77],
    render: struck(
      [
        [1, 1, 0.3],
        [3.93, 0.32, 0.07],
        [9.4, 0.12, 0.025],
      ],
      0.25,
    ),
  },
  vibes: {
    seconds: 2.4,
    roots: [58, 64, 70, 76, 82],
    render: struck(
      [
        [1, 1, 1.1],
        [3.98, 0.22, 0.35],
        [10.1, 0.07, 0.05],
      ],
      0.06,
      0.42,
    ),
  },
  bell: {
    seconds: 1.9,
    roots: [65, 71, 77, 83],
    render: struck(
      [
        [1, 1, 0.55],
        [2.004, 0.24, 0.4],
        [3.01, 0.2, 0.22],
        [5.43, 0.16, 0.09],
      ],
      0.05,
    ),
  },
  // Held
  strings: {
    seconds: 4,
    roots: [48, 55, 62, 69, 76],
    render: held({ partials: dull(5, 1.4), players: [-9, -3, 4, 10], vibrato: 0.0016 }),
  },
  choir: {
    seconds: 4,
    roots: [53, 58, 63, 68, 73, 78],
    render: (data, f) =>
      held({ partials: sung(f), players: [-8, 0, 7], vibrato: 0.0036, breath: 0.03 })(data, f),
  },
  organ: {
    seconds: 3.6,
    roots: [48, 55, 62, 69, 76],
    // Drawbars, with a speaker turning slowly in the cabinet. Drawn an octave
    // down, so the second partial is the note.
    render: (data, f) =>
      held({ partials: [0.4, 1, 0.55, 0.45, 0, 0.24, 0, 0.2], players: [-2, 3], vibrato: 0.0013 })(
        data,
        f / 2,
      ),
  },
  accordion: {
    seconds: 2.4,
    roots: [58, 64, 70, 76, 82],
    render: held({ partials: [1, 0.62, 0.7, 0.36, 0.34, 0.2, 0.2, 0.12, 0.1, 0.06], players: [-6, 8] }),
  },
  melodica: {
    seconds: 2.4,
    roots: [55, 61, 67, 73, 79],
    render: held({ partials: [1, 0.5, 0.62, 0.2, 0.28, 0.09, 0.12], vibrato: 0.0032, breath: 0.08 }),
  },
  flute: {
    seconds: 3,
    roots: [60, 66, 72, 78, 84],
    render: held({ partials: [1, 0.3, 0.12, 0.04], vibrato: 0.0042, breath: 0.16 }),
  },
  // Wires
  square: {
    seconds: 2,
    roots: [58, 64, 70, 76, 82],
    render: held({ partials: [1, 0, 0.3, 0, 0.16, 0, 0.09, 0, 0.05], players: [-3, 3], vibrato: 0.002 }),
  },
  acid: { seconds: 0.7, roots: [30, 36, 42, 48], render: squelch(2300, 260, 0.09, 0.42) },
  growl: { seconds: 2.4, roots: [29, 34, 39, 44], render: squelch(900, 420, 0.5, 0.8, [-7, 0, 7]) },
  synth: { seconds: 0.9, roots: [56, 63, 70, 77], render: squelch(4600, 700, 0.11, 0.6, [-6, 6]) },
  sub: {
    seconds: 2.6,
    roots: [29, 35, 41],
    render: held({ partials: [1, 0.22, 0.07] }),
  },
  // Skins and hands. The pitch is only a tuning.
  thump: {
    seconds: 0.45,
    roots: [36],
    render: (data) => {
      let phase = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / RATE
        phase += (TAU * (47 + 120 * Math.exp(-t / 0.022))) / RATE
        data[i] = Math.sin(phase) * Math.exp(-t / 0.13) + 0.2 * random() * Math.exp(-t / 0.002)
      }
    },
  },
  conga: {
    seconds: 0.5,
    roots: [55, 62],
    render: struck(
      [
        [1, 1, 0.11],
        [1.58, 0.42, 0.05],
        [2.3, 0.22, 0.03],
      ],
      0.5,
    ),
  },
  taiko: {
    seconds: 1.3,
    roots: [36, 43],
    render: (data, f) => {
      let phase = 0,
        low = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / RATE
        phase += (TAU * f * (1 + 0.45 * Math.exp(-t / 0.03))) / RATE
        low += 0.1 * (random() - low)
        data[i] = Math.sin(phase) * Math.exp(-t / 0.3) + 1.9 * low * Math.exp(-t / 0.05)
      }
      drive(data, 1.4)
    },
  },
  clap: {
    seconds: 0.35,
    roots: [60],
    render: (data) => {
      let a = 0,
        b = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / RATE
        const hands = [0, 0.011, 0.021].reduce(
          (sum, at) => sum + (t < at ? 0 : Math.exp((at - t) / (at === 0.021 ? 0.055 : 0.004))),
          0,
        )
        a += 0.42 * (random() - a)
        b += 0.13 * (a - b)
        data[i] = (a - b) * hands
      }
    },
  },
  brush: {
    seconds: 0.3,
    roots: [60],
    render: (data) => {
      let low = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / RATE
        low += 0.5 * (random() - low)
        data[i] = low * Math.min(1, t / 0.012) * Math.exp(-t / 0.05)
      }
    },
  },
  tick: {
    seconds: 0.12,
    roots: [60],
    render: (data) => {
      let last = 0
      for (let i = 0; i < data.length; i++) {
        const next = random()
        data[i] = (next - last) * Math.exp(-i / (0.014 * RATE))
        last = next
      }
    },
  },
} as const satisfies Record<string, Instrument>
export type Player = keyof typeof orchestra
export const isPlayer = (voice: string): voice is Player => voice in orchestra

export class Orchestra {
  private bank = new Map<string, AudioBuffer>()
  private seated = new Set<Player>()
  private called = new Set<Player>()
  private queue: Promise<void> = Promise.resolve()
  private readonly ctx: BaseAudioContext

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
  }

  has(voices: readonly Player[]) {
    return voices.every((v) => this.seated.has(v))
  }

  // Render what a song needs, one note at a time between frames.
  seat(
    voices: readonly Player[],
    rest: () => Promise<unknown> = () => new Promise((r) => setTimeout(r, 24)),
  ) {
    const missing = voices.filter((v) => !this.called.has(v))
    if (!missing.length) return this.queue
    for (const v of missing) this.called.add(v)
    this.queue = this.queue.then(async () => {
      for (const voice of missing) {
        for (const root of orchestra[voice].roots) {
          this.bank.set(voice + root, this.note(voice, root))
          await rest()
        }
        this.seated.add(voice)
      }
    })
    return this.queue
  }

  private note(voice: Player, root: number) {
    const { seconds, render } = orchestra[voice] as Instrument
    const buffer = this.ctx.createBuffer(1, Math.ceil(seconds * RATE), RATE)
    const data = buffer.getChannelData(0)
    render(data, hz(root))
    // Match them by power, so that a level means the same on each of them.
    let peak = 0.001,
      power = 0
    const span = Math.min(data.length, Math.ceil(0.25 * RATE))
    for (let i = 0; i < data.length; i++) {
      peak = Math.max(peak, Math.abs(data[i]))
      if (i < span) power += data[i] * data[i]
    }
    const gain = Math.min(1 / peak, 0.3 / Math.sqrt(power / span))
    const tail = Math.ceil(0.02 * RATE)
    for (let i = 0; i < data.length; i++) data[i] *= gain * Math.min(1, (data.length - i) / tail)
    return buffer
  }

  play(output: AudioNode, voice: Player, to: number, start: number, end: number) {
    const { roots } = orchestra[voice]
    const midi = 69 + 12 * Math.log2(to / 440)
    let root: number = roots[0]
    for (const r of roots) if (Math.abs(r - midi) < Math.abs(root - midi)) root = r
    const buffer = this.bank.get(voice + root)
    if (!buffer) return
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = to / hz(root)
    source.connect(output)
    source.start(start)
    source.stop(end)
  }
}
