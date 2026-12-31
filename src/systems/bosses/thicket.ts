// Thicket: rooted in the middle of the court, it never takes a step. Long
// vines turn about it like the hands of a clock, so the whole floor has to
// keep moving with them, dash through them or stand behind stone. Its pods
// ripen, heal it and root whoever is near. Burn the crop and it goes limp.
import { reagent } from '../../alchemy.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { horde } from '../../enemies.ts'
import { emit, restore } from '../../combat.ts'
import { ground, obstacle, radius } from '../../collision.ts'
import { offLine } from './lanes.ts'
import { look } from '../motion.ts'
import { rand } from '../rules.ts'
import { nearest } from '../swarm.ts'
import { covers, type Footprint } from '../../footprint.ts'
import type { Actor, Game, Point } from '../../model.ts'
import {
  asked,
  attach,
  batter,
  paced,
  propSpots,
  propsOf,
  spawnProp,
  stagger,
  type Boss,
  type BossModule,
  type BotPlan,
} from './kit.ts'

export const THICKET = {
  // Seconds between plantings, and pods per planting. The first comes at once.
  every: 9,
  plant: 2,
  // Live pods at once.
  cap: 4,
  // Seconds from planting to bloom.
  ripen: 7,
  // Share of Thicket's health one bloom restores.
  heal: 0.15,
  // The bloom's growth footprint around a pod, and how long it roots.
  radius: 2.4,
  late: 0.7,
  root: 1.8,
  // Burning ground and lingering burns char a pod this much faster.
  char: 2,
  // Vines at the start and in Phase II, their reach and half their width.
  vines: [2, 3],
  reach: 13.5,
  width: 0.5,
  // Radians per second on the first half and in Phase II.
  spin: [0.56, 0.66],
  damage: 15,
  // They hold still this long before moving off, and turn back this often.
  warn: 1.5,
  turn: 11,
  // Its petals keep fighters this far from the stem.
  base: 2.3,
  // How far the party is moved back as it rises.
  rise: 5,
  // Limp after losing a whole crop.
  limp: 5,
}

const TAU = Math.PI * 2
export const vineBearing = (turn: number, i: number, count: number) => turn + (i * TAU) / count
// Where one vine ends: at full reach, or at the first standing stone.
const tip = { x: 0, z: 0 }
export function vineTip(game: Game, boss: Point, bearing: number) {
  const dx = Math.sin(bearing),
    dz = Math.cos(bearing)
  tip.x = boss.x + dx * THICKET.reach
  tip.z = boss.z + dz * THICKET.reach
  const stone = obstacle(game, boss, tip)
  if (stone) {
    const d = Math.max(2, Math.hypot(stone.x - boss.x, stone.z - boss.z) - 0.4)
    tip.x = boss.x + dx * d
    tip.z = boss.z + dz * d
  }
  return tip
}

// Nobody stands inside the plant, where the petals would hide them. It
// clears a wider ring as it comes up, so it never rises through the party.
function shoulder(game: Game, boss: Boss<'thicket'>, base = THICKET.base) {
  for (const p of ecs(game).team) {
    const gap = base + radius(p)
    const d = Math.hypot(p.x - boss.x, p.z - boss.z)
    if (d >= gap || p.dash > 0) continue
    p.x = boss.x + (d ? (p.x - boss.x) / d : 0) * gap
    p.z = boss.z + (d ? (p.z - boss.z) / d : 1) * gap
  }
}

// A fourth player brings one more pod a planting and one more at once.
const extra = (game: Game) => Math.floor((ecs(game).team.length - 1) / 3)
// Easy roots for less time, Hard for longer.
export const rootTime = (game: Game) => (THICKET.root * horde.normal.windup) / horde[game.difficulty].windup

// The rule and its telegraph cut the same outline.
export const bloomShape = (p: Point, shape: Footprint) => {
  shape.x = p.x
  shape.z = p.z
  shape.r = THICKET.radius
  shape.spell = 'a'
  shape.turn = 0
  return shape
}
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'a', turn: 0 }

function bloom(game: Game, boss: Boss<'thicket'>, pod: PropRow) {
  const before = boss.hp
  restore(game, boss, boss.maxHp * THICKET.heal)
  bloomShape(pod, shape)
  const team = ecs(game).team
  const root = rootTime(game)
  for (let i = 0; i < team.length; i++) {
    const p = team[i]
    if (p.hp > 0 && p.invuln <= 0 && p.dash <= 0 && covers(shape, p, radius(p)))
      p.root = Math.max(p.root, root)
  }
  emit(game, 'bloom', boss.id, pod, 'a', { target: pod.id, r: THICKET.radius, value: boss.hp - before })
  ecs(game).destroy(pod)
}

// Pods take the open floor farthest from Thicket, so tending the garden
// means leaving the boss. They keep well inside the rim, so none stands
// under the HUD on the shared camera.
function plant(game: Game, boss: Boss<'thicket'>, count: number) {
  const spots = propSpots(game, count + 2, 5, 9.5)
  spots.sort((p, q) => Math.hypot(q.x - boss.x, q.z - boss.z) - Math.hypot(p.x - boss.x, p.z - boss.z))
  const n = Math.min(count, spots.length)
  for (let i = 0; i < n; i++) spawnProp(game, boss, 'pod', spots[i])
  return n
}

// Three beats: limp, held still while they show which way they will go, and
// turning. `until` ends the beat a vine-less or turning Thicket is in.
function turnVines(game: Game, boss: Boss<'thicket'>, dt: number) {
  const t = boss.thicket
  const count = THICKET.vines[t.fury ? 1 : 0]
  if (t.vines !== count && t.vines) {
    // Phase II raises one more, and shows where before it moves.
    t.vines = count
    t.warn = paced(game, THICKET.warn)
  }
  if (!t.vines) {
    if (game.time < t.until) return
    t.vines = count
    t.warn = paced(game, THICKET.warn)
    t.until = game.time + t.warn + THICKET.turn
  }
  if (t.warn > 0) {
    t.warn = Math.max(0, t.warn - dt)
    return
  }
  if (game.time >= t.until) {
    t.way = t.way === 1 ? 2 : 1
    t.warn = paced(game, THICKET.warn)
    t.until = game.time + t.warn + THICKET.turn
    return
  }
  const way = t.way === 1 ? 1 : -1
  t.turn = (t.turn + way * THICKET.spin[t.fury ? 1 : 0] * dt + TAU) % TAU
  for (let i = 0; i < count; i++) {
    const bearing = vineBearing(t.turn, i, count)
    const end = vineTip(game, boss, bearing)
    for (const p of ecs(game).team) {
      if (p.y > 1.2 || offLine(p, boss, end) > THICKET.width + radius(p)) continue
      // Swept along the way the vine is going.
      const dx = Math.cos(bearing) * way,
        dz = -Math.sin(bearing) * way
      if (batter(game, boss, p, THICKET.damage, 'a', dx, dz, 11))
        emit(game, 'lash', boss.id, p, 'a', { target: p.id, r: 1.2, dx, dz, y: p.y + 0.8 })
    }
  }
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
// A bot clears the monsters this close before it tends the garden.
const GUARD = 10
// Past this ripeness every free bot answers a pod, not just the nearest.
const URGENT = 0.55
export const thicket: BossModule<'thicket'> = {
  equip(game, boss) {
    const t = attach(game, boss, 'thicket')
    boss.x = boss.z = 0
    // It came up by the rim, where the ground may be higher.
    boss.y = ground(game, boss)
    t.next = game.time + 1.5
    t.turn = rand(game) * TAU
    t.way = 1
    t.until = game.time + 1
    shoulder(game, boss as Boss<'thicket'>, THICKET.rise)
  },
  tick(game, boss, dt) {
    const t = boss.thicket
    boss.x = boss.z = boss.vx = boss.vz = 0
    shoulder(game, boss)
    const target = nearest(ecs(game).team, boss)
    if (target && boss.stun <= 0) look(boss, target.x, target.z)
    const step = dt / asked(game, THICKET.ripen)
    let live = 0
    const pods = propsOf(game, boss)
    if (t.pods > 0 && !pods.length) {
      stagger(game, boss, THICKET.limp)
      t.vines = 0
      t.until = game.time + boss.stun
      t.next = Math.max(t.next, t.until + 1)
    }
    for (const pod of pods) {
      pod.prop.fill = Math.min(1, pod.prop.fill + step)
      if (pod.prop.fill >= 1) bloom(game, boss, pod)
      else live++
    }
    t.pods = live
    turnVines(game, boss, dt)
    if (game.time < t.next || boss.stun > 0) return
    t.next = game.time + asked(game, THICKET.every)
    const room = Math.min(THICKET.plant + extra(game), THICKET.cap + extra(game) - live)
    if (room > 0) t.pods = live + plant(game, boss, room)
  },
  busy: () => true,
  // Fire left where pods stand clears them however late the floor.
  ward(_game, _boss, target, hit) {
    if ((target as Actor).prop && !hit.direct && reagent(hit.spell) === 'fire') hit.power *= THICKET.char
  },
  // A bot burns the ripest pod it is closest to, and any pod close to
  // blooming, unless the boss lies open or another monster is near. It uses
  // only what a player sees: pods, their fill, the opening and who is where.
  bot(game, boss, a: Actor, own) {
    plan.target = plan.move = undefined
    // Running from the vine that is coming, on the side it is going.
    const t = boss.thicket
    if (t.vines && !t.warn) {
      const way = t.way === 1 ? 1 : -1
      const here = Math.atan2(a.x - boss.x, a.z - boss.z)
      for (let i = 0; i < t.vines; i++) {
        const ahead = ((here - vineBearing(t.turn, i, t.vines)) * way + 4 * TAU) % TAU
        if (ahead > 0.75) continue
        const d = Math.min(7, Math.max(3.5, Math.hypot(a.x - boss.x, a.z - boss.z)))
        spot.x = boss.x + Math.sin(here + way * 0.8) * d
        spot.z = boss.z + Math.cos(here + way * 0.8) * d
        plan.move = spot
      }
    }
    const rest = plan.move ? plan : undefined
    if (boss.exposed! > 0) return rest
    if (own && own !== boss && Math.hypot(own.x - a.x, own.z - a.z) < GUARD) return rest
    const team = ecs(game).team
    let best: PropRow | undefined,
      score = -Infinity
    for (const pod of propsOf(game, boss)) {
      const d = Math.hypot(pod.x - a.x, pod.z - a.z)
      let mine = true
      for (let i = 0; i < team.length && mine && pod.prop.fill < URGENT; i++) {
        const p = team[i]
        mine = p === a || p.hp <= 0 || Math.hypot(pod.x - p.x, pod.z - p.z) >= d
      }
      const s = pod.prop.fill * 20 - d
      if (mine && s > score) {
        score = s
        best = pod
      }
    }
    if (!best) return rest
    plan.target = best
    return plan
  },
}
