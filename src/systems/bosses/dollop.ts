// Dollop: every color the town never got, stuck together. It is slow and
// heavy, and gets about in single bounces. The slimes it spits are pieces of
// its own body. A slime that dies is gone from it for good. One that is still
// near when it lands goes back in.
import { contact, ground, radius } from '../../collision.ts'
import { emit, fracture, restore } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import { enemies, type EnemyKind } from '../../enemies.ts'
import { broken, type Actor, type Game, type Point } from '../../model.ts'
import { active, clampTarget, layout, tileAt } from '../../terrain.ts'
import { spawnFoe } from '../match.ts'
import { look } from '../motion.ts'
import { nearest } from '../swarm.ts'
import { asked, attach, batter, paced, type Boss, type BossModule, type BotPlan } from './kit.ts'

export const REST = 0
export const HOP = 1
export const SWELL = 2
export const FLAT = 3

export const DOLLOP = {
  // Seconds of a bounce, how high it goes and how far it can carry.
  hop: 1.15,
  height: 3.2,
  stride: 4.4,
  // Seconds between bounces, at first and once it is half gone.
  rest: [1.15, 0.8],
  // What it lands on is crushed. Around that everyone is splashed with slime.
  slam: { edge: 0.75, damage: 19 },
  splash: { edge: 2.3, slow: 1.3 },
  crush: 60,
  // Bounces from one mouthful to the next, at first and once it is half gone.
  bounces: [3, 2],
  // Seconds of warning, how many come out, and how many may be out at once.
  swell: 1.4,
  spit: [3, 4],
  limit: 8,
  // How far they are thrown, and the seconds they are in the air.
  throw: [4.5, 7.5],
  flight: 0.85,
  // The share of its body in each slime, and the least it keeps for itself.
  piece: 0.018,
  keep: 0.12,
  // Jelly takes the sting out of a hit, except while it lies flat and winded.
  flat: 2.8,
  give: 0.68,
  // Its size when whole and at the very end, in this many steps.
  size: [3.6, 1.9],
  steps: 14,
}
// The order colors come out in.
export const SLIMES = ['tideslime', 'emberslime', 'rootslime', 'sparkslime'] as const satisfies EnemyKind[]
export const isSlime = (kind: string) => (SLIMES as readonly string[]).includes(kind)
export const slimeAt = (n: number) => SLIMES[n % SLIMES.length]
export const slamReach = (scale: number) => radius({ scale }) + DOLLOP.slam.edge

// A bigger team gets more to deal with.
const crowd = (game: Game) => ecs(game).team.length - 1

function size(game: Game, boss: Actor) {
  const [whole, last] = DOLLOP.size
  const left = Math.ceil((DOLLOP.steps * boss.hp) / boss.maxHp) / DOLLOP.steps
  boss.scale = last + (whole - last) * left
  boss.y = Math.max(boss.y, ground(game, boss))
}

const loose: Actor[] = []
export function slimesOf(game: Game, boss: Actor) {
  loose.length = 0
  for (const a of ecs(game).monsters) if (a.kin === boss.id && a.hp > 0) loose.push(a)
  return loose
}

// How many are ready inside it. They show through its skin while it moves.
const mouthful = (game: Game, boss: Boss<'dollop'>) =>
  Math.min(
    DOLLOP.spit[boss.dollop.fury ? 1 : 0] + crowd(game),
    Math.max(0, DOLLOP.limit + 2 * crowd(game) - slimesOf(game, boss).length),
  )

function spit(game: Game, boss: Boss<'dollop'>) {
  const k = boss.dollop
  const count = k.load
  const facing = Math.atan2(boss.dx, boss.dz)
  const [near, far] = DOLLOP.throw
  for (let i = 0; i < count; i++) {
    // A fan toward the team, wide enough that no two land together.
    const turn = facing + (i - (count - 1) / 2) * (4.4 / Math.max(4, count))
    const reach = i % 2 ? near : far
    const to = clampTarget(game, {
      x: boss.x + Math.sin(turn) * reach,
      z: boss.z + Math.cos(turn) * reach,
    })
    const out = radius(boss) * 0.7
    const from = { x: boss.x + Math.sin(turn) * out, z: boss.z + Math.cos(turn) * out }
    const a = spawnFoe(game, slimeAt(k.beat + i), from, DOLLOP.flight + 0.5)
    a.kin = boss.id
    a.y = boss.y + boss.scale * 0.8
    const t = DOLLOP.flight
    // walk() drags a body in the air, so throw it that much harder.
    const drag = 1.65 / (1 - Math.exp(-1.65 * t))
    a.vx = (to.x - a.x) * drag
    a.vz = (to.z - a.z) * drag
    a.vy = 13 * t - (a.y - ground(game, to)) / t
    a.launch = { owner: boss.id, spell: 'ink', until: game.time + t + 0.1 }
    look(a, a.vx, a.vz)
    const piece = boss.maxHp * DOLLOP.piece
    if (boss.hp - piece > boss.maxHp * DOLLOP.keep) boss.hp -= piece
  }
  k.beat = (k.beat + count) % 240
  k.load = 0
  emit(game, 'spit', boss.id, boss, 'ink', {
    r: boss.scale,
    y: boss.scale,
    dx: boss.dx,
    dz: boss.dz,
    value: count,
  })
}

function land(game: Game, boss: Boss<'dollop'>) {
  const reach = slamReach(boss.scale)
  for (const p of ecs(game).team) {
    const dx = p.x - boss.x,
      dz = p.z - boss.z
    const d = Math.hypot(dx, dz) - radius(p)
    if (p.hp <= 0 || d > radius(boss) + DOLLOP.splash.edge) continue
    if (d <= reach) batter(game, boss, p, DOLLOP.slam.damage, 'ink', dx, dz, 11)
    else if (p.dash > 0 || p.invuln > 0) continue
    p.slow = Math.max(p.slow, DOLLOP.splash.slow)
  }
  for (const b of layout(game).structures)
    if (b.kind !== 'wall' && active(game, b) && !broken(game, b) && contact(boss, radius(boss), b))
      fracture(game, b, boss.id, 'ink', DOLLOP.crush, b.x - boss.x, b.z - boss.z)
  for (const a of slimesOf(game, boss)) {
    if (a.y > 1 || Math.hypot(a.x - boss.x, a.z - boss.z) > reach + radius(a)) continue
    restore(game, boss, boss.maxHp * DOLLOP.piece, true)
    emit(game, 'gulp', boss.id, a, enemies[a.kind as (typeof SLIMES)[number]].queue[0], {
      target: a.id,
      r: a.scale,
      y: a.y,
      dx: boss.x - a.x,
      dz: boss.z - a.z,
    })
    ecs(game).destroy(a)
  }
  emit(game, 'splat', boss.id, boss, 'ink', { r: reach, heavy: true })
}

// When it falls, what is left of it goes too.
export function melts(game: Game) {
  const world = ecs(game)
  for (const a of world.monsters) {
    if (!a.kin || a.hp <= 0) continue
    const boss = world.fighter(a.kin)
    if (boss && boss.hp > 0) continue
    a.hp = 0
    a.deaths++
    emit(game, 'death', a.id, a, enemies[a.kind as (typeof SLIMES)[number]].queue[0], {
      target: a.id,
      y: a.y,
      r: a.scale * 2,
    })
  }
}

// Every other bounce, from the first after it spits, it goes for a slime it
// can reach, to take it back.
function goal(game: Game, boss: Boss<'dollop'>): Point | undefined {
  const target = nearest(ecs(game).team, boss)
  if (boss.dollop.hops % 2) return target
  let best: Point | undefined,
    gap = DOLLOP.stride + slamReach(boss.scale)
  for (const a of slimesOf(game, boss)) {
    const d = Math.hypot(a.x - boss.x, a.z - boss.z)
    if (d < gap) {
      gap = d
      best = a
    }
  }
  return best ?? target
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const dollop: BossModule<'dollop'> = {
  equip(game, boss) {
    const k = attach(game, boss, 'dollop')
    size(game, boss)
    k.clock = 0.7
    // Too wide to stand where the others come in. Take the furthest spot down
    // the middle that it fits.
    const map = layout(game)
    for (let z = -11; z <= -5; z++) {
      Object.assign(boss, { x: 0, z })
      const r = radius(boss)
      if (tileAt(game, boss) && !map.structures.some((b) => active(game, b) && contact(boss, r, b))) break
    }
    // It opens with a mouthful, because that is what the fight is about.
    k.hops = DOLLOP.bounces[0]
    k.load = DOLLOP.spit[0] + crowd(game)
  },
  tick(game, boss, dt) {
    const k = boss.dollop
    const late = k.fury ? 1 : 0
    boss.vx = boss.vz = 0
    if (k.state !== HOP) size(game, boss)
    // Water and ice never stop it in the air.
    if (k.state !== HOP && k.state !== SWELL && boss.stun > 0) return
    k.clock = Math.max(0, k.clock - dt)
    if (k.state === HOP) {
      const f = 1 - k.clock / paced(game, DOLLOP.hop)
      // It gathers itself for the first quarter, then goes.
      const u = Math.max(0, (f - 0.25) / 0.75)
      boss.x = k.fx + (k.x - k.fx) * u
      boss.z = k.fz + (k.z - k.fz) * u
      boss.y = 4 * DOLLOP.height * u * (1 - u) + ground(game, boss)
      if (k.clock) return
      boss.y = ground(game, boss)
      land(game, boss)
      k.hops++
      k.state = REST
      k.clock = paced(game, DOLLOP.rest[late])
      k.load = mouthful(game, boss)
      return
    }
    if (k.clock) return
    if (k.state === SWELL) {
      spit(game, boss)
      k.state = FLAT
      k.hops = 0
      k.clock = asked(game, DOLLOP.flat)
      return
    }
    if (k.state === FLAT) {
      k.state = REST
      k.clock = paced(game, 0.5)
      return
    }
    const to = goal(game, boss)
    if (!to) return
    look(boss, to.x - boss.x, to.z - boss.z)
    if (k.hops >= DOLLOP.bounces[late] && (k.load = mouthful(game, boss)) > 0) {
      const team = nearest(ecs(game).team, boss)
      if (team) look(boss, team.x - boss.x, team.z - boss.z)
      k.state = SWELL
      k.clock = paced(game, DOLLOP.swell)
      return
    }
    const d = Math.hypot(to.x - boss.x, to.z - boss.z)
    const far = Math.min(1, DOLLOP.stride / (d || 1))
    const p = clampTarget(game, { x: boss.x + (to.x - boss.x) * far, z: boss.z + (to.z - boss.z) * far })
    k.fx = boss.x
    k.fz = boss.z
    k.x = p.x
    k.z = p.z
    k.state = HOP
    k.clock = paced(game, DOLLOP.hop)
  },
  busy: () => true,
  ward(_game, boss, target, hit) {
    if (target === boss && boss.dollop.state !== FLAT) hit.power *= DOLLOP.give
  },
  // A bot steps out from under it, and clears slimes before they go back in.
  bot(game, boss, a, own) {
    const k = boss.dollop
    plan.target = plan.move = undefined
    if (k.state === HOP) {
      const d = Math.hypot(a.x - k.x, a.z - k.z)
      const clear = radius(boss) + DOLLOP.splash.edge + 0.8
      if (d < clear) {
        spot.x = k.x + ((a.x - k.x || 0.1) / (d || 1)) * (clear + 1)
        spot.z = k.z + ((a.z - k.z) / (d || 1)) * (clear + 1)
        plan.move = spot
      }
    }
    if (k.state === FLAT && own && Math.hypot(own.x - a.x, own.z - a.z) > 3) plan.target = boss
    return plan.target || plan.move ? plan : undefined
  },
}
