// Hellbox: the bin broken type is melted down in. It leaps onto the team and
// stamps, and every landing drives a wave of type out through the floor.
// Cold metal shrugs hits off. Fire heats it, and Water on hot metal cracks it.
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

export const HELLBOX = {
  // Seconds of the marked jump, and how high it goes.
  leap: 1.35,
  height: 9,
  slam: { r: 2.9, damage: 17 },
  // A stamp's wave runs out this fast to this far. Its crest is this thick.
  ring: { speed: 8.5, reach: 17, width: 0.35, damage: 11 },
  // Phase II stamps twice, this far apart.
  echo: 0.62,
  // Jumps in a row, then a long rest that is the time to work on it.
  run: 3,
  rest: 0.75,
  settle: 3.6,
  hot: 0.75,
  // Heat from a direct Fire hit and per point of burning, and what it loses.
  fire: 0.13,
  smoulder: 0.003,
  cool: 0.02,
  water: 0.06,
  // Share of a hit that gets through cold and hot metal, and into the crack.
  cold: 0.12,
  warm: 0.35,
  split: 1.35,
  open: 7,
}
export const ringRadius = (age: number) => (age > 0 ? HELLBOX.slam.r + (age - 0.01) * HELLBOX.ring.speed : 0)

const wet = (hit: Hit) => reagent(hit.spell) === 'water' || !!hit.reaction?.includes('x')
const fed = (hit: Hit) => !wet(hit) && (reagent(hit.spell) === 'fire' || !!hit.reaction?.includes('b'))

function stamp(game: Game, boss: Boss<'hellbox'>, far: boolean) {
  const k = boss.hellbox
  if (far) k.far = 0.01
  else k.near = 0.01
  emit(game, 'stamp', boss.id, { x: k.ox, z: k.oz }, 'ink', {
    r: HELLBOX.slam.r,
    y: 0,
    heavy: !far,
    charge: k.heat,
  })
}

// A ring reaches a player once. Standing stone breaks it, and a dash slips it.
function roll(game: Game, boss: Boss<'hellbox'>, age: number, dt: number) {
  const k = boss.hellbox
  const next = age + dt
  const r0 = ringRadius(age),
    r1 = ringRadius(next)
  for (const p of ecs(game).team) {
    const dx = p.x - k.ox,
      dz = p.z - k.oz
    const d = Math.hypot(dx, dz)
    if (d < r0 - HELLBOX.ring.width || d > r1 + HELLBOX.ring.width) continue
    if (p.y > 0.9 || obstacle(game, { x: k.ox, z: k.oz }, p)) continue
    batter(game, boss, p, HELLBOX.ring.damage, 'ink', dx, dz, 7)
  }
  return r1 > HELLBOX.ring.reach ? 0 : next
}

function quench(game: Game, boss: Boss<'hellbox'>, hit: Hit) {
  const k = boss.hellbox
  k.heat = k.leap = k.echo = 0
  k.beat = 0
  boss.y = 0
  k.open = paced(game, HELLBOX.open)
  crack(game, hit.owner, boss, hit.spell, hit.dx, hit.dz)
  boss.stun = boss.exposed = k.open
  emit(game, 'quench', boss.id, boss, 'x', { target: hit.owner, r: boss.scale, y: boss.scale })
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const hellbox: BossModule<'hellbox'> = {
  equip(game, boss) {
    const k = attach(game, boss, 'hellbox')
    k.next = game.time + 0.9
  },
  tick(game, boss, dt) {
    const k = boss.hellbox
    boss.vx = boss.vz = 0
    if (k.near) k.near = roll(game, boss, k.near, dt)
    if (k.far) k.far = roll(game, boss, k.far, dt)
    if (k.echo && game.time >= k.echo) {
      k.echo = 0
      stamp(game, boss, true)
    }
    if (k.open > 0) {
      k.open = Math.max(0, k.open - dt)
      k.next = game.time + 0.6
      return
    }
    k.heat = Math.max(0, k.heat - HELLBOX.cool * dt)
    const total = paced(game, HELLBOX.leap)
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
    boss.y = 4 * HELLBOX.height * f * (1 - f)
    if (boss.y > 1.2) spare(boss)
    if (k.leap) return
    boss.y = 0
    boss.invuln = 0
    k.ox = boss.x
    k.oz = boss.z
    for (const p of ecs(game).team) {
      const dx = p.x - boss.x,
        dz = p.z - boss.z
      if (Math.hypot(dx, dz) <= HELLBOX.slam.r + radius(p))
        batter(game, boss, p, HELLBOX.slam.damage, 'ink', dx, dz, 10)
    }
    stamp(game, boss, false)
    if (k.fury) k.echo = game.time + HELLBOX.echo
    k.beat++
    const rest = k.beat >= HELLBOX.run
    if (rest) k.beat = 0
    k.next = game.time + (rest ? asked(game, HELLBOX.settle) : paced(game, HELLBOX.rest))
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    if (target !== boss) return
    const k = boss.hellbox
    if (k.open > 0) {
      hit.power *= HELLBOX.split
      return
    }
    const hot = k.heat >= HELLBOX.hot
    hit.power *= hot ? HELLBOX.warm : HELLBOX.cold
    if (wet(hit)) {
      if (!hit.direct) return
      if (hot) quench(game, boss, hit)
      else k.heat = Math.max(0, k.heat - HELLBOX.water)
    } else if (fed(hit))
      k.heat = Math.min(
        1,
        k.heat + (hit.direct ? HELLBOX.fire : (hit.power / HELLBOX.cold) * HELLBOX.smoulder),
      )
  },
  bot(game, boss, a, target) {
    const k = boss.hellbox
    plan.move = plan.dash = undefined
    const d = Math.hypot(a.x - k.x, a.z - k.z)
    if (k.leap && d < HELLBOX.slam.r + 1.4) {
      spot.x = k.x + ((a.x - k.x || 0.1) / (d || 1)) * 5.5
      spot.z = k.z + ((a.z - k.z) / (d || 1)) * 5.5
      plan.move = spot
    }
    // Through the ring, toward the crate, as it arrives.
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
    plan.rune = (k.open > 0 ? undefined : k.heat >= HELLBOX.hot ? 'x' : 'b') as Element | undefined
    return plan
  },
}
