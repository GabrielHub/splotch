import type { Actor, Attack, Element, Reagent, Role } from './model.ts'

// `glance` is the share of a plain hit that gets through plating.
export const horde = {
  easy: {
    pack: 0.74,
    hp: 0.82,
    glance: 0.7,
    speed: 0.79,
    windup: 1.43,
    spawn: 1.24,
    recovery: 0.39,
    damage: 0.62,
    charge: 0.15,
  },
  normal: {
    pack: 0.91,
    hp: 0.96,
    glance: 0.4,
    speed: 0.94,
    windup: 1.12,
    spawn: 1.08,
    recovery: 0.16,
    damage: 0.84,
    charge: 0.48,
  },
  hard: {
    pack: 1.11,
    hp: 1.1,
    glance: 0.4,
    speed: 1.1,
    windup: 0.9,
    spawn: 0.9,
    recovery: 0,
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
  boss: {
    name: 'Monolith',
    role: 'warrior',
    hp: 300,
    hpPerWave: 30,
    hpPerAlly: 0.7,
    scale: 1.8,
    knockback: 0.2,
    speed: 3.75,
    engage: 4,
    reach: 9,
    windup: 1,
    damage: 11,
    recovery: 1.15,
    attack: 'light',
    queue: ['b', 'b', 'b', 'y'],
    palette: ['b', 'a', 'x', 'y'],
    armor: 90,
    crackStun: 0.9,
    rearm: 9,
    heavy: { reach: 4.8, damage: 30 },
    summon: { delay: 0.58, damage: 19, damagePerWave: 0.8 },
    chainStun: 0.1,
    pull: 22,
    ring: { count: 12, enragedCount: 16, speed: 9, splash: 1.1, life: 2.4, radius: 0.27 },
    overprint: {
      name: 'Overprint',
      queue: ['x', 'b', 'y', 'a'],
      palette: ['y', 'x', 'a', 'b'],
      heavyQueue: ['y', 'a'],
      fewerShots: 4,
      speed: 12,
      secondRing: { speed: 6.5, splash: 1, life: 3, radius: 0.23 },
    },
  },
} as const satisfies Record<string, EnemyStats & Record<string, unknown>>

export type EnemyKind = keyof typeof enemies
const stats: Record<EnemyKind, EnemyStats> = enemies

export const affinity = (kind: EnemyKind) => stats[kind].affinity

export const isOverprint = (wave: number) => wave % 6 === 0

export function enemyHp(kind: EnemyKind, wave: number, players: number) {
  const { boss } = enemies
  return Math.round(
    kind === 'boss'
      ? (boss.hp + wave * boss.hpPerWave) * (1 + boss.hpPerAlly * (players - 1))
      : enemies[kind].hp * (1 + 0.055 * (wave - 1)),
  )
}

// Plating keeps pace with the body it protects.
export function enemyArmor(kind: EnemyKind, wave: number, players: number) {
  const { armor, hp } = stats[kind]
  return armor ? Math.round((armor * enemyHp(kind, wave, players)) / hp) : 0
}

// The warning and the cast must agree even if the boss crosses half health mid-windup.
export function bossVolley(wave: number, a: Actor) {
  const { ring, overprint } = enemies.boss
  const double = isOverprint(wave)
  const count = (a.hp < a.maxHp / 2 ? ring.enragedCount : ring.count) - (double ? overprint.fewerShots : 0)
  return {
    count,
    speed: double ? overprint.speed : ring.speed,
    second: double ? overprint.secondRing : undefined,
  }
}
