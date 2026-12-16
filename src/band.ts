// band.mp3 holds individual notes in two-second slots. The chart addresses
// everything in Hz, so transposition and the oscillator fallback agree.
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

export const instruments = {
  bass: { slot: 0, roots: [27, 30, 33, 36, 39, 42, 45], fallback: 'triangle' },
  piano: { slot: 7, roots: [52, 56, 60, 64, 68], fallback: 'keys' },
  sax: { slot: 12, roots: [56, 60, 64, 68, 72, 76, 80], fallback: 'reed' },
  brass: { slot: 19, roots: [63, 67, 70, 74, 77, 81], fallback: 'buzz' },
  kick: { slot: 25, roots: [36], fallback: 'sine' },
  snare: { slot: 26, roots: [57], fallback: 'noise' },
  ghost: { slot: 27, roots: [57], fallback: 'noise' },
  rim: { slot: 28, roots: [65], fallback: 'noise' },
  tip: { slot: 29, roots: [72], fallback: 'noise' },
  hat: { slot: 30, roots: [72], fallback: 'noise' },
  loose: { slot: 31, roots: [72], fallback: 'noise' },
  open: { slot: 32, roots: [72], fallback: 'noise' },
  tom: { slot: 33, roots: [51], fallback: 'triangle' },
  floor: { slot: 34, roots: [45], fallback: 'triangle' },
  mute: { slot: 35, roots: [38], fallback: 'triangle' },
  grand: { slot: 36, roots: [44, 48, 52, 56, 60, 64, 68, 72], fallback: 'keys' },
  shaker: { slot: 44, roots: [72], fallback: 'noise' },
  crash: { slot: 45, roots: [72], fallback: 'noise' },
} as const
export type Instrument = keyof typeof instruments

export function sample(
  ctx: BaseAudioContext,
  bank: AudioBuffer,
  output: AudioNode,
  instrument: Instrument,
  from: number,
  to: number,
  start: number,
  end: number,
) {
  const { roots, slot } = instruments[instrument]
  const note = 69 + 12 * Math.log2(to / 440)
  let index = 0
  while (index + 1 < roots.length && note > (roots[index] + roots[index + 1]) / 2) index++
  const base = hz(roots[index])
  const source = ctx.createBufferSource()
  source.buffer = bank
  source.playbackRate.setValueAtTime(from / base, start)
  if (from !== to) source.playbackRate.exponentialRampToValueAtTime(to / base, Math.min(start + 0.07, end))
  source.connect(output)
  source.start(start, (slot + index) * 2)
  source.stop(Math.min(end + 0.005, start + (1.96 * base) / Math.max(from, to)))
}
