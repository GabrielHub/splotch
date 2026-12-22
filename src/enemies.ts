import type { Actor, Attack, Element, Health, Reagent, Role } from './model.ts'
import { deal } from './systems/tower.ts'

// `glance` is the share of a plain hit that gets through plating.
export const horde = {
  easy: {
    pack: 0.74,
    hp: 0.77,
    glance: 0.7,
    speed: 0.79,
    windup: 1.43,
    spawn: 1.24,
    recovery: 0.49,
    damage: 0.62,
    charge: 0.15,
  },
  normal: {
    pack: 0.91,
    hp: 0.9,
    glance: 0.4,
    speed: 0.94,
    windup: 1.12,
    spawn: 1.08,
    recovery: 0.26,
    damage: 0.84,
    charge: 0.48,
  },
  hard: {
    pack: 1.11,
    hp: 1.03,
    glance: 0.4,
    speed: 1.1,
    windup: 0.9,
    spawn: 0.9,
    recovery: 0.1,
    damage: 1.12,
    charge: 0.83,
  },
}

// Biters have a body and health, but no fighter role or spell loadout.
export const roach = {
  hp: 1,
  scale: 0.084,
  knockback: 1,
  arc: 0.68,
  rushSpeed: 10.6,
  rushTime: 0.94,
  speed: 4.6,
  speedVariation: 0.8,
  reach: 0.95,
  damage: 0.014,
  hitsPerSecond: 5,
}
export const brood = {
  sizes: {
    easy: { width: 32, ranks: 16, delay: 6.8 },
    normal: { width: 48, ranks: 16, delay: 5.6 },
    hard: { width: 60, ranks: 16, delay: 4.9 },
  },
  windup: 1.13,
  recovery: 0.9,
  extraRanks: 4,
  rankInterval: 0.028,
  groupInterval: 0.135,
}

type EnemyStats = {
  name: string
  role: Role
  hp: number
  scale: number
  speed: number
  // The AI commits at this distance. Reach is the attack's actual range or radius.
  engage: number
  reach: number
  windup: number
  damage: number
  recovery: number
  knockback: number
  attack: Attack
  queue: readonly Element[]
  // Horde only. An affine body resists its own element and is weak to the
  // one that beats it. Armor turns plain hits until a reaction cracks it.
  affinity?: Reagent
  armor?: number
}

// What every floor guardian shares. Each boss entry adds its own patterns.
const guardian = {
  role: 'warrior',
  hp: 300,
  hpPerWave: 30,
  hpPerAlly: 0.7,
  scale: 2.5,
  knockback: 0.2,
  speed: 3.75,
  engage: 4,
  reach: 9,
  windup: 1,
  damage: 11,
  recovery: 1.15,
  attack: 'light',
  armor: 90,
  crackStun: 0.9,
  rearm: 9,
  heavy: { reach: 4.8, damage: 30 },
  summon: { delay: 0.58, damage: 19, damagePerWave: 0.8 },
  chainStun: 0.1,
  pull: 22,
  boss: true,
} as const

export const enemies = {
  grunt: {
    name: 'Smudge',
    role: 'warrior',
    hp: 34,
    tutorialHp: 32,
    scale: 0.85,
    knockback: 1,
    speed: 3.05,
    engage: 1.65,
    reach: 1.85,
    windup: 0.46,
    damage: 10,
    recovery: 1.04,
    attack: 'light',
    queue: [],
  },
  brute: {
    name: 'Blot',
    role: 'warrior',
    hp: 85,
    tutorialHp: 90,
    scale: 1.28,
    knockback: 0.65,
    speed: 2.4,
    engage: 2.65,
    reach: 3.3,
    windup: 0.79,
    damage: 22,
    recovery: 1.5,
    attack: 'heavy',
    queue: [],
    armor: 24,
  },
  gunner: {
    name: 'Spit',
    role: 'ranger',
    hp: 31,
    tutorialHp: 38,
    scale: 0.9,
    knockback: 1,
    speed: 3.2,
    engage: 12,
    reach: 12,
    windup: 0.6,
    damage: 10,
    recovery: 1.7,
    attack: 'light',
    queue: ['b'],
    affinity: 'fire',
    retreat: 6,
    backpedal: 0.55,
    strafe: 0.48,
    frequency: 1.8,
    shot: { offsets: [0], speed: 10, splash: 0.53, life: 2.3, radius: 0.19 },
  },
  pouncer: {
    name: 'Pouncer',
    role: 'warrior',
    hp: 41,
    tutorialHp: 60,
    scale: 1,
    knockback: 1,
    speed: 4.35,
    engage: 6.2,
    reach: 2.2,
    windup: 1.07,
    damage: 15,
    recovery: 1.5,
    attack: 'heavy',
    queue: ['x'],
    affinity: 'water',
    flight: 0.52,
    interruptedRecovery: 0.65,
  },
  arcwing: {
    name: 'Arcwing',
    role: 'ranger',
    hp: 26,
    scale: 0.89,
    knockback: 1,
    speed: 4.6,
    engage: 10,
    reach: 11,
    windup: 0.72,
    damage: 7,
    recovery: 1.95,
    attack: 'light',
    queue: ['y'],
    affinity: 'spark',
    retreat: 6,
    backpedal: 0.55,
    strafe: 0.84,
    shot: { offsets: [-0.27, 0, 0.27], speed: 11, splash: 0.55, life: 1, radius: 0.16 },
  },
  sower: {
    name: 'Sower',
    role: 'mage',
    hp: 49,
    scale: 1.06,
    knockback: 1,
    speed: 2.65,
    engage: 10,
    reach: 2.35,
    windup: 0.92,
    damage: 10,
    recovery: 2.6,
    attack: 'heavy',
    queue: ['a', 'a'],
    affinity: 'growth',
    retreat: 7,
    backpedal: 0.85,
    seed: { range: 8, radius: 0.28, flight: (range: number) => 0.6 + range / 22 },
  },
  monolith: {
    ...guardian,
    // The openers have no pylons or healing. Leave room for a second
    // pattern after a clean counter, with less extra health on later floors.
    hp: 550,
    hpPerWave: 20,
    name: 'Monolith',
    queue: ['b', 'b', 'b', 'y'],
    palette: ['b', 'a', 'x', 'y'],
    ring: { count: 12, enragedCount: 16, speed: 9, splash: 1.1, life: 2.4, radius: 0.27 },
    brood: true,
    opener: true,
  },
  overprint: {
    ...guardian,
    hp: 550,
    hpPerWave: 20,
    name: 'Overprint',
    queue: ['x', 'b', 'y', 'a'],
    palette: ['y', 'x', 'a', 'b'],
    heavyQueue: ['y', 'a'],
    // Every heavy carries Live vines and drags the team into it, so it lands lighter.
    heavy: { reach: 4.8, damage: 22 },
    // An offset second ring crosses the gaps in the first.
    ring: { count: 8, enragedCount: 12, speed: 12, splash: 1.1, life: 2.4, radius: 0.27 },
    secondRing: { speed: 6.5, splash: 1, life: 3, radius: 0.23 },
    opener: true,
  },
  wick: {
    name: 'Wick',
    role: 'warrior',
    hp: 20,
    scale: 0.74,
    knockback: 1,
    speed: 4.4,
    engage: 1.6,
    reach: 2.4,
    windup: 0.75,
    damage: 16,
    recovery: 1.2,
    attack: 'heavy',
    // The fuse leaves burning ground where the Wick stood.
    queue: ['b', 'b'],
    affinity: 'fire',
    interruptedRecovery: 0.6,
    // Set off by fire or a reaction, the blast belongs to the killer.
    burst: 30,
  },
  binder: {
    name: 'Binder',
    role: 'mage',
    hp: 44,
    scale: 1,
    knockback: 1,
    speed: 2.75,
    engage: 10,
    reach: 2,
    windup: 0.9,
    damage: 7,
    recovery: 2.4,
    attack: 'heavy',
    queue: ['a'],
    affinity: 'growth',
    retreat: 7,
    backpedal: 0.85,
    seed: { range: 8, radius: 0.24, flight: (range: number) => 0.6 + range / 22 },
    interruptedRecovery: 1.1,
    // Channel a heal into the most hurt packmate in range below `below` health.
    mend: { range: 9, below: 0.8, heal: 30 },
  },
  shellac: {
    name: 'Shellac',
    role: 'warrior',
    hp: 70,
    scale: 1.22,
    knockback: 0.5,
    speed: 2.1,
    engage: 2.2,
    reach: 2.8,
    windup: 0.85,
    damage: 24,
    recovery: 1.6,
    attack: 'heavy',
    queue: [],
    armor: 42,
    // Every other action may coat the nearest unplated packmates instead.
    lacquer: { range: 6, count: 2, armor: 14 },
  },
  // Three guardians, each with a gimmick in src/systems/bosses/<kind>.ts.
  kiln: {
    ...guardian,
    name: 'Kiln',
    speed: 3.2,
    affinity: 'fire',
    queue: ['b', 'b', 'b', 'a'],
    palette: ['b', 'b', 'b', 'b'],
    heavyQueue: ['b', 'b'],
    ring: { count: 9, enragedCount: 12, speed: 7.5, splash: 1.3, life: 2.6, radius: 0.3 },
  },
  dynamo: {
    ...guardian,
    name: 'Dynamo',
    affinity: 'spark',
    queue: ['y', 'y', 'y', 'y'],
    palette: ['y', 'x', 'y', 'y'],
    heavyQueue: ['x', 'y'],
    ring: { count: 14, enragedCount: 18, speed: 13, splash: 0.9, life: 1.9, radius: 0.22 },
  },
  thicket: {
    ...guardian,
    name: 'Thicket',
    speed: 2.7,
    affinity: 'growth',
    queue: ['a', 'a', 'a', 'a'],
    palette: ['a', 'a', 'x', 'a'],
    // A vine lash that roots, so it lands lighter than a plain heavy.
    heavyQueue: ['a', 'a'],
    heavy: { reach: 4.8, damage: 22 },
    ring: { count: 10, enragedCount: 14, speed: 8.5, splash: 1, life: 2.4, radius: 0.27 },
  },
  // Boss props: stationary bodies with no attack of their own. They share
  // their boss's affinity and never count toward a wave.
  pylon: {
    name: 'Pylon',
    role: 'warrior',
    hp: 100,
    scale: 1.15,
    knockback: 0,
    speed: 0,
    engage: 0,
    reach: 0,
    windup: 0,
    damage: 0,
    recovery: 0,
    attack: 'light',
    queue: [],
    affinity: 'spark',
    prop: true,
  },
  pod: {
    name: 'Pod',
    role: 'warrior',
    hp: 36,
    scale: 0.8,
    knockback: 0,
    speed: 0,
    engage: 0,
    reach: 0,
    windup: 0,
    damage: 0,
    recovery: 0,
    attack: 'light',
    queue: [],
    affinity: 'growth',
    prop: true,
  },
} as const satisfies Record<string, EnemyStats & Record<string, unknown>>

export type EnemyKind = keyof typeof enemies
export type BossKind = { [K in EnemyKind]: (typeof enemies)[K] extends { boss: true } ? K : never }[EnemyKind]
const stats: Record<EnemyKind, EnemyStats> = enemies

export const affinity = (kind: EnemyKind) => stats[kind].affinity

export const isBoss = (kind: string): kind is BossKind =>
  (enemies as Record<string, { boss?: boolean }>)[kind]?.boss === true
// Table order. Another boss is one more entry with `boss: true`.
export const BOSSES = (Object.keys(enemies) as EnemyKind[]).filter(isBoss)
export const enraged = (a: Actor) => isBoss(a.kind) && a[a.kind]?.fury === 1

// Which boss guards a floor depends only on the run's seed.
export const bossFor = (runSeed: number, floor: number): BossKind =>
  deal(runSeed, floor - 1, BOSSES, (kind) => 'opener' in enemies[kind])

export function enemyHp(kind: EnemyKind, wave: number, players: number) {
  if (!isBoss(kind)) return Math.round(enemies[kind].hp * (1 + 0.055 * (wave - 1)))
  const { hp, hpPerWave, hpPerAlly } = enemies[kind]
  return Math.round((hp + wave * hpPerWave) * (1 + hpPerAlly * (players - 1)))
}

// Plating keeps pace with the body it protects.
export function enemyArmor(kind: EnemyKind, wave: number, players: number) {
  const { armor, hp } = stats[kind]
  return armor ? Math.round((armor * enemyHp(kind, wave, players)) / hp) : 0
}

// Shellac coats the nearest bare packmates in reach. Kinds with plating of
// their own (Blot, Shellac, bosses) stay cracked once cracked, and a coat
// waits out an exposed window, so a crack always pays off. The warning and
// the cast run this same test, so they agree on who is coated however the
// pack moves. The result is reused.
const picks: Actor[] = []
const gaps: number[] = []
export function lacquerTargets(actors: readonly Actor[], a: Actor) {
  const { range, count } = enemies.shellac.lacquer
  picks.length = gaps.length = 0
  for (let i = 0; i < actors.length; i++) {
    const other = actors[i]
    if (
      other === a ||
      other.kind === 'player' ||
      other.prop ||
      other.hp <= 0 ||
      other.armor! > 0 ||
      other.exposed! > 0
    )
      continue
    if ('armor' in enemies[other.kind]) continue
    const d = Math.hypot(other.x - a.x, other.z - a.z)
    if (d > range) continue
    let j = picks.length
    while (j > 0 && gaps[j - 1] > d) j--
    picks.splice(j, 0, other)
    gaps.splice(j, 0, d)
    if (picks.length > count) picks.length = gaps.length = count
  }
  return picks
}

// The warning and the cast must agree even if the boss crosses half health mid-windup.
export function bossVolley(kind: BossKind, a: Health & Partial<Pick<Actor, BossKind>>) {
  const species = enemies[kind]
  const { ring } = species
  return {
    count: a[kind]?.fury || a.hp < a.maxHp / 2 ? ring.enragedCount : ring.count,
    ring,
    second: 'secondRing' in species ? species.secondRing : undefined,
  }
}
