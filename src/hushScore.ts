// The music Hush took, in F like everything else the band plays. It is one
// tune the whole way through. The boss plays it as an attack, and the team wins
// it back a part at a time: bass, drums, chords and at last the melody.
//
// The scale brightens with every part. Each step up this ladder raises one note
// of the same scale by a semitone, from a home chord with a flat fourth and
// fifth to the band's own F minor. The four elements sound F, A flat and C. At
// first C is at odds with the boss's harmony. The third part brings the fifth
// up to meet it, and the last leaves the tune in the key of the rest of the game.
import { hz, type Instrument } from './band'
import type { GimmickState } from './model'
import { drums, grooves } from './music'
import type { Play } from './synth'
import { BEAT, OPEN, PLAYING, THEME, WRITING, barBeats, written } from './systems/bosses/staff'
import { songs } from './trackMeta'

export const TICK = BEAT / 4
const MODES = [
  [0, 1, 3, 4, 6, 8, 9], // Ultralocrian
  [0, 1, 3, 4, 6, 8, 10], // Superlocrian
  [0, 1, 3, 5, 6, 8, 10], // Locrian
  [0, 1, 3, 5, 7, 8, 10], // Phrygian
  [0, 2, 3, 5, 7, 8, 10], // Aeolian
]
const TONIC = 65
export const pitch = (step: number, voices: number) => {
  const octave = Math.floor(step / 7)
  return TONIC + 12 * octave + MODES[voices][step - 7 * octave]
}
// The root of each bar, as a step of the scale. At home that is Fm, Db, Ab, Eb.
const ROOTS = [0, 5, 2, 6]
// The parts come back as the band plays them, on Ink Rush's groove. The attack
// and the melody stay square on the marks.
const { swing } = songs.rush

function note(play: Play, voice: Instrument, midi: number, beats: number, level: number, pan = 0, delay = 0) {
  const length = beats * BEAT
  play(voice, hz(midi), hz(midi), length + 0.2, level, delay, voice === 'sax' ? 0.012 : 0.002, pan, length)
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

  const root = ROOTS[bar]
  const groove = grooves.rush[bar % 2]
  const late = swing[i % 4] * TICK
  const phrase = Math.floor(tick / 16) % 8
  const fill = phrase === 7 && i >= 13
  if (voices >= 1 && !fill) {
    const low = pitch(root, voices) - 36
    for (const [onset, interval, length] of groove.bass) {
      if (onset !== i) continue
      let p = low
      if (interval === 12) p += 12
      else if (interval === 7) p = pitch(root + 4, voices) - 36
      else if (interval === 3) p = pitch(root + 2, voices) - 36
      else if (interval === -1) p = pitch(ROOTS[(bar + 1) % 4], voices) - 37
      note(play, 'bass', p, length / 4, (interval ? 0.135 : 0.195) * (p < 33 ? 1.18 : 1), 0, late)
    }
  }
  if (voices >= 2) {
    const swung: Play = (wave, from, to, length, level, delay = 0, ...rest) =>
      play(wave, from, to, length, level, delay + late, ...rest)
    drums(swung, 'rush', i, 2, phrase, 0)
    if (!h && bar === 0 && i === 0) note(play, 'crash', 71, 1.6, 0.04, 0.43)
  }
  if (voices >= 3 && groove.keys.includes(i)) {
    const long = i === groove.keys[0]
    for (const [j, third] of [0, 2, 4, 6].entries()) {
      const p = pitch(root + third, voices) - (root + third > 6 ? 12 : 0)
      note(play, 'piano', p, long ? 1.3 : 0.36, long ? 0.052 : 0.034, j % 2 ? -0.47 : 0.22, late + 0.008)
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
        note(play, 'sax', p, last ? 0.95 : 0.48, 0.095, -0.13)
        note(play, 'brass', p + 12 > 86 ? p : p + 12, last ? 0.6 : 0.3, 0.07, 0.32)
        note(play, 'grand', p, last ? 0.9 : 0.45, 0.09, 0.12)
      }
    }
  }
  // A quick run up the four elements' own chord under the finished tune, an octave above them.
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
