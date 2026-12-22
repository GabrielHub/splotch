// Undertow: a serpent of drained ink. Its plates turn every hit and only the
// tail is soft. Losing one makes it shorter and quicker. With none left the
// head beaches, open, until it slips under and grows two back.
import { hasContactMeta, radius } from '../../collision.ts'
import { crack, emit, fracture } from '../../combat.ts'
import { placeField } from '../../alchemy.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { horde } from '../../enemies.ts'
import { RECIPES, type Game, type Point } from '../../model.ts'
import { clampTarget, layout } from '../../terrain.ts'
import { look } from '../motion.ts'
import { nearest } from '../swarm.ts'
import {
  asked,
  attach,
  batter,
  paced,
  propsOf,
  spare,
  spawnProp,
  type Boss,
  type BossModule,
  type BotPlan,
} from './kit.ts'

export const SWIM = 0,
  AIM = 1,
  CHARGE = 2,
  UNDER = 3,
  BEACHED = 4
export const UNDERTOW = {
  coils: 6,
  regrow: 2,
  // Metres between one stretch of body and the next.
  spacing: 1.5,
  // Metres per second, quicker by `haste` for each tail lost.
  speed: 5,
  haste: 0.09,
  // Radians per second it can turn.
  turn: 1.9,
  // The share of a hit that gets through the plates.
  plate: 0.06,
  // Share of the boss's own health that leaves with each tail.
  shed: 0.09,
  aim: 1.05,
  charge: { speed: 17, seconds: 0.85, width: 1.25, damage: 17 },
  // Swimming contact, softer than a charge.
  bump: 8,
  // After a bump it swims wide for this long.
  wide: 1.8,
  under: 1.9,
  erupt: { r: 3, damage: 19 },
  beached: 7,
  depth: 4.5,
}
export const chargeLength = UNDERTOW.charge.speed * UNDERTOW.charge.seconds

// The wire has no room for a queue of positions, and needs none: each
// stretch keeps a fixed distance behind the one ahead, like a rope.
function drag(boss: Boss<'undertow'>, coils: readonly PropRow[]) {
  let ahead: Point & { y: number } = boss
  for (const c of coils) {
    const dx = c.x - ahead.x,
      dz = c.z - ahead.z
    const d = Math.hypot(dx, dz) || 1
    c.x = ahead.x + (dx / d) * UNDERTOW.spacing
    c.z = ahead.z + (dz / d) * UNDERTOW.spacing
    c.dx = -dx / d
    c.dz = -dz / d
    // The body follows the head down and up again a moment later.
    c.y += (ahead.y - c.y) * 0.16
    if (c.y < -1) spare(c)
    ahead = c
  }
}

function move(game: Game, boss: Boss<'undertow'>, speed: number, dt: number) {
  boss.vx = boss.dx * speed
  boss.vz = boss.dz * speed
  const p = clampTarget(game, { x: boss.x + boss.vx * dt, z: boss.z + boss.vz * dt })
  // It swims straight through standing stone and takes the stone with it.
  if (boss.y > -1)
    for (const m of layout(game).structMeta)
      if (m.block.kind === 'cover' && hasContactMeta(p, radius(boss) * 0.7, m))
        fracture(game, m.block, boss.id, 'x', 40 * dt, boss.dx, boss.dz)
  boss.x = p.x
  boss.z = p.z
}

function dive(game: Game, boss: Boss<'undertow'>) {
  const u = boss.undertow
  u.state = UNDER
  u.clock = paced(game, UNDERTOW.under)
  aimUnder(game, boss)
}
function aimUnder(game: Game, boss: Boss<'undertow'>) {
  const target = nearest(ecs(game).team, boss)
  const p = clampTarget(game, target ?? { x: 0, z: 0 })
  boss.undertow.x = p.x
  boss.undertow.z = p.z
}

function erupt(game: Game, boss: Boss<'undertow'>) {
  const u = boss.undertow
  const { r, damage } = UNDERTOW.erupt
  boss.x = u.x
  boss.z = u.z
  boss.y = 0
  for (const p of ecs(game).team) {
    const dx = p.x - u.x,
      dz = p.z - u.z
    if (Math.hypot(dx, dz) <= r + radius(p)) batter(game, boss, p, damage, 'x', dx, dz, 9)
  }
  // The pool it leaves slows the team, and carries their Spark.
  placeField(game, {
    id: ++game.seq,
    x: u.x,
    z: u.z,
    r: r * 0.85,
    color: RECIPES.x.color,
    owner: boss.id,
    spell: 'x',
    time: game.time,
  })
  emit(game, 'erupt', boss.id, boss, 'x', { r, y: 0 })
}

function grow(game: Game, boss: Boss<'undertow'>, count: number) {
  for (let i = 0; i < count; i++) {
    const c = spawnProp(game, boss, 'coil', boss)
    // Laid out behind the head, away from the middle, so it uncoils inward.
    c.x = boss.x - boss.dx * UNDERTOW.spacing * (i + 1)
    c.z = boss.z - boss.dz * UNDERTOW.spacing * (i + 1)
    c.y = boss.y
    c.dx = boss.dx
    c.dz = boss.dz
  }
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const undertow: BossModule<'undertow'> = {
  equip(game, boss) {
    const u = attach(game, boss, 'undertow')
    grow(game, boss as Boss<'undertow'>, UNDERTOW.coils)
    u.coils = UNDERTOW.coils
    u.next = game.time + asked(game, 3.5)
    u.sound = game.time + asked(game, 9)
  },
  tick(game, boss, dt) {
    const u = boss.undertow
    const coils = propsOf(game, boss)
    const team = ecs(game).team
    // A tail came off since the last tick.
    if (coils.length < u.coils) {
      const lost = u.coils - coils.length
      u.coils = coils.length
      boss.hp = Math.max(1, boss.hp - boss.maxHp * UNDERTOW.shed * lost)
      emit(game, 'shed', boss.id, coils[coils.length - 1] ?? boss, 'x', { r: 2, value: coils.length })
      if (!coils.length) {
        u.state = BEACHED
        u.clock = paced(game, UNDERTOW.beached)
        boss.y = 0
        crack(game, boss.lastHit || boss.id, boss, 'x', 0, 0)
        boss.stun = boss.exposed = u.clock
      }
    }
    for (let i = 0; i < coils.length; i++) coils[i].prop.fill = i === coils.length - 1 ? 1 : 0
    const target = nearest(team, boss)
    const pace =
      (1 + UNDERTOW.haste * Math.max(0, UNDERTOW.coils - coils.length)) * horde[game.difficulty].speed
    const steer = (rate: number) => {
      if (!target) return
      // Swim past the team rather than onto it, so the tail comes round.
      const bearing =
        Math.atan2(target.x - boss.x, target.z - boss.z) +
        (game.time < u.bite ? 1.5 : 0.55 * Math.sin(game.time * 0.9))
      const now = Math.atan2(boss.dx, boss.dz)
      const off = Math.atan2(Math.sin(bearing - now), Math.cos(bearing - now))
      const to = now + Math.max(-rate * dt, Math.min(rate * dt, off))
      look(boss, Math.sin(to), Math.cos(to))
    }
    if (u.clock > 0) u.clock = Math.max(0, u.clock - dt)
    if (u.state === SWIM) {
      boss.y = Math.min(0, boss.y + 9 * dt)
      steer(UNDERTOW.turn * pace)
      if (boss.stun <= 0) move(game, boss, UNDERTOW.speed * pace, dt)
      if (game.time >= u.sound) dive(game, boss)
      else if (game.time >= u.next && target && boss.stun <= 0) {
        u.state = AIM
        u.clock = paced(game, UNDERTOW.aim)
        look(boss, target.x - boss.x, target.z - boss.z)
      }
    } else if (u.state === AIM) {
      boss.vx = boss.vz = 0
      if (u.clock === 0) {
        u.state = CHARGE
        u.clock = UNDERTOW.charge.seconds
      }
    } else if (u.state === CHARGE) {
      move(game, boss, UNDERTOW.charge.speed, dt)
      if (u.clock === 0) {
        u.state = SWIM
        u.next = game.time + asked(game, 4.5) / pace
      }
    } else if (u.state === UNDER) {
      boss.y = Math.max(-UNDERTOW.depth, boss.y - 11 * dt)
      if (boss.y < -1) spare(boss)
      // The mark follows its prey, then holds still long enough to leave it.
      if (u.clock > paced(game, 0.95)) aimUnder(game, boss)
      else {
        look(boss, -u.x || 0.01, -u.z || 0.01)
        const f = 1 - u.clock / paced(game, 0.95)
        boss.x += (u.x - boss.x) * f
        boss.z += (u.z - boss.z) * f
      }
      if (u.clock === 0) {
        boss.invuln = 0
        erupt(game, boss)
        // Phase II goes straight back down for a second breach.
        if (u.fury && !u.again) {
          u.again = 1
          dive(game, boss)
        } else {
          u.again = 0
          u.state = SWIM
          u.next = game.time + asked(game, 3) / pace
          u.sound = game.time + asked(game, 13)
        }
      }
    } else if (u.state === BEACHED) {
      boss.vx = boss.vz = 0
      if (u.clock === 0) {
        boss.stun = boss.exposed = 0
        grow(game, boss, UNDERTOW.regrow)
        u.coils = UNDERTOW.regrow
        dive(game, boss)
      }
    }
    drag(boss, propsOf(game, boss))
    if (boss.y > -1 && u.state !== BEACHED && u.state !== AIM) {
      const fast = u.state === CHARGE
      for (const p of team) {
        const dx = p.x - boss.x,
          dz = p.z - boss.z
        if (Math.hypot(dx, dz) > radius(p) + (fast ? UNDERTOW.charge.width : radius(boss)) + 0.15) continue
        // Thrown to the side it was already on, out of the way of the body.
        const side = dx * boss.dz - dz * boss.dx >= 0 ? 1 : -1
        const landed = batter(
          game,
          boss,
          p,
          fast ? UNDERTOW.charge.damage : UNDERTOW.bump,
          'x',
          boss.dz * side,
          -boss.dx * side,
          fast ? 13 : 7,
        )
        if (landed) u.bite = game.time + UNDERTOW.wide
      }
    }
  },
  busy: () => true,
  ward(_game, boss, target, hit) {
    const soft = target === boss ? boss.undertow.state === BEACHED : !!(target as PropRow).prop.fill
    if (!soft) hit.power *= UNDERTOW.plate
  },
  sealed: (boss, target) =>
    target === boss ? boss.undertow.state !== BEACHED : !(target as PropRow).prop.fill,
  bot(game, boss, a, target) {
    const u = boss.undertow
    plan.move = plan.dash = undefined
    if (u.state === UNDER && Math.hypot(a.x - u.x, a.z - u.z) < UNDERTOW.erupt.r + 1.2) {
      const d = Math.hypot(a.x - u.x, a.z - u.z) || 1
      plan.move = { x: u.x + ((a.x - u.x || 0.1) / d) * 6, z: u.z + ((a.z - u.z) / d) * 6 }
    }
    // Step out from in front of the head.
    const dx = a.x - boss.x,
      dz = a.z - boss.z
    const ahead = dx * boss.dx + dz * boss.dz,
      side = dx * boss.dz - dz * boss.dx
    const charging = u.state === AIM || u.state === CHARGE
    if (boss.y > -1 && ahead > -0.5 && ahead < (charging ? chargeLength + 1 : 4.5) && Math.abs(side) < 2.4) {
      const s = side < 0 ? -1 : 1
      spot.x = a.x + boss.dz * s * 4
      spot.z = a.z - boss.dx * s * 4
      plan.move = spot
      plan.dash = u.state === CHARGE
    }
    if (target && target !== boss && Math.hypot(target.x - a.x, target.z - a.z) < 6) plan.target = target
    else {
      const coils = propsOf(game, boss)
      const tail = coils[coils.length - 1]
      plan.target = tail && tail.invuln <= 0 ? tail : boss
    }
    return plan
  },
}
