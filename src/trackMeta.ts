// Track metadata shared by settings, profile storage and the adaptive score.
export const songs = {
  rush: { name: 'Ink Rush', bpm: 102, swing: [0, 0.11, 0, 0.12] },
  tide: { name: 'High Tide', bpm: 88, swing: [0, 0.19, 0.03, 0.21] },
  print: { name: 'Overprint', bpm: 112, swing: [0, 0.07, 0, 0.08] },
  classic: { name: 'Classic', bpm: 118, swing: [0, 0, 0, 0] },
} as const
export type Song = keyof typeof songs
export type Track = Song | 'shuffle'
export const tracks = Object.keys(songs) as Song[]
export const arrangements = tracks.filter((track) => track !== 'classic')
