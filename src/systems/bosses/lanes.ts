// A committed lane is described by its start, bearing and length. Both the
// floor warning and the hit test use this construction.
import { radius } from '../../collision.ts'
import { emit, hurt } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import { horde } from '../../enemies.ts'
import type { Actor, Game, Point } from '../../model.ts'

export function offLine(p: Point, a: Point, b: Point) {
  const ex = b.x - a.x,
    ez = b.z - a.z
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)))
  return Math.hypot(p.x - a.x - ex * t, p.z - a.z - ez * t)
}
export const sweep = { width: 1.05, length: 17, windup: 1.35 }
export const jet = { width: 0.84, length: 18, windup: 1.55 }
const flanks = [-1, 1],
  middle = [0],
  fork = [-1, 0, 1]
export function lanes(boss: Actor, draw: (a: Point, b: Point, width: number) => void) {
  const fire = boss.kind === 'kiln'
  const { dx, dz } = boss
  const { length, width } = fire ? jet : sweep
  for (const side of fire ? fork : boss.monolith?.beat === 2 ? middle : flanks) {
    const offset = fire ? 0 : side * 2.85
    const a = { x: boss.x + dz * offset, z: boss.z - dx * offset }
    const angle = fire ? side * 0.51 : 0
    const x = dx * Math.cos(angle) + dz * Math.sin(angle)
    const z = dz * Math.cos(angle) - dx * Math.sin(angle)
    draw(a, { x: a.x + length * x, z: a.z + length * z }, width)
  }
}
export function strikeLanes(game: Game, boss: Actor) {
  const fire = boss.kind === 'kiln'
  const spell = fire ? 'b' : 'ink'
  const power = (fire ? 14 : 18) * (1 + 0.035 * (game.wave - 1)) * horde[game.difficulty].damage
  const hit = new Set<string>()
  lanes(boss, (start, end, width) => {
    const r = Math.hypot(end.x - start.x, end.z - start.z)
    const dx = (end.x - start.x) / r,
      dz = (end.z - start.z) / r
    emit(game, fire ? 'vent' : 'rake', boss.id, start, spell, { r, dx, dz, y: boss.y, heavy: true })
    for (const p of ecs(game).team) {
      if (
        p.hp <= 0 ||
        p.invuln > 0 ||
        p.dash > 0 ||
        hit.has(p.id) ||
        offLine(p, start, end) > width + radius(p)
      )
        continue
      hit.add(p.id)
      hurt(game, boss.id, p, power, spell, dx, dz)
      if (fire && p.hp > 0) {
        p.burn = Math.max(p.burn, 1.25)
        p.burnBy = boss.id
      }
    }
  })
}
