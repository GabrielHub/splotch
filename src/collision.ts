import { ARENA_RADIUS, MAP, broken, type Actor, type Block, type Game, type Point } from './model.ts'

export const covers = MAP.filter((b) => b.kind === 'cover')
export const walls = MAP.filter((b) => b.kind === 'wall')
export const floors = MAP.filter((b) => b.kind === 'floor')
export const radius = (actor: Actor) => 0.53 * actor.scale
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

const floorLookup = new Map(floors.map((tile) => [100 * tile.x + tile.z, tile]))
export function ground(game: Game, p: Point) {
  const tile = floorLookup.get(200 * Math.round(p.x / 2) + 2 * Math.round(p.z / 2))
  return tile && broken(game, tile) ? -tile.h : 0
}

export function wallAt(p: Point) {
  const index = Math.round((Math.atan2(p.x, p.z) * walls.length) / (2 * Math.PI))
  return walls[(index + walls.length) % walls.length]
}

// Circle versus an oriented box. The separating normal also determines the
// component of knockback transferred to breakable cover on a collision.
export function contact(p: Point, r: number, b: Block) {
  if (Math.abs(p.x - b.x) > b.w + r || Math.abs(p.z - b.z) > b.w + r) return
  const c = Math.cos(b.yaw),
    s = Math.sin(b.yaw)
  const x = (p.x - b.x) * c - (p.z - b.z) * s
  const z = (p.x - b.x) * s + (p.z - b.z) * c
  const u = x - clamp(x, -b.w / 2, b.w / 2)
  const v = z - clamp(z, -b.d / 2, b.d / 2)
  const d = Math.hypot(u, v)
  if (d >= r) return
  if (d > 0) return { x: (u * c + v * s) / d, z: (v * c - u * s) / d, depth: r - d }
  const xGap = b.w / 2 - Math.abs(x)
  const zGap = b.d / 2 - Math.abs(z)
  if (xGap < zGap) {
    const sign = x < 0 ? -1 : 1
    return { x: c * sign, z: -s * sign, depth: r + xGap }
  }
  const sign = z < 0 ? -1 : 1
  return { x: s * sign, z: c * sign, depth: r + zGap }
}

// Segment-box intersection for aim assist and bot sight lines.
export function obstacle(game: Game, from: Point, to: Point) {
  for (const b of covers) {
    if (broken(game, b)) continue
    const c = Math.cos(b.yaw),
      s = Math.sin(b.yaw)
    const x = (from.x - b.x) * c - (from.z - b.z) * s
    const z = (from.x - b.x) * s + (from.z - b.z) * c
    const u = (to.x - from.x) * c - (to.z - from.z) * s
    const v = (to.x - from.x) * s + (to.z - from.z) * c
    let start = 0,
      end = 1
    if (Math.abs(u) < 1e-6) {
      if (Math.abs(x) > b.w / 2) continue
    } else {
      start = Math.max(start, -x / u - b.w / 2 / Math.abs(u))
      end = Math.min(end, -x / u + b.w / 2 / Math.abs(u))
    }
    if (Math.abs(v) < 1e-6) {
      if (Math.abs(z) > b.d / 2) continue
    } else {
      start = Math.max(start, -z / v - b.d / 2 / Math.abs(v))
      end = Math.min(end, -z / v + b.d / 2 / Math.abs(v))
    }
    if (start <= end) return b
  }
}

export function projectileBlock(game: Game, p: Point, y: number, r: number) {
  if (Math.hypot(p.x, p.z) + r >= ARENA_RADIUS) {
    const wall = wallAt(p)
    if (y - r < wall.h && !broken(game, wall)) return wall
  }
  return covers.find((b) => y - r < b.h && !broken(game, b) && contact(p, r, b))
}
