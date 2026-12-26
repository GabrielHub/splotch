// Instruments made on the spot, so that a longer songbook adds nothing to
// download. Each one is a few notes rendered into memory the first time a song
// needs it, and moved to other pitches by playing them faster or slower.
import { hz } from './band'

const RATE = 32000
const TAU = 2 * Math.PI
type Render = (data: Float32Array, hz: number) => void
type Instrument = { seconds: number; roots: readonly number[]; render: Render }

// Noise from a fixed seed, so an instrument sounds the same on every visit.
let seed = 1
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2147483648 - 1
}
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
}
const held =
  ({ partials, players = [0], vibrato = 0 }: Held): Render =>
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
  }

const saw = Array.from({ length: 40 }, (_, k) => 1 / (k + 1))
const dull = (from: number, slope: number) => saw.map((v, k) => v / (1 + ((k + 1) / from) ** slope))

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
  // Held
  strings: {
    seconds: 4,
    roots: [48, 55, 62, 69, 76],
    render: held({ partials: dull(5, 1.4), players: [-6, 6], vibrato: 0.0016 }),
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
  brushes: {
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

// One note of an instrument, ready to play.
export function draw(voice: Player, root: number) {
  const { seconds, render } = orchestra[voice] as Instrument
  const data = new Float32Array(Math.ceil(seconds * RATE))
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
  return data
}

export class Orchestra {
  private bank = new Map<string, AudioBuffer>()
  private seated = new Set<Player>()
  private called = new Set<Player>()
  private queue: Promise<void> = Promise.resolve()
  private studio?: Worker | null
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
          this.bank.set(voice + root, await this.note(voice, root))
          await rest()
        }
        this.seated.add(voice)
      }
    })
    return this.queue
  }

  // A note takes long enough to drop a frame, so another thread draws it.
  // Without one, it is drawn here.
  private async note(voice: Player, root: number) {
    const away = await this.send(voice, root)
    const data = away ?? draw(voice, root)
    const buffer = this.ctx.createBuffer(1, data.length, RATE)
    buffer.getChannelData(0).set(data)
    return buffer
  }

  private send(voice: Player, root: number) {
    return new Promise<Float32Array<ArrayBuffer> | undefined>((resolve) => {
      if (this.studio === null) return resolve(undefined)
      try {
        this.studio ??= new Worker(new URL('./orchestraWorker.ts', import.meta.url), { type: 'module' })
      } catch {
        this.studio = null
        return resolve(undefined)
      }
      this.studio.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => resolve(data)
      this.studio.onerror = () => {
        this.studio = null
        resolve(undefined)
      }
      this.studio.postMessage([voice, root])
    })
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
