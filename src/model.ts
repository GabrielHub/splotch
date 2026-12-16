// The browser and the room server share this protocol. Times are in seconds.
import { RECIPES, recipe, type Element, type HazardKind, type Spell } from './recipes.ts'
export * from './recipes.ts'

export type Mode = 'horde' | 'pvp' | 'training'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Role = 'mage' | 'ranger' | 'warrior'
export type Attack = 'light' | 'heavy'
export type Kind = 'player' | 'grunt' | 'gunner' | 'brute' | 'boss' | 'pouncer' | 'arcwing' | 'sower'
export type Point = { x: number; z: number }
export type Player = {
  id: string
  name: string
  role: Role
  skin: number
  face?: number
  avatar?: number
  gear?: number
  accessory?: number
  bot?: boolean
}
export type Input = {
  mx: number
  mz: number
  ax: number
  az: number
  mouse?: boolean
  aimDistance?: number
  press: Element[]
  light: boolean
  heavy: boolean
  dash: boolean
  clear: boolean
}
export function idle(): Input {
  return { mx: 0, mz: 0, ax: 0, az: 0, press: [], light: false, heavy: false, dash: false, clear: false }
}

// Components are disjoint groups of fields. The wire format and renderer
// can read a whole row without joining/copying components every frame.
export type Velocity = { vx: number; vy: number; vz: number }
export type Facing = { dx: number; dz: number }
export type Health = {
  hp: number
  maxHp: number
  invuln: number
}
export type Conditions = {
  burn: number
  burnBy: string
  slow: number
  stun: number
  root: number
  fieldHeat?: number
  launch?: { owner: string; spell: Spell; until: number }
}
export function vitality(hp: number): Health & Conditions {
  return { hp, maxHp: hp, invuln: 0, burn: 0, burnBy: '', slow: 0, stun: 0, root: 0, fieldHeat: undefined }
}
export type Body = {
  id: string
  kind: Kind | 'roach'
  scale: number
  dash: number
}
export type Combatant = Point & { y: number } & Velocity & Facing & Body & Health & Conditions
export type Score = {
  kills: number
  deaths: number
  damage: number
  lastHit: string
  lastHitAt: number
  swarmKills?: number
}
export type Casting = {
  casts: number
  attack: Attack | null
  charge: number
  cooldown: number
  queue: Element[]
  range?: number
  lock?: string
  aimHold: number
  windup: number
  leaping?: boolean
  cancelled?: boolean
}
export type Fighter = Player & {
  kind: Kind
  respawn: number
  dashCd: number
  dashRequest?: { until: number; mx: number; mz: number }
  tap?: { until: number; attack: Attack; ax: number; az: number; mouse?: boolean; aimDistance?: number }
  backlashUntil?: number
}
// A spawner can be equipped independently of the host's normal attacks.
export type Brood = {
  brood: { next: number; ranks: number; width: number; sent: number; interval: number }
}
export type Actor = Combatant & Fighter & Casting & Score & Partial<Brood>
export type Biter = {
  kind: 'roach'
  side: number
}
export type Roach = Combatant & Biter & { rush?: number }
export const ROACH_SCALE = 0.084
export const SWARM_LIMIT = 3072
export const SWARM_ARC = 0.68
export const RUSH_SPEED = 10.6
export const RUSH_TIME = 0.94

// Deterministic variation for the flight path, pursuit and instanced model.
export function roachSide(id: number) {
  return 2 * ((id * 0.61803398875) % 1) - 1
}

export type Projectile = Point & {
  id: number
  owner: string
  spell: Spell
  color: string
  heavy: boolean
  charge: number
  y: number
  vx: number
  vy: number
  vz: number
  r: number
  life: number
  power: number
  splash: number
  lob?: boolean
  placed?: boolean
}
// Telegraph and impact are one authoritative record. A committed strike
// resolves at its marked point even if the target moves or its caster dies.
export type Hazard = Point & {
  id: number
  owner: string
  kind: HazardKind
  spell: Spell
  color: string
  r: number
  life: number
  duration: number
  dx: number
  dz: number
  power: number
  heavy: boolean
  charge: number
}
export type Paint = Point & {
  id: number
  // Heading of the splash, as Math.atan2(dx, dz). See footprint.ts.
  turn?: number
  r: number
  color: string
  owner: string
  spell: Spell
  time: number
  death?: boolean
}
export type Field = Paint & {
  kind: 'water' | 'fire' | 'heal' | 'growth' | 'storm' | 'steam'
  life: number
  duration: number
}
export type EventKind =
  | 'cast'
  | 'impact'
  | 'hit'
  | 'death'
  | 'break'
  | 'dash'
  | 'chain'
  | 'spawn'
  | 'heal'
  | 'wave'
  | 'beam'
  | 'reaction'
  | 'dud'
export type GameEvent = Point & {
  id: number
  kind: EventKind
  owner: string
  spell: Spell
  color: string
  y: number
  dx: number
  dz: number
  r: number
  target?: string
  block?: number
  heavy?: boolean
  charge?: number
  value?: number
  hazard?: HazardKind
  friendly?: boolean
  shock?: boolean
  small?: boolean
  // Original input before surface or status reactions change the impact.
  castSpell?: Spell
}
export type Game = {
  tutorial?: import('./tutorial.ts').Tutorial
  mode: Mode
  difficulty: Difficulty
  phase: 'playing' | 'break' | 'over'
  time: number
  timer: number
  wave: number
  winner: string | null
  practiceBoss?: boolean
  readonly actors: readonly Actor[]
  readonly swarm: readonly Roach[]
  readonly projectiles: readonly Projectile[]
  readonly hazards: readonly Hazard[]
  events: GameEvent[]
  damage: Record<number, number>
  paint: Paint[]
  readonly fields: readonly Field[]
  layout: number
  seed: number
  seq: number
  remaining: number
  nextSpawn: number
}
export const PVP_KILLS = 5
export const PVP_TIME = 180

// Summons and direct hits use the same incoming-damage curve in Horde.
export function enemyDamage(game: Game, a: Combatant) {
  if (a.kind === 'player') return 1
  return game.difficulty === 'easy' ? 0.62 : game.difficulty === 'hard' ? 1.12 : 0.84
}

// Distances for aiming and telegraphing are shared by the rules and renderer.
export function form(spell: Spell, role: Role, attack: Attack | null) {
  const heavy = attack === 'heavy'
  if (RECIPES[spell].dud) return 'dud'
  if (role === 'warrior') return heavy ? 'spin' : 'sweep'
  if (spell === 'y' || spell === 'yy' || spell === 'xy') return 'beam'
  if (spell === 'bb' || spell === 'aa' || (spell === 'xa' && heavy)) return 'mortar'
  if (heavy && role === 'mage') return RECIPES[spell].summon ? 'summon' : 'mortar'
  return role === 'ranger' && heavy ? 'fan' : 'projectile'
}

export function shotSpeed(role: Role, delivery: ReturnType<typeof form>) {
  return delivery === 'fan' ? 32 : role === 'ranger' ? 38 : 20
}

export function splashRadius(spell: Spell, base: number) {
  return Math.max(0.18, base) * (spell === 'xb' ? 1.55 : spell === 'by' ? 1.28 : spell === 'ya' ? 1.42 : 1)
}
// Enough airtime to clear a standing fighter halfway down an aimed lob.
export const mortarTime = (range: number) => 0.58 + range / 40
export function summonRadius(spell: Spell, role: Role, heavy: boolean, charge: number) {
  const summon = RECIPES[spell].summon
  if (!summon) return 0
  const radius = (heavy ? 3.5 : 2.25) + 1.2 * charge + (spell.length === 4 ? 0.55 : 0)
  const scale = role === 'warrior' ? 0.73 : role === 'ranger' ? 0.86 : 1
  const size = summon.pattern === 'burst' ? 1 : summon.pattern === 'echo' ? 0.81 : 0.66
  return (radius + (summon.kind === 'nova' ? 1 : 0)) * scale * size
}
export function attackRange(a: Actor) {
  if (a.kind === 'pouncer') return 2.2
  if (a.kind === 'arcwing') return 11
  if (a.kind === 'sower') return 2.35
  if (a.kind === 'boss') return a.attack === 'heavy' ? 4.8 : 9
  if (a.kind === 'brute') return 3.3
  if (a.kind === 'gunner') return 12
  if (a.kind === 'grunt') return 1.85
  if (a.role === 'warrior') return a.attack === 'heavy' ? 3.55 + 1.1 * a.charge : 3.15 + 0.75 * a.charge
  const spell = recipe(a.queue)
  const delivery = form(spell, a.role, a.attack)
  if (delivery === 'dud') return 0
  if (delivery === 'beam') return 12 + 6 * a.charge
  if (spell === 'xa') return a.range ?? 0
  if (a.queue.length >= 3 || delivery === 'mortar') return a.range ?? 7 + 4 * a.charge
  return 9
}
export function aimRange(a: Actor) {
  const range = attackRange(a)
  return a.role === 'warrior' && !(a.kind === 'boss' && a.attack === 'light')
    ? splashRadius(recipe(a.queue), range)
    : range
}
export type Block = Point & {
  id: number
  kind: 'floor' | 'wall' | 'cover'
  w: number
  d: number
  h: number
  yaw: number
  gate?: number
  link?: number
  hp: number
}
export function broken(game: Game, block: Block) {
  return (game.damage[block.id] ?? 0) >= block.hp
}
