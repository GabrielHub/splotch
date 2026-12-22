// Knell: a great bell that leaps onto the team and tolls. Every landing
// rolls a ring out over the court. Cold bronze shrugs hits off. Fire heats
// it, and Water on hot bronze cracks it open.
import { reagent } from '../../alchemy.ts'
import { obstacle, radius } from '../../collision.ts'
import { crack, emit } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import type { Element, Game } from '../../model.ts'
import { clampTarget } from '../../terrain.ts'
import { look } from '../motion.ts'
import { nearest } from '../swarm.ts'
import {
  asked,
  attach,
  batter,
  paced,
  spare,
  type Boss,
  type BossModule,
  type BotPlan,
  type Hit,
} from './kit.ts'

export const KNELL = {
  // Seconds of the marked jump, and how high it goes.
  leap: 1.35,
  height: 9,
  slam: { r: 2.9, damage: 17 },
  // A toll rolls out this fast to this far. Its rim is this thick.
  ring: { speed: 8.5, reach: 17, width: 0.35, damage: 11 },
  // Phase II tolls twice, this far apart.
  echo: 0.62,
  // Jumps in a row, then a long hum that is the time to work on it.
  run: 3,
  rest: 0.75,
  hum: 3.6,
  hot: 0.75,
  // Heat from a direct Fire hit and per point of burning, and what it loses.
  fire: 0.13,
  smoulder: 0.003,
  cool: 0.02,
  water: 0.06,
  // Share of a hit that gets through cold and hot bronze, and into the crack.
  cold: 0.12,
  warm: 0.35,
  split: 1.35,
  open: 7,
}
export const ringRadius = (age: number) => (age > 0 ? KNELL.slam.r + (age - 0.01) * KNELL.ring.speed : 0)

const wet = (hit: Hit) => reagent(hit.spell) === 'water' || !!hit.reaction?.includes('x')
const fed = (hit: Hit) => !wet(hit) && (reagent(hit.spell) === 'fire' || !!hit.reaction?.includes('b'))

function toll(game: Game, boss: Boss<'knell'>, far: boolean) {
  const k = boss.knell
  if (far) k.far = 0.01
  else k.near = 0.01
  emit(game, 'toll', boss.id, { x: k.ox, z: k.oz }, 'ink', {
    r: KNELL.slam.r,
    y: 0,
    heavy: !far,
    charge: k.heat,
  })
}

// A ring reaches a player once. Standing stone breaks it, and a dash slips it.
function roll(game: Game, boss: Boss<'knell'>, age: number, dt: number) {
  const k = boss.knell
  const next = age + dt
  const r0 = ringRadius(age),
    r1 = ringRadius(next)
  for (const p of ecs(game).team) {
    const dx = p.x - k.ox,
      dz = p.z - k.oz
    const d = Math.hypot(dx, dz)
    if (d < r0 - KNELL.ring.width || d > r1 + KNELL.ring.width) continue
    if (p.y > 0.9 || obstacle(game, { x: k.ox, z: k.oz }, p)) continue
    batter(game, boss, p, KNELL.ring.damage, 'ink', dx, dz, 7)
  }
  return r1 > KNELL.ring.reach ? 0 : next
}

function quench(game: Game, boss: Boss<'knell'>, hit: Hit) {
  const k = boss.knell
  k.heat = k.leap = k.echo = 0
  k.beat = 0
  boss.y = 0
  k.open = paced(game, KNELL.open)
  crack(game, hit.owner, boss, hit.spell, hit.dx, hit.dz)
  boss.stun = boss.exposed = k.open
  emit(game, 'quench', boss.id, boss, 'x', { target: hit.owner, r: boss.scale, y: boss.scale })
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const knell: BossModule<'knell'> = {
  equip(game, boss) {
    const k = attach(game, boss, 'knell')
    k.next = game.time + 0.9
  },
  tick(game, boss, dt) {
    const k = boss.knell
    boss.vx = boss.vz = 0
    if (k.near) k.near = roll(game, boss, k.near, dt)
    if (k.far) k.far = roll(game, boss, k.far, dt)
    if (k.echo && game.time >= k.echo) {
      k.echo = 0
      toll(game, boss, true)
    }
    if (k.open > 0) {
      k.open = Math.max(0, k.open - dt)
      k.next = game.time + 0.6
      return
    }
    k.heat = Math.max(0, k.heat - KNELL.cool * dt)
    const total = paced(game, KNELL.leap)
    if (!k.leap) {
      if (game.time < k.next || boss.stun > 0) return
      const target = nearest(ecs(game).team, boss)
      if (!target) return
      const p = clampTarget(game, target)
      k.fx = boss.x
      k.fz = boss.z
      k.x = p.x
      k.z = p.z
      k.leap = total
      look(boss, p.x - boss.x, p.z - boss.z)
      return
    }
    k.leap = Math.max(0, k.leap - dt)
    // Crouch for the first third, then the flight.
    const f = Math.max(0, (1 - k.leap / total - 0.34) / 0.66)
    boss.x = k.fx + (k.x - k.fx) * f
    boss.z = k.fz + (k.z - k.fz) * f
    boss.y = 4 * KNELL.height * f * (1 - f)
    if (boss.y > 1.2) spare(boss)
    if (k.leap) return
    boss.y = 0
    boss.invuln = 0
    k.ox = boss.x
    k.oz = boss.z
    for (const p of ecs(game).team) {
      const dx = p.x - boss.x,
        dz = p.z - boss.z
      if (Math.hypot(dx, dz) <= KNELL.slam.r + radius(p))
        batter(game, boss, p, KNELL.slam.damage, 'ink', dx, dz, 10)
    }
    toll(game, boss, false)
    if (k.fury) k.echo = game.time + KNELL.echo
    k.beat++
    const rest = k.beat >= KNELL.run
    if (rest) k.beat = 0
    k.next = game.time + (rest ? asked(game, KNELL.hum) : paced(game, KNELL.rest))
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    if (target !== boss) return
    const k = boss.knell
    if (k.open > 0) {
      hit.power *= KNELL.split
      return
    }
    const hot = k.heat >= KNELL.hot
    hit.power *= hot ? KNELL.warm : KNELL.cold
    if (wet(hit)) {
      if (!hit.direct) return
      if (hot) quench(game, boss, hit)
      else k.heat = Math.max(0, k.heat - KNELL.water)
    } else if (fed(hit))
      k.heat = Math.min(1, k.heat + (hit.direct ? KNELL.fire : (hit.power / KNELL.cold) * KNELL.smoulder))
  },
  bot(game, boss, a, target) {
    const k = boss.knell
    plan.move = plan.dash = undefined
    const d = Math.hypot(a.x - k.x, a.z - k.z)
    if (k.leap && d < KNELL.slam.r + 1.4) {
      spot.x = k.x + ((a.x - k.x || 0.1) / (d || 1)) * 5.5
      spot.z = k.z + ((a.z - k.z) / (d || 1)) * 5.5
      plan.move = spot
    }
    // Through the ring, toward the bell, as it arrives.
    for (const age of [k.near, k.far]) {
      const gap = Math.hypot(a.x - k.ox, a.z - k.oz) - ringRadius(age)
      if (!age || gap < 0.2 || gap > 1.3) continue
      spot.x = k.ox
      spot.z = k.oz
      plan.move = spot
      plan.dash = true
    }
    if (target && target !== boss && Math.hypot(target.x - a.x, target.z - a.z) < 6) {
      plan.target = target
      plan.rune = undefined
      return plan
    }
    plan.target = boss
    plan.rune = (k.open > 0 ? undefined : k.heat >= KNELL.hot ? 'x' : 'b') as Element | undefined
    return plan
  },
}
