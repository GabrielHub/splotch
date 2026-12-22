// The music Hush took, in E. It is one tune the whole way through. The boss
// plays it as an attack, and the team wins it back a part at a time: bass,
// drums, chords and at last the melody.
//
// The scale brightens with every part. Each step up this ladder of modes
// raises one or two notes of the same scale, so the tune that begins with a
// flat second and a flat fifth ends with neither. The four elements already
// sound E, G sharp, B and D sharp, the chord of the last scale. A ringing
// note is at odds with the boss's harmony until the end, when all of it agrees.
import { hz, type Instrument } from './band'
import type { GimmickState } from './model'
import type { Play } from './synth'
import { BEAT, OPEN, PLAYING, THEME, WRITING, barBeats, written } from './systems/bosses/staff'

export const TICK = BEAT / 4
const MODES = [
  [0, 1, 3, 5, 6, 8, 10], // Locrian
  [0, 1, 3, 5, 7, 8, 10], // Phrygian
  [0, 2, 3, 5, 7, 9, 10], // Dorian
  [0, 2, 4, 5, 7, 9, 10], // Mixolydian
  [0, 2, 4, 6, 7, 9, 11], // Lydian
]
const TONIC = 64
export const pitch = (step: number, voices: number) => {
  const octave = Math.floor(step / 7)
  return TONIC + 12 * octave + MODES[voices][step - 7 * octave]
}
// The root of each bar, as a step of the scale. Major keys go home by way of the fifth.
const roots = (voices: number) => (voices >= 3 ? [0, 5, 2, 4] : [0, 5, 2, 6])

function note(play: Play, voice: Instrument, midi: number, beats: number, level: number, pan = 0) {
  const length = beats * BEAT
  play(voice, hz(midi), hz(midi), length + 0.2, level, 0, voice === 'sax' ? 0.012 : 0.002, pan, length)
}

type Hush = GimmickState<'hush'>
// Everything that sounds on one sixteenth. `at` is seconds into the fight.
// `h` is undefined once it has fallen and the whole tune is back.
export function hushScore(play: Play, h: Hush | undefined, tick: number) {
  const voices = h ? h.voices : 4
  const i = tick % 16
  const bar = Math.floor(tick / 16) % 4
  const beat = i % 4 === 0
  const open = !h || h.state === OPEN
  if (h) attack(play, h, tick)

  // What is left when everything is gone: a pulse, felt more than heard.
  if (voices < 2 && beat) play('sine', i === 0 ? 62 : 52, 36, 0.22, i === 0 ? 0.16 : 0.09)

  const root = roots(voices)[bar]
  if (voices >= 1) {
    const low = pitch(root, voices) - (root >= 4 ? 36 : 24)
    if (i === 0) note(play, 'bass', low, 1.3, 0.17)
    if (i === 6) note(play, 'bass', low + 12, 0.4, 0.11)
    if (i === 8) note(play, 'bass', low, 0.9, 0.15)
    if (i === 14) note(play, 'bass', pitch(root + 4, voices) - pitch(root, voices) + low, 0.45, 0.12)
  }
  if (voices >= 2) {
    if (i === 0 || i === 7 || i === 10) {
      note(play, 'kick', 34, 0.25, i ? 0.19 : 0.27)
      play('sine', 96, 43, 0.25, 0.09)
    }
    if (i === 4 || i === 12) note(play, 'snare', 58, 0.25, 0.22, -0.08)
    if (i % 2 === 0) note(play, beat ? 'hat' : 'tip', beat ? 72 : 73, 0.06, beat ? 0.12 : 0.08, 0.34)
    if (bar === 3 && i >= 13)
      note(play, i === 14 ? 'tom' : 'floor', i === 14 ? 51 : 45, 0.2, 0.17, i === 14 ? -0.2 : 0.3)
    if (bar === 0 && i === 0) note(play, 'crash', 71, 1.6, 0.04, 0.43)
  }
  if (voices >= 3 && (i === 0 || i === 6 || i === 12)) {
    for (const [j, third] of [0, 2, 4, 6].entries()) {
      const p = pitch(root + third, voices) - (root + third > 6 ? 12 : 0)
      note(play, 'piano', p, i === 0 ? 1.2 : 0.4, 0.05, j % 2 ? -0.4 : 0.3)
    }
  }
  // The melody comes in whenever the silence is broken, and to stay at the end.
  if (open && i % 2 === 0) {
    const step = THEME[bar][i / 2]
    if (step >= 0) {
      const p = pitch(step, voices)
      const last = THEME[bar][i / 2 + 1] === -1
      if (h) note(play, 'grand', p, last ? 0.9 : 0.45, 0.16, 0.12)
      else {
        note(play, 'sax', p, last ? 0.95 : 0.48, 0.13, -0.13)
        note(play, 'brass', p + 12 > 86 ? p : p + 12, last ? 0.6 : 0.3, 0.08, 0.32)
        note(play, 'grand', p, last ? 0.9 : 0.45, 0.09, 0.12)
      }
    }
  }
  // A quick run up the four elements' own chord under the finished tune.
  if (!h && i % 2 === 1) {
    const color = [0, 2, 4, 6][((i - 1) / 2) % 4]
    play('keys', hz(pitch(color + 7, 4)), hz(pitch(color + 7, 4)), 0.3, 0.028, 0, 0.004, 0.5)
  }
}

// The bar on the floor, one sound for each note that lands, on the same clock.
function attack(play: Play, h: Hush, tick: number) {
  let start: number
  if (h.state === WRITING) start = h.song + h.left
  else if (h.state === PLAYING) start = h.song + h.left - barBeats(h) * BEAT
  else return
  const at = tick * TICK - start
  if (at < -TICK / 2) {
    // The pen. Dry strokes while the bar is being written.
    if (at > -2 && tick % 2 === 0) play('noise', 5200, 2600, 0.05, 0.03, 0, 0.012)
    return
  }
  for (const n of written(h)) {
    if (Math.abs(n.at - at) > TICK / 2) continue
    const p = pitch(n.row, h.voices)
    const pan = (n.column - 3.5) / 5
    note(play, 'grand', p, 0.5, n.second ? 0.15 : 0.21, pan)
    play('buzz', hz(p - 12), hz(p - 12), 0.34, 0.06, 0, 0.003, pan)
    play('noise', 1500, 120, 0.13, 0.12, 0, 0.003, pan)
  }
}

// Follows the fight's own clock instead of counting its own, so the music and
// the marks agree on every client. Small network jitter is smoothed away and
// a real jump, such as a pause or a rejoin, is followed at once.
export class HushClock {
  private anchor = NaN
  private next = 0
  reset() {
    this.anchor = NaN
  }
  follow(song: number, now: number) {
    const anchor = now - song
    if (!(Math.abs(anchor - this.anchor) < 0.13)) {
      this.anchor = anchor
      this.next = Math.ceil(song / TICK - 0.05)
    } else this.anchor += (anchor - this.anchor) * 0.06
  }
  get started() {
    return !Number.isNaN(this.anchor)
  }
  schedule(now: number, emit: (tick: number, time: number) => void) {
    const first = Math.ceil((now - this.anchor) / TICK)
    if (this.next < first) this.next = first
    while (this.next * TICK + this.anchor < now + 0.28) {
      emit(this.next, this.next * TICK + this.anchor)
      this.next++
    }
  }
}
