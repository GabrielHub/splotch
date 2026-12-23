import type { BossKind, EnemyKind } from '../enemies.ts'
import type { Place } from './tower.ts'

// Who lives on each floor. The story behind the order is in docs/TOWER.md.
// Weights are relative. A kind joins the draw on wave `from` of its floor,
// and the wave that introduces it opens with one of them.
export type Resident = { kind: EnemyKind; weight: number; from: number; fewer?: number }
export type Stage = {
  boss: BossKind
  // The first creature through the gate on the floor's opening wave.
  lead: EnemyKind
  // The first of these has no cap, so it fills the court when nothing else may.
  residents: readonly Resident[]
  // Loose roaches that wander in with a wave, from this wave of the floor.
  strays?: { from: number; count: number }
}

export const STAGES: Readonly<Record<Place, Stage>> = {
  Floodgate: {
    boss: 'monolith',
    lead: 'grunt',
    residents: [
      { kind: 'grunt', weight: 5, from: 1 },
      { kind: 'pouncer', weight: 3, from: 1 },
      { kind: 'brute', weight: 2, from: 4, fewer: 1 },
    ],
    // A few of Monolith's brood get out ahead of it.
    strays: { from: 3, count: 14 },
  },
  Spillway: {
    boss: 'undertow',
    lead: 'drip',
    residents: [
      { kind: 'drip', weight: 4, from: 1 },
      { kind: 'pouncer', weight: 4, from: 1 },
      { kind: 'arcwing', weight: 3, from: 2 },
    ],
  },
  Glasshouse: {
    boss: 'thicket',
    lead: 'grunt',
    residents: [
      { kind: 'grunt', weight: 3, from: 1 },
      { kind: 'sower', weight: 3, from: 1, fewer: 1 },
      { kind: 'arcwing', weight: 3, from: 1 },
      { kind: 'binder', weight: 2, from: 3, fewer: 1 },
    ],
  },
  'Skittle Alley': {
    // Mostly small and close together, like something set up to be bowled at.
    boss: 'kingpin',
    lead: 'grunt',
    residents: [
      { kind: 'grunt', weight: 5, from: 1 },
      { kind: 'drip', weight: 3, from: 1, fewer: 1 },
      { kind: 'brute', weight: 2, from: 2, fewer: 1 },
      { kind: 'binder', weight: 2, from: 3, fewer: 1 },
      { kind: 'pouncer', weight: 2, from: 4 },
    ],
  },
  // Things that rush, throw and shove, since the floor has edges in the middle.
  Bindery: {
    boss: 'gutter',
    lead: 'pouncer',
    residents: [
      { kind: 'grunt', weight: 4, from: 1 },
      { kind: 'pouncer', weight: 3, from: 1 },
      { kind: 'gunner', weight: 3, from: 2, fewer: 1 },
      { kind: 'arcwing', weight: 2, from: 3 },
      { kind: 'binder', weight: 2, from: 4, fewer: 1 },
    ],
  },
  'Drowned Quarter': {
    boss: 'bellows',
    lead: 'drip',
    residents: [
      { kind: 'grunt', weight: 3, from: 1 },
      { kind: 'drip', weight: 3, from: 1, fewer: 1 },
      { kind: 'arcwing', weight: 3, from: 1 },
      { kind: 'binder', weight: 2, from: 2, fewer: 1 },
      { kind: 'gunner', weight: 2, from: 3, fewer: 1 },
      { kind: 'pouncer', weight: 2, from: 4 },
    ],
  },
  'Type Foundry': {
    boss: 'hellbox',
    lead: 'brute',
    residents: [
      { kind: 'pouncer', weight: 3, from: 1 },
      { kind: 'gunner', weight: 3, from: 1, fewer: 1 },
      { kind: 'brute', weight: 3, from: 1, fewer: 1 },
      { kind: 'wick', weight: 2, from: 2, fewer: 1 },
      { kind: 'shellac', weight: 2, from: 3, fewer: 1 },
    ],
  },
  'Choir Loft': {
    boss: 'hush',
    lead: 'arcwing',
    residents: [
      { kind: 'pouncer', weight: 3, from: 1 },
      { kind: 'arcwing', weight: 4, from: 1 },
      { kind: 'gunner', weight: 3, from: 2, fewer: 1 },
      { kind: 'binder', weight: 2, from: 3, fewer: 1 },
      { kind: 'shellac', weight: 2, from: 4, fewer: 1 },
    ],
  },
  'High Court': {
    // Nearly everything up here flies, or throws from a distance.
    boss: 'verdict',
    lead: 'arcwing',
    residents: [
      { kind: 'pouncer', weight: 3, from: 1 },
      { kind: 'arcwing', weight: 4, from: 1 },
      { kind: 'gunner', weight: 2, from: 1, fewer: 1 },
      { kind: 'wick', weight: 2, from: 2, fewer: 1 },
      { kind: 'shellac', weight: 2, from: 3, fewer: 1 },
    ],
  },
  'Color Kitchen': {
    // The colors come in a pair at a time, before the thing they are pieces of.
    boss: 'dollop',
    lead: 'tideslime',
    residents: [
      { kind: 'grunt', weight: 2, from: 1 },
      { kind: 'tideslime', weight: 3, from: 1 },
      { kind: 'emberslime', weight: 3, from: 1 },
      { kind: 'sparkslime', weight: 3, from: 2 },
      { kind: 'rootslime', weight: 3, from: 3 },
      { kind: 'brute', weight: 2, from: 4, fewer: 1 },
    ],
  },
  'Crown Press': {
    boss: 'maker',
    lead: 'misprint',
    residents: [
      { kind: 'drip', weight: 4, from: 1 },
      { kind: 'misprint', weight: 4, from: 1 },
      { kind: 'wick', weight: 1, from: 2, fewer: 1 },
      { kind: 'shellac', weight: 1, from: 3, fewer: 1 },
      { kind: 'binder', weight: 1, from: 4, fewer: 1 },
    ],
  },
  'Counting House': {
    // Big slow purses to work on, and thieves that make off with what falls out.
    boss: 'piggy',
    lead: 'magpie',
    residents: [
      { kind: 'grunt', weight: 4, from: 1 },
      { kind: 'magpie', weight: 3, from: 1, fewer: 1 },
      { kind: 'brute', weight: 3, from: 1, fewer: 1 },
      { kind: 'pouncer', weight: 2, from: 2 },
      { kind: 'drip', weight: 2, from: 3, fewer: 1 },
      { kind: 'shellac', weight: 2, from: 4, fewer: 1 },
    ],
  },
  'Lamp House': {
    // Wicks and Spits bring a light with them. Pouncers put one out.
    boss: 'lampblack',
    lead: 'moth',
    residents: [
      { kind: 'grunt', weight: 4, from: 1 },
      { kind: 'moth', weight: 3, from: 1 },
      { kind: 'wick', weight: 2, from: 2, fewer: 1 },
      { kind: 'pouncer', weight: 2, from: 2, fewer: 1 },
      { kind: 'brute', weight: 2, from: 3, fewer: 1 },
      { kind: 'gunner', weight: 2, from: 4, fewer: 1 },
    ],
  },
  // Each of these is one wave long, so everyone on it is there from the start.
  // Things that jump, fly and shoot along a ledge.
  'Loose Leaf': {
    boss: 'maker',
    lead: 'pouncer',
    residents: [
      { kind: 'misprint', weight: 4, from: 1 },
      { kind: 'grunt', weight: 4, from: 1 },
      { kind: 'arcwing', weight: 2, from: 1, fewer: 1 },
      { kind: 'gunner', weight: 1, from: 1, fewer: 1 },
    ],
  },
  // Things with the weight to stand up to a wave.
  'High Water': {
    boss: 'maker',
    lead: 'brute',
    residents: [
      { kind: 'grunt', weight: 4, from: 1 },
      { kind: 'drip', weight: 3, from: 1 },
      { kind: 'brute', weight: 2, from: 1, fewer: 1 },
      { kind: 'misprint', weight: 1, from: 1 },
      { kind: 'shellac', weight: 1, from: 1, fewer: 1 },
    ],
  },
  // Copies of the team, rubbing it out.
  'Clean Sheet': {
    boss: 'maker',
    lead: 'misprint',
    residents: [
      { kind: 'grunt', weight: 5, from: 1 },
      { kind: 'misprint', weight: 3, from: 1 },
      { kind: 'pouncer', weight: 2, from: 1 },
      { kind: 'wick', weight: 1, from: 1, fewer: 1 },
      { kind: 'binder', weight: 1, from: 1, fewer: 1 },
    ],
  },
  'Final Proof': {
    boss: 'maker',
    lead: 'misprint',
    residents: [{ kind: 'misprint', weight: 1, from: 1 }],
  },
}

// The creature a wave introduces, if any. The lead already introduces itself.
export const debut = (stage: Stage, wave: number) =>
  stage.residents.findLast((r) => r.from === wave && r.kind !== stage.lead)?.kind
