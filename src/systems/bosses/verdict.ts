// Verdict weighs every town that was ever printed against a blank page. Its
// scales are as wide as the court, and the court hangs from the same beam: a
// weight in one pan tips the whole floor, and everyone slides toward it. Every
// hit on the other pan is counted as a weight there. Level the beam and the
// judge has to look. Leave it too long and the low half of the court is struck off.
import { radius } from '../../collision.ts'
import { crack, emit } from '../../combat.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import type { Actor, Game, Point } from '../../model.ts'
import { clampTarget } from '../../terrain.ts'
import { look } from '../motion.ts'
import { rand } from '../rules.ts'
import {
  asked,
  attach,
  batter,
  paced,
  propsOf,
  spawnProp,
  type Boss,
  type BossModule,
  type BotPlan,
} from './kit.ts'

export const RESTING = 0,
  WEIGHING = 1,
  LEVEL = 2,
  SENTENCE = 3

export const VERDICT = {
  // Where the judge stands, and where the pans hang from the ends of its beam.
  stand: { x: 0, z: -8.8 },
  pans: { x: 6.8, z: -7 },
  // How far a pan rises and falls as it is drawn. Its body never leaves the floor.
  travel: 1.05,
  // Share of a hit that gets through while the beam is uneven.
  blind: 0.1,
  // A weight for one player and what each other one adds. Loads this close are level.
  weight: 8,
  each: 4,
  slack: 1,
  // One hit counts for one, two or three by its power. `apart` keeps a flurry honest.
  heft: [16, 38],
  apart: 0.11,
  // A pan drawn full. Loads never pass it.
  most: 60,
  // How fast the court follows the beam, and how long it must stay level.
  swing: 1.9,
  held: 0.3,
  falls: 1.35,
  land: { r: 2.7, damage: 16, push: 9 },
  sword: { aim: 1.05, wait: 2.3, width: 1.15, damage: 19, push: 7, reach: 27 },
  // Seconds the team gets to level it, and the end of its patience.
  patience: 17,
  sentence: { aim: 2.5, damage: 34, push: 6, edge: 1 },
  open: 5.6,
  rest: 1.7,
}

type Judge = Boss<'verdict'>
export const east = (p: Pick<Actor, 'x'>) => p.x > 0
export const uneven = (v: Judge['verdict']) => Math.abs(v.east - v.west) > VERDICT.slack
// The side the court leans to, or is about to. 1 is east.
export const low = (v: Judge['verdict']) => (v.east === v.west ? v.side : v.east > v.west ? 1 : 0)
const way = (side: number) => (side ? 1 : -1)

// Where the sword comes down: from the judge through each mark, to the rim.
const lane = { x: 0, z: 0, ux: 0, uz: 0 }
export function strokes(boss: Judge, visit: (l: typeof lane) => void) {
  const v = boss.verdict
  for (const s of v.fury ? [1, -1] : [1]) {
    const dx = v.x * s - boss.x,
      dz = v.z - boss.z
    const d = Math.hypot(dx, dz) || 1
    lane.x = boss.x
    lane.z = boss.z
    lane.ux = dx / d
    lane.uz = dz / d
    visit(lane)
    // Aimed down the middle, both strokes are one.
    if (Math.abs(v.x) < 0.8) return
  }
}
// How far a point is from the middle of a stroke, or infinity behind it.
const off = (l: typeof lane, p: Point) => {
  const dx = p.x - l.x,
    dz = p.z - l.z
  const along = dx * l.ux + dz * l.uz
  return along < 0 || along > VERDICT.sword.reach ? Infinity : Math.abs(dx * l.uz - dz * l.ux)
}

function settle(boss: Judge, state: number, seconds: number) {
  boss.verdict.state = state
  boss.verdict.clock = seconds
}
function lift(game: Game, boss: Judge, side: number) {
  boss.verdict.side = side
  boss.verdict.falls = paced(game, VERDICT.falls)
}
function empty(boss: Judge) {
  boss.verdict.east = boss.verdict.west = 0
}

function drop(game: Game, boss: Judge) {
  const v = boss.verdict
  const { land } = VERDICT
  const load = VERDICT.weight + VERDICT.each * (ecs(game).team.length - 1)
  const key = v.side ? 'east' : 'west'
  v[key] = Math.min(VERDICT.most, v[key] + load)
  const at = { x: way(v.side) * VERDICT.pans.x, z: VERDICT.pans.z }
  for (const p of ecs(game).team) {
    const dx = p.x - at.x,
      dz = p.z - at.z
    if (Math.hypot(dx, dz) < land.r + radius(p)) batter(game, boss, p, land.damage, 'ink', dx, dz, land.push)
  }
  emit(game, 'weigh', boss.id, at, 'ink', { r: land.r, y: 0.6, dx: way(v.side), dz: 0, heavy: true })
}

function open(game: Game, boss: Judge) {
  const seconds = paced(game, VERDICT.open)
  settle(boss, LEVEL, seconds)
  boss.verdict.cut = boss.verdict.falls = 0
  crack(game, boss.lastHit || boss.id, boss, 'ink', 0, 0)
  boss.stun = boss.exposed = seconds
  emit(game, 'poise', boss.id, boss, 'ink', { r: 3.4, y: boss.scale })
}

function cleave(game: Game, boss: Judge) {
  const { sword } = VERDICT
  strokes(boss, (l) => {
    for (const p of ecs(game).team) {
      if (off(l, p) > sword.width + radius(p)) continue
      const side = (p.x - l.x) * l.uz - (p.z - l.z) * l.ux > 0 ? 1 : -1
      batter(game, boss, p, sword.damage, 'ink', l.uz * side, -l.ux * side, sword.push)
    }
    emit(game, 'cleave', boss.id, boss, 'ink', { dx: l.ux, dz: l.uz, r: sword.reach, y: 0.4 })
  })
}

function condemn(game: Game, boss: Judge) {
  const { sentence } = VERDICT
  const side = way(boss.verdict.side)
  for (const p of ecs(game).team)
    if (p.x * side > sentence.edge) batter(game, boss, p, sentence.damage, 'ink', side, 0, sentence.push)
  emit(game, 'doom', boss.id, { x: side * 7, z: 0 }, 'ink', { dx: side, dz: 0, r: 7, y: 0.5, heavy: true })
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const verdict: BossModule<'verdict'> = {
  equip(game, boss) {
    const v = attach(game, boss, 'verdict')
    v.side = rand(game) < 0.5 ? 1 : 0
    settle(boss as Judge, RESTING, 1.2)
    Object.assign(boss, clampTarget(game, VERDICT.stand), { dx: 0, dz: 1 })
    for (const s of [-1, 1]) {
      const pan = spawnProp(game, boss, 'pan', { x: s * VERDICT.pans.x, z: VERDICT.pans.z }, 100)
      Object.assign(pan, { dx: 0, dz: 1 })
    }
  },
  tick(game, boss, dt) {
    const v = boss.verdict
    boss.vx = boss.vz = 0
    look(boss, 0, 1)
    for (const pan of propsOf(game, boss)) {
      pan.hp = pan.maxHp
      pan.prop.fill = Math.min(1, (east(pan) ? v.east : v.west) / VERDICT.most)
    }
    const load = VERDICT.weight + VERDICT.each * (ecs(game).team.length - 1)
    const goal = Math.max(-1, Math.min(1, (v.east - v.west) / load))
    v.tilt += (goal - v.tilt) * (1 - Math.exp(-VERDICT.swing * dt))
    if (Math.abs(goal - v.tilt) < 0.004) v.tilt = goal
    v.clock = Math.max(0, v.clock - dt)

    if (v.state === RESTING) {
      if (v.clock) return
      settle(boss, WEIGHING, asked(game, VERDICT.patience))
      v.again = v.fury ? 1 : 0
      v.held = 0
      v.next = VERDICT.falls + 1.2
      lift(game, boss, v.side)
      return
    }
    if (v.state === LEVEL) {
      if (v.clock) return
      empty(boss)
      v.side = rand(game) < 0.5 ? 1 : 0
      settle(boss, RESTING, VERDICT.rest)
      return
    }
    if (v.state === SENTENCE) {
      if (v.clock) return
      condemn(game, boss)
      empty(boss)
      v.side = 1 - v.side
      settle(boss, RESTING, VERDICT.rest)
      return
    }

    if (v.falls > 0) {
      v.falls = Math.max(0, v.falls - dt)
      if (!v.falls) drop(game, boss)
    }
    if (v.cut > 0) {
      v.cut = Math.max(0, v.cut - dt)
      if (!v.cut) cleave(game, boss)
    } else if ((v.next -= dt) <= 0) {
      const { team } = ecs(game)
      const prey = team[Math.floor(rand(game) * team.length)]
      if (prey) {
        v.x = prey.x
        v.z = Math.max(prey.z, boss.z + 2)
        v.cut = paced(game, VERDICT.sword.aim)
        v.next = asked(game, VERDICT.sword.wait)
      }
    }
    if (v.falls > 0 || !(v.east + v.west)) return
    // In its fury it appeals once, just as the beam comes level.
    if (v.again && Math.abs(v.east - v.west) * 2 < load) {
      v.again = 0
      lift(game, boss, rand(game) < 0.5 ? 1 : 0)
      return
    }
    v.held = uneven(v) || Math.abs(v.tilt) > 0.25 ? 0 : v.held + dt
    if (v.held >= VERDICT.held) open(game, boss)
    else if (!v.clock && uneven(v)) {
      v.side = low(v)
      v.cut = 0
      settle(boss, SENTENCE, paced(game, VERDICT.sentence.aim))
    }
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    const v = boss.verdict
    if (target === boss) {
      if (v.state !== LEVEL) hit.power *= VERDICT.blind
      return
    }
    const { heft, apart, most } = VERDICT
    const count = hit.power < heft[0] ? 1 : hit.power < heft[1] ? 2 : 3
    hit.power = 0.5
    if (!hit.direct || v.state !== WEIGHING || !(v.east + v.west) || game.time - v.heard < apart) return
    v.heard = game.time
    const key = east(target) ? 'east' : 'west'
    v[key] = Math.min(most, v[key] + count)
    emit(game, 'weigh', hit.owner, target, 'ink', {
      target: (target as PropRow).id,
      r: 0.9,
      y: 1.2,
      value: count,
    })
  },
  // No mark holds on a judge who will not look, and none ever on a pan.
  sealed: (boss, target) => target !== boss || boss.verdict.state !== LEVEL,
  bot(game, boss, a, target) {
    const v = boss.verdict
    plan.target = target ?? boss
    plan.move = undefined
    plan.dash = false
    const down = way(low(v))
    if (v.state === SENTENCE) {
      const side = way(v.side)
      if (a.x * side > -1.5) {
        spot.x = -side * 5
        spot.z = a.z
        plan.move = spot
        plan.dash = v.clock < 0.7
      }
      return plan
    }
    if (v.state === LEVEL) plan.target = boss
    else if (v.state === WEIGHING && uneven(v))
      for (const pan of propsOf(game, boss)) if (east(pan) !== down > 0) plan.target = pan
    if (v.falls > 0) {
      const x = way(v.side) * VERDICT.pans.x
      if (Math.hypot(a.x - x, a.z - VERDICT.pans.z) < VERDICT.land.r + 1.2) {
        spot.x = x * 0.3
        spot.z = 0
        plan.move = spot
      }
    }
    if (v.cut > 0)
      strokes(boss, (l) => {
        const gap = VERDICT.sword.width + 1.1
        if (off(l, a) > gap) return
        const side = (a.x - l.x) * l.uz - (a.z - l.z) * l.ux > 0 ? 1 : -1
        spot.x = a.x + l.uz * side * 3
        spot.z = a.z - l.ux * side * 3
        plan.move = spot
        plan.dash = v.cut < 0.35
      })
    return plan
  },
}
