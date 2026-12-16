import { ecs } from '../ecs/world.ts'
import {
  ROACH_SCALE,
  RUSH_SPEED,
  RUSH_TIME,
  SWARM_ARC,
  SWARM_LIMIT,
  enemyDamage,
  roachSide,
  vitality,
  type Actor,
  type Combatant,
  type Game,
  type Roach,
} from '../model.ts'
import { emit, fracture, hurt } from '../combat.ts'
import { clamp, contact, ground, obstacle, radius, route, nearby } from '../collision.ts'
import { clampTarget } from '../terrain.ts'
import { look, walk, launched } from './motion.ts'
import { horde } from './rules.ts'

const broodSizes = {
  easy: { width: 32, ranks: 16, delay: 6.8 },
  normal: { width: 48, ranks: 16, delay: 5.6 },
  hard: { width: 60, ranks: 16, delay: 4.9 },
}

// A negative sent count means readying. Zero locks the fan during the
// warning. Positive counts commit the remaining ranks to that same bearing.
export function equipBrood(game: Game, a: Actor) {
  const w = ecs(game)
  const { width, ranks, delay } = broodSizes[game.difficulty]
  w.add(a, 'brood', {
    brood: { width, ranks: ranks + (w.team.length >= 3 ? 4 : 0), sent: -1, next: game.time, interval: delay },
  })
}

function nearest(players: readonly Actor[], body: Combatant) {
  let closest: Actor | undefined
  let best = Infinity
  for (const player of players) {
    if (player.hp <= 0) continue
    const d = (player.x - body.x) ** 2 + (player.z - body.z) ** 2
    if (d < best) {
      best = d
      closest = player
    }
  }
  return closest
}

function launchRank(game: Game, a: Actor, width: number, rank: number) {
  const world = ecs(game)
  const reach = radius(a) + 0.16
  const bearing = Math.atan2(a.dx, a.dz)
  const count = Math.min(width, SWARM_LIMIT - world.swarm.length)
  for (let i = 0; i < count; i++) {
    // Stratify each crest across the whole fan. Stagger the lanes and
    // the leading edge without consuming the match's spawn RNG.
    const id = ++game.seq
    const side = roachSide(id)
    const lane = (2 * (i + 0.5 + side * 0.47)) / count - 1
    const angle = bearing + lane * SWARM_ARC
    const dx = Math.sin(angle),
      dz = Math.cos(angle)
    const r = reach + 0.13 * side
    const p = clampTarget(game, { x: a.x + dx * r, z: a.z + dz * r })
    const speed = RUSH_SPEED * (1 + 0.044 * side + 0.04 * Math.sin(12 * lane + rank * 0.24))
    world.spawnBiter({
      id: 'mob-' + id,
      kind: 'roach',
      scale: ROACH_SCALE,
      ...p,
      y: ground(game, p),
      dx,
      dz,
      vx: dx * speed,
      vz: dz * speed,
      vy: 0,
      ...vitality(1),
      dash: 0,
      side,
      rush: RUSH_TIME + side * 0.09,
    })
  }
}

export function broods(game: Game, dt: number) {
  const world = ecs(game)
  for (const a of world.spawners) {
    if (a.hp <= 0) continue
    const b = a.brood
    if (b.sent < 0) {
      if (game.time < b.next || a.windup > 0 || a.stun > 0 || world.swarm.length >= SWARM_LIMIT) continue
      const target = nearest(world.team, a)
      if (!target) continue
      look(a, target.x - a.x, target.z - a.z)
      a.attack = 'light'
      a.windup = 1.13 * horde[game.difficulty].windup
      a.charge = 0
      b.sent = 0
    }
    walk(a, 0, 0, 0, dt)
    if (a.stun > 0) continue
    if (!b.sent) {
      a.windup = Math.max(0, a.windup - dt)
      a.charge = 1 - a.windup / (1.13 * horde[game.difficulty].windup)
      if (a.windup > 0) continue
      emit(game, 'cast', a.id, a, 'ink', { dx: a.dx, dz: a.dz, y: a.y + 0.55, r: 1.6, charge: 1 })
      a.attack = null
      a.charge = 0
    } else if (game.time < b.next) continue
    launchRank(game, a, b.width, b.sent++)
    if (b.sent >= b.ranks || world.swarm.length >= SWARM_LIMIT) {
      b.sent = -1
      b.next = game.time + b.interval
      a.cooldown = 0.9
    } else b.next = game.time + (b.sent % 4 === 0 ? 0.135 : 0.028)
  }
}

// Each insect seeks independently. Different turning radii and periodic
// inward runs keep dense clouds circulating even against a stationary player.
function pursue(game: Game, a: Roach, target: Actor, dt: number, contactTick: boolean) {
  const next = route(game, a, target)
  let x = next.x - a.x,
    z = next.z - a.z
  const d = Math.sqrt(x * x + z * z)
  const side = a.side
  if (d > 0.001) {
    x /= d
    z /= d
  } else {
    x = a.dx
    z = a.dz
  }
  let forward = 1,
    across = 0
  if (next === target && d < 3.5) {
    const orbit = 0.62 + Math.abs(side) * 1.3 + 0.47 * Math.sin(game.time * 4 + side * 73)
    forward = clamp((d - orbit) * 1.45, -1, 1)
    across = (side < 0 ? -1 : 1) * Math.min(0.79, (3.5 - d) * 0.48)
  } else if (next === target) across = side * 0.22
  look(a, x * forward - z * across, z * forward + x * across)
  walk(a, a.dx, a.dz, (4.6 + 0.8 * side) * horde[game.difficulty].speed, dt)
  if (contactTick && d > 1 && a.stun <= 0 && nearby(game, a).length) {
    const block = obstacle(game, a, next)
    if (block && contact(a, radius(a) + 0.14, block)) fracture(game, block, a.id, 'ink', 1, a.dx, a.dz)
  }
}

export function swarmActions(game: Game, dt: number, previousTime: number) {
  const world = ecs(game)
  if (!world.swarm.length) return
  const contactTick = Math.floor(game.time * 5) !== Math.floor(previousTime * 5)
  for (const a of world.hunters) {
    if (a.hp <= 0) continue
    const target = nearest(world.team, a)
    if (target) pursue(game, a, target, dt, contactTick)
  }
  // No second steering update on the transition tick.
  for (let i = world.rushing.length - 1; i >= 0; i--) {
    const a = world.rushing[i]
    if (a.hp <= 0) continue
    if (a.slow || a.stun || a.root || a.launch) walk(a, a.dx, a.dz, RUSH_SPEED, dt)
    if ((a.rush -= dt) <= 0 || a.root > 0 || a.stun > 0 || launched(a)) {
      world.detach(a, 'rush', 'rush')
      world.add(a, 'seeking', {})
    }
  }
  if (!contactTick) return
  // Sample contact pressure five times a second. Each living bug in
  // reach contributes, with one damage event per victim per sample.
  for (const target of world.team) {
    if (target.hp <= 0 || target.invuln > 0 || target.dash > 0) continue
    let count = 0,
      attacker: Roach | undefined
    for (const a of world.swarm) {
      if (a.hp <= 0 || a.stun > 0 || Math.abs(a.y - target.y) > 0.58) continue
      const d2 = (a.x - target.x) ** 2 + (a.z - target.z) ** 2
      if (
        d2 > 0.95 ** 2 ||
        (world.team.length > 1 && nearest(world.team, a) !== target) ||
        (nearby(game, a).length && obstacle(game, a, target))
      )
        continue
      attacker = a
      count++
    }
    if (attacker)
      hurt(
        game,
        attacker.id,
        target,
        count * 0.014 * enemyDamage(game, attacker),
        'ink',
        attacker.dx,
        attacker.dz,
      )
  }
}
