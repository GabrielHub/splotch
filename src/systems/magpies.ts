// Magpies go for loose coins. One with its claws full keeps away from the team
// and comes back to peck now and then. Felled, it gives back all it took.
import { distance, route } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { enemies } from '../enemies.ts'
import type { Actor, Combatant, Game } from '../model.ts'
import { clampTarget, layout } from '../terrain.ts'
import { collect, lean, nearestCoin } from './coins.ts'
import { look, walk } from './motion.ts'
import { nearest } from './swarm.ts'

const goal = { x: 0, z: 0 }
// Whether this magpie spent the tick on coins. `range` counts what it holds,
// because every screen has to show that it is worth chasing.
export function forage(game: Game, a: Actor, speed: number, dt: number) {
  const { hold, nerve, peck } = enemies.magpie.thief
  if (a.windup > 0 || !lean(game)) return false
  const held = (a.range ??= 0)
  const map = layout(game)
  const coin = held < hold ? nearestCoin(game, a, 20) : undefined
  if (coin) {
    if (distance(a, coin) < 0.9) {
      collect(game, coin, a)
      a.range = held + 1
      a.cooldown = Math.max(a.cooldown, 0.4)
      walk(game, a, 0, 0, 0, dt)
      return true
    }
    const next = route(game, a, coin as unknown as Combatant, map)
    look(a, next.x - a.x, next.z - a.z)
    walk(game, a, a.dx, a.dz, speed, dt)
    return true
  }
  // Out of step with the others, so a flock never turns on the team at once.
  if (!held || (game.time + Number(a.id.slice(4)) * 1.7) % peck.every < peck.seconds) return false
  const foe = nearest(ecs(game).team, a)
  if (!foe) return false
  const d = distance(a, foe)
  if (d > nerve) {
    walk(game, a, 0, 0, 0, dt)
    look(a, foe.x - a.x, foe.z - a.z)
    return true
  }
  // Away and round, so it slides along the rim instead of stopping at it.
  const ux = (a.x - foe.x) / (d || 1),
    uz = (a.z - foe.z) / (d || 1)
  const side = a.x * uz - a.z * ux > 0 ? -1 : 1
  goal.x = a.x + (ux + uz * side * 0.6) * 4
  goal.z = a.z + (uz - ux * side * 0.6) * 4
  const next = route(game, a, clampTarget(game, goal) as Combatant, map)
  look(a, next.x - a.x, next.z - a.z)
  walk(game, a, a.dx, a.dz, speed, dt)
  return true
}
