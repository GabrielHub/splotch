import type { Element, GameEvent } from './model'

export class Sound {
  private ctx?: AudioContext
  private output?: GainNode
  private noise?: AudioBuffer
  active = true
  music = true
  private beat = 0
  private next = 0
  private lastHit = 0
  private lastBreak = 0
  enable() {
    if (!window.AudioContext) return
    if (!this.ctx) {
      const c = (this.ctx = new AudioContext())
      const compressor = c.createDynamicsCompressor()
      compressor.connect(c.destination)
      this.output = c.createGain()
      this.output.connect(compressor)
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
      const samples = this.noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }
  private play(
    hz: number,
    to: number,
    length: number,
    gain: number,
    type: OscillatorType | 'noise' = 'sine',
    delay = 0,
  ) {
    if (this.ctx?.state !== 'running' || !this.active) return
    const c = this.ctx,
      t = c.currentTime + delay
    const vol = c.createGain()
    vol.connect(this.output!)
    vol.gain.setValueAtTime(0, t)
    vol.gain.linearRampToValueAtTime(gain, t + 0.007)
    vol.gain.exponentialRampToValueAtTime(0.0001, t + length)
    if (type === 'noise') {
      const n = c.createBufferSource(),
        filter = c.createBiquadFilter()
      n.buffer = this.noise!
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(hz, t)
      filter.frequency.exponentialRampToValueAtTime(to, t + length)
      n.connect(filter)
      filter.connect(vol)
      n.start(t)
      n.stop(t + length)
    } else {
      const osc = c.createOscillator()
      osc.type = type
      osc.frequency.setValueAtTime(hz, t)
      osc.frequency.exponentialRampToValueAtTime(to, t + length)
      osc.connect(vol)
      osc.start(t)
      osc.stop(t + length)
    }
  }
  select(back = false) {
    this.play(back ? 490 : 240, back ? 170 : 690, 0.105, 0.115, 'triangle')
    this.play(3800, 1100, 0.06, 0.08, 'noise')
  }
  mix(k: Element) {
    const freq = { x: 330, b: 415, y: 622, a: 495 }[k]
    this.play(freq * 0.6, freq, 0.17, 0.15)
    this.play(freq * 1.9, freq * 2, 0.23, 0.04, 'triangle', 0.036)
  }
  event(e: GameEvent, id: string) {
    const mine = e.owner === id
    if (e.kind === 'hit' && e.target === id) {
      this.play(150, 32, 0.26, 0.25, 'triangle')
      this.play(4900, 150, 0.22, 0.3, 'noise')
    } else if (e.kind === 'dud') {
      this.play(281, 87, 0.18, 0.12, 'triangle')
      this.play(146, 38, 0.36, 0.13, 'triangle', 0.12)
      this.play(3100, 90, 0.29, 0.18, 'noise', 0.07)
    } else if (e.kind === 'beam') {
      const power = mine ? 0.12 : 0.046
      this.play(984, 88, 0.27, power, 'sawtooth')
      this.play(6700, 650, 0.41, power * 2, 'noise')
      this.play(390, 45, 0.35, power, 'triangle', 0.041)
    } else if (e.kind === 'reaction') {
      if (e.spell === 'xb') {
        this.play(1100, 8200, 0.48, 0.3, 'noise')
        this.play(7800, 520, 0.86, 0.24, 'noise', 0.09)
      } else if (e.spell === 'xy') {
        for (let i = 0; i < 4; i++) this.play(4100, 930, 0.12, 0.18, 'noise', i * 0.06)
        this.play(740, 90, 0.31, 0.072, 'sawtooth')
      } else if (e.spell === 'xa') {
        this.play(326, 660, 0.33, 0.077, 'sine')
        this.play(494, 784, 0.38, 0.057, 'sine', 0.108)
      } else this.play(2900, 90, 0.78, 0.39, 'noise')
    } else if (e.kind === 'impact' && e.hazard) {
      const t = performance.now()
      if (t - this.lastHit < 45) return
      this.lastHit = t
      const thunder = e.hazard === 'bolt',
        sky = e.hazard === 'nova' || e.hazard === 'meteor'
      this.play(sky ? 147 : 102, 27, 0.66, 0.45)
      this.play(3800, 78, 0.67, 0.37, 'noise')
      this.play(760, 63, 0.89, 0.38, 'noise', 0.095)
      if (thunder) {
        for (let i = 0; i < 5; i++) this.play(5000, 210, 0.095, 0.14, 'noise', i * 0.062)
        this.play(960, 76, 0.22, 0.09, 'sawtooth')
      } else if (sky) {
        this.play(59, 26, 1.14, 0.33, 'triangle', 0.096)
        this.play(1640, 125, 0.44, 0.16, 'noise', 0.17)
      }
    } else if (e.kind === 'death' || e.kind === 'break') {
      if (e.kind === 'break') {
        if (performance.now() - this.lastBreak < 54) return
        this.lastBreak = performance.now()
      }
      this.play(2250, 116, 0.37, 0.36, 'noise')
      this.play(104, 24, 0.44, 0.29)
      if (mine && e.kind === 'death') this.play(360, 690, 0.25, 0.07, 'triangle', 0.05)
    } else if (e.kind === 'cast') {
      const power = mine ? 0.17 : 0.046
      if (e.spell !== 'ink' && e.spell.length >= 3) {
        this.play(137, 1200, 0.39, power * 0.68, 'triangle')
        this.play(5400, 140, 0.54, power * 1.55, 'noise', 0.19)
      }
      this.play(e.heavy ? 165 : 255, 68, 0.25, power, 'triangle')
      this.play(270, 4200, 0.22, power, 'noise')
    } else if (e.kind === 'impact' && performance.now() - this.lastHit > 56) {
      this.lastHit = performance.now()
      this.play(4600, 380, 0.2, 0.22, 'noise')
      for (let i = 0; i < 4; i++) this.play(160 + Math.random() * 300, 86, 0.085, 0.11, 'sine', i * 0.024)
    } else if (e.kind === 'chain') this.play(1330, 130, 0.17, 0.045, 'sawtooth')
    else if (e.kind === 'dash') this.play(5500, 150, 0.28, 0.13, 'noise')
    else if (e.kind === 'wave' || (e.kind === 'heal' && mine)) this.play(290, 580, 0.32, 0.135, 'triangle')
  }
  track(playing: boolean) {
    if (this.ctx?.state !== 'running' || !this.music || !playing || !this.active) return
    const t = this.ctx.currentTime
    if (this.next < t) this.next = t
    while (this.next < t + 0.1) {
      const i = this.beat++,
        d = this.next - t
      if (i % 8 === 0 || i % 8 === 5 || i % 16 === 10) this.play(140, 38, 0.28, 0.19, 'sine', d)
      if (i % 8 === 4) {
        this.play(6700, 1000, 0.18, 0.085, 'noise', d)
        this.play(225, 116, 0.12, 0.09, 'triangle', d)
      }
      if (i % 2 === 0 || i % 16 === 15) this.play(9800, 5200, 0.041, 0.037, 'noise', d)
      if ([0, 3, 6, 8, 10, 13].includes(i % 16)) {
        const n = [55, 55, 65.41, 49][Math.floor(i / 16) % 4] * (i % 8 === 6 ? 2 : 1)
        this.play(n, n * 0.98, 0.38, 0.08, 'triangle', d)
        this.play(n * 2, n * 2, 0.19, 0.017, 'sawtooth', d)
      }
      this.next += 60 / 118 / 4
    }
  }
}
