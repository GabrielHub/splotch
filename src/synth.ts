import { type Instrument, instruments, sample } from './band'

// All times are in AudioContext seconds. A voice is one envelope, including
// any pitch or filter sweep. Sources stop themselves even if rendering stalls.
type Wave = 'sine' | 'triangle' | 'noise' | 'reed' | 'keys' | 'buzz' | Instrument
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
  readonly music: GainNode
  // What still sounds clear when Hush has muffled the rest.
  readonly clear: GainNode
  private readonly veils: [score: BiquadFilterNode, world: BiquadFilterNode]
  private lanes: StereoPannerNode[] = []
  private noise: AudioBuffer
  private waves: Record<'reed' | 'keys' | 'buzz', PeriodicWave>
  private room?: AudioBuffer
  private band?: AudioBuffer
  private requested = false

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
    this.clear = this.bus(this.master)
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.knee.value = 10
    compressor.ratio.value = 8
    compressor.attack.value = 0.003
    compressor.release.value = 0.16
    this.master.connect(compressor).connect(ctx.destination)

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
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

  async loadBand() {
    if (this.requested) return
    this.requested = true
    try {
      const response = await fetch('/band.mp3')
      if (response.ok) this.band = await this.ctx.decodeAudioData(await response.arrayBuffer())
    } catch {
      // Leave the same chart playing on the oscillator voices.
    }
  }

  // A short stereo room for the band. Roll off the lows in the reflections
  // so the bass stays centered. Retiring the output silences the tail too.
  stage(dry = false) {
    const c = this.ctx
    const output = this.bus(this.music)
    if (dry) return { input: output, output }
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
    const highpass = c.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = 300
    const wet = this.bus(output)
    wet.gain.value = 1.15
    input.connect(highpass).connect(room).connect(wet)
    return { input, output }
  }

  // Nearby effects share a fixed pan. Moving a live panner would drag the
  // tails of earlier impacts around the court with the next shot.
  effectBus(pan: number) {
    const lane = Math.round(Math.max(-1, Math.min(1, pan)) * 16)
    if (!lane) return this.effects
    let bus = this.lanes[lane + 16]
    if (!bus) {
      bus = this.lanes[lane + 16] = this.ctx.createStereoPanner()
      bus.pan.value = lane / 16
      bus.connect(this.effects)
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
      const sweep = (param: AudioParam) => {
        param.setValueAtTime(from, t)
        if (to !== from) param.exponentialRampToValueAtTime(to, end)
      }
      if (wave === 'noise') {
        const source = c.createBufferSource(),
          filter = c.createBiquadFilter()
        source.buffer = this.noise
        filter.type = 'lowpass'
        filter.Q.value = 3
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

function isInstrument(wave: Wave): wave is Instrument {
  return wave in instruments
}
