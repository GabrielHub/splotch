import { ecs } from '../ecs/world.ts'
import { distance, radius } from '../collision.ts'
import { broken, type Block, type Game } from '../model.ts'
import { layout } from '../terrain.ts'

// A stage prop is a block that holds an element. Breaking it spills that
// element, and an element that mixes sets it off. See spill in combat.ts.
//
// A court has more places for props than props. An empty place is a broken
// block, so the damage map alone says what is standing, and it already
// reaches every client, late joiners included.
export const STOCK = 5

// Falling cover lands across its long side, away from the blow. The warning
// under it lasts as long as the fall.
export const FALL = 0.7
export function falling(b: Block, dx: number, dz: number) {
  const nx = Math.sin(b.yaw),
    nz = Math.cos(b.yaw)
  const side = nx * dx + nz * dz < 0 ? -1 : 1
  return { side, x: nx * side, z: nz * side }
}

// Which empty places fill up is drawn from the layout and the wave, not from
// the fight's own generator, so a run's spawns don't depend on it.
function order(game: Game, b: Block) {
  let n = Math.imul(game.layout ^ Math.imul(game.wave, 0x9e3779b9) ^ Math.imul(b.id, 0x85ebca6b), 0x21f0aaad)
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97)
  return (n ^ (n >>> 15)) >>> 0
}

// Stand props back up until the court has its share. A new floor starts with
// every place empty. Never set one down on somebody.
export function restock(game: Game) {
  const { vessels } = layout(game)
  for (const b of vessels) game.damage[b.id] ??= b.hp
  const bodies = ecs(game).bodies
  let standing = vessels.filter((b) => !broken(game, b)).length
  for (const b of vessels.toSorted((p, q) => order(game, p) - order(game, q))) {
    if (standing >= STOCK) return
    if (!broken(game, b)) continue
    if (bodies.some((a) => a.hp > 0 && distance(a, b) < b.w * 0.71 + radius(a) + 0.3)) continue
    game.damage[b.id] = 0
    standing++
  }
}
