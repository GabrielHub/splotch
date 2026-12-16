import {
  RECIPES,
  aimRange,
  attackRange,
  splashRadius,
  summonRadius,
  broken,
  pool,
  recipe,
  type Actor,
  type Attack,
  type Block,
  type EventKind,
  type Game,
  type GameEvent,
  type Hazard,
  type HazardKind,
  type Paint,
  type Point,
  type Projectile,
  type Spell,
} from './model.ts'
import { ground, radius, distance, contact, projectileBlock, obstacle } from './collision.ts'
import { active, clampTarget, layout, MAX_EDGE, tileAt } from './terrain.ts'

export function emit(
  game: Game,
  kind: EventKind,
  owner: string,
  p: Point,
  spell: Spell = 'ink',
  extra: Partial<GameEvent> = {},
) {
  game.events.push({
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
  })
}

export function opposed(game: Game, from: string, to: Actor) {
  if (from === to.id || to.hp <= 0) return false
  if (game.mode === 'pvp') return true
  // A projectile may outlive its owner. Preserve allegiance on disconnect
  // and when a slain monster leaves the actor list.
  const source = game.actors.find((a) => a.id === from)
  const allied = source ? source.kind === 'player' : !from.startsWith('mob-')
  return allied !== (to.kind === 'player')
}

function paint(game: Game, source: string, p: Point, spell: Spell, r: number) {
  game.paint.push({
    x: p.x,
    z: p.z,
    r,
    id: ++game.seq,
    owner: source,
    spell,
    color: RECIPES[spell].color,
    time: game.time,
  })
  if (game.paint.length > 600) game.paint.shift()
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
  if (b.kind !== 'floor') paint(game, owner, b, spell, Math.max(1, b.w * 0.36))
}

export function hurt(
  game: Game,
  owner: string,
  target: Actor,
  power: number,
  spell: Spell,
  dx: number,
  dz: number,
  silent = false,
) {
  if (target.hp <= 0 || target.invuln > 0 || power <= 0) return
  if (game.mode === 'training' && target.kind === 'player') return
  const source = game.actors.find((a) => a.id === owner)
  const value = Math.min(target.hp, power)
  target.hp -= value
  target.lastHit = owner
  target.lastHitAt = game.time
  if (source && source !== target) source.damage += value
  if (!silent)
    emit(game, 'hit', owner, target, spell, { target: target.id, dx, dz, y: target.y + target.scale, value })
  if (target.hp > 0) return
  target.deaths++
  target.respawn = game.mode === 'training' ? 2 : game.mode === 'pvp' ? 3 : 0
  target.attack = null
  target.charge = 0
  target.windup = 0
  if (source && source !== target) source.kills++
  emit(game, 'death', owner, target, spell, { target: target.id, dx, dz, y: target.y, r: target.scale * 2 })
  if (tileAt(game, target)) paint(game, owner, target, spell, target.scale * 1.8)
}

function restore(game: Game, source: Actor, amount: number, silent = false) {
  if (source.hp <= 0 || source.hp >= source.maxHp) return
  const value = Math.min(source.maxHp - source.hp, amount)
  source.hp += value
  if (!silent) emit(game, 'heal', source.id, source, 'a', { target: source.id, value, y: source.y + 1 })
}

// Fresh pools have a short gameplay lifetime. The stain remains after drying.
// Only the strongest pool of a given kind applies, independent of frame rate.
export function tickPaint(game: Game, a: Actor, dt: number) {
  let heal = false,
    fire: Paint | undefined
  for (let i = game.paint.length - 1; i >= 0; i--) {
    const p = game.paint[i]
    if (game.time - p.time > 3.2) break
    const field = pool(p.spell)
    if (!field || distance(a, p) > p.r || a.y - ground(game, a) > 0.6) continue
    if (field === 'heal' && !opposed(game, p.owner, a)) heal = true
    if (!fire && field === 'burn' && opposed(game, p.owner, a)) fire = p
  }
  if (heal) restore(game, a, 6 * dt, true)
  if (fire) hurt(game, fire.owner, a, 8 * dt, fire.spell, 0, 0, true)
  if (a.burn > 0) hurt(game, a.burnBy, a, 6 * Math.min(a.burn, dt), 'b', 0, 0, true)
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
}
function chain(game: Game, first: Actor, strike: Strike, wet: boolean) {
  const { owner, spell, power } = strike
  const visited = new Set<Actor>([first])
  let last = first
  const count = (spell.includes('yy') ? 4 : spell.includes('x') ? 2 : 1) + (wet ? 2 : 0)
  for (let i = 0; i < count; i++) {
    let next: Actor | undefined,
      range = wet ? 7 : 5
    for (const enemy of game.actors) {
      if (visited.has(enemy) || !opposed(game, owner, enemy)) continue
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
      next.stun = Math.max(next.stun, next.kind === 'boss' ? 0.1 : 0.45)
    hurt(game, owner, next, power * 0.56 * Math.pow(0.86, i), spell, dx, dz)
    visited.add(next)
    last = next
  }
}

function strikeActor(
  game: Game,
  target: Actor,
  strike: Strike,
  dx: number,
  dz: number,
  strength: number,
  canChain: boolean,
) {
  if (target.invuln > 0 || target.hp <= 0) return
  const { owner, spell, power, heavy, charge, hazard } = strike
  const source = game.actors.find((a) => a.id === owner)
  const wet = target.slow > 0
  const armored = target.kind === 'player' && target.role === 'warrior'
  const resist = target.kind === 'boss' ? 0.2 : target.kind === 'brute' ? 0.65 : armored ? 0.85 : 1
  let force = (heavy ? 11 + 10 * charge : 5 + 6 * charge) * strength * resist
  let damage = power * strength
  // An advanced shot marks the hit. Save the big impulse and reactions
  // for its telegraphed follow-up so a direct hit does not spoil the combo.
  const primer = RECIPES[spell].summon && !hazard
  const fire =
    spell === 'b' ||
    spell === 'bb' ||
    spell === 'by' ||
    spell === 'ba' ||
    (hazard && spell.includes('b') && (!spell.includes('x') || pool(spell) === 'burn'))
  const water = spell === 'x' || spell === 'xx' || spell === 'xb' || (hazard && spell.includes('x') && !fire)
  const electric =
    spell === 'y' ||
    spell === 'yy' ||
    spell === 'xy' ||
    (hazard && spell.includes('y') && (hazard === 'bolt' || hazard === 'bloom' || spell === 'xyy'))
  const eruption = hazard === 'quake' || hazard === 'meteor' || hazard === 'nova'
  if (water) {
    force *= spell === 'xx' ? 2 : 1.4
    target.slow = Math.max(target.slow, 1.7)
    if (target.burn > 0) {
      target.burn = 0
      damage += 10
      emit(game, 'impact', owner, target, 'xb', { r: 2 })
    }
  }
  if (fire) {
    target.burnBy = owner
    target.burn = Math.max(target.burn, pool(spell) === 'burn' ? 2.4 : 1.6)
    if (wet) {
      target.slow = 0
      damage += 10
      emit(game, 'impact', owner, target, 'xb', { r: 2 })
    }
  }
  if (spell === 'a' || spell === 'aa' || hazard === 'bloom') {
    if (source) restore(game, source, Math.min(target.hp, damage) * 0.19)
  }
  if (spell === 'aa' || spell === 'ba' || hazard === 'bloom')
    target.root = Math.max(target.root, 1.2 * resist)
  if (electric && (wet || spell.includes('x'))) target.stun = Math.max(target.stun, 0.5 * resist)
  if (primer) force *= 0.15
  if (hazard === 'frost') {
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
  hurt(game, owner, target, damage, spell, dx, dz)
  if (canChain && electric) chain(game, target, strike, wet)
}

// A single point of resolution for projectile, melee and slam damage. The
// primary target is pushed along the shot direction even on a grazing hit.
function impact(
  game: Game,
  p: Point,
  strike: Strike,
  r: number,
  primary?: Actor,
  block?: Block,
  sweep = false,
  y = ground(game, p),
) {
  const { owner, spell, power, heavy, charge, dx, dz, hazard } = strike
  const structural = power * (hazard === 'meteor' || hazard === 'quake' || hazard === 'nova' ? 2.2 : 1)
  const splash = hazard ? r : splashRadius(spell, r)
  const paintRadius = Math.max(splash, pool(spell) ? 2 : heavy ? 1.75 : 0.95)
  const center = sweep ? { x: p.x + dx * splash * 0.57, z: p.z + dz * splash * 0.57 } : p
  let chained = false
  if (primary) {
    strikeActor(game, primary, strike, dx, dz, 1, true)
    chained = true
  }
  for (const target of game.actors) {
    if (target === primary || target.invuln > 0 || !opposed(game, owner, target)) continue
    const d = distance(p, target)
    if (d > splash + radius(target)) continue
    const nx = d > 0.01 ? (target.x - p.x) / d : dx,
      nz = d > 0.01 ? (target.z - p.z) / d : dz
    if (sweep && nx * dx + nz * dz < 0.23) continue
    if (splash < 2 && obstacle(game, p, target)) continue
    const intensity = 1 - (sweep ? 0.38 : 0.5) * Math.min(1, d / splash)
    strikeActor(game, target, strike, nx, nz, intensity, !chained)
    chained = true
  }
  if (block) fracture(game, block, owner, spell, structural * 1.22, dx, dz)
  let hit = chained || !!block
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
  paint(game, owner, center, spell, sweep ? paintRadius * 0.67 : paintRadius)
  for (const b of floors) {
    const d = distance(center, b)
    if (d > paintRadius + 0.7 || broken(game, b)) continue
    const factor = 1 - (0.7 * d) / (paintRadius + 0.7)
    fracture(game, b, owner, spell, structural * factor * (heavy ? 1.1 : 0.65), dx, dz)
  }
}

function launch(
  game: Game,
  a: Actor,
  strike: Strike,
  angle: number,
  speed: number,
  splash: number,
  life: number,
  r: number,
  pierce = 0,
  lob = false,
) {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const dx = strike.dx * c - strike.dz * s,
    dz = strike.dz * c + strike.dx * s
  const y = a.y + 1.1 * a.scale
  const landing = lob
    ? clampTarget(game, { x: a.x + dx * speed * life, z: a.z + dz * speed * life })
    : undefined
  game.projectiles.push({
    id: ++game.seq,
    x: a.x,
    z: a.z,
    y,
    vx: landing ? (landing.x - a.x) / life : dx * speed,
    vz: landing ? (landing.z - a.z) / life : dz * speed,
    vy: landing ? 14 * life + (ground(game, landing) - y) / life : 0,
    owner: a.id,
    spell: strike.spell,
    color: RECIPES[strike.spell].color,
    heavy: strike.heavy,
    charge: strike.charge,
    power: strike.power,
    r,
    splash,
    life,
    pierce,
    hits: [],
    lob,
  })
}

// Base damage and the extra damage earned by fully charging.
const SUMMON_DAMAGE = {
  warrior: { light: [25, 19], heavy: [38, 34] },
  ranger: { light: [23, 15], heavy: [34, 24] },
  mage: { light: [30, 24], heavy: [58, 52] },
} as const

// Commit the entire pattern on release so every player sees the same safe
// gaps. Secondary strikes are smaller, and never track a dodging target.
function summon(game: Game, a: Actor, strike: Strike, range: number) {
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
  const delay = (kind === 'meteor' || kind === 'nova' ? 0.57 : 0.32) + (boss ? 0.58 : heavy ? 0.22 : 0)
  const [base, bonus] = SUMMON_DAMAGE[a.role][heavy ? 'heavy' : 'light']
  const damage = boss ? 19 + game.wave * 0.8 : base + bonus * charge
  const power = damage * (spell.length === 4 ? 1.22 : 1)
  const first = game.hazards.length
  function mark(forward: number, side: number, offset: number, scale = 1) {
    const point = clampTarget(game, {
      x: center.x + dx * forward - dz * side,
      z: center.z + dz * forward + dx * side,
    })
    // At a corner several off-map marks can snap to the same slab. Keep a
    // single strike there unless the recipe explicitly calls for pulses.
    if ((forward || side) && pattern !== 'hunt') {
      if (distance(point, center) < radius * 0.45) return
      for (let i = first; i < game.hazards.length; i++)
        if (distance(point, game.hazards[i]) < radius * 0.45) return
    }
    const duration = delay + offset
    game.hazards.push({
      ...point,
      id: ++game.seq,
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
    })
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
      const targets = game.actors
        .filter(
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

function detonate(game: Game, h: Hazard, dt: number) {
  h.life = Math.max(0, h.life - dt)
  if (h.life === 0) {
    impact(game, h, { ...h, hazard: h.kind }, h.r)
    return false
  }
  if (h.kind === 'vortex' || h.kind === 'nova') {
    for (const a of game.actors) {
      if (!opposed(game, h.owner, a) || a.invuln > 0) continue
      const d = distance(h, a)
      if (d > h.r + radius(a)) continue
      const pull = (dt * (a.kind === 'boss' ? 22 : 105)) / Math.max(1, d)
      a.vx += (h.x - a.x) * pull
      a.vz += (h.z - a.z) * pull
    }
  }
  return true
}

export function cast(game: Game, a: Actor, attack: Attack) {
  const spell = recipe(a.queue)
  const heavy = attack === 'heavy',
    c = a.charge
  const { dx, dz } = a
  const strike: Strike = { owner: a.id, spell, power: 0, heavy, charge: c, dx, dz }
  const advanced = RECIPES[spell].summon
  const boost = advanced ? 0.72 : a.queue.length === 2 ? 1.21 : a.queue.length === 1 ? 1 : 0.8
  const range = attackRange(a)
  const area = a.role === 'warrior' ? aimRange(a) : 1
  if (game.mode === 'pvp' && a.dash <= 0) a.invuln = 0
  a.queue = []
  a.attack = null
  a.charge = 0
  a.aimHold = heavy ? 0.2 : 0.14
  a.casts++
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
      if (!opposed(game, orb.owner, a) || distance(orb, a) > area) continue
      if (!heavy && dx * (orb.x - a.x) + dz * (orb.z - a.z) < 0) continue
      orb.owner = a.id
      orb.vx = dx * 20
      orb.vz = dz * 20
      orb.vy = 0
      orb.lob = false
      orb.color = RECIPES[spell].color
      orb.spell = spell
      orb.life = 1.25
      orb.hits = []
    }
  } else if (a.role === 'ranger') {
    a.cooldown = heavy ? 0.64 : 0.2
    strike.power = (heavy ? 16 + 9 * c : 18 + 16 * c) * boost
    if (heavy) {
      const spread = c >= 0.9 ? 2 : 1
      for (let i = -spread; i <= spread; i++) launch(game, a, strike, i * 0.135, 32, 0.5, 1, 0.17)
    } else launch(game, a, strike, 0, 38, 0.35, 0.93, 0.15, c >= 0.8 ? 3 : 1)
  } else {
    a.cooldown = heavy ? 0.78 : 0.31
    strike.power = (heavy ? 35 + 33 * c : 20 + 18 * c) * boost
    if (heavy && !advanced) {
      const duration = 0.36 + range / 32
      launch(game, a, strike, 0, range / duration, 2.65 + 1.25 * c, duration, 0.36 + 0.13 * c, 0, true)
    } else if (!heavy) launch(game, a, strike, 0, 20, 1.05 + 0.45 * c, 1.25, 0.23 + 0.09 * c)
  }
  if (advanced) a.cooldown += spell.length === 4 ? 0.55 : 0.34
}

export function monsterCast(game: Game, a: Actor) {
  const spell = recipe(a.queue)
  const { dx, dz } = a
  const boss = a.kind === 'boss'
  const heavy = a.attack === 'heavy'
  const ranger = a.kind === 'gunner'
  const power = (boss ? (heavy ? 30 : 11) : ranger ? 10 : heavy ? 22 : 10) * (1 + 0.035 * (game.wave - 1))
  const strike: Strike = { owner: a.id, spell, heavy, charge: a.charge, power, dx, dz }
  const area = attackRange(a)
  emit(game, 'cast', a.id, a, spell, { heavy, charge: a.charge, dx, dz, y: a.y + 1, r: aimRange(a) })
  if (RECIPES[spell].summon) {
    summon(game, a, strike, a.range ?? area)
  } else if (ranger) {
    launch(game, a, strike, 0, 10, 0.53, 2.3, 0.19)
  } else if (boss && !heavy) {
    const double = game.wave % 6 === 0
    const count = (a.hp < a.maxHp / 2 ? 16 : 12) - (double ? 4 : 0)
    for (let i = 0; i < count; i++) {
      const angle = (i * 2 * Math.PI) / count
      launch(game, a, strike, angle, double ? 12 : 9, 1.1, 2.4, 0.27)
      // The Overprint's offset second ring crosses gaps in the first.
      if (double) launch(game, a, strike, angle + Math.PI / count, 6.5, 1, 3, 0.23)
    }
  } else {
    impact(game, a, strike, area, undefined, undefined, !heavy)
  }
  a.casts++
  a.attack = null
  a.charge = 0
  a.queue = []
  a.cooldown = boss ? 1.15 : ranger ? 1.7 : heavy ? 1.5 : 1.04
}

function flight(game: Game, p: Projectile, dt: number) {
  const h = Math.min(dt, p.life)
  p.x += p.vx * h
  p.z += p.vz * h
  if (p.lob) {
    p.y += p.vy * h - 14 * h * h
    p.vy -= 28 * h
  }
  p.life -= h
  const wall = projectileBlock(game, p, p.y, p.r)
  const speed = Math.max(0.01, Math.hypot(p.vx, p.vz))
  const strike: Strike = {
    owner: p.owner,
    spell: p.spell,
    charge: p.charge,
    power: p.power,
    heavy: p.heavy,
    dx: p.vx / speed,
    dz: p.vz / speed,
  }
  if (wall) {
    impact(game, p, strike, p.splash, undefined, wall, false, p.y)
    return false
  }
  // Shots can clear gaps between skyways. Only a real slab can stop a
  // projectile or receive paint, even at the end of a ballistic arc.
  if (!tileAt(game, p)) return p.life > 0 && Math.max(Math.abs(p.x), Math.abs(p.z)) <= MAX_EDGE
  for (const actor of game.actors) {
    if (!opposed(game, p.owner, actor) || actor.invuln > 0 || p.hits.includes(actor.id)) continue
    if (p.y - p.r > actor.y + 1.95 * actor.scale || p.y + p.r < actor.y) continue
    if (distance(p, actor) > radius(actor) + p.r) continue
    impact(game, p, strike, p.splash, actor, undefined, false, p.y)
    if (p.pierce <= 0) return false
    p.pierce--
    p.power *= 0.86
    p.hits.push(actor.id)
  }
  const floor = ground(game, p)
  const landed = p.y - (p.lob ? 0 : p.r) <= floor
  if (p.life <= 0 || landed) {
    if (p.lob || landed) impact(game, p, strike, p.splash, undefined, undefined, false, floor)
    return false
  }
  return true
}
export function projectiles(game: Game, dt: number) {
  game.projectiles = game.projectiles.filter((p) => flight(game, p, dt))
  game.hazards = game.hazards.filter((h) => detonate(game, h, dt))
}
