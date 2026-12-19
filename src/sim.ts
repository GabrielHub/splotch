import { ecs } from './ecs/world.ts'
import type { Game, Input } from './model.ts'
import { projectiles } from './combat.ts'
import { reinforcements, objectives } from './systems/match.ts'
import { statuses } from './systems/status.ts'
import { playerActions, enemyActions } from './systems/decisions.ts'
import { broods, swarmActions } from './systems/swarm.ts'
import { bosses, orphans } from './systems/bosses/index.ts'
import { movement } from './systems/motion.ts'
export { predictMotion } from './systems/motion.ts'
export { actor, createGame, createBossPractice } from './systems/match.ts'

// Phase order is shared by local play, the tutorial, and every room.
// Damage resolves immediately. A slain caster cannot start another rank.
// Boss gimmicks run beside the brood, before ordinary decisions.
// New bodies join movement this tick, expired spells leave before scoring.
function tick(game: Game, inputs: Record<string, Input>, dt: number, first: boolean) {
  const world = ecs(game)
  world.splats.clear()
  const previousTime = game.time
  game.time += dt
  reinforcements(game, dt)
  statuses(game, dt)
  playerActions(game, inputs, dt, first)
  broods(game, dt)
  bosses(game, dt)
  enemyActions(game, dt)
  swarmActions(game, dt, previousTime)
  movement(game, dt)
  projectiles(game, dt)
  const swarm = world.swarm
  for (let i = 0; i < swarm.length; i++) {
    const a = swarm[i]
    if (a.hp <= 0) world.destroy(a)
  }
  orphans(game)
  world.flush()
  objectives(game, dt)
}

// Server and local play use identical integration. Preserve all events across
// substeps, but consume discrete presses just once per input sample.
export function step(game: Game, inputs: Record<string, Input>, dt: number) {
  game.events = []
  if (!Number.isFinite(dt) || dt <= 0) return
  const n = Math.ceil(dt * 60)
  for (let i = 0; i < n && game.phase !== 'over'; i++) tick(game, inputs, dt / n, i === 0)
}
