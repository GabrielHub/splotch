import {
  ELEMENTS,
  MAX_MIX,
  broken,
  form,
  mortarTime,
  shotSpeed,
  idle,
  recipe,
  type Actor,
  type Combatant,
  type Game,
  type Element,
  type Input,
} from '../model.ts'
import { cast, emit, monsterCast, opposed } from '../combat.ts'
import { contact, distance, ground, obstacle, radius, route } from '../collision.ts'
import { active, layout } from '../terrain.ts'
import { ecs } from '../ecs/world.ts'
import { horde, rivals, rand } from './rules.ts'
import { covers } from '../footprint.ts'
import { walk, look, movePlayer } from './motion.ts'
function targetFor(game: Game, a: Actor, ax = 0, az = 0, mouse = false) {
  let best = Infinity,
    target: Combatant | undefined
  const aim = Math.hypot(ax, az)
  for (const other of a.kind === 'player' ? ecs(game).bodies : ecs(game).team) {
    if (!opposed(game, a.id, other)) continue
    const d = distance(a, other)
    if (d < 0.001) continue
    const dot = aim > 0 ? (ax * (other.x - a.x) + az * (other.z - a.z)) / (d * aim) : 1
    const locked = a.lock === other.id
    if (dot < (mouse ? 0.9994 : (a.role === 'warrior' ? 0.91 : 0.989) - (locked ? 0.006 : 0))) continue
    const cost = d + (1 - dot) * 200 - (locked ? 1.4 : 0)
    if (cost >= best) continue
    const coverPenalty = obstacle(game, a, other) ? 9 : 0
    // Opponents crossing paths shouldn't pull aim back and forth every frame.
    const score = cost + coverPenalty
    if (score < best) {
      best = score
      target = other
    }
  }
  return target
}

// A thumbstick has no cursor depth. Prefer an injured ally along the
// indicated line, or the most hurt nearby ally if the stick is neutral.
function aidTarget(game: Game, a: Actor, ax: number, az: number) {
  if (game.mode !== 'horde') return
  const aim = Math.hypot(ax, az)
  let best = Infinity,
    target: Actor | undefined
  for (const other of ecs(game).team) {
    if (other === a || other.hp <= 0 || other.hp >= other.maxHp || other.kind !== 'player') continue
    const d = distance(a, other)
    if (d < 0.01 || d > 18) continue
    const dot = aim ? (ax * (other.x - a.x) + az * (other.z - a.z)) / (d * aim) : 1
    if (dot < 0.94 || obstacle(game, a, other)) continue
    const score = other.hp / other.maxHp + d * 0.015 + 10 * (1 - dot)
    if (score < best) {
      best = score
      target = other
    }
  }
  return target
}

// Iterate flight time against the moving endpoint. Brief impulses and
// dashes are poor estimates of sustained travel.
function intercept(a: Actor, target: Combatant, delivery: ReturnType<typeof form>, bloom: boolean) {
  let x = target.x - a.x,
    z = target.z - a.z
  if (target.dash || target.launch || Math.hypot(target.vx, target.vz) > 10) return { x, z }
  if (delivery === 'projectile' || delivery === 'fan' || delivery === 'mortar') {
    for (let i = 0; i < 4; i++) {
      const d = Math.hypot(x, z)
      const t =
        delivery === 'mortar' ? mortarTime(Math.min(18, d)) : d / (bloom ? 23 : shotSpeed(a.role, delivery))
      x = target.x - a.x + target.vx * t
      z = target.z - a.z + target.vz * t
    }
  }
  return { x, z }
}

function control(game: Game, a: Actor, input: Input, dt: number, first: boolean) {
  if (input.clear || (a.tap && game.time > a.tap.until)) a.tap = undefined
  if (a.stun > 0 && !a.attack && !input.clear && !a.cancelled && (input.light || input.heavy)) {
    const { ax, az, mouse, aimDistance } = input
    a.tap = { until: game.time + 0.15, attack: input.heavy ? 'heavy' : 'light', ax, az, mouse, aimDistance }
  }
  if (!a.stun && a.tap) {
    if (!input.light && !input.heavy) {
      a.attack = a.tap.attack
      input = { ...input, ...a.tap }
    }
    a.tap = undefined
  }
  const { mx, mz, ax, az } = input
  // Include a final element sampled on the trigger release in the aim
  // decision, especially when it changes a shot into a heal or mortar.
  if (first && !input.clear) {
    for (const button of input.press) {
      if (!ELEMENTS.includes(button)) continue
      if (a.queue.length === MAX_MIX) a.queue.shift()
      a.queue.push(button)
    }
  }
  const aim = Math.hypot(ax, az) > 0.12
  const attacking = !input.clear && !a.cancelled && (a.attack || input.heavy || input.light)
  // In Versus lower tiers commit to a line early. A sidestep can beat them.
  const committed = a.bot && game.mode === 'pvp' && a.attack && a.charge >= rivals[game.difficulty].aimTime
  if (attacking && !committed) {
    const spell = recipe(a.queue)
    const attack = a.attack ?? (input.heavy ? 'heavy' : 'light')
    const bloom = spell === 'xa' && a.role !== 'warrior'
    // A pointer chooses a ground point for area magic. Keep a short snap
    // radius around a fighter, so a target behind the cursor cannot steal it.
    const point =
      aim &&
      input.aimDistance !== undefined &&
      a.role !== 'warrior' &&
      (bloom || a.queue.length >= 3 || form(spell, a.role, attack) === 'mortar')
    let target = bloom
      ? point
        ? undefined
        : aidTarget(game, a, aim ? ax : 0, aim ? az : 0)
      : targetFor(game, a, aim ? ax : 0, aim ? az : 0, input.mouse)
    if (point && target && Math.abs(distance(a, target) - input.aimDistance!) > 1.7) target = undefined
    a.lock = target?.id
    const lead = target && intercept(a, target, form(spell, a.role, attack), bloom)
    if (lead) a.range = Math.min(18, Math.hypot(lead.x, lead.z))
    else if (point) a.range = Math.max(bloom ? 0 : 0.6, Math.min(18, input.aimDistance!))
    else if (bloom) a.range = aim ? 7 + 4 * a.charge : 0
    else a.range = undefined
    if (lead) look(a, lead.x, lead.z)
    else if (aim) look(a, ax, az)
    else look(a, mx, mz)
  } else if (!attacking && a.aimHold <= 0) {
    a.lock = a.range = undefined
    if (Math.hypot(mx, mz) > 0.08) look(a, mx, mz)
    else if (aim) look(a, ax, az)
  }
  if (first) {
    if (input.clear) {
      a.queue = []
      a.charge = 0
      a.attack = null
      a.cancelled = input.light || input.heavy
    }
  }
  const dash = movePlayer(game.time, a, input, dt, first, !!attacking)
  if (dash) emit(game, 'dash', a.id, a, recipe(a.queue), { ...dash, r: 1.2 })
  if (!input.light && !input.heavy) a.cancelled = false
  if (a.stun > 0 || a.cancelled) return
  if (!a.attack) a.attack = input.heavy ? 'heavy' : input.light ? 'light' : null
  if (!a.attack) return
  if (input[a.attack]) a.charge = Math.min(1, a.charge + dt / (a.attack === 'heavy' ? 1.05 : 0.66))
  else if (a.cooldown <= 0) cast(game, a, a.attack)
}

function bot(game: Game, a: Actor, dt: number) {
  const target = targetFor(game, a)
  if (!target) return walk(a, 0, 0, 0, dt)
  const difficulty = game.mode === 'pvp' ? game.difficulty : 'hard'
  const skill = rivals[difficulty]
  const d = distance(a, target)
  const melee = a.role === 'warrior'
  const forward = melee ? (d > 2 ? 1 : 0) : d > 10 ? 0.8 : d < 6 ? -0.52 : 0
  const side = melee ? 0 : Math.sin(game.time * 1.45 + a.deaths + 2 * a.skin) * 0.8 * skill.strafe
  const t = idle()
  const next = route(game, a, target)
  const travel = Math.max(0.01, distance(a, next))
  const nx = (next.x - a.x) / travel,
    nz = (next.z - a.z) / travel
  t.mx = (next === target ? nx * forward - nz * side * 0.8 : nx) * skill.pace
  t.mz = (next === target ? nz * forward + nx * side * 0.8 : nz) * skill.pace
  const detour = next !== target && obstacle(game, a, next)
  if (detour) {
    t.ax = nx
    t.az = nz
  }
  if (
    !a.attack &&
    a.stun <= 0 &&
    a.cooldown <= 0 &&
    (detour || (melee ? d < 3.7 || !!obstacle(game, a, target) : d < 15))
  ) {
    const roll = rand(game)
    const count = 1 + skill.mixes.filter((threshold) => roll >= threshold).length
    for (let i = 0; i < count; i++) t.press.push(ELEMENTS[Math.floor(rand(game) * 4)])
    if (difficulty !== 'easy' && count <= 2 && (target.slow || target.burn))
      t.press[0] = target.slow ? 'y' : 'x'
    if (difficulty === 'hard' && form(recipe(t.press), a.role, 'light') === 'dud') t.press.pop()
    if (difficulty !== 'easy' && a.hp < 0.35 * a.maxHp && count === 2) t.press = ['x', 'a']
    else if (recipe(t.press) === 'xa') t.press = ['x', 'y']
    t.heavy = rand(game) < (difficulty === 'easy' ? 0.28 : 0.5)
    t.light = !t.heavy
  } else if (a.attack) {
    const full = a.queue.length === 4 || (difficulty === 'hard' && a.role === 'ranger' && d > 6)
    const parry =
      difficulty === 'hard' &&
      melee &&
      a.attack === 'light' &&
      a.charge >= 0.2 &&
      game.projectiles.some(
        (p) => opposed(game, p.owner, a) && distance(p, a) < 2 && (p.x - a.x) * p.vx + (p.z - a.z) * p.vz < 0,
      )
    t[a.attack] = !parry && a.charge < (a.attack === 'heavy' ? (full ? 0.9 : 0.54) : 0.32)
  }
  if (a.dashCd <= 0 && difficulty !== 'easy') {
    if (melee && d > 4 && d < 7.5) t.dash = true
    if (a.role === 'mage' && d < 2.8 && a.attack) t.dash = true
    const threat = game.hazards.find(
      (h) => h.life < 0.24 && opposed(game, h.owner, a) && covers({ ...h, turn: Math.atan2(h.dx, h.dz) }, a),
    )
    if (threat && difficulty === 'hard') {
      t.dash = true
      t.mx = a.x - threat.x
      t.mz = a.z - threat.z
    }
  }
  const casts = a.casts
  control(game, a, t, dt, true)
  if (a.casts !== casts) a.cooldown += skill.recovery
}

const movement = {
  grunt: { speed: 3.05, range: 1.65, windup: 0.46 },
  brute: { speed: 2.4, range: 2.65, windup: 0.79 },
  gunner: { speed: 3.2, range: 12, windup: 0.6 },
  boss: { speed: 3.75, range: 4, windup: 1.0 },
  pouncer: { speed: 4.35, range: 6.2, windup: 1.07 },
  arcwing: { speed: 4.6, range: 10, windup: 0.72 },
  sower: { speed: 2.65, range: 10, windup: 0.92 },
}

// Commit to the last free spot before cover or a body. The landing
// marker must stay on the same side of a wall as the pouncer.
function pounceRange(game: Game, a: Actor, limit: number) {
  const point = { x: a.x, z: a.z }
  const r = radius(a)
  for (let d = 0.1; d < limit; d += 0.1) {
    point.x = a.x + a.dx * d
    point.z = a.z + a.dz * d
    if (layout(game).structures.some((b) => active(game, b) && !broken(game, b) && contact(point, r, b)))
      return d - 0.1
    if (
      ecs(game).solid.some(
        (other) => other !== a && other.hp > 0 && distance(other, point) < r + radius(other),
      )
    )
      return d - 0.1
  }
  return limit
}

function crowdedShot(game: Game, a: Actor, range: number) {
  return ecs(game).solid.some((other) => {
    if (other === a || other.kind === 'player' || other.hp <= 0) return false
    const dx = other.x - a.x,
      dz = other.z - a.z
    const along = a.dx * dx + a.dz * dz
    return along > 0 && along < range && Math.abs(a.dx * dz - a.dz * dx) < radius(other) + 0.18
  })
}

function monster(game: Game, a: Actor, dt: number) {
  if (a.kind === 'player') return
  if (a.stun > 0 || (a.kind === 'pouncer' && a.root > 0)) {
    // Catch a pouncer with Bramble, or stun it in the air to break the slam.
    if (a.kind === 'pouncer' && a.windup > 0) {
      a.charge = a.windup = 0
      a.attack = null
      a.leaping = false
      a.queue = []
      a.cooldown = 0.65
    }
    return walk(a, 0, 0, 0, dt)
  }
  const target = targetFor(game, a)
  if (!target) return
  const d = distance(a, target)
  const boss = a.kind === 'boss',
    gun = a.kind === 'gunner',
    brute = a.kind === 'brute',
    pouncer = a.kind === 'pouncer',
    moth = a.kind === 'arcwing',
    sower = a.kind === 'sower'
  const tier = horde[game.difficulty]
  const species = movement[a.kind]
  const duration = species.windup * tier.windup
  if (a.windup > 0) {
    if (pouncer && a.windup <= 0.52) {
      // Fixed takeoff vector. Windup includes the flight so the on-screen
      // landing marker counts down to impact, even while the beast travels.
      if (!a.leaping) {
        const range = a.range ?? 0
        const landing = { x: a.x + a.dx * range, z: a.z + a.dz * range }
        const flight = Math.max(dt, Math.ceil(a.windup / dt - 1) * dt)
        a.vx = (a.dx * range) / flight
        a.vz = (a.dz * range) / flight
        a.vy = 13 * (flight + dt) + (ground(game, landing) - a.y) / flight
        a.leaping = true
      }
      a.range = Math.max(0, (a.range ?? 0) - dt * Math.hypot(a.vx, a.vz))
    } else walk(a, 0, 0, 0, dt)
    a.windup = Math.max(0, a.windup - dt)
    a.charge = 1 - a.windup / duration
    if (a.windup === 0) {
      if (a.leaping) {
        a.leaping = false
        a.range = 0
        a.vx = a.vz = 0
      }
      monsterCast(game, a)
      a.cooldown += tier.recovery
    }
    return
  }
  look(a, target.x - a.x, target.z - a.z)
  a.lock = target.id
  const next = route(game, a, target)
  const block = obstacle(game, a, next)
  const range = species.range
  const blocked = block && contact(a, range, block)
  const ready = (d <= range && next === target) || blocked || (boss && a.casts % 2 === 0)
  if (ready && a.cooldown <= 0 && !(moth && crowdedShot(game, a, d))) {
    if (blocked && next !== target && !boss) look(a, next.x - a.x, next.z - a.z)
    a.windup = duration
    a.attack = brute || pouncer || sower || (boss && a.casts % 2 === 1) ? 'heavy' : 'light'
    const palette: Element[] = game.wave % 6 === 0 ? ['y', 'x', 'a', 'b'] : ['b', 'a', 'x', 'y']
    if (pouncer || moth || sower) {
      a.queue = pouncer ? ['x'] : moth ? ['y'] : ['a', 'a']
      a.range = moth ? 11 : Math.min(range, distance(a, next))
      if (pouncer) a.range = pounceRange(game, a, a.range)
      // Lock the telegraphed firing point before takeoff or release.
      a.vx = a.vz = 0
    } else if (boss && a.casts % 4 === 0) {
      a.range = d
      a.queue = game.wave % 6 === 0 ? ['x', 'b', 'y', 'a'] : ['b', 'b', 'b', 'y']
    } else if (boss && game.wave % 6 === 0 && a.attack === 'heavy') a.queue = ['y', 'a']
    else a.queue = boss ? [palette[a.casts % 4]] : gun ? ['b'] : []
    return
  }
  const forward = sower && d < 7 ? -0.85 : (gun || moth) && d < 6 ? -0.55 : d > range * 0.68 ? 1 : 0
  const side = moth ? (a.casts % 2 === 0 ? 0.84 : -0.84) : gun ? Math.sin(game.time * 1.8) * 0.48 : 0
  const speed = species.speed * tier.speed * Math.min(1.5, 1 + 0.024 * (game.wave - 1))
  if (next !== target) {
    look(a, next.x - a.x, next.z - a.z)
    return walk(a, a.dx, a.dz, speed, dt)
  }
  walk(a, a.dx * forward - a.dz * side, a.dz * forward + a.dx * side, speed, dt)
}

export function playerActions(game: Game, inputs: Record<string, Input>, dt: number, first: boolean) {
  const world = ecs(game)
  for (const a of world.humans) if (a.hp > 0) control(game, a, inputs[a.id] ?? idle(), dt, first)
  for (const a of world.rivals) if (a.hp > 0) bot(game, a, dt)
}
export function enemyActions(game: Game, dt: number) {
  const world = ecs(game)
  for (const a of world.dummies) if (a.hp > 0) walk(a, 0, 0, 0, dt)
  for (const a of world.monsters)
    if (a.hp > 0 && (world.get(a.id, 'brood')?.brood.sent ?? -1) < 0) monster(game, a, dt)
}
