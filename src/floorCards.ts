import type { BossKind } from './enemies'
import type { Game } from './model'
import { placeAfter, placeOf, type Place } from './systems/tower'

// A report on arrival, which says what the place does to a spell, and a reply midway up each floor. Each seal is
// printed on both the chapter illustration and the actual stone court.
export const floorCards = {
  Floodgate: {
    name: 'Floodgate',
    color: '#54dafa',
    seal: 'M3 16V4H7V16M17 16V4H21V16M7 7H17M10 10V14M14 10V14M2 20Q5 17 8 20T14 20T20 20',
    voice: 'Rook',
    line: 'It’s flooded up here. Water spreads wide and fires die fast.',
    reply: 'Jinx · Two more waves before the boss!',
  },
  Spillway: {
    name: 'Spillway',
    color: '#ba96ff',
    seal: 'M2 8Q10 7 11 2Q15 7 22 8L16 10Q12 11 12 15Q11 10 2 8ZM2 14Q5 11 8 14T14 14T22 14M2 20Q5 17 8 20T14 20T22 20',
    voice: 'Jinx',
    line: 'Freezing! Your Water turns to ice and stops them cold.',
    reply: 'Rook · Break their armor with a reaction.',
  },
  Glasshouse: {
    name: 'Glasshouse',
    color: '#8ce890',
    seal: 'M12 21V12M12 15Q4 15 2 7Q10 7 12 15Q20 15 22 7Q14 7 12 15ZM12 11Q7 6 12 2Q17 6 12 11ZM6 21L12 18L18 21',
    voice: 'Rook',
    line: 'Everything grows here. Growth spreads and drags at them.',
    reply: 'Jinx · Save some cover for the boss!',
  },
  'Drowned Quarter': {
    name: 'Drowned Quarter',
    color: '#3fd8c4',
    seal: 'M2 12Q8 4 16 11L22 6V18L16 13Q8 20 2 12ZM7 11V12M12 9Q14 12 12 15M4 3Q6 1 8 3T12 3M14 22Q16 20 18 22',
    voice: 'Rook',
    line: 'We’re underwater? Knock them up and they float.',
    reply: 'Jinx · The fish are flying. I’m not asking.',
  },
  'Skittle Alley': {
    name: 'Skittle Alley',
    color: '#ff8fc4',
    seal: 'M4 21Q2 15 5 11Q4 7 6 5Q8 7 7 11Q10 15 8 21ZM5 11H7M16 21A5 5 0 1 1 16.1 21M14 14V15M17 13V14M17 16V17',
    voice: 'Jinx',
    line: 'Waxed boards! Shove them and they slide into each other.',
    reply: 'Rook · Somebody keeps setting these back up.',
  },
  Bindery: {
    name: 'Bindery',
    color: '#e8b27d',
    seal: 'M11 3H3V11H11ZM21 3H13V11H21ZM11 13H3V21H11ZM21 13H13V21H21ZM7 7V17M17 7V17M7 7H17M7 17H17',
    voice: 'Jinx',
    line: 'These pages aren’t sewn in! Knock them into the gaps.',
    reply: 'Rook · When it shakes, pick a side.',
  },
  'Type Foundry': {
    name: 'Type Foundry',
    color: '#ff9853',
    seal: 'M3 21V8H16V21ZM3 8L8 3H21L16 8M21 3V16L16 21M6 18L9.5 11L13 18M7.5 15.5H11.5',
    voice: 'Jinx',
    line: 'Hot floor! Fire keeps burning and Water boils off into mist.',
    reply: 'Rook · It melts down whatever it can’t use.',
  },
  'Choir Loft': {
    name: 'Choir Loft',
    color: '#8f9bff',
    seal: 'M3 17Q3 5 12 5T21 17H18Q18 8 12 8T6 17ZM12 13A2.4 2.4 0 1 1 11.9 13M8 21H16',
    voice: 'Rook',
    line: 'Too quiet. A big blast echoes here and hits a second time.',
    reply: 'Jinx · You’re going quiet, Rook. Watch the floor.',
  },
  'High Court': {
    name: 'High Court',
    color: '#ffc27a',
    seal: 'M12 3V20M7 21H17M4 7Q12 3 20 7M4 7L1.5 14H6.5ZM20 7L17.5 14H22.5ZM1.5 14Q4 18 6.5 14M17.5 14Q20 18 22.5 14',
    voice: 'Jinx',
    line: 'We’re in the clouds! The wind carries every pool and fire with it.',
    reply: 'Rook · Somebody up here is keeping score.',
  },
  'Counting House': {
    name: 'Counting House',
    color: '#ffc861',
    seal: 'M4 8A8 3 0 1 1 4 8.1M4 8V12A8 3 0 0 0 20 12V8M4 12V16A8 3 0 0 0 20 16V12M10 8H14',
    voice: 'Jinx',
    line: 'My ink is nearly gone! Hit something and pick up what falls out.',
    reply: 'Rook · Somebody was saving all of this for something.',
  },
  'Color Kitchen': {
    name: 'Color Kitchen',
    color: '#5fe3c0',
    seal: 'M3 10H21Q21 20 12 20T3 10ZM9 23H15M12 3Q15 6.5 12 8Q9 6.5 12 3M6 14Q9 12 12 14T18 14',
    voice: 'Jinx',
    line: 'Nothing dries in here! Mark one and the color stays till you mix it.',
    reply: 'Rook · A slime shrugs off its own color. Use another.',
  },
  'Crown Press': {
    name: 'Crown Press',
    color: '#ffdc45',
    seal: 'M4 16L2 5L8 10L12 3L16 10L22 5L20 16ZM5 20H19M12 11V13',
    voice: 'Rook',
    line: 'Last floor, and a storm. Every Spark calls down a second bolt.',
    reply: '',
  },
  // The top floor changes under them from here, so these are shouted.
  'Loose Leaf': {
    name: 'Loose Leaf',
    color: '#ff7d6b',
    seal: 'M6 2H15L20 7V22H6ZM15 2V7H20M9 12H16M9 16H13',
    voice: 'Jinx',
    line: 'It’s tipping the page! Jump, and knock them off the edge.',
    reply: '',
  },
  'High Water': {
    name: 'High Water',
    color: '#39b7ff',
    seal: 'M2 15Q3 4 13 4Q20 4 21 10Q17 7 14 10T17 15Q20 15 22 13M2 20Q5 17 8 20T14 20T22 19',
    voice: 'Rook',
    line: 'Those are our roofs. Get behind a house when the wave comes!',
    reply: '',
  },
  'Clean Sheet': {
    name: 'Clean Sheet',
    color: '#ffb3cf',
    seal: 'M3 15L13 4L21 11L12 21H8ZM8 9.6L16.4 16.4M12 21H21',
    voice: 'Jinx',
    line: 'I’m fading! Get some ink on the ground and stand in it.',
    reply: '',
  },
  'Final Proof': {
    name: 'Final Proof',
    color: '#ffd84a',
    seal: 'M12 2V8M12 16V22M2 12H8M16 12H22M12 8A4 4 0 1 1 11.9 8M5 5L7 7M19 5L17 7M5 19L7 17M19 19L17 17',
    voice: 'Rook',
    line: '',
    reply: '',
  },
  'Lamp House': {
    name: 'Lamp House',
    color: '#ffc26b',
    seal: 'M8 21H16M12 21V17M6 13H18L16 17H8ZM12 13Q7 10 10 6Q11 8 12 3Q17 8 14 10Q14 12 12 13M3 8L5 9M21 8L19 9M4 3L6 5M20 3L18 5',
    voice: 'Jinx',
    line: 'I can’t see! Fire and Spark light the lamps. Light hurts them.',
    reply: 'Rook · Keep one burning. They only like it dark.',
  },
} as const satisfies Record<Place, { name: Place } & Record<string, string>>
// The card of the stage a run is on, and of the one it is moving to.
export const chapter = (game: Game) => floorCards[placeOf(game)!]
export const upcoming = (game: Game) => floorCards[placeAfter(game)!]
export const cardOf = (place: Place | undefined) => place && floorCards[place]

// The colour of each boss's life bar.
export const guardians: Record<BossKind, string> = {
  monolith: '#ff553c',
  undertow: '#4d8dff',
  hellbox: '#ffa04a',
  maker: '#ffd84a',
  hush: '#aab2ff',
  gutter: '#43e0c8',
  lampblack: '#ffc26b',
  kingpin: '#ff4d5e',
  dollop: '#c77dff',
  thicket: '#7be986',
  verdict: '#ffc27a',
  bellows: '#ff9cc0',
  piggy: '#ff9fb2',
}
