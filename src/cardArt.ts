// The drawing and ink of each card. The rules and words are in
// src/systems/cards.ts. A drawing is strokes on a square of 24, so it can be a
// chip in the HUD or the face of a coin.
import type { CardId } from './systems/cards'

const drawings: Record<CardId, readonly [color: string, path: string]> = {
  everburn: [
    '#ff5a2a',
    'M12 17C7 17 6 12 9 8.5 9 10 10 11 11 11 10 7 12 4 14 2 14 6 18 8 18 12 18 15 15 17 12 17ZM5 21C3 21 2 20 2 19S3 17 5 17C8 17 16 21 19 21S22 20 22 19 21 17 19 17C16 17 8 21 5 21Z',
  ],
  coldSnap: [
    '#8fe7ff',
    'M12 2V22M3.4 7 20.6 17M20.6 7 3.4 17M9 3 12 6 15 3M9 21 12 18 15 21M3 11 7 9.5 6.5 5M21 13 17 14.5 17.5 19M21 11 17 9.5 17.5 5M3 13 7 14.5 6.5 19',
  ],
  liveWire: [
    '#ffe14a',
    'M12 1 7 10H12L10 16 17 7H12L14 1ZM2 19Q5 16 8 19T14 19T22 19M2 23Q5 20 8 23T14 23T22 23',
  ],
  manEaters: [
    '#69e52c',
    'M12 22V15M12 19C9 19 7 17 6 15M12 20C15 20 17 18 18 16M4 9C4 4 8 2 12 2S20 4 20 9L17 7 15 10 12 7 9 10 7 7ZM5 11 8 13 10 11 12 13 14 11 16 13 19 11C18 14 15 15 12 15S6 14 5 11Z',
  ],
  volatile: [
    '#ff5fa2',
    'M12 8 13.6 10.6 16 12 13.6 13.4 12 16 10.4 13.4 8 12 10.4 10.6ZM12 5V2M12 22V19M5 12H2M22 12H19M6 6 4 4M20 20 18 18M18 6 20 4M4 20 6 18',
  ],
  wildfire: [
    '#ff8237',
    'M12 22C5 22 4 15 8 11 8 13 9 14 10 14 9 9 11 5 14 2 14 7 19 9 19 15 19 20 16 22 12 22ZM12 22C9 20 10 17 12 15 14 17 15 20 12 22',
  ],
  leech: ['#ff4b5c', 'M12 21C2 14 2 9 5 6 8 3 11 5 12 8 13 5 16 3 19 6 22 9 22 14 12 21ZM12 11V17M9 14H15'],
  bounty: ['#ffd23f', 'M3 18 2 7 8 11 12 4 16 11 22 7 21 18ZM4 21H20M12 13V15'],
  shatter: ['#dfe7ff', 'M12 2 20 5V12Q20 19 12 22 4 19 4 12V5ZM13 2 10 8 14 11 9 15 12 22'],
  encore: ['#a9a3ff', 'M4 2H15V13H4ZM9 17V22H20V11H18M7.5 9.5 11.5 5.5M8 5.5H11.5V9'],
  trail: [
    '#7dffc9',
    'M14 6A3 3 0 1 0 14.1 6ZM2 20C6 20 6 15 10 15S13 19 17 18 20 13 22 14M2 9H7M4 12.5H8M3 5.5H6',
  ],
  billiards: [
    '#ff8fc4',
    'M8.5 18A3.5 3.5 0 1 1 1.5 18A3.5 3.5 0 1 1 8.5 18ZM8 14 11 11M14.5 9A2.5 2.5 0 1 1 9.5 9A2.5 2.5 0 1 1 14.5 9ZM20 6A2.5 2.5 0 1 1 15 6A2.5 2.5 0 1 1 20 6ZM19 13A2.5 2.5 0 1 1 14 13A2.5 2.5 0 1 1 19 13ZM12 3V1M21 2 22 1M22 14 23 15',
  ],
  giant: [
    '#ffb066',
    'M12 2A2.6 2.6 0 1 0 12.1 2ZM6 9H18V15H16V22H13V17H11V22H8V15H6ZM2 22V19M1 20.5H3M22 22V19M21 20.5H23',
  ],
  blackHole: [
    '#c79bff',
    'M12 9A3 3 0 1 0 12.1 9ZM12 5.5C17 4.5 20 8 19 12M18.5 12C19.5 17 16 20 12 19M12 18.5C7 19.5 4 16 5 12M5.5 12C4.5 7 8 4 12 5M20 4 18 6M20 20 18 18M4 20 6 18M4 4 6 6',
  ],
  wildCard: [
    '#ff7ae0',
    'M5 3 14 1 18 19 9 21ZM14 5 20 7 17 14M9.5 8C9.5 6 13 5.5 13 8 13 9.8 11.5 10 11.8 12M12.3 15V15.3',
  ],
}

export const cardColor = (id: CardId) => drawings[id][0]
export const cardPath = (id: CardId) => drawings[id][1]
export const cardGlyph = (id: CardId) =>
  `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${cardPath(id)}"/></svg>`
