// Track metadata shared by settings, profile storage and the adaptive score.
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
