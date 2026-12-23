import type { Game } from './model'
import { crewsOf, goal } from './crews.ts'
import { isBoss } from './enemies'
import { hz, type Instrument } from './band'
import type { Play } from './synth'
import { perform } from './songbook'
import { arrangements, songs, type Arrangement, type Song, type Written } from './trackMeta'
export { songs, tracks, arrangements, type Song, type Track } from './trackMeta'

export type Energy = 0 | 1 | 2 | 3
export function intensity(game: Game, locals: ReadonlySet<string>, active: boolean): Energy {
  if (game.phase !== 'playing') return 0
  if (game.mode === 'pvp' && game.timer <= 30) return 3
  let foes = 0
  const near = new Set(
    game.mode === 'pvp'
      ? crewsOf(game)
          .filter((c) => c.kills >= goal(game) - 1)
          .map((c) => c.members[0].crew)
      : [],
  )
  for (const a of game.actors) {
    if (game.mode === 'pvp' && near.has(a.crew)) return 3
    if (a.hp <= 0) continue
    if (isBoss(a.kind) || (locals.has(a.id) && a.hp <= a.maxHp * 0.25)) return 3
    if (a.kind !== 'player') foes++
  }
  if (game.mode === 'training' && !game.tutorial) return active ? 2 : 1
  if (foes >= 6) return 3
  return active || foes >= 4 ? 2 : 1
}

// Bass root, then the right hand. Keep the ninths and sevenths close
// together so that the top of the voicing moves like a second tune.
const fm = [29, 51, 55, 56, 60]
const db = [37, 53, 56, 60, 63]
const cm = [36, 51, 55, 58, 62]
const bbm = [34, 49, 53, 56, 60]
const eb = [39, 53, 55, 60, 61]
const ab = [32, 51, 55, 58, 60]
const halfDim = [31, 53, 58, 61, 65]
const c7 = [36, 52, 58, 61, 65]
const gb = [30, 53, 56, 58, 61]
const ebm = [39, 54, 58, 61, 65]
const ab7 = [32, 54, 58, 60, 65]
const minor = new Set([fm, cm, bbm, ebm, halfDim])
const head = [fm, db, cm, bbm, fm, db, halfDim, c7]
const lift = [db, eb, cm, fm, bbm, eb, ab, ab7]
const bridge = [db, cm, ebm, ab7, db, gb, halfDim, c7]
const form = [...head, ...lift, ...bridge, ...head]

// Onset, MIDI pitch, duration (sixteenths). Leave the back half of a
// phrase to the rhythm section. The last chorus turns the hook around.
type Line = readonly [at: number, pitch: number, length: number][]
// prettier-ignore
const hook: Line[] = [
  [[2,72,1.4],[5,75,0.85],[6,77,4.6],[12,75,1.3],[14,72,2.8]],
  [[4,68,3],[9,70,0.8],[10,72,3.4]],
  [[2,70,1.5],[5,67,0.8],[6,63,4.6],[13,65,1.6]],
  [[0,68,5.5]],
  [[2,72,1.5],[5,75,0.85],[6,77,3.7],[10,79,1.4],[13,75,2]],
  [[0,72,4.5],[7,68,1.6],[10,65,3.7]],
  [[3,65,0.8],[4,68,1.7],[6,70,4],[12,73,2.7]],
  [[1,72,3.7],[6,70,1.4],[8,67,3],[14,64,1.5]],
]
// prettier-ignore
const refrain: Line[] = [
  [[0,65,3],[6,68,1.6],[9,72,4.8]],
  [[2,70,2],[5,67,1],[6,65,3],[12,63,1.6]],
  [[0,67,3.7],[6,70,1.5],[9,75,3.6],[14,74,1.8]],
  [[0,72,6.5]],
  [[3,68,1],[4,72,2.5],[7,73,1],[8,72,4.4]],
  [[0,70,4.5],[6,67,1.5],[10,65,1.5],[13,63,1.6]],
  [[0,60,4.4],[6,63,1.7],[9,67,4.8]],
  [[2,66,4.3],[12,63,1.4],[14,60,1.6]],
]
// prettier-ignore
const solo: Line[] = [
  [[0,65,5.4],[7,68,1.5],[10,72,3]],
  [[2,70,3.3],[8,67,3.6]],
  [[6,66,2.6],[10,70,1.4],[13,73,3.7]],
  [[2,72,4.7],[8,70,1.5],[11,66,2.6]],
  [[0,65,7]],
  [[3,61,1],[4,65,2.4],[7,68,1],[8,70,5]],
  [[1,73,2.7],[6,70,1.8],[9,65,3.6]],
  [[2,64,4],[10,67,1.7],[13,70,2.4]],
]
// prettier-ignore
const last: Line[] = [
  hook[0], [[2,68,6],[12,65,2.5]],
  hook[2], [[0,68,2],[3,70,2.7],[6,72,4.5]],
  hook[4], [[0,72,6.4],[10,68,3.5]],
  hook[6], [[1,72,2.2],[4,67,2],[7,64,1.6],[10,60,4]],
]
const melody = [...hook, ...refrain, ...solo, ...last]

type Groove = { kick: number[]; bass: Line; keys: number[] }
// The bass answers the first bar against the drummer's second kick
// pattern. Intervals are relative to the root, with -1 leading into
// the next chord and 3 taking the current chord's major or minor third.
// prettier-ignore
export const grooves: Record<Arrangement, [Groove, Groove]> = {
  rush: [
    { kick: [0,3,9,14], keys: [0,6,11],
      bass: [[0,0,2.5],[3,12,0.9],[6,7,1.6],[9,0,3.4],[14,12,0.8]] },
    { kick: [0,6,10,13], keys: [0,7,10],
      bass: [[0,0,4.1],[5,3,0.8],[6,7,1.6],[10,12,1.6],[13,7,1],[15,-1,0.8]] },
  ],
  tide: [
    { kick: [0,7,10], keys: [0,10],
      bass: [[0,0,5.6],[7,7,1.4],[10,12,2.7]] },
    { kick: [0,6,11], keys: [0,10],
      bass: [[0,0,4.7],[6,3,2.6],[11,7,1.7],[14,-1,1.4]] },
  ],
  print: [
    { kick: [0,6,8,11], keys: [2,6,13],
      bass: [[0,0,3.5],[5,7,0.8],[6,12,1.4],[8,0,2.6],[11,7,1.4]] },
    { kick: [0,3,8,14], keys: [0,7,10],
      bass: [[0,0,2.4],[3,7,1.2],[6,3,1.6],[8,0,3.5],[14,-1,1.6]] },
  ],
}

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
  const attack = voice === 'sax' ? 0.012 : 0.001
  const release = voice === 'piano' || voice === 'grand' ? 0.4 : voice === 'bass' ? 0.065 : 0.12
  play(voice, hz(midi - scoop), hz(midi), length + release, level, delay, attack, pan, length - attack)
}

// How many parts are left. They go the way Hush gives them back, in reverse:
// the melody first, then the chords, the drums and at last the bass.
export function thin(play: Play, parts: number): Play {
  if (parts >= 4) return play
  return (voice, from, to, ...rest) => {
    let part = 2
    if (voice === 'grand' || voice === 'sax' || voice === 'brass') part = 4
    else if (voice === 'piano' || voice === 'mute') part = 3
    // The bass holds its pitch. A sine that falls is the body of the kick.
    else if (voice === 'bass' || voice === 'keys' || (voice === 'sine' && from === to)) part = 1
    if (part <= parts) play(voice, from, to, ...rest)
  }
}

export function drums(play: Play, song: Arrangement, i: number, energy: Energy, bar: number, take: number) {
  const soft = song === 'tide' || energy === 1
  const beat = i % 4 === 0
  const fill = bar % 8 === 7 && i >= 12
  const kicks = grooves[song][bar % 2].kick
  if (!fill && (kicks.includes(i) || (energy === 3 && i === 8))) {
    const gain = beat ? 1 : 0.76
    note(play, 'kick', 35, 0.25, 0.32 * gain)
    play('sine', 82, 44, 0.32, 0.106 * gain)
  }
  // Slightly late backbeat. Let the ghost stroke lead into it.
  if (i === 4 || i === 12) {
    if (soft && energy < 3) note(play, 'rim', 63, 0.22, 0.23, -0.08, 0.019)
    else note(play, 'snare', 55, 0.26, i === 4 ? 0.265 : 0.235, -0.08, 0.014)
  } else if (fill && energy >= 2) {
    if (i === 14) note(play, 'tom', 50, 0.22, 0.19)
    if (i === 15 && take & 1) note(play, 'floor', 45, 0.25, 0.21, 0.24)
  } else if (energy >= 2 && i === (bar % 2 ? 11 : 7)) {
    note(play, 'ghost', 54, 0.12, 0.085, -0.12)
  }
  if (fill) return
  if (i === 14 && bar % 4 === 1 && energy >= 2) note(play, 'open', 70, 0.18, 0.051, 0.35)
  else if (i % 2 === 0) {
    note(
      play,
      beat ? 'tip' : 'hat',
      beat ? 70 : 72,
      0.09,
      (beat ? 0.136 : soft ? 0.135 : 0.162) * (i % 8 < 4 ? 1 : 0.78),
      0.34,
      beat ? 0 : 0.006,
    )
  } else if (energy >= 2 && (i === 7 || i === 15)) {
    note(play, 'shaker', take & 1 ? 71 : 73, 0.11, 0.045, -0.4, 0.004)
  }
}

function rhythm(play: Play, song: Arrangement, bar: number, i: number, energy: Energy, take: number) {
  const tick = 15 / songs[song].bpm
  const chord = form[bar]
  const root = chord[0]
  const next = form[(bar + 1) % form.length][0]
  const groove = grooves[song][bar % 2]
  const answer = bar % 2 === 1
  for (const [onset, interval, length] of groove.bass) {
    if (onset !== i) continue
    // Let the toms finish the phrase.
    if (bar % 8 === 7 && i >= 13) continue
    let pitch = root + interval
    if (interval === -1) pitch = next + (take & 1 ? 1 : -1)
    if (interval === 3 && !minor.has(chord)) pitch++
    if (interval === 7 && chord === halfDim) pitch--
    const level = (interval ? 0.135 : 0.195) * (pitch < 33 ? 1.18 : 1)
    note(play, 'bass', pitch, tick * length, level, 0, 0.004, !i && answer ? 0.4 : 0)
    if (!interval)
      play('sine', hz(root), hz(root), tick * length + 0.19, 0.057, 0.006, 0.03, 0, tick * length * 0.6)
  }
  if (energy === 3 && i === 4) note(play, 'mute', 37, 0.07, 0.11)
  const comp = groove.keys
  if (comp.includes(i) && !(energy === 3 && i > 8 && !answer)) {
    const long = i === comp[0]
    const length = long ? (song === 'tide' ? 9 : 5.2) : song === 'tide' ? 4.2 : 1.45
    for (let j = 1; j < chord.length; j++) {
      const gain = (long ? 0.052 : 0.034) * (j === 4 ? 1.12 : 0.92)
      note(
        play,
        'piano',
        chord[j],
        tick * length,
        gain,
        j % 2 ? -0.47 : 0.22,
        0.008 + j * (long ? 0.009 : 0.003),
      )
      // A quiet, slightly flat double opposite the top voices gives
      // the held electric piano chords a slow stereo shimmer.
      if (long && song === 'tide' && j >= 3)
        note(play, 'piano', chord[j] - 0.055, tick * length, gain * 0.39, j % 2 ? 0.53 : -0.46, 0.071)
    }
  }
  // Answer the keys on the other side of the stage. Leave the backbeat
  // and the last half of the bar open for action at peak intensity.
  if (energy === 2 && i === (answer ? 13 : 3) && song !== 'tide') {
    for (const j of [2, 4]) note(play, 'piano', chord[j] + 12, tick * 0.83, 0.032, 0.56, j * 0.005)
  }
}

function classic(play: Play, step: number, energy: Energy) {
  const i = step % 16
  const n = [55, 55, 65.41, 49][(step >> 4) % 4] * (i % 8 === 6 ? 2 : 1)
  if (energy && (i % 8 === 0 || i % 8 === 5 || i === 10)) play('sine', 125, 42, 0.35, 0.21)
  if (energy && i % 8 === 4) {
    play('noise', 4100, 1300, 0.19, 0.103, 0.012)
    play('sine', 208, 148, 0.13, 0.103, 0.012)
  }
  if (energy && i % 2 === 0) play('noise', 7600, 4300, 0.051, i % 4 ? 0.039 : 0.023, 0, 0.002, 0.28)
  if (energy >= 2 && i % 8 === 3) play('noise', 6300, 2800, 0.09, 0.024, 0, 0.003, -0.4)
  if (energy ? [0, 3, 6, 8, 10, 13].includes(i) : i === 0)
    play('keys', n, n, energy ? 0.37 : 1.6, 0.123, 0, 0.008, 0, energy === 3 ? 0.145 : 0.06)
}

const arranged = (song: Song): song is Arrangement => (arrangements as readonly Song[]).includes(song)
export const isWritten = (song: Song): song is Written => song !== 'classic' && !arranged(song)

export function score(play: Play, song: Song, step: number, energy: Energy, seed: number, parts = 4) {
  if (isWritten(song)) return perform(play, song, step, energy, parts)
  play = thin(play, parts)
  if (song === 'classic') return classic(play, step, energy)
  const tick = 15 / songs[song].bpm
  const i = step % 16
  const bar = (step >> 4) % form.length
  const chord = form[bar]
  if (!energy) {
    if (i === 0) {
      note(play, 'grand', chord[0] + 12, tick * 7, 0.105)
      for (let j = 1; j < chord.length; j++)
        note(play, 'piano', chord[j], tick * 7, 0.031, j % 2 ? -0.34 : 0.34, 0.038 * j)
    }
    if (i === 10) note(play, 'grand', chord[4] + 12, 0.57, 0.078, 0.26)
    return
  }
  const take = Math.imul(seed + (step >> 6), 0x9e3779b1) >>> 28
  drums(play, song, i, energy, bar, take)
  rhythm(play, song, bar, i, energy, take)

  const measure = bar % 8
  const reply = measure % 2 === 1
  const pianoLeads = song === 'tide' ? bar < 16 : bar >= 16 && bar < 24
  const piano = energy === 1 || pianoLeads !== reply
  // Give short answering phrases to the horn. In crowds, keep the
  // downbeats and the hook but leave entire reply bars to the fight.
  if (reply && ((energy === 3 && measure !== 3) || (energy === 1 && !(take & 1)))) return
  for (const [at, pitch, length] of melody[bar]) {
    if (i !== at) continue
    const accent = length >= 3
    const level = energy === 3 ? 0.91 : 1
    if (piano) note(play, 'grand', pitch, tick * length, level * (accent ? 0.158 : 0.127), 0.16, 0.013)
    else if (song === 'print' && !accent && energy === 2)
      note(play, 'brass', pitch, tick * length, 0.087, -0.12, 0.008)
    else
      note(
        play,
        'sax',
        pitch,
        tick * length,
        level * (accent ? 0.087 : 0.069),
        -0.14,
        0.006,
        accent ? 0.36 : 0,
      )
  }
  if (song === 'print' && reply && energy === 2 && measure % 4 === 3 && i === 10) {
    note(play, 'brass', chord[2] + 12, 0.16, 0.068, 0.4)
    note(play, 'brass', chord[4] + 12, 0.16, 0.06, 0.19, 0.006)
  }
}
