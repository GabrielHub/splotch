// A committed lane is described by its start, bearing and length. Both the
// floor warning and the hit test use this construction.
import { radius } from '../../collision.ts'
import { emit, hurt } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import { horde } from '../../enemies.ts'
import { grade } from '../tower.ts'
import type { Actor, Game, Point } from '../../model.ts'

export function offLine(p: Point, a: Point, b: Point) {
  const ex = b.x - a.x,
    ez = b.z - a.z
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)))
  return Math.hypot(p.x - a.x - ex * t, p.z - a.z - ez * t)
}
export const sweep = { width: 1.05, length: 17, windup: 1.35 }
const flanks = [-1, 1],
  middle = [0]
export function lanes(boss: Actor, draw: (a: Point, b: Point, width: number) => void) {
  const { dx, dz } = boss
  const { length, width } = sweep
  for (const side of boss.monolith?.beat === 2 ? middle : flanks) {
    const a = { x: boss.x + dz * side * 2.85, z: boss.z - dx * side * 2.85 }
    draw(a, { x: a.x + length * dx, z: a.z + length * dz }, width)
  }
}
export function strikeLanes(game: Game, boss: Actor) {
  const power = 18 * (1 + 0.035 * (grade(game.wave) - 1)) * horde[game.difficulty].damage
  const hit = new Set<string>()
  lanes(boss, (start, end, width) => {
    const r = Math.hypot(end.x - start.x, end.z - start.z)
    const dx = (end.x - start.x) / r,
      dz = (end.z - start.z) / r
    emit(game, 'rake', boss.id, start, 'ink', { r, dx, dz, y: boss.y, heavy: true })
    for (const p of ecs(game).team) {
      if (p.hp <= 0 || p.invuln > 0 || p.dash > 0 || hit.has(p.id)) continue
      if (offLine(p, start, end) > width + radius(p)) continue
      hit.add(p.id)
      hurt(game, boss.id, p, power, 'ink', dx, dz)
    }
  })
}
