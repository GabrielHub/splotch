// The modifiers of a Horde run. After each boss below the top floor two chests
// offer one each, and the team may keep one for the rest of the run. A card is
// a row here: what it says and how it changes `Mods`. The shared systems read
// `mods(game)` and never ask for a card by name.
//
// Every card adds a rule and a price that is a rule too. A card that only
// makes a number bigger does not belong here.
import type { Game } from '../model.ts'
import { DASH_COOLDOWN, MARK_SECONDS } from './rules.ts'
import { shuffled } from './tower.ts'

// Every effect a card can have, at its value without any.
const PLAIN = {
  // A detonation spreads to the marks around it, and how long a mark lasts.
  cascade: false,
  mark: MARK_SECONDS,
  // Health a detonation returns, and the share of the heal between waves that stays.
  leech: 0,
  rest: 1,
  // Burning monsters burst, and every fallen one leaves a fire.
  wildfire: false,
  // Each wave brings an elite. Felling it heals the team.
  bounty: false,
  // Fire the team leaves never dies down, and spares nobody.
  everburn: false,
  // Water sets as ice wherever it lands.
  ice: false,
  // A Spark leaves the floor live for a while, for both sides.
  sparks: false,
  // Growth bites whoever stands nearest.
  bite: false,
  // Broken plating flies at the plating around it. Plating is a share of health.
  shards: false,
  plating: 0,
  // A heavy cast fires again by itself, and how fast one charges.
  encore: false,
  heavyCharge: 1,
  // A dash paints the floor with the loaded color. Seconds between dashes.
  trail: false,
  dash: DASH_COOLDOWN,
  // Struck monsters slide and bowl others over. How far a monster's hit throws.
  slide: false,
  shove: 1,
  // The size of the team and of everything it casts.
  giant: 1,
  // Heavy casts drag bodies in instead of throwing them out.
  hole: false,
  // Every fourth cast loads itself.
  wild: false,
}
export type Mods = Readonly<typeof PLAIN>

type Card = { name: string; boon: string; cost: string; mods: Partial<Mods> }

// The wire sends a card as its place in this table, so append new ones.
export const CARDS = {
  everburn: {
    name: 'Everburning',
    boon: 'Your fire never goes out.',
    cost: 'It burns you too.',
    mods: { everburn: true },
  },
  coldSnap: {
    name: 'Cold Snap',
    boon: 'Your Water freezes the floor and dry enemies.',
    cost: 'You slip on it too.',
    mods: { ice: true },
  },
  liveWire: {
    name: 'Live Wire',
    boon: 'Your Sparks leave the floor electrified.',
    cost: 'It shocks you too.',
    mods: { sparks: true },
  },
  manEaters: {
    name: 'Man-Eaters',
    boon: 'Your Growth bites whoever is closest.',
    cost: 'That can be you.',
    mods: { bite: true },
  },
  volatile: {
    name: 'Volatile Ink',
    boon: 'Detonations spread to marked enemies.',
    cost: 'Marks fade faster.',
    mods: { cascade: true, mark: 1.5 },
  },
  wildfire: {
    name: 'Wildfire',
    boon: 'Burning enemies burst when they fall.',
    cost: 'The fallen leave fire that burns you.',
    mods: { wildfire: true },
  },
  leech: {
    name: 'Leech',
    boon: 'Detonations heal you.',
    cost: 'No healing between waves.',
    mods: { leech: 6, rest: 0 },
  },
  bounty: {
    name: 'Bounty',
    boon: 'Felling an elite heals the whole team.',
    cost: 'Every wave brings an armored elite.',
    mods: { bounty: true },
  },
  shatter: {
    name: 'Shatter',
    boon: 'Broken armor flies off and breaks more armor.',
    cost: 'Every enemy wears armor.',
    mods: { shards: true, plating: 0.15 },
  },
  encore: {
    name: 'Second Printing',
    boon: 'Every heavy spell fires twice.',
    cost: 'Heavy spells charge slower.',
    mods: { encore: true, heavyCharge: 0.7 },
  },
  trail: {
    name: 'Paint Trail',
    boon: 'Dashing paints the floor with your loaded color.',
    cost: 'You dash less often.',
    mods: { trail: true, dash: 2.2 },
  },
  billiards: {
    name: 'Billiards',
    boon: 'Enemies you hit slide and bowl others over.',
    cost: 'Hits throw you twice as far.',
    mods: { slide: true, shove: 2 },
  },
  giant: {
    name: 'Giant',
    boon: 'You and your spells are huge.',
    cost: 'You are slow and easy to hit.',
    mods: { giant: 1.45 },
  },
  blackHole: {
    name: 'Black Hole',
    boon: 'Heavy spells drag everyone in.',
    cost: 'That means you too.',
    mods: { hole: true },
  },
  wildCard: {
    name: 'Wild Card',
    boon: 'Every fourth spell loads a random four-color mix.',
    cost: 'You have to cast it.',
    mods: { wild: true },
  },
} as const satisfies Record<string, Card>
export type CardId = keyof typeof CARDS
// What a 'draft' event carries when the lever won.
export const NO_CARD = 255
export const CARD_IDS = Object.keys(CARDS) as CardId[]

// A floor's two cards depend only on the run's seed. The whole deck is dealt
// once, so a card turned down never comes back.
export function offerFor(runSeed: number, floor: number): [CardId, CardId] {
  const deck = shuffled(runSeed ^ 0x3c6ef372, 0, CARD_IDS)
  const hands = Math.floor(deck.length / 2)
  const first = 2 * (Math.min(hands, Math.max(1, floor)) - 1)
  return [deck[first], deck[first + 1]]
}

// Cards are replaced as a list, never edited in place, so the list is the key.
const derived = new WeakMap<readonly CardId[], Mods>()
export function mods(game: Pick<Game, 'mode' | 'cards'>): Mods {
  const { cards } = game
  if (!cards.length || game.mode !== 'horde') return PLAIN
  let m = derived.get(cards)
  if (!m) {
    m = Object.assign({ ...PLAIN }, ...cards.map((id) => CARDS[id].mods)) as Mods
    derived.set(cards, m)
  }
  return m
}
