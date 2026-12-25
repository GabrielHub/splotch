import { RECIPES, type Element } from './recipes'
import type { Reagent } from './model'

const paths = {
  play: 'M5 2 22 12 5 22Z',
  helmet: 'M3 10 5 5 9 3H15L19 5 21 10V17L17 21H7L3 17ZM3 10 8 12H16L21 10M7 15 9 17H15L17 15',
  visor: 'M2 7Q12 4 22 7L21 16 15 18 12 15 9 18 3 16ZM7 10 9 12M17 10 15 12',
  cape: 'M7 3 12 5 17 3 22 20 13 18 2 21ZM10 10 8 17M15 13 16 18',
  paint: 'M12 2C10 6 4 10 4 14A8 8 0 0 0 20 14C20 10 14 6 12 2ZM8 14Q8 17 11 18',
  brush: 'M9 14 18 3Q22 1 21 6L11 16ZM10 14C4 12 6 19 2 20Q12 23 11 15Z',
  finish: 'M3 3H21V21H3ZM3 9H21M3 15H21M9 3V21M15 3V21M4 4 8 8M10 10 14 14M16 16 20 20M16 4 20 8M4 16 8 20',
  charm: 'M12 2V6M12 6 15 11 21 12 16 16 17 22 12 19 7 22 8 16 3 12 9 11Z',
  shirt: 'M8 3 2 6 4 12 7 11 7 21 17 21 17 11 20 12 22 6 16 3Q12 10 8 3Z',
  book: 'M2 4Q8 3 12 6 16 3 22 4L22 19Q16 18 12 21 8 18 2 19ZM12 6V21',
  settings:
    'M10 2H14L15 5 18 6 21 6 23 10 20 12 21 15 22 17 19 21 16 19 14 20 13 23H10L9 20 6 19 4 21 1 17 3 14 3 11 1 9 3 5 6 6 9 5ZM16 12A4 4 0 1 0 8 12 4 4 0 1 0 16 12Z',
  sound: 'M3 9H7L12 4V20L7 15H3ZM16 8Q20 12 16 16M19 4Q26 12 19 20',
  mute: 'M3 9H7L12 4V20L7 15H3ZM16 9L22 15M16 15L22 9',
  screen: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15',
  right: 'M8 4 16 12 8 20',
  dash: 'M3 5 10 12 3 19M13 5 20 12 13 19',
  left: 'M16 4 8 12 16 20',
  back: 'M10 5 3 12 10 19M4 12H21',
  arrow: 'M3 12H21M14 5 21 12 14 19',
  bolt: 'M13 2 3 14H11L10 22 21 9H13Z',
  horde: 'M3 6 7 9 12 4 17 9 21 6 19 17 12 21 5 17ZM7 12L10 14M17 12L14 14',
  pvp: 'M3 2L8 4 20 17 17 20 4 8ZM14 20L20 14M19 19L22 22M3 22L6 19M4 14L10 20M5 17L9 13M7 19L11 15M14 8L17 4 22 2 20 7 16 11',
  friends:
    'M11 8A4 4 0 1 0 3 8 4 4 0 1 0 11 8M1 20C1 11 14 11 14 20ZM15 4A4 4 0 0 1 15 12M16 14Q22 14 22 20H18',
  target:
    'M21 12A9 9 0 1 0 3 12 9 9 0 0 0 21 12ZM15 12A3 3 0 1 0 9 12 3 3 0 0 0 15 12ZM12 1V6M12 18V23M1 12H6M18 12H23',
  lock: 'M5 11H19V21H5ZM8 11V7A4 4 0 0 1 16 7V11M12 15V17',
  pause: 'M7 4V20M17 4V20',
  copy: 'M9 9H21V21H9ZM15 6V3H3V15H6',
  check: 'M3 12 9 18 21 5',
  close: 'M4 4 20 20M20 4 4 20',
  film: 'M2 4H22V20H2ZM10 8.5V15.5L16 12Z',
}
export type Icon = keyof typeof paths
export const icon = (name: Icon) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" fill="${['play', 'bolt'].includes(name) ? 'currentColor' : 'none'}"><path d="${paths[name]}"/></svg>`

// The four element signs. Touch buttons, enemy affinity badges and the
// counter wheel all draw the same ones.
export const elementPaths: Record<Element, string> = {
  x: 'M12 1C11 6 4 10 4 15a8 8 0 0 0 16 0C20 10 13 6 12 1ZM8 14q0 4 4 5a4 4 0 0 1-4-5Z',
  b: 'M12 1c5 4 2 9 5 10 1-1 2-3 2-4 6 10-2 15-6 15 4-4 0-7-2-9 0 3-4 5-1 9C1 20 2 10 7 6q0 4 2 5C9 8 13 6 12 1Z',
  y: 'M11 1H21L14 10H20L6 24L10 14H4Z',
  a: 'M2 21Q5 17 5 14C4 2 16 6 22 1 21 15 17 21 8 18L6 22ZM7 17 18 6Q8 11 7 17Z',
}
export const rune: Record<Reagent, Element> = { water: 'x', fire: 'b', spark: 'y', growth: 'a' }
export const sigil = (e: Reagent) =>
  `<b class="ball sigil" style="--color:${RECIPES[rune[e]].color}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${elementPaths[rune[e]]}"/></svg></b>`
