// The page stood on its edge. A fight there still happens on the ground's own x
// and z, so every spell, shot and target works as it always does. Down is +z,
// the near side of the court, and the camera looks at the page from the front.
// The authority and a client's prediction run this same code.
import type { Combatant, Game } from '../model.ts'
import { broken } from '../model.ts'
import { isFree } from '../enemies.ts'
import { radius } from '../collision.ts'
import { layout, type Layout } from '../terrain.ts'
import { placeOf } from './tower.ts'

export const FALL = {
  gravity: 32,
  // Clears one row of ledges with a little to spare.
  jump: 16.2,
  hop: 12.5,
  fastest: 21,
  // Past any of these a body has left the page.
  bottom: 16.5,
  side: 18.5,
  top: -15,
}
// The third act of the last fight. See bosses/maker.ts.
export const ON_EDGE = 1

export function upright(game: Game) {
  if (game.phase === 'ascend') return false
  const place = placeOf(game)
  if (place === 'Loose Leaf') return true
  if (place !== 'Final Proof') return false
  for (const a of game.actors) if (a.maker && a.hp > 0) return a.maker.act === ON_EDGE
  return false
}

// Where rivals start on it, each on a ledge of their own: feet on the ledge, and
// the hole in the bottom row in between. In the order they stand around a court,
// so teammates open on the same side.
const SEATS: Record<number, readonly (readonly [x: number, z: number])[]> = {
  2: [
    [-6.6, 7.82],
    [6.6, 7.82],
  ],
  3: [
    [-6.6, 7.82],
    [0, -2.28],
    [6.6, 7.82],
  ],
  4: [
    [-6.6, 7.82],
    [-7.4, 1.22],
    [7.4, 1.22],
    [6.6, 7.82],
  ],
}
export const perch = (i: number, count: number) => {
  const [x, z] = (SEATS[count] ?? SEATS[4])[i % Math.min(4, count)] ?? [0, -2.28]
  return { x, z }
}
// Where they come back in, over the page and never over the hole in the bottom row.
export const HATCHES = [-6, -3, 3, 6].map((x) => ({ x, z: -6 }))

// Moths, and a boss with all its parts, hang in the air as they please.
export const falls = (a: Pick<Combatant, 'kind'> & { prop?: unknown }) =>
  a.kind !== 'arcwing' && !isFree(a.kind) && !a.prop

// The ledge under a body's feet, if it is standing on one.
export function ledge(game: Game, a: Combatant, map: Layout = layout(game), reach = 0) {
  const r = radius(a)
  const feet = a.z + r
  for (const b of map.covers)
    if (
      !broken(game, b) &&
      Math.abs(feet - (b.z - b.d / 2)) < 0.07 &&
      Math.abs(a.x + reach - b.x) < b.w / 2 + r * 0.4
    )
      return b
}

// Coyote time. For this long after running off a ledge a jump still counts, so a
// press that was a moment late is not a fall. The end of it lies between two steps,
// so rounding on the wire can't move it.
export const GRACE = 0.11
// Nothing about it has to be stored or sent. Gravity is steady, so how fast a body
// falls says when it left and how far it has come, and a room, a snapshot and a
// client's prediction all read the same answer from where it is.
export function slipped(game: Game, a: Combatant, map: Layout = layout(game)) {
  // Nobody knocked off gets it, and monsters look before they leap.
  if (a.kind !== 'player' || a.launch || a.vz <= 0 || a.vz > FALL.gravity * GRACE) return
  const r = radius(a)
  const left = a.z + r - (a.vz * a.vz) / (2 * FALL.gravity) - a.vz / 120
  // It counts from a ledge that tore away underfoot as well. The last meter is as
  // far as anybody runs in that time.
  for (const b of map.covers)
    if (Math.abs(left - (b.z - b.d / 2)) < 0.07 && Math.abs(a.x - b.x) < b.w / 2 + r * 0.4 + 1) return b
}

export function scramble(game: Game, a: Combatant, mx: number, mz: number, speed: number, dt: number) {
  // A body that has been hit flies. It gets no say until the stun wears off.
  if (a.launch && a.stun > 0) {
    a.vx *= Math.exp(-0.9 * dt)
    return
  }
  if (a.stun > 0 || a.root > 0) speed = 0
  if (a.slow > 0) speed *= 0.6
  const on = a.vz >= 0 ? ledge(game, a) : undefined
  const push = Math.max(-1, Math.min(1, mx))
  a.vx += (push * speed - a.vx) * (1 - Math.exp(-(on ? 16 : a.launch ? 2.5 : 7) * dt))
  if (!speed) return
  if (mz < -0.5 && (on || slipped(game, a))) a.vz = -FALL.jump
  else if (!on) return
  // Down through a ledge. The bottom row is solid.
  else if (mz > 0.6 && on.d < 1.2) a.z += 0.12
  // Nothing on this side of the screen is told about the gaps, so it looks.
  else if ((a.kind !== 'player' || (a as { bot?: boolean }).bot) && Math.abs(push) > 0.2) {
    if (!ledge(game, a, undefined, Math.sign(push) * 0.9)) a.vz = -FALL.hop
  }
}

export function drop(game: Game, a: Combatant & { prop?: unknown }, dt: number, map: Layout) {
  // Up off the ground is up the page.
  if (a.vy > 0) a.vz -= a.vy * 0.85
  a.vy = a.y = 0
  const r = radius(a)
  const feet = a.z + r
  const heavy = falls(a)
  if (heavy && a.dash <= 0) a.vz = Math.min(FALL.fastest, a.vz + FALL.gravity * dt)
  a.x += a.vx * dt
  a.z += a.vz * dt
  if (a.z < FALL.top) {
    a.z = FALL.top
    a.vz = Math.max(0, a.vz)
  }
  if (!heavy) {
    a.x = Math.max(-FALL.side + 2, Math.min(FALL.side - 2, a.x))
    a.z = Math.min(FALL.bottom - 3, a.z)
    return
  }
  if (a.vz < 0) return
  for (const b of map.covers) {
    const top = b.z - b.d / 2
    if (feet > top + 0.03 || a.z + r < top) continue
    if (broken(game, b) || Math.abs(a.x - b.x) >= b.w / 2 + r * 0.4) continue
    a.z = top - r
    a.vz = 0
    return
  }
}

export const offPage = (a: Combatant) => a.z > FALL.bottom || Math.abs(a.x) > FALL.side
