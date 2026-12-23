import type { BossKind, EnemyKind } from '../enemies.ts'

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

export const STAGES: readonly Stage[] = [
  {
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
  {
    boss: 'undertow',
    lead: 'drip',
    residents: [
      { kind: 'drip', weight: 4, from: 1 },
      { kind: 'pouncer', weight: 4, from: 1 },
      { kind: 'arcwing', weight: 3, from: 2 },
    ],
  },
  {
    boss: 'thicket',
    lead: 'grunt',
    residents: [
      { kind: 'grunt', weight: 3, from: 1 },
      { kind: 'sower', weight: 3, from: 1, fewer: 1 },
      { kind: 'arcwing', weight: 3, from: 1 },
      { kind: 'binder', weight: 2, from: 3, fewer: 1 },
    ],
  },
  {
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
  {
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
  {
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
  {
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
  {
    // Wicks and Spits carry a light around with them. Pouncers put one out.
    boss: 'hellbox',
    lead: 'wick',
    residents: [
      { kind: 'grunt', weight: 4, from: 1 },
      { kind: 'wick', weight: 3, from: 1, fewer: 1 },
      { kind: 'pouncer', weight: 3, from: 1 },
      { kind: 'gunner', weight: 2, from: 2, fewer: 1 },
      { kind: 'brute', weight: 2, from: 3, fewer: 1 },
    ],
  },
]

// The creature a wave introduces, if any. The lead already introduces itself.
export const debut = (stage: Stage, wave: number) =>
  stage.residents.findLast((r) => r.from === wave && r.kind !== stage.lead)?.kind
