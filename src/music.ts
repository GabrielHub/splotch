import { PVP_KILLS, type Game } from './model'
import type { Play } from './synth'

// Each bar has a bass root and four voiced chord tones (MIDI). Digits
// in a hook pick a tone, so an answer can follow a different harmony.
export const songs = {
  rush: {
    name: 'Ink Rush',
    bpm: 126,
    swing: 0.04,
    lead: 'reed',
    chords: [
      [38, 53, 57, 60, 64],
      [34, 53, 57, 62, 65],
      [41, 53, 57, 60, 67],
      [36, 52, 55, 60, 62],
      [38, 53, 57, 60, 64],
      [31, 53, 58, 62, 65],
      [34, 53, 57, 62, 65],
      [33, 52, 55, 61, 64],
    ],
    kick: [0, 3, 6, 10],
    snare: [4, 12],
    bass: [0, 3, 6, 8, 11, 14],
    stabs: [2, 7, 10, 14],
    hooks: ['..2..3.4..2..1..', '2..1....3.2...1.', '....4.3..2.1..2.', '3..2..1.....2.3.'],
  },
  tide: {
    name: 'High Tide',
    bpm: 94,
    swing: 0.23,
    lead: 'keys',
    chords: [
      [41, 57, 60, 64, 67],
      [40, 55, 59, 62, 67],
      [38, 53, 57, 60, 64],
      [31, 53, 57, 59, 62],
      [36, 52, 55, 59, 62],
      [33, 52, 55, 60, 64],
      [38, 53, 57, 60, 64],
      [31, 53, 57, 60, 62],
    ],
    kick: [0, 7, 10],
    snare: [4, 12],
    bass: [0, 5, 9, 14],
    stabs: [0, 6, 11],
    hooks: ['...3..4...3..2..', '1....2.3......2.', '4......3.2..1...', '..1..2....3.....'],
  },
  print: {
    name: 'Overprint',
    bpm: 144,
    swing: 0,
    lead: 'buzz',
    chords: [
      [30, 54, 57, 61, 68],
      [30, 52, 57, 61, 66],
      [38, 54, 57, 61, 66],
      [35, 54, 57, 59, 62],
      [30, 54, 57, 61, 68],
      [33, 52, 57, 61, 64],
      [38, 54, 57, 61, 66],
      [37, 53, 56, 59, 61],
    ],
    kick: [0, 6, 11, 14],
    snare: [8],
    bass: [0, 2, 6, 7, 11, 14],
    stabs: [0, 6, 12],
    hooks: ['1.1..3....2..1..', '4.....3.2...1.2.', '..2..3..4.....3.', '3.2.1......2..1.'],
  },
  classic: { name: 'Classic', bpm: 118, swing: 0 },
} as const
export type Song = keyof typeof songs
export type Track = Song | 'shuffle'
export const tracks = Object.keys(songs) as Song[]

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

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12)
export function score(play: Play, song: Song, step: number, energy: Energy, seed: number) {
  if (song === 'classic') return classic(play, step, energy)
  const tune = songs[song]
  const bar = Math.floor(step / 16),
    i = step % 16,
    tick = 15 / tune.bpm
  const chord = tune.chords[bar % tune.chords.length]
  const tide = song === 'tide',
    dark = song === 'print'
  // One choice per four-bar phrase. Repeat the call, then change the
  // answer and cadence. The audio seed never advances the simulation RNG.
  const phrase = Math.floor(bar / 4)
  const variation = Math.imul(seed + phrase, 0x9e3779b1) >>> 29
  const answer = bar % 2 === 1
  const hook = tune.hooks[(answer ? 1 : 0) + 2 * ((variation >> (answer ? 1 : 0)) & 1)]
  const fill = bar % 4 === 3 && i >= 12
  const at = (beats: readonly number[]) => beats.includes(i)

  if (energy ? at(tune.stabs) : i % 8 === 0) {
    const length = !energy ? 14 : tide ? 8 : dark ? 5 : 3
    for (let j = 1; j < chord.length; j++) {
      const f = hz(chord[j])
      play(
        !energy ? 'sine' : tide ? 'keys' : dark ? 'reed' : 'triangle',
        f,
        f,
        tick * length,
        !energy ? 0.029 : dark ? 0.032 : 0.043,
        j * 0.007,
        !energy ? 0.12 : 0.009,
        j % 2 ? 0.47 : -0.47,
        dark && energy ? tick * 0.7 : 0,
      )
    }
  }
  if (!energy) return

  if (at(tune.kick) || (energy === 3 && (i === 8 || i === 13))) {
    play('sine', dark ? 108 : 150, 32, dark ? 0.45 : 0.29, 0.23)
    play('noise', 2100, 180, 0.044, 0.085)
    if (dark) play('buzz', 164, 41, 0.18, 0.115)
  }
  if (at(tune.snare) || (fill && energy >= 2 && (i === 15 || i === 14))) {
    const accent = i % 4 ? 0.54 : 1
    play('noise', tide ? 4200 : 7600, 860, dark ? 0.29 : 0.18, 0.145 * accent)
    play('triangle', 214, 108, 0.14, 0.107 * accent)
    if (dark && i === 8) {
      play('reed', 174, 73, 0.38, 0.14)
      play('noise', 4300, 750, 0.42, 0.115, 0.028, 0.003, -0.42)
      play('noise', 3600, 480, 0.58, 0.09, 0.063, 0.02, 0.42)
    }
  }
  if (i % 2 === 0 || (energy >= 2 && (i === 7 || i === 15)) || (energy === 3 && fill)) {
    const off = i % 4 === 2
    play('noise', 11000, 5900, off && energy >= 2 ? 0.115 : 0.051, off ? 0.056 : 0.03, 0, 0.002, 0.38)
  }
  if (at(tune.bass) || (energy === 3 && i === 15)) {
    const jump = i >= 14 ? (variation & 4 ? 7 : 12) : i === 6 ? 12 : 0
    const root = hz(chord[0] + jump)
    if (dark) {
      const hold = i === 2 || i === 7 ? 2.6 : i === 11 ? 1.8 : 0.42
      play('sine', root, root, tick * (hold + 1.3), 0.112, 0, 0.012, 0, tick * hold)
      play('buzz', root * 2, root * 1.985, tick * (hold + 1), 0.067, 0, 0.009, 0, tick * hold)
    } else {
      play('triangle', root, root, tick * (tide ? 5 : 3.5), 0.15)
      play('keys', root * 2, root * 1.99, tick * 2.5, 0.042)
    }
  }
  if (energy < 2) return

  const tone = Number(hook[i])
  if (tone && !(fill && bar % 8 === 7)) {
    const f = hz(chord[tone] + (dark ? 0 : 12))
    play(tune.lead, f, f, tick * (tide ? 5 : 3), 0.073, 0, 0.012, -0.14)
    play('sine', f * 1.003, f, tick * 4, 0.025, tick * 3, 0.018, 0.53)
  }
  if (energy === 3 && (i % 4 === 1 || i % 4 === 3)) {
    const f = hz(chord[1 + ((variation + (i >> 1)) % 4)] + 12)
    play('triangle', f, f, tick * 1.6, 0.043, 0, 0.003, -0.48)
  }
}
