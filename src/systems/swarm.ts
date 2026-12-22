import { ecs } from '../ecs/world.ts'
import {
  SWARM_LIMIT,
  roachSide,
  vitality,
  type Actor,
  type Combatant,
  type Game,
  type Roach,
} from '../model.ts'
import { emit, fracture, hurt } from '../combat.ts'
import {
  clamp,
  hasContactMeta,
  groundFromGrid,
  nearbyIn,
  obstacle,
  radius,
  route,
  syncSubsidence,
} from '../collision.ts'
import { clampTarget, layout, tileAtXY, type Layout } from '../terrain.ts'
import { look, walk, launched } from './motion.ts'
import { horde, brood, roach } from '../enemies.ts'

// A negative sent count means readying. Zero locks the fan during the
// warning. Positive counts commit the remaining ranks to that same bearing.
export function equipBrood(game: Game, a: Actor) {
  const w = ecs(game)
  const { width, ranks, delay } = brood.sizes[game.difficulty]
  w.add(a, 'brood', {
    brood: {
      width,
      ranks: ranks + (w.team.length >= 3 ? brood.extraRanks : 0),
      sent: -1,
      next: game.time,
      interval: delay,
    },
  })
}

export function nearest(players: readonly Actor[], body: Combatant) {
  let closest: Actor | undefined
  let best = Infinity
  const bx = body.x,
    bz = body.z
  for (let i = 0; i < players.length; i++) {
    const player = players[i]
    if (player.hp <= 0) continue
    const dx = player.x - bx,
      dz = player.z - bz
    const d = dx * dx + dz * dz
    if (d < best) {
      best = d
      closest = player
    }
  }
  return closest
}

function launchRank(game: Game, a: Actor, width: number, rank: number) {
  const world = ecs(game)
  const map = layout(game)
  const sub = syncSubsidence(game, map)
  // Launch from the mouth. Increasing the shell size shouldn't advance
  // the leading edge of a rank or take time away from the first dodge.
  const reach = 1.114
  const bearing = Math.atan2(a.dx, a.dz)
  const count = Math.min(width, SWARM_LIMIT - world.swarm.length)
  for (let i = 0; i < count; i++) {
    // Stratify each crest across the whole fan. Stagger the lanes and
    // the leading edge without consuming the match's spawn RNG.
    const id = ++game.seq
    const side = roachSide(id)
    const lane = (2 * (i + 0.5 + side * 0.47)) / count - 1
    const angle = bearing + lane * roach.arc
    const dx = Math.sin(angle),
      dz = Math.cos(angle)
    const r = reach + 0.13 * side
    let px = a.x + dx * r,
      pz = a.z + dz * r
    if (!tileAtXY(game, map, px, pz)) {
      const clamped = clampTarget(game, { x: px, z: pz })
      px = clamped.x
      pz = clamped.z
    }
    const speed = roach.rushSpeed * (1 + 0.044 * side + 0.04 * Math.sin(12 * lane + rank * 0.24))
    world.spawnBiter({
      id: 'mob-' + id,
      kind: 'roach',
      scale: roach.scale,
      x: px,
      z: pz,
      y: groundFromGrid(sub, px, pz),
      dx,
      dz,
      vx: dx * speed,
      vz: dz * speed,
      vy: 0,
      ...vitality(roach.hp),
      dash: 0,
      side,
      rush: roach.rushTime + side * 0.09,
    })
  }
}

// A loose clutch creeps in from one corner of the court, already hunting.
export function strays(game: Game, count: number) {
  const world = ecs(game)
  const corner = clampTarget(game, { x: game.wave % 2 ? 11 : -11, z: -11 })
  for (let i = 0; i < count; i++) {
    const id = ++game.seq
    const a = i * 2.4,
      r = 0.32 * Math.sqrt(i)
    const p = clampTarget(game, { x: corner.x + r * Math.sin(a), z: corner.z + r * Math.cos(a) })
    world.spawnBiter({
      id: 'mob-' + id,
      kind: 'roach',
      scale: roach.scale,
      ...p,
      y: 0,
      dx: 0,
      dz: 1,
      vx: 0,
      vz: 0,
      vy: 0,
      ...vitality(roach.hp),
      dash: 0,
      side: roachSide(id),
    })
  }
}

export function broods(game: Game, dt: number) {
  const world = ecs(game)
  for (const a of world.spawners) {
    if (a.hp <= 0) continue
    const b = a.brood
    if (b.sent < 0) {
      if (
        game.time < b.next ||
        a.windup > 0 ||
        a.stun > 0 ||
        (a as Actor).monolith?.rake ||
        world.swarm.length >= SWARM_LIMIT
      )
        continue
      const target = nearest(world.team, a)
      if (!target) continue
      look(a, target.x - a.x, target.z - a.z)
      a.attack = 'light'
      a.windup = brood.windup * horde[game.difficulty].windup
      a.charge = 0
      b.sent = 0
    }
    walk(game, a, 0, 0, 0, dt)
    if (a.stun > 0) continue
    if (!b.sent) {
      a.windup = Math.max(0, a.windup - dt)
      a.charge = 1 - a.windup / (brood.windup * horde[game.difficulty].windup)
      if (a.windup > 0) continue
      emit(game, 'cast', a.id, a, 'ink', { dx: a.dx, dz: a.dz, y: a.y + 0.55, r: 1.6, charge: 1 })
      a.attack = null
      a.charge = 0
    } else if (game.time < b.next) continue
    launchRank(game, a, b.width, b.sent++)
    if (b.sent >= b.ranks || world.swarm.length >= SWARM_LIMIT) {
      b.sent = -1
      b.next = game.time + b.interval
      a.cooldown = brood.recovery
    } else b.next = game.time + (b.sent % 4 === 0 ? brood.groupInterval : brood.rankInterval)
  }
}

function chewCover(game: Game, map: Layout, a: Roach, next: { x: number; z: number }) {
  if (!nearbyIn(map, a.x, a.z).length) return
  const block = obstacle(game, a, next, map)
  if (block && hasContactMeta(a, radius(a) + 0.14, map.metaById[block.id]!))
    fracture(game, block, a.id, 'ink', 1, a.dx, a.dz)
}

// Each insect seeks independently. Different turning radii and periodic
// inward runs keep dense clouds circulating even against a stationary player.
function pursue(
  game: Game,
  map: Layout,
  a: Roach,
  target: Actor,
  dt: number,
  contactTick: boolean,
  speedMul: number,
  targetInCore: boolean,
) {
  const next = targetInCore && Math.abs(a.x) < 8 && Math.abs(a.z) < 8 ? target : route(game, a, target, map)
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
  walk(game, a, a.dx, a.dz, (roach.speed + roach.speedVariation * side) * speedMul, dt)
  if (contactTick && d > 1 && a.stun <= 0) chewCover(game, map, a, next)
}

export function swarmActions(game: Game, dt: number, previousTime: number) {
  const world = ecs(game)
  const swarm = world.swarm
  if (!swarm.length) return
  const map = layout(game)
  const team = world.team
  const teamLen = team.length
  const speedMul = horde[game.difficulty].speed
  const contactTick =
    Math.floor(game.time * roach.hitsPerSecond) !== Math.floor(previousTime * roach.hitsPerSecond)
  const hunters = world.hunters
  if (hunters.length) {
    let aliveCount = 0
    let solo: Actor | undefined
    for (let i = 0; i < teamLen; i++) {
      const p = team[i]
      if (p.hp > 0) {
        solo = p
        aliveCount++
      }
    }
    if (aliveCount === 1) {
      const target = solo!
      const targetInCore = Math.abs(target.x) < 8 && Math.abs(target.z) < 8
      for (let i = 0; i < hunters.length; i++) {
        const a = hunters[i]
        if (a.hp > 0) pursue(game, map, a, target, dt, contactTick, speedMul, targetInCore)
      }
    } else if (aliveCount > 1) {
      for (let i = 0; i < hunters.length; i++) {
        const a = hunters[i]
        if (a.hp <= 0) continue
        const target = nearest(team, a)
        if (target)
          pursue(
            game,
            map,
            a,
            target,
            dt,
            contactTick,
            speedMul,
            Math.abs(target.x) < 8 && Math.abs(target.z) < 8,
          )
      }
    }
  }
  // No second steering update on the transition tick.
  const rushing = world.rushing
  for (let i = rushing.length - 1; i >= 0; i--) {
    const a = rushing[i]
    if (a.hp <= 0) continue
    if (a.slow || a.stun || a.root || a.launch) walk(game, a, a.dx, a.dz, roach.rushSpeed, dt)
    if ((a.rush -= dt) <= 0 || a.root > 0 || a.stun > 0 || launched(a)) {
      world.detach(a, 'rush', 'rush')
      world.add(a, 'seeking', {})
    }
  }
  if (!contactTick) return
  // Sample contact pressure five times a second. Each living bug in
  // reach contributes, with one damage event per victim per sample.
  const reach2 = roach.reach * roach.reach
  const dmgUnit = roach.damage * horde[game.difficulty].damage
  const multiTeam = teamLen > 1
  for (let ti = 0; ti < teamLen; ti++) {
    const target = team[ti]
    if (target.hp <= 0 || target.invuln > 0 || target.dash > 0) continue
    const tx = target.x,
      tz = target.z,
      ty = target.y
    let count = 0,
      attacker: Roach | undefined
    for (let i = 0; i < swarm.length; i++) {
      const a = swarm[i]
      if (a.hp <= 0 || a.stun > 0 || Math.abs(a.y - ty) > 0.58) continue
      const dx = a.x - tx,
        dz = a.z - tz
      if (dx * dx + dz * dz > reach2) continue
      if (multiTeam && nearest(team, a) !== target) continue
      if (nearbyIn(map, a.x, a.z).length && obstacle(game, a, target, map)) continue
      attacker = a
      count++
    }
    if (attacker) hurt(game, attacker.id, target, count * dmgUnit, 'ink', attacker.dx, attacker.dz)
  }
}
