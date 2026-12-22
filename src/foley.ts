// Small mono one-shots built once per audio context. Many little contacts
// (spray, splinters, embers) cost one source together, even for a whole mob.
export function makeFoley(ctx: BaseAudioContext) {
  const rate = 24000
  const tau = 2 * Math.PI
  const random = () => 2 * Math.random() - 1

  function sound(seconds: number, render: (data: Float32Array) => void) {
    const buffer = ctx.createBuffer(1, Math.ceil(seconds * rate), rate)
    const data = buffer.getChannelData(0)
    render(data)
    let peak = 0.01
    for (const value of data) peak = Math.max(peak, Math.abs(value))
    for (let i = 0; i < data.length; i++) data[i] = Math.tanh((data[i] * 1.15) / peak)
    return buffer
  }

  // A damped resonator. A small upwards bend gives droplets their plink.
  function ring(data: Float32Array, at: number, hz: number, decay: number, gain: number, bend = 0) {
    const start = Math.round(at * rate)
    const end = Math.min(start + decay * 6 * rate, data.length)
    for (let i = start; i < end; i++) {
      const t = (i - start) / rate
      data[i] += gain * Math.sin(tau * hz * t * (1 + bend * t)) * Math.exp(-t / decay)
    }
  }

  // Subtract a slower lowpass from a faster one to shape a band of noise.
  function rustle(
    data: Float32Array,
    at: number,
    low: number,
    high: number,
    decay: number,
    gain: number,
    rise = 0.001,
  ) {
    const start = Math.round(at * rate)
    const end = Math.min(start + (rise + decay * 6) * rate, data.length)
    const a = 1 - Math.exp((-tau * low) / rate)
    const b = 1 - Math.exp((-tau * high) / rate)
    let bottom = 0
    let top = 0
    for (let i = start; i < end; i++) {
      const t = (i - start) / rate
      const x = random()
      top += b * (x - top)
      bottom += a * (x - bottom)
      data[i] += gain * (top - bottom) * (t < rise ? t / rise : Math.exp((rise - t) / decay))
    }
  }

  return {
    brush: sound(0.42, (data) => {
      rustle(data, 0, 110, 920, 0.056, 1, 0.06)
      rustle(data, 0.019, 650, 3700, 0.032, 0.45, 0.053)
      rustle(data, 0.069, 240, 1600, 0.045, 0.37, 0.028)
    }),
    slap: sound(0.24, (data) => {
      rustle(data, 0, 310, 4100, 0.011, 0.8)
      rustle(data, 0.004, 105, 720, 0.039, 1.55)
      ring(data, 0.001, 172, 0.026, 0.36, -1.65)
      ring(data, 0.003, 316, 0.014, 0.21, -2)
    }),
    wood: sound(0.16, (data) => {
      rustle(data, 0, 800, 5200, 0.009, 0.78)
      ring(data, 0, 536, 0.013, 0.54)
      ring(data, 0, 934, 0.009, 0.31)
      ring(data, 0.005, 389, 0.021, 0.4)
    }),
    splash: sound(0.47, (data) => {
      rustle(data, 0, 430, 2600, 0.056, 0.75, 0.009)
      for (let i = 0; i < 85; i++) {
        const d = Math.random() ** 2
        const f = 310 + 1700 * Math.random() ** 2 + d * 600
        ring(data, d * 0.31, f, 0.009, 0.18 * (1 - d), 4.2)
        rustle(data, d * 0.29, 1400, 6500, 0.006, 0.24 * (1 - d))
      }
    }),
    flame: sound(0.61, (data) => {
      rustle(data, 0, 70, 650, 0.091, 2.3, 0.022)
      rustle(data, 0.01, 450, 2900, 0.043, 0.6)
      for (let i = 0; i < 37; i++) {
        const d = Math.random()
        rustle(data, d * 0.38, 920, 5900, 0.003, (1 - d) * 0.68)
      }
    }),
    arc: sound(0.19, (data) => {
      for (const d of [0, 0.004, 0.016, 0.042, 0.046, 0.083]) {
        rustle(data, d, 1250, 7400, 0.006, 1 - 7 * d, 0.0003)
        ring(data, d, 1360 + 180 * random(), 0.004, 0.25, -9)
      }
      ring(data, 0, 122, 0.028, 0.29)
    }),
    leaves: sound(0.38, (data) => {
      for (let i = 0; i < 28; i++) {
        const d = Math.random() ** 2
        rustle(data, d * 0.24, 960, 3600 + 1300 * random(), 0.016, 1 - d, 0.004)
      }
    }),
    glass: sound(0.34, (data) => {
      for (const [i, hz] of [1046, 1574, 2370, 3131, 1865, 2640].entries()) {
        const at = i * i * 0.003
        ring(data, at, hz, 0.035, 1 - i * 0.13)
        ring(data, at, hz * 1.38, 0.017, 0.24)
        rustle(data, at, 1200, 5400, 0.008, 0.79)
      }
    }),
    rubble: sound(0.58, (data) => {
      rustle(data, 0, 50, 460, 0.088, 2.1)
      for (let i = 0; i < 18; i++) {
        const d = Math.random() ** 2
        rustle(data, d * 0.35, 160, 1950, 0.015, 1 - d)
        ring(data, d * 0.35, 140 + 90 * random(), 0.023, (1 - d) * 0.24, -1.5)
      }
    }),
  }
}

export type Foley = keyof ReturnType<typeof makeFoley>
