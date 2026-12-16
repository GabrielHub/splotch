import { PVP_KILLS, type Game } from './model'
import { hz, type Instrument } from './band'
import type { Play } from './synth'

// Each offset delays a sixteenth within the beat, in fractions of one tick.
// Ink Rush leans on sixteenths, Overprint swings the eighths.
export const songs = {
  rush: { name: 'Ink Rush', bpm: 118, swing: [0, 0.09, 0, 0.09] },
  tide: { name: 'High Tide', bpm: 94, swing: [0, 0.2, 0.08, 0.22] },
  print: { name: 'Overprint', bpm: 144, swing: [0, 0.21, 0.42, 0.21] },
  classic: { name: 'Classic', bpm: 118, swing: [0, 0, 0, 0] },
} as const
export type Song = keyof typeof songs
export type Track = Song | 'shuffle'
export const tracks = Object.keys(songs) as Song[]
export const arrangements = tracks.filter((track) => track !== 'classic')

export type Energy = 0 | 1 | 2 | 3
export function intensity(game: Game, locals: ReadonlySet<string>, active: boolean): Energy {
  if (game.phase !== 'playing') return 0
  if (game.mode === 'pvp' && game.timer <= 30) return 3
  let foes = 0
  for (const a of game.actors) {
    if (game.mode === 'pvp' && a.kills >= PVP_KILLS - 1) return 3
    if (a.hp <= 0) continue
    if (a.kind === 'boss' || (locals.has(a.id) && a.hp <= a.maxHp * 0.25)) return 3
    if (a.kind !== 'player') foes++
  }
  if (game.mode === 'training' && !game.tutorial) return active ? 2 : 1
  if (foes >= 6) return 3
  return active || foes >= 4 ? 2 : 1
}

// Keep the original bass and drum groove as a melody-free option.
function classic(play: Play, step: number, energy: Energy) {
  const i = step % 16
  if (energy && (i % 8 === 0 || i % 8 === 5 || i === 10)) play('sine', 140, 38, 0.28, 0.19)
  if (energy && i % 8 === 4) {
    play('noise', 6700, 1000, 0.18, 0.085)
    play('triangle', 225, 116, 0.12, 0.09)
  }
  if (energy && (i % 2 === 0 || i === 15)) play('noise', 9800, 5200, 0.041, 0.037)
  if (energy >= 2 && i % 8 === 3) play('noise', 8500, 2900, 0.14, 0.052, 0, 0.002, 0.4)
  if (energy === 3 && i % 4 === 1) play('reed', 178, 81, 0.16, 0.066, 0, 0.003, -0.35)
  if (energy ? [0, 3, 6, 8, 10, 13].includes(i) : i === 0) {
    const n = [55, 55, 65.41, 49][Math.floor(step / 16) % 4] * (i % 8 === 6 ? 2 : 1)
    play('triangle', n, n * 0.98, energy ? 0.38 : 1.5, 0.105)
    play('buzz', n * 2, n * 2, 0.19, 0.03)
  }
}

// One chorus is A A′ B A. Each bar has a bass note and a rootless piano
// voicing. The last two bars change harmony on beat three.
const dm9 = [38, 53, 57, 60, 64]
const g13 = [31, 53, 57, 59, 64]
const cMaj9 = [36, 52, 55, 59, 62]
const f13 = [29, 51, 55, 57, 62]
const bbMaj9 = [34, 53, 57, 60, 62]
const a7 = [33, 55, 58, 61, 65]
const em7b5 = [40, 55, 58, 62, 65]
const gm9 = [31, 53, 57, 58, 62]
const c13 = [36, 52, 57, 58, 62]
const fMaj9 = [29, 52, 55, 57, 60]

const turn = [
  [dm9, g13],
  [em7b5, a7],
]
const head = [[dm9], [g13], [cMaj9], [f13], [bbMaj9], [a7], ...turn]
const bridge = [[gm9], [c13], [fMaj9], [bbMaj9], [em7b5], [a7], ...turn]
const harmony = [...head, ...head, ...bridge, ...head]

// [sixteenth, MIDI note, length in sixteenths]. The little A–C–D
// pickup and falling F–E–D are the same in every arrangement.
type Line = readonly [at: number, pitch: number, length: number][]
// prettier-ignore
const call: Line = [[0, 69, 1.5], [3, 72, 1], [4, 74, 3.5], [9, 77, 1], [10, 76, 1.7], [12, 74, 3]]
// prettier-ignore
const melody: Line[] = [
  call,
  [[2, 71, 1.5], [4, 69, 4], [10, 67, 1.4], [12, 69, 1.4], [14, 71, 1.6]],
  [[0, 72, 5.5], [7, 71, 0.9], [8, 69, 2.6], [12, 67, 3.4]],
  [[2, 69, 1.6], [5, 72, 1], [6, 75, 4], [12, 74, 1.5], [14, 72, 1.5]],
  [[0, 69, 1.5], [3, 72, 1], [4, 74, 3.5], [9, 77, 1], [10, 74, 1.7], [12, 72, 3]],
  [[0, 70, 2.5], [4, 69, 2], [7, 65, 1], [8, 64, 2.6], [11, 61, 4]],
  [[0, 62, 6], [10, 65, 1.8], [12, 67, 1.3], [14, 69, 1.4]],
  [[0, 70, 2.8], [4, 69, 1.4], [6, 67, 1.7], [8, 65, 2.2], [11, 64, 3]],
]
// prettier-ignore
const replies: Line[] = [
  [[0, 71, 3], [4, 69, 1.8], [6, 67, 4.4]],
  [[2, 72, 1.5], [4, 69, 3], [8, 67, 1.5], [10, 65, 4]],
  [[2, 70, 1.4], [4, 69, 1.7], [6, 67, 1.6], [8, 65, 1.5], [10, 64, 1.5], [12, 61, 3]],
  [[0, 67, 1.7], [2, 70, 3.5], [6, 74, 1.5], [8, 73, 5.6]],
]
// prettier-ignore
const middle: Line[] = [
  [[0, 70, 4.8], [6, 69, 1.6], [8, 67, 5.5]],
  [[3, 67, 0.9], [4, 69, 2.5], [7, 70, 1], [8, 72, 2], [10, 74, 4.5]],
  [[0, 76, 6], [7, 74, 1], [8, 72, 4.5]],
  [[2, 69, 1.6], [4, 70, 1.7], [6, 72, 1.6], [8, 74, 3], [12, 77, 3.6]],
  [[0, 79, 5.8], [6, 77, 1.5], [8, 74, 3.5], [12, 70, 3.3]],
  [[0, 73, 2], [3, 76, 1], [4, 77, 3.4], [8, 76, 1.4], [10, 73, 5]],
  [[0, 74, 6], [8, 71, 1.5], [10, 69, 2], [12, 67, 3]],
  [[0, 65, 1.5], [3, 67, 1], [4, 70, 3], [8, 69, 5]],
]

// The keys trade bars with the horns on the second pass.
// prettier-ignore
const solo: Line[] = [
  call,
  replies[0],
  [[2, 67, 1.6], [4, 69, 1.5], [6, 71, 0.9], [7, 72, 1], [8, 76, 3.4], [13, 74, 1], [14, 72, 1.5]],
  replies[1],
  [[1, 65, 1], [2, 69, 2.7], [6, 72, 1.5], [8, 74, 1.6], [10, 77, 4.5]],
  replies[2],
  [[0, 62, 3], [5, 64, 1], [6, 65, 2.8], [10, 69, 1.6], [12, 71, 2.5]],
  replies[3],
]

const grooves = {
  rush: { kicks: [0, 3, 6, 10], chords: [0, 6, 11], accents: [3, 7, 14] },
  tide: { kicks: [0, 7, 10], chords: [0, 10], accents: [2, 10, 14] },
  print: { kicks: [0, 6, 8, 14], chords: [2, 8, 14], accents: [0, 6, 12] },
}

// Bass part is relative to the chord, with a chromatic approach into
// the next downbeat. Each combo phrases the same changes differently.
// prettier-ignore
const funk: Line[] = [
  [[0, 0, 2.7], [3, 0, 1], [6, 12, 1.4], [8, 7, 1.5], [10, 0, 2.8], [14, 10, 1]],
  [[0, 0, 3.3], [5, 7, 1], [6, 12, 1.4], [9, 0, 2.4], [12, 7, 1.5], [14, 12, 1]],
]
// prettier-ignore
const laidBack: Line[] = [
  [[0, 0, 4.5], [6, 7, 1.7], [9, 12, 2.4], [12, 7, 1.6]],
  [[0, 0, 3.6], [5, 12, 1.5], [8, 7, 3.6], [14, 0, 1]],
]

// The sample carries the attack and natural decay. Leave a short release
// after each written length so a held note never cuts off at full level.
function note(
  play: Play,
  voice: Instrument,
  midi: number,
  length: number,
  level: number,
  pan = 0,
  delay = 0,
  scoop = 0,
) {
  const attack = voice === 'sax' ? 0.01 : 0.001
  const tail = voice === 'piano' || voice === 'grand' ? 0.36 : voice === 'bass' ? 0.06 : 0.12
  play(voice, hz(midi - scoop), hz(midi), length + tail, level, delay, attack, pan, length - attack)
}

type Arrangement = keyof typeof grooves
function drums(play: Play, song: Arrangement, i: number, energy: Energy, fill: boolean, take: number) {
  const soft = energy === 1 || song === 'tide'
  const beat = i % 4 === 0
  if (grooves[song].kicks.includes(i) || (energy === 3 && i === 13 && !fill)) {
    note(play, 'kick', 34, 0.23, (soft ? 0.21 : 0.27) * (beat ? 1 : 0.77))
    play('sine', 96, 43, 0.25, 0.095)
  }
  if (i === 4 || i === 12) {
    if (soft && energy < 3) note(play, 'rim', 65, 0.23, 0.195, -0.08, 0.011)
    else note(play, 'snare', 58, 0.25, 0.255, -0.08, 0.011)
  } else if (fill && energy >= 2 && i >= 13) {
    if (i === 13) note(play, 'ghost', 57, 0.12, 0.14, -0.33)
    if (i === 14) note(play, 'tom', 51, 0.22, 0.19)
    if (i === 15) note(play, 'floor', 45, 0.22, 0.19, 0.33)
    return
  } else if ((energy >= 2 && i === (take & 1 ? 7 : 9)) || (energy === 3 && i === 3)) {
    note(play, 'ghost', 56, 0.09, 0.083, -0.13, 0.009)
  }
  if (energy >= 2 && ((song === 'tide' && !beat) || (energy === 3 && i % 2 === 1))) {
    note(play, 'shaker', i % 2 ? 74 : 70, 0.095, i % 2 ? 0.035 : 0.052, -0.46, 0.004)
  }
  if (i === 14 && energy >= 2 && take & 2) {
    note(play, 'open', 71, 0.21, 0.068, 0.32)
  } else if (i % 4 === 2 && (energy === 3 || song === 'print')) {
    note(play, 'loose', 73, 0.105, 0.055, 0.34)
  } else if (i % 2 === 0) {
    note(play, beat ? 'hat' : 'tip', beat ? 72 : 73, 0.065, soft ? 0.108 : 0.15, 0.34)
  } else if (energy >= 2 && (i === 7 || i === 15 || (energy === 3 && i === 5))) {
    note(play, 'tip', 70, 0.04, 0.054, 0.32, 0.006)
  }
}

function bass(
  play: Play,
  song: Arrangement,
  bar: number,
  i: number,
  energy: Energy,
  take: number,
  chord: number[],
) {
  const tick = 15 / songs[song].bpm
  const root = chord[0]
  const next = harmony[(bar + 1) % harmony.length][0][0]
  if (song === 'print') {
    if (i % 4 !== 0) return
    const third = [dm9, gm9, em7b5].includes(chord) ? 3 : 4
    const fifth = chord === em7b5 ? 6 : 7
    const change = harmony[bar % harmony.length].length > 1
    const walk = [root, root + third, change ? root : root + fifth, next + (take & 2 ? 1 : -1)]
    note(play, 'bass', walk[i >> 2], tick * 3.7, 0.158)
    return
  }
  const line = (song === 'tide' ? laidBack : funk)[(bar + take) % 2]
  for (const [onset, interval, length] of line) {
    if (i !== onset) continue
    let pitch = root + interval
    if (interval === 10 && [cMaj9, bbMaj9, fMaj9].includes(chord)) pitch++
    if (interval === 7 && chord === em7b5) pitch--
    note(play, 'bass', pitch, tick * length, interval ? 0.113 : 0.163)
  }
  if (i === 15 && energy >= 2) note(play, 'bass', next + (take & 4 ? 1 : -1), tick * 0.8, 0.102)
  if (i === 4 && energy === 3) note(play, 'mute', 38, 0.065, 0.12)
}

export function score(play: Play, song: Song, step: number, energy: Energy, seed: number) {
  if (song === 'classic') return classic(play, step, energy)
  const tick = 15 / songs[song].bpm
  const bar = Math.floor(step / 16)
  const i = step % 16
  const measure = bar % 8
  const section = Math.floor(bar / 8) % 4
  const chords = harmony[bar % harmony.length]
  const chord = chords[i >> 3] ?? chords[0]
  if (!energy) {
    if (i % 8 === 0) {
      note(play, 'grand', chord[0] + 12, tick * 7, 0.056, -0.1)
      for (let j = 1; j < chord.length; j++)
        note(play, 'grand', chord[j], tick * 6, 0.032, j % 2 ? -0.36 : 0.36, 0.024 * j)
    }
    return
  }

  // Choose a take once per four bars. Seeking, muting and skipping frames
  // can't change the choices or touch the simulation's random stream.
  const take = Math.imul(seed + (bar >> 2), 0x9e3779b1) >>> 28
  const tide = song === 'tide'
  const swing = song === 'print'
  const groove = grooves[song]
  const answer = measure % 2 === 1
  drums(play, song, i, energy, measure % 4 === 3, take)
  if (i === 0 && measure === 0 && energy >= 2) note(play, 'crash', 71, 1.3, 0.038, 0.43)
  bass(play, song, bar, i, energy, take, chord)

  const comp = answer && take & 2 ? (tide ? [2, 8, 14] : [2, 7, 10, 14]) : groove.chords
  if ((chords.length > 1 ? [0, 6, 8, 13] : comp).includes(i)) {
    const length = tide && i < 12 ? 5.6 : i === 0 ? 3.7 : 1.45
    for (let j = 1; j < chord.length; j++) {
      const level = (swing ? 0.051 : 0.033) * (i === 0 || j === 4 ? 1 : 0.83)
      note(play, swing ? 'grand' : 'piano', chord[j], tick * length, level, j % 2 ? -0.48 : 0.28, j * 0.004)
    }
  }

  const line =
    section === 2
      ? middle[measure]
      : section === 1
        ? solo[measure]
        : answer && take & 1 && bar >= 24
          ? replies[measure >> 1]
          : melody[measure]
  if (energy >= 2 || !answer) {
    for (const [onset, pitch, length] of line) {
      if (i !== onset) continue
      const piano = energy === 1 || ((tide || section === 1) && !answer)
      const accent = length > 2.5
      if (piano) note(play, 'grand', pitch, tick * length, energy === 1 ? 0.091 : 0.153, 0.12, 0.009)
      else {
        const level = (accent ? 0.116 : 0.105) * (pitch >= 75 && !tide ? 1.25 : 1)
        note(
          play,
          'sax',
          pitch - (tide ? 12 : 0),
          tick * (length + 0.17),
          level,
          -0.13,
          0.005,
          accent ? 0.51 : 0,
        )
      }
      if ((swing && !accent) || (energy === 3 && accent)) note(play, 'brass', pitch, tick * 1.5, 0.105, 0.32)
    }
  }
  const punch = answer ? energy >= 2 && i >= 10 : energy === 3
  if (punch && groove.accents.includes(i)) {
    note(play, 'brass', chord[2] + 12, tick * 1.25, 0.077, 0.52)
    note(play, 'brass', chord[4] + 12, tick * 1.3, 0.081, 0.28, 0.007)
  }
}
