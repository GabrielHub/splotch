import { enemies, isBoss, type EnemyKind } from './enemies.ts'
import type { CardId } from './systems/cards.ts'
import type { Draft } from './systems/chests.ts'
// The browser and the room server share this protocol. Times are in seconds.
import {
  RECIPES,
  recipe,
  spellKey,
  type Element,
  type HazardKind,
  type Reaction,
  type Spell,
} from './recipes.ts'
export * from './recipes.ts'

export type Mode = 'horde' | 'pvp' | 'training'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Role = 'mage' | 'ranger' | 'warrior'
export type Attack = 'light' | 'heavy'
export type Kind = 'player' | EnemyKind
export type Point = { x: number; z: number }
// What a spell delivers on impact, as opposed to the runes that were pressed.
export type Reagent = 'water' | 'fire' | 'spark' | 'growth'
export type Player = {
  id: string
  name: string
  role: Role
  skin: number
  face?: number
  avatar?: number
  gear?: number
  accessory?: number
  // Looks of the weapon in hand. The role alone decides how it fights.
  weapon?: number
  tint?: number
  finish?: number
  charm?: number
  bot?: boolean
  // The color worn in Versus, 0 to 3. The same color is a team. See crews.ts.
  crew?: number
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
  // Horde monsters only. A cracked plate stays at zero until `rearm` runs out.
  armor?: number
  maxArmor?: number
}
export type Conditions = {
  burn: number
  burnBy: string
  slow: number
  stun: number
  root: number
  fieldHeat?: number
  launch?: { owner: string; spell: Spell; until: number; reaction?: Reaction }
  // Horde monsters only. Replicas see the mark and whether the target is
  // exposed, but the three timers stay with the authoritative match.
  mark?: Reagent
  markTime?: number
  exposed?: number
  rearm?: number
  // Coins this body still owes the team in the Counting House, in fractions.
  purse?: number
}
export function vitality(hp: number): Health & Conditions {
  return {
    hp,
    maxHp: hp,
    invuln: 0,
    burn: 0,
    burnBy: '',
    slow: 0,
    stun: 0,
    root: 0,
    fieldHeat: undefined,
    launch: undefined,
  }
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
  combo?: Reaction
  comboUntil?: number
  // Edges sampled during hitstop are consumed on the next live tick.
  buffered?: Input & { cancelled: boolean; released: boolean }
  mana: number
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
  // Felled by a reaction, so a body that splits leaves nothing behind.
  boiled?: boolean
  // Knockouts on this floor. Only the authority needs it. See revive.ts.
  falls?: number
  // When this splotch was whole. Bots give people a moment from there. Authority only.
  ripe?: number
  // Second Printing: a heavy cast waiting to go off again. Authority only.
  again?: {
    at: number
    combo?: Reaction
    queue: Element[]
    charge: number
    range?: number
    dx: number
    dz: number
  }
  // Paint Trail: what a dash still has to lay, and where it last did.
  trail?: { spell: Spell; left: number; x: number; z: number }
  // A Bounty elite. Only the authority needs this. Its name and size travel.
  elite?: boolean
  // A slime Dollop spat out, and whose body it still belongs to. Authority only.
  kin?: string
}
// A spawner can be equipped independently of the host's normal attacks.
export type Brood = {
  brood: { next: number; ranks: number; width: number; sent: number; interval: number }
}
// How a field of a boss gimmick travels. 'unit' is 0..1 in a byte, 'lean' -1..1, 'timer'
// is seconds at 1/64 s, 'count' a byte, 'coord' a signed floor position. A 'local' field
// stays with the authority and reads 0 on a replica.
export type Wire = 'unit' | 'lean' | 'timer' | 'count' | 'coord' | 'angle' | 'local'
// Each boss with a gimmick carries one component named after its kind. Its
// rules live in src/systems/bosses/<kind>.ts. The protocol sends the fields
// in this order, so add a field here and it travels.
export const GIMMICK_FIELDS = {
  monolith: { fury: 'count', rake: 'timer', beat: 'count', waiting: 'local', crushed: 'local' },
  // pods: live pods. vines: how many sweep. turn: the first vine's bearing.
  // warn: seconds left before they move off. way: 1 clockwise, 2 counter.
  thicket: {
    fury: 'count',
    pods: 'count',
    vines: 'count',
    turn: 'angle',
    warn: 'timer',
    way: 'count',
    next: 'local',
    until: 'local',
  },
  // state: 0 swimming, 1 aiming a charge, 2 charging, 3 under, 4 beached.
  // clock: seconds left of it. x, z: where it will surface.
  undertow: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    x: 'coord',
    z: 'coord',
    coils: 'count',
    again: 'local',
    next: 'local',
    sound: 'local',
    bite: 'local',
  },
  // heat: 0 cold to 1 full. open: seconds left cracked. leap: seconds left of
  // the marked jump. x, z: where it lands. ox, oz: where the rings started.
  // near, far: seconds each ring has been rolling, 0 for none.
  hellbox: {
    fury: 'count',
    heat: 'unit',
    open: 'timer',
    leap: 'timer',
    x: 'coord',
    z: 'coord',
    ox: 'coord',
    oz: 'coord',
    near: 'timer',
    far: 'timer',
    beat: 'count',
    fx: 'local',
    fz: 'local',
    next: 'local',
    echo: 'local',
    struck: 'local',
  },
  // One state and clock per hand, in the order they were raised. lean:
  // seconds left of the Maker leaning in. pins: hands held down.
  maker: {
    fury: 'count',
    lean: 'timer',
    pins: 'count',
    s0: 'count',
    s1: 'count',
    s2: 'count',
    s3: 'count',
    t0: 'timer',
    t1: 'timer',
    t2: 'timer',
    t3: 'timer',
    next: 'local',
    last: 'local',
    turn: 'local',
    // 0 its hands, 1 the page on its edge, 2 the page blank, 3 out in person.
    act: 'count',
    // How full of water, fire, spark and growth it is, once it is out in person.
    u0: 'unit',
    u1: 'unit',
    u2: 'unit',
    u3: 'unit',
    // Seconds left of turning to the next way, and of raising itself to stamp.
    shift: 'timer',
    stamp: 'timer',
    work: 'local',
  },
  // state: 0 resting, 1 writing a bar, 2 playing it, 3 open. left: seconds of
  // it left. song: seconds since the fight began, which is the beat everything
  // keeps. bar: how many bars it has written. z: the middle line of the staff.
  // rung: notes of the chord struck so far. voices: parts of the music back, 0 to 4.
  hush: {
    fury: 'count',
    state: 'count',
    left: 'timer',
    song: 'timer',
    bar: 'count',
    z: 'coord',
    rung: 'count',
    voices: 'count',
    set: 'local',
  },
  // state: 0 guarding, 1 aiming a ball, 2 flat on its back, 3 moving its rack.
  // clock: seconds left of it. pins: how many stand. turn: the rack's bearing.
  // ball: which ball it is aiming. x, z: where that goes, or where it is moving to.
  kingpin: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    pins: 'count',
    turn: 'angle',
    ball: 'count',
    x: 'coord',
    z: 'coord',
    fx: 'local',
    fz: 'local',
    next: 'local',
    first: 'local',
    respot: 'local',
    beat: 'local',
    again: 'local',
  },
  // state: 0 trotting, 1 aiming a charge, 2 charging, 3 breathing in, 4 about to
  // sneeze, 5 in the air, 6 on its back. clock: seconds left of it. x, z: where
  // the charge or the jump ends. fill: how full of coins it is.
  // stone: the block a charge will hit, from 1. choke: a reaction went up its nose.
  piggy: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    x: 'coord',
    z: 'coord',
    fill: 'unit',
    fx: 'local',
    fz: 'local',
    next: 'local',
    beat: 'local',
    again: 'local',
    bite: 'local',
    stone: 'local',
    choke: 'local',
  },
  // state: 0 under the floor, 1 climbing, 2 holding the pages apart, 3 caught
  // between them, 4 slipping away. clock: seconds left of it. hands: how many
  // still hold. strain: how close the next is to giving, 0 to 1.
  gutter: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    hands: 'count',
    strain: 'unit',
    snap: 'timer',
    drag: 'local',
    beat: 'local',
    shut: 'local',
  },
  // state: 0 swimming, 1 gulping, 2 up over somebody, 3 about to loose its
  // spines, 4 tearing about, 5 flat. clock: seconds left of it. air: 0..1, how
  // full it is. x, z: where it will land. turn: the first spine's bearing.
  // again: 1 on the second go of an angry one.
  bellows: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    air: 'unit',
    x: 'coord',
    z: 'coord',
    turn: 'angle',
    again: 'count',
    fx: 'local',
    fz: 'local',
    veer: 'local',
    beat: 'local',
    next: 'local',
    struck: 'local',
    by: 'local',
  },
  // state: 0 at rest, 1 weighing, 2 level and open, 3 passing sentence. clock:
  // seconds left of it. tilt: how far the court leans, 1 is all the way east.
  // east, west: what lies in each pan. side: the pan it acts on, 1 is east.
  // falls: seconds until a weight lands there. x, z: where the sword is aimed.
  // cut: seconds until it lands.
  verdict: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    tilt: 'lean',
    east: 'count',
    west: 'count',
    side: 'count',
    falls: 'timer',
    x: 'coord',
    z: 'coord',
    cut: 'timer',
    held: 'local',
    next: 'local',
    again: 'local',
    heard: 'local',
  },
  // state: 0 resting, 1 in the air, 2 swelling up to spit, 3 flat after it.
  // clock: seconds left of it. x, z: where it comes down. beat: how many
  // slimes it has spat, which says what color the next ones are.
  dollop: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    x: 'coord',
    z: 'coord',
    beat: 'count',
    load: 'count',
    fx: 'local',
    fz: 'local',
    hops: 'local',
  },
  // state: 0 prowling, 1 going to a lamp, 2 over it, 3 aiming a lunge, 4 lunging,
  // 5 caught in a flare, 6 drawing in every light. clock: seconds left of it.
  // x, z: where the snuffer or the lunge lands. lamp: which one it wants, from
  // 1. flare: how close that lamp is to flaring, 0 to 1.
  lampblack: {
    fury: 'count',
    state: 'count',
    clock: 'timer',
    x: 'coord',
    z: 'coord',
    lamp: 'count',
    flare: 'unit',
    next: 'local',
    beat: 'local',
    again: 'local',
    gulped: 'local',
    ram: 'local',
    seek: 'local',
    cold: 'local',
  },
} as const satisfies Record<string, Record<string, Wire>>
export type Gimmick = keyof typeof GIMMICK_FIELDS
export const GIMMICKS = Object.keys(GIMMICK_FIELDS) as Gimmick[]
export type GimmickState<K extends Gimmick> = { -readonly [F in keyof (typeof GIMMICK_FIELDS)[K]]: number }
export type Gimmicks = { [K in Gimmick]: GimmickState<K> }
export function blank<K extends Gimmick>(kind: K) {
  const state: Record<string, number> = {}
  for (const field in GIMMICK_FIELDS[kind]) state[field] = 0
  return state as GimmickState<K>
}
// A boss's stationary body. It takes damage like any body but never acts.
// owner: the boss it leaves with. fill: 0..1, a pod's ripeness. Both travel.
// px, pz: how a rolling one was moving before the latest strike. They stay with the authority.
export type Prop = { prop: { owner: string; fill: number; px?: number; pz?: number } }
export type Actor = Combatant & Fighter & Casting & Score & Partial<Brood> & Partial<Gimmicks> & Partial<Prop>
export type Biter = {
  kind: 'roach'
  side: number
}
export type Roach = Combatant & Biter & { rush?: number }
export const SWARM_LIMIT = 3072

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
  // The loose page it is on. See drift.ts.
  raft?: import('./pages.ts').Raft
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
  // Horde only. What a reaction leaves behind still burns or shocks, but it
  // cannot set off another one.
  spent?: boolean
  // The loose page it lies on. It ends at that page's edge.
  raft?: import('./pages.ts').Raft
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
  | 'crack'
  // Reserved for the boss modules. Each is owned by its boss. See src/systems/bosses/index.ts.
  | 'rake'
  | 'fury'
  | 'shift'
  | 'tint'
  | 'bloom'
  | 'lash'
  | 'shed'
  | 'erupt'
  | 'stamp'
  | 'quench'
  | 'slam'
  | 'pin'
  // A strip of water, fire or vines leaves the caster. `r` is how far it got.
  | 'wash'
  // The team settled on a chest. `value` is its card's place in CARD_IDS, or
  // NO_CARD for the lever.
  | 'draft'
  | 'ring'
  | 'chord'
  | 'voice'
  | 'bowl'
  | 'strike'
  // The top floor: a plate comes down, a wave or an eraser sets off, a fighter leaves the page.
  | 'press'
  | 'sweep'
  | 'tumble'
  // Coins fly out of something, and one is picked up. `value` counts them.
  | 'mint'
  | 'coin'
  // A cast that nobody had the mana for.
  | 'broke'
  | 'snort'
  | 'sneeze'
  | 'jackpot'
  // Somebody fell between two pages.
  | 'plunge'
  // The Gutter: the pages closing on it, and one hand torn loose.
  | 'clamp'
  | 'snap'
  | 'rift'
  | 'pop'
  | 'spines'
  | 'thud'
  // A fallen teammate is called back. `small` when it is still too early.
  | 'recall'
  | 'weigh'
  | 'poise'
  | 'cleave'
  | 'doom'
  // What the cards add: Growth snaps at `target`, plating flies at it, and a
  // heavy blow drags in everyone within `r`.
  | 'bite'
  | 'shard'
  | 'swallow'
  | 'splat'
  | 'spit'
  | 'gulp'
  // A lamp of the Lamp House catches, or goes out.
  | 'kindle'
  | 'lunge'
  | 'flare'
  | 'snuff'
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
  // The hit met a Horde monster's affinity.
  weak?: boolean
  resist?: boolean
  // Original input before surface or status reactions change the impact.
  castSpell?: Spell
}
export type HitStop = Point &
  Facing & {
    power?: number
    left: number
    duration: number
    y: number
    spell: Spell
    kind: 'smash' | 'combo' | 'ko'
    target: string
    owner: string
  }
export type Game = {
  hitStop?: HitStop
  // Only the authority needs to know when another cut is allowed.
  lastStop?: { at: number; kind: HitStop['kind'] }
  tutorial?: import('./tutorial.ts').Tutorial
  mode: Mode
  difficulty: Difficulty
  phase: 'playing' | 'break' | 'over' | 'intro' | 'draft' | 'ascend'
  time: number
  timer: number
  wave: number
  winner: string | null
  practiceBoss?: boolean
  // Horde only. The run's cards in the order they were picked, replaced as a
  // whole on each pick, and the open draft while the phase is 'draft'.
  cards: readonly CardId[]
  draft?: Draft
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
  // The seed the run started from. It deals the stages of a climb, so it travels.
  runSeed: number
  // Versus only. The stage of the tower this round is fought on. Without one it
  // is the plain court outside. See venues.ts.
  venue?: import('./systems/tower.ts').Place
  seq: number
  remaining: number
  nextSpawn: number
  // Where the four pages of a loose floor are. See pages.ts.
  shift?: import('./pages.ts').Shift
}
export const PVP_KILLS = 5
export const PVP_TIME = 180

// Preview the earned Heavy until a trigger chooses. Light always keeps
// its ordinary delivery, including a stream already in progress.
export const loaded = (a: Actor, attack = a.attack) =>
  a.kind === 'player' ? recipe(a.queue, attack === 'light' ? undefined : a.combo) : spellKey(a.queue)

// Distances for aiming and telegraphing are shared by the rules and renderer.
export function form(spell: Spell, role: Role, attack: Attack | null) {
  const heavy = attack === 'heavy'
  if (RECIPES[spell].dud) return 'dud'
  if (role === 'warrior') return heavy ? 'spin' : 'sweep'
  // A Mage's pure elements each move their own way: water pours, fire
  // fans out in front and vines run along the floor.
  if (role === 'mage') {
    if (spell === 'x' || spell === 'xx') return heavy ? 'surge' : 'stream'
    if (spell === 'b' || spell === 'bb') return 'cone'
    if (spell === 'a' || spell === 'aa') return 'vines'
    if (RECIPES[spell].summon) return 'summon'
  }
  if (spell === 'y' || spell === 'yy' || spell === 'xy') return 'beam'
  if (spell === 'bb' || spell === 'aa' || (spell === 'xa' && heavy)) return 'mortar'
  if (heavy && role === 'mage') return 'mortar'
  return role === 'ranger' && heavy ? 'fan' : 'projectile'
}

// Ground covered straight ahead of a caster: a strip that may widen as it goes.
export type Lane = { length: number; half: number; spread: number }
const WASHES = {
  stream: { length: [5, 3.5], half: [0.55, 0], spread: 0.05 },
  surge: { length: [8, 4], half: [1.35, 0.55], spread: 0.07 },
  cone: { length: [5.2, 1], half: [0.45, 0.1], spread: 0.55 },
  blaze: { length: [5.4, 1.8], half: [0.6, 0.2], spread: 0.68 },
  lash: { length: [7, 2], half: [0.6, 0], spread: 0 },
  vines: { length: [7, 3], half: [1.1, 0.4], spread: 0.04 },
} as const
// `size` is the caster's own, which only a card changes.
export function lane(spell: Spell, heavy: boolean, charge: number, size = 1): Lane | undefined {
  const delivery = form(spell, 'mage', heavy ? 'heavy' : 'light')
  const kind =
    delivery === 'cone' && heavy
      ? 'blaze'
      : delivery === 'vines' && !heavy
        ? 'lash'
        : delivery === 'stream' || delivery === 'surge' || delivery === 'cone' || delivery === 'vines'
          ? delivery
          : undefined
  if (!kind) return
  const { length, half, spread } = WASHES[kind]
  const scale = (spell.length === 2 ? 1.15 : 1) * size
  return {
    length: (length[0] + length[1] * charge) * scale,
    half: (half[0] + half[1] * charge) * scale,
    spread,
  }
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
// A work's scale: WORK_UNIT is full size. See works.ts.
export function workSize(spell: Spell, role: Role, heavy: boolean, charge: number) {
  const scale = role === 'warrior' ? 0.84 : role === 'ranger' ? 0.92 : 1
  return ((heavy ? 2.75 : 2.1) + 0.5 * charge) * scale * (spell.length === 4 ? 1.08 : 1)
}
export function attackRange(a: Actor) {
  if (a.kind === 'monolith' && a.attack === 'heavy') return enemies.monolith.heavy.reach
  if (a.kind !== 'player') return enemies[a.kind].reach
  if (a.role === 'warrior')
    return a.scale * (a.attack === 'heavy' ? 3.55 + 1.1 * a.charge : 3.15 + 0.75 * a.charge)
  const spell = loaded(a)
  const delivery = form(spell, a.role, a.attack)
  if (delivery === 'dud') return 0
  if (delivery === 'beam') return 12 + 6 * a.charge
  const strip = a.role === 'mage' && lane(spell, a.attack === 'heavy', a.charge, a.scale)
  if (strip) return strip.length
  if (spell === 'xa') return a.range ?? 0
  if (RECIPES[spell].summon || delivery === 'mortar') return a.range ?? 7 + 4 * a.charge
  return 9
}
export function aimRange(a: Actor) {
  const range = attackRange(a)
  return a.role === 'warrior' && !(isBoss(a.kind) && a.attack === 'light')
    ? splashRadius(loaded(a), range)
    : range
}
export type Block = Point & {
  id: number
  kind: 'floor' | 'wall' | 'cover'
  w: number
  d: number
  h: number
  yaw: number
  // On loose pages, its place while the floor is whole. x and z move.
  hx?: number
  hz?: number
  gate?: number
  link?: number
  // How far this stone, or the ground under this piece, stands above the court. A
  // piece's height counts it in.
  rise?: number
  hp: number
  // The element inside a stage prop. See src/systems/props.ts.
  holds?: Reagent
  // A prop that rolls away from a blow. See src/systems/casks.ts.
  rolls?: boolean
  // A prop that starts empty and takes the first element to reach it.
  blank?: boolean
  // Cover this element wrecks faster.
  weak?: Reagent
  // Tall cover comes down on whatever is behind it. See topple in combat.ts.
  falls?: boolean
  // One of a set that stands for part of a floor. See src/systems/layers.ts.
  layer?: string
  // Never breaks. Its damage is the oil it has left. See src/systems/lamps.ts.
  lamp?: boolean
}
export function broken(game: Game, block: Block) {
  return (game.damage[block.id] ?? 0) >= block.hp
}
