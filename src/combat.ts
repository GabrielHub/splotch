import {
  bossVolley,
  enemies,
  horde,
  immune,
  isBoss,
  lacquerTargets,
  roach,
  type EnemyKind,
} from './enemies.ts'
import { contactStop } from './systems/hitStop.ts'
import { bulk, might } from './systems/tower.ts'
import { ecs, type CombatWorld } from './ecs/world.ts'
import {
  RECIPES,
  COMBO_SECONDS,
  comboOnly,
  aimRange,
  attackRange,
  lane,
  form,
  mortarTime,
  shotSpeed,
  splashRadius,
  summonRadius,
  workSize,
  broken,
  pool,
  loaded,
  type Actor,
  type Combatant,
  type Attack,
  type Block,
  type EventKind,
  type Game,
  type GameEvent,
  type Hazard,
  type HazardKind,
  type Lane,
  type Facing,
  type Field,
  type Point,
  type Projectile,
  type Reagent,
  type Spell,
} from './model.ts'
import {
  connectedWater,
  electrify,
  fireHeat,
  INGREDIENTS,
  markMix,
  mix,
  placeField,
  reagent,
  statusMix,
  surfaceMix,
  versus,
  type Reaction,
} from './alchemy.ts'
import { mods, type Mods } from './systems/cards.ts'
import {
  CRACK_STUN,
  DETONATION_BOOST,
  EXPOSED_BOOST,
  EXPOSED_SECONDS,
  MANA,
  POUR,
  STAGGER,
  RESIST_SCALE,
  WEAK_BOOST,
  type Matchup,
} from './systems/rules.ts'
import { pageOver } from './pages.ts'
import {
  answer,
  climateOf,
  DUEL,
  echo,
  floats,
  flung,
  freezing,
  isAnswer,
  skids,
  slippery,
  WEATHER,
} from './systems/climate.ts'
import { WORKS, WORK_UNIT, workSpots, type Blow, type Work } from './works.ts'
import { bossSealed, bossWard, type Hit } from './systems/bosses/index.ts'
import { fallsOn, isPage, printed } from './systems/crown.ts'
import { upright } from './systems/upright.ts'
import { call, calling, canRevive, REVIVE } from './systems/revive.ts'
import { blame, friend, sideOf } from './crews.ts'
import { lean, pay, tickCoin } from './systems/coins.ts'
import { CASK, pace, tumble } from './systems/casks.ts'
import { inLight, kindle, snuff, touch } from './systems/lamps.ts'
import { contents, FALL, falling, filled } from './systems/props.ts'
import {
  ground,
  groundFromGrid,
  radius,
  distance,
  hasContactMeta,
  obstacle,
  noteSubsidence,
  syncSubsidence,
  type SubsidenceCache,
} from './collision.ts'
import { covers, outline, REACH, steams, type Footprint } from './footprint.ts'
import {
  active,
  activeIn,
  clampTarget,
  layout,
  MAX_EDGE,
  tileAt,
  tileAtXY,
  type Layout,
  type StructMeta,
} from './terrain.ts'

export function emit(
  game: Game,
  kind: EventKind,
  owner: string,
  p: Point,
  spell: Spell = 'ink',
  extra: Partial<GameEvent> = {},
) {
  const event: GameEvent = {
    id: ++game.seq,
    kind,
    owner,
    x: p.x,
    z: p.z,
    spell,
    color: RECIPES[spell].color,
    dx: 0,
    dz: 0,
    r: 1,
    y: 0,
    ...extra,
  }
  game.events.push(event)
  return event
}

export function opposed(game: Game, from: string, to: Combatant) {
  if (from === to.id || to.hp <= 0) return false
  if (game.mode === 'pvp') return !friend(sideOf(game, ecs(game).fighter(from)), true, to)
  // A projectile may outlive its owner. Preserve allegiance on disconnect
  // and when a slain monster leaves the actor list.
  const source = ecs(game).body(from)
  const allied = source ? source.kind === 'player' : !from.startsWith('mob-')
  return allied !== (to.kind === 'player')
}

function resting<T extends Point>(game: Game, p: T): T | undefined {
  const { pages } = layout(game)
  if (!pages || pages.whole) return p
  const k = pageOver(pages, p.x, p.z) * 2
  if (k >= 0) return { ...p, x: p.x - pages.off[k], z: p.z - pages.off[k + 1] }
}

export function paint(
  game: Game,
  source: string,
  p: Point,
  spell: Spell,
  r: number,
  turn?: number,
  death?: boolean,
) {
  const stain = {
    x: p.x,
    z: p.z,
    r,
    turn,
    id: ++game.seq,
    owner: source,
    spell,
    color: RECIPES[spell].color,
    time: game.time,
    death,
  }
  // The floor remembers a stain by where it is when the floor is whole.
  const at = game.shift ? resting(game, stain) : stain
  if (at) game.paint.push(at)
  if (game.paint.length > 600) game.paint.shift()
  return stain
}

export function fracture(
  game: Game,
  b: Block,
  owner: string,
  spell: Spell,
  amount: number,
  dx: number,
  dz: number,
) {
  if (!active(game, b) || broken(game, b)) return
  if (b.lamp) {
    const does = touch(spell)
    if (does === 'light') kindle(game, b, owner, spell)
    else if (does) snuff(game, b, owner, spell)
    return
  }
  // An element that mixes with what a prop holds sets it off at a touch.
  const held = contents(game, b)
  const landed = reagent(spell)
  const reaction = held && mix(landed, held)
  if (b.blank && !reaction) {
    // The first element rings it. Nothing else marks it but one that mixes.
    if (landed && !held) game.damage[b.id] = filled(landed)
    return
  }
  if (b.weak && b.weak === landed) amount *= 2.5
  if (b.rolls && held && !reaction && amount >= CASK.least) return bowl(game, b, held, owner, dx, dz)
  game.damage[b.id] = reaction ? b.hp : Math.min((game.damage[b.id] ?? 0) + Math.ceil(amount), b.hp)
  noteSubsidence(game, b)
  if (!broken(game, b)) return
  // One past broken: its place stays empty for a while. See restock.
  if (held) game.damage[b.id] = b.hp + 1
  emit(game, 'break', owner, b, spell, {
    block: b.id,
    dx,
    dz,
    r: b.w * 0.5,
    y: b.kind === 'floor' ? 0 : b.h / 2,
  })
  if (held) later(() => spill(game, b, held, owner, reaction, dx, dz))
  else if (b.kind !== 'floor') paint(game, owner, b, spell, Math.max(1, b.w * 0.36), Math.atan2(dx, dz))
  if (b.falls) topple(game, b, owner, dx, dz)
}

// Send a cask off along the blow.
function bowl(game: Game, b: Block, held: Reagent, owner: string, dx: number, dz: number) {
  const d = Math.hypot(dx, dz)
  // A blow from straight above rolls it towards the open middle.
  const out = Math.hypot(b.x, b.z)
  const way = d > 0.01 ? { dx: dx / d, dz: dz / d } : { dx: -b.x / out, dz: -b.z / out }
  const spell = RAW[held]
  game.damage[b.id] = b.hp + 1
  emit(game, 'bowl', owner, b, spell, { ...way, r: 0.8, y: b.h / 2, charge: 0.6, value: 9 })
  ecs(game).spawnMark({
    x: b.x,
    z: b.z,
    ...way,
    id: ++game.seq,
    owner,
    kind: 'cask',
    spell,
    color: RECIPES[spell].color,
    r: CASK.r,
    life: CASK.life,
    duration: CASK.life,
    power: CASK.power,
    heavy: false,
    charge: 0.3,
  })
}

// Tall cover comes down across its long side. Whoever broke it owns the
// crush, so a rack can be dropped on a pack, or by a brute on the team.
const CRUSH = 55
const AMBER = '#ffb53d'
function topple(game: Game, b: Block, owner: string, dx: number, dz: number) {
  const way = falling(b, dx, dz)
  const reach = b.d / 2 + b.h * 0.45
  const at = clampTarget(game, { x: b.x + way.x * reach, z: b.z + way.z * reach })
  ecs(game).spawnMark({
    ...at,
    id: ++game.seq,
    owner,
    kind: 'quake',
    spell: 'ink',
    color: AMBER,
    r: b.w * 0.55,
    life: FALL,
    duration: FALL,
    dx: way.x,
    dz: way.z,
    power: CRUSH,
    heavy: true,
    charge: 0.4,
  })
}

// What comes out of a broken prop belongs to whoever broke it, so a monster's
// blow turns one on the team. It lands like any other strike: it leaves its
// element on the ground, marks what it hits and can break the next prop.
const RAW = { water: 'x', fire: 'b', spark: 'y', growth: 'a' } as const satisfies Record<Reagent, Spell>
const SPILL = { power: 20, r: 2.1, blast: 40, reach: 2.8 }
function spill(
  game: Game,
  b: Block,
  held: Reagent,
  owner: string,
  reaction: Reaction | undefined,
  dx: number,
  dz: number,
) {
  const spell = reaction ?? RAW[held]
  const power = reaction ? SPILL.blast : SPILL.power
  land(
    game,
    b,
    {
      owner,
      spell,
      reaction,
      planned: !!reaction,
      power,
      heavy: !!reaction,
      charge: 0.3,
      dx,
      dz,
      spare: true,
    },
    reaction ? SPILL.reach : SPILL.r,
  )
}

// Every point of damage to a Horde monster passes through here: affinity
// first, then plating, then the opening a crack leaves behind. The verdict
// stays in a scratch slot so the crowd path allocates nothing.
let met: Matchup
const hit: Hit = { owner: '', spell: 'ink', reaction: undefined, direct: false, power: 0, dx: 0, dz: 0 }
function ward(
  game: Game,
  owner: string,
  target: Combatant,
  kind: EnemyKind,
  power: number,
  spell: Spell,
  dx: number,
  dz: number,
  reaction: Reaction | undefined,
  direct: boolean,
) {
  met = versus(kind, spell, reaction)
  if (met) power *= met === 'weak' ? WEAK_BOOST : immune(kind, reagent(spell)) ? 0 : RESIST_SCALE
  if (!isBoss(kind) && climateOf(game) === 'dark' && inLight(game, target)) power *= WEATHER.dark.lit
  // A boss gimmick may reshape the hit, or seal the body against plating and marks.
  hit.owner = owner
  hit.spell = spell
  hit.reaction = reaction
  hit.direct = direct
  hit.power = power
  hit.dx = dx
  hit.dz = dz
  const sealed = bossWard(game, target, hit)
  power = hit.power
  // A sealed hit reads as resisted, whatever the element.
  if (sealed) {
    met = 'resist'
    return power
  }
  // A blast spends every mark it touches. The next one needs a fresh primer.
  if (reaction && target.mark) {
    target.mark = undefined
    target.markTime = 0
  }
  if (!(target.armor! > 0)) return target.exposed! > 0 ? power * EXPOSED_BOOST : power
  if (!reaction) power *= horde[game.difficulty].glance
  target.armor! -= reaction ? power : met === 'weak' ? power / 2 : 0
  if (target.armor! > 0) return power
  crack(game, owner, target, spell, dx, dz)
  return power
}

// Plating breaks: the body is stunned and exposed until it rearms.
export function crack(game: Game, owner: string, target: Combatant, spell: Spell, dx: number, dz: number) {
  const foe = target.kind === 'player' || target.kind === 'roach' ? undefined : enemies[target.kind]
  target.armor = 0
  target.exposed = EXPOSED_SECONDS
  target.stun = Math.max(target.stun, foe && 'crackStun' in foe ? foe.crackStun : CRACK_STUN)
  if (foe && 'rearm' in foe) target.rearm = foe.rearm
  emit(game, 'crack', owner, target, spell, {
    target: target.id,
    dx,
    dz,
    y: target.y + target.scale,
    r: target.scale,
  })
  if (mods(game).shards && foe) later(() => scatter(game, owner, target))
}

// Shatter: broken plating flies at the plating around it, which may break in
// turn. Each body has only the one coat to lose, so it always ends.
const SHARDS = { reach: 5, armor: 45, power: 16 }
function scatter(game: Game, owner: string, from: Combatant) {
  const { reach, armor, power } = SHARDS
  for (const to of ecs(game).monsters) {
    const d = distance(from, to)
    if (to === from || to.hp <= 0 || to.invuln > 0 || d > reach || bossSealed(game, to)) continue
    const dx = (to.x - from.x) / (d || 1),
      dz = (to.z - from.z) / (d || 1)
    emit(game, 'shard', owner, from, 'ink', { target: to.id, dx, dz, r: d, y: from.y + from.scale })
    if (to.armor! > 0 && (to.armor! -= armor) <= 0) crack(game, owner, to, 'ink', dx, dz)
    hurt(game, owner, to, power, 'ink', dx, dz)
  }
}

function hurtFast(
  game: Game,
  world: CombatWorld,
  map: Layout | undefined,
  source: Actor | undefined,
  ownerAllied: boolean,
  side: number,
  owner: string,
  target: Combatant,
  power: number,
  spell: Spell,
  dx: number,
  dz: number,
  silent?: boolean,
  strike?: Strike,
  shock?: boolean,
  reaction?: Reaction,
) {
  if (target.hp <= 0 || target.invuln > 0 || power <= 0) return
  if (game.mode === 'training' && target.kind === 'player') {
    // Tutorial encounters can hurt, but the player can always finish the lesson.
    if (!game.tutorial || owner === target.id) return
    power = Math.min(power, target.hp - 1)
    if (power <= 0) return
  }
  const kind = target.kind
  const fighter = kind === 'roach' ? undefined : world.fighter(target.id)
  const friendly = owner === target.id || friend(side, ownerAllied, target)
  // The stage takes no side in Versus. What it does to a rival belongs to whoever
  // put them there, and by itself it leaves them on their feet.
  const stage = game.mode === 'pvp' && !source && !!fighter && owner.startsWith('mob-')
  if (stage) {
    source = blame(game, fighter)
    if (source) owner = source.id
    else if ((power = Math.min(power, target.hp - 1)) <= 0) return
  }
  if (friendly) {
    if (
      !fighter ||
      target.kind !== 'player' ||
      game.phase !== 'playing' ||
      (fighter.backlashUntil ?? 0) > game.time
    )
      return
    // Share one accident window across a fan, ricochets and delayed pulses.
    power = target.id === owner ? Math.min(12, power * 0.18) : Math.min(16, power * 0.28)
    fighter.backlashUntil = game.time + 0.72
  }
  const warded = kind !== 'roach' && kind !== 'player' && game.mode === 'horde'
  const duel = game.mode === 'pvp' && !friendly
  if (warded) power = ward(game, owner, target, kind, power, spell, dx, dz, reaction, !silent)
  else if (fighter && !friendly && game.mode === 'horde')
    power *= canRevive(game) ? REVIVE.harm : REVIVE.alone
  // In the Lamp House light finds a rival as it finds a monster.
  else if (duel && climateOf(game) === 'dark' && inLight(game, target)) power *= WEATHER.dark.lit
  const value = Math.min(target.hp, power)
  target.hp -= value
  if (!friendly) {
    if (fighter && !stage) {
      fighter.lastHit = owner
      fighter.lastHitAt = game.time
    }
    if (source) source.damage += value
  }
  if ((warded && !friendly) || duel) pay(game, target, value)
  if (target.kind === 'roach') {
    if (target.hp > 0) return
    if (source) {
      source.kills++
      source.swarmKills = (source.swarmKills ?? 0) + 1
    }
    // Keep every KO and point of damage, but sample debris and paint.
    // A single spin can otherwise evict the entire arena history.
    const groups = world.splats
    const previous = groups.get(owner)
    if (previous?.spell === spell && previous.value && previous.value < 48) {
      previous.value++
      return
    }
    const event = emit(game, 'death', owner, target, spell, {
      small: true,
      value: 1,
      dx,
      dz,
      y: target.y,
      r: 0.35,
    })
    groups.set(owner, event)
    if (map ? tileAtXY(game, map, target.x, target.z) : tileAt(game, target))
      paint(game, owner, target, spell, 0.45, Math.atan2(dx, dz), true)
    return
  }
  if (!silent && !friendly && fighter && source?.kind === 'player' && strike && value > 0)
    contactStop(game, fighter, strike, power, dx, dz)
  if (!silent)
    emit(game, 'hit', owner, target, spell, {
      target: target.id,
      dx,
      dz,
      y: target.y + target.scale,
      value,
      friendly,
      ...(shock && { shock }),
      ...(warded && met && { [met]: true }),
      ...(game.tutorial &&
        strike && {
          castSpell: strike.castSpell ?? spell,
          hazard: strike.hazard,
          heavy: strike.heavy,
          charge: strike.charge,
        }),
    })
  if (target.hp > 0) return
  if (fighter) {
    fighter.deaths++
    fighter.respawn =
      game.mode === 'training' && !fighter.bot
        ? 2
        : game.mode === 'pvp'
          ? canRevive(game, fighter)
            ? REVIVE.away
            : 3
          : 0
    fighter.attack = null
    fighter.charge = 0
    fighter.windup = 0
    fighter.falls = (fighter.falls ?? 0) + 1
    fighter.queue = []
    fighter.combo = fighter.comboUntil = fighter.buffered = undefined
    if (reaction) fighter.boiled = true
  }
  // A prop has no fighter row, so felling one scores no kill.
  if (source && !friendly && fighter) source.kills++
  // The body leaves the match on the next tick, so the event carries its
  // throw: which way it is flying and how fast.
  const speed = Math.hypot(target.vx, target.vz)
  emit(game, 'death', owner, target, spell, {
    target: target.id,
    dx: speed > 1 ? target.vx / speed : dx,
    dz: speed > 1 ? target.vz / speed : dz,
    value: speed,
    y: target.y,
    r: target.scale * 2,
    friendly,
    ...(isBoss(kind) && { heavy: true }),
  })
  if (map ? tileAtXY(game, map, target.x, target.z) : tileAt(game, target))
    paint(game, owner, target, spell, target.scale * 3.2, Math.atan2(dx, dz), true)
  if (kind === 'player' || friendly) return
  if (fighter?.elite) for (const mate of world.team) restore(game, mate, ELITE_HEAL * mate.maxHp)
  // Fire or a reaction sets a Wick off for whoever felled it. Water douses it.
  // Under Wildfire anything still burning goes the same way.
  const species = enemies[kind as EnemyKind]
  const spreads = !!fighter && mods(game).wildfire
  const wick = 'burst' in species && (reaction || reagent(spell) === 'fire')
  if (wick || (spreads && target.burn > 0)) {
    const power = 'burst' in species ? species.burst : WILDFIRE.power
    const r = 'burst' in species ? species.reach : WILDFIRE.r
    const { dx, dz } = target
    const strike: Strike = { owner, spell: 'bb', heavy: false, charge: 0.3, power, dx, dz, spare: true }
    later(() => land(game, target, strike, r))
  }
  // The fire it leaves is its own, so it burns the team.
  if (spreads && tileAt(game, target))
    later(() => placeField(game, paint(game, target.id, target, 'bb', WILDFIRE.pool)))
}

// The burst of an ordinary creature under Wildfire, and the fire left behind.
const WILDFIRE = { power: 26, r: 2.4, pool: 1.6 }
// Bounty: the share of health an elite's fall returns to each teammate.
const ELITE_HEAL = 0.2

// Blasts wait until the strike that set them off has finished, then go off
// in order. One that fells another Wick joins the same pass, so a packed
// line resolves in one loop and every Wick blows at most once.
// Volatile Ink's cascades and Wildfire's fires wait their turn here too.
const kindled: (() => void)[] = []
let lighting = false
function later(fn: () => void) {
  kindled.push(fn)
}
export function blasts() {
  if (lighting || !kindled.length) return
  lighting = true
  try {
    for (let i = 0; i < kindled.length; i++) kindled[i]()
  } finally {
    kindled.length = 0
    lighting = false
  }
}

export function hurt(
  game: Game,
  owner: string,
  target: Combatant,
  power: number,
  spell: Spell,
  dx: number,
  dz: number,
  opts?: { silent?: boolean; strike?: Strike; shock?: boolean; reaction?: Reaction },
) {
  if (target.hp <= 0 || target.invuln > 0 || power <= 0) return
  const world = ecs(game)
  const source = world.fighter(owner)
  const side = sideOf(game, source)
  const sourceBody = source ?? world.body(owner)
  const ownerAllied = sourceBody ? sourceBody.kind === 'player' : !owner.startsWith('mob-')
  hurtFast(
    game,
    world,
    undefined,
    source,
    ownerAllied,
    side,
    owner,
    target,
    power,
    spell,
    dx,
    dz,
    opts?.silent,
    opts?.strike,
    opts?.shock,
    opts?.reaction ?? opts?.strike?.reaction,
  )
  blasts()
}

export function restore(game: Game, source: Combatant, amount: number, silent = false, castSpell?: Spell) {
  if (source.hp <= 0 || source.hp >= source.maxHp) return
  const value = Math.min(source.maxHp - source.hp, amount)
  source.hp += value
  if (!silent)
    emit(game, 'heal', source.id, source, 'a', {
      target: source.id,
      value,
      y: source.y + 1,
      castSpell: game.tutorial ? castSpell : undefined,
    })
}

type PreparedField = {
  field: Field
  source: Actor | undefined
  side: number
  ownerAllied: boolean
  strength: number
  minR2: number
  maxR2: number
  isSteam: boolean
  isHeal: boolean
  isWater: boolean
  // The team's own fire or live floor turns on it, under a card that says so.
  live: boolean
}

export type PreparedFields = {
  pvp: boolean
  playerFields: PreparedField[]
  playerCount: number
  playerMinX: number
  playerMaxX: number
  playerMinZ: number
  playerMaxZ: number
  mobFields: PreparedField[]
  mobCount: number
  mobMinX: number
  mobMaxX: number
  mobMinZ: number
  mobMaxZ: number
}

const preparedPool: PreparedField[] = []
const preparedPlayer: PreparedField[] = []
const preparedMob: PreparedField[] = []
const preparedState: PreparedFields = {
  pvp: false,
  playerFields: preparedPlayer,
  playerCount: 0,
  playerMinX: 0,
  playerMaxX: 0,
  playerMinZ: 0,
  playerMaxZ: 0,
  mobFields: preparedMob,
  mobCount: 0,
  mobMinX: 0,
  mobMaxX: 0,
  mobMinZ: 0,
  mobMaxZ: 0,
}

export function prepareFields(game: Game, world = ecs(game)): PreparedFields {
  const fields = game.fields
  const pvp = game.mode === 'pvp'
  const { sparks, everburn } = mods(game)
  preparedState.pvp = pvp
  let pc = 0,
    pMinX = Infinity,
    pMaxX = -Infinity,
    pMinZ = Infinity,
    pMaxZ = -Infinity
  let mc = 0,
    mMinX = Infinity,
    mMaxX = -Infinity,
    mMinZ = Infinity,
    mMaxZ = -Infinity
  let poolIdx = 0
  const time = game.time
  for (let i = fields.length - 1; i >= 0; i--) {
    const p = fields[i]
    const kind = p.kind
    if (kind === 'growth') continue
    const remaining = p.duration - (time - p.time)
    if (remaining <= 0) continue
    const isSteam = kind === 'steam'
    const isHeal = kind === 'heal'
    const isWater = kind === 'water'
    const strength = kind === 'fire' ? fireHeat(remaining) : kind === 'storm' ? 1 : 0
    const source = strength > 0 || pvp ? world.fighter(p.owner) : undefined
    let ownerAllied = false
    if (!pvp) {
      const sourceBody = source ?? world.body(p.owner)
      ownerAllied = sourceBody ? sourceBody.kind === 'player' : !p.owner.startsWith('mob-')
    }
    const live = ownerAllied && ((sparks && kind === 'storm') || (everburn && kind === 'fire'))
    const forPlayer = pvp || isSteam || live || (ownerAllied ? isHeal : !isHeal)
    const forMob = pvp || isSteam || (ownerAllied ? !isHeal : isHeal)
    if (!forPlayer && !forMob) continue
    let entry = preparedPool[poolIdx]
    if (!entry) {
      entry = {
        field: p,
        source,
        side: sideOf(game, source),
        ownerAllied,
        strength,
        minR2: 0,
        maxR2: 0,
        isSteam,
        isHeal,
        isWater,
        live,
      }
      preparedPool[poolIdx] = entry
    } else {
      entry.field = p
      entry.source = source
      entry.side = sideOf(game, source)
      entry.ownerAllied = ownerAllied
      entry.strength = strength
      entry.isSteam = isSteam
      entry.isHeal = isHeal
      entry.isWater = isWater
      entry.live = live
    }
    poolIdx++
    const maxR = p.r * REACH.max
    const minR = p.r * REACH.min
    entry.maxR2 = maxR * maxR
    entry.minR2 = minR * minR
    const fx0 = p.x - maxR,
      fx1 = p.x + maxR,
      fz0 = p.z - maxR,
      fz1 = p.z + maxR
    if (forPlayer) {
      preparedPlayer[pc++] = entry
      if (fx0 < pMinX) pMinX = fx0
      if (fx1 > pMaxX) pMaxX = fx1
      if (fz0 < pMinZ) pMinZ = fz0
      if (fz1 > pMaxZ) pMaxZ = fz1
    }
    if (forMob) {
      preparedMob[mc++] = entry
      if (fx0 < mMinX) mMinX = fx0
      if (fx1 > mMaxX) mMaxX = fx1
      if (fz0 < mMinZ) mMinZ = fz0
      if (fz1 > mMaxZ) mMaxZ = fz1
    }
  }
  preparedState.playerCount = pc
  preparedState.playerMinX = pMinX
  preparedState.playerMaxX = pMaxX
  preparedState.playerMinZ = pMinZ
  preparedState.playerMaxZ = pMaxZ
  preparedState.mobCount = mc
  preparedState.mobMinX = mMinX
  preparedState.mobMaxX = mMaxX
  preparedState.mobMinZ = mMinZ
  preparedState.mobMaxZ = mMaxZ
  return preparedState
}

export function tickPaintPrepared(
  game: Game,
  world: CombatWorld,
  a: Combatant,
  dt: number,
  prepared?: PreparedFields,
  map?: Layout,
  sub?: SubsidenceCache,
) {
  let heal = false,
    harm: PreparedField | undefined,
    intensity = 0
  if (prepared) {
    const isPlayer = a.kind === 'player'
    const count = isPlayer ? prepared.playerCount : prepared.mobCount
    if (count > 0) {
      const ax = a.x,
        az = a.z
      const inBox = isPlayer
        ? ax >= prepared.playerMinX &&
          ax <= prepared.playerMaxX &&
          az >= prepared.playerMinZ &&
          az <= prepared.playerMaxZ
        : ax >= prepared.mobMinX && ax <= prepared.mobMaxX && az >= prepared.mobMinZ && az <= prepared.mobMaxZ
      if (
        inBox &&
        (a.kind === 'roach' || a.y - (sub ? groundFromGrid(sub, ax, az) : ground(game, a)) <= 0.6)
      ) {
        const list = isPlayer ? prepared.playerFields : prepared.mobFields
        for (let i = 0; i < count; i++) {
          const entry = list[i]
          const p = entry.field
          const dx = ax - p.x,
            dz = az - p.z
          const d2 = dx * dx + dz * dz
          if (d2 > entry.maxR2) continue
          if (d2 > entry.minR2 && Math.sqrt(d2) > p.r * outline(p, Math.atan2(dx, dz))) continue
          if (entry.isSteam) {
            a.burn = 0
            continue
          }
          const isOpposed = entry.live || !friend(entry.side, entry.ownerAllied, a)
          if (!isOpposed) {
            if (entry.isHeal) heal = true
          } else {
            if (entry.isWater && a.invuln <= 0) a.slow = Math.max(a.slow, 0.55)
            if (entry.strength > intensity) {
              harm = entry
              intensity = entry.strength
            }
          }
        }
      }
    }
  }
  if (heal) restore(game, a, 4 * dt, true)
  if (a.fieldHeat !== undefined) a.fieldHeat = undefined
  if (harm) {
    const p = harm.field
    const before = a.hp
    // Such ground belongs to nobody, so it is a hazard and not friendly fire.
    const stray = harm.live && a.kind === 'player'
    hurtFast(
      game,
      world,
      map,
      stray ? undefined : harm.source,
      harm.ownerAllied && !stray,
      harm.side,
      stray ? '' : p.owner,
      a,
      (stray ? 2.2 : 8) * intensity * dt,
      p.spell,
      0,
      0,
      true,
    )
    if (p.kind === 'fire' && a.hp < before) a.fieldHeat = intensity
  }
  if (a.burn > 0) {
    const source = world.fighter(a.burnBy)
    const sourceBody = source ?? world.body(a.burnBy)
    const ownerAllied = sourceBody ? sourceBody.kind === 'player' : !a.burnBy.startsWith('mob-')
    hurtFast(
      game,
      world,
      map,
      source,
      ownerAllied,
      sideOf(game, source),
      a.burnBy,
      a,
      6 * Math.min(a.burn, dt),
      'b',
      0,
      0,
      true,
    )
  }
}

// Fresh pools have a short gameplay lifetime. The stain remains after drying.
// Only the strongest pool of a given kind applies, independent of frame rate.
// This is the unbatched form, for one body outside the status pass. Cards do
// not reach it.
export function tickPaint(game: Game, a: Combatant, dt: number) {
  let heal = false,
    harm: Field | undefined,
    intensity = 0
  if (game.fields.length && (a.kind === 'roach' || a.y - ground(game, a) <= 0.6)) {
    for (let i = game.fields.length - 1; i >= 0; i--) {
      const p = game.fields[i]
      const remaining = p.duration - (game.time - p.time)
      if (remaining <= 0 || !covers(p, a)) continue
      if (p.kind === 'steam') a.burn = 0
      if (p.kind === 'growth' || p.kind === 'steam') continue
      if (!opposed(game, p.owner, a)) {
        if (p.kind === 'heal') heal = true
      } else {
        if (p.kind === 'water' && a.invuln <= 0) a.slow = Math.max(a.slow, 0.55)
        const strength = p.kind === 'fire' ? fireHeat(remaining) : p.kind === 'storm' ? 1 : 0
        if (strength > intensity) {
          harm = p
          intensity = strength
        }
      }
    }
  }
  if (heal) restore(game, a, 4 * dt, true)
  a.fieldHeat = undefined
  if (harm) {
    const before = a.hp
    hurt(game, harm.owner, a, 8 * intensity * dt, harm.spell, 0, 0, { silent: true })
    if (harm.kind === 'fire' && a.hp < before) a.fieldHeat = intensity
  }
  if (a.burn > 0) hurt(game, a.burnBy, a, 6 * Math.min(a.burn, dt), 'b', 0, 0, { silent: true })
}

export type Strike = {
  owner: string
  spell: Spell
  power: number
  heavy: boolean
  charge: number
  dx: number
  dz: number
  hazard?: HazardKind
  reaction?: Reaction
  // Horde: the team set this reaction off on purpose. Monsters pay for it.
  planned?: boolean
  castSpell?: Spell
  surface?: Field
  // Nobody aimed it, so it never strays into the owner's team.
  spare?: boolean
  // One blow of a big mix. See works.ts.
  blow?: Blow
  // Where a blow that hauls bodies back brings them.
  home?: Point
}
function playerStrike(a: Actor, attack = a.attack): Strike {
  return {
    owner: a.id,
    spell: loaded(a, attack),
    heavy: attack === 'heavy',
    charge: a.charge,
    power: 0,
    dx: a.dx,
    dz: a.dz,
  }
}
function chain(
  game: Game,
  world: CombatWorld,
  map: Layout,
  source: Actor | undefined,
  ownerAllied: boolean,
  side: number,
  first: Combatant,
  strike: Strike,
  visited: Set<Combatant>,
) {
  const { owner, spell, power, planned } = strike
  const wet = strike.reaction === 'xy' || first.slow > 0
  let last = first
  const hasX = spell.includes('x')
  const count = (spell.includes('yy') ? 4 : hasX ? 2 : 1) + (wet ? 2 : 0)
  const bodies = world.bodies
  const stunAll = hasX || wet
  const baseRange = wet ? 7 : 5
  for (let i = 0; i < count; i++) {
    let next: Combatant | undefined,
      range = baseRange,
      range2 = range * range
    const lx = last.x,
      lz = last.z
    for (let j = 0; j < bodies.length; j++) {
      const enemy = bodies[j]
      if (enemy.hp <= 0 || enemy.invuln > 0 || enemy.id === owner) continue
      if (friend(side, ownerAllied, enemy)) continue
      if (visited.has(enemy)) continue
      const dx = enemy.x - lx,
        dz = enemy.z - lz
      const d2 = dx * dx + dz * dz
      if (d2 < range2) {
        range2 = d2
        range = Math.sqrt(d2)
        next = enemy
      }
    }
    if (!next) break
    const denom = range > 0.01 ? range : 0.01
    const dx = (next.x - lx) / denom
    const dz = (next.z - lz) / denom
    emit(game, 'chain', owner, last, spell, { target: next.id, dx, dz, r: range, y: last.y + last.scale })
    if (stunAll && next.invuln <= 0)
      next.stun = Math.max(next.stun, isBoss(next.kind) ? enemies[next.kind].chainStun : 0.45)
    hurtFast(
      game,
      world,
      map,
      source,
      ownerAllied,
      side,
      owner,
      next,
      power * 0.56 * Math.pow(0.86, i) * (planned && foe(next) ? PAYOFF : 1),
      spell,
      dx,
      dz,
      false,
      undefined,
      true,
      strike.reaction,
    )
    visited.add(next)
    last = next
  }
}

type ImpactCtx = {
  world: CombatWorld
  map: Layout
  source: Actor | undefined
  ownerAllied: boolean
  ownerIsWarrior: boolean
  side: number
  horde: boolean
  strike: Strike
  mods: Mods
  primer: boolean
  element: ReturnType<typeof reagent>
  electric: boolean
  eruption: boolean
  isHeal: boolean
  isWater: boolean
  isFire: boolean
  isSteam: boolean
  isTidal: boolean
  isDrain: boolean
  isRoot: boolean
  isPull: boolean
  isBurnPool: boolean
  clearsSlow: boolean
  isFrost: boolean
  isSoftHazard: boolean
  hasX: boolean
  lifts: boolean
  baseForce: number
  baseLiftVy: number
  baseLiftStun: number
  frostStun: number
  freezes: boolean
  waxed: boolean
  buoyant: boolean
  vivid: boolean
  launchUntil: number
  // A strip pushes along itself, and vines pull toward the caster.
  wash?: ReturnType<typeof form>
}

function strikeActor(
  game: Game,
  ctx: ImpactCtx,
  target: Combatant,
  dx: number,
  dz: number,
  strength: number,
  isOpposed: boolean,
) {
  if (target.hp <= 0) return false
  const { world, map, source, ownerAllied, ownerIsWarrior, side, strike } = ctx
  const { owner, spell, power, heavy, charge } = strike
  if (!isOpposed) {
    if (ctx.isSteam || reagent(spell) === 'water') target.burn = 0
    if (ctx.isHeal) {
      if (spell === 'xa')
        restore(
          game,
          target,
          (9 + 8 * charge + (heavy ? 3 : 0)) * strength * (strike.blow?.mend ?? 1),
          false,
          strike.castSpell ?? spell,
        )
      return false
    }
    if (target.kind !== 'player' || (owner === target.id && ownerIsWarrior)) return false
    const before = target.hp
    hurtFast(game, world, map, source, ownerAllied, side, owner, target, power * strength, spell, dx, dz)
    if (target.hp === before) return false
    // A glancing bounce makes a mistake legible without stun-locks, roots,
    // knockback collision damage, forced chains or lingering burns.
    const kick = Math.min(8, (before - target.hp) * 0.75)
    target.vx += dx * kick
    target.vz += dz * kick
    target.vy = Math.max(target.vy, kick * 0.5)
    return false
  }
  if (target.invuln > 0) return false
  const wet = target.slow > 0
  const isRoach = target.kind === 'roach'
  const resist =
    target.kind === 'player'
      ? world.fighter(target.id)?.role === 'warrior'
        ? 0.85
        : 1
      : target.kind === 'roach'
        ? roach.knockback
        : enemies[target.kind].knockback
  // A slime takes nothing from its own color: no harm, no shove and no mark.
  if (
    ctx.horde &&
    !strike.reaction &&
    !isRoach &&
    target.kind !== 'player' &&
    immune(target.kind as EnemyKind, ctx.element)
  ) {
    hurtFast(game, world, map, source, ownerAllied, ctx.side, owner, target, power * strength, spell, dx, dz)
    return false
  }
  let force = ctx.baseForce * strength * resist
  const warded = ctx.horde && !isRoach && target.kind !== 'player'
  const damage = power * strength * (warded && strike.planned ? PAYOFF : 1)
  const electric = ctx.electric
  // Only a plain elemental hit primes a monster. See ward for the blast.
  if (warded && ctx.element && !strike.reaction && !bossSealed(game, target)) {
    target.mark = ctx.element
    target.markTime = ctx.vivid ? Math.max(WEATHER.vivid.mark, ctx.mods.mark) : ctx.mods.mark
  }
  if (ctx.isWater) {
    force *= ctx.isTidal ? 2 : 1.4
    // Water sets hard on a dry body. One already soaked stays loose, so a
    // steady stream never holds a monster still.
    if (ctx.freezes && warded && !wet && !isBoss(target.kind) && !(target as Actor).prop)
      target.stun = Math.max(target.stun, WEATHER.freeze.seconds * resist)
    target.slow = Math.max(target.slow, 1.7)
    target.burn = 0
  }
  if (ctx.isSteam) {
    target.burn = target.slow = 0
    force *= 1.4
  }
  if (ctx.isFire) {
    target.burnBy = owner
    target.burn = Math.max(target.burn, ctx.isBurnPool ? 2.4 : 1.6)
    target.slow = 0
  }
  // Affinity and plating decide what a Horde monster gives back. See below.
  const drains = ctx.isDrain && source
  if (drains && !warded)
    restore(game, source, Math.min(target.hp, damage) * (isRoach ? 0.012 : 0.19), isRoach)
  if (ctx.isRoot) target.root = Math.max(target.root, 1.2 * resist)
  if (electric && (wet || ctx.hasX)) target.stun = Math.max(target.stun, 0.5 * resist)
  if (ctx.clearsSlow) target.slow = 0
  if (ctx.primer) force *= 0.15
  if (ctx.isFrost) {
    target.stun = Math.max(target.stun, ctx.frostStun * resist)
    target.slow = Math.max(target.slow, 2.4)
    force *= 0.1
  }
  if (ctx.isSoftHazard) force *= 0.32
  if (ctx.eruption) force = Math.min(36, force * 1.55 + 6 * resist)
  const blow = strike.blow
  if (blow?.push !== undefined) force *= blow.push
  if (ctx.isPull) force = -Math.abs(force) * 1.35
  else if (ctx.wash === 'vines') force *= heavy ? -0.25 : -1
  if (target.kind === 'player') force *= ctx.mods.shove
  const slides = ctx.waxed && skids(game, target)
  if (game.shift && flung(game, target)) force *= WEATHER.loose.shove
  if (
    Math.abs(force) > (slides ? WEATHER.lane.least : 7.6) &&
    ctx.wash !== 'stream' &&
    !(isRoach && damage >= target.hp)
  ) {
    const lane = target.kind === 'player' ? DUEL.lane : WEATHER.lane
    const until = slides ? Math.max(ctx.launchUntil, game.time + lane.seconds) : ctx.launchUntil
    target.launch = { owner, spell, until }
    // A wall slam belongs to the blast that threw the body.
    if (ctx.horde && strike.reaction) target.launch.reaction = strike.reaction
  }
  target.vx += dx * force
  target.vz += dz * force
  if (ctx.lifts) {
    target.vy = Math.max(target.vy, ctx.baseLiftVy * resist * (blow?.lift ?? 1))
    target.stun = Math.max(target.stun, ctx.baseLiftStun * resist)
  }
  // Off its feet under water, it goes up slowly and comes down slower. It takes
  // a blow that lifts to do that to a fighter, or light hits would hold one up.
  if (ctx.buoyant && target.launch && resist > 0 && floats(game, target)) {
    if (target.kind !== 'player') {
      target.launch.until = game.time + WEATHER.float.seconds
      target.vy = Math.max(target.vy, WEATHER.float.rise * Math.min(1, resist))
    } else if (ctx.lifts) {
      target.launch.until = game.time + DUEL.float.seconds
      target.vy = Math.min(DUEL.float.top, Math.max(target.vy, DUEL.float.rise))
    }
  }
  if (blow?.stun) target.stun = Math.max(target.stun, blow.stun * resist)
  // Every blow that lands knocks a monster off its stride. A stream only
  // shoves, or holding it would freeze whatever it touched.
  if (!isRoach && target.kind !== 'player' && ctx.wash !== 'stream' && !ctx.primer)
    target.stun = Math.max(target.stun, STAGGER * Math.min(1, resist))
  const before = target.hp
  hurtFast(
    game,
    world,
    map,
    source,
    ownerAllied,
    side,
    owner,
    target,
    damage,
    spell,
    dx,
    dz,
    false,
    strike,
    electric,
    strike.reaction,
  )
  if (drains && warded) restore(game, source, (before - target.hp) * 0.19)
  return electric
}

const foe = (target: Combatant) => target.kind !== 'player' && target.kind !== 'roach'
// A Horde monster reacts to the team's fresh mark, not to a lingering status.
function trigger(spell: Spell, target: Combatant, marks: boolean, ownerAllied: boolean) {
  if (!marks || !foe(target)) return statusMix(spell, target)
  if (ownerAllied) return markMix(spell, target)
}
// Horde: the first marked monster this hit would land on and set off. The
// test is the one impact applies to the plain strike, splash and all.
function fuse(game: Game, p: Point, strike: Strike, r: number, sweep: boolean, primary?: Combatant) {
  // Props carry marks too.
  const fighters = ecs(game).roster
  const splash = strike.hazard ? r : splashRadius(strike.spell, r)
  let drawn: Footprint | undefined
  for (let i = 0; i < fighters.length; i++) {
    const actor = fighters[i]
    if (!actor.mark || actor === primary || actor.hp <= 0 || actor.invuln > 0 || actor.dash > 0) continue
    if (!markMix(strike.spell, actor)) continue
    const margin = radius(actor)
    if (sweep) {
      const dx = actor.x - p.x,
        dz = actor.z - p.z
      const d = Math.sqrt(dx * dx + dz * dz)
      if (d > splash + margin || (d > 0.01 && dx * strike.dx + dz * strike.dz < 0.23 * d)) continue
    } else {
      drawn ??= { x: p.x, z: p.z, r: splash, spell: strike.spell, turn: Math.atan2(strike.dx, strike.dz) }
      if (!covers(drawn, actor, margin)) continue
    }
    if (splash < 2 && obstacle(game, p, actor)) continue
    return actor
  }
}

// Whether cover keeps a blast this wide off whoever is behind it. A big one goes
// round. Between rivals on a page stood on its edge every ledge is worth having,
// so there it stops a sweep or a blast as it stops a shot.
const edge = (game: Game) => game.mode === 'pvp' && upright(game)
const shelters = (game: Game, r: number) => r < 2 || edge(game)
// A blow called down inside a ledge goes off at its nearer face. From in there it
// would be sheltered from everybody, whoever is standing on it included.
function face(game: Game, p: Point): Point {
  if (!edge(game)) return p
  const b = layout(game).covers.find(
    (b) => !broken(game, b) && Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.z - b.z) <= b.d / 2,
  )
  if (!b) return p
  // Nobody is under the bottom row.
  const above = p.z < b.z || b.d > 1.2
  return { x: p.x, z: above ? b.z - b.d / 2 - 0.01 : b.z + b.d / 2 + 0.01 }
}

// Preview may be called for every rendered frame. Keep reaction selection
// pure, including the exact position and radius of a triggered pool.
function resolve(
  game: Game,
  p: Point,
  strike: Strike,
  r: number,
  primary?: Combatant,
  block?: Block,
  sweep = false,
) {
  // A mark is only a primer. The corresponding summon reacts at the moment
  // it lands, retaining its advertised footprint and impact time.
  const primer = RECIPES[strike.spell].summon && !strike.hazard
  let field: Field | undefined
  let lit: Combatant | undefined
  if (!primer) {
    const world = ecs(game)
    const marks = game.mode === 'horde'
    const sourceBody = world.body(strike.owner)
    const ownerAllied = sourceBody ? sourceBody.kind === 'player' : !strike.owner.startsWith('mob-')
    const surface = !strike.reaction && surfaceMix(game, p, strike.spell)
    let primed = primary && primary.invuln <= 0 ? primary : undefined
    let status = primed && trigger(strike.spell, primed, marks, ownerAllied)
    const loose = !surface && !strike.reaction && reagent(strike.spell)
    if (loose && !status && marks && ownerAllied) {
      // A splash, a sweep or a hazard that washes over a marked monster sets
      // it off just as a direct hit would.
      lit = fuse(game, p, strike, r, sweep, primary)
      if (lit) {
        primed = lit
        status = markMix(strike.spell, lit)
      }
    }
    if (loose && !status && !primary && !block) {
      // Sweeps and ground bursts can catch a soaked fighter even after
      // they have stepped out of the water.
      const map = layout(game)
      const side = sideOf(game, world.fighter(strike.owner))
      const bodies = world.bodies
      const px = p.x,
        pz = p.z
      const checkObs = shelters(game, r)
      const eye = face(game, p)
      for (let i = 0; i < bodies.length; i++) {
        const actor = bodies[i]
        if (actor.hp <= 0 || actor.invuln > 0 || actor.id === strike.owner) continue
        if (friend(side, ownerAllied, actor)) continue
        // Horde monsters answer to their mark alone, which was settled above.
        if (marks && foe(actor)) continue
        const dx = actor.x - px,
          dz = actor.z - pz
        const lim = r + radius(actor)
        const d2 = dx * dx + dz * dz
        if (d2 > lim * lim) continue
        if (sweep) {
          const d = Math.sqrt(d2)
          if (dx * strike.dx + dz * strike.dz < 0.23 * d) continue
        }
        if (checkObs && obstacle(game, eye, actor, map)) continue
        primed = actor
        status = statusMix(strike.spell, actor)
        if (status) break
      }
    }
    const reaction = strike.reaction || (surface && surface.reaction) || status
    if (reaction) {
      // Horde pays out for a plan: the team's own shot into a prepared pool
      // or a marked monster. Chance collisions keep the modest bonus.
      const planned = marks && ownerAllied && !strike.reaction && (!!surface || foe(primed!))
      if (surface) {
        field = surface.field
        if (field === strike.surface) {
          p = field
          r = Math.max(r, field.r)
        }
      }
      strike = {
        ...strike,
        castSpell: strike.castSpell ?? strike.spell,
        spell: reaction,
        reaction,
        power: strike.power * REACTION_BOOST,
      }
      if (planned) strike.planned = true
      if (!strike.hazard) r = Math.max(r, reaction === 'xb' ? 1.8 : 2.2)
    }
  }
  const splash = strike.hazard ? r : splashRadius(strike.spell, r)
  const links = field?.kind === 'water' && strike.reaction === 'xy' ? connectedWater(game, field) : []
  return { p, strike, primer, field, splash, links, lit }
}

function context(game: Game, world: CombatWorld, map: Layout, strike: Strike, isPrimer: boolean): ImpactCtx {
  const { owner, spell, heavy, charge, hazard } = strike
  const source = world.fighter(owner)
  const side = sideOf(game, source)
  const sourceBody = source ?? world.body(owner)
  const ownerAllied = sourceBody ? sourceBody.kind === 'player' : !owner.startsWith('mob-')
  const ownerIsWarrior = source?.role === 'warrior'
  const element = isPrimer ? undefined : reagent(spell)
  const electric =
    element === 'spark' ||
    (!strike.reaction &&
      (hazard === 'bolt' || ((hazard === 'bloom' || hazard === 'vortex') && spell.includes('y'))))
  const eruption = hazard === 'quake' || hazard === 'meteor' || hazard === 'nova'
  const card = mods(game)
  return {
    world,
    map,
    source,
    ownerAllied,
    ownerIsWarrior,
    side,
    horde: game.mode === 'horde',
    strike,
    mods: card,
    primer: isPrimer,
    element,
    electric,
    eruption,
    isHeal: pool(spell) === 'heal',
    isWater: element === 'water',
    isFire: element === 'fire',
    isSteam: steams(spell),
    isTidal: spell === 'xx',
    isDrain: spell === 'a' || spell === 'aa' || hazard === 'bloom',
    isRoot: spell === 'aa' || spell === 'ba' || hazard === 'bloom',
    isPull: spell === 'ya' || (heavy && ownerAllied && !isPrimer && card.hole),
    isBurnPool: pool(spell) === 'burn',
    clearsSlow: strike.reaction === 'xy' || strike.reaction === 'xa',
    isFrost: hazard === 'frost' && !strike.reaction,
    isSoftHazard: hazard === 'bloom' || hazard === 'vortex',
    hasX: spell.includes('x'),
    lifts: eruption || spell === 'xx' || (heavy && !isPrimer && !hazard),
    baseForce: heavy ? 11 + 10 * charge : 8 + 5 * charge,
    baseLiftVy: (eruption ? 6.2 : 2.5) + 4 * charge,
    baseLiftStun: 0.13 + 0.16 * charge,
    frostStun: 0.52 + charge * 0.36,
    freezes: element === 'water' && !strike.reaction && freezing(game),
    waxed: slippery(game),
    buoyant: climateOf(game) === 'float',
    vivid: climateOf(game) === 'vivid',
    launchUntil: game.time + (eruption ? 0.9 : 0.58),
  }
}

// Only a reaction in the world can open a follow-up. A mixed pair cast
// straight from the palette doesn't qualify. A finisher can't reload itself.
function openCombo(game: Game, a: Actor | undefined, pair: Reaction, cast: Spell) {
  if (!a || a.kind !== 'player' || a.hp <= 0 || comboOnly(cast)) return
  if (game.tutorial && game.tutorial.stage !== 'nova' && game.tutorial.stage !== 'duel') return
  a.comboUntil = game.time + COMBO_SECONDS
  a.combo = pair
}

export function impact(...args: Parameters<typeof land>) {
  land(...args)
  blasts()
}

// A single point of resolution for projectile, melee and slam damage. The
// primary target is pushed along the shot direction even on a grazing hit.
function land(
  game: Game,
  originPoint: Point,
  incoming: Strike,
  r: number,
  primary?: Combatant,
  block?: Block,
  sweep = false,
  y = ground(game, originPoint),
) {
  const { p, strike, primer, field, splash, links, lit } = resolve(
    game,
    originPoint,
    incoming,
    r,
    primary,
    block,
    sweep,
  )
  const world = ecs(game)
  if (field) world.remove([field])
  const map = layout(game)
  const { owner, spell, power, heavy, charge, dx, dz, hazard } = strike
  const ctx = context(game, world, map, strike, !!primer)
  const { source, side, ownerAllied, ownerIsWarrior, electric, eruption, element } = ctx
  const structural = power * (eruption ? 2.2 : 1)
  const paintRadius = Math.max(splash, pool(spell) ? 2 : heavy ? 1.75 : reagent(spell) ? 1.45 : 0.95)
  const center = sweep ? { x: p.x + dx * splash * 0.57, z: p.z + dz * splash * 0.57 } : p
  const turn = Math.atan2(dx, dz)
  const mark = { x: p.x, z: p.z, r: splash, spell, turn }
  const touched = links.length > 0 || electric ? new Set<Combatant>() : undefined
  let hit = !!block || !!strike.reaction
  let origin: Combatant | undefined
  if (strike.reaction) {
    openCombo(game, source, strike.reaction, incoming.castSpell ?? incoming.spell)
    emit(game, 'reaction', owner, center, spell, { r: splash, dx, dz, y, heavy, charge })
  }
  if (primary) {
    const primaryOpposed = primary.hp > 0 && primary.id !== owner && !friend(side, ownerAllied, primary)
    if (strikeActor(game, ctx, primary, dx, dz, 1, primaryOpposed)) origin = primary
    if (touched) touched.add(primary)
    hit = true
  }
  // One blow of a big mix may spare the middle, carry bodies one way, or
  // leave the floor alone.
  const blow = strike.reaction ? undefined : strike.blow
  const hollow = blow?.hollow ? (blow.hollow * splash) / blow.r : 0
  const ahead = blow?.way === 'ahead'
  const home = blow?.way === 'back' ? strike.home : undefined
  const bodies = world.bodies
  const px = p.x,
    pz = p.z
  const markMax = splash * REACH.max
  const markMin = splash * REACH.min
  const falloff = sweep ? 0.38 : 0.5
  const invSplash = 1 / splash
  const checkObs = shelters(game, splash)
  const eye = face(game, p)
  const skipSelf = ownerIsWarrior && spell !== 'xa'
  if (lit) {
    // The blast always catches the monster whose mark set it off, even where
    // the new outline falls short of the old one.
    const tdx = lit.x - px,
      tdz = lit.z - pz
    const d = Math.sqrt(tdx * tdx + tdz * tdz)
    const intensity = 1 - falloff * (d < splash ? d * invSplash : 1)
    if (strikeActor(game, ctx, lit, d > 0.01 ? tdx / d : dx, d > 0.01 ? tdz / d : dz, intensity, true))
      origin ??= lit
    if (touched) touched.add(lit)
  }
  for (let i = 0; i < bodies.length; i++) {
    const target = bodies[i]
    if (target === primary || target === lit || target.hp <= 0 || target.dash > 0) continue
    const isSelf = target.id === owner
    if (isSelf && skipSelf) continue
    const isPlayer = target.kind === 'player'
    const isOpposed = !isSelf && !friend(side, ownerAllied, target)
    if (!isOpposed && (!isPlayer || strike.spare)) continue
    // A blade sweeps a true arc. Everything else lands in the outline drawn
    // by its warning and by the ground it leaves behind.
    const tr = radius(target)
    const tdx = target.x - px,
      tdz = target.z - pz
    const d2 = tdx * tdx + tdz * tdz
    const maxR = (sweep ? splash : markMax) + tr
    if (d2 > maxR * maxR) continue
    const d = Math.sqrt(d2)
    if (!sweep) {
      const minR = markMin + tr
      if (d > minR && d - tr > splash * outline(mark, Math.atan2(tdx, tdz))) continue
    }
    const nx = d > 0.01 ? tdx / d : dx,
      nz = d > 0.01 ? tdz / d : dz
    if (sweep && nx * dx + nz * dz < 0.23) continue
    if (hollow && d + tr < hollow) continue
    if (checkObs && obstacle(game, eye, target, map)) continue
    const intensity = 1 - falloff * (d < splash ? d * invSplash : 1)
    if (
      home
        ? // The far end of a vine pulls hardest, so nobody flies past the caster.
          strikeActor(game, ctx, target, (home.x - target.x) / 8, (home.z - target.z) / 8, 1, isOpposed)
        : ahead
          ? strikeActor(game, ctx, target, dx, dz, intensity, isOpposed)
          : strikeActor(game, ctx, target, nx, nz, intensity, isOpposed)
    )
      origin ??= target
    if (touched) touched.add(target)
    hit = true
  }
  // A fighter straddling two pools only takes the first shock. Linked
  // pools get a smaller pulse without a second structural explosion.
  for (let li = 0; li < links.length; li++) {
    const { from, to } = links[li]
    world.remove([to])
    const d = distance(from, to)
    if (d > 0.01)
      emit(game, 'chain', owner, from, spell, {
        dx: (to.x - from.x) / d,
        dz: (to.z - from.z) / d,
        r: d,
        y: ground(game, from) + 0.36,
      })
    const surge = paint(game, owner, to, spell, to.r, to.turn)
    placeField(game, surge, ctx.horde)
    for (let i = 0; i < bodies.length; i++) {
      const target = bodies[i]
      if (target.hp <= 0 || target.dash > 0 || touched!.has(target)) continue
      if (!covers(surge, target, radius(target))) continue
      const gap = distance(to, target)
      const nx = gap > 0.01 ? (target.x - to.x) / gap : dx,
        nz = gap > 0.01 ? (target.z - to.z) / gap : dz
      const isOpposed = target.id !== owner && !friend(side, ownerAllied, target)
      if (!isOpposed && strike.spare) continue
      if (strikeActor(game, ctx, target, nx, nz, 0.55, isOpposed)) origin ??= target
      touched!.add(target)
      hit = true
    }
  }
  if (origin) chain(game, world, map, source, ownerAllied, side, origin, strike, touched!)
  if (ctx.mods.hole && heavy && ownerAllied && !primer && !ctx.isHeal && (!blow || blow.loud))
    swallow(game, ctx, center, splash)
  if (strike.planned) {
    if (source && ctx.mods.leech) restore(game, source, ctx.mods.leech)
    if (ctx.mods.cascade) cascade(game, world, p, strike)
  }
  if (block) fracture(game, block, owner, spell, structural * 1.22, dx, dz)
  const { structMeta, floors } = map
  const damageMap = game.damage
  for (let i = 0; i < structMeta.length; i++) {
    const m = structMeta[i]
    const b = m.block
    if (b === block || (damageMap[b.id] ?? 0) >= b.hp || !hasContactMeta(p, splash, m)) continue
    if (sweep && (b.x - px) * dx + (b.z - pz) * dz < 0) continue
    if (hollow && distance(b, p) < hollow) continue
    fracture(game, b, owner, spell, structural, dx, dz)
    hit = true
  }
  // A missed swipe cuts through air. Slams, lobs and delayed strikes hit
  // terrain even when everyone has dodged.
  if (sweep && !hit) return
  if (!blow?.quiet)
    emit(game, 'impact', owner, center, spell, {
      r: splash,
      dx,
      dz,
      y,
      heavy,
      charge,
      hazard,
      small: blow && !blow.loud ? true : undefined,
    })
  if (blow && !blow.lay && !blow.loud) return
  const stain = paint(game, owner, center, spell, sweep ? paintRadius * 0.67 : paintRadius, turn)
  if (!primer) placeField(game, stain, ctx.horde && !!strike.reaction)
  if (element === 'spark' && !hazard && !strike.reaction) answer(game, center, owner, power, dx, dz)
  if (element === 'spark' && !strike.reaction && ownerAllied && ctx.mods.sparks)
    electrify(game, { ...stain, r: Math.min(stain.r, 2) })
  if (!primer && (strike.reaction || (!sweep && splash >= WEATHER.echo.least)))
    echo(game, center, strike, splash)
  const floorLimit = paintRadius + 0.7
  const floorLimit2 = floorLimit * floorLimit
  const floorPower = structural * (heavy ? 1.1 : 0.65)
  const cx = center.x,
    cz = center.z
  for (let i = 0; i < floors.length; i++) {
    const b = floors[i]
    const fdx = cx - b.x
    if (fdx > floorLimit || fdx < -floorLimit) continue
    const fdz = cz - b.z
    if (fdz > floorLimit || fdz < -floorLimit) continue
    const d2 = fdx * fdx + fdz * fdz
    if (d2 > floorLimit2 || (damageMap[b.id] ?? 0) >= b.hp) continue
    const d = Math.sqrt(d2)
    const factor = 1 - (0.7 * d) / floorLimit
    fracture(game, b, owner, spell, floorPower * factor, dx, dz)
  }
}

// Black Hole: a heavy blow drags in whoever it did not reach, the team too.
// It holds a monster there for a moment. A player only stumbles towards it.
const HOLE = { reach: 5, pace: 3.4, top: 15, hold: 0.8, ours: 0.6 }
function swallow(game: Game, ctx: ImpactCtx, p: Point, splash: number) {
  const { owner, spell } = ctx.strike
  emit(game, 'swallow', owner, p, spell, { r: splash + HOLE.reach })
  for (const a of ctx.world.solid) {
    if (a.hp <= 0 || a.invuln > 0 || a.dash > 0 || (a as Partial<Actor>).prop || isBoss(a.kind)) continue
    const d = distance(a, p)
    if (d < 0.4 || d > splash + HOLE.reach || (a.kind !== 'player' && d < splash)) continue
    // Just fast enough to arrive.
    const ours = a.kind === 'player'
    const pull = (Math.min(HOLE.top, d * HOLE.pace) / d) * (ours ? HOLE.ours : 1)
    a.vx = (p.x - a.x) * pull
    a.vz = (p.z - a.z) * pull
    a.vy = Math.max(a.vy, 2.4)
    // Off their feet, or a player would stop it within a step.
    a.stun = Math.max(a.stun, ours ? 0.22 : HOLE.hold)
  }
}

// Ground a strip covers, measured from the caster. `margin` is a body's radius.
function along(strip: Lane, a: Point, dx: number, dz: number, p: Point, margin: number) {
  const x = p.x - a.x,
    z = p.z - a.z
  const ahead = x * dx + z * dz
  return (
    ahead > -margin * 0.5 &&
    ahead <= strip.length + margin &&
    Math.abs(x * dz - z * dx) <= strip.half + strip.spread * Math.max(0, ahead) + margin
  )
}

// Cover stops a strip. Trace its middle and report the block it ran into.
const STRIDE = 0.25
export function traceLane(game: Game, a: Actor, strip: Lane) {
  const { structMeta, blocks } = layout(game)
  const p = { x: a.x, z: a.z }
  for (let d = STRIDE; d <= strip.length; d += STRIDE) {
    p.x = a.x + a.dx * d
    p.z = a.z + a.dz * d
    for (const m of structMeta) {
      const b = m.block
      if (!hasContactMeta(p, 0.12, m) || broken(game, b)) continue
      if (b.gate !== undefined && !activeIn(game, blocks, b)) continue
      return { length: d, block: b }
    }
  }
  return { length: strip.length, block: undefined }
}

// What a strip sets off on its way: live pools of another element, then
// bodies that carry one. A lash stops at the first body it reaches.
function washTargets(game: Game, a: Actor, spell: Spell, strip: Lane, single: boolean) {
  const { dx, dz } = a
  const map = layout(game)
  const near = (p: Point, q: Point) => distance(a, p) - distance(a, q)
  const bodies = ecs(game)
    .bodies.filter(
      (b) =>
        b.hp > 0 &&
        b.dash <= 0 &&
        b.id !== a.id &&
        (!single || opposed(game, a.id, b)) &&
        along(strip, a, dx, dz, b, radius(b)) &&
        !obstacle(game, a, b, map),
    )
    .sort(near)
  if (single) bodies.length = Math.min(1, bodies.length)
  const stop = single && bodies.length ? distance(a, bodies[0]) : strip.length
  const element = reagent(spell)
  const pools = game.fields
    .filter(
      (f) =>
        !f.spent &&
        game.time - f.time < f.duration &&
        !!mix(element, reagent(f.spell)) &&
        distance(a, f) <= stop + f.r &&
        along(strip, a, dx, dz, f, f.r * 0.7) &&
        !obstacle(game, a, f, map),
    )
    .sort(near)
  return { bodies, pools }
}

// Where a charging strip would reach, and the first thing it would set off.
export function washPlan(game: Game, a: Actor) {
  const heavy = a.attack === 'heavy'
  const spell = loaded(a)
  const strip = a.role === 'mage' && a.kind === 'player' ? lane(spell, heavy, a.charge, a.scale) : undefined
  if (!strip) return
  strip.length = traceLane(game, a, strip).length
  const lash = form(spell, a.role, a.attack) === 'vines' && !heavy
  const { bodies, pools } = washTargets(game, a, spell, strip, lash)
  if (lash && bodies.length) strip.length = distance(a, bodies[0])
  if (pools.length) {
    const reaction = mix(reagent(spell), reagent(pools[0].spell))!
    return { strip, at: pools[0] as Point, r: Math.max(pools[0].r, 2.2), reaction }
  }
  for (const body of bodies) {
    if (body.invuln > 0 || !opposed(game, a.id, body)) continue
    const reaction = trigger(spell, body, game.mode === 'horde', true)
    if (reaction) return { strip, at: body as Point, r: 2.2, reaction }
  }
  const friendly =
    game.mode !== 'training' &&
    form(spell, a.role, a.attack) !== 'vines' &&
    bodies.some((b) => !opposed(game, a.id, b))
  return { strip, at: undefined, r: 0, reaction: undefined, friendly }
}

// A strip's own blows are small when it is held. What it sets off is not.
const washBlast = (heavy: boolean, charge: number) => (heavy ? 35 + 33 * charge : 20 + 18 * charge)

function wash(game: Game, a: Actor, strike: Strike, delivery: ReturnType<typeof form>, blast: number) {
  const { owner, spell, heavy, charge, dx, dz } = strike
  const world = ecs(game)
  const map = layout(game)
  const strip = lane(spell, heavy, charge, a.scale)!
  const { length, block } = traceLane(game, a, strip)
  strip.length = length
  const { bodies, pools } = washTargets(game, a, spell, strip, delivery === 'vines' && !heavy)
  const loud: Strike = { ...strike, power: blast }
  const live = game.fields
  for (const pool of pools) if (live.includes(pool)) land(game, pool, { ...loud, surface: pool }, 1.2)
  // A strip meets a shot of another element in the air and uses it up. That
  // is a shield, not a blast, or a boss's volley would turn against it.
  for (const orb of game.projectiles) {
    if (orb.life <= 0 || !opposed(game, orb.owner, a) || orb.y > a.y + 2.2) continue
    const reaction = mix(reagent(spell), reagent(orb.spell))
    if (!reaction || RECIPES[orb.spell].summon || !along(strip, a, dx, dz, orb, orb.r)) continue
    orb.life = 0
    openCombo(game, a, reaction, spell)
    emit(game, 'reaction', owner, orb, reaction, { r: 0.8, dx, dz, y: orb.y })
  }
  const horde = game.mode === 'horde'
  const spent = new Set<Combatant>()
  for (const body of bodies) {
    if (body.hp <= 0 || body.invuln > 0 || !opposed(game, owner, body)) continue
    if (!trigger(spell, body, horde, true)) continue
    land(game, body, loud, 1.2, body)
    spent.add(body)
  }
  const ctx = context(game, world, map, strike, false)
  ctx.wash = delivery
  ctx.isDrain = ctx.isRoot = delivery === 'vines'
  ctx.lifts = delivery === 'surge'
  // Fire burns more than it shoves. A stream is a steady push instead of a blow.
  if (delivery === 'cone') ctx.baseForce *= 0.75
  if (delivery === 'stream') ctx.baseForce = 9
  let last: Combatant | undefined
  for (const body of bodies) {
    if (spent.has(body)) continue
    const d = distance(a, body)
    // Water carries everything the way it flows. Fire and vines work outward.
    const flows = delivery === 'stream' || delivery === 'surge' || d < 0.01
    const nx = flows ? dx : (body.x - a.x) / d,
      nz = flows ? dz : (body.z - a.z) / d
    strikeActor(game, ctx, body, nx, nz, 1 - 0.3 * Math.min(1, d / length), opposed(game, owner, body))
    last = body
  }
  // A strip gathers everyone to a spot along it, the struck included.
  if (ctx.mods.hole && heavy)
    swallow(game, ctx, { x: a.x + dx * length * 0.6, z: a.z + dz * length * 0.6 }, 0)
  if (block) fracture(game, block, owner, spell, strike.power * 1.22, dx, dz)
  emit(game, 'wash', owner, a, spell, {
    dx,
    dz,
    heavy,
    charge,
    r: delivery === 'vines' && !heavy && last ? distance(a, last) : length,
    y: a.y,
  })
  // Leave the element on the floor, but never stack a pool on a fresh one.
  const spots: [ahead: number, r: number][] =
    delivery === 'cone'
      ? [[length * 0.62, heavy ? 2.1 : 1.45]]
      : heavy
        ? [0.35, 0.65, 0.95].map((f) => [length * f, strip.half * 1.1])
        : [[last ? distance(a, last) : length * 0.9, 1.3]]
  // A pool it just boiled away stays gone for this cast.
  if (!pools.length)
    for (const [ahead, r] of spots) {
      const p = { x: a.x + dx * ahead, z: a.z + dz * ahead }
      if (!tileAt(game, p)) continue
      const kind = reagent(spell)
      if (game.fields.some((f) => reagent(f.spell) === kind && f.life > f.duration * 0.5 && covers(f, p)))
        continue
      placeField(game, paint(game, owner, p, spell, r, Math.atan2(dx, dz)))
    }
  blasts()
}

// A held stream spends mana and strikes on a steady beat for as long as the
// trigger is down. Its charge is the pressure, which carries it farther.
export function pour(game: Game, a: Actor, dt: number, held: boolean) {
  if (a.charge > 0) {
    if ((!held && a.charge >= POUR.least) || a.mana < POUR.mana) return endPour(a)
    a.charge = Math.min(1, a.charge + dt / POUR.rise)
  }
  if (a.cooldown > 0) return
  if (!a.charge) {
    if (a.mana < MANA.light) {
      if (lean(game)) {
        endPour(a)
        broke(game, a)
      }
      return
    }
    if (game.mode === 'pvp' && a.dash <= 0) a.invuln = 0
    a.charge = 0.01
    a.casts++
    const spell = loaded(a)
    a.combo = a.comboUntil = undefined
    emit(game, 'cast', a.id, a, spell, { dx: a.dx, dz: a.dz, charge: 0, y: a.y + 1, r: 1 })
  }
  a.mana -= POUR.mana
  a.cooldown = POUR.beat
  a.aimHold = 0.14
  const strike = playerStrike(a, 'light')
  strike.power = POUR.power * (strike.spell.length === 2 ? PAIR_BOOST : 1)
  wash(game, a, strike, 'stream', washBlast(false, strike.charge))
}
export const pouring = (a: Actor) =>
  a.attack === 'light' && a.charge > 0 && form(loaded(a), a.role, 'light') === 'stream'
export function endPour(a: Actor) {
  a.queue = []
  a.attack = null
  a.charge = 0
  a.cooldown = Math.max(a.cooldown, POUR.rest)
}

// Volatile Ink: marks near a detonation that it did not reach go off in turn,
// each against the ingredient it differs from. Every blast spends the marks it
// touches, so a cascade ends with the last of them.
const CASCADE = { reach: 5, share: 0.7, r: 2.2 }
function cascade(game: Game, world: CombatWorld, p: Point, strike: Strike) {
  const { owner, reaction, charge } = strike
  const power = (strike.power / REACTION_BOOST) * CASCADE.share
  const pair = INGREDIENTS[reaction!]
  for (const at of world.roster) {
    if (!at.mark || at.hp <= 0 || at.invuln > 0 || distance(p, at) > CASCADE.reach) continue
    later(() => {
      if (!at.mark || at.hp <= 0 || at.invuln > 0) return
      const spell = mix(at.mark === pair[0] ? pair[1] : pair[0], at.mark)!
      const { dx, dz } = strike
      land(
        game,
        at,
        { owner, spell, reaction: spell, planned: true, spare: true, heavy: false, charge, power, dx, dz },
        CASCADE.r,
        at,
      )
      // A blow that never landed leaves the mark. Spend it, or two bodies
      // that nothing can touch set each other off forever.
      at.mark = undefined
    })
  }
}

function shot(
  game: Game,
  a: Actor,
  strike: Strike,
  angle: number,
  speed: number,
  splash: number,
  life: number,
  r: number,
  lob = false,
): Projectile {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const dx = strike.dx * c - strike.dz * s,
    dz = strike.dz * c + strike.dx * s
  // The guardians loose their volleys low enough to hit a standing fighter.
  // A giant still aims at people its old size.
  const y = a.y + (isBoss(a.kind) ? 1.98 : 1.1 * (a.kind === 'player' ? 1 : a.scale))
  const landing =
    lob || strike.spell === 'xa'
      ? clampTarget(game, { x: a.x + dx * speed * life, z: a.z + dz * speed * life })
      : undefined
  return {
    id: 0,
    x: a.x,
    z: a.z,
    y,
    vx: landing ? (landing.x - a.x) / life : dx * speed,
    vz: landing ? (landing.z - a.z) / life : dz * speed,
    vy: lob && landing ? 14 * life + (ground(game, landing) - y) / life : 0,
    owner: a.id,
    spell: strike.spell,
    color: RECIPES[strike.spell].color,
    heavy: strike.heavy,
    charge: strike.charge,
    power: strike.power,
    r: a.kind === 'player' ? r * a.scale : r,
    splash: a.kind === 'player' ? splash * a.scale : splash,
    life,
    placed: strike.spell === 'xa',
    lob,
  }
}

function enqueue(game: Game, orb: Projectile) {
  orb.id = ++game.seq
  ecs(game).spawnShot(orb)
}

function launch(...args: Parameters<typeof shot>) {
  enqueue(args[0], shot(...args))
}

// Preview and release use the same projectile at the same charge.
function playerShot(game: Game, a: Actor, strike: Strike, range: number, angle = 0) {
  const { spell, charge: c, heavy } = strike
  const delivery = form(spell, a.role, heavy ? 'heavy' : 'light')
  if (delivery === 'beam') return shot(game, a, strike, 0, range, heavy ? 1.2 : 0.55, 1, heavy ? 0.23 : 0.13)
  if (spell === 'xa') {
    const duration = heavy ? mortarTime(range) : Math.max(0.001, range / 23)
    return shot(
      game,
      a,
      strike,
      0,
      range / duration,
      2.1 + c + (heavy ? 0.6 : 0),
      duration,
      heavy ? 0.36 : 0.22,
      heavy,
    )
  }
  if (delivery === 'mortar') {
    const duration = mortarTime(range)
    const splash = heavy ? 2.65 + 1.25 * c : 1.9 + 0.8 * c
    return shot(game, a, strike, 0, range / duration, splash, duration, 0.36 + 0.13 * c, true)
  }
  const speed = shotSpeed(a.role, delivery)
  if (delivery === 'fan') return shot(game, a, strike, angle, speed, 0.5, 1, 0.17)
  if (a.role === 'ranger') return shot(game, a, strike, 0, speed, 0.35, 0.93, 0.15)
  return shot(game, a, strike, 0, speed, 1.05 + 0.45 * c, 1.25, 0.23 + 0.09 * c)
}

// Base damage and the extra damage earned by fully charging.
export const REACTION_BOOST = 1.18
// Horde's payoff sits on top of the bonus every reaction already carries.
const PAYOFF = DETONATION_BOOST / REACTION_BOOST
export const PAIR_BOOST = 1.21
const FOUR_BOOST = 1.22
const SUMMON_DAMAGE = {
  warrior: { light: [25, 19], heavy: [38, 34] },
  ranger: { light: [23, 15], heavy: [34, 24] },
  mage: { light: [30, 24], heavy: [58, 52] },
} as const

function begin(game: Game, a: Actor, strike: Strike, range: number, w: Work, preview?: Hazard[]) {
  const { owner, spell, heavy, charge, dx, dz } = strike
  const reach = w.from !== 'target' ? 0 : a.role === 'warrior' ? (heavy ? 0.6 : range * 0.64) : range
  const center = { x: a.x + dx * reach, z: a.z + dz * reach }
  const r = workSize(spell, a.role, heavy, charge) * a.scale
  const [base, bonus] = SUMMON_DAMAGE[a.role][heavy ? 'heavy' : 'light']
  const power = (base + bonus * charge) * (spell.length === 4 ? FOUR_BOOST : 1)
  const duration = w.wind + w.last
  for (const [f, s] of workSpots(w)) {
    const k = r / WORK_UNIT
    const mark: Hazard = {
      ...clampTarget(game, { x: center.x + (dx * f - dz * s) * k, z: center.z + (dz * f + dx * s) * k }),
      id: preview ? game.seq + 2 + preview.length : ++game.seq,
      owner,
      spell,
      kind: 'work',
      dx,
      dz,
      heavy,
      charge,
      color: RECIPES[spell].color,
      duration,
      life: duration,
      r,
      power,
    }
    if (preview) preview.push(mark)
    else ecs(game).spawnMark(mark)
  }
}

// Commit the entire pattern on release so every player sees the same safe
// gaps. Secondary strikes are smaller, and never track a dodging target.
function summon(game: Game, a: Actor, strike: Strike, range: number, preview?: Hazard[]) {
  const { owner, spell, heavy, charge, dx, dz } = strike
  const magic = RECIPES[spell].summon
  if (!magic) return
  // Players cast the full work. Bosses keep their plain, readable patterns.
  const script = a.kind === 'player' ? WORKS[spell] : undefined
  if (script) return begin(game, a, strike, range, script, preview)
  const { kind, pattern } = magic
  const boss = a.kind === 'monolith' ? enemies.monolith : undefined
  const melee = a.role === 'warrior' && !boss
  const full = heavy && charge >= 0.85
  const reach = melee ? (heavy ? 0 : range * 0.64) : range
  const center = clampTarget(game, { x: a.x + dx * reach, z: a.z + dz * reach })
  const radius =
    summonRadius(spell, boss ? 'mage' : a.role, heavy, charge) * (a.kind === 'player' ? a.scale : 1)
  const spacing = radius * (melee ? 0.87 : 1.32)
  const delay =
    (kind === 'meteor' || kind === 'nova' ? 0.57 : 0.32) + (boss ? boss.summon.delay : heavy ? 0.22 : 0)
  const [base, bonus] = SUMMON_DAMAGE[a.role][heavy ? 'heavy' : 'light']
  const damage = boss ? boss.summon.damage * horde[game.difficulty].damage : base + bonus * charge
  // Completing all four colors earns the reaction bonus on the blast itself.
  const power = damage * (spell.length === 4 ? FOUR_BOOST : 1) * (kind === 'nova' ? REACTION_BOOST : 1)
  const marks = preview ?? game.hazards
  const first = marks.length
  function mark(forward: number, side: number, offset: number, scale = 1) {
    const point = clampTarget(game, {
      x: center.x + dx * forward - dz * side,
      z: center.z + dz * forward + dx * side,
    })
    // At a corner several off-map marks can snap to the same slab. Keep a
    // single strike there unless the recipe explicitly calls for pulses.
    if ((forward || side) && pattern !== 'hunt') {
      if (distance(point, center) < radius * 0.45) return
      for (let i = first; i < marks.length; i++) if (distance(point, marks[i]) < radius * 0.45) return
    }
    const duration = delay + offset
    const mark: Hazard = {
      ...point,
      id: preview ? game.seq + 2 + preview.length : ++game.seq,
      owner,
      spell,
      kind,
      dx,
      dz,
      heavy,
      charge,
      color: RECIPES[spell].color,
      duration,
      life: duration,
      r: pattern === 'echo' && !offset ? radius : radius * (0.6 + 0.4 * scale),
      power: power * scale,
    }
    if (preview) preview.push(mark)
    else ecs(game).spawnMark(mark)
  }
  switch (pattern) {
    case 'burst':
      mark(0, 0, 0)
      break
    case 'echo':
      for (let i = 0; i < (heavy ? 3 : 2); i++) mark(0, 0, i * 0.34, i ? 0.4 : 0.68)
      break
    case 'line':
    case 'fan': {
      const width = full ? 2 : 1
      for (let i = -width; i <= width; i++) {
        const stride = i * spacing * (width === 2 ? 0.8 : 1)
        if (pattern === 'line') mark(stride, 0, (i + width) * 0.12, i ? 0.68 : 1)
        else mark(-Math.abs(stride) * 0.27, stride, Math.abs(i) * 0.1, i ? 0.65 : 1)
      }
      break
    }
    case 'hunt': {
      mark(0, 0, 0)
      const targets = ecs(game)
        .bodies.filter(
          (b) =>
            opposed(game, owner, b) &&
            distance(center, b) > 1 &&
            distance(center, b) <= (melee ? 3 : 7 + 2 * charge),
        )
        .sort((a, b) => distance(a, center) - distance(b, center))
      for (const [i, b] of targets.slice(0, full ? 4 : heavy ? 3 : 1).entries()) {
        const x = b.x - center.x,
          z = b.z - center.z
        mark(x * dx + z * dz, z * dx - x * dz, 0.12 * (i + 1), 0.74)
      }
      break
    }
    case 'cross':
    case 'spiral':
    case 'rain':
    case 'ring': {
      const count = pattern === 'cross' ? 4 : full ? 6 : heavy ? 5 : 3
      const rain = pattern === 'rain'
      mark(0, 0, rain ? count * 0.13 : 0)
      for (let i = 0; i < count; i++) {
        const angle =
          pattern === 'cross'
            ? (i * Math.PI) / 2
            : pattern === 'spiral'
              ? i * 2.4
              : ((i + 0.5) * Math.PI * 2) / count
        const r = spacing * (pattern === 'spiral' ? 0.67 + i * 0.22 : 1.18)
        const t = rain ? i * 0.13 : pattern === 'spiral' ? (i + 1) * 0.15 : 0.25
        mark(Math.cos(angle) * r, Math.sin(angle) * r, t, 0.61)
      }
      break
    }
  }
}

// Summon targeting can depend on terrain and nearby actors. Run the same
// pattern against a private output list, reserving the release event's id.
export function plannedSummon(game: Game, a: Actor): Hazard[] {
  const strike = playerStrike(a)
  if (!RECIPES[strike.spell].summon || a.kind !== 'player') return []
  const hazards: Hazard[] = []
  summon(game, a, strike, attackRange(a), hazards)
  return hazards
}

// An echo strikes whoever is still standing in it and does nothing else. It
// never rings one of Hush's notes, which must answer to a player's own cast.
function resound(game: Game, h: Hazard) {
  const world = ecs(game)
  const map = layout(game)
  const source = world.fighter(h.owner)
  const sourceBody = source ?? world.body(h.owner)
  const ownerAllied = sourceBody ? sourceBody.kind === 'player' : !h.owner.startsWith('mob-')
  const mark = { x: h.x, z: h.z, r: h.r, spell: h.spell, turn: Math.atan2(h.dx, h.dz) }
  for (const target of world.bodies) {
    const { kind } = target
    if (target.invuln > 0 || target.dash > 0 || !opposed(game, h.owner, target)) continue
    const species = kind === 'player' || kind === 'roach' ? undefined : enemies[kind]
    if ((species && 'note' in species) || !covers(mark, target, radius(target))) continue
    const d = distance(h, target)
    const nx = d > 0.01 ? (target.x - h.x) / d : h.dx,
      nz = d > 0.01 ? (target.z - h.z) / d : h.dz
    const strength = 1 - 0.5 * Math.min(1, d / h.r)
    const give = kind === 'roach' ? roach.knockback : (species?.knockback ?? 1)
    target.vx += nx * WEATHER.echo.push * strength * give
    target.vz += nz * WEATHER.echo.push * strength * give
    hurtFast(
      game,
      world,
      map,
      source,
      ownerAllied,
      sideOf(game, source),
      h.owner,
      target,
      h.power * strength,
      h.spell,
      nx,
      nz,
    )
  }
  emit(game, 'impact', h.owner, h, h.spell, {
    r: h.r,
    dx: h.dx,
    dz: h.dz,
    y: ground(game, h),
    hazard: 'echo',
  })
  blasts()
}
// Where a work stands right now. A followed caster takes it along and turns it.
export function workFrame(game: Game, h: Hazard, w: Work) {
  if (w.from !== 'follow') return h
  const source = ecs(game).fighter(h.owner)
  return source && source.hp > 0 ? source : undefined
}
export function blowSpot(game: Game, h: Hazard, at: Facing & Point, b: Blow) {
  const k = h.r / WORK_UNIT
  return clampTarget(game, {
    x: at.x + (at.dx * b.f - at.dz * b.s) * k,
    z: at.z + (at.dz * b.f + at.dx * b.s) * k,
  })
}
// The foes a hunting blow picks from, nearest first. A chain always measures
// from the last body it jumped to.
function quarry(game: Game, h: Hazard, at: Point, b: Blow) {
  const k = h.r / WORK_UNIT,
    within = (b.within ?? 5) * k
  const foes = ecs(game).bodies.filter((t) => t.hp > 0 && t.invuln <= 0 && opposed(game, h.owner, t))
  let from = at,
    found: Combatant | undefined
  for (let i = 0; i <= (b.hop ?? b.seek ?? 0); i++) {
    let best = within
    let next = -1
    for (let j = 0; j < foes.length; j++) {
      const d = distance(foes[j], from) - radius(foes[j])
      if (d < best) {
        best = d
        next = j
      }
    }
    if (next < 0) return b.hop === undefined ? { target: found, from } : { target: undefined, from }
    const last = found
    ;[found] = foes.splice(next, 1)
    if (b.hop !== undefined) from = last ?? at
    if (b.hop !== undefined && i < b.hop) from = found
  }
  return { target: found, from }
}
function deliver(game: Game, h: Hazard, at: Facing & Point, b: Blow) {
  const k = h.r / WORK_UNIT
  let p: Point = blowSpot(game, h, at, b)
  const hunts = b.seek !== undefined || b.hop !== undefined
  if (hunts) {
    const { target, from } = quarry(game, h, b.near ? p : at, b)
    if (target) p = { x: target.x, z: target.z }
    // A chain needs a next body, and an arc needs something to reach.
    else if (b.arc || b.hop) return
    const d = distance(from, p)
    if (b.arc && d > 0.01)
      emit(game, 'chain', h.owner, from, b.as ?? h.spell, {
        dx: (p.x - from.x) / d,
        dz: (p.z - from.z) / d,
        r: d,
        y: ground(game, from) + 0.7,
      })
  }
  const spell = b.as ?? h.spell
  impact(
    game,
    p,
    {
      owner: h.owner,
      spell,
      castSpell: h.spell,
      heavy: h.heavy,
      charge: h.charge,
      power: h.power * b.share,
      dx: at.dx,
      dz: at.dz,
      hazard: b.kind,
      blow: b,
      home: at,
      spare: !b.loud && pool(spell) !== 'heal',
    },
    b.r * k,
  )
}
// How far to one side of a rolling cask's way a spot lies.
export const across = (h: Hazard, p: Point) => (p.x - h.x) * h.dz - (p.z - h.z) * h.dx
// Whether a body standing here is about to be struck. For bots that dodge.
export function looms(game: Game, h: Hazard, p: Point, soon: number) {
  if (isPage(h)) return fallsOn(game, h, p, soon)
  // Between rivals a coin lying there belongs to no side, but it threatens nobody.
  if (game.mode === 'pvp' && h.kind === 'coin' && !h.heavy) return false
  if (game.mode === 'pvp' && h.kind === 'cask') {
    const ahead = (p.x - h.x) * h.dx + (p.z - h.z) * h.dz
    return ahead > 0 && ahead < pace(h) * soon + 1.1 && Math.abs(across(h, p)) < 1.2
  }
  const turn = Math.atan2(h.dx, h.dz)
  const w = h.kind === 'work' && WORKS[h.spell]
  if (!w) return h.life < soon && covers({ x: h.x, z: h.z, r: h.r, spell: h.spell, turn }, p)
  const at = workFrame(game, h, w)
  if (!at) return false
  const k = h.r / WORK_UNIT,
    now = h.duration - h.life - w.wind
  return w.blows.some((b) => {
    if (b.t <= now || b.t > now + soon) return false
    if (w.mines && h.life > soon) return false
    const spot = b.seek === undefined && b.hop === undefined ? blowSpot(game, h, at, b) : at
    const r = (b.seek === undefined && b.hop === undefined ? b.r : (b.within ?? 5)) * k
    return distance(spot, p) < r && distance(spot, p) > (b.hollow ?? 0) * k
  })
}
function perform(game: Game, h: Hazard, w: Work, dt: number) {
  const before = h.duration - h.life - w.wind
  h.life = Math.max(0, h.life - dt)
  const at = workFrame(game, h, w)
  if (!at) {
    h.life = 0
    return
  }
  if (w.mines) {
    // Armed, it waits for a foe to come close. Untouched, it goes off at the end.
    const reach = (w.mines.r * h.r) / WORK_UNIT
    if (
      before > 0 &&
      h.life > MINE_FUSE &&
      ecs(game).bodies.some((t) => opposed(game, h.owner, t) && distance(t, h) < reach + radius(t))
    )
      h.life = MINE_FUSE
    if (h.life === 0) deliver(game, h, at, w.blows[0])
    return
  }
  const now = h.life === 0 ? Infinity : h.duration - h.life - w.wind
  if (w.pull?.spans.some(([from, to]) => now > from && now <= to))
    haul(game, h, { x: at.x, z: at.z, r: (w.pull.r * h.r) / WORK_UNIT }, dt, w.pull.spin)
  for (const b of w.blows) if (b.t > before && b.t <= now) deliver(game, h, at, b)
}
export const MINE_FUSE = 0.16

function detonate(game: Game, h: Hazard, dt: number) {
  const w = h.kind === 'work' && WORKS[h.spell]
  if (w) return perform(game, h, w, dt)
  if (h.kind === 'coin') return tickCoin(game, h, dt)
  if (h.kind === 'cask') {
    const { blocks } = layout(game)
    const done = tumble(
      game,
      h,
      dt,
      (a) => a.invuln <= 0 && opposed(game, h.owner, a),
      // It knocks the next one on, then bursts against it.
      (id) => fracture(game, blocks[id], h.owner, 'ink', CASK.least, h.dx, h.dz),
    )
    if (!done) return
    h.life = 0
    emit(game, 'break', h.owner, h, h.spell, { dx: h.dx, dz: h.dz, r: 0.6, y: 0.6 })
    land(game, h, { ...h, spare: true }, h.r)
    return
  }
  if (isPage(h)) return printed(game, h, dt)
  h.life = Math.max(0, h.life - dt)
  if (h.life === 0) {
    if (h.kind === 'echo') return resound(game, h)
    // Nobody aims the weather, so its bolt spares the caster's team.
    impact(game, h, { ...h, hazard: h.kind, spare: isAnswer(h) }, h.r)
    return
  }
  if (h.kind === 'vortex' || h.kind === 'nova') haul(game, h, h, dt)
}
function haul(game: Game, h: Hazard, at: Point & { r: number }, dt: number, spin = 0) {
  {
    const world = ecs(game)
    const bodies = world.bodies
    const side = sideOf(game, world.fighter(h.owner))
    const source = world.body(h.owner)
    const ownerAllied = source ? source.kind === 'player' : !h.owner.startsWith('mob-')
    const mark = { x: at.x, z: at.z, r: at.r, spell: h.spell, turn: Math.atan2(h.dx, h.dz) }
    const hx = at.x,
      hz = at.z
    const maxR = at.r * REACH.max
    const minR = at.r * REACH.min
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      if (a.hp <= 0 || a.invuln > 0 || a.id === h.owner) continue
      if (friend(side, ownerAllied, a)) continue
      const ar = radius(a)
      const adx = a.x - hx,
        adz = a.z - hz
      const d2 = adx * adx + adz * adz
      const lim = maxR + ar
      if (d2 > lim * lim) continue
      const d = Math.sqrt(d2)
      const minLim = minR + ar
      if (d > minLim && d - ar > at.r * outline(mark, Math.atan2(adx, adz))) continue
      const pull = (dt * (isBoss(a.kind) ? enemies[a.kind].pull : 105)) / (d > 1 ? d : 1)
      a.vx += (hx - a.x - (hz - a.z) * spin) * pull
      a.vz += (hz - a.z + (hx - a.x) * spin) * pull
    }
  }
}

// The colors spoil each other before they leave the hand. Each kind does to
// the caster what those two elements would do. None reaches a foe, the floor
// or a wall, and a fizzle costs only the cast.
function backfire(game: Game, a: Actor, { spell, heavy, charge: c, dx, dz }: Strike) {
  const kind = RECIPES[spell].dud
  const hurts = kind === 'burst' || kind === 'shock'
  const cost =
    !hurts || game.mode === 'training' || game.phase !== 'playing'
      ? 0
      : Math.max(0, Math.min(a.hp - 1, 5 + 3 * c))
  a.hp -= cost
  a.cooldown = hurts ? 0.96 : 0.5
  const kick = kind === 'burst' ? 8 : 2
  a.vx -= dx * kick
  a.vz -= dz * kick
  if (kind === 'burst') a.vy = Math.max(a.vy, 3)
  if (kind === 'burst') a.stun = Math.max(a.stun, 0.28)
  if (kind === 'shock') a.stun = Math.max(a.stun, 0.6)
  if (kind === 'snare') a.root = Math.max(a.root, 0.9)
  emit(game, 'dud', a.id, a, spell, { heavy, charge: c, dx, dz, y: a.y + 1, r: 1.4 })
  if (cost)
    emit(game, 'hit', a.id, a, spell, {
      target: a.id,
      dx: -dx,
      dz: -dz,
      y: a.y + 1,
      value: cost,
      friendly: true,
    })
}

const broke = (game: Game, a: Actor) => {
  emit(game, 'broke', a.id, a, 'ink', { target: a.id, y: a.y + 1.2, r: 0.6 })
}
// `repeat` is a cast that Second Printing already paid for.
export const ENCORE = 0.55
export function cast(game: Game, a: Actor, attack: Attack, repeat = false) {
  if (a.mana < MANA[attack]) {
    // Leave the release buffered like a normal cooldown. Clear can still cancel it.
    if (!lean(game)) return
    // Where mana has to be earned the wait could be long. Let go, and keep the
    // loaded colors for the next try.
    a.attack = null
    a.charge = 0
    return broke(game, a)
  }
  const mate = repeat ? undefined : calling(game, a)
  if (mate) return call(game, a, mate, attack, MANA[attack])
  a.mana -= MANA[attack]
  const strike = playerStrike(a, attack)
  const { spell, dx, dz, heavy, charge: c } = strike
  const delivery = form(spell, a.role, attack)
  const advanced = RECIPES[spell].summon
  const boost = advanced ? 0.72 : a.queue.length === 2 ? PAIR_BOOST : a.queue.length === 1 ? 1 : 0.8
  const range = attackRange(a)
  const area = a.role === 'warrior' ? aimRange(a) : 1
  if (game.mode === 'pvp' && a.dash <= 0) a.invuln = 0
  if (heavy && !repeat && delivery !== 'dud' && mods(game).encore)
    a.again = { at: game.time + ENCORE, combo: a.combo, queue: a.queue, charge: c, range: a.range, dx, dz }
  a.combo = a.comboUntil = undefined
  a.queue = []
  a.attack = null
  a.charge = 0
  a.aimHold = heavy ? 0.2 : 0.14
  a.casts++
  if (delivery === 'dud') return backfire(game, a, strike)
  emit(game, 'cast', a.id, a, spell, { heavy, charge: c, dx, dz, y: a.y + 1, r: area })
  if (advanced) summon(game, a, strike, range)
  if (a.role === 'warrior') {
    a.cooldown = heavy ? 0.79 : 0.37
    strike.power = (heavy ? 49 + 43 * c : 32 + 26 * c) * boost
    if (heavy) {
      a.vx += dx * (6 + 6 * c)
      a.vz += dz * (6 + 6 * c)
    }
    impact(game, a, strike, range, undefined, undefined, !heavy)
    // Catch incoming orbs inside the swing and send them back.
    for (const orb of game.projectiles) {
      if (orb.life <= 0 || !opposed(game, orb.owner, a) || distance(orb, a) > area || orb.y > a.y + 2.2)
        continue
      if (!heavy && dx * (orb.x - a.x) + dz * (orb.z - a.z) < 0) continue
      orb.owner = a.id
      orb.vx = dx * 20
      orb.vz = dz * 20
      orb.vy = 0
      orb.lob = false
      orb.color = RECIPES[spell].color
      orb.spell = spell
      orb.life = 1.25
      orb.placed = false
    }
  } else if (delivery === 'stream' || delivery === 'surge' || delivery === 'cone' || delivery === 'vines') {
    a.cooldown = heavy ? 0.78 : 0.27
    // Fire has to get close, so it hits hardest.
    const bite = delivery === 'cone' ? 1.2 : 0.9
    strike.power = washBlast(heavy, c) * boost * bite
    // Setting something off is worth more than the strip itself.
    wash(game, a, strike, delivery, 1.45 * washBlast(heavy, c) * boost)
  } else if (delivery === 'beam') {
    const ranger = a.role === 'ranger'
    a.cooldown = (heavy ? 0.81 : 0.42) * (ranger ? 0.84 : 1)
    strike.power = (heavy ? 28 + 25 * c : 17 + 14 * c) * boost * (ranger ? 0.85 : 1)
    const ray = playerShot(game, a, strike, range)
    flight(game, ray, ray.life)
    emit(game, 'beam', a.id, a, spell, { dx, dz, heavy, charge: c, y: ray.y, r: distance(a, ray) })
  } else if (spell === 'xa') {
    a.cooldown = heavy ? 1 : 0.75
    strike.power = heavy ? 18 + 14 * c : 11 + 8 * c
    const bloom = playerShot(game, a, strike, range)
    if (range < 0.1) impact(game, a, strike, bloom.splash)
    else enqueue(game, bloom)
  } else if (delivery === 'mortar') {
    const ranger = a.role === 'ranger'
    a.cooldown = (heavy ? 0.78 : 0.48) * (ranger ? 0.86 : 1)
    strike.power = (heavy ? 35 + 33 * c : 22 + 17 * c) * boost * (ranger ? 0.81 : 1)
    enqueue(game, playerShot(game, a, strike, range))
  } else if (delivery === 'fan') {
    a.cooldown = 0.64
    strike.power = (16 + 9 * c) * boost
    const spread = c >= 0.9 ? 2 : 1
    for (let i = -spread; i <= spread; i++) enqueue(game, playerShot(game, a, strike, range, i * 0.135))
  } else if (a.role === 'ranger') {
    a.cooldown = 0.2
    strike.power = (18 + 16 * c) * boost
    enqueue(game, playerShot(game, a, strike, range))
  } else {
    a.cooldown = heavy ? 0.78 : 0.31
    strike.power = (20 + 18 * c) * boost
    if (delivery !== 'summon') enqueue(game, playerShot(game, a, strike, range))
  }
  if (advanced) a.cooldown += spell.length === 4 ? 0.55 : 0.34
}

export function monsterCast(game: Game, a: Actor) {
  if (a.kind === 'player') return
  const spell = loaded(a)
  const { dx, dz } = a
  const heavy = a.attack === 'heavy'
  const species = enemies[a.kind]
  const damage = heavy && 'heavy' in species ? species.heavy.damage : species.damage
  const tier = horde[game.difficulty]
  const power = damage * might(game.wave) * tier.damage
  // Let beginners recover sooner from a swoop or an ambush. Keep the
  // telegraph's normalized progress separate from the actual impulse.
  const wild = a.kind === 'pouncer' || a.kind === 'arcwing' || 'seed' in species || 'burst' in species
  const charge = wild ? tier.charge : a.charge
  const strike: Strike = { owner: a.id, spell, heavy, charge, power, dx, dz }
  const area = attackRange(a)
  // Support casts grow with the wave and the tier like the bodies they shore up.
  const growth = bulk(game.wave) * tier.hp
  emit(game, 'cast', a.id, a, spell, { heavy, charge: a.charge, dx, dz, y: a.y + 1, r: aimRange(a) })
  if ('mend' in species && !heavy) {
    const mate = a.lock === undefined ? undefined : ecs(game).fighter(a.lock)
    if (mate) restore(game, mate, species.mend.heal * growth)
  } else if ('lacquer' in species && !heavy) {
    const coat = Math.round(species.lacquer.armor * growth)
    for (const mate of lacquerTargets(game.actors, a)) {
      mate.maxArmor = Math.max(mate.maxArmor ?? 0, coat)
      mate.armor = coat
    }
  } else if (RECIPES[spell].summon) {
    summon(game, a, strike, a.range ?? area)
  } else if ('shot' in species) {
    const { offsets, speed, splash, life, radius } = species.shot
    for (const offset of offsets) launch(game, a, strike, offset, speed, splash, life, radius)
  } else if ('seed' in species) {
    const range = a.range ?? species.seed.range
    const duration = species.seed.flight(range)
    launch(game, a, strike, 0, range / duration, area, duration, species.seed.radius, true)
  } else if (a.kind === 'monolith' && !heavy) {
    const { count, ring } = bossVolley(a)
    for (let i = 0; i < count; i++) {
      const angle = (i * 2 * Math.PI) / count
      launch(game, a, strike, angle, ring.speed, ring.splash, ring.life, ring.radius)
    }
  } else {
    impact(game, a, strike, area, undefined, undefined, !heavy)
  }
  // A fuse that burns down takes its Wick with it, credited to nobody.
  if ('burst' in species && a.hp > 0) {
    a.hp = 0
    a.deaths++
    emit(game, 'death', a.id, a, spell, { target: a.id, dx, dz, y: a.y, r: a.scale * 2 })
  }
  a.casts++
  a.attack = null
  a.charge = 0
  a.queue = []
  a.cooldown = species.recovery
}

type Contact = { wall?: Block; actor?: Combatant; other?: Projectile; reaction?: Reaction; field?: Field }
// How high up a level shot still meets a body. Bolts and beams must be able to
// reach a low runner.
const tallness = (a: Combatant) => (a.kind === 'roach' ? 1.25 : 1.95 * a.scale)
const shotCandidates: Combatant[] = []
const shotWalls: StructMeta[] = []
const shotOthers: Projectile[] = []
function contactShot(
  game: Game,
  p: Projectile,
  candidates: readonly Combatant[],
  walls: readonly StructMeta[],
  others: readonly Projectile[],
  map: Layout,
  sub: SubsidenceCache,
  element: ReturnType<typeof reagent> | false,
  hasFields: boolean,
): Contact | undefined {
  const px = p.x,
    pz = p.z,
    py = p.y,
    pr = p.r
  const pyLow = py - pr,
    pyHigh = py + pr
  for (let i = 0; i < walls.length; i++) {
    const m = walls[i]
    if (pyLow < m.block.h && hasContactMeta(p, pr, m)) return { wall: m.block }
  }

  // A player can intercept a shot intended for a teammate. A deliberate
  // dodge lets it pass. Spawn protection still blocks it without injury.
  for (let i = 0; i < candidates.length; i++) {
    const actor = candidates[i]
    // Mortars still clear the actual shell on their way to the cursor.
    // One fired from a hill stays as high as it left, so it reaches down as far.
    const height = p.lob ? 1.95 * actor.scale : tallness(actor) + map.crest
    if (pyLow > actor.y + height || pyHigh < actor.y) continue
    const dx = px - actor.x,
      dz = pz - actor.z
    const lim = radius(actor) + pr
    if (dx * dx + dz * dz <= lim * lim) return { actor }
  }

  if (element) {
    for (let i = 0; i < others.length; i++) {
      const other = others[i]
      const reach = pr + other.r
      if (Math.abs(other.y - py) > reach) continue
      const dx = other.x - px,
        dz = other.z - pz
      if (dx * dx + dz * dz > reach * reach) continue
      const reaction = mix(element, reagent(other.spell))
      if (reaction) return { other, reaction }
    }
    if (hasFields && p.vy <= 0 && pyLow <= groundFromGrid(sub, px, pz) + 1.25 + map.crest) {
      const surface = surfaceMix(game, p, p.spell)
      if (surface) return surface
    }
  }
  const bottom = p.lob ? py : pyLow
  if (bottom <= map.crest && tileAtXY(game, map, px, pz) && bottom <= groundFromGrid(sub, px, pz)) return {}
}

// Subdivide fast shots to less than half the smallest combined radii. This
// also traces an entire beam in one tick. Only the local shot is mutated.
function advance(game: Game, p: Projectile, dt: number): Contact | undefined {
  const travel = Math.min(dt, p.life)
  const steps = Math.max(1, Math.ceil((travel * Math.sqrt(p.vx * p.vx + p.vz * p.vz + p.vy * p.vy)) / 0.12))
  const h = travel / steps
  // Cull against the swept segment once, including for full-length aim
  // previews. Enemy shots pass above their own tiny ground units.
  const world = ecs(game)
  const map = layout(game)
  const sub = syncSubsidence(game, map)
  const element = !RECIPES[p.spell].summon && reagent(p.spell)
  const hasFields = game.fields.length > 0
  const endX = p.x + p.vx * travel,
    endZ = p.z + p.vz * travel
  const x0 = p.x < endX ? p.x : endX,
    x1 = p.x > endX ? p.x : endX
  const z0 = p.z < endZ ? p.z : endZ,
    z1 = p.z > endZ ? p.z : endZ
  const pr = p.r
  const lob = !!p.lob
  const pyLow = p.y - pr,
    pyHigh = p.y + pr

  shotWalls.length = 0
  const meta = map.structMeta
  const blocks = map.blocks
  const damage = game.damage
  for (let i = 0; i < meta.length; i++) {
    const m = meta[i]
    if (x1 < m.minX - pr || x0 > m.maxX + pr || z1 < m.minZ - pr || z0 > m.maxZ + pr) continue
    const b = m.block
    if ((!lob && pyLow >= b.h) || (damage[b.id] ?? 0) >= b.hp) continue
    if (b.gate !== undefined && !activeIn(game, blocks, b)) continue
    shotWalls.push(m)
  }

  shotCandidates.length = 0
  const poolList = world.swarm.length && !p.owner.startsWith('mob-') ? world.bodies : world.solid
  for (let i = 0; i < poolList.length; i++) {
    const a = poolList[i]
    if (a.id === p.owner || a.hp <= 0 || a.dash > 0) continue
    if (!lob) {
      if (pyLow > a.y + tallness(a) + map.crest || pyHigh < a.y) continue
    }
    const r = radius(a) + pr
    if (a.x >= x0 - r && a.x <= x1 + r && a.z >= z0 - r && a.z <= z1 + r) shotCandidates.push(a)
  }

  shotOthers.length = 0
  if (element) {
    const projs = game.projectiles
    for (let i = 0; i < projs.length; i++) {
      const other = projs[i]
      if (other.life <= 0 || other.owner === p.owner || RECIPES[other.spell].summon) continue
      const reach = pr + other.r
      if (!lob && Math.abs(other.y - p.y) > reach) continue
      if (other.x >= x0 - reach && other.x <= x1 + reach && other.z >= z0 - reach && other.z <= z1 + reach)
        shotOthers.push(other)
    }
  }

  for (let i = 0; i < steps; i++) {
    p.x += p.vx * h
    p.z += p.vz * h
    if (lob) {
      p.y += p.vy * h - 14 * h * h
      p.vy -= 28 * h
    }
    const hit = contactShot(game, p, shotCandidates, shotWalls, shotOthers, map, sub, element, hasFields)
    if (hit || Math.abs(p.x) > MAX_EDGE || Math.abs(p.z) > MAX_EDGE) {
      p.life = 0
      shotWalls.length = 0
      shotCandidates.length = 0
      shotOthers.length = 0
      return hit
    }
  }
  shotWalls.length = 0
  shotCandidates.length = 0
  shotOthers.length = 0
  p.life -= travel
  if (p.life === 0 && (lob || p.placed) && tileAtXY(game, map, p.x, p.z)) return {}
}

function flight(game: Game, p: Projectile, dt: number) {
  const hit = advance(game, p, dt)
  if (!hit) return
  // Consume an intercepted projectile before another player can hit it.
  if (hit.other) hit.other.life = 0
  const speed = Math.max(0.01, Math.hypot(p.vx, p.vz))
  const strike: Strike = {
    owner: p.owner,
    spell: p.spell,
    charge: p.charge,
    power: p.power,
    heavy: p.heavy,
    dx: p.vx / speed,
    dz: p.vz / speed,
    reaction: hit.other && hit.reaction,
    surface: hit.field,
  }
  const y = hit.wall || hit.actor || hit.other ? p.y : ground(game, p)
  impact(game, p, strike, Math.max(p.splash, hit.other?.splash ?? 0), hit.actor, hit.wall, false, y)
}

export function preview(game: Game, a: Actor, angle = 0) {
  const strike = playerStrike(a)
  const { spell } = strike
  const delivery = form(spell, a.role, a.attack)
  if (a.role === 'warrior' || delivery === 'dud' || delivery === 'summon') return
  if (a.role === 'mage' && lane(spell, a.attack === 'heavy', a.charge)) return
  const range = attackRange(a)
  const p = playerShot(game, a, strike, range, angle)
  const hit = advance(game, p, p.life)
  if (!hit && delivery !== 'beam') return
  if (hit?.other) strike.reaction = hit.reaction
  strike.surface = hit?.field
  const result = hit
    ? resolve(game, p, strike, Math.max(p.splash, hit.other?.splash ?? 0), hit.actor, hit.wall)
    : { p, strike, splash: splashRadius(spell, p.splash), links: [] }
  // Aim straight at a prop and the mark shows what it would do.
  const holds = hit?.wall && contents(game, hit.wall)
  const reaction = holds && mix(reagent(result.strike.spell), holds)
  if (reaction) {
    result.p = hit.wall!
    result.strike = { ...result.strike, spell: reaction }
    result.splash = splashRadius(reaction, SPILL.reach)
  }
  const { dx, dz } = result.strike
  const mark = {
    x: result.p.x,
    z: result.p.z,
    r: result.splash,
    spell: result.strike.spell,
    turn: Math.atan2(dx, dz),
  }
  const friendly =
    !!hit &&
    pool(mark.spell) !== 'heal' &&
    game.mode !== 'training' &&
    game.actors.some(
      (ally) =>
        ally.hp > 0 &&
        ally.dash <= 0 &&
        !opposed(game, a.id, ally) &&
        (hit.actor === ally ||
          covers(mark, ally, radius(ally)) ||
          result.links.some(({ to }) => covers({ ...to, spell: mark.spell }, ally, radius(ally)))),
    )
  return {
    x: p.x,
    y: p.y,
    z: p.z,
    friendly,
    mark,
  }
}

export function projectiles(game: Game, dt: number) {
  const world = ecs(game)
  const fields = world.fields
  const time = game.time
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]
    field.life = field.duration - (time - field.time)
  }
  const shots = world.shots
  for (let i = 0; i < shots.length; i++) {
    const p = shots[i]
    if (p.life > 0) flight(game, p, dt)
  }
  const marks = world.marks
  for (let i = 0; i < marks.length; i++) detonate(game, marks[i], dt)
  // A plate, a wave or a cask can set a prop off here. It has to spill in this
  // tick, or it would wait for the next one and find another room's match there.
  if (game.mode === 'pvp') blasts()
  const timed = world.timed
  for (let i = 0; i < timed.length; i++) {
    const e = timed[i]
    if (e.life <= 0) world.destroy(e)
  }
  world.flush()
}
