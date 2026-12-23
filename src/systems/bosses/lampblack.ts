// Lampblack: it keeps the lamps, and it wants them out. Hits pass through it
// in the dark and land where light falls. It lunges out of the shadows, then
// goes to smother a flame. Feed that flame and the flare catches it.
import { distance, hasContactMeta, radius, route } from '../../collision.ts'
import { crack, emit, fracture } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import type { Actor, Block, Combatant, Element, Game, Point } from '../../model.ts'
import { activeIn, clampTarget, layout } from '../../terrain.ts'
import { LAMP } from '../courts.ts'
import { fuel, glowing, inLight, kindle, lit, snuff, touch } from '../lamps.ts'
import { look, walk } from '../motion.ts'
import { nearest } from '../swarm.ts'
import { asked, attach, batter, paced, type Boss, type BossModule, type BotPlan } from './kit.ts'

export const PROWL = 0,
  STALK = 1,
  SMOTHER = 2,
  AIM = 3,
  LUNGE = 4,
  CAUGHT = 5,
  GULP = 6
export const LAMPBLACK = {
  // Metres per second while it circles, how far out, and on its way to a lamp.
  prowl: { speed: 3.6, orbit: 7.5 },
  stalk: { speed: 5, reach: 2.5, seconds: 6 },
  // It holds the snuffer over a lamp this long before it comes down.
  smother: { seconds: 1.9, r: 2.7, damage: 21 },
  // Without a lamp to go to it lunges more often and more times in a row.
  aim: 0.95,
  lunge: { speed: 21, seconds: 0.5, width: 1.25, damage: 19, least: 4.5 },
  again: 0.5,
  // Damage a second to cover that stands in its way.
  shove: 60,
  rest: 1.75,
  // Fire or Spark that a flare takes, for one player. A team brings more.
  feed: 0.25,
  feedPerAlly: 0.35,
  caught: 4.8,
  // At half health it draws every flame in the room into itself.
  gulp: 1.7,
  // The share of a hit that lands in the dark, for Fire and Spark there, in
  // the light, and while the flare holds it.
  dark: 0.1,
  spark: 0.3,
  light: 0.8,
  held: 1.3,
}
export const lungeLength = LAMPBLACK.lunge.speed * LAMPBLACK.lunge.seconds

// Boss practice has no lamps. There it stands in plain light.
export const shaded = (game: Game, boss: Actor) => layout(game).lamps.length > 0 && !inLight(game, boss)

const lampOf = (game: Game, boss: Boss<'lampblack'>): Block | undefined =>
  layout(game).lamps[boss.lampblack.lamp - 1]

function closest(game: Game, p: Point, burning: boolean) {
  const { lamps } = layout(game)
  let best = 0,
    near = Infinity
  for (let i = 0; i < lamps.length; i++) {
    if (lit(game, lamps[i]) !== burning) continue
    const d = distance(p, lamps[i])
    if (d >= near) continue
    near = d
    best = i + 1
  }
  return best
}

// What a ram goes straight through.
const gives = (b: Block) => b.kind === 'cover' && !b.lamp && !b.blank

const touching = (game: Game, boss: Actor, by: number) =>
  layout(game).structMeta.filter((m) => gives(m.block) && hasContactMeta(boss, radius(boss) + by, m))

// The lane stops at whatever stands in it, so cover ends a lunge.
function clear(game: Game, boss: Boss<'lampblack'>, ux: number, uz: number, from: Point) {
  const { structMeta, blocks } = layout(game)
  const p = { x: 0, z: 0 }
  for (let d = 0.2; d < lungeLength; d += 0.2) {
    p.x = from.x + ux * d
    p.z = from.z + uz * d
    for (const m of structMeta) {
      const b = m.block
      if ((game.damage[b.id] ?? 0) >= b.hp || (b.gate !== undefined && !activeIn(game, blocks, b))) continue
      if (boss.lampblack.ram && gives(b)) continue
      // Already pressed against it. Only what lies ahead counts.
      if (hasContactMeta(p, radius(boss), m) && !hasContactMeta(from, radius(boss) + 0.05, m)) return d - 0.2
    }
  }
  return lungeLength
}
// Where a lunge at them would end: at cover, or at the edge of the court.
function reach(game: Game, boss: Boss<'lampblack'>, prey: Actor, from: Point = boss) {
  const d = distance(from, prey) || 1
  const ux = (prey.x - from.x) / d,
    uz = (prey.z - from.z) / d
  const l = clear(game, boss, ux, uz, from)
  return clampTarget(game, { x: from.x + ux * l, z: from.z + uz * l })
}
// Whether there is a run at them. Its own body hides a lane much shorter.
const run = (game: Game, boss: Boss<'lampblack'>, prey: Actor, from: Point = boss) =>
  distance(from, reach(game, boss, prey, from)) >= LAMPBLACK.lunge.least
// The nearest place on the circle round them that has a run at them. A corner
// or the edge of the court can leave it none where it stands.
function vantage(game: Game, boss: Boss<'lampblack'>, prey: Actor) {
  const k = boss.lampblack
  const facing = Math.atan2(boss.x - prey.x, boss.z - prey.z)
  // Keep to the last one while it is good, or it would dither.
  if (k.seek && distance(boss, k) > 1 && run(game, boss, prey, k)) return
  k.seek = 0
  for (let i = 0; i < 12 && !k.seek; i++) {
    const turn = facing + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 6)
    const at = {
      x: prey.x + Math.sin(turn) * LAMPBLACK.prowl.orbit,
      z: prey.z + Math.cos(turn) * LAMPBLACK.prowl.orbit,
    }
    if (distance(at, clampTarget(game, at)) > 0.3 || !run(game, boss, prey, at)) continue
    k.x = at.x
    k.z = at.z
    k.seek = 1
  }
}
function aim(game: Game, boss: Boss<'lampblack'>, prey: Actor) {
  const k = boss.lampblack
  const end = reach(game, boss, prey)
  k.x = end.x
  k.z = end.z
  look(boss, end.x - boss.x, end.z - boss.z)
}

function prowl(game: Game, boss: Boss<'lampblack'>, wait: number) {
  const k = boss.lampblack
  k.state = PROWL
  k.clock = k.flare = k.seek = 0
  k.next = game.time + wait
}

function lunge(game: Game, boss: Boss<'lampblack'>, prey: Actor) {
  const k = boss.lampblack
  k.state = AIM
  k.clock = paced(game, k.again ? LAMPBLACK.aim * 0.7 : LAMPBLACK.aim)
  aim(game, boss, prey)
}

// The lamp goes up in its face.
function flare(game: Game, boss: Boss<'lampblack'>, lamp: Block) {
  const k = boss.lampblack
  kindle(game, lamp, boss.lastHit || boss.id)
  k.state = CAUGHT
  k.clock = paced(game, LAMPBLACK.caught)
  k.flare = 1
  k.again = 0
  crack(game, boss.lastHit || boss.id, boss, 'b', boss.x - lamp.x, boss.z - lamp.z)
  boss.stun = boss.exposed = k.clock
  emit(game, 'flare', boss.lastHit || boss.id, lamp, 'b', { target: boss.id, r: LAMP.r, y: lamp.h })
}
const feed = (game: Game, boss: Boss<'lampblack'>, share = 1) => {
  boss.lampblack.flare = Math.min(
    1,
    boss.lampblack.flare +
      (share * LAMPBLACK.feed) / (1 + LAMPBLACK.feedPerAlly * (ecs(game).team.length - 1)),
  )
}

function stalk(boss: Boss<'lampblack'>, lamp: number) {
  const k = boss.lampblack
  k.state = STALK
  k.lamp = lamp
  k.clock = LAMPBLACK.stalk.seconds
}

function choose(game: Game, boss: Boss<'lampblack'>, prey: Actor) {
  const k = boss.lampblack
  const lamp = closest(game, boss, true)
  k.beat = (k.beat + 1) % 200
  k.ram = k.cold = 0
  let open = run(game, boss, prey)
  // Whoever hides behind cover loses the lamps first, then the cover.
  if (!lamp && !open) {
    k.ram = 1
    open = run(game, boss, prey)
  }
  if (!lamp || (k.beat % 2 && open)) {
    // A dark lamp hides nobody either: the snuffer comes down on it as it is.
    const post = open ? 0 : closest(game, prey, false)
    if (post && distance(layout(game).lamps[post - 1], prey) < LAMPBLACK.smother.r) {
      k.cold = 1
      return stalk(boss, post)
    }
    if (!open) {
      vantage(game, boss, prey)
      k.next = game.time + 0.3
      return
    }
    k.again = (lamp ? 0 : 1) + (k.fury ? 1 : 0)
    lunge(game, boss, prey)
    return
  }
  k.beat -= k.beat % 2
  stalk(boss, lamp)
}

function step(game: Game, boss: Boss<'lampblack'>, goal: Point, speed: number, dt: number) {
  const next = route(game, boss, goal as Combatant, layout(game))
  look(boss, next.x - boss.x, next.z - boss.z)
  walk(game, boss, boss.dx, boss.dz, speed, dt)
  // It wears down what it walks into, so no gap can hold it.
  for (const { block } of touching(game, boss, 0.05))
    if ((block.x - boss.x) * boss.dx + (block.z - boss.z) * boss.dz > 0)
      fracture(game, block, boss.id, 'ink', LAMPBLACK.shove * dt, boss.dx, boss.dz)
}

const spot = { x: 0, z: 0 }
const plan: BotPlan = {}
// Bots aim at bodies. This one stands at a lamp's near side.
const wick = { id: 'lamp', kind: 'grunt', hp: 1, maxHp: 1, scale: 1, y: 0, vx: 0, vz: 0 } as Actor

export const lampblack: BossModule<'lampblack'> = {
  equip(game, boss) {
    const k = attach(game, boss, 'lampblack')
    k.next = game.time + 1.2
  },
  tick(game, boss, dt) {
    const k = boss.lampblack
    const { lamps } = layout(game)
    const prey = nearest(ecs(game).team, boss)
    if (k.clock > 0) k.clock = Math.max(0, k.clock - dt)
    // It takes the room at half health, once it has its hands free.
    if (k.fury && !k.gulped && lamps.length && (k.state === PROWL || k.state === STALK)) {
      k.gulped = 1
      k.state = GULP
      k.clock = paced(game, LAMPBLACK.gulp)
    }
    if (k.state === PROWL) {
      if (!prey) return walk(game, boss, 0, 0, 0, dt)
      if (game.time >= k.next && boss.stun <= 0) return choose(game, boss, prey)
      // Round the team at arm's length, always a little further along.
      const turn = Math.atan2(boss.x - prey.x, boss.z - prey.z) + 0.5
      const { orbit, speed } = LAMPBLACK.prowl
      spot.x = prey.x + Math.sin(turn) * orbit
      spot.z = prey.z + Math.cos(turn) * orbit
      if (k.seek) step(game, boss, k, LAMPBLACK.stalk.speed, dt)
      else step(game, boss, clampTarget(game, spot), speed, dt)
      look(boss, prey.x - boss.x, prey.z - boss.z)
    } else if (k.state === STALK) {
      const lamp = lampOf(game, boss)
      // Somebody put it out first, or it can't get there.
      if (!lamp || (!k.cold && !lit(game, lamp)) || !k.clock) return prowl(game, boss, 0.3)
      if (distance(boss, lamp) > LAMPBLACK.stalk.reach)
        return step(game, boss, lamp, LAMPBLACK.stalk.speed, dt)
      k.state = SMOTHER
      k.clock = paced(game, LAMPBLACK.smother.seconds)
      k.x = lamp.x
      k.z = lamp.z
      k.flare = 0
      // The flame shrinks under the snuffer. More oil or a spark brings it up again.
      if (lit(game, lamp)) game.damage[lamp.id] = 1
    } else if (k.state === SMOTHER) {
      walk(game, boss, 0, 0, 0, dt)
      const lamp = lampOf(game, boss)
      if (!lamp || (!k.cold && !lit(game, lamp))) return prowl(game, boss, asked(game, 1))
      look(boss, lamp.x - boss.x, lamp.z - boss.z)
      if (fuel(game, lamp) > 1) {
        feed(game, boss)
        game.damage[lamp.id] = 1
        k.cold = 0
      }
      if (k.flare >= 1) return flare(game, boss, lamp)
      if (k.clock) return
      snuff(game, lamp, boss.id)
      emit(game, 'slam', boss.id, lamp, 'ink', { r: LAMPBLACK.smother.r, y: 0 })
      for (const p of ecs(game).team)
        if (distance(p, lamp) <= LAMPBLACK.smother.r + radius(p))
          batter(game, boss, p, LAMPBLACK.smother.damage, 'ink', p.x - lamp.x, p.z - lamp.z, 10)
      prowl(game, boss, asked(game, LAMPBLACK.rest * 0.7))
    } else if (k.state === AIM) {
      walk(game, boss, 0, 0, 0, dt)
      if (k.clock) return
      k.state = LUNGE
      k.clock = LAMPBLACK.lunge.seconds
      emit(game, 'lunge', boss.id, boss, 'ink', {
        dx: boss.dx,
        dz: boss.dz,
        r: distance(boss, k),
        y: boss.y,
      })
    } else if (k.state === LUNGE) {
      const { speed, width, damage } = LAMPBLACK.lunge
      const left = distance(boss, k)
      const pace = Math.min(speed, left / dt)
      boss.vx = boss.dx * pace
      boss.vz = boss.dz * pace
      if (k.ram)
        for (const { block } of touching(game, boss, 0.6))
          fracture(game, block, boss.id, 'ink', block.hp, boss.dx, boss.dz)
      for (const p of ecs(game).team)
        if (distance(p, boss) < width + radius(p)) batter(game, boss, p, damage, 'ink', boss.dx, boss.dz, 9)
      if (k.clock && left > 0.3) return
      boss.vx = boss.vz = 0
      if (k.again > 0 && prey && run(game, boss, prey)) {
        k.again--
        return lunge(game, boss, prey)
      }
      prowl(game, boss, asked(game, glowing(game) || !lamps.length ? LAMPBLACK.rest : LAMPBLACK.rest * 0.75))
    } else if (k.state === CAUGHT) {
      walk(game, boss, 0, 0, 0, dt)
      if (k.clock) return
      boss.stun = boss.exposed = 0
      prowl(game, boss, asked(game, 0.8))
    } else {
      walk(game, boss, 0, 0, 0, dt)
      if (k.clock) return
      for (const b of lamps) snuff(game, b, boss.id)
      prowl(game, boss, 0.6)
    }
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    if (target !== boss) return
    const k = boss.lampblack
    const bright = touch(hit.spell) === 'light'
    // Point blank it breathes the fire in, and the lamp with it.
    if (k.state === SMOTHER && bright && hit.direct) feed(game, boss)
    hit.power *=
      k.state === CAUGHT
        ? LAMPBLACK.held
        : !shaded(game, boss)
          ? LAMPBLACK.light
          : bright
            ? LAMPBLACK.spark
            : LAMPBLACK.dark
  },
  bot(game, boss, a, target) {
    const k = boss.lampblack
    plan.move = plan.target = plan.hold = plan.dash = plan.rune = undefined
    if (k.state === CAUGHT) {
      plan.target = boss
      return plan
    }
    if (k.state === AIM || k.state === LUNGE) {
      // Step off the lane.
      const ux = boss.dx,
        uz = boss.dz
      const dx = a.x - boss.x,
        dz = a.z - boss.z
      const ahead = dx * ux + dz * uz,
        side = dx * uz - dz * ux
      if (ahead > -1 && ahead < lungeLength + 2 && Math.abs(side) < 2.2) {
        const s = side < 0 ? -1 : 1
        spot.x = a.x + uz * s * 3
        spot.z = a.z - ux * s * 3
        plan.move = spot
        plan.dash = k.state === LUNGE || k.clock < 0.3
      }
    }
    if (k.state === SMOTHER) {
      plan.target = boss
      plan.rune = 'b'
      const d = distance(a, k)
      const { r } = LAMPBLACK.smother
      // Stay to feed it until the last moment, then get out from under.
      if (k.clock < 0.7 && d < r + 0.8) {
        spot.x = k.x + ((a.x - k.x || 0.1) / (d || 1)) * (r + 2)
        spot.z = k.z + ((a.z - k.z) / (d || 1)) * (r + 2)
        plan.move = spot
        plan.dash = true
      }
      return plan
    }
    if (target && target !== boss && distance(target, a) < 5) return plan.move ? plan : undefined
    const dark = glowing(game) < 2 ? closest(game, a, false) : 0
    if (!dark) {
      plan.target = boss
      if (shaded(game, boss)) plan.rune = 'b' as Element
      return plan
    }
    const lamp = layout(game).lamps[dark - 1]
    const d = distance(a, lamp) || 1
    wick.x = lamp.x + ((a.x - lamp.x) / d) * 1.1
    wick.z = lamp.z + ((a.z - lamp.z) / d) * 1.1
    wick.y = a.y
    plan.target = wick
    plan.rune = 'b'
    return plan
  },
}
