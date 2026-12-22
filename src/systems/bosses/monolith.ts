// The beetle holds its aim as the swarm pours out. Cut off the brood with
// Steam or thread the claws. Phase II closes the gap with a delayed crush.
// It has no other attack: the swarm is the fight.
import { distance, route } from '../../collision.ts'
import { ecs } from '../../ecs/world.ts'
import { enemies, horde } from '../../enemies.ts'
import { look, walk } from '../motion.ts'
import { nearest } from '../swarm.ts'
import { attach, paced, stagger, type Boss, type BossModule } from './kit.ts'
import { strikeLanes, sweep } from './lanes.ts'
import type { Actor, Combatant, Game } from '../../model.ts'

// Between volleys it shoulders toward the team to cut down their room.
function stalk(game: Game, boss: Boss<'monolith'>, target: Actor | undefined, dt: number) {
  if (!target || boss.stun > 0) return walk(game, boss, 0, 0, 0, dt)
  const next = route(game, boss, target as Combatant)
  look(boss, next.x - boss.x, next.z - boss.z)
  const near = next === target && distance(boss, target) < enemies.monolith.engage
  walk(game, boss, boss.dx, boss.dz, near ? 0 : enemies.monolith.speed * horde[game.difficulty].speed, dt)
}

export const monolith: BossModule<'monolith'> = {
  equip(game, boss) {
    if (!game.practiceBoss) attach(game, boss, 'monolith')
  },
  tick(game, boss, dt) {
    const m = boss.monolith
    const brood = boss.brood
    if (!brood) return
    if (brood.sent >= 0) {
      m.waiting = 1
      return
    }
    const target = nearest(ecs(game).team, boss)
    // A Steam counter still earns its entire opening. When it recovers,
    // the first Phase II crush can lead a volley instead of following one.
    if (m.fury && !m.crushed && !m.rake && !m.waiting && target && boss.stun <= 0) {
      look(boss, target.x - boss.x, target.z - boss.z)
      m.waiting = 1
    }
    if (m.waiting) {
      m.waiting = 0
      m.beat = 1
      m.rake = paced(game, sweep.windup)
    }
    if (!m.rake) return stalk(game, boss, target, dt)
    walk(game, boss, 0, 0, 0, dt)
    if (boss.stun > 0) return
    m.rake = Math.max(0, m.rake - dt)
    if (m.rake) return
    strikeLanes(game, boss)
    if (m.beat === 1 && m.fury) {
      m.crushed = 1
      m.beat = 2
      m.rake = paced(game, sweep.windup * 0.78)
    } else {
      m.beat = 0
      brood.next = Math.max(brood.next, game.time + paced(game, 0.85))
    }
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    const brood = boss.brood
    if (
      target !== boss ||
      !brood ||
      brood.sent < 0 ||
      !hit.direct ||
      (hit.spell !== 'xb' && hit.reaction !== 'xb')
    )
      return
    brood.sent = -1
    brood.next = game.time + brood.interval
    boss.monolith.waiting = 0
    stagger(game, boss, 2.6, hit.owner)
  },
}
