// Bellows: a pufferfish holding the last air of a drowned street. Every hit
// fills it a little more, and the bigger it is the harder it lands. Fill it to
// bursting and it tears round the court like a let-go balloon, then lies flat.
// It gulps for breath itself, and drags everyone towards its mouth as it does.
import { reagent } from '../../alchemy.ts'
import { distance, radius } from '../../collision.ts'
import { crack, emit, hurt } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import type { Actor, Combatant, Game, Point } from '../../model.ts'
import { clampTarget } from '../../terrain.ts'
import { look } from '../motion.ts'
import { roll, type Roll } from '../rolling.ts'
import { rand } from '../rules.ts'
import { nearest } from '../swarm.ts'
import { asked, attach, batter, paced, spare, type Boss, type BossModule, type BotPlan } from './kit.ts'

export const SWIM = 0,
  GULP = 1,
  RISE = 2,
  BRISTLE = 3,
  BURST = 4,
  FLAT = 5
export const BELLOWS = {
  // Its size empty and full. Everything it does with its body grows with it.
  size: { least: 1.9, most: 3.7 },
  // How it starts, and what it gets back once it can breathe again.
  start: 0.25,
  // Hits worth this share of its health fill it from empty.
  fill: 0.15,
  // Water fills it faster, and so does anything that lands in its open mouth.
  water: 1.6,
  mouth: 2.4,
  // It lets a little out when nobody has hit it for `rest` seconds.
  leak: { rest: 3, rate: 0.03 },
  swim: { light: 3.4, heavy: 1.7 },
  gulp: { seconds: 2.3, reach: 13, cos: 0.35, pull: 17, bite: 0.7, damage: 14, air: 0.24 },
  // Above this it is too heavy to swim, and comes down on people instead.
  heavy: 0.55,
  rise: { seconds: 1.75, lock: 0.5, high: 8, r: 2.1, more: 2.9, damage: 18 },
  // Spines run out along the floor in `count` straight lines, and once more
  // between them when it is angry.
  bristle: { seconds: 1.15, again: 0.6, count: 10, reach: 11, width: 0.62, damage: 13 },
  burst: { seconds: 3.1, speed: 19, turn: 2.3, damage: 13, bowl: 16 },
  flat: 6.5,
  // Shares of a spell that get through while it holds its breath, and after.
  plate: 0.12,
  soft: 0.8,
  // Going off costs it this share of its health.
  toll: 0.05,
}
// It bounces off everything and breaks nothing.
const LOOSE: Roll = { drag: 0, brake: 0, top: 20, bounce: 0.95, smash: 0, gentle: 99, pen: 13 }

// Step the size, so a room isn't sent a new body with every hit. The picture
// eases between steps.
export const sizeOf = (air: number) =>
  Math.round((BELLOWS.size.least + (BELLOWS.size.most - BELLOWS.size.least) * air) * 5) / 5
// Seconds from the floor and back to it. The second drop of an angry pair is quicker.
export const riseSeconds = (game: Game, again: number) =>
  paced(game, BELLOWS.rise.seconds) * (again ? 0.8 : 1)
export const slamRadius = (air: number) => BELLOWS.rise.r + BELLOWS.rise.more * air
// Where a line of spines runs. `turn` is the way the first one points.
export const spine = (turn: number, i: number, half: boolean) =>
  turn + ((i + (half ? 0.5 : 0)) * Math.PI * 2) / BELLOWS.bristle.count
// Whether a point is in the water it is drawing in.
export function drawn(boss: Pick<Actor, 'x' | 'z' | 'dx' | 'dz'>, p: Point) {
  const dx = p.x - boss.x,
    dz = p.z - boss.z
  const d = Math.hypot(dx, dz)
  return d < BELLOWS.gulp.reach && (d < 1.5 || (dx * boss.dx + dz * boss.dz) / d > BELLOWS.gulp.cos)
}

function burst(game: Game, boss: Boss<'bellows'>, owner: string) {
  const b = boss.bellows
  b.state = BURST
  b.clock = BELLOWS.burst.seconds
  b.by = ecs(game).fighter(owner) ? 1 : 0
  // Off the way it was hit, or any way at all.
  const a = Math.atan2(boss.dx, boss.dz) + Math.PI + (rand(game) - 0.5) * 1.6
  boss.vx = Math.sin(a) * BELLOWS.burst.speed
  boss.vz = Math.cos(a) * BELLOWS.burst.speed
  b.veer = rand(game) < 0.5 ? -1 : 1
  b.air = 1
  crack(game, owner || boss.id, boss, 'ink', 0, 0)
  through = true
  hurt(game, owner || boss.id, boss, boss.maxHp * BELLOWS.toll, 'ink', 0, 0)
  through = false
  emit(game, 'pop', owner || boss.id, boss, 'ink', {
    target: boss.id,
    r: boss.scale * 1.2,
    y: boss.scale * 0.6,
    heavy: true,
  })
}
// Its own toll passes its ward.
let through = false

function rest(game: Game, boss: Boss<'bellows'>, seconds: number) {
  boss.bellows.state = SWIM
  boss.bellows.clock = 0
  boss.bellows.next = game.time + asked(game, seconds)
}

// Move there, but never further in one step than it could swim or fly. A wall
// or the rim can ask for much more.
function glide(boss: Actor, x: number, z: number, most: number) {
  const dx = x - boss.x,
    dz = z - boss.z
  const k = Math.min(1, most / (Math.hypot(dx, dz) || 1))
  boss.x += dx * k
  boss.z += dz * k
}

function swim(game: Game, boss: Boss<'bellows'>, target: Combatant, dt: number) {
  const b = boss.bellows
  const { light, heavy } = BELLOWS.swim
  const dx = target.x - boss.x,
    dz = target.z - boss.z
  const d = Math.hypot(dx, dz) || 1
  // It hangs about just out of arm's reach, and drifts round whoever it wants.
  const gap = radius(boss) + 3.4
  const push = Math.max(-1, Math.min(1, (d - gap) / 1.5))
  const pace = light + (heavy - light) * b.air
  const side = 0.45 * b.veer
  const k = 1 - Math.exp(-2.6 * dt)
  boss.vx += (((dx * push - dz * side) / d) * pace - boss.vx) * k
  boss.vz += (((dz * push + dx * side) / d) * pace - boss.vz) * k
  const to = clampTarget(game, { x: boss.x + boss.vx * dt, z: boss.z + boss.vz * dt })
  const r = Math.hypot(to.x, to.z)
  const pen = r > 11 ? 11 / r : 1
  if (pen < 1) b.veer = -b.veer || 1
  // Dropped out by the rim, it swims back in.
  glide(boss, to.x * pen, to.z * pen, 5 * dt)
  turnTo(boss, dx, dz, 3.4 * dt)
}
function turnTo(boss: Actor, dx: number, dz: number, k: number) {
  const d = Math.hypot(dx, dz) || 1
  look(boss, boss.dx + (dx / d) * k, boss.dz + (dz / d) * k)
}

function gulp(game: Game, boss: Boss<'bellows'>, dt: number) {
  const { pull, bite, damage } = BELLOWS.gulp
  const world = ecs(game)
  const jaw = radius(boss) + bite
  for (const a of world.bodies) {
    if (a === boss || a.hp <= 0 || a.kind === 'roach' || a.dash > 0 || !drawn(boss, a)) continue
    if ((a as Partial<Actor>).prop) continue
    const dx = boss.x - a.x,
      dz = boss.z - a.z
    const d = Math.hypot(dx, dz) || 1
    if (d < jaw + radius(a)) {
      if (a.kind === 'player') batter(game, boss, a as Actor, damage, 'ink', boss.dx, boss.dz, 15)
      continue
    }
    // Strongest close in, so there is a line past which you must dash.
    const strength = (pull * (1.35 - d / BELLOWS.gulp.reach) * dt) / d
    a.vx += dx * strength
    a.vz += dz * strength
  }
}

// What one ring of spines catches.
function bristle(game: Game, boss: Boss<'bellows'>, half: boolean) {
  const { count, reach, width, damage } = BELLOWS.bristle
  const turn = boss.bellows.turn
  for (const p of ecs(game).team) {
    if (p.hp <= 0 || p.y > 1.4) continue
    const dx = p.x - boss.x,
      dz = p.z - boss.z
    const d = Math.hypot(dx, dz)
    if (d > reach + radius(p)) continue
    for (let i = 0; i < count; i++) {
      const a = spine(turn, i, half)
      const ux = Math.sin(a),
        uz = Math.cos(a)
      if (dx * ux + dz * uz < 0 || Math.abs(dx * uz - dz * ux) > width + radius(p) * 0.6) continue
      batter(game, boss, p, damage, 'ink', ux, uz, 9)
      break
    }
  }
  emit(game, 'spines', boss.id, boss, 'ink', {
    r: reach,
    dx: Math.sin(turn),
    dz: Math.cos(turn),
    heavy: half,
    y: 0.7,
  })
}

function land(game: Game, boss: Boss<'bellows'>) {
  const b = boss.bellows
  const r = slamRadius(b.air)
  boss.y = 0
  boss.invuln = 0
  for (const p of ecs(game).team) {
    if (p.hp <= 0 || distance(p, boss) > r + radius(p) * 0.5) continue
    batter(game, boss, p, BELLOWS.rise.damage * (0.75 + 0.5 * b.air), 'ink', p.x - boss.x, p.z - boss.z, 12)
  }
  emit(game, 'thud', boss.id, boss, 'ink', { r, heavy: true, charge: b.air })
}

function mind(game: Game, boss: Boss<'bellows'>, dt: number) {
  const b = boss.bellows
  const team = ecs(game).team
  const target = nearest(team, boss)
  if (b.clock > 0) b.clock = Math.max(0, b.clock - dt)
  switch (b.state) {
    case SWIM: {
      if (game.time - b.struck > BELLOWS.leak.rest)
        b.air = Math.max(BELLOWS.start, b.air - BELLOWS.leak.rate * dt)
      if (!target) return
      swim(game, boss, target, dt)
      if (game.time < b.next) return
      // A gulp, then whatever its size is good for.
      if (b.beat % 2 === 0) {
        b.state = GULP
        b.clock = paced(game, BELLOWS.gulp.seconds)
      } else if (b.air >= BELLOWS.heavy) {
        b.state = RISE
        b.again = 0
        b.clock = riseSeconds(game, 0)
        b.x = target.x
        b.z = target.z
        b.fx = boss.x
        b.fz = boss.z
      } else {
        b.state = BRISTLE
        b.clock = paced(game, BELLOWS.bristle.seconds)
        b.turn = rand(game) * Math.PI * 2
        b.again = 0
      }
      b.beat = (b.beat + 1) % 200
      boss.vx = boss.vz = 0
      return
    }
    case GULP:
      if (target) turnTo(boss, target.x - boss.x, target.z - boss.z, 0.9 * dt)
      gulp(game, boss, dt)
      if (b.clock) return
      b.air = Math.min(0.96, b.air + BELLOWS.gulp.air)
      rest(game, boss, 0.55)
      return
    case RISE: {
      const total = riseSeconds(game, b.again)
      const f = 1 - b.clock / total
      if (b.clock > paced(game, BELLOWS.rise.lock)) {
        const prey = nearest(team, { x: b.x, z: b.z } as Combatant)
        if (prey) {
          const k = 1 - Math.exp(-5 * dt)
          const to = clampTarget(game, prey)
          b.x += (to.x - b.x) * k
          b.z += (to.z - b.z) * k
        }
      }
      // Up, across and straight down.
      const over = Math.min(1, f / 0.7)
      const e = over * over * (3 - 2 * over)
      boss.x = b.fx + (b.x - b.fx) * e
      boss.z = b.fz + (b.z - b.fz) * e
      const fall = Math.max(0, (f - 0.84) / 0.16)
      boss.y = BELLOWS.rise.high * Math.sin((Math.min(1, f / 0.6) * Math.PI) / 2) * (1 - fall * fall)
      if (boss.y > 1) spare(boss)
      turnTo(boss, b.x - boss.x, b.z - boss.z + 0.5, 2 * dt)
      if (b.clock) return
      land(game, boss)
      if (b.fury && !b.again && target) {
        // Angry, it bounces straight into a second one.
        b.again = 1
        b.clock = riseSeconds(game, 1)
        b.fx = boss.x
        b.fz = boss.z
        b.x = target.x
        b.z = target.z
        return
      }
      b.again = 0
      rest(game, boss, 1.7)
      return
    }
    case BRISTLE:
      if (b.clock) return
      bristle(game, boss, b.again > 0)
      if (b.fury && !b.again) {
        b.again = 1
        b.clock = paced(game, BELLOWS.bristle.again)
        return
      }
      rest(game, boss, 1.5)
      b.again = 0
      return
    case BURST: {
      const { seconds, speed, turn, damage, bowl } = BELLOWS.burst
      const f = 1 - b.clock / seconds
      b.air = 1 - f
      // It never flies straight. The curl flips every so often.
      const a = Math.atan2(boss.vx, boss.vz) + b.veer * turn * dt * (1 + Math.sin(b.clock * 5))
      const v = speed * (1 - 0.62 * f * f)
      boss.vx = Math.sin(a) * v
      boss.vz = Math.cos(a) * v
      const size = boss.scale
      const { x, z } = boss
      const knock = roll(game, boss, dt, LOOSE, boss.id)
      const to = { x: boss.x, z: boss.z }
      boss.x = x
      boss.z = z
      glide(boss, to.x, to.z, 1.5 * speed * dt)
      if (knock > 5) {
        b.veer = -b.veer
        emit(game, 'impact', boss.id, boss, 'ink', { r: 0.9 * size * 0.5, y: 0.8, small: true })
      }
      // The air leaves by its mouth, so it flies tail first.
      look(boss, -boss.vx, -boss.vz)
      for (const p of team)
        if (p.hp > 0 && distance(p, boss) < radius(p) + radius(boss) && p.y < 2)
          batter(game, boss, p, damage, 'ink', p.x - boss.x + boss.vx * 0.1, p.z - boss.z + boss.vz * 0.1, 13)
      // Whoever let it go gets the credit for what it runs over.
      const owner = b.by ? boss.lastHit : ''
      for (const foe of ecs(game).monsters) {
        if (foe === boss || foe.hp <= 0 || foe.invuln > 0 || distance(foe, boss) > radius(foe) + radius(boss))
          continue
        const dx = foe.x - boss.x,
          dz = foe.z - boss.z
        const d = Math.hypot(dx, dz) || 1
        foe.vx += (dx / d) * 11
        foe.vz += (dz / d) * 11
        foe.vy = 5
        foe.stun = Math.max(foe.stun, 0.8)
        if (owner && ecs(game).fighter(owner)) hurt(game, owner, foe, bowl, 'ink', dx / d, dz / d)
        foe.invuln = Math.max(foe.invuln, 0.3)
      }
      if (b.clock) return
      b.air = 0
      boss.vx = boss.vz = 0
      // It comes down looking at the sky, and at whoever is watching.
      look(boss, 0, 1)
      b.state = FLAT
      b.clock = paced(game, BELLOWS.flat)
      boss.stun = boss.exposed = b.clock
      emit(game, 'thud', boss.id, boss, 'ink', { r: 1.8, charge: 0 })
      return
    }
    default:
      boss.vx = boss.vz = 0
      if (b.clock) {
        // The first breath starts before it can move.
        b.air = Math.max(0, BELLOWS.start * (1 - b.clock / 0.7))
        return
      }
      boss.stun = boss.exposed = 0
      b.air = BELLOWS.start
      b.beat = 0
      rest(game, boss, 1.3)
  }
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const bellows: BossModule<'bellows'> = {
  equip(game, boss) {
    const b = attach(game, boss, 'bellows')
    Object.assign(boss, clampTarget(game, { x: 0, z: -6 }), { dx: 0, dz: 1 })
    b.air = BELLOWS.start
    b.veer = 1
    boss.scale = sizeOf(b.air)
    b.next = game.time + asked(game, 3.2)
  },
  tick(game, boss, dt) {
    mind(game, boss, dt)
    boss.scale = sizeOf(boss.bellows.air)
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    if (through || target !== boss) return
    const b = boss.bellows
    if (b.state === FLAT) {
      hit.power *= BELLOWS.soft
      return
    }
    const raw = hit.power
    hit.power *= BELLOWS.plate
    if (b.state === BURST || !ecs(game).fighter(hit.owner)) return
    let gain = raw / (boss.maxHp * BELLOWS.fill)
    if (reagent(hit.spell) === 'water') gain *= BELLOWS.water
    // Down its throat, from in front of it.
    const from = ecs(game).fighter(hit.owner)!
    if (b.state === GULP && hit.direct && drawn(boss, from)) gain *= BELLOWS.mouth
    b.struck = game.time
    b.air = Math.min(1, b.air + Math.min(0.3, gain))
    if (b.air >= 1 && b.state !== RISE) burst(game, boss, hit.owner)
  },
  sealed: (boss, target) => target === boss && boss.bellows.state !== FLAT,
  bot(game, boss, a) {
    const b = boss.bellows
    plan.move = plan.target = plan.hold = plan.dash = undefined
    plan.rune = undefined
    const dx = a.x - boss.x,
      dz = a.z - boss.z
    const d = Math.hypot(dx, dz) || 1
    if (b.state === FLAT) {
      plan.target = boss
      return plan
    }
    if (b.state === RISE) {
      const ox = a.x - b.x,
        oz = a.z - b.z
      const o = Math.hypot(ox, oz)
      if (o > slamRadius(b.air) + 1) return
      spot.x = a.x + (o > 0.1 ? ox / o : 1) * 5
      spot.z = a.z + (o > 0.1 ? oz / o : 0) * 5
      plan.move = spot
      plan.dash = b.clock < 0.5
      return plan
    }
    if (b.state === BRISTLE) {
      // Stand between two lines.
      const step = (Math.PI * 2) / BELLOWS.bristle.count
      const angle = Math.atan2(dx, dz) - spine(b.turn, 0, b.again > 0)
      const at = (Math.floor(angle / step) + 0.5) * step + spine(b.turn, 0, b.again > 0)
      const r = Math.max(d, radius(boss) + 4)
      spot.x = boss.x + Math.sin(at) * r
      spot.z = boss.z + Math.cos(at) * r
      plan.move = spot
      return plan
    }
    if (b.state === GULP && drawn(boss, a) && d < radius(boss) + 4) {
      spot.x = a.x + (dx / d) * 5
      spot.z = a.z + (dz / d) * 5
      plan.move = spot
      plan.dash = true
      return plan
    }
    if (b.state === BURST && d < radius(boss) + 4 && boss.vx * dx + boss.vz * dz > 0) {
      const v = Math.hypot(boss.vx, boss.vz) || 1
      const s = dx * boss.vz - dz * boss.vx < 0 ? -1 : 1
      spot.x = a.x + (boss.vz / v) * s * 4
      spot.z = a.z - (boss.vx / v) * s * 4
      plan.move = spot
      plan.dash = true
      return plan
    }
    return undefined
  },
}
