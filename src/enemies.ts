import type { Actor, Attack, Element, Health, Reagent, Role } from './model.ts'
import { bulk, grade } from './systems/tower.ts'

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
    pack: 0.97,
    hp: 0.9,
    glance: 0.4,
    speed: 1.02,
    windup: 0.97,
    spawn: 1,
    recovery: 0.18,
    damage: 0.95,
    charge: 0.48,
  },
  hard: {
    pack: 1.05,
    hp: 1,
    glance: 0.4,
    speed: 1.1,
    windup: 0.9,
    spawn: 0.9,
    recovery: 0.16,
    damage: 0.97,
    charge: 0.7,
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
  // Its own element does nothing to it at all, where others only shrug it off.
  immune?: boolean
  armor?: number
}

// What every stage boss shares. How it moves and strikes is its own module.
const guardian = {
  role: 'warrior',
  scale: 2.5,
  knockback: 0.2,
  hpPerAlly: 0.7,
  crackStun: 0.9,
  rearm: 9,
  chainStun: 0.1,
  pull: 22,
  speed: 3.75,
  engage: 4,
  reach: 9,
  windup: 1,
  damage: 11,
  recovery: 1.15,
  attack: 'light',
  queue: [],
  boss: true,
} as const

// A boss's stationary or steered body part. It has no attack of its own.
const prop = {
  role: 'warrior',
  knockback: 0,
  speed: 0,
  engage: 0,
  reach: 0,
  windup: 0,
  damage: 0,
  recovery: 0,
  attack: 'light',
  queue: [],
  prop: true,
} as const
// Small, soft and quick to die, but only to the right color. `hop` is the
// seconds from one hop to the next and the share of them spent off the ground.
const slime = {
  role: 'warrior',
  scale: 0.92,
  knockback: 0.9,
  speed: 2.6,
  engage: 1.7,
  reach: 2.1,
  windup: 0.66,
  damage: 9,
  recovery: 1.5,
  attack: 'light',
  immune: true,
  hop: { every: 0.8, air: 0.55 },
} as const
const glove = { ...prop, name: 'Hand', hp: 232, scale: 2.2, free: true } as const
// A sound Hush took. It has no affinity: it answers to its own color.
const note = { ...prop, name: 'Note', hp: 100, scale: 1.4, free: true } as const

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
    hp: 2000,
    armor: 250,
    name: 'Monolith',
    // Swarm practice keeps a plain duel beside the brood: volleys and a slam.
    queue: ['b', 'b', 'b', 'y'],
    palette: ['b', 'a', 'x', 'y'],
    heavy: { reach: 4.8, damage: 30 },
    summon: { delay: 0.58, damage: 21 },
    ring: { count: 12, enragedCount: 16, speed: 9, splash: 1.1, life: 2.4, radius: 0.27 },
    brood: true,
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
  // Rooted in the middle of its court. See systems/bosses/thicket.ts.
  thicket: { ...guardian, name: 'Thicket', hp: 2250, armor: 210, affinity: 'growth', free: true },
  // `free` bodies are placed by their boss's module, not by physics.
  undertow: { ...guardian, name: 'Undertow', hp: 2250, scale: 2.1, affinity: 'water', free: true },
  hellbox: { ...guardian, name: 'Hellbox', hp: 2100, free: true },
  maker: { ...guardian, name: 'Maker', hp: 1750, scale: 3.4, free: true },
  pod: { ...prop, name: 'Pod', hp: 56, scale: 0.8, affinity: 'growth' },
  // One stretch of Undertow. Only the last one in the line is soft.
  coil: { ...prop, name: 'Coil', hp: 215, scale: 1.75, affinity: 'water', free: true },
  tidehand: { ...glove, affinity: 'water' },
  emberhand: { ...glove, affinity: 'fire' },
  sparkhand: { ...glove, affinity: 'spark' },
  roothand: { ...glove, affinity: 'growth' },
  // It hovers at the head of the staff it writes. See systems/bosses/hush.ts.
  hush: { ...guardian, name: 'Hush', hp: 2000, free: true },
  tidenote: { ...note, note: 'water' },
  embernote: { ...note, note: 'fire' },
  sparknote: { ...note, note: 'spark' },
  rootnote: { ...note, note: 'growth' },
  drip: {
    name: 'Drip',
    role: 'warrior',
    hp: 62,
    scale: 1.3,
    knockback: 0.8,
    speed: 2.7,
    engage: 1.9,
    reach: 2.3,
    windup: 0.7,
    damage: 15,
    recovery: 1.4,
    attack: 'light',
    queue: [],
    // A plain finish splashes it into this many Smudges at a share of their health.
    // A reaction boils it away whole.
    splits: { count: 2, hp: 0.6 },
  },
  misprint: {
    name: 'Misprint',
    role: 'mage',
    hp: 46,
    scale: 1,
    knockback: 1,
    speed: 4.6,
    engage: 10,
    reach: 11,
    windup: 0.62,
    damage: 8,
    recovery: 1.8,
    attack: 'light',
    queue: [],
    retreat: 5,
    backpedal: 0.6,
    strafe: 0.8,
    shot: { offsets: [-0.14, 0.14], speed: 12, splash: 0.6, life: 1.2, radius: 0.18 },
    // Copies a fighter's looks, and throws the color its target has loaded.
    mimic: true,
  },
  // The four colors Dollop is made of. They get about in hops.
  tideslime: { ...slime, name: 'Water slime', hp: 46, affinity: 'water', queue: ['x'] },
  emberslime: { ...slime, name: 'Fire slime', hp: 40, speed: 2.9, affinity: 'fire', queue: ['b'] },
  sparkslime: {
    ...slime,
    name: 'Spark slime',
    hp: 34,
    speed: 3.3,
    hop: { every: 0.62, air: 0.6 },
    affinity: 'spark',
    queue: ['y'],
  },
  rootslime: {
    ...slime,
    name: 'Growth slime',
    hp: 54,
    speed: 2.3,
    hop: { every: 1, air: 0.5 },
    affinity: 'growth',
    queue: ['a'],
  },
  // It is made of those four, and it shrinks as it runs out. See systems/bosses/dollop.ts.
  dollop: { ...guardian, name: 'Dollop', hp: 2350, scale: 3.6, free: true },
  // Spells barely scratch it. See systems/bosses/kingpin.ts.
  kingpin: { ...guardian, name: 'Kingpin', hp: 2100, scale: 2.3, free: true },
  // Hits land on it only where light falls. See systems/bosses/lampblack.ts.
  lampblack: { ...guardian, name: 'Lampblack', hp: 2350, scale: 2.2, knockback: 0 },
  moth: {
    name: 'Moth',
    role: 'warrior',
    hp: 24,
    scale: 0.95,
    knockback: 1.2,
    speed: 3.7,
    engage: 1.6,
    reach: 1.8,
    windup: 0.55,
    damage: 7,
    recovery: 1.6,
    attack: 'light',
    queue: [],
    interruptedRecovery: 1.2,
    // It would rather put a lamp out than bite. See systems/moths.ts.
    flame: { reach: 1.7, seconds: 2 },
  },
  pin: { ...prop, name: 'Pin', hp: 100, scale: 1.2, free: true, rolls: true },
  // `rolls` keeps the speed a strike gives it, where other props stand still.
  inkball: { ...prop, name: 'Ink ball', hp: 100, scale: 2, knockback: 1.2, free: true, rolls: true },
  // A china bank that pays out when it is hit. See systems/bosses/piggy.ts.
  piggy: { ...guardian, name: 'Penny', hp: 2150, scale: 2.4, knockback: 0 },
  magpie: {
    name: 'Magpie',
    role: 'warrior',
    hp: 30,
    scale: 1.2,
    knockback: 1.2,
    speed: 5.6,
    engage: 1.6,
    reach: 1.8,
    windup: 0.5,
    damage: 7,
    recovery: 1.5,
    attack: 'light',
    queue: [],
    interruptedRecovery: 1.2,
    // How many coins it holds, how near the team may come to one that has some,
    // and how often it turns round to peck. See systems/magpies.ts.
    thief: { hold: 4, nerve: 7.5, peck: { every: 7, seconds: 2.6 } },
  },
  // It holds the pages of its floor apart. See systems/bosses/gutter.ts.
  gutter: { ...guardian, name: 'Gutter', hp: 1750, scale: 2.3, free: true },
  // A pufferfish. Hits fill it with air, and its size goes with that.
  // See systems/bosses/bellows.ts.
  bellows: { ...guardian, name: 'Bellows', hp: 2280, scale: 2.2, free: true },
  // It can only be hurt while its scales are level. See systems/bosses/verdict.ts.
  verdict: { ...guardian, name: 'Verdict', hp: 2100, scale: 2.25, free: true },
  pan: { ...prop, name: 'Pan', hp: 100, scale: 2, free: true },
} as const satisfies Record<string, EnemyStats & Record<string, unknown>>

export type EnemyKind = keyof typeof enemies
export type BossKind = { [K in EnemyKind]: (typeof enemies)[K] extends { boss: true } ? K : never }[EnemyKind]
const stats: Record<EnemyKind, EnemyStats> = enemies

export const affinity = (kind: EnemyKind) => stats[kind].affinity

// Whether a hit from `element` does nothing to this kind. A reaction always lands.
export const immune = (kind: EnemyKind, element?: Reagent) =>
  !!element && !!stats[kind].immune && stats[kind].affinity === element

// Where a slime is in its hop, 0 to 1, and how high off the ground, 0 to 1.
// The rules and the drawing both read the match clock, so they land together.
export function hopping(kind: EnemyKind, id: string, time: number) {
  const species = enemies[kind]
  if (!('hop' in species)) return
  const { every, air } = species.hop
  const u = (time / every + Number(id.slice(4)) * 0.381966) % 1
  return { u, lift: u < air ? Math.sin((Math.PI * u) / air) : 0, up: u < air }
}

export const isBoss = (kind: string): kind is BossKind =>
  (enemies as Record<string, { boss?: boolean }>)[kind]?.boss === true
// Table order. Another boss is one more entry with `boss: true`.
export const BOSSES = (Object.keys(enemies) as EnemyKind[]).filter(isBoss)
export const enraged = (a: Actor) => isBoss(a.kind) && !!a[a.kind]?.fury

// Bodies their boss moves itself. Physics and shoves leave them alone.
const FREE = new Set((Object.keys(enemies) as EnemyKind[]).filter((k) => 'free' in enemies[k]))
const ROLLS = new Set((Object.keys(enemies) as EnemyKind[]).filter((k) => 'rolls' in enemies[k]))
export const isRolling = (kind: string) => ROLLS.has(kind as EnemyKind)
export const isFree = (kind: string) => FREE.has(kind as EnemyKind)

// Swarm practice is a short drill. Its Monolith has this share of the tower's health.
export const DRILL = 0.45

// Any boss may guard any floor. The first two go easier on a party with few
// cards: about 70% of a boss's health, then 85%. The props it raises follow it.
const brawn = (wave: number) => Math.min(0.55 + 0.04 * grade(wave), 0.86 + 0.01 * grade(wave))

export function enemyHp(kind: EnemyKind, wave: number, players: number) {
  if ('prop' in enemies[kind]) return Math.round(enemies[kind].hp * brawn(wave))
  if (!isBoss(kind)) return Math.round(enemies[kind].hp * bulk(wave))
  const { hp, hpPerAlly } = enemies[kind]
  return Math.round(hp * brawn(wave) * (1 + hpPerAlly * (players - 1)))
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
export function bossVolley(a: Health & Partial<Pick<Actor, 'monolith'>>) {
  const { ring } = enemies.monolith
  return { count: a.monolith?.fury || a.hp < a.maxHp / 2 ? ring.enragedCount : ring.count, ring }
}
