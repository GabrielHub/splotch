// The tune Hush writes on the floor. The rules, the marks and the score all
// read it from here, so what is drawn is what hits and what is heard.
import { type Difficulty, type Game, type GimmickState } from '../../model.ts'

export const RESTING = 0,
  WRITING = 1,
  PLAYING = 2,
  OPEN = 3

// Seconds of a beat. A bar has eight columns, two to a beat.
export const BEAT = 0.6
export const COLUMNS = 8
export const STAFF = {
  // The first column and the gap between two, then the gap between two rows.
  left: -10.5,
  step: 3,
  row: 1.7,
  // Lines and spaces, counted up from the lowest line.
  rows: 9,
  r: 1.5,
}
// Beats of each part of a cycle. Every cycle adds up to whole bars, so the
// fight never drifts off the music. An easier tier gets longer to read.
export const TEMPO: Record<Difficulty, { write: number; rest: number; late: number; open: number }> = {
  easy: { write: 6, rest: 6, late: 4, open: 16 },
  normal: { write: 4, rest: 4, late: 2, open: 12 },
  hard: { write: 3, rest: 5, late: 3, open: 10 },
}

// Four bars, as steps of the scale. -1 is a rest.
export const THEME: readonly (readonly number[])[] = [
  [4, -1, 2, 4, 7, -1, 4, -1],
  [5, -1, 5, 4, 2, -1, 0, -1],
  [2, -1, 4, 6, -1, 4, 2, -1],
  [1, -1, 3, 6, 8, -1, 6, 3],
]
type Hush = Pick<GimmickState<'hush'>, 'bar' | 'fury'>

// The three oldest ways to vary a tune: as written, upside down and backwards.
export const PRIME = 0,
  INVERTED = 1,
  RETROGRADE = 2
export const turnOf = (bar: number) => Math.floor(bar / THEME.length) % 3
// Backwards is played off the same page from its right-hand end.
export const backwards = (h: Hush) => turnOf(h.bar) === RETROGRADE

// at: seconds into the bar. column, row: where it stands on the staff.
export type Note = { at: number; column: number; row: number; second: boolean }
const cache = new Map<number, readonly Note[]>()
export function written(h: Hush): readonly Note[] {
  const key = (h.bar % (THEME.length * 3)) * 2 + (h.fury ? 1 : 0)
  let notes = cache.get(key)
  if (notes) return notes
  const list: Note[] = []
  const line = THEME[h.bar % THEME.length]
  const turn = turnOf(h.bar)
  const place = (row: number, i: number, late: number, second: boolean) =>
    list.push({
      at: ((i + late) * BEAT) / 2,
      column: turn === RETROGRADE ? COLUMNS - 1 - i : i,
      row,
      second,
    })
  for (let i = 0; i < COLUMNS; i++) {
    const heard = turn === RETROGRADE ? line[COLUMNS - 1 - i] : line[i]
    if (heard < 0) continue
    const row = turn === INVERTED ? STAFF.rows - 1 - heard : heard
    place(row, i, 0, false)
    // Strong beats carry a second note a fifth away.
    if (i % 4 === 0) place(row >= 4 ? row - 4 : row + 4, i, 0, false)
    // Phase II is a canon: a second voice enters two beats later, mirrored.
    if (h.fury) place(STAFF.rows - 1 - row, i, 4, true)
  }
  list.sort((a, b) => a.at - b.at)
  cache.set(key, (notes = list))
  return notes
}
export const barBeats = (h: Hush) => (h.fury ? 6 : 4)
export const noteX = (n: Note) => STAFF.left + n.column * STAFF.step
export const noteZ = (n: Note, z: number) => z + ((STAFF.rows - 1) / 2 - n.row) * STAFF.row

// Seconds since the bar started playing. Negative while it is being written.
export function playhead(game: Pick<Game, 'difficulty'>, h: GimmickState<'hush'>) {
  if (h.state === WRITING) return -h.left
  if (h.state === PLAYING) return barBeats(h) * BEAT - h.left
  return -Infinity
}
