// The browser and the room server share this protocol. Times are in seconds.
import { RECIPES, recipe, type Element, type HazardKind, type Spell } from './recipes.ts'
export * from './recipes.ts'

export type Mode = 'horde' | 'pvp' | 'training'
export type Role = 'mage' | 'ranger' | 'warrior'
export type Attack = 'light' | 'heavy'
export type Kind = 'player' | 'grunt' | 'gunner' | 'brute' | 'boss'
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

export type Actor = Player &
  Point & {
    kind: Kind
    scale: number
    y: number
    dx: number
    dz: number
    vx: number
    vy: number
    vz: number
    hp: number
    maxHp: number
    kills: number
    deaths: number
    damage: number
    casts: number
    respawn: number
    invuln: number
    dash: number
    dashCd: number
    cancelled?: boolean
    attack: Attack | null
    charge: number
    cooldown: number
    queue: Element[]
    range?: number
    lock?: string
    aimHold: number
    // Remaining times. Windup telegraphs AI attacks and locks their aim.
    windup: number
    burn: number
    slow: number
    root: number
    stun: number
    burnBy: string
    lastHit: string
    lastHitAt: number
    launch?: { owner: string; spell: Spell; until: number }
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
  pierce: number
  hits: string[]
  lob?: boolean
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
  r: number
  color: string
  owner: string
  spell: Spell
  time: number
}
export type EventKind =
  'cast' | 'impact' | 'hit' | 'death' | 'break' | 'dash' | 'chain' | 'spawn' | 'heal' | 'wave'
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
}
export type Game = {
  mode: Mode
  phase: 'playing' | 'break' | 'over'
  time: number
  timer: number
  wave: number
  winner: string | null
  actors: Actor[]
  projectiles: Projectile[]
  hazards: Hazard[]
  events: GameEvent[]
  damage: Record<number, number>
  paint: Paint[]
  layout: number
  seed: number
  seq: number
  remaining: number
  nextSpawn: number
}
export const PVP_KILLS = 5
export const PVP_TIME = 180

// Distances for aiming and telegraphing are shared by the rules and renderer.
export function splashRadius(spell: Spell, base: number) {
  return Math.max(0.18, base) * (spell === 'xb' ? 1.55 : spell === 'by' ? 1.28 : spell === 'ya' ? 1.42 : 1)
}
export function summonRadius(spell: Spell, role: Role, heavy: boolean, charge: number) {
  const summon = RECIPES[spell].summon
  if (!summon) return 0
  const radius = (heavy ? 3.5 : 2.25) + 1.2 * charge + (spell.length === 4 ? 0.55 : 0)
  const scale = role === 'warrior' ? 0.73 : role === 'ranger' ? 0.86 : 1
  const size = summon.pattern === 'burst' ? 1 : summon.pattern === 'echo' ? 0.81 : 0.66
  return (radius + (summon.kind === 'nova' ? 1 : 0)) * scale * size
}
export function attackRange(a: Actor) {
  if (a.kind === 'boss') return a.attack === 'heavy' ? 4.8 : 9
  if (a.kind === 'brute') return 3.3
  if (a.kind === 'gunner') return 12
  if (a.kind === 'grunt') return 1.85
  if (a.role === 'warrior') return a.attack === 'heavy' ? 3.55 + 1.1 * a.charge : 3.15 + 0.75 * a.charge
  if (a.queue.length >= 3) return a.range ?? 7 + 4 * a.charge
  if (a.role === 'mage' && a.attack === 'heavy') return a.range ?? 7 + 4 * a.charge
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
