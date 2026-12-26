import { ecs } from '../ecs/world.ts'
import { distance, radius } from '../collision.ts'
import { broken, type Block, type Game, type Reagent } from '../model.ts'
import { COURTS } from './courts.ts'
import { isBossWave, placeOf } from './tower.ts'
import { layout } from '../terrain.ts'

// A stage prop is a block that holds an element. Breaking it spills that
// element, and an element that mixes sets it off. See spill in combat.ts.
//
// A court has more places for props than props. An empty place is a broken
// block, so the damage map alone says what is standing, and it already
// reaches every client, late joiners included.
export const STOCK = 5

// A blank prop can't be chipped, so its damage says which element is in it.
const FILLS = ['water', 'fire', 'spark', 'growth'] as const satisfies readonly Reagent[]
export const filled = (r: Reagent) => FILLS.indexOf(r) + 1
export function contents(game: Game, b: Block): Reagent | undefined {
  return b.blank ? FILLS[(game.damage[b.id] ?? 0) - 1] : b.holds
}

// Falling cover lands across its long side, away from the blow. The warning
// under it lasts as long as the fall.
export const FALL = 0.7
export function falling(b: Block, dx: number, dz: number) {
  const nx = Math.sin(b.yaw),
    nz = Math.cos(b.yaw)
  const side = nx * dx + nz * dz < 0 ? -1 : 1
  return { side, x: nx * side, z: nz * side }
}

// Which empty places fill up is drawn from the layout and the time, not from
// the fight's own generator, so a run's spawns don't depend on it.
function order(game: Game, b: Block, turn: number) {
  let n = Math.imul(game.layout ^ Math.imul(turn, 0x9e3779b9) ^ Math.imul(b.id, 0x85ebca6b), 0x21f0aaad)
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97)
  return (n ^ (n >>> 15)) >>> 0
}

// Stand props back up until the court has its share. A new floor starts with
// every place empty. Never set one down on somebody, or within `room` of them.
export function restock(game: Game, stock = STOCK, room = 0.3) {
  const { vessels } = layout(game)
  const bare = vessels.length > 0 && isBossWave(game.wave) && COURTS[placeOf(game)!].bare
  for (const b of vessels)
    if (bare) game.damage[b.id] = b.hp
    else game.damage[b.id] ??= b.hp
  if (bare) return
  const bodies = ecs(game).bodies
  let standing = vessels.filter((b) => !broken(game, b)).length
  // A place where one just broke waits for the next turn, or the new prop
  // looks like the old one surviving.
  const turn = game.wave * 1000 + Math.floor(game.time / REFILL)
  const places = vessels
    .filter((b) => game.damage[b.id] === b.hp)
    .toSorted((p, q) => order(game, p, turn) - order(game, q, turn))
  for (const b of vessels) if (broken(game, b)) game.damage[b.id] = b.hp
  for (const b of places) {
    if (standing >= stock) return
    if (bodies.some((a) => a.hp > 0 && distance(a, b) < b.w * 0.71 + radius(a) + room)) continue
    game.damage[b.id] = 0
    standing++
  }
}

// A busy team uses its props up in seconds, so another comes up every few
// seconds of the wave.
export const REFILL = 4
export function refill(game: Game, before: number) {
  if (game.phase !== 'playing' || Math.floor(before / REFILL) === Math.floor(game.time / REFILL)) return
  const { vessels } = layout(game)
  if (vessels.length) restock(game, Math.min(STOCK, vessels.filter((b) => !broken(game, b)).length + 1))
}
