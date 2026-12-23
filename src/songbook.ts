// The songs, written out. Each has a tune, chords, a beat and a set of
// instruments of its own. All of them sit in keys that hold F, A flat, C and E
// flat, the notes the elements sound, so a cast never lands off key.
import { hz, instruments, type Instrument } from './band'
import type { Energy } from './music'
import { isPlayer, type Player } from './orchestra'
import type { Play } from './synth'
import { stepSeconds, type Song, type Written } from './trackMeta'

// A part of the band. Hush takes them away in this order, last to first.
export type Role = 'bass' | 'drums' | 'chords' | 'lead'
const ORDER: readonly Role[] = ['bass', 'drums', 'chords', 'lead']

type Bars = string | readonly string[]
type Part = {
  role: Role
  voice: Instrument | Player
  level: number
  pan?: number
  // The quietest and loudest fights it plays in. 0 is the pause between waves.
  from?: Energy
  to?: Energy
  // The sections it plays in, by letter. All of them when left out.
  in?: string
  // Repeats: how many steps later, and how loud.
  echo?: readonly [steps: number, gain: number]
  // Lowest note of a chord, or of a figure picked from one.
  low?: number
  // How long notes ring past their written length, in seconds.
  ring?: number
  attack?: number
} & (
  | { tune: Readonly<Record<string, string>> } // Notes, one string to a section.
  | { hits: Bars; note?: number } // A rhythm. Drums, or whole chords with `low`.
  | { figure: Bars } // Chord tones, counted up from `low`.
  | { walk: Bars } // A bass line, counted from the root.
)
type Chart = {
  // Steps in a bar.
  bar: number
  form: string
  sections: Readonly<Record<string, string>>
  parts: readonly Part[]
}

// ---- Reading the notation

const PITCH: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
type Note = readonly [at: number, midi: number, length: number]
// "c5.4 eb5.2 _2" is four steps of C, two of E flat and two of rest. "|" marks a bar.
export function tune(text: string, bar: number): Note[] {
  const notes: Note[] = []
  text.split('|').forEach((line, n) => {
    let at = 0
    for (const word of line.trim().split(/\s+/)) {
      const m = /^(?:_|([a-g])(b|#)?(\d)\.)(\d+)$/.exec(word)
      if (!m) throw new Error(`Can't read ${word}`)
      const length = Number(m[4])
      if (m[1]) {
        const midi = 12 + 12 * Number(m[3]) + PITCH[m[1]] + (m[2] === 'b' ? -1 : m[2] ? 1 : 0)
        notes.push([n * bar + at, midi, length])
      }
      at += length
    }
    if (at !== bar) throw new Error(`Bar ${n + 1} of "${text.slice(0, 30)}" lasts ${at} of ${bar}`)
  })
  return notes
}
const CHORDS: Record<string, readonly number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  6: [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  7: [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  9: [0, 4, 7, 10, 14],
  m9: [0, 3, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  half: [0, 3, 6, 10],
  5: [0, 7],
}
export type Chord = { root: number; tones: readonly number[] }
export function chord(text: string): Chord {
  const m = /^([A-G])(b|#)?(.*)$/.exec(text)
  if (!m || !CHORDS[m[3]]) throw new Error(`Can't read the chord ${text}`)
  const root = (PITCH[m[1].toLowerCase()] + (m[2] === 'b' ? 11 : m[2] ? 1 : 0)) % 12
  return { root, tones: CHORDS[m[3]].map((t) => (root + t) % 12) }
}
// The bass has the root, so a fuller chord leaves it out.
function voicing({ tones }: Chord, low: number) {
  const upper = tones.length > 4 ? tones.slice(1) : tones
  return upper.map((t) => low + ((((t - low) % 12) + 12) % 12)).sort((a, b) => a - b)
}
// Roots from E flat up to D, which every bass here can reach.
const bassNote = (root: number) => 27 + ((root + 9) % 12)
const WALK: Record<string, number> = { r: 0, o: 12, 5: 7, l: -5, 7: 10, 4: 5 }

type Struck = { part: Part; midi: number[]; length: number; gain: number }
type Sheet = { length: number; steps: Struck[][][]; players: Player[] }
const sheets = new Map<Written, Sheet>()

function read(song: Written): Sheet {
  const { bar, form, sections, parts } = charts[song]
  const order = [...form]
  const chords = order.map((s) => sections[s].trim().split(/\s+/).map(chord))
  const flat = chords.flat()
  // Four copies, one for each level of energy.
  const length = flat.length * bar
  const steps = Array.from({ length: 4 }, () => Array.from({ length }, (): Struck[] => []))
  for (const part of parts) {
    const { from = 1, to = 3 } = part
    const put = (at: number, midi: number[], length: number, gain: number) => {
      for (let e = from; e <= to; e++) {
        if (part.role === 'lead' && e === 3 && resting(at, bar, song)) continue
        steps[e][at]?.push({ part, midi, length, gain })
      }
    }
    let first = 0
    order.forEach((name, n) => {
      const here = chords[n]
      if (!part.in || part.in.includes(name)) {
        if ('tune' in part) {
          const text = part.tune[name]
          if (text) for (const [at, midi, held] of tune(text, bar)) put(first * bar + at, [midi], held, 1)
        } else {
          const bars = 'hits' in part ? part.hits : 'figure' in part ? part.figure : part.walk
          here.forEach((c, b) => {
            const line = typeof bars === 'string' ? bars : bars[b % bars.length]
            if (line.length !== bar) throw new Error(`${song}: "${line}" lasts ${line.length} of ${bar}`)
            const next = flat[(first + b + 1) % flat.length]
            for (let i = 0; i < bar; i++) {
              const mark = line[i]
              if (mark === '.' || mark === '-') continue
              let held = 1
              while (line[i + held] === '-') held++
              let midi: number[] = []
              let gain = 1
              if ('hits' in part) {
                gain = mark === 'X' ? 1 : mark === 'x' ? 0.72 : 0.42
                midi = part.low ? voicing(c, part.low) : [part.note ?? TUNED[part.voice] ?? 60]
              } else if ('figure' in part) {
                const v = voicing(c, part.low ?? 60)
                const k = Number(mark)
                midi = [v[k % v.length] + 12 * Math.floor(k / v.length)]
              } else {
                const root = bassNote(c.root)
                const to = bassNote(next.root)
                const third = c.tones.includes((c.root + 3) % 12) ? 3 : 4
                midi = [
                  mark === 'n'
                    ? to + (to > root ? -1 : 1)
                    : root +
                      (mark === '3' ? third : (WALK[mark] ?? 0)) -
                      (mark === '7' && !c.tones.includes((c.root + 10) % 12) ? 1 : 0),
                ]
                gain = mark === 'r' ? 1 : 0.82
              }
              put((first + b) * bar + i, midi, held, gain)
            }
          })
        }
      }
      first += here.length
    })
  }
  const players = [...new Set(parts.map((p) => p.voice))].filter(isPlayer)
  return { length, steps, players }
}
// In a crowd the lead plays a phrase and leaves the next one to the fight. A
// boss gets its whole tune, which is written low enough to stay out of the way.
const resting = (at: number, bar: number, song: Written) =>
  !['blackletter', 'stoppress', 'redink'].includes(song) && Math.floor(at / bar) % 4 > 1
const TUNED: Partial<Record<Instrument | Player, number>> = {
  kick: 35, snare: 55, rim: 63, tip: 70, hat: 72, open: 70, shaker: 72, tom: 50, floor: 45, crash: 71, ghost: 54,
  thump: 36, conga: 60, taiko: 38, clap: 60, brush: 60, tick: 60,
} // prettier-ignore

export function sheet(song: Written) {
  let s = sheets.get(song)
  if (!s) sheets.set(song, (s = read(song)))
  return s
}
// Steps in a bar. The songs that aren't written out here all count to 16.
export const barOf = (song: Song) => (song in charts ? charts[song as Written].bar : 16)
export const lengthOf = (song: Written) => sheet(song).length
export const playersOf = (song: Written) => sheet(song).players

const percussion = new Set<string>(['thump', 'conga', 'taiko', 'clap', 'brush', 'tick'])
for (const [name, { fallback }] of Object.entries(instruments))
  if (fallback === 'noise' || name === 'kick' || name === 'tom' || name === 'floor') percussion.add(name)

export function perform(play: Play, song: Written, step: number, energy: Energy, parts = 4) {
  const tick = stepSeconds(song)
  const s = sheet(song)
  for (const { part, midi, length, gain } of s.steps[energy][step % s.length]) {
    if (ORDER.indexOf(part.role) >= parts) continue
    const { voice, pan = 0, echo, ring = 0.09 } = part
    const drum = percussion.has(voice)
    const attack = part.attack ?? 0.002
    const held = drum ? 0.3 : Math.max(0.03, tick * length - attack)
    const level = part.level * gain
    midi.forEach((m, j) => {
      const f = hz(m)
      // Spread a chord a little in time and across the stage.
      const late = midi.length > 1 && !drum ? j * 0.005 : 0
      const side = midi.length > 1 ? Math.max(-1, Math.min(1, pan + (j % 2 ? 0.22 : -0.22))) : pan
      play(voice, f, f, held + attack + ring, level, late, attack, side, held)
      if (echo)
        for (let n = 1; n <= 2; n++)
          play(
            voice,
            f,
            f,
            held + attack + ring,
            level * echo[1] ** n,
            late + echo[0] * n * tick,
            attack,
            n % 2 ? -side - 0.3 * Math.sign(side || 1) * (Math.abs(side) < 0.7 ? 1 : 0) : side,
            held,
          )
    })
  }
}

// ---- The songs

const charts: Record<Written, Chart> = {
  // Dub for a flooded lock: a one-drop, deep bass and an organ on the offbeat.
  wetplate: {
    bar: 16,
    form: 'ABACAB',
    sections: {
      A: 'Cm7 Cm7 Fm7 Cm7 Cm7 Abmaj7 Fm7 Gm7',
      B: 'Abmaj7 Bb Cm7 Cm7 Abmaj7 Bb Gm7 Gm7',
      C: 'Cm7 Cm7 Fm7 Fm7',
    },
    parts: [
      { role: 'bass', voice: 'sub', level: 0.216, walk: ['r--.r-5-..r-7-5-', 'r-----..r.3-5-n-'], in: 'AC' },
      { role: 'bass', voice: 'sub', level: 0.216, walk: ['r---..5-r---o-5-', 'r---..5-..r-5-n-'], in: 'B' },
      { role: 'drums', voice: 'thump', level: 0.361, hits: '........X.......', to: 1 },
      {
        role: 'drums',
        voice: 'thump',
        level: 0.361,
        hits: ['x.......X.....o.', 'x.......X..o....'],
        from: 2,
        to: 2,
      },
      { role: 'drums', voice: 'thump', level: 0.361, hits: 'X...x...X...x...', from: 3 },
      {
        role: 'drums',
        voice: 'rim',
        level: 0.289,
        hits: ['........X.......', '........X..o..o.'],
        pan: -0.1,
      },
      { role: 'drums', voice: 'hat', level: 0.156, hits: 'x.o.x.oox.o.x.o.', pan: 0.3 },
      {
        role: 'drums',
        voice: 'conga',
        level: 0.108,
        hits: ['...o..x....o..x.', '...o..x..oxo....'],
        pan: -0.5,
        from: 2,
      },
      { role: 'chords', voice: 'organ', level: 0.0859, low: 60, hits: '..X...X...X...X.', pan: -0.3 },
      {
        role: 'chords',
        voice: 'organ',
        level: 0.0412,
        low: 55,
        hits: 'X---------------',
        from: 0,
        to: 0,
        attack: 0.3,
        ring: 0.6,
      },
      {
        role: 'chords',
        voice: 'clav',
        level: 0.0859,
        low: 60,
        hits: '....X.......X...',
        pan: 0.45,
        echo: [3, 0.46],
        in: 'BC',
      },
      {
        role: 'lead',
        voice: 'melodica',
        level: 0.12,
        pan: 0.12,
        echo: [3, 0.3],
        ring: 0.12,
        attack: 0.014,
        tune: {
          A: `_4 g4.2 bb4.2 c5.6 _2 | _2 eb5.2 d5.2 c5.2 bb4.4 g4.4 | _4 ab4.2 c5.2 eb5.6 _2 | d5.2 c5.8 _6 |
              _4 g4.2 bb4.2 c5.4 eb5.4 | f5.3 eb5.3 c5.6 _4 | _2 c5.2 ab4.2 f4.2 ab4.4 c5.4 | bb4.6 g4.6 _4`,
          C: `g5.3 eb5.3 c5.4 _6 | _16 | ab5.3 f5.3 c5.4 _6 | _16`,
        },
      },
      {
        role: 'lead',
        voice: 'vibes',
        level: 0.126,
        pan: -0.15,
        echo: [3, 0.3],
        ring: 0.6,
        tune: {
          B: `c5.6 eb5.2 g5.8 | f5.6 d5.2 bb4.8 | c5.3 d5.3 eb5.6 _4 | _4 g4.2 c5.2 d5.2 eb5.2 d5.4 |
              c5.6 eb5.2 ab5.8 | g5.3 f5.3 d5.6 _4 | d5.8 bb4.4 g4.4 | bb4.4 d5.4 f5.4 _4`,
        },
      },
    ],
  },
  // Snow: a music box over slow strings, with the beat at half speed.
  coldpress: {
    bar: 16,
    form: 'AABABA',
    sections: {
      A: 'Bbm9 Gbmaj7 Dbmaj9 Ab Bbm9 Gbmaj7 Ebm9 Fm7',
      B: 'Gbmaj7 Ab Bbm9 Dbmaj7 Gbmaj7 Ab Fm7 Fm7',
    },
    parts: [
      {
        role: 'bass',
        voice: 'sub',
        level: 0.217,
        walk: ['r-------..r-5---', 'r---------r---n-'],
        ring: 0.15,
      },
      { role: 'drums', voice: 'thump', level: 0.286, hits: ['X.....x...X.....', 'X.........X..o..'] },
      { role: 'drums', voice: 'clap', level: 0.143, hits: '........X.......', pan: 0.05 },
      { role: 'drums', voice: 'tick', level: 0.043, hits: 'x.oox.oxx.oox.ox', pan: 0.35 },
      { role: 'drums', voice: 'shaker', level: 0.0477, hits: 'o.x.o.x.o.x.o.x.', pan: -0.4, from: 2 },
      { role: 'drums', voice: 'thump', level: 0.153, hits: '..............xo', from: 3 },
      {
        role: 'chords',
        voice: 'strings',
        level: 0.0281,
        low: 55,
        hits: 'X---------------',
        from: 0,
        attack: 0.22,
        ring: 0.5,
      },
      {
        role: 'chords',
        voice: 'bell',
        level: 0.0613,
        low: 68,
        figure: ['0.2.4.2.3.1.4.2.', '0.2.3.5.4.2.3.1.'],
        pan: 0.35,
        ring: 0.5,
        echo: [3, 0.3],
      },
      {
        role: 'chords',
        voice: 'bell',
        level: 0.0426,
        low: 68,
        figure: '0.....2.....3...',
        from: 0,
        to: 0,
        pan: 0.3,
        ring: 0.8,
        echo: [3, 0.4],
      },
      {
        role: 'chords',
        voice: 'marimba',
        level: 0.0638,
        low: 56,
        figure: ['..0..2..1..3..2.', '..0..2..3..1..0.'],
        pan: -0.4,
        from: 2,
      },
      {
        role: 'lead',
        voice: 'flute',
        level: 0.104,
        pan: -0.1,
        attack: 0.03,
        ring: 0.18,
        tune: {
          A: `f5.12 db5.4 | bb4.12 _4 | ab4.4 db5.4 f5.4 ab5.4 | gb5.2 f5.2 eb5.12 |
              f5.12 ab5.4 | bb5.8 f5.4 db5.4 | gb5.6 f5.2 eb5.4 db5.4 | c5.12 _4`,
        },
      },
      {
        role: 'lead',
        voice: 'vibes',
        level: 0.124,
        pan: 0.1,
        ring: 0.7,
        tune: {
          B: `db5.3 eb5.3 f5.2 bb4.8 | c5.3 eb5.3 ab5.2 eb5.8 | db5.3 f5.3 bb5.2 ab5.4 f5.4 | ab5.4 f5.4 db5.8 |
              db5.3 eb5.3 f5.2 bb5.8 | c6.3 bb5.3 ab5.2 eb5.8 | f5.6 eb5.2 c5.8 | ab4.4 c5.4 eb5.8`,
        },
      },
    ],
  },
  // Bossa nova under glass: nylon guitar, hand drums and a flute.
  hothouse: {
    bar: 16,
    form: 'AABAAB',
    sections: {
      A: 'Fm9 Fm9 Bb9 Bb9 Ebmaj7 Abmaj7 Ghalf C7',
      B: 'Dbmaj7 Dbmaj7 Cm7 Cm7 Bbm7 Eb9 Abmaj7 C7',
    },
    parts: [
      { role: 'bass', voice: 'upright', level: 0.212, walk: 'r-----5-5-----r-' },
      { role: 'drums', voice: 'thump', level: 0.192, hits: 'X.....o.X.....o.' },
      {
        role: 'drums',
        voice: 'rim',
        level: 0.142,
        hits: ['x..x..x...x..x..', 'x..x..x...x..x..'],
        pan: -0.3,
      },
      { role: 'drums', voice: 'shaker', level: 0.0759, hits: 'x.oox.oox.oox.oo', pan: 0.4 },
      {
        role: 'drums',
        voice: 'conga',
        level: 0.142,
        hits: ['..o...x...o...xx', '..o...x..o..x.x.'],
        note: 62,
        pan: -0.45,
        from: 2,
      },
      {
        role: 'drums',
        voice: 'conga',
        level: 0.152,
        hits: '......x.......xx',
        note: 54,
        pan: -0.25,
        from: 2,
      },
      { role: 'drums', voice: 'clap', level: 0.091, hits: '....x.......x...', from: 3 },
      {
        role: 'chords',
        voice: 'nylon',
        level: 0.0748,
        low: 57,
        hits: ['X-.X-.X-..X-.X-.', '..X-.X-..X-.X---'],
        pan: 0.25,
      },
      {
        role: 'chords',
        voice: 'nylon',
        level: 0.0775,
        low: 57,
        figure: '0---1---2---3---',
        from: 0,
        to: 0,
        pan: 0.2,
        ring: 0.8,
      },
      {
        role: 'chords',
        voice: 'marimba',
        level: 0.0775,
        low: 65,
        figure: ['..0.2.4...3.2.1.', '..3.2.0...1.2.4.'],
        pan: -0.5,
        from: 2,
      },
      {
        role: 'lead',
        voice: 'flute',
        level: 0.118,
        pan: -0.08,
        attack: 0.02,
        ring: 0.12,
        tune: {
          A: `_4 c5.2 eb5.2 g5.6 f5.2 | _2 eb5.2 f5.4 c5.6 _2 | _4 d5.2 f5.2 ab5.6 g5.2 | _2 f5.2 g5.4 d5.6 _2 |
              _4 bb4.2 d5.2 g5.6 f5.2 | eb5.6 c5.6 _4 | db5.4 f5.4 bb5.6 f5.2 | g5.4 e5.4 c5.6 _2`,
        },
      },
      {
        role: 'lead',
        voice: 'nylon',
        level: 0.205,
        pan: 0.05,
        ring: 0.4,
        tune: {
          B: `ab5.6 f5.2 c5.4 db5.4 | eb5.4 f5.8 _4 | g5.6 eb5.2 bb4.4 c5.4 | d5.4 eb5.8 _4 |
              f5.6 db5.2 ab4.4 bb4.4 | db5.4 g5.6 f5.4 _2 | eb5.6 c5.2 g5.8 | e5.4 g5.4 bb5.6 _2`,
        },
      },
    ],
  },
  // A café band in the bowling hall: swing guitar and accordion.
  ninepins: {
    bar: 12,
    form: 'AABACABA',
    sections: {
      A: 'Fm6 Fm6 Db7 C7 Fm6 Fm6 G7 C7',
      B: 'Bbm6 Bbm6 Fm6 Fm6 Db7 Db7 C7 C7',
      C: 'Fm6 C7 Fm6 C7 Bbm6 Fm6 G7 C7',
    },
    parts: [
      { role: 'bass', voice: 'upright', level: 0.202, walk: 'r-----5-----', to: 1 },
      { role: 'bass', voice: 'upright', level: 0.202, walk: ['r--3--5--n--', 'r--5--3--n--'], from: 2 },
      { role: 'drums', voice: 'brush', level: 0.213, hits: '...X.....X.o', pan: -0.15 },
      { role: 'drums', voice: 'tip', level: 0.178, hits: 'x..x.ox..x.o', pan: 0.35 },
      { role: 'drums', voice: 'thump', level: 0.231, hits: 'x..o..x..o..' },
      {
        role: 'drums',
        voice: 'rim',
        level: 0.231,
        hits: ['............', '........x..x'],
        from: 2,
        pan: -0.4,
      },
      { role: 'drums', voice: 'snare', level: 0.213, hits: '...x.....x..', from: 3 },
      { role: 'chords', voice: 'nylon', level: 0.0883, low: 56, hits: 'x..X..x..X.o', pan: 0.35, ring: 0.02 },
      {
        role: 'chords',
        voice: 'accordion',
        level: 0.0168,
        low: 56,
        hits: 'X-----------',
        from: 0,
        to: 0,
        attack: 0.25,
        ring: 0.3,
      },
      {
        role: 'chords',
        voice: 'vibes',
        level: 0.0463,
        low: 65,
        hits: ['............', '..x-....x---'],
        from: 2,
        pan: -0.45,
        ring: 0.3,
      },
      {
        role: 'lead',
        voice: 'accordion',
        level: 0.091,
        pan: -0.1,
        attack: 0.012,
        ring: 0.06,
        tune: {
          A: `_3 c5.2 f5.1 ab5.3 g5.2 f5.1 | ab5.2 f5.1 d5.6 _3 | _3 f5.2 ab5.1 b5.3 ab5.2 f5.1 | g5.2 e5.1 c5.6 _3 |
              _3 c5.2 f5.1 ab5.3 c6.2 ab5.1 | d6.3 c6.3 ab5.3 f5.3 | b5.2 g5.1 d5.2 f5.1 b4.3 d5.3 | c5.2 e5.1 g5.2 bb5.1 c6.3 _3`,
        },
      },
      {
        role: 'lead',
        voice: 'vibes',
        level: 0.144,
        pan: 0.12,
        ring: 0.4,
        tune: {
          B: `db5.2 f5.1 g5.3 bb5.6 | ab5.2 g5.1 f5.3 db5.3 _3 | c5.2 f5.1 g5.3 ab5.6 | g5.2 f5.1 d5.3 c5.3 _3 |
              f5.2 ab5.1 b5.3 db6.6 | b5.2 ab5.1 f5.3 db5.3 _3 | e5.2 f5.1 g5.2 ab5.1 bb5.2 b5.1 c6.3 | c6.3 _3 c5.3 _3`,
        },
      },
      {
        role: 'lead',
        voice: 'nylon',
        level: 0.222,
        pan: 0.1,
        ring: 0.25,
        tune: {
          C: `f5.1 g5.1 ab5.1 c6.3 ab5.2 f5.1 c5.3 | e5.2 g5.1 bb5.3 g5.2 e5.1 c5.3 | f5.1 g5.1 ab5.1 c6.3 d6.2 c6.1 ab5.3 | g5.6 e5.3 _3 |
              f5.2 g5.1 bb5.3 g5.2 f5.1 db5.3 | c5.2 d5.1 f5.3 ab5.2 f5.1 d5.3 | g5.3 f5.3 d5.3 b4.3 | c5.3 e5.3 g5.3 bb5.3`,
        },
      },
    ],
  },
  // The foundry's own machine: one heavy riff, a clavinet and brass.
  hotmetal: {
    bar: 16,
    form: 'ACABACB',
    sections: {
      A: 'Fm7 Fm7 Fm7 Fm7 Fm7 Fm7 Fm7 Fm7',
      B: 'Db Eb Fm7 Fm7 Db Eb C7 C7',
      C: 'Fm7 Fm7 Fm7 Fm7 Fm7 Fm7 Fm7 Fm7',
    },
    parts: [
      {
        role: 'bass',
        voice: 'bass',
        level: 0.185,
        tune: {
          A: `f1.2 _1 f1.1 ab1.2 _2 f1.2 eb1.1 _1 f1.2 _2 | f1.2 _1 f1.1 ab1.2 _2 bb1.2 b1.2 c2.2 _2 |
              f1.2 _1 f1.1 ab1.2 _2 f1.2 eb1.1 _1 f1.2 _2 | f1.2 _1 f1.1 ab1.2 _2 eb2.3 c2.1 ab1.2 _2 |
              f1.2 _1 f1.1 ab1.2 _2 f1.2 eb1.1 _1 f1.2 _2 | f1.2 _1 f1.1 ab1.2 _2 bb1.2 b1.2 c2.2 _2 |
              f1.2 _1 f1.1 ab1.2 _2 f1.2 eb1.1 _1 f1.2 _2 | f1.2 _1 f1.1 ab1.2 _2 eb2.3 c2.1 ab1.2 _2`,
          C: `f1.3 f1.1 _4 f1.2 ab1.2 bb1.2 c2.2 | f1.3 f1.1 _4 eb2.2 c2.2 ab1.2 eb1.2 |
              f1.3 f1.1 _4 f1.2 ab1.2 bb1.2 c2.2 | f1.3 f1.1 _4 eb2.2 c2.2 bb1.2 ab1.2 |
              f1.3 f1.1 _4 f1.2 ab1.2 bb1.2 c2.2 | f1.3 f1.1 _4 eb2.2 c2.2 ab1.2 eb1.2 |
              f1.3 f1.1 _4 f1.2 ab1.2 bb1.2 c2.2 | f1.3 f1.1 _4 eb2.2 c2.2 bb1.2 ab1.2`,
        },
      },
      { role: 'bass', voice: 'bass', level: 0.185, in: 'B', walk: ['r--r..r-..r-o-5-', 'r--r..r-..r-5-n-'] },
      { role: 'drums', voice: 'kick', level: 0.338, hits: ['X..x....X.x.....', 'X..x......X..x..'] },
      { role: 'drums', voice: 'snare', level: 0.266, hits: '....X.......X...', from: 2 },
      { role: 'drums', voice: 'rim', level: 0.246, hits: '....X.......X...', to: 1 },
      {
        role: 'drums',
        voice: 'ghost',
        level: 0.102,
        hits: ['.......o.o.....o', '.......o.o....oo'],
        from: 2,
        pan: -0.12,
      },
      { role: 'drums', voice: 'hat', level: 0.153, hits: 'x.o.x.o.x.o.x.o.', pan: 0.3 },
      {
        role: 'drums',
        voice: 'floor',
        level: 0.184,
        hits: ['................', '................', '................', '............x.xx'],
        from: 3,
        pan: 0.2,
      },
      {
        role: 'chords',
        voice: 'power',
        level: 0.159,
        pan: -0.42,
        in: 'A',
        from: 2,
        ring: 0.04,
        tune: {
          A: `f2.2 _1 f2.1 ab2.2 _2 f2.2 eb2.1 _1 f2.2 _2 | f2.2 _1 f2.1 ab2.2 _2 bb2.2 b2.2 c3.2 _2 |
              f2.2 _1 f2.1 ab2.2 _2 f2.2 eb2.1 _1 f2.2 _2 | f2.2 _1 f2.1 ab2.2 _2 eb3.3 c3.1 ab2.2 _2 |
              f2.2 _1 f2.1 ab2.2 _2 f2.2 eb2.1 _1 f2.2 _2 | f2.2 _1 f2.1 ab2.2 _2 bb2.2 b2.2 c3.2 _2 |
              f2.2 _1 f2.1 ab2.2 _2 f2.2 eb2.1 _1 f2.2 _2 | f2.2 _1 f2.1 ab2.2 _2 eb3.3 c3.1 ab2.2 _2`,
        },
      },
      {
        role: 'chords',
        voice: 'power',
        level: 0.129,
        pan: -0.42,
        in: 'B',
        from: 2,
        ring: 0.1,
        tune: {
          B: `db3.14 _2 | eb3.14 _2 | f2.14 _2 | f2.6 ab2.6 bb2.4 | db3.14 _2 | eb3.14 _2 | c3.14 _2 | c3.4 c3.4 c3.2 c3.2 c3.4`,
        },
      },
      {
        role: 'chords',
        voice: 'clav',
        level: 0.106,
        low: 56,
        hits: ['x.oX..o.x.oX..o.', 'x.oX..o.xo.X.oo.'],
        pan: 0.42,
        ring: 0.01,
      },
      {
        role: 'chords',
        voice: 'organ',
        level: 0.0394,
        low: 56,
        hits: 'X---------------',
        from: 0,
        to: 0,
        attack: 0.15,
        ring: 0.4,
      },
      {
        role: 'chords',
        voice: 'organ',
        level: 0.0454,
        low: 60,
        hits: 'X-------------..',
        in: 'B',
        pan: 0.2,
        attack: 0.02,
      },
      {
        role: 'lead',
        voice: 'brass',
        level: 0.0726,
        pan: 0.1,
        attack: 0.008,
        tune: {
          B: `f5.4 ab5.4 db5.6 _2 | g5.4 bb5.4 eb5.6 _2 | ab5.3 g5.3 f5.6 _4 | _4 c5.2 eb5.2 f5.2 ab5.4 _2 |
              ab5.4 f5.4 ab5.6 _2 | bb5.4 g5.4 bb5.6 _2 | g5.6 e5.2 bb4.4 c5.4 | c5.2 _2 c5.2 _2 e5.2 g5.2 bb5.2 _2`,
        },
      },
      {
        role: 'lead',
        voice: 'sax',
        level: 0.0609,
        pan: -0.1,
        attack: 0.012,
        ring: 0.1,
        tune: {
          C: `_4 c5.2 eb5.2 f5.3 eb5.1 c5.2 _2 | _4 eb5.2 f5.2 ab5.3 g5.1 f5.2 _2 | _2 bb5.3 ab5.1 f5.2 eb5.2 f5.4 _2 | c5.2 eb5.1 c5.1 bb4.2 ab4.2 f4.6 _2 |
              _4 c5.2 eb5.2 f5.3 eb5.1 c5.2 _2 | _4 eb5.2 f5.2 ab5.3 bb5.1 c6.2 _2 | c6.2 bb5.1 ab5.1 f5.4 ab5.2 f5.2 eb5.4 | f5.10 _6`,
        },
      },
    ],
  },
  // The storm on the roof: a fast broken beat under long, slow notes.
  static: {
    bar: 16,
    form: 'AABBAAB',
    sections: {
      A: 'Cm9 Cm9 Abmaj7 Abmaj7 Fm9 Fm9 Gm7 Bb',
      B: 'Abmaj7 Abmaj7 Bb Bb Cm9 Cm9 Eb Gm7',
    },
    parts: [
      { role: 'bass', voice: 'growl', level: 0.146, walk: ['r-----------..r-', '..r---5---7---n-'], in: 'A' },
      { role: 'bass', voice: 'growl', level: 0.146, walk: ['r-----r---..o-r-', 'r---..5---..r-n-'], in: 'B' },
      { role: 'drums', voice: 'thump', level: 0.238, hits: ['X.........X.....', 'X..o......X.....'] },
      { role: 'drums', voice: 'snare', level: 0.153, hits: '....X.......X...' },
      {
        role: 'drums',
        voice: 'ghost',
        level: 0.0998,
        hits: ['.......o.o.....o', '..o....x.o....o.'],
        from: 2,
        pan: -0.15,
      },
      { role: 'drums', voice: 'tick', level: 0.0384, hits: 'x.o.x.o.x.o.x.o.', pan: 0.35 },
      { role: 'drums', voice: 'shaker', level: 0.046, hits: '.o.x.o.x.o.x.o.x', pan: -0.4, from: 2 },
      { role: 'drums', voice: 'clap', level: 0.0998, hits: '....x.......x...', from: 3 },
      {
        role: 'chords',
        voice: 'strings',
        level: 0.0314,
        low: 58,
        hits: 'X---------------',
        from: 0,
        attack: 0.14,
        ring: 0.35,
      },
      {
        role: 'chords',
        voice: 'synth',
        level: 0.0576,
        low: 60,
        figure: ['0.2.4.1.3.0.2.4.', '1.3.5.2.4.1.3.0.'],
        pan: 0.4,
        echo: [3, 0.35],
      },
      {
        role: 'chords',
        voice: 'synth',
        level: 0.0524,
        low: 72,
        figure: '..0...2...1...3.',
        pan: -0.5,
        from: 2,
        echo: [3, 0.3],
      },
      {
        role: 'lead',
        voice: 'choir',
        level: 0.0708,
        pan: 0,
        attack: 0.05,
        ring: 0.2,
        tune: {
          A: `g5.16 | f5.6 eb5.6 d5.4 | c5.16 | _8 c5.4 eb5.4 | ab5.12 g5.4 | f5.8 c5.8 | d5.16 | f5.8 d5.8`,
        },
      },
      {
        role: 'lead',
        voice: 'square',
        level: 0.0708,
        pan: 0.1,
        attack: 0.01,
        ring: 0.12,
        echo: [6, 0.3],
        tune: {
          B: `eb5.6 c5.6 g5.4 | ab5.6 g5.6 eb5.4 | d5.6 bb4.6 f5.4 | g5.6 f5.6 d5.4 | eb5.6 c5.6 g5.4 | bb5.6 g5.6 eb5.4 | g5.12 eb5.4 | d5.8 f5.8`,
        },
      },
    ],
  },
  // Evensong with a backbeat: organ, choir and piano in slow threes.
  vesper: {
    bar: 12,
    form: 'ABAB',
    sections: {
      A: 'Fm9 Dbmaj7 Ab Eb7 Fm9 Dbmaj7 Bbm7 C7',
      B: 'Dbmaj7 Eb9 Cm7 Fm7 Bbm7 Eb9 Abmaj7 C7',
    },
    parts: [
      { role: 'bass', voice: 'bass', level: 0.217, walk: ['r----5r--..5', 'r----5r--5-n'] },
      { role: 'drums', voice: 'kick', level: 0.465, hits: ['X....ox.....', 'X....ox..o..'] },
      { role: 'drums', voice: 'rim', level: 0.356, hits: '...X.....X..', to: 1 },
      { role: 'drums', voice: 'snare', level: 0.325, hits: '...X.....X..', from: 2 },
      { role: 'drums', voice: 'hat', level: 0.186, hits: 'xooxooxooxoo', pan: 0.3 },
      { role: 'drums', voice: 'clap', level: 0.17, hits: '...x.....x..', from: 3, pan: -0.2 },
      {
        role: 'chords',
        voice: 'organ',
        level: 0.0357,
        low: 56,
        hits: 'X----------.',
        from: 0,
        pan: -0.2,
        attack: 0.03,
        ring: 0.2,
      },
      {
        role: 'chords',
        voice: 'organ',
        level: 0.0499,
        low: 60,
        hits: '..x..x..x..x',
        from: 2,
        pan: 0.35,
        ring: 0.03,
      },
      {
        role: 'chords',
        voice: 'choir',
        level: 0.0357,
        low: 60,
        hits: 'X-----------',
        in: 'B',
        attack: 0.16,
        ring: 0.3,
      },
      {
        role: 'lead',
        voice: 'grand',
        level: 0.126,
        pan: 0.12,
        ring: 0.4,
        tune: {
          A: `_3 c5.2 eb5.1 g5.3 f5.3 | eb5.2 f5.1 c5.6 _3 | _3 eb5.2 f5.1 ab5.3 c6.3 | bb5.3 g5.3 db5.3 eb5.3 |
              _3 c5.2 eb5.1 ab5.3 g5.3 | f5.3 ab5.3 f5.3 c5.3 | db5.2 f5.1 ab5.3 bb5.3 ab5.3 | g5.3 e5.3 c5.3 _3`,
        },
      },
      {
        role: 'lead',
        voice: 'sax',
        level: 0.0774,
        pan: -0.12,
        attack: 0.012,
        ring: 0.12,
        tune: {
          B: `f5.6 ab5.3 c6.3 | bb5.6 g5.3 f5.3 | eb5.3 g5.6 bb4.3 | ab5.2 g5.1 f5.3 c5.6 |
              db5.3 f5.3 bb5.6 | ab5.2 g5.1 f5.3 db5.3 eb5.3 | c5.3 eb5.3 g5.3 ab5.3 | bb5.3 g5.3 e5.6`,
        },
      },
    ],
  },
  // A chase scene for surf guitar.
  papertiger: {
    bar: 16,
    form: 'AABAACAB',
    sections: {
      A: 'Fm Fm Eb Eb Db Db C7 C7',
      B: 'Bbm Bbm Fm Fm Bbm Db C7 C7',
      C: 'Fm Fm Fm Fm Db Db C7 C7',
    },
    parts: [
      { role: 'bass', voice: 'bass', level: 0.187, walk: ['r.r.5.r.o.r.5.r.', 'r.r.5.r.o.5.3.n.'] },
      { role: 'drums', voice: 'kick', level: 0.268, hits: 'X.......X.x.....' },
      { role: 'drums', voice: 'snare', level: 0.185, hits: '....X.x.....X...', from: 2 },
      { role: 'drums', voice: 'rim', level: 0.203, hits: '....X.x.....X...', to: 1 },
      { role: 'drums', voice: 'tip', level: 0.101, hits: 'x.o.x.o.x.o.x.o.', pan: 0.35 },
      {
        role: 'drums',
        voice: 'tom',
        level: 0.157,
        hits: ['................', '................', '................', '........x.xxx.xx'],
        from: 2,
        pan: -0.25,
      },
      { role: 'drums', voice: 'shaker', level: 0.0554, hits: '..x...x...x...x.', pan: -0.4, from: 3 },
      {
        role: 'chords',
        voice: 'twang',
        level: 0.0811,
        low: 56,
        hits: ['..X-..X-..X-..X-', '..X-..X-..X-X-X-'],
        pan: 0.45,
        ring: 0.03,
      },
      {
        role: 'chords',
        voice: 'twang',
        level: 0.101,
        low: 53,
        hits: 'X---------------',
        from: 0,
        to: 0,
        pan: 0.2,
        ring: 0.6,
      },
      {
        role: 'chords',
        voice: 'organ',
        level: 0.0422,
        low: 60,
        hits: 'X-------------..',
        from: 2,
        in: 'AC',
        pan: -0.4,
        attack: 0.02,
      },
      {
        role: 'lead',
        voice: 'twang',
        level: 0.256,
        pan: -0.12,
        ring: 0.16,
        echo: [2, 0.24],
        tune: {
          A: `f4.2 ab4.2 c5.2 f5.6 eb5.2 c5.2 | db5.2 c5.2 ab4.2 c5.6 _4 | eb4.2 g4.2 bb4.2 eb5.6 db5.2 bb4.2 | c5.2 bb4.2 g4.2 bb4.6 _4 |
              db4.2 f4.2 ab4.2 db5.6 c5.2 ab4.2 | bb4.2 ab4.2 f4.2 ab4.6 _4 | c5.2 c5.2 db5.2 db5.2 e5.2 e5.2 g5.2 g5.2 | c5.8 _8`,
          C: `f5.1 f5.1 f5.1 f5.1 f5.1 f5.1 f5.1 f5.1 ab5.1 ab5.1 ab5.1 ab5.1 g5.1 g5.1 f5.1 f5.1 | f5.8 c5.6 _2 | f5.1 f5.1 f5.1 f5.1 f5.1 f5.1 f5.1 f5.1 bb5.1 bb5.1 bb5.1 bb5.1 ab5.1 ab5.1 g5.1 g5.1 | f5.8 c5.6 _2 |
              ab5.4 f5.4 db5.4 f5.4 | ab5.2 g5.2 f5.2 eb5.2 db5.6 _2 | e5.4 g5.4 c5.4 e5.4 | g5.2 e5.2 c5.10 _2`,
        },
      },
      {
        role: 'lead',
        voice: 'organ',
        level: 0.119,
        pan: 0.15,
        attack: 0.006,
        ring: 0.05,
        tune: {
          B: `db5.3 f5.3 bb5.6 ab5.4 | f5.3 db5.3 bb4.6 _4 | c5.3 f5.3 ab5.6 g5.4 | f5.3 c5.3 ab4.6 _4 |
              db5.3 f5.3 bb5.6 c6.4 | ab5.3 f5.3 db5.6 _4 | e5.4 g5.4 bb5.4 g5.4 | c5.10 _6`,
        },
      },
    ],
  },
  // Disco under strings of lights.
  nightmarket: {
    bar: 16,
    form: 'AABAAB',
    sections: {
      A: 'Dbmaj7 Eb Fm9 Cm7 Dbmaj7 Eb Abmaj7 C7',
      B: 'Bbm9 Cm7 Dbmaj7 Eb9 Bbm9 Cm7 Dbmaj7 Eb9',
    },
    parts: [
      { role: 'bass', voice: 'bass', level: 0.164, walk: ['r-o.r-o.r-o.r-5.', 'r-o.r-o.r-o.5-n.'] },
      { role: 'drums', voice: 'kick', level: 0.302, hits: 'X...X...X...X...' },
      { role: 'drums', voice: 'clap', level: 0.142, hits: '....X.......X...', pan: -0.05 },
      { role: 'drums', voice: 'open', level: 0.0519, hits: '..X...X...X...X.', pan: 0.3, from: 2 },
      { role: 'drums', voice: 'hat', level: 0.104, hits: '..x...x...x...x.', pan: 0.3, to: 1 },
      { role: 'drums', voice: 'tick', level: 0.0378, hits: 'xooxxooxxooxxoox', pan: -0.35 },
      {
        role: 'drums',
        voice: 'conga',
        level: 0.113,
        hits: ['...x..x....x..xx', '...x..x..x.x....'],
        pan: 0.5,
        from: 2,
      },
      {
        role: 'chords',
        voice: 'piano',
        level: 0.035,
        low: 56,
        hits: ['..X-.X-...X-.X--', 'X--X-...X-.X-...'],
        pan: -0.3,
        ring: 0.2,
      },
      {
        role: 'chords',
        voice: 'piano',
        level: 0.0252,
        low: 56,
        hits: 'X---------------',
        from: 0,
        to: 0,
        ring: 0.6,
      },
      {
        role: 'chords',
        voice: 'strings',
        level: 0.0252,
        low: 65,
        hits: ['X-----------....', '........x-x.x---'],
        pan: 0.25,
        attack: 0.03,
        ring: 0.12,
        from: 2,
      },
      {
        role: 'chords',
        voice: 'clav',
        level: 0.035,
        low: 60,
        hits: '.x.o.x.x.o.x.xo.',
        pan: 0.55,
        ring: 0.01,
        from: 3,
      },
      {
        role: 'lead',
        voice: 'vibes',
        level: 0.119,
        pan: 0.1,
        ring: 0.5,
        tune: {
          A: `f5.3 ab5.3 c6.4 _2 ab5.2 f5.2 | g5.3 f5.3 eb5.4 _2 f5.2 g5.2 | ab5.3 g5.3 c5.8 _2 | _4 eb5.2 g5.2 bb5.4 g5.4 |
              f5.3 ab5.3 c6.4 _2 c6.2 ab5.2 | bb5.3 g5.3 eb5.4 _2 g5.2 bb5.2 | c6.6 ab5.4 g5.2 eb5.4 | e5.4 g5.4 bb5.4 g5.4`,
        },
      },
      {
        role: 'lead',
        voice: 'strings',
        level: 0.0881,
        pan: -0.1,
        attack: 0.05,
        ring: 0.16,
        tune: {
          B: `db5.4 f5.4 ab5.4 c6.4 | bb5.8 g5.4 eb5.4 | ab5.6 f5.2 c5.8 | f5.4 g5.4 bb5.8 |
              c6.4 ab5.4 f5.4 db5.4 | eb5.8 g5.4 bb5.4 | ab5.4 c6.4 f5.8 | g5.8 f5.4 db5.4`,
        },
      },
    ],
  },
  // A two-color printer that learned to dance.
  riso: {
    bar: 16,
    form: 'AABAABB',
    sections: {
      A: 'Bbm7 Gbmaj7 Db Ab Bbm7 Gbmaj7 Dbmaj7 Ab',
      B: 'Ebm9 Fm7 Gbmaj7 Ab Ebm9 Fm7 Gbmaj7 Ab',
    },
    parts: [
      { role: 'bass', voice: 'acid', level: 0.235, walk: ['r.rr.r.or.r..7o.', 'r.rr.r.or.r.5.n.'] },
      { role: 'drums', voice: 'thump', level: 0.231, hits: ['X..x..X...x.....', 'X..x..X...x..x..'] },
      { role: 'drums', voice: 'clap', level: 0.119, hits: '....X.......X...' },
      { role: 'drums', voice: 'tick', level: 0.035, hits: 'x.xox.xox.xox.xo', pan: 0.3 },
      { role: 'drums', voice: 'rim', level: 0.084, hits: '...x..x....x..x.', pan: -0.5, from: 2 },
      { role: 'drums', voice: 'thump', level: 0.14, hits: '....x...x...x...', from: 3 },
      {
        role: 'chords',
        voice: 'synth',
        level: 0.0524,
        low: 61,
        figure: ['0123432101234321', '0213243543213210'],
        pan: 0.4,
        from: 2,
      },
      {
        role: 'chords',
        voice: 'synth',
        level: 0.0576,
        low: 61,
        figure: '0.2.1.3.0.2.1.3.',
        pan: 0.35,
        to: 1,
      },
      {
        role: 'chords',
        voice: 'square',
        level: 0.0209,
        low: 56,
        hits: 'X-------------..',
        from: 0,
        pan: -0.2,
        attack: 0.06,
        ring: 0.2,
      },
      {
        role: 'lead',
        voice: 'square',
        level: 0.0812,
        pan: -0.08,
        attack: 0.005,
        echo: [3, 0.26],
        tune: {
          A: `bb4.2 db5.2 f5.4 _2 f5.2 eb5.2 db5.2 | db5.6 bb4.2 f5.8 | ab5.2 f5.2 db5.4 _2 ab5.2 gb5.2 f5.2 | eb5.6 c5.2 ab4.8 |
              bb4.2 db5.2 f5.4 _2 bb5.2 ab5.2 f5.2 | gb5.6 f5.2 db5.8 | f5.2 ab5.2 c6.4 ab5.4 f5.4 | eb5.12 _4`,
        },
      },
      {
        role: 'lead',
        voice: 'bell',
        level: 0.134,
        pan: 0.1,
        ring: 0.4,
        echo: [3, 0.3],
        tune: {
          B: `gb5.4 f5.2 gb5.2 bb5.8 | ab5.4 eb5.2 f5.2 c5.8 | bb4.2 db5.2 f5.2 gb5.2 bb5.8 | c6.4 bb5.2 ab5.2 eb5.8 |
              gb5.4 f5.2 gb5.2 bb5.8 | c6.4 ab5.2 f5.2 c5.8 | db5.2 f5.2 gb5.2 bb5.2 db6.8 | c6.4 ab5.4 eb5.8`,
        },
      },
    ],
  },
  // Something enormous is walking this way: war drums, low brass and a choir.
  blackletter: {
    bar: 12,
    form: 'AABAAB',
    sections: {
      A: 'Fm Fm Gb Fm Fm Fm Gb C7',
      B: 'Bbm Fm Gb C7 Db Eb Gb C7',
    },
    parts: [
      { role: 'bass', voice: 'growl', level: 0.14, walk: ['r--r--r--r--', 'r--r--r--5--'], from: 2 },
      {
        role: 'bass',
        voice: 'growl',
        level: 0.0987,
        walk: 'r-----------',
        from: 0,
        to: 1,
        attack: 0.1,
        ring: 0.3,
      },
      { role: 'drums', voice: 'taiko', level: 0.258, hits: ['X..o.oX..x..', 'X..o.oX.xx.x'] },
      {
        role: 'drums',
        voice: 'taiko',
        level: 0.189,
        hits: ['.....x.....x', '..x..x..x.xx'],
        note: 45,
        pan: 0.3,
        from: 3,
      },
      {
        role: 'drums',
        voice: 'snare',
        level: 0.0947,
        hits: ['..o...X..o.o', '..o...X.oooo'],
        pan: -0.15,
        from: 2,
      },
      { role: 'drums', voice: 'tick', level: 0.0344, hits: 'xooxooxooxoo', pan: 0.35, from: 2 },
      {
        role: 'chords',
        voice: 'strings',
        level: 0.111,
        low: 53,
        figure: ['010210010210', '010210210120'],
        pan: 0.3,
        ring: 0.05,
        attack: 0.008,
      },
      {
        role: 'chords',
        voice: 'choir',
        level: 0.0385,
        low: 56,
        hits: 'X-----------',
        from: 0,
        pan: -0.2,
        attack: 0.2,
        ring: 0.4,
      },
      {
        role: 'chords',
        voice: 'power',
        level: 0.111,
        pan: -0.4,
        from: 3,
        tune: {
          A: `f2.9 f2.3 | f2.9 f2.3 | gb2.9 gb2.3 | f2.12 | f2.9 f2.3 | f2.9 f2.3 | gb2.12 | c3.12`,
          B: `bb2.12 | f2.12 | gb2.12 | c3.12 | db3.12 | eb3.12 | gb2.6 gb2.6 | c3.3 c3.3 c3.3 c3.3`,
        },
      },
      {
        role: 'lead',
        voice: 'brass',
        level: 0.168,
        pan: -0.05,
        attack: 0.02,
        ring: 0.14,
        tune: {
          A: `f4.6 c5.6 | db5.3 c5.3 ab4.6 | gb4.3 bb4.3 db5.6 | c5.9 _3 | f4.3 ab4.3 c5.3 f5.3 | eb5.3 db5.3 c5.6 | db5.3 bb4.3 gb4.6 | g4.3 bb4.3 e5.6`,
        },
      },
      {
        role: 'lead',
        voice: 'choir',
        level: 0.139,
        pan: 0.05,
        attack: 0.04,
        ring: 0.2,
        tune: {
          B: `f5.6 db5.6 | c5.6 ab4.6 | bb4.6 db5.6 | e5.6 g5.6 | f5.6 ab5.6 | g5.6 bb5.6 | bb5.6 gb5.6 | g5.6 e5.6`,
        },
      },
    ],
  },
  // The press won't stop: palm-muted guitars at a gallop.
  stoppress: {
    bar: 16,
    form: 'ABACAB',
    sections: {
      A: 'Cm Cm Cm Abmaj7 Cm Cm Cm Bb',
      B: 'Abmaj7 Abmaj7 Bb Bb Cm Cm G7 G7',
      C: 'Fm Fm Cm Cm Ab Bb G7 G7',
    },
    parts: [
      {
        role: 'bass',
        voice: 'bass',
        level: 0.139,
        from: 2,
        tune: {
          A: `c2.1 c2.1 c2.2 eb2.2 c2.1 c2.1 c2.2 gb2.2 f2.2 eb2.2 | c2.1 c2.1 c2.2 eb2.2 c2.1 c2.1 bb1.4 b1.4 |
              c2.1 c2.1 c2.2 eb2.2 c2.1 c2.1 c2.2 gb2.2 f2.2 eb2.2 | ab1.8 g1.4 ab1.4 |
              c2.1 c2.1 c2.2 eb2.2 c2.1 c2.1 c2.2 gb2.2 f2.2 eb2.2 | c2.1 c2.1 c2.2 eb2.2 c2.1 c2.1 bb1.4 b1.4 |
              c2.1 c2.1 c2.2 eb2.2 c2.1 c2.1 c2.2 gb2.2 f2.2 eb2.2 | bb1.8 ab1.4 bb1.4`,
        },
      },
      { role: 'bass', voice: 'bass', level: 0.139, in: 'BC', walk: 'r.rrr.rrr.rrr.rr', from: 2 },
      { role: 'bass', voice: 'bass', level: 0.125, walk: 'r---------------', to: 1, from: 0 },
      { role: 'drums', voice: 'kick', level: 0.261, hits: ['X..x..x.X..x..x.', 'X..x..x.X.x.x.x.'], to: 2 },
      { role: 'drums', voice: 'kick', level: 0.261, hits: 'X.xxX.xxX.xxX.xx', from: 3 },
      { role: 'drums', voice: 'snare', level: 0.218, hits: '....X.......X...', from: 2 },
      { role: 'drums', voice: 'tip', level: 0.105, hits: 'x...x...x...x...', pan: 0.35 },
      {
        role: 'drums',
        voice: 'crash',
        level: 0.0435,
        hits: [
          'X...............',
          '................',
          '................',
          '................',
          '................',
          '................',
          '................',
          '................',
        ],
        pan: -0.4,
        from: 2,
      },
      {
        role: 'chords',
        voice: 'power',
        level: 0.13,
        pan: -0.35,
        from: 2,
        ring: 0.03,
        tune: {
          A: `c3.1 c3.1 c3.2 eb3.2 c3.1 c3.1 c3.2 gb3.2 f3.2 eb3.2 | c3.1 c3.1 c3.2 eb3.2 c3.1 c3.1 bb2.4 b2.4 |
              c3.1 c3.1 c3.2 eb3.2 c3.1 c3.1 c3.2 gb3.2 f3.2 eb3.2 | ab2.8 g2.4 ab2.4 |
              c3.1 c3.1 c3.2 eb3.2 c3.1 c3.1 c3.2 gb3.2 f3.2 eb3.2 | c3.1 c3.1 c3.2 eb3.2 c3.1 c3.1 bb2.4 b2.4 |
              c3.1 c3.1 c3.2 eb3.2 c3.1 c3.1 c3.2 gb3.2 f3.2 eb3.2 | bb2.8 ab2.4 bb2.4`,
          B: `ab2.16 | ab2.8 ab2.4 g2.4 | bb2.16 | bb2.8 bb2.4 b2.4 | c3.16 | c3.8 bb2.4 ab2.4 | g2.16 | g2.4 g2.4 g2.4 g2.4`,
          C: `f2.16 | f2.8 g2.4 ab2.4 | c3.16 | c3.8 eb3.4 c3.4 | ab2.16 | bb2.16 | g2.16 | g2.8 b2.8`,
        },
      },
      {
        role: 'chords',
        voice: 'strings',
        level: 0.0282,
        low: 58,
        hits: 'X---------------',
        from: 0,
        pan: 0.3,
        attack: 0.1,
        ring: 0.3,
      },
      {
        role: 'chords',
        voice: 'organ',
        level: 0.0325,
        low: 58,
        hits: '..X...X...X...X.',
        in: 'BC',
        pan: 0.45,
        from: 3,
      },
      {
        role: 'lead',
        voice: 'twang',
        level: 0.191,
        pan: 0.15,
        ring: 0.12,
        echo: [3, 0.25],
        tune: {
          A: `_16 | _16 | _16 | c5.3 eb5.3 g5.4 eb5.2 c5.4 | _16 | _16 | _16 | d5.3 f5.3 bb5.4 f5.2 d5.4`,
          C: `c5.3 f5.3 ab5.6 g5.2 f5.2 | ab5.2 g5.2 f5.2 eb5.2 c5.8 | g5.3 eb5.3 c5.6 d5.2 eb5.2 | g5.2 f5.2 eb5.2 d5.2 c5.8 |
              eb5.3 ab5.3 c6.6 ab5.4 | d5.3 f5.3 bb5.6 f5.4 | d5.2 f5.2 g5.2 b5.2 g5.2 f5.2 d5.2 b4.2 | g4.4 b4.4 d5.4 f5.4`,
        },
      },
      {
        role: 'lead',
        voice: 'strings',
        level: 0.118,
        pan: 0.05,
        attack: 0.03,
        ring: 0.14,
        tune: {
          B: `c5.8 eb5.8 | ab5.12 g5.4 | f5.8 d5.8 | bb5.12 ab5.4 | g5.8 eb5.8 | c6.12 bb5.4 | b5.8 g5.8 | d5.4 f5.4 g5.4 b5.4`,
        },
      },
    ],
  },
  // Seven to the bar, so the ground never quite settles.
  redink: {
    bar: 14,
    form: 'AABAAB',
    sections: {
      A: 'Bbm Bbm Gbmaj7 Gbmaj7 Ebm7 Ebm7 Fm7 F7',
      B: 'Gb Ab Bbm Bbm Ebm7 Gb F7 F7',
    },
    parts: [
      { role: 'drums', voice: 'shaker', level: 0.046, hits: '.o.x.o.x.o.x.o', from: 2, pan: -0.4 },
      { role: 'bass', voice: 'acid', level: 0.213, walk: ['r.r.o.r.r.o.7.', 'r.r.o.r.r.5.n.'] },
      { role: 'bass', voice: 'sub', level: 0.126, walk: 'r-------------', from: 0, attack: 0.03 },
      { role: 'drums', voice: 'thump', level: 0.253, hits: ['X.....x.X.....', 'X.....x.X..x..'] },
      { role: 'drums', voice: 'snare', level: 0.153, hits: '....X......X..', from: 2 },
      { role: 'drums', voice: 'rim', level: 0.153, hits: '....X......X..', to: 1 },
      { role: 'drums', voice: 'tick', level: 0.0384, hits: 'x.x.x.x.x.x.x.', pan: 0.3 },
      {
        role: 'drums',
        voice: 'taiko',
        level: 0.153,
        hits: ['X.......x.x...', 'X.......x.xx.x'],
        note: 40,
        from: 3,
        pan: -0.2,
      },
      {
        role: 'chords',
        voice: 'synth',
        level: 0.0838,
        low: 58,
        figure: ['0.2.1.3.0.2.4.', '1.3.2.4.1.3.2.'],
        pan: 0.4,
        echo: [3, 0.25],
      },
      {
        role: 'chords',
        voice: 'strings',
        level: 0.0363,
        low: 56,
        hits: 'X-------------',
        from: 0,
        attack: 0.12,
        ring: 0.3,
        pan: -0.2,
      },
      {
        role: 'chords',
        voice: 'power',
        level: 0.112,
        pan: -0.42,
        from: 3,
        ring: 0.05,
        tune: {
          B: `gb2.8 gb2.6 | ab2.8 ab2.6 | bb2.8 bb2.6 | bb2.4 ab2.4 bb2.6 | eb3.8 eb3.6 | gb2.8 gb2.6 | f2.8 f2.6 | f2.4 f2.4 f2.6`,
        },
      },
      {
        role: 'lead',
        voice: 'melodica',
        level: 0.101,
        pan: -0.05,
        attack: 0.012,
        ring: 0.1,
        tune: {
          A: `f5.8 db5.6 | eb5.4 db5.4 bb4.6 | db5.8 gb5.6 | f5.4 eb5.4 db5.6 | gb5.8 bb5.6 | ab5.4 gb5.4 eb5.6 | f5.8 c5.6 | eb5.4 c5.4 a4.6`,
        },
      },
      {
        role: 'lead',
        voice: 'strings',
        level: 0.104,
        pan: 0.08,
        attack: 0.03,
        ring: 0.14,
        tune: {
          B: `bb5.8 gb5.6 | ab5.4 eb5.4 c5.6 | db5.4 f5.4 bb5.6 | db6.8 bb5.6 | gb5.8 eb5.6 | bb5.4 gb5.4 db5.6 | c5.4 eb5.4 f5.6 | a5.8 f5.6`,
        },
      },
    ],
  },
  // The menu. Quiet, slow and in no hurry to be noticed. It has to play before
  // the recorded band is downloaded, so everything in it is made on the spot.
  blankpage: {
    bar: 16,
    form: 'ABACAB',
    sections: {
      A: 'Dbmaj9 Cm7 Fm9 Fm9 Dbmaj9 Eb9 Abmaj9 Abmaj9',
      B: 'Bbm9 Eb9 Abmaj9 Fm9 Bbm9 Eb9 Cm7 C7',
      C: 'Dbmaj9 Cm7 Bbm9 Abmaj9',
    },
    parts: [
      { role: 'bass', voice: 'upright', level: 0.196, walk: ['r-----..5-r-....', 'r-------..5-..n-'] },
      {
        role: 'drums',
        voice: 'thump',
        level: 0.176,
        hits: ['X......o..x.....', 'X..o......x.....'],
        in: 'AB',
      },
      { role: 'drums', voice: 'brush', level: 0.104, hits: '....X.......X..o', in: 'AB', pan: -0.1 },
      { role: 'drums', voice: 'tick', level: 0.0228, hits: 'x.o.x.o.x.o.x.oo', in: 'AB', pan: 0.3 },
      {
        role: 'chords',
        voice: 'nylon',
        level: 0.129,
        from: 0,
        low: 56,
        figure: ['0---2-1---3-2---', '1---3-2---0-2-3-'],
        pan: 0.3,
        ring: 0.7,
      },
      {
        role: 'chords',
        voice: 'strings',
        level: 0.0197,
        low: 56,
        hits: 'X---------------',
        in: 'BC',
        attack: 0.5,
        ring: 0.7,
        pan: -0.3,
      },
      {
        role: 'lead',
        voice: 'vibes',
        level: 0.0933,
        pan: -0.12,
        ring: 0.9,
        echo: [6, 0.25],
        tune: {
          A: `_4 ab4.2 c5.2 f5.6 eb5.2 | eb5.2 d5.2 c5.4 g4.8 | _4 ab4.2 c5.2 g5.6 f5.2 | c5.12 _4 |
              _4 ab4.2 c5.2 f5.4 ab5.4 | g5.3 f5.3 db5.6 _4 | eb5.2 c5.2 g4.4 bb4.8 | _16`,
          B: `_4 f5.2 db5.2 c5.8 | bb4.4 g4.4 f5.8 | eb5.3 c5.3 bb4.6 _4 | ab4.4 c5.4 g4.8 |
              _4 f5.2 db5.2 ab5.8 | g5.4 f5.4 db5.8 | eb5.6 g5.2 bb4.8 | g4.4 bb4.4 e5.8`,
        },
      },
    ],
  },
}
