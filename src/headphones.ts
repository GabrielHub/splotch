import type { Bearing } from './earshot'

// The browser's own measurements of a head, which put a sound in a place around one
// listener. The fight works out how loud things are for itself, so distance is off.
function measured(ctx: BaseAudioContext) {
  const head = ctx.createPanner()
  head.panningModel = 'HRTF'
  head.rolloffFactor = 0
  return head
}

// It reaches both ears from every side, where a speaker takes some away.
const SHARE = 0.82

// How much to turn it down to match a plain sound. Chrome's gets louder with the
// sample rate, so a sound card at 192 kHz would play it four times too loud. Ask
// rather than guess, since browsers differ. It loads the measurements too, without
// which the first sounds would be silent.
export async function fitting(rate: number) {
  const notes = [200, 500, 1000, 2000, 4000]
  const ctx = new OfflineAudioContext(2, Math.ceil(rate * 0.2), rate)
  const head = measured(ctx)
  head.positionZ.value = -1
  head.connect(ctx.destination)
  for (const hz of notes) {
    const tone = ctx.createOscillator()
    tone.frequency.value = hz
    tone.connect(head)
    tone.start()
  }
  const heard = (await ctx.startRendering()).getChannelData(0).subarray(Math.ceil(rate * 0.05))
  let power = 0
  for (const v of heard) power += v * v
  const gain = Math.sqrt(power / heard.length / (notes.length / 2))
  return gain > 0.05 ? Math.min(4, SHARE / gain) : SHARE
}

// A place around the listener, on its way to `out`.
export function placed(ctx: BaseAudioContext, at: Bearing, level: number, out: AudioNode) {
  const input = ctx.createGain()
  input.gain.value = level
  const head = measured(ctx)
  const far = Math.hypot(at.x, at.y, at.z) || 1
  head.positionX.value = at.x / far
  head.positionY.value = at.y / far
  head.positionZ.value = at.z / far
  input.connect(head).connect(out)
  return {
    input,
    move({ x, y, z }: Bearing, now: number) {
      const far = Math.hypot(x, y, z) || 1
      head.positionX.setTargetAtTime(x / far, now, 0.016)
      head.positionY.setTargetAtTime(y / far, now, 0.016)
      head.positionZ.setTargetAtTime(z / far, now, 0.016)
    },
  }
}
