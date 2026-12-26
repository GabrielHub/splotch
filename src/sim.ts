import { ecs } from './ecs/world.ts'
import { broken, PVP_TIME, type Actor, type Game, type Input } from './model.ts'
import { blasts, projectiles, emit, fracture } from './combat.ts'
import { isBoss, type BossKind } from './enemies.ts'
import { hasContactMeta } from './collision.ts'
import { layers } from './systems/layers.ts'
import { contents, refill } from './systems/props.ts'
import { activeIn, layout } from './terrain.ts'
import { burn } from './systems/lamps.ts'
import { isBossWave, TOUCHDOWN } from './systems/tower.ts'
import { reinforcements, objectives, spills } from './systems/match.ts'
import { hold } from './systems/hitStop.ts'
import { statuses } from './systems/status.ts'
import { playerActions, enemyActions } from './systems/decisions.ts'
import { broods, swarmActions } from './systems/swarm.ts'
import { bosses, orphans } from './systems/bosses/index.ts'
import { revivals } from './systems/revive.ts'
import { climates } from './systems/climate.ts'
import { crown } from './systems/crown.ts'
import { boons } from './systems/boons.ts'
import { drifts, overture, plunges } from './systems/drift.ts'
import { movement } from './systems/motion.ts'
export { predictMotion } from './systems/motion.ts'
export { actor, createGame, createBossPractice, standoff } from './systems/match.ts'

// When each boss first puts its weight on the court, as seconds left of the
// introduction. The cover it lands on doesn't survive it.
const CRUSH: Partial<Record<BossKind, number>> = {
  monolith: TOUCHDOWN,
  undertow: TOUCHDOWN + 0.3,
  thicket: 3.7,
  kingpin: TOUCHDOWN,
  hellbox: 3.85,
  bellows: TOUCHDOWN,
  verdict: TOUCHDOWN,
}
const BREADTH = 3.8
const SPREAD: Partial<Record<BossKind, number>> = { monolith: 4.7, hellbox: 5.4 }
function crush(game: Game, boss: Actor) {
  const { blocks, structMeta } = layout(game)
  for (const m of structMeta) {
    const b = m.block
    if (b.kind !== 'cover' || broken(game, b) || !activeIn(game, blocks, b)) continue
    if (!hasContactMeta(boss, SPREAD[boss.kind as BossKind] ?? BREADTH, m)) continue
    // What it held is crushed with it, so nothing spills on the party.
    game.damage[b.id] = contents(game, b) ? b.hp + 1 : b.hp
    const dx = b.x - boss.x,
      dz = b.z - boss.z,
      d = Math.hypot(dx, dz) || 1
    emit(game, 'break', boss.id, b, 'ink', { block: b.id, dx: dx / d, dz: dz / d, r: b.w * 0.5, y: b.h / 2 })
  }
}

// Phase order is shared by local play, the tutorial, and every room.
// Damage resolves immediately. A slain caster cannot start another rank.
// Boss gimmicks run beside the brood, before ordinary decisions.
// New bodies join movement this tick, expired spells leave before scoring.
function tick(game: Game, inputs: Record<string, Input>, dt: number, first: boolean) {
  if (game.hitStop) {
    hold(game, game.hitStop, inputs, dt, first)
    // Let the winning knockout finish before announcing the result.
    if (!game.hitStop && game.mode === 'pvp') objectives(game, 0)
    return
  }
  // Only the introduction counts down. Absolute attack deadlines, spawn
  // times, status durations and the room's prediction clock all stand still.
  if (game.phase === 'intro') {
    const before = game.timer
    game.timer -= dt
    overture(game, dt)
    if (isBossWave(game.wave)) {
      const boss = ecs(game).monsters.find((a) => isBoss(a.kind))
      const at = boss && CRUSH[boss.kind as BossKind]
      if (boss && at !== undefined && game.timer <= at) crush(game, boss)
    }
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
  layers(game)
  burn(game, previousTime)
  statuses(game, dt)
  playerActions(game, inputs, dt, first)
  revivals(game, inputs, dt)
  boons(game, dt)
  broods(game, dt)
  bosses(game, dt)
  enemyActions(game, dt)
  swarmActions(game, dt, previousTime)
  climates(game, dt)
  crown(game, dt, previousTime)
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
  objectives(game, dt)
  // A boss exit or transition owns the camera.
  if (game.phase !== 'playing' || (game.mode === 'horde' && game.timer > 0)) game.hitStop = undefined
}

// Server and local play use identical integration. Preserve all events across
// substeps, but consume discrete presses just once per input sample.
export function step(game: Game, inputs: Record<string, Input>, dt: number) {
  game.events = []
  if (!Number.isFinite(dt) || dt <= 0) return
  const n = Math.ceil(dt * 60)
  for (let i = 0; i < n && game.phase !== 'over'; i++) tick(game, inputs, dt / n, i === 0)
}
