// The drawing and ink of each draft card. The rules and words are in
// src/systems/cards.ts.
import type { Reagent } from './model'
import { elementPaths, rune } from './icons'
import { RECIPES } from './recipes'
import { CARDS, type CardId } from './systems/cards'

// A Surge borrows its element's rune. Every other card needs a drawing here.
type SurgeId = Extract<CardId, `surge${string}`>
type Drawn = Exclude<CardId, SurgeId>
const drawings: Record<Drawn, readonly [color: string, path: string]> = {
  volatile: [
    '#ff5fa2',
    'M12 8 13.6 10.6 16 12 13.6 13.4 12 16 10.4 13.4 8 12 10.4 10.6ZM12 5V2M12 22V19M5 12H2M22 12H19M6 6 4 4M20 20 18 18M18 6 20 4M4 20 6 18',
  ],
  glass: [
    '#8fe7ff',
    'M2 15 15 6 19 11 6 20ZM15 6 21 3 22 8 19 11M9 10 11 13 9 14 12 17M5 20A3 3 0 0 0 11 20',
  ],
  leech: ['#ff4b5c', 'M12 21C2 14 2 9 5 6 8 3 11 5 12 8 13 5 16 3 19 6 22 9 22 14 12 21ZM12 11V17M9 14H15'],
  conductor: [
    '#ffe14a',
    'M12 1 7 10H12L10 16 17 7H12L14 1ZM2 19Q5 16 8 19T14 19T22 19M2 23Q5 20 8 23T14 23T22 23',
  ],
  wildfire: [
    '#ff8237',
    'M12 22C5 22 4 15 8 11 8 13 9 14 10 14 9 9 11 5 14 2 14 7 19 9 19 15 19 20 16 22 12 22ZM12 22C9 20 10 17 12 15 14 17 15 20 12 22',
  ],
  crackshot: ['#dfe7ff', 'M12 2 20 5V12Q20 19 12 22 4 19 4 12V5ZM13 2 10 8 14 11 9 15 12 22'],
  bounty: ['#ffd23f', 'M3 18 2 7 8 11 12 4 16 11 22 7 21 18ZM4 21H20M12 13V15'],
  tithe: ['#c79bff', 'M12 3V21M7 21H17M4 6H20M4 6 1 14H7ZM20 6 17 11H23Z'],
  heavy: ['#a9a3ff', 'M12 2C16 8 19 11 19 15A7 7 0 0 1 5 15C5 11 8 8 12 2ZM12 11V18M9 15 12 18 15 15'],
  feather: ['#7dffc9', 'M3 21 14 10M6 18C5 9 12 3 21 3 21 12 15 19 6 18ZM10 14H15M13 11V7'],
  breakShot: [
    '#ff8fc4',
    'M8.5 18A3.5 3.5 0 1 1 1.5 18A3.5 3.5 0 1 1 8.5 18ZM8 14 11 11M14.5 9A2.5 2.5 0 1 1 9.5 9A2.5 2.5 0 1 1 14.5 9ZM20 6A2.5 2.5 0 1 1 15 6A2.5 2.5 0 1 1 20 6ZM19 13A2.5 2.5 0 1 1 14 13A2.5 2.5 0 1 1 19 13ZM12 3V1M21 2 22 1M22 14 23 15',
  ],
}

function art(id: CardId) {
  if (id in drawings) return drawings[id as Drawn]
  const element: Reagent = CARDS[id as SurgeId].mods.surge!
  return [RECIPES[rune[element]].color, elementPaths[rune[element]]] as const
}
export const cardColor = (id: CardId) => art(id)[0]
export const cardGlyph = (id: CardId) =>
  `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${art(id)[1]}"/></svg>`
