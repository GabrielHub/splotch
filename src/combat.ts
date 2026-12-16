import { bossVolley, enemies, horde, roach } from './enemies.ts'
import { ecs } from './ecs/world.ts'
import {
  RECIPES,
  aimRange,
  attackRange,
  form,
  mortarTime,
  shotSpeed,
  splashRadius,
  summonRadius,
  broken,
  pool,
  recipe,
  type Actor,
  type Combatant,
  type Attack,
  type Block,
  type EventKind,
  type Game,
  type GameEvent,
  type Hazard,
  type HazardKind,
  type Field,
  type Point,
  type Projectile,
  type Spell,
} from './model.ts'
import {
  connectedWater,
  fireHeat,
  mix,
  placeField,
  reagent,
  statusMix,
  surfaceMix,
  type Reaction,
} from './alchemy.ts'
import { ground, radius, distance, contact, projectileBlock, obstacle } from './collision.ts'
import { covers } from './footprint.ts'
import { active, clampTarget, layout, MAX_EDGE, tileAt } from './terrain.ts'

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
  if (game.mode === 'pvp') return true
  // A projectile may outlive its owner. Preserve allegiance on disconnect
  // and when a slain monster leaves the actor list.
  const source = ecs(game).get(from, 'body')
  const allied = source ? source.kind === 'player' : !from.startsWith('mob-')
  return allied !== (to.kind === 'player')
}

function paint(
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
  game.paint.push(stain)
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
  game.damage[b.id] = Math.min((game.damage[b.id] ?? 0) + Math.ceil(amount), b.hp)
  if (!broken(game, b)) return
  emit(game, 'break', owner, b, spell, {
    block: b.id,
    dx,
    dz,
    r: b.w * 0.5,
    y: b.kind === 'floor' ? 0 : b.h / 2,
  })
  if (b.kind !== 'floor') paint(game, owner, b, spell, Math.max(1, b.w * 0.36), Math.atan2(dx, dz))
}

export function hurt(
  game: Game,
  owner: string,
  target: Combatant,
  power: number,
  spell: Spell,
  dx: number,
  dz: number,
  { silent, strike, shock }: { silent?: boolean; strike?: Strike; shock?: boolean } = {},
) {
  if (target.hp <= 0 || target.invuln > 0 || power <= 0) return
  if (game.mode === 'training' && target.kind === 'player') {
    // Tutorial encounters can hurt, but the player can always finish the lesson.
    if (!game.tutorial || owner === target.id) return
    power = Math.min(power, target.hp - 1)
    if (power <= 0) return
  }
  const world = ecs(game)
  const source = world.fighter(owner)
  const fighter = target.kind === 'roach' ? undefined : world.fighter(target.id)
  const friendly = !opposed(game, owner, target)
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
  const value = Math.min(target.hp, power)
  target.hp -= value
  if (!friendly) {
    if (fighter) {
      fighter.lastHit = owner
      fighter.lastHitAt = game.time
    }
    if (source) source.damage += value
  }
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
    if (tileAt(game, target)) paint(game, owner, target, spell, 0.45, Math.atan2(dx, dz), true)
    return
  }
  if (!silent)
    emit(game, 'hit', owner, target, spell, {
      target: target.id,
      dx,
      dz,
      y: target.y + target.scale,
      value,
      friendly,
      ...(shock && { shock }),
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
    fighter.respawn = game.mode === 'training' && !fighter.bot ? 2 : game.mode === 'pvp' ? 3 : 0
    fighter.attack = null
    fighter.charge = 0
    fighter.windup = 0
  }
  if (source && !friendly) source.kills++
  emit(game, 'death', owner, target, spell, {
    target: target.id,
    dx,
    dz,
    y: target.y,
    r: target.scale * 2,
    friendly,
  })
  if (tileAt(game, target)) paint(game, owner, target, spell, target.scale * 3.2, Math.atan2(dx, dz), true)
}

function restore(game: Game, source: Combatant, amount: number, silent = false, castSpell?: Spell) {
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

// Fresh pools have a short gameplay lifetime. The stain remains after drying.
// Only the strongest pool of a given kind applies, independent of frame rate.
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

type Strike = {
  owner: string
  spell: Spell
  power: number
  heavy: boolean
  charge: number
  dx: number
  dz: number
  hazard?: HazardKind
  reaction?: Reaction
  castSpell?: Spell
  surface?: Field
}
function playerStrike(a: Actor, attack = a.attack): Strike {
  return {
    owner: a.id,
    spell: recipe(a.queue),
    heavy: attack === 'heavy',
    charge: a.charge,
    power: 0,
    dx: a.dx,
    dz: a.dz,
  }
}
function chain(game: Game, first: Combatant, strike: Strike, visited: Set<Combatant>) {
  const { owner, spell, power } = strike
  const wet = strike.reaction === 'xy' || first.slow > 0
  let last = first
  const count = (spell.includes('yy') ? 4 : spell.includes('x') ? 2 : 1) + (wet ? 2 : 0)
  for (let i = 0; i < count; i++) {
    let next: Combatant | undefined,
      range = wet ? 7 : 5
    for (const enemy of ecs(game).bodies) {
      if (visited.has(enemy) || enemy.invuln > 0 || !opposed(game, owner, enemy)) continue
      const d = distance(enemy, last)
      if (d < range) {
        range = d
        next = enemy
      }
    }
    if (!next) break
    const dx = (next.x - last.x) / Math.max(0.01, range)
    const dz = (next.z - last.z) / Math.max(0.01, range)
    emit(game, 'chain', owner, last, spell, { target: next.id, dx, dz, r: range, y: last.y + last.scale })
    if ((spell.includes('x') || wet) && next.invuln <= 0)
      next.stun = Math.max(next.stun, next.kind === 'boss' ? enemies.boss.chainStun : 0.45)
    hurt(game, owner, next, power * 0.56 * Math.pow(0.86, i), spell, dx, dz, { shock: true })
    visited.add(next)
    last = next
  }
}

function strikeActor(
  game: Game,
  target: Combatant,
  strike: Strike,
  dx: number,
  dz: number,
  strength: number,
) {
  if (target.hp <= 0) return
  const { owner, spell, power, heavy, charge, hazard } = strike
  const source = ecs(game).fighter(owner)
  if (!opposed(game, owner, target)) {
    if (spell === 'xb' || reagent(spell) === 'water') target.burn = 0
    if (pool(spell) === 'heal') {
      if (spell === 'xa')
        restore(game, target, (9 + 8 * charge + (heavy ? 3 : 0)) * strength, false, strike.castSpell ?? spell)
      return
    }
    if (target.kind !== 'player' || (owner === target.id && source?.role === 'warrior')) return
    const before = target.hp
    hurt(game, owner, target, power * strength, spell, dx, dz)
    if (target.hp === before) return
    // A glancing bounce makes a mistake legible without stun-locks, roots,
    // knockback collision damage, forced chains or lingering burns.
    const kick = Math.min(8, (before - target.hp) * 0.75)
    target.vx += dx * kick
    target.vz += dz * kick
    target.vy = Math.max(target.vy, kick * 0.5)
    return
  }
  if (target.invuln > 0) return
  const wet = target.slow > 0
  const armored = target.kind === 'player' && ecs(game).fighter(target.id)?.role === 'warrior'
  const resist =
    target.kind === 'player'
      ? armored
        ? 0.85
        : 1
      : target.kind === 'roach'
        ? roach.knockback
        : enemies[target.kind].knockback
  let force = (heavy ? 11 + 10 * charge : 5 + 6 * charge) * strength * resist
  const damage = power * strength
  // An advanced shot marks the hit. Save the big impulse and reactions
  // for its telegraphed follow-up so a direct hit does not spoil the combo.
  const primer = RECIPES[spell].summon && !hazard
  const element = primer ? undefined : reagent(spell)
  const electric =
    element === 'spark' ||
    (!strike.reaction && (hazard === 'bolt' || (hazard === 'bloom' && spell.includes('y'))))
  const eruption = hazard === 'quake' || hazard === 'meteor' || hazard === 'nova'
  if (element === 'water') {
    force *= spell === 'xx' ? 2 : 1.4
    target.slow = Math.max(target.slow, 1.7)
    target.burn = 0
  }
  if (spell === 'xb') {
    target.burn = target.slow = 0
    force *= 1.4
  }
  if (element === 'fire') {
    target.burnBy = owner
    target.burn = Math.max(target.burn, pool(spell) === 'burn' ? 2.4 : 1.6)
    target.slow = 0
  }
  if (spell === 'a' || spell === 'aa' || hazard === 'bloom') {
    if (source) {
      const small = target.kind === 'roach'
      restore(game, source, Math.min(target.hp, damage) * (small ? 0.012 : 0.19), small)
    }
  }
  if (spell === 'aa' || spell === 'ba' || hazard === 'bloom')
    target.root = Math.max(target.root, 1.2 * resist)
  if (electric && (wet || spell.includes('x'))) target.stun = Math.max(target.stun, 0.5 * resist)
  if (strike.reaction === 'xy' || strike.reaction === 'xa') target.slow = 0
  if (primer) force *= 0.15
  if (hazard === 'frost' && !strike.reaction) {
    target.stun = Math.max(target.stun, (0.52 + charge * 0.36) * resist)
    target.slow = Math.max(target.slow, 2.4)
    force *= 0.1
  }
  if (hazard === 'bloom' || hazard === 'vortex') force *= 0.32
  if (eruption) force = Math.min(36, force * 1.55 + 6 * resist)
  if (spell === 'ya') force = -Math.abs(force) * 1.35
  if (Math.abs(force) > 7.6) target.launch = { owner, spell, until: game.time + (eruption ? 0.9 : 0.58) }
  target.vx += dx * force
  target.vz += dz * force
  if (eruption || spell === 'xx' || (heavy && !primer && !hazard)) {
    target.vy = Math.max(target.vy, ((eruption ? 6.2 : 2.5) + 4 * charge) * resist)
    target.stun = Math.max(target.stun, (0.13 + 0.16 * charge) * resist)
  }
  hurt(game, owner, target, damage, spell, dx, dz, { strike, shock: electric })
  return electric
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
  if (!primer) {
    const surface = !strike.reaction && surfaceMix(game, p, strike.spell)
    let status = primary && primary.invuln <= 0 && statusMix(strike.spell, primary)
    if (!surface && !primary && !block && !strike.reaction && reagent(strike.spell)) {
      // Sweeps and ground bursts can catch a soaked fighter even after
      // they have stepped out of the water.
      for (const actor of ecs(game).bodies) {
        if (actor.invuln > 0 || !opposed(game, strike.owner, actor)) continue
        const d = distance(actor, p)
        if (d > r + radius(actor)) continue
        if (sweep && (actor.x - p.x) * strike.dx + (actor.z - p.z) * strike.dz < 0.23 * d) continue
        if (r < 2 && obstacle(game, p, actor)) continue
        status = statusMix(strike.spell, actor)
        if (status) break
      }
    }
    const reaction = strike.reaction || (surface && surface.reaction) || status
    if (reaction) {
      if (surface) {
        field = surface.field
        if (field === strike.surface) {
          p = field
          r = Math.max(r, field.r)
        }
      }
      strike = {
        ...strike,
        castSpell: strike.spell,
        spell: reaction,
        reaction,
        power: strike.power * REACTION_BOOST,
      }
      if (!strike.hazard) r = Math.max(r, reaction === 'xb' ? 1.8 : 2.2)
    }
  }
  const splash = strike.hazard ? r : splashRadius(strike.spell, r)
  const links = field?.kind === 'water' && strike.reaction === 'xy' ? connectedWater(game, field) : []
  return { p, strike, primer, field, splash, links }
}

// A single point of resolution for projectile, melee and slam damage. The
// primary target is pushed along the shot direction even on a grazing hit.
function impact(
  game: Game,
  originPoint: Point,
  incoming: Strike,
  r: number,
  primary?: Combatant,
  block?: Block,
  sweep = false,
  y = ground(game, originPoint),
) {
  const { p, strike, primer, field, splash, links } = resolve(
    game,
    originPoint,
    incoming,
    r,
    primary,
    block,
    sweep,
  )
  if (field) ecs(game).remove([field])
  const { owner, spell, power, heavy, charge, dx, dz, hazard } = strike
  const structural = power * (hazard === 'meteor' || hazard === 'quake' || hazard === 'nova' ? 2.2 : 1)
  const paintRadius = Math.max(splash, pool(spell) ? 2 : heavy ? 1.75 : reagent(spell) ? 1.45 : 0.95)
  const center = sweep ? { x: p.x + dx * splash * 0.57, z: p.z + dz * splash * 0.57 } : p
  const turn = Math.atan2(dx, dz)
  const mark = { x: p.x, z: p.z, r: splash, spell, turn }
  const touched = new Set<Combatant>()
  let origin: Combatant | undefined
  if (strike.reaction) emit(game, 'reaction', owner, center, spell, { r: splash, dx, dz, y, heavy, charge })
  if (primary) {
    if (strikeActor(game, primary, strike, dx, dz, 1)) origin = primary
    touched.add(primary)
  }
  for (const target of ecs(game).bodies) {
    if (target === primary || target.hp <= 0 || target.dash > 0) continue
    if (target.id === owner && ecs(game).fighter(owner)?.role === 'warrior' && spell !== 'xa') continue
    if (target.kind !== 'player' && !opposed(game, owner, target)) continue
    // A blade sweeps a true arc. Everything else lands in the outline drawn
    // by its warning and by the ground it leaves behind.
    const d = distance(p, target)
    if (sweep ? d > splash + radius(target) : !covers(mark, target, radius(target))) continue
    const nx = d > 0.01 ? (target.x - p.x) / d : dx,
      nz = d > 0.01 ? (target.z - p.z) / d : dz
    if (sweep && nx * dx + nz * dz < 0.23) continue
    if (splash < 2 && obstacle(game, p, target)) continue
    const intensity = 1 - (sweep ? 0.38 : 0.5) * Math.min(1, d / splash)
    if (strikeActor(game, target, strike, nx, nz, intensity)) origin ??= target
    touched.add(target)
  }
  // A fighter straddling two pools only takes the first shock. Linked
  // pools get a smaller pulse without a second structural explosion.
  for (const { from, to } of links) {
    ecs(game).remove([to])
    const d = distance(from, to)
    if (d > 0.01)
      emit(game, 'chain', owner, from, spell, {
        dx: (to.x - from.x) / d,
        dz: (to.z - from.z) / d,
        r: d,
        y: ground(game, from) + 0.36,
      })
    const surge = paint(game, owner, to, spell, to.r, to.turn)
    placeField(game, surge)
    for (const target of ecs(game).bodies) {
      if (touched.has(target) || target.hp <= 0 || target.dash > 0) continue
      if (!covers(surge, target, radius(target))) continue
      const gap = distance(to, target)
      const nx = gap > 0.01 ? (target.x - to.x) / gap : dx,
        nz = gap > 0.01 ? (target.z - to.z) / gap : dz
      if (strikeActor(game, target, strike, nx, nz, 0.55)) origin ??= target
      touched.add(target)
    }
  }
  if (origin) chain(game, origin, strike, touched)
  if (block) fracture(game, block, owner, spell, structural * 1.22, dx, dz)
  let hit = touched.size > 0 || !!block || !!strike.reaction
  const { structures, floors } = layout(game)
  for (const b of structures) {
    if (b === block || broken(game, b) || !contact(p, splash, b)) continue
    if (sweep && (b.x - p.x) * dx + (b.z - p.z) * dz < 0) continue
    fracture(game, b, owner, spell, structural, dx, dz)
    hit = true
  }
  // A missed swipe cuts through air. Slams, lobs and delayed strikes hit
  // terrain even when everyone has dodged.
  if (sweep && !hit) return
  emit(game, 'impact', owner, center, spell, { r: splash, dx, dz, y, heavy, charge, hazard })
  const stain = paint(game, owner, center, spell, sweep ? paintRadius * 0.67 : paintRadius, turn)
  if (!primer) placeField(game, stain)
  for (const b of floors) {
    const d = distance(center, b)
    if (d > paintRadius + 0.7 || broken(game, b)) continue
    const factor = 1 - (0.7 * d) / (paintRadius + 0.7)
    fracture(game, b, owner, spell, structural * factor * (heavy ? 1.1 : 0.65), dx, dz)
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
  const y = a.y + 1.1 * a.scale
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
    r,
    splash,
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
export const PAIR_BOOST = 1.21
export const FOUR_BOOST = 1.22
export const SUMMON_DAMAGE = {
  warrior: { light: [25, 19], heavy: [38, 34] },
  ranger: { light: [23, 15], heavy: [34, 24] },
  mage: { light: [30, 24], heavy: [58, 52] },
} as const

// Commit the entire pattern on release so every player sees the same safe
// gaps. Secondary strikes are smaller, and never track a dodging target.
function summon(game: Game, a: Actor, strike: Strike, range: number, preview?: Hazard[]) {
  const { owner, spell, heavy, charge, dx, dz } = strike
  const magic = RECIPES[spell].summon
  if (!magic) return
  const { kind, pattern } = magic
  const boss = a.kind === 'boss'
  const melee = a.role === 'warrior' && !boss
  const full = heavy && charge >= 0.85
  const reach = melee ? (heavy ? 0 : range * 0.64) : range
  const center = clampTarget(game, { x: a.x + dx * reach, z: a.z + dz * reach })
  const radius = summonRadius(spell, boss ? 'mage' : a.role, heavy, charge)
  const spacing = radius * (melee ? 0.87 : 1.32)
  const delay =
    (kind === 'meteor' || kind === 'nova' ? 0.57 : 0.32) +
    (boss ? enemies.boss.summon.delay : heavy ? 0.22 : 0)
  const [base, bonus] = SUMMON_DAMAGE[a.role][heavy ? 'heavy' : 'light']
  const damage = boss
    ? (enemies.boss.summon.damage + game.wave * enemies.boss.summon.damagePerWave) *
      horde[game.difficulty].damage
    : base + bonus * charge
  const power = damage * (spell.length === 4 ? FOUR_BOOST : 1)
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

function detonate(game: Game, h: Hazard, dt: number) {
  h.life = Math.max(0, h.life - dt)
  if (h.life === 0) {
    impact(game, h, { ...h, hazard: h.kind }, h.r)
    return
  }
  if (h.kind === 'vortex' || h.kind === 'nova') {
    for (const a of ecs(game).bodies) {
      if (!opposed(game, h.owner, a) || a.invuln > 0) continue
      const d = distance(h, a)
      if (!covers({ ...h, turn: Math.atan2(h.dx, h.dz) }, a, radius(a))) continue
      const pull = (dt * (a.kind === 'boss' ? enemies.boss.pull : 105)) / Math.max(1, d)
      a.vx += (h.x - a.x) * pull
      a.vz += (h.z - a.z) * pull
    }
  }
}

export function cast(game: Game, a: Actor, attack: Attack) {
  const strike = playerStrike(a, attack)
  const { spell, dx, dz, heavy, charge: c } = strike
  const delivery = form(spell, a.role, attack)
  const advanced = RECIPES[spell].summon
  const boost = advanced ? 0.72 : a.queue.length === 2 ? PAIR_BOOST : a.queue.length === 1 ? 1 : 0.8
  const range = attackRange(a)
  const area = a.role === 'warrior' ? aimRange(a) : 1
  if (game.mode === 'pvp' && a.dash <= 0) a.invuln = 0
  a.queue = []
  a.attack = null
  a.charge = 0
  a.aimHold = heavy ? 0.2 : 0.14
  a.casts++
  if (delivery === 'dud') {
    const cost =
      game.mode === 'training' || game.phase !== 'playing' ? 0 : Math.max(0, Math.min(a.hp - 1, 5 + 3 * c))
    a.hp -= cost
    a.vx -= dx * 8
    a.vz -= dz * 8
    a.vy = Math.max(a.vy, 3)
    a.cooldown = 0.96
    a.stun = Math.max(a.stun, 0.28)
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
    return
  }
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
    if (!heavy) enqueue(game, playerShot(game, a, strike, range))
  }
  if (advanced) a.cooldown += spell.length === 4 ? 0.55 : 0.34
}

export function monsterCast(game: Game, a: Actor) {
  if (a.kind === 'player') return
  const spell = recipe(a.queue)
  const { dx, dz } = a
  const boss = a.kind === 'boss'
  const heavy = a.attack === 'heavy'
  const species = enemies[a.kind]
  const damage = boss && heavy ? enemies.boss.heavy.damage : species.damage
  const tier = horde[game.difficulty]
  const power = damage * (1 + 0.035 * (game.wave - 1)) * tier.damage
  // Let beginners recover sooner from a swoop or an ambush. Keep the
  // telegraph's normalized progress separate from the actual impulse.
  const wild = a.kind === 'pouncer' || a.kind === 'arcwing' || a.kind === 'sower'
  const charge = wild ? tier.charge : a.charge
  const strike: Strike = { owner: a.id, spell, heavy, charge, power, dx, dz }
  const area = attackRange(a)
  emit(game, 'cast', a.id, a, spell, { heavy, charge: a.charge, dx, dz, y: a.y + 1, r: aimRange(a) })
  if (RECIPES[spell].summon) {
    summon(game, a, strike, a.range ?? area)
  } else if ('shot' in species) {
    const { offsets, speed, splash, life, radius } = species.shot
    for (const offset of offsets) launch(game, a, strike, offset, speed, splash, life, radius)
  } else if ('seed' in species) {
    const range = a.range ?? species.seed.range
    const duration = species.seed.flight(range)
    launch(game, a, strike, 0, range / duration, area, duration, species.seed.radius, true)
  } else if (boss && !heavy) {
    const { ring } = enemies.boss
    const { count, speed, second } = bossVolley(game.wave, a)
    for (let i = 0; i < count; i++) {
      const angle = (i * 2 * Math.PI) / count
      launch(game, a, strike, angle, speed, ring.splash, ring.life, ring.radius)
      // The Overprint's offset second ring crosses gaps in the first.
      if (second)
        launch(
          game,
          a,
          strike,
          angle + Math.PI / count,
          second.speed,
          second.splash,
          second.life,
          second.radius,
        )
    }
  } else {
    impact(game, a, strike, area, undefined, undefined, !heavy)
  }
  a.casts++
  a.attack = null
  a.charge = 0
  a.queue = []
  a.cooldown = species.recovery
}

type Contact = { wall?: Block; actor?: Combatant; other?: Projectile; reaction?: Reaction; field?: Field }
function contactShot(game: Game, p: Projectile, candidates: readonly Combatant[]): Contact | undefined {
  const wall = projectileBlock(game, p, p.y, p.r)
  if (wall) return { wall }

  // A player can intercept a shot intended for a teammate. A deliberate
  // dodge lets it pass. Spawn protection still blocks it without injury.
  for (const actor of candidates) {
    if (actor.id === p.owner || actor.hp <= 0 || actor.dash > 0) continue
    // Fixed-height bolts and beams must be able to target a low runner.
    // Mortars still clear the actual shell on their way to the cursor.
    const height = actor.kind === 'roach' && !p.lob ? 1.25 : 1.95 * actor.scale
    if (p.y - p.r > actor.y + height || p.y + p.r < actor.y) continue
    if (distance(p, actor) <= radius(actor) + p.r) return { actor }
  }

  const element = !RECIPES[p.spell].summon && reagent(p.spell)
  if (element) {
    for (const other of game.projectiles) {
      if (other.life <= 0 || other.owner === p.owner || RECIPES[other.spell].summon) continue
      const reach = p.r + other.r
      if (Math.abs(other.y - p.y) > reach || distance(other, p) > reach) continue
      const reaction = mix(element, reagent(other.spell))
      if (reaction) return { other, reaction }
    }
    if (p.vy <= 0 && p.y - p.r <= ground(game, p) + 1.25) {
      const surface = surfaceMix(game, p, p.spell)
      if (surface) return surface
    }
  }
  if (tileAt(game, p) && p.y - (p.lob ? 0 : p.r) <= ground(game, p)) return {}
}

// Subdivide fast shots to less than half the smallest combined radii. This
// also traces an entire beam in one tick. Only the local shot is mutated.
function advance(game: Game, p: Projectile, dt: number): Contact | undefined {
  const travel = Math.min(dt, p.life)
  const steps = Math.max(1, Math.ceil((travel * Math.hypot(p.vx, p.vz, p.vy)) / 0.12))
  const h = travel / steps
  // Cull against the swept segment once, including for full-length aim
  // previews. Enemy shots pass above their own tiny ground units.
  const world = ecs(game)
  let candidates: readonly Combatant[] = world.solid
  if (world.swarm.length && !p.owner.startsWith('mob-')) {
    const endX = p.x + p.vx * travel,
      endZ = p.z + p.vz * travel
    const x0 = Math.min(p.x, endX),
      x1 = Math.max(p.x, endX)
    const z0 = Math.min(p.z, endZ),
      z1 = Math.max(p.z, endZ)
    candidates = world.bodies.filter((a) => {
      const r = radius(a) + p.r
      return a.x >= x0 - r && a.x <= x1 + r && a.z >= z0 - r && a.z <= z1 + r
    })
  }
  for (let i = 0; i < steps; i++) {
    p.x += p.vx * h
    p.z += p.vz * h
    if (p.lob) {
      p.y += p.vy * h - 14 * h * h
      p.vy -= 28 * h
    }
    const hit = contactShot(game, p, candidates)
    if (hit || Math.max(Math.abs(p.x), Math.abs(p.z)) > MAX_EDGE) {
      p.life = 0
      return hit
    }
  }
  p.life -= travel
  if (p.life === 0 && (p.lob || p.placed) && tileAt(game, p)) return {}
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
  const range = attackRange(a)
  const p = playerShot(game, a, strike, range, angle)
  const hit = advance(game, p, p.life)
  if (!hit && delivery !== 'beam') return
  if (hit?.other) strike.reaction = hit.reaction
  strike.surface = hit?.field
  const result = hit
    ? resolve(game, p, strike, Math.max(p.splash, hit.other?.splash ?? 0), hit.actor, hit.wall)
    : { p, strike, splash: splashRadius(spell, p.splash), links: [] }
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
  for (const field of world.fields) field.life = field.duration - (game.time - field.time)
  for (const p of world.shots) if (p.life > 0) flight(game, p, dt)
  for (const h of world.marks) detonate(game, h, dt)
  for (const e of world.timed) if (e.life <= 0) world.destroy(e)
  world.flush()
}
