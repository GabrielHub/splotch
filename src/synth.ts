// All times are in AudioContext seconds. A voice is one envelope, including
// any pitch or filter sweep. Sources stop themselves even if rendering stalls.
type Wave = 'sine' | 'triangle' | 'noise' | 'reed' | 'keys' | 'buzz'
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

export class Synth {
  readonly ctx: AudioContext
  readonly master: GainNode
  readonly effects: GainNode
  readonly music: GainNode
  private noise: AudioBuffer
  private waves: Record<'reed' | 'keys' | 'buzz', PeriodicWave>

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.master = ctx.createGain()
    this.music = this.bus(this.master)
    this.effects = this.bus(this.master)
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

  bus(target: AudioNode, pan = 0) {
    const gain = this.ctx.createGain()
    if (pan) {
      const stereo = this.ctx.createStereoPanner()
      stereo.pan.value = pan
      gain.connect(stereo).connect(target)
    } else gain.connect(target)
    return gain
  }

  voice(bus: GainNode, time = this.ctx.currentTime, scale = 1): Play {
    const c = this.ctx
    return (wave, from, to, length, level, delay = 0, attack = 0.004, pan = 0, hold = 0) => {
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
