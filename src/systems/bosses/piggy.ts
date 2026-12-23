// Penny: a china bank as big as a cart, and it wants its money back. Every
// hit rattles coins out of the slot in its back. It trots after them, charges
// through them, breathes them in and sneezes them out red-hot. Bait a charge
// into something solid, or set off a reaction while it is breathing in, and it
// goes over and pours.
import { distance, hasContactMeta, radius, route } from '../../collision.ts'
import { crack, emit, fracture } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import { broken, type Actor, type Block, type Combatant, type Game, type Point } from '../../model.ts'
import { activeIn, clampTarget, layout } from '../../terrain.ts'
import { COIN, collect, isCoin, isHot, loose, nearestCoin, scatter, toss } from '../coins.ts'
import { look, walk } from '../motion.ts'
import { rand } from '../rules.ts'
import { nearest } from '../swarm.ts'
import { asked, attach, batter, paced, spare, type Boss, type BossModule, type BotPlan } from './kit.ts'

export const TROT = 0,
  AIM = 1,
  CHARGE = 2,
  SNUFFLE = 3,
  SNEEZE = 4,
  LEAP = 5,
  OVER = 6
export const PIGGY = {
  // How far it notices a coin, and how close it follows the team without one.
  trot: { speed: 3.3, nose: 9, keep: 3.4 },
  aim: 1,
  charge: { speed: 17, length: 15, width: 1.5, damage: 21, stone: 90 },
  // One coin every `every` seconds from anywhere in reach.
  snuffle: { seconds: 2.7, every: 0.16, reach: 13, least: 3 },
  sneeze: { seconds: 0.9, count: 5, perAlly: 2, fury: 3 },
  leap: { seconds: 1.45, crouch: 0.3, height: 6.5, r: 3.7, damage: 22 },
  // It is stuffed after this many coins, and jumps to shake them out.
  belly: 14,
  rest: 1.9,
  over: 4,
  // The share of a hit that gets through china, and once it is on its back.
  shell: 0.56,
  soft: 1.1,
  // Coins that a knock sends out, besides what it had eaten, and how fast they
  // run out of the slot. It lies on its side with the slot this far out.
  jackpot: 5,
  pour: { after: 0.5, every: 0.13, slot: 0.62 },
  // How far ahead of its middle the end of its snout is, for its size.
  snout: 1.28,
}
type Pig = Boss<'piggy'>

const eaten = (boss: Pig) => Math.round(boss.piggy.fill * PIGGY.belly)
function eat(game: Game, boss: Pig, coin: Parameters<typeof collect>[1]) {
  collect(game, coin, boss)
  boss.piggy.fill = Math.min(1, (eaten(boss) + 1) / PIGGY.belly)
}
// Whatever lies under its snout.
function graze(game: Game, boss: Pig) {
  const coin = nearestCoin(game, boss, radius(boss) + 0.55)
  if (coin) eat(game, boss, coin)
}

const ahead = { l: 0, block: undefined as Block | undefined }
// How far it can run along a bearing, and what stops it.
function clear(game: Game, boss: Actor, ux: number, uz: number) {
  const { structMeta, blocks } = layout(game)
  const p = { x: 0, z: 0 }
  const r = radius(boss)
  ahead.block = undefined
  for (ahead.l = 0.2; ahead.l < PIGGY.charge.length; ahead.l += 0.2) {
    p.x = boss.x + ux * ahead.l
    p.z = boss.z + uz * ahead.l
    // The rim. It digs its heels in there and keeps its feet.
    const rim = clampTarget(game, p)
    if (Math.abs(rim.x - p.x) + Math.abs(rim.z - p.z) > 0.01) return ahead
    for (const m of structMeta) {
      const b = m.block
      if ((game.damage[b.id] ?? 0) >= b.hp || (b.gate !== undefined && !activeIn(game, blocks, b))) continue
      if (!hasContactMeta(p, r, m) || hasContactMeta(boss, r + 0.05, m)) continue
      ahead.block = b
      return ahead
    }
  }
  return ahead
}

function trot(game: Game, boss: Pig, wait: number) {
  const k = boss.piggy
  k.state = TROT
  k.clock = 0
  k.next = game.time + wait
}
function aim(game: Game, boss: Pig, prey: Point, seconds: number) {
  const k = boss.piggy
  const d = distance(boss, prey) || 1
  const ux = (prey.x - boss.x) / d,
    uz = (prey.z - boss.z) / d
  const { l, block } = clear(game, boss, ux, uz)
  k.state = AIM
  k.stone = block ? block.id + 1 : 0
  k.clock = paced(game, seconds)
  k.x = boss.x + ux * l
  k.z = boss.z + uz * l
  look(boss, ux, uz)
}

// Over it goes. It rolls onto its side and swings round until the slot faces
// the near edge of the court, where everyone can see it, and then it all runs out.
function tip(game: Game, boss: Pig) {
  const k = boss.piggy
  const count = PIGGY.jackpot + eaten(boss)
  look(boss, boss.dx < 0 ? -1 : 1, 0)
  k.state = OVER
  k.clock = paced(game, PIGGY.over)
  k.fill = k.choke = 0
  k.again = count
  k.bite = game.time + PIGGY.pour.after
  boss.vx = boss.vz = 0
  k.fx = boss.x
  k.fz = boss.z
  crack(game, boss.lastHit || boss.id, boss, 'ink', -boss.dx, -boss.dz)
  boss.stun = boss.exposed = k.clock
  emit(game, 'jackpot', boss.id, boss, 'ink', { target: boss.id, value: count, r: boss.scale * 1.4, y: 0.4 })
}
const slot = { x: 0, z: 0 }
function pour(game: Game, boss: Pig) {
  const k = boss.piggy
  k.again--
  k.bite = game.time + PIGGY.pour.every
  slot.x = boss.x
  slot.z = boss.z + PIGGY.pour.slot * boss.scale
  toss(game, slot, (rand(game) - 0.5) * 1.7, 1 + rand(game) * 3.4, boss.id)
}

function choose(game: Game, boss: Pig, prey: Actor) {
  const k = boss.piggy
  if (k.fill >= 1 || (k.fury && k.beat % 4 === 3)) {
    const p = clampTarget(game, prey)
    k.state = LEAP
    k.clock = paced(game, PIGGY.leap.seconds)
    k.x = p.x
    k.z = p.z
    k.fx = boss.x
    k.fz = boss.z
    look(boss, p.x - boss.x, p.z - boss.z)
  } else if (k.beat % 4 === 1) {
    k.state = SNEEZE
    k.clock = paced(game, PIGGY.sneeze.seconds)
    look(boss, prey.x - boss.x, prey.z - boss.z)
  } else if (k.beat % 4 === 2 && loose(game).length >= PIGGY.snuffle.least) {
    k.state = SNUFFLE
    k.clock = PIGGY.snuffle.seconds
    k.bite = game.time + 0.5
    k.choke = 0
    emit(game, 'snort', boss.id, boss, 'ink', { dx: boss.dx, dz: boss.dz, r: 4, y: 0.6 })
  } else {
    k.again = k.fury ? 1 : 0
    aim(game, boss, prey, PIGGY.aim)
  }
  k.beat = (k.beat + 1) % 200
}

function sneeze(game: Game, boss: Pig) {
  const { team } = ecs(game)
  const { count, perAlly, fury } = PIGGY.sneeze
  const nose = {
    x: boss.x + boss.dx * PIGGY.snout * boss.scale,
    z: boss.z + boss.dz * PIGGY.snout * boss.scale,
  }
  const n = count + perAlly * (team.length - 1) + (boss.piggy.fury ? fury : 0)
  emit(game, 'sneeze', boss.id, boss, 'b', { dx: boss.dx, dz: boss.dz, r: 5, y: boss.scale * 0.5 })
  for (let i = 0; i < n; i++) {
    // One at each fighter, and the rest where they might run to.
    const p = team[i % team.length]
    const near = i < team.length ? 0 : 1.6 + rand(game) * 2.8
    const turn = rand(game) * Math.PI * 2
    const x = p.x + Math.sin(turn) * near - nose.x,
      z = p.z + Math.cos(turn) * near - nose.z
    toss(game, nose, Math.atan2(x, z), Math.min(15, Math.hypot(x, z)), boss.id, true)
  }
}

function land(game: Game, boss: Pig) {
  const { r, damage } = PIGGY.leap
  emit(game, 'slam', boss.id, boss, 'ink', { r, y: 0, heavy: true })
  for (const p of ecs(game).team)
    if (distance(p, boss) <= r + radius(p))
      batter(game, boss, p, damage, 'ink', p.x - boss.x, p.z - boss.z, 11)
  for (const m of layout(game).structMeta)
    if (hasContactMeta(boss, radius(boss) + 0.2, m))
      fracture(game, m.block, boss.id, 'ink', PIGGY.charge.stone, m.block.x - boss.x, m.block.z - boss.z)
  // Shaken loose. Hot from the landing, so it guards the ground it gives up.
  const count = 3 + eaten(boss)
  for (let i = 0; i < count; i++)
    toss(game, boss, (i * Math.PI * 2) / count + 0.4, 3.6 + (i % 3) * 1.3, boss.id, true)
  boss.piggy.fill = 0
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
function flee(a: Point, from: Point, far: number) {
  const d = distance(a, from)
  spot.x = from.x + (d > 0.1 ? (a.x - from.x) / d : 1) * far
  spot.z = from.z + (d > 0.1 ? (a.z - from.z) / d : 0) * far
  plan.move = spot
}

export const piggy: BossModule<'piggy'> = {
  equip(game, boss) {
    const k = attach(game, boss, 'piggy')
    k.next = game.time + 1.4
  },
  tick(game, boss, dt) {
    const k = boss.piggy
    const prey = nearest(ecs(game).team, boss)
    if (k.clock > 0) k.clock = Math.max(0, k.clock - dt)
    if (k.state === TROT) {
      if (!prey || boss.stun > 0) return walk(game, boss, 0, 0, 0, dt)
      if (game.time >= k.next) return choose(game, boss, prey)
      graze(game, boss)
      const { speed, nose, keep } = PIGGY.trot
      const coin = nearestCoin(game, boss, nose)
      if (!coin && distance(boss, prey) < keep) {
        look(boss, prey.x - boss.x, prey.z - boss.z)
        return walk(game, boss, 0, 0, 0, dt)
      }
      const next = route(game, boss, (coin ?? prey) as Combatant, layout(game))
      look(boss, next.x - boss.x, next.z - boss.z)
      walk(game, boss, boss.dx, boss.dz, speed, dt)
    } else if (k.state === AIM) {
      walk(game, boss, 0, 0, 0, dt)
      if (k.clock) return
      k.state = CHARGE
      k.clock = PIGGY.charge.length / PIGGY.charge.speed + 0.1
    } else if (k.state === CHARGE) {
      const { speed, width, damage, stone } = PIGGY.charge
      const left = distance(boss, k)
      // Somebody may have knocked down what it was aimed at, or stood something up.
      const pace = Math.min(speed, left / dt)
      boss.vx = boss.dx * pace
      boss.vz = boss.dz * pace
      graze(game, boss)
      for (const p of ecs(game).team)
        if (distance(p, boss) < width + radius(p)) batter(game, boss, p, damage, 'ink', boss.dx, boss.dz, 11)
      if (left > 0.35 && k.clock) return
      const block = k.stone ? layout(game).blocks[k.stone - 1] : undefined
      if (block && left <= 0.6 && !broken(game, block)) {
        fracture(game, block, boss.id, 'ink', stone, boss.dx, boss.dz)
        return tip(game, boss)
      }
      boss.vx = boss.vz = 0
      if (k.again > 0 && prey) {
        k.again--
        return aim(game, boss, prey, PIGGY.aim * 0.7)
      }
      trot(game, boss, asked(game, PIGGY.rest))
    } else if (k.state === SNUFFLE) {
      walk(game, boss, 0, 0, 0, dt)
      if (k.choke) return tip(game, boss)
      if (game.time >= k.bite) {
        k.bite = game.time + PIGGY.snuffle.every
        const coin = nearestCoin(game, boss, PIGGY.snuffle.reach)
        if (coin) {
          look(boss, coin.x - boss.x, coin.z - boss.z)
          eat(game, boss, coin)
        } else k.clock = Math.min(k.clock, 0.4)
      }
      if (!k.clock) trot(game, boss, asked(game, PIGGY.rest * 0.6))
    } else if (k.state === SNEEZE) {
      walk(game, boss, 0, 0, 0, dt)
      if (k.clock) return
      sneeze(game, boss)
      trot(game, boss, asked(game, PIGGY.rest))
    } else if (k.state === LEAP) {
      const { seconds, crouch, height } = PIGGY.leap
      const f = Math.max(0, (1 - k.clock / paced(game, seconds) - crouch) / (1 - crouch))
      boss.vx = boss.vz = boss.vy = 0
      boss.x = k.fx + (k.x - k.fx) * f
      boss.z = k.fz + (k.z - k.fz) * f
      boss.y = 4 * height * f * (1 - f)
      if (boss.y > 1.2) spare(boss)
      if (k.clock) return
      boss.y = boss.invuln = 0
      land(game, boss)
      trot(game, boss, asked(game, PIGGY.rest))
    } else {
      // Too heavy to shove about once it is down.
      walk(game, boss, 0, 0, 0, dt)
      boss.x = k.fx
      boss.z = k.fz
      boss.vx = boss.vz = 0
      if (k.again > 0 && game.time >= k.bite) pour(game, boss)
      if (k.clock) return
      // Whatever is still in there comes with it as it gets up.
      if (k.again > 0) scatter(game, boss, k.again)
      k.again = 0
      boss.stun = boss.exposed = 0
      trot(game, boss, asked(game, 1))
    }
  },
  busy: () => true,
  ward(_game, boss, target, hit) {
    if (target !== boss) return
    const k = boss.piggy
    // A reaction up the nose.
    if (k.state === SNUFFLE && hit.reaction && hit.direct) k.choke = 1
    hit.power *= k.state === OVER ? PIGGY.soft : PIGGY.shell
  },
  bot(game, boss, a, target) {
    const k = boss.piggy
    plan.move = plan.target = plan.hold = plan.dash = plan.rune = undefined
    for (const h of game.hazards) {
      if (!isCoin(h) || !isHot(h)) continue
      const left = COIN.hot.flight - (h.duration - h.life)
      if (left < 0 || left > 0.55 || distance(a, h) > h.r + 0.7) continue
      flee(a, h, h.r + 1.6)
      plan.dash = left < 0.2
    }
    if (k.state === LEAP && distance(a, k) < PIGGY.leap.r + 1) {
      flee(a, k, PIGGY.leap.r + 2)
      plan.dash = k.clock < 0.5
    }
    if (k.state === AIM || k.state === CHARGE) {
      const dx = a.x - boss.x,
        dz = a.z - boss.z
      const on = dx * boss.dx + dz * boss.dz,
        side = dx * boss.dz - dz * boss.dx
      if (on > -1 && on < distance(boss, k) + 2.5 && Math.abs(side) < 2.6) {
        const s = side < 0 ? -1 : 1
        spot.x = a.x + boss.dz * s * 3
        spot.z = a.z - boss.dx * s * 3
        plan.move = spot
        plan.dash = k.state === CHARGE || k.clock < 0.3
      }
    }
    if (k.state === OVER) plan.target = boss
    else if (target && target !== boss && distance(target, a) < 5) return plan.move ? plan : undefined
    else plan.target = boss
    return plan
  },
}
