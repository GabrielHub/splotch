import { broken, type Combatant, type Block, type Game, type Point } from './model.ts'
import { CARDINAL, active, cell, clampTarget, key, layout, tileAt, type Layout } from './terrain.ts'
export const radius = (actor: Pick<Combatant, 'scale'>) => 0.53 * actor.scale
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export const CRATER = 1.2
export function subsidence(game: Game, b: Block) {
  return ((game.damage[b.id] ?? 0) / b.hp) ** 2
}

// The shader samples the same bilinear height field as movement and shots.
export function ground(game: Game, p: Point) {
  const x = Math.floor(p.x / 2) * 2,
    z = Math.floor(p.z / 2) * 2
  const u = (p.x - x) / 2,
    v = (p.z - z) / 2
  const tiles = layout(game).tiles
  function depth(x: number, z: number) {
    const tile = tiles.get(key(x, z))
    return tile ? subsidence(game, tile) : 0
  }
  return (
    -CRATER *
    ((1 - v) * ((1 - u) * depth(x, z) + u * depth(x + 2, z)) +
      v * ((1 - u) * depth(x, z + 2) + u * depth(x + 2, z + 2)))
  )
}

// A continuous lip slides fighters along each exposed edge, including inside
// corners at bridge mouths. A raised lift removes its old lip immediately.
export function confine(game: Game, a: Combatant) {
  // The central seven metres in every direction are surrounded by
  // walkable slabs for every seed, even with the widest body.
  if (Math.abs(a.x) < 7 && Math.abs(a.z) < 7) return
  if (!tileAt(game, a)) Object.assign(a, clampTarget(game, a))
  const r = radius(a)
  const x = Math.round(a.x / 2) * 2,
    z = Math.round(a.z / 2) * 2
  for (let i = -2; i <= 2; i += 2)
    for (let j = -2; j <= 2; j += 2) {
      if (!i && !j) continue
      const u = a.x - clamp(a.x, x + i - 1, x + i + 1),
        v = a.z - clamp(a.z, z + j - 1, z + j + 1)
      if (u * u + v * v >= r * r) continue
      const b = layout(game).tiles.get(key(x + i, z + j))
      if (b && active(game, b)) continue
      const d = Math.hypot(u, v)
      const nx = d ? u / d : -i / 2,
        nz = d ? v / d : -j / 2
      a.x += nx * (r - d)
      a.z += nz * (r - d)
      const impulse = Math.min(0, nx * a.vx + nz * a.vz)
      a.vx -= nx * impulse
      a.vz -= nz * impulse
    }
}

// Pursuers can see through air between the arms. Route them inside the
// footprint when the straight path would run into the lip. One reverse flood
// serves the whole horde until its target crosses a tile or a lift moves.
const paths = new WeakMap<Game, Map<number, Map<Block, Block>>>()
export function route(game: Game, a: Combatant, target: Combatant): Point {
  if (Math.max(Math.abs(a.x), Math.abs(a.z), Math.abs(target.x), Math.abs(target.z)) < 8) return target
  const start = tileAt(game, a),
    goal = tileAt(game, target)
  if (!start || !goal || start === goal) return target
  const steps = Math.ceil(distance(a, target))
  const r = radius(a) * 0.9,
    dx = (target.x - a.x) / steps,
    dz = (target.z - a.z) / steps
  let straight = true
  for (let i = 1; i < steps; i++) {
    const x = a.x + i * dx,
      z = a.z + i * dz
    if (
      !tileAt(game, { x: x - r, z: z - r }) ||
      !tileAt(game, { x: x + r, z: z + r }) ||
      !tileAt(game, { x: x + r, z: z - r }) ||
      !tileAt(game, { x: x - r, z: z + r })
    ) {
      straight = false
      break
    }
  }
  if (straight) return target
  const { tiles, walls } = layout(game)
  const id = goal.id * 16 + walls.reduce((bits, b) => bits * 2 + Number(broken(game, b)), 0)
  let cache = paths.get(game)
  if (!cache) paths.set(game, (cache = new Map()))
  let next = cache.get(id)
  if (!next) {
    if (cache.size >= 12) cache.clear()
    next = new Map([[goal, goal]])
    cache.set(id, next)
    const queue = [goal]
    for (const current of queue) {
      for (const [x, z] of CARDINAL) {
        const b = tiles.get(key(current.x + 2 * x, current.z + 2 * z))
        if (b && active(game, b) && !next.has(b)) {
          next.set(b, current)
          queue.push(b)
        }
      }
    }
  }
  return next.get(start) ?? target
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

// Cache broad-phase candidates per two-metre tile. A point in the tile
// can be sqrt(2) from its center and the largest body has radius < 1.
// Active/broken tests stay live when a gate moves or cover falls.
const candidates = new WeakMap<Layout, Map<number, Block[]>>()
export function nearby(game: Game, p: Point) {
  const map = layout(game)
  let cells = candidates.get(map)
  if (!cells) candidates.set(map, (cells = new Map()))
  const id = cell(p)
  let blocks = cells.get(id)
  if (!blocks) {
    const center = { x: 2 * Math.round(p.x / 2), z: 2 * Math.round(p.z / 2) }
    blocks = map.structures.filter((b) => contact(center, Math.SQRT2 + 1, b))
    cells.set(id, blocks)
  }
  return blocks
}

// Segment-box intersection for aim assist and bot sight lines.
export function obstacle(game: Game, from: Point, to: Point) {
  for (const b of layout(game).structures) {
    if (!active(game, b) || broken(game, b)) continue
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
  return layout(game).structures.find(
    (b) => y - r < b.h && active(game, b) && !broken(game, b) && contact(p, r, b),
  )
}
