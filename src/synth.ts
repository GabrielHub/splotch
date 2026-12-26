import { type Instrument, instruments, sample } from './band'
import { makeFoley, type Foley } from './foley'
import band from './band.mp3'
import { Orchestra, isPlayer, type Player } from './orchestra'
import { Bed, impulse, type Place } from './ambience'
import type { Bearing } from './earshot'

// All times are in AudioContext seconds. A voice is one envelope, including
// any pitch or filter sweep. Sources stop themselves even if rendering stalls.
// For one-shots, from is the playback rate instead of a frequency.
type Wave = 'sine' | 'triangle' | 'noise' | 'reed' | 'keys' | 'buzz' | Instrument | Player | Foley
export type Play = (
  wave: Wave,
  from: number,
  to: number,
  duration: number,
  volume: number,
  delay?: number,
  attack?: number,
  pan?: number,
  hold?: number,
) => void

export const OPEN_AIR = 22000
// How many ways a headphone listener can tell apart, all the way round.
const WAYS = 16

export class Synth {
  readonly ctx: AudioContext
  readonly master: GainNode
  readonly effects: GainNode
  readonly close: GainNode
  readonly music: GainNode
  // What still sounds clear when Hush has muffled the rest.
  readonly clear: GainNode
  readonly ringing: GainNode
  readonly background: GainNode
  readonly orchestra: Orchestra
  private readonly veils: [score: BiquadFilterNode, world: BiquadFilterNode]
  private readonly lanes = new Map<number, AudioNode>()
  // The same two rooms heard from behind something solid.
  private readonly covered: [near: AudioNode, far: AudioNode]
  private foley: ReturnType<typeof makeFoley>
  private noise: AudioBuffer
  private waves: Record<'reed' | 'keys' | 'buzz', PeriodicWave>
  private room?: AudioBuffer
  // The fight's echoes. The band keeps its own small studio.
  private readonly walls: ConvolverNode[] = []
  private bed?: Bed
  private at?: Place
  private still = false
  private phones = false
  private band?: AudioBuffer
  private requested = false
  private loadingUntil = 0

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.master = ctx.createGain()
    const veil = () => {
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.Q.value = 0.3
      filter.frequency.value = OPEN_AIR
      filter.connect(this.master)
      return filter
    }
    this.veils = [veil(), veil()]
    this.music = this.bus(this.veils[0])
    this.effects = this.bus(this.veils[1])
    this.close = this.space(this.effects, 0.65, true)
    this.clear = this.bus(this.master)
    this.ringing = this.space(this.clear, 0.65, true)
    // Roll the edges off distant action. Leave the bottom octave to
    // the bass, kick and close impacts, even when a whole pack attacks.
    const high = ctx.createBiquadFilter()
    high.type = 'highpass'
    high.frequency.value = 155
    const low = ctx.createBiquadFilter()
    low.frequency.value = 3100
    high.connect(low).connect(this.close)
    this.background = this.bus(high)
    // Cover takes the edge off a sound and leaves its weight.
    const cover = (room: AudioNode) => {
      const wall = ctx.createBiquadFilter()
      wall.type = 'lowpass'
      wall.Q.value = 0.4
      wall.frequency.value = 850
      wall.connect(room)
      return wall
    }
    this.covered = [cover(this.close), cover(this.background)]
    this.foley = makeFoley(ctx)
    this.orchestra = new Orchestra(ctx)
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -10
    compressor.knee.value = 6
    compressor.ratio.value = 5
    compressor.attack.value = 0.003
    compressor.release.value = 0.16
    this.master.connect(compressor).connect(ctx.destination)

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate)
    const samples = this.noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    const wave = (...partials: number[]) =>
      ctx.createPeriodicWave(new Float32Array(partials.length + 1), [0, ...partials])
    this.waves = {
      reed: wave(1, 0.09, 0.46, 0.07, 0.21, 0, 0.09),
      keys: wave(1, 0.35, 0.08, 0.12, 0.02, 0.04),
      buzz: wave(1, 0.61, 0.42, 0.33, 0.24, 0.19, 0.14, 0.09),
    }
  }

  // Close the air over the score and the world, in Hz.
  muffle(score: number, world: number) {
    const now = this.ctx.currentTime
    this.veils[0].frequency.setTargetAtTime(score, now, 0.25)
    this.veils[1].frequency.setTargetAtTime(world, now, 0.25)
  }

  // Move the fight into another place, or out of all of them.
  // A `still` place keeps its echo and loses its air.
  enter(place: Place | undefined, still = false) {
    if (place === this.at && still === this.still) return
    const moved = place !== this.at
    this.at = place
    this.still = still
    this.bed?.leave()
    this.bed =
      place && !still
        ? new Bed(this.ctx, place, this.noise, this.effects, this.phones ? (at) => this.head(at) : undefined)
        : undefined
    if (!place || !moved) return
    const walls = impulse(this.ctx, place.room)
    for (const wall of this.walls) wall.buffer = walls
  }

  // Sounds that a place makes by itself come round on their own time.
  live(fighting: boolean) {
    this.bed?.update((bus) => this.voice(bus), fighting)
  }

  async loadBand() {
    if (this.requested) return
    this.requested = true
    this.loadingUntil = this.ctx.currentTime + 0.45
    try {
      const response = await fetch(band)
      if (response.ok) this.band = await this.ctx.decodeAudioData(await response.arrayBuffer())
    } catch {
      // Leave the same chart playing on the oscillator voices.
    } finally {
      this.loadingUntil = 0
    }
  }

  get warmingUp() {
    return this.ctx.currentTime < this.loadingUntil
  }

  stage(dry = false) {
    const output = this.bus(this.music)
    return { input: dry ? output : this.space(output, 1.23), output }
  }

  // The band and the fight share the same short stereo reflections but
  // have separate returns. Each volume control silences its own tails.
  private space(output: GainNode, level: number, inside = false) {
    const c = this.ctx
    if (!this.room) {
      this.room = c.createBuffer(2, c.sampleRate * 0.68, c.sampleRate)
      for (let channel = 0; channel < 2; channel++) {
        const data = this.room.getChannelData(channel)
        for (let i = Math.ceil(c.sampleRate * 0.018); i < data.length; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp((-7 * i) / data.length)
        }
      }
    }
    const input = this.bus(output)
    const room = c.createConvolver()
    room.buffer = this.room
    if (inside) this.walls.push(room)
    const highpass = c.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = 300
    const wet = this.bus(output)
    wet.gain.value = level
    input.connect(highpass).connect(room).connect(wet)
    return input
  }

  // One listener in headphones can hear where things are all the way round. A
  // couch can't: one mix has to suit everybody on it.
  set headphones(on: boolean) {
    if (on === this.phones) return
    this.phones = on
    // The browser fetches its measurements of a head for the first of these, and is
    // silent until it has them.
    if (on) this.head({ x: 0, y: 0, z: -1 }).connect(this.effects)
    const { at, still } = this
    if (!at) return
    this.enter(undefined)
    this.enter(at, still)
  }

  private head({ x, y, z }: Bearing) {
    const head = this.ctx.createPanner()
    head.panningModel = 'HRTF'
    // The fight works out how loud things are for itself.
    head.rolloffFactor = 0
    const far = Math.hypot(x, y, z) || 1
    head.positionX.value = x / far
    head.positionY.value = y / far
    head.positionZ.value = z / far
    return head
  }

  // Nearby effects share a fixed pan. Moving a live panner would drag the
  // tails of earlier impacts around the court with the next shot.
  effectBus(pan: number, distant = false, hidden = false, from?: Bearing) {
    const target = hidden ? this.covered[Number(distant)] : distant ? this.background : this.close
    const room = (Number(distant) + 2 * Number(hidden)) * 1000
    if (this.phones) {
      if (!from) return target
      const way = Math.round((Math.atan2(from.x, -from.z) / (2 * Math.PI)) * WAYS) & (WAYS - 1)
      const up = Math.round((Math.atan2(from.y, Math.hypot(from.x, from.z)) / Math.PI) * 6)
      return this.lane(room + 500 + way * 8 + up + 3, target, () => {
        const turn = (way / WAYS) * 2 * Math.PI
        const lift = (up / 6) * Math.PI
        const flat = Math.cos(lift)
        return this.head({ x: Math.sin(turn) * flat, y: Math.sin(lift), z: -Math.cos(turn) * flat })
      })
    }
    const lane = Math.round(Math.max(-1, Math.min(1, pan)) * 16)
    if (!lane) return target
    return this.lane(room + lane + 16, target, () => {
      const bus = this.ctx.createStereoPanner()
      bus.pan.value = lane / 16
      return bus
    })
  }

  private lane(key: number, target: AudioNode, make: () => AudioNode) {
    let bus = this.lanes.get(key)
    if (!bus) {
      bus = make()
      bus.connect(target)
      this.lanes.set(key, bus)
    }
    return bus
  }

  // Something small and fast in the air, for as long as it flies. It has a place
  // of its own, and `move` is called for it on every frame.
  whistle(hz: number, seconds: number) {
    const c = this.ctx
    const now = c.currentTime
    const end = now + seconds + 0.15
    const out = c.createGain()
    out.gain.value = 0
    const air = c.createBufferSource()
    air.buffer = this.noise
    air.loop = true
    const band = c.createBiquadFilter()
    band.type = 'bandpass'
    band.Q.value = 2.4
    band.frequency.value = hz * 1.7
    air.connect(band).connect(out)
    const tone = c.createOscillator()
    tone.type = 'triangle'
    tone.frequency.value = hz
    const share = c.createGain()
    share.gain.value = 0.2
    tone.connect(share).connect(out)
    const head = this.phones ? this.head({ x: 0, y: 0, z: -1 }) : undefined
    const side = head ? undefined : c.createStereoPanner()
    out.connect((head ?? side)!).connect(this.close)
    // It stops by itself even if nobody ever moves it again.
    for (const source of [air, tone]) {
      source.start(now, source === air ? Math.random() * 3 : 0)
      source.stop(end)
    }
    return {
      move: (level: number, bend: number, pan: number, from?: Bearing) => {
        const t = c.currentTime
        out.gain.setTargetAtTime(level, t, 0.016)
        tone.frequency.setTargetAtTime(hz * bend, t, 0.012)
        band.frequency.setTargetAtTime(hz * 1.7 * bend, t, 0.012)
        side?.pan.setTargetAtTime(pan, t, 0.016)
        if (!head || !from) return
        const far = Math.hypot(from.x, from.y, from.z)
        head.positionX.setTargetAtTime(from.x / far, t, 0.016)
        head.positionY.setTargetAtTime(from.y / far, t, 0.016)
        head.positionZ.setTargetAtTime(from.z / far, t, 0.016)
      },
      end: () => {
        const t = c.currentTime
        out.gain.setTargetAtTime(0, t, 0.012)
        for (const source of [air, tone]) source.stop(Math.min(end, t + 0.08))
      },
    }
  }

  private bus(target: AudioNode, pan = 0) {
    const gain = this.ctx.createGain()
    if (pan) {
      const stereo = this.ctx.createStereoPanner()
      stereo.pan.value = pan
      gain.connect(stereo).connect(target)
    } else gain.connect(target)
    return gain
  }

  voice(bus: AudioNode, time = this.ctx.currentTime, scale = 1): Play {
    const c = this.ctx
    return (wave, from, to, length, level, delay = 0, attack = 0.004, pan = 0, hold = 0) => {
      // Use a short synthesized hit instead of sustaining white noise
      // for the length of the recorded drum's natural decay.
      if (!this.band && isInstrument(wave)) {
        wave = instruments[wave].fallback
        if (wave === 'noise') {
          from = 8500
          to = 2900
          hold = 0
          level *= 0.38
        } else if (wave === 'sine' || wave === 'triangle') {
          level *= 0.55
          hold *= 0.5
        }
      }
      const t = time + delay,
        end = t + length
      const envNode = this.bus(bus, pan),
        env = envNode.gain
      const peak = t + attack
      env.setValueAtTime(0, t)
      env.linearRampToValueAtTime(level * scale, peak)
      if (hold) env.setValueAtTime(level * scale, peak + hold)
      env.exponentialRampToValueAtTime(level * scale * 0.002, end)
      env.linearRampToValueAtTime(0, end + 0.005)

      if (isInstrument(wave)) {
        if (this.band) sample(c, this.band, envNode, wave, from, to, t, end)
        return
      }
      if (isPlayer(wave)) {
        this.orchestra.play(envNode, wave, to, t, end)
        return
      }
      const sweep = (param: AudioParam) => {
        param.setValueAtTime(from, t)
        if (to !== from) param.exponentialRampToValueAtTime(to, end)
      }
      if (isFoley(wave, this.foley)) {
        const source = c.createBufferSource()
        source.buffer = this.foley[wave]
        source.playbackRate.value = from * (0.96 + Math.random() * 0.08)
        source.connect(envNode)
        source.start(t)
        source.stop(end + 0.005)
      } else if (wave === 'noise') {
        const source = c.createBufferSource(),
          filter = c.createBiquadFilter()
        source.buffer = this.noise
        source.loop = true
        filter.type = 'lowpass'
        filter.Q.value = 0.6
        sweep(filter.frequency)
        source.connect(filter).connect(envNode)
        source.start(t, Math.random() * 0.75)
        source.stop(end + 0.005)
      } else {
        const osc = c.createOscillator()
        if (wave === 'triangle' || wave === 'sine') osc.type = wave
        else osc.setPeriodicWave(this.waves[wave])
        sweep(osc.frequency)
        osc.connect(envNode)
        osc.start(t)
        osc.stop(end + 0.005)
      }
    }
  }
}

function isFoley(wave: Wave, bank: ReturnType<typeof makeFoley>): wave is Foley {
  return wave in bank
}

function isInstrument(wave: Wave): wave is Instrument {
  return wave in instruments
}
