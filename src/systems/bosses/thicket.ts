// Thicket: plants pods that ripen and bloom, healing it and rooting players
// nearby. A pod destroyed first heals nothing, and pods share Thicket's
// growth, so fire and burning ground clear the garden fastest.
import { reagent } from '../../alchemy.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { horde } from '../../enemies.ts'
import { emit, restore } from '../../combat.ts'
import { radius } from '../../collision.ts'
import { offLine } from './lanes.ts'
import { walk } from '../motion.ts'
import { covers, type Footprint } from '../../footprint.ts'
import type { Actor, Game, Point } from '../../model.ts'
import {
  asked,
  attach,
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
  vine: 0.7,
  late: 0.7,
  root: 1.8,
  // Burning ground and lingering burns char a pod this much faster.
  char: 2,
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
    const snag = boss.thicket.thorns && offLine(p, pod, boss) <= THICKET.vine + radius(p)
    if (p.hp > 0 && p.invuln <= 0 && p.dash <= 0 && (snag || covers(shape, p, radius(p))))
      p.root = Math.max(p.root, root)
  }
  emit(game, 'bloom', boss.id, pod, 'a', { target: pod.id, r: THICKET.radius, value: boss.hp - before })
  ecs(game).destroy(pod)
}

// Pods take the open floor farthest from Thicket, so tending the garden
// means leaving the boss. They keep well inside the rim, so none stands
// under the HUD on the shared camera.
function plant(game: Game, boss: Boss<'thicket'>, count: number) {
  const spots = propSpots(game, count + 2, 4, 7.5)
  spots.sort((p, q) => Math.hypot(q.x - boss.x, q.z - boss.z) - Math.hypot(p.x - boss.x, p.z - boss.z))
  const n = Math.min(count, spots.length)
  for (let i = 0; i < n; i++) spawnProp(game, boss, 'pod', spots[i])
  return n
}

const plan: BotPlan = {}
// A bot clears the monsters this close before it tends the garden.
const GUARD = 10
// Past this ripeness every free bot answers a pod, not just the nearest.
const URGENT = 0.55
export const thicket: BossModule<'thicket'> = {
  equip(game, boss) {
    attach(game, boss, 'thicket').next = game.time
  },
  tick(game, boss, dt) {
    const t = boss.thicket
    const step = dt / asked(game, THICKET.ripen)
    let live = 0
    const pods = propsOf(game, boss)
    if (t.pods > 0 && !pods.length) stagger(game, boss, 2.6)
    for (const pod of pods) {
      pod.prop.fill = Math.min(1, pod.prop.fill + step)
      if (t.thorns && pod.prop.fill >= THICKET.late) t.thorns = 2
      if (pod.prop.fill >= 1) bloom(game, boss, pod)
      else live++
    }
    t.pods = live
    if (!live) t.thorns = 0
    if (t.thorns === 2) walk(boss, 0, 0, 0, dt)
    if (game.time < t.next) return
    t.next = game.time + asked(game, THICKET.every)
    const room = Math.min(THICKET.plant + extra(game), THICKET.cap + extra(game) - live)
    if (room <= 0) return
    if (!live) t.thorns = t.fury
    t.pods = live + plant(game, boss, room)
  },
  busy: (boss) => boss.thicket.thorns === 2,
  // Fire left where pods stand clears them however late the floor.
  ward(_game, _boss, target, hit) {
    if ((target as Actor).prop && !hit.direct && reagent(hit.spell) === 'fire') hit.power *= THICKET.char
  },
  // A bot burns the ripest pod it is closest to, and any pod close to
  // blooming, unless the boss lies open or another monster is near. It uses
  // only what a player sees: pods, their fill, the opening and who is where.
  bot(game, boss, a: Actor, own) {
    if (boss.exposed! > 0) return
    if (own && own !== boss && Math.hypot(own.x - a.x, own.z - a.z) < GUARD) return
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
    if (!best) return
    plan.target = best
    return plan
  },
}
