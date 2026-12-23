import { type Instrument, instruments, sample } from './band'
import { makeFoley, type Foley } from './foley'
import band from './band.mp3'
import { Orchestra, isPlayer, type Player } from './orchestra'
import { Bed, impulse, type Place } from './ambience'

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
  private lanes: StereoPannerNode[] = []
  private foley: ReturnType<typeof makeFoley>
  private noise: AudioBuffer
  private waves: Record<'reed' | 'keys' | 'buzz', PeriodicWave>
  private room?: AudioBuffer
  // The fight's echoes. The band keeps its own small studio.
  private readonly walls: ConvolverNode[] = []
  private bed?: Bed
  private at?: Place
  private still = false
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
    this.bed = place && !still ? new Bed(this.ctx, place, this.noise, this.effects) : undefined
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

  // Nearby effects share a fixed pan. Moving a live panner would drag the
  // tails of earlier impacts around the court with the next shot.
  effectBus(pan: number, distant = false) {
    const lane = Math.round(Math.max(-1, Math.min(1, pan)) * 16)
    const target = distant ? this.background : this.close
    if (!lane) return target
    const index = lane + 16 + (distant ? 33 : 0)
    let bus = this.lanes[index]
    if (!bus) {
      bus = this.lanes[index] = this.ctx.createStereoPanner()
      bus.pan.value = lane / 16
      bus.connect(target)
    }
    return bus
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
