// The card draft. After each boss below the top floor the team picks one of
// two cards that bend the rules for the rest of the run. A card is a row
// here: what it says and how it changes `Mods`. The shared systems read
// `mods(game)` and never ask for a card by name.
import type { Actor, Game, Input, Reagent } from '../model.ts'
import { DASH_COOLDOWN, MARK_SECONDS, rand } from './rules.ts'
import { FLOORS, floorOf, shuffled } from './tower.ts'

// Every effect a card can have, at its value without any.
const PLAIN = {
  // Team damage to monsters, and the team's maximum health.
  power: 1,
  health: 1,
  // What a light cast keeps of its damage, and how fast a heavy one charges.
  light: 1,
  heavyCharge: 1,
  // Seconds between dashes, and the knockback a monster's hit deals.
  dash: DASH_COOLDOWN,
  shove: 1,
  // The knockback the team deals to monsters, and the damage monsters deal back.
  drive: 1,
  harm: 1,
  // Seconds an elemental mark lasts, and whether a detonation spreads to others.
  mark: MARK_SECONDS,
  cascade: false,
  // Health a detonation returns, and the share of the heal between waves that stays.
  leech: 0,
  rest: 1,
  // Extra targets for a Spark chain, and whether the team's own Storm water bites.
  arcs: 0,
  live: false,
  // Burning monsters burst, and every fallen one leaves a fire.
  wildfire: false,
  // How long a crack stays open, and plating added as a share of health.
  exposed: 1,
  plating: 0,
  // Whether each wave brings an elite.
  bounty: false,
  // Boss health and the size of ordinary waves.
  bossHp: 1,
  pack: 1,
  // The element that runs hot. The one that beats it runs cold.
  surge: undefined as Reagent | undefined,
}
export type Mods = Readonly<typeof PLAIN>

type Card = { name: string; boon: string; cost: string; mods: Partial<Mods> }
const surge = (element: Reagent, name: string, counter: string): Card => ({
  name: name + ' Surge',
  boon: name + ' hits 40% harder.',
  cost: counter + ' hits 40% softer.',
  mods: { surge: element },
})

// The wire sends a card as its place in this table, so append new ones.
export const CARDS = {
  volatile: {
    name: 'Volatile Ink',
    boon: 'Detonations spread to marked enemies nearby.',
    cost: 'Marks fade faster.',
    mods: { cascade: true, mark: 1.5 },
  },
  glass: {
    name: 'Glass Cannon',
    boon: 'Deal 50% more damage.',
    cost: 'Have 40% less health.',
    mods: { power: 1.5, health: 0.6 },
  },
  leech: {
    name: 'Leech',
    boon: 'Detonations heal you.',
    cost: 'No healing between waves.',
    mods: { leech: 6, rest: 0 },
  },
  conductor: {
    name: 'Conductor',
    boon: 'Spark chains to one more target.',
    cost: 'Electrified Water hurts you too.',
    mods: { arcs: 1, live: true },
  },
  wildfire: {
    name: 'Wildfire',
    boon: 'Burning enemies burst when they fall.',
    cost: 'Fallen enemies leave fire that burns you.',
    mods: { wildfire: true },
  },
  crackshot: {
    name: 'Crack Shot',
    boon: 'Cracked enemies stay exposed twice as long.',
    cost: 'Every enemy has more armor.',
    mods: { exposed: 2, plating: 0.15 },
  },
  bounty: {
    name: 'Bounty',
    boon: 'Felling an elite heals the whole team.',
    cost: 'Every wave brings an armored elite.',
    mods: { bounty: true },
  },
  tithe: {
    name: 'Tithe',
    boon: 'Bosses have 30% less health.',
    cost: 'Other waves are 30% larger.',
    mods: { bossHp: 0.7, pack: 1.3 },
  },
  heavy: {
    name: 'Heavy Ink',
    boon: 'Heavy casts charge 60% faster.',
    cost: 'Light casts hit 30% softer.',
    mods: { heavyCharge: 1.6, light: 0.7 },
  },
  feather: {
    name: 'Featherweight',
    boon: 'Dash recharges twice as fast.',
    cost: 'Enemy hits knock you twice as far.',
    mods: { dash: DASH_COOLDOWN / 2, shove: 2 },
  },
  surgeWater: surge('water', 'Water', 'Spark'),
  surgeFire: surge('fire', 'Fire', 'Water'),
  surgeSpark: surge('spark', 'Spark', 'Growth'),
  surgeGrowth: surge('growth', 'Growth', 'Fire'),
  breakShot: {
    name: 'Break Shot',
    boon: 'Your hits throw enemies much farther.',
    cost: 'Enemy hits hurt 15% more.',
    mods: { drive: 1.7, harm: 1.15 },
  },
} as const satisfies Record<string, Card>
export type CardId = keyof typeof CARDS
export const CARD_IDS = Object.keys(CARDS) as CardId[]
export const SURGE = { boost: 1.4, drain: 0.6 }

// What a draft shows and how the team stands. `votes` holds 0 or 1 by player.
export type Draft = { offer: readonly [CardId, CardId]; votes: Record<string, number> }

// A floor's two cards depend only on the run's seed. The whole deck is dealt
// once, so a card turned down never comes back. A run meets one Surge.
export function offerFor(runSeed: number, floor: number): [CardId, CardId] {
  const surges = CARD_IDS.filter((id) => 'surge' in CARDS[id].mods)
  const [kept] = shuffled(runSeed ^ 0x3c6ef372, 1, surges)
  const deck = shuffled(
    runSeed ^ 0x3c6ef372,
    0,
    CARD_IDS.filter((id) => id === kept || !surges.includes(id)),
  )
  const first = 2 * (Math.min(FLOORS - 1, Math.max(1, floor)) - 1)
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

// `settle` ignores the casts still in hand as the boss falls. `linger` holds
// the screen once everyone has chosen, long enough to see it or switch.
// A tie holds longer, so the team can see it and break it.
export const DRAFT = { seconds: 15, settle: 0.8, linger: 0.7, tie: 2 }
// Water and Fire sit left and right on a pad and lead both keyboard layouts.
export const VOTE_KEYS = ['x', 'b'] as const

export function openDraft(game: Game) {
  game.phase = 'draft'
  game.timer = DRAFT.seconds
  game.draft = { offer: offerFor(game.runSeed, floorOf(game.wave)), votes: {} }
}

const lead = (votes: Record<string, number>, team: readonly Actor[]) => {
  let left = 0,
    right = 0
  for (const a of team)
    if (votes[a.id] === 0) left++
    else if (votes[a.id] === 1) right++
  return left === right ? undefined : left > right ? 0 : 1
}

// Everyone has chosen and no card leads. The seed picks unless someone moves.
export function tied(votes: Record<string, number>, team: readonly Actor[]) {
  return team.some((a) => votes[a.id] !== undefined) && lead(votes, team) === undefined
}

// One tick of the vote. Returns the card once the team has settled on it.
export function vote(
  game: Game,
  humans: readonly Actor[],
  bots: readonly Actor[],
  inputs: Record<string, Input>,
  dt: number,
): CardId | undefined {
  const { offer, votes } = game.draft!
  game.timer = Math.max(0, game.timer - dt)
  if (DRAFT.seconds - game.timer >= DRAFT.settle) {
    for (const a of humans)
      for (const k of inputs[a.id]?.press ?? []) {
        const side = VOTE_KEYS.indexOf(k as (typeof VOTE_KEYS)[number])
        if (side >= 0) votes[a.id] = side
      }
    // Bots back whichever card the people lead with. Alone they take the left.
    const favorite = humans.length ? lead(votes, humans) : 0
    for (const a of bots)
      if (favorite === undefined) delete votes[a.id]
      else votes[a.id] = favorite
    if (humans.every((a) => votes[a.id] !== undefined))
      game.timer = Math.min(game.timer, tied(votes, [...humans, ...bots]) ? DRAFT.tie : DRAFT.linger)
  }
  if (game.timer > 0) return
  // A vote leaves with its player. A tie, or silence, goes to the seed.
  return offer[lead(votes, [...humans, ...bots]) ?? Math.floor(rand(game) * 2)]
}
