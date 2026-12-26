// Where a sound is, for whoever is listening. Everything here only reads the match.
import type { Game, Point } from './model.ts'
import { distance, obstacle } from './collision.ts'
import { upright } from './systems/upright.ts'

// Ahead is up the screen, as an audio listener faces by default: x to the right, y up
// and z behind.
export type Bearing = { x: number; y: number; z: number }
// Closer than this a sound is on top of the listener and comes from nowhere.
const TOUCHING = 1.4
// How far into a wall a blow on its near face can lie.
const FACE = 1.2

export function nearest(game: Game, locals: ReadonlySet<string>, p: Point) {
  let best: Point | undefined
  let least = Infinity
  for (const a of game.actors) {
    if (!locals.has(a.id)) continue
    // Somebody down still listens, but only while nobody is up.
    const d = distance(a, p) + (a.hp > 0 ? 0 : 1e3)
    if (d < least) {
      least = d
      best = a
    }
  }
  return best
}

export function bearing(game: Game, ear: Point, p: Point): Bearing | undefined {
  const x = p.x - ear.x,
    z = p.z - ear.z
  if (Math.hypot(x, z) < TOUCHING) return
  // A page on its edge stands in front of the player, so down it is down.
  return upright(game) ? { x, y: -z, z: -5 } : { x, y: 0, z }
}

// Whether cover stands between a sound and everybody on this screen.
export function behind(game: Game, locals: ReadonlySet<string>, p: Point) {
  let ears = 0
  for (const a of game.actors) {
    if (!locals.has(a.id) || a.hp <= 0) continue
    ears++
    const d = distance(a, p)
    if (d < FACE * 2) return false
    // Stop short of it, or whatever breaks would be hidden by itself.
    const k = 1 - FACE / d
    if (!obstacle(game, a, { x: a.x + (p.x - a.x) * k, z: a.z + (p.z - a.z) * k })) return false
  }
  return ears > 0
}
