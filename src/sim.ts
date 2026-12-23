import { ecs } from './ecs/world.ts'
import { PVP_TIME, type Game, type Input } from './model.ts'
import { blasts, projectiles, emit, fracture } from './combat.ts'
import { isBoss } from './enemies.ts'
import { refill } from './systems/props.ts'
import { layout } from './terrain.ts'
import { isBossWave, TOUCHDOWN } from './systems/tower.ts'
import { reinforcements, objectives, spills } from './systems/match.ts'
import { statuses } from './systems/status.ts'
import { playerActions, enemyActions } from './systems/decisions.ts'
import { broods, swarmActions } from './systems/swarm.ts'
import { bosses, orphans } from './systems/bosses/index.ts'
import { climates } from './systems/climate.ts'
import { drifts, overture, plunges } from './systems/drift.ts'
import { movement } from './systems/motion.ts'
export { predictMotion } from './systems/motion.ts'
export { actor, createGame, createBossPractice, standoff } from './systems/match.ts'

// Phase order is shared by local play, the tutorial, and every room.
// Damage resolves immediately. A slain caster cannot start another rank.
// Boss gimmicks run beside the brood, before ordinary decisions.
// New bodies join movement this tick, expired spells leave before scoring.
function tick(game: Game, inputs: Record<string, Input>, dt: number, first: boolean) {
  // Only the introduction counts down. Absolute attack deadlines, spawn
  // times, status durations and the room's prediction clock all stand still.
  if (game.phase === 'intro') {
    const before = game.timer
    game.timer -= dt
    overture(game, dt)
    if (before > TOUCHDOWN && game.timer <= TOUCHDOWN && isBossWave(game.wave)) {
      const boss = ecs(game).monsters.find((a) => isBoss(a.kind))
      // Hush makes no noise, and the Maker never sets foot on the court.
      if (boss && boss.kind !== 'hush' && boss.kind !== 'maker') {
        emit(game, 'impact', boss.id, boss, 'ink', { heavy: true, r: 3.5, y: boss.y, charge: 1 })
        for (const tile of layout(game).floors) {
          const dx = tile.x - boss.x,
            dz = tile.z - boss.z
          if (tile.gate === undefined && Math.abs(Math.abs(dx) - 2.5) < 1.1 && Math.abs(dz) < 1.1)
            fracture(game, tile, boss.id, 'ink', tile.hp, Math.sign(dx), 0)
        }
      }
    }
    if (game.timer <= 1e-9) {
      game.phase = 'playing'
      game.timer = game.mode === 'pvp' ? PVP_TIME : 0
    }
    return
  }
  const world = ecs(game)
  world.splats.clear()
  const previousTime = game.time
  game.time += dt
  if (reinforcements(game, dt)) return
  refill(game, previousTime)
  statuses(game, dt)
  // During a draft the team stands still. Its presses are votes.
  playerActions(game, game.phase === 'draft' ? {} : inputs, dt, first)
  broods(game, dt)
  bosses(game, dt)
  enemyActions(game, dt)
  swarmActions(game, dt, previousTime)
  climates(game, dt)
  drifts(game, dt)
  movement(game, dt)
  plunges(game)
  // A body thrown into a prop, or a swarm gnawing at one, sets it off here.
  blasts()
  projectiles(game, dt)
  const swarm = world.swarm
  for (let i = 0; i < swarm.length; i++) {
    const a = swarm[i]
    if (a.hp <= 0) world.destroy(a)
  }
  spills(game)
  orphans(game)
  world.flush()
  objectives(game, dt, inputs)
}

// Server and local play use identical integration. Preserve all events across
// substeps, but consume discrete presses just once per input sample.
export function step(game: Game, inputs: Record<string, Input>, dt: number) {
  game.events = []
  if (!Number.isFinite(dt) || dt <= 0) return
  const n = Math.ceil(dt * 60)
  for (let i = 0; i < n && game.phase !== 'over'; i++) tick(game, inputs, dt / n, i === 0)
}
