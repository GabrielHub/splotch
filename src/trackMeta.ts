import type { Place } from './systems/tower.ts'

// Track metadata shared by settings, profile storage and the adaptive score.
// `grid` is how many steps make a beat, 4 unless the song counts in threes.
type Meta = { name: string; bpm: number; swing: readonly number[]; grid?: 3 }
const straight = [0, 0, 0, 0]
export const songs = {
  wetplate: { name: 'Wet Plate', bpm: 74, swing: [0, 0.16, 0, 0.18] },
  coldpress: { name: 'Cold Press', bpm: 92, swing: straight },
  hothouse: { name: 'Hothouse', bpm: 132, swing: straight },
  ninepins: { name: 'Ninepins', bpm: 176, swing: [0, 0, 0], grid: 3 },
  hotmetal: { name: 'Hot Metal', bpm: 100, swing: [0, 0.08, 0, 0.1] },
  static: { name: 'Static', bpm: 144, swing: straight },
  lowwick: { name: 'Low Wick', bpm: 84, swing: [0, 0.16, 0, 0.18] },
  giltedge: { name: 'Gilt Edge', bpm: 126, swing: [0, 0.1, 0, 0.12] },
  vesper: { name: 'Vesper Ink', bpm: 72, swing: [0, 0, 0], grid: 3 },
  nightmarket: { name: 'Night Market', bpm: 116, swing: [0, 0.05, 0, 0.05] },
  stoppress: { name: 'Stop Press', bpm: 150, swing: straight },
  redink: { name: 'Red Ink', bpm: 132, swing: straight },
  blankpage: { name: 'Blank Page', bpm: 78, swing: [0, 0.2, 0, 0.22] },
  rush: { name: 'Ink Rush', bpm: 102, swing: [0, 0.11, 0, 0.12] },
  tide: { name: 'High Tide', bpm: 88, swing: [0, 0.19, 0.03, 0.21] },
  print: { name: 'Overprint', bpm: 112, swing: [0, 0.07, 0, 0.08] },
  classic: { name: 'Classic', bpm: 118, swing: straight },
} as const satisfies Record<string, Meta>
export type Song = keyof typeof songs
export type Track = Song | 'shuffle'
export const tracks = Object.keys(songs) as Song[]
// One tune in three arrangements.
export const arrangements = ['rush', 'tide', 'print'] as const
export type Arrangement = (typeof arrangements)[number]
export type Written = Exclude<Song, Arrangement | 'classic'>

export const gridOf = (song: Song) => (songs[song] as Meta).grid ?? 4
export const stepSeconds = (song: Song) => 60 / songs[song].bpm / gridOf(song)

// What Shuffle picks from. A Horde stage has a few songs that suit it, looked
// up by the name on its card. The songs above stay out unless they are chosen.
export const FIGHTS: readonly Written[] = [
  'wetplate',
  'coldpress',
  'hothouse',
  'ninepins',
  'hotmetal',
  'static',
  'lowwick',
  'giltedge',
  'vesper',
  'nightmarket',
]
export const BOSS_SONGS: readonly Written[] = ['stoppress', 'redink']
export const STAGE_SONGS: Readonly<Record<Place, readonly Written[]> & Record<string, readonly Written[]>> = {
  // Everyone hears the first floor most, so it has the most to choose from.
  Floodgate: ['wetplate', 'nightmarket', 'hothouse'],
  Spillway: ['coldpress', 'nightmarket'],
  Glasshouse: ['hothouse', 'wetplate'],
  'Drowned Quarter': ['coldpress', 'wetplate'],
  'Skittle Alley': ['ninepins', 'hotmetal'],
  'Type Foundry': ['hotmetal', 'nightmarket'],
  'Counting House': ['nightmarket', 'coldpress'],
  Bindery: ['static', 'nightmarket'],
  'High Court': ['giltedge'],
  'Lamp House': ['lowwick'],
  'Color Kitchen': ['ninepins', 'hothouse'],
  // Hush takes this one apart, a part at a time.
  'Choir Loft': ['vesper'],
  'Crown Press': ['static', 'hotmetal'],
  // One song carries the team through the turning pages.
  'Loose Leaf': ['static'],
  'High Water': ['static'],
  'Clean Sheet': ['static'],
  'Final Proof': ['static'],
}
