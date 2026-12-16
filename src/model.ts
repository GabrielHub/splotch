// The browser and the room server share this protocol. Times are in seconds.
export type Mode = 'horde' | 'pvp' | 'training'
export type Role = 'mage' | 'ranger' | 'warrior'
export type Element = 'x' | 'b' | 'y' | 'a'
export type Attack = 'light' | 'heavy'
export type Kind = 'player' | 'grunt' | 'gunner' | 'brute' | 'boss'
export type Point = { x: number; z: number }
export type Player = { id: string; name: string; role: Role; skin: number; face?: number; bot?: boolean }
export type Input = {
  mx: number
  mz: number
  ax: number
  az: number
  press: Element[]
  light: boolean
  heavy: boolean
  dash: boolean
  clear: boolean
}
export function idle(): Input {
  return { mx: 0, mz: 0, ax: 0, az: 0, press: [], light: false, heavy: false, dash: false, clear: false }
}

export const ELEMENTS: Element[] = ['x', 'b', 'y', 'a']
export const RECIPES = {
  ink: { name: 'Ink', color: '#776F93', effect: 'Quick strike' },
  x: { name: 'Water', color: '#00C9FF', effect: 'Push and slow' },
  b: { name: 'Fire', color: '#FF2368', effect: 'Burn over time' },
  y: { name: 'Spark', color: '#FFDA00', effect: 'Chain to a nearby foe' },
  a: { name: 'Growth', color: '#69E52C', effect: 'Drain health' },
  xx: { name: 'Tidal wave', color: '#009DFF', effect: 'Launch foes into walls' },
  bb: { name: 'Inferno', color: '#FF3040', effect: 'Leave burning ink' },
  yy: { name: 'Lightning', color: '#FFEE11', effect: 'Chain through the crowd' },
  aa: { name: 'Bramble', color: '#26D662', effect: 'Root foes and drain health' },
  xb: { name: 'Steam', color: '#C08AFF', effect: 'Blast a wide area' },
  xy: { name: 'Storm', color: '#60F4ED', effect: 'Chain and stun' },
  xa: { name: 'Bloom', color: '#00E9AA', effect: 'Grow a healing pool' },
  by: { name: 'Flare', color: '#FF8122', effect: 'Explode and burn' },
  ba: { name: 'Wildfire', color: '#FF487D', effect: 'Root and burn' },
  ya: { name: 'Magnet', color: '#CEFF35', effect: 'Pull foes together' },
} as const
export type Spell = keyof typeof RECIPES
export function recipe(queue: readonly Element[]): Spell {
  const [a, b] = queue
  if (!a) return 'ink'
  if (!b) return a
  return (ELEMENTS.indexOf(a) <= ELEMENTS.indexOf(b) ? a + b : b + a) as Spell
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
  events: GameEvent[]
  damage: Record<number, number>
  paint: Paint[]
  seed: number
  seq: number
  remaining: number
  nextSpawn: number
}
export const PVP_KILLS = 5
export const PVP_TIME = 180
export const ARENA_RADIUS = 16

// Distances for aiming and telegraphing are shared by the rules and renderer.
export function splashRadius(spell: Spell, base: number) {
  return Math.max(0.18, base) * (spell === 'xb' ? 1.55 : spell === 'by' ? 1.28 : spell === 'ya' ? 1.42 : 1)
}
export function attackRange(a: Actor) {
  if (a.kind === 'boss') return a.attack === 'heavy' ? 4.8 : 9
  if (a.kind === 'brute') return 3.3
  if (a.kind === 'gunner') return 12
  if (a.kind === 'grunt') return 1.85
  if (a.role === 'warrior') return a.attack === 'heavy' ? 3.55 + 1.1 * a.charge : 3.15 + 0.75 * a.charge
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
  hp: number
}
export function broken(game: Game, block: Block) {
  return (game.damage[block.id] ?? 0) >= block.hp
}
export const MAP: Block[] = []
function add(
  kind: Block['kind'],
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  yaw: number,
  hp: number,
) {
  MAP.push({ id: MAP.length, kind, x, z, w, d, h, yaw, hp })
}
for (let x = -16; x <= 16; x += 2)
  for (let z = -16; z <= 16; z += 2) {
    if (Math.hypot(x, z) < 16.7) add('floor', x, z, 2, 2, 0.3, 0, 100)
  }
for (let i = 0; i < 32; i++) {
  const yaw = (i * Math.PI) / 16
  add('wall', 16.5 * Math.sin(yaw), 16.5 * Math.cos(yaw), 3.25, 1, 3.6, yaw, 75)
}
for (let i = 0; i < 4; i++) {
  const yaw = ((i + 0.5) * Math.PI) / 2
  add('cover', 6 * Math.sin(yaw), 6 * Math.cos(yaw), 3.5, 1.5, 2.45, yaw, 62)
  const side = (i * Math.PI) / 2
  add('cover', 10.8 * Math.sin(side), 10.8 * Math.cos(side), 3.5, 1.5, 2.45, side, 62)
}
