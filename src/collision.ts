import { type Actor, type Combatant, type Block, type Game, type Point } from './model.ts'
import {
  CARDINAL,
  GRID_CELLS,
  GRID_HALF,
  GRID_SIZE,
  activeIn,
  clampTarget,
  homeX,
  homeZ,
  layout,
  tileAtXY,
  type Layout,
  type StructMeta,
} from './terrain.ts'
import { pageAt, pageOver, type Pages } from './pages.ts'
export const radius = (actor: Pick<Combatant, 'scale'>) => 0.53 * actor.scale
export function distance(a: Point, b: Point) {
  const dx = a.x - b.x,
    dz = a.z - b.z
  return Math.sqrt(dx * dx + dz * dz)
}
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export const CRATER = 1.2
// How far a stone has sunk, as a share of the deepest crater. It is less than
// nothing for one that stands above the court.
function sunk(b: Block, damage = 0) {
  const ratio = damage / b.hp
  return b.rise ? ratio * ratio - b.rise / CRATER : ratio * ratio
}
export const subsidence = (game: Game, b: Block) => sunk(b, game.damage[b.id])

export type SubsidenceCache = {
  grid: Float64Array
  map: Layout
  damage: Record<number, number>
  // Whether any of the ground is off the level.
  uneven: boolean
}
const subsidenceCaches = new WeakMap<Game, SubsidenceCache>()

export function syncSubsidence(game: Game, map = layout(game)): SubsidenceCache {
  const damage = game.damage
  let cache = subsidenceCaches.get(game)
  if (cache && cache.map === map && cache.damage === damage) return cache
  const grid = new Float64Array(GRID_CELLS)
  const floors = map.floors
  let uneven = false
  for (let i = 0; i < floors.length; i++) {
    const b = floors[i]
    const dmg = damage[b.id]
    if (dmg > 0 || b.rise) {
      grid[((homeX(b) >> 1) + GRID_HALF) * GRID_SIZE + ((homeZ(b) >> 1) + GRID_HALF)] = sunk(b, dmg)
      uneven = true
    }
  }
  cache = { grid, map, damage, uneven }
  subsidenceCaches.set(game, cache)
  return cache
}

export function noteSubsidence(game: Game, b: Block) {
  if (b.kind !== 'floor') return
  const cache = subsidenceCaches.get(game)
  if (!cache || cache.damage !== game.damage) return
  const dmg = game.damage[b.id] ?? 0
  cache.grid[((homeX(b) >> 1) + GRID_HALF) * GRID_SIZE + ((homeZ(b) >> 1) + GRID_HALF)] = sunk(b, dmg)
  if (dmg > 0) cache.uneven = true
}

function groundFromGridEdge(grid: Float64Array, ix: number, iz: number, u: number, v: number) {
  let d00 = 0,
    d10 = 0,
    d01 = 0,
    d11 = 0
  if (ix >= 0 && ix < GRID_SIZE) {
    if (iz >= 0 && iz < GRID_SIZE) d00 = grid[ix * GRID_SIZE + iz]
    if (iz + 1 >= 0 && iz + 1 < GRID_SIZE) d01 = grid[ix * GRID_SIZE + iz + 1]
  }
  if (ix + 1 >= 0 && ix + 1 < GRID_SIZE) {
    if (iz >= 0 && iz < GRID_SIZE) d10 = grid[(ix + 1) * GRID_SIZE + iz]
    if (iz + 1 >= 0 && iz + 1 < GRID_SIZE) d11 = grid[(ix + 1) * GRID_SIZE + iz + 1]
  }
  if (!(d00 || d01 || d10 || d11)) return 0
  return -CRATER * ((1 - v) * ((1 - u) * d00 + u * d10) + v * ((1 - u) * d01 + u * d11))
}

export function groundFromGrid(sub: SubsidenceCache, x: number, z: number) {
  if (!sub.uneven) return 0
  const { pages } = sub.map
  if (pages && !pages.whole) {
    const k = pageOver(pages, x, z) * 2
    if (k < 0) return 0
    x -= pages.off[k]
    z -= pages.off[k + 1]
  }
  const hx = x * 0.5,
    hz = z * 0.5
  const gx = Math.floor(hx)
  const gz = Math.floor(hz)
  const ix = gx + GRID_HALF
  const iz = gz + GRID_HALF
  const grid = sub.grid
  if (ix >= 0 && ix < GRID_SIZE - 1 && iz >= 0 && iz < GRID_SIZE - 1) {
    const base = ix * GRID_SIZE + iz
    const d00 = grid[base]
    const d01 = grid[base + 1]
    const d10 = grid[base + GRID_SIZE]
    const d11 = grid[base + GRID_SIZE + 1]
    if (!(d00 || d01 || d10 || d11)) return 0
    const u = hx - gx
    const v = hz - gz
    return -CRATER * ((1 - v) * ((1 - u) * d00 + u * d10) + v * ((1 - u) * d01 + u * d11))
  }
  return groundFromGridEdge(grid, ix, iz, hx - gx, hz - gz)
}

function tileSubsidence(
  damage: Record<number, number>,
  grid: readonly (Block | undefined)[],
  ix: number,
  iz: number,
) {
  if (ix < 0 || ix >= GRID_SIZE || iz < 0 || iz >= GRID_SIZE) return 0
  const b = grid[ix * GRID_SIZE + iz]
  if (!b) return 0
  return damage[b.id] || b.rise ? sunk(b, damage[b.id]) : 0
}

// The shader samples the same bilinear height field as movement and shots.
export function ground(game: Game, p: Point) {
  const damage = game.damage
  const { tileGrid: grid, pages } = layout(game)
  let hx = p.x * 0.5,
    hz = p.z * 0.5
  if (pages && !pages.whole) {
    const k = pageOver(pages, p.x, p.z) * 2
    if (k < 0) return 0
    hx -= pages.off[k] * 0.5
    hz -= pages.off[k + 1] * 0.5
  }
  const gx = Math.floor(hx)
  const gz = Math.floor(hz)
  const ix = gx + GRID_HALF
  const iz = gz + GRID_HALF
  const d00 = tileSubsidence(damage, grid, ix, iz)
  const d10 = tileSubsidence(damage, grid, ix + 1, iz)
  const d01 = tileSubsidence(damage, grid, ix, iz + 1)
  const d11 = tileSubsidence(damage, grid, ix + 1, iz + 1)
  if (!(d00 || d10 || d01 || d11)) return 0
  const u = hx - gx
  const v = hz - gz
  return -CRATER * ((1 - v) * ((1 - u) * d00 + u * d10) + v * ((1 - u) * d01 + u * d11))
}

// A continuous lip slides fighters along each exposed edge, including inside
// corners at bridge mouths. A raised lift removes its old lip immediately.
export function confine(game: Game, a: Combatant, map = layout(game), sure = true) {
  const { pages } = map
  if (pages && !pages.whole) return confinePage(game, a, map, pages, sure)
  // The central seven metres in every direction are surrounded by
  // walkable slabs for every seed, even with the widest body.
  if (Math.abs(a.x) < 7 && Math.abs(a.z) < 7) return
  if (!tileAtXY(game, map, a.x, a.z)) Object.assign(a, clampTarget(game, a))
  const r = radius(a)
  const r2 = r * r
  const gx = Math.round(a.x * 0.5)
  const gz = Math.round(a.z * 0.5)
  const x = gx * 2,
    z = gz * 2
  const grid = map.tileGrid
  const blocks = map.blocks
  for (let di = -1; di <= 1; di++)
    for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue
      const cx = x + di * 2,
        cz = z + dj * 2
      const u = a.x - clamp(a.x, cx - 1, cx + 1),
        v = a.z - clamp(a.z, cz - 1, cz + 1)
      const d2 = u * u + v * v
      if (d2 >= r2) continue
      const ix = gx + di + GRID_HALF,
        iz = gz + dj + GRID_HALF
      const b = ix >= 0 && ix < GRID_SIZE && iz >= 0 && iz < GRID_SIZE ? grid[ix * GRID_SIZE + iz] : undefined
      if (b && (b.gate === undefined || activeIn(game, blocks, b))) continue
      const d = Math.sqrt(d2)
      const nx = d ? u / d : -di,
        nz = d ? v / d : -dj
      a.x += nx * (r - d)
      a.z += nz * (r - d)
      const impulse = Math.min(0, nx * a.vx + nz * a.vz)
      a.vx -= nx * impulse
      a.vz -= nz * impulse
    }
}

// The same lip around the outside of parted pages. The cut edges between them
// have none. Only the `sure` of foot, who are not thrown or dodging, stop there.
function confinePage(game: Game, a: Combatant, map: Layout, pages: Pages, sure: boolean) {
  let page = pageOver(pages, a.x, a.z)
  if (page < 0 || !tileAtXY(game, map, a.x, a.z)) {
    if (page < 0 && !sure) return
    Object.assign(a, clampTarget(game, a))
    page = pageOver(pages, a.x, a.z)
  }
  const ox = pages.off[page * 2],
    oz = pages.off[page * 2 + 1]
  const r = radius(a)
  const gx = Math.round((a.x - ox) * 0.5),
    gz = Math.round((a.z - oz) * 0.5)
  for (let di = -1; di <= 1; di++)
    for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue
      const i = gx + di,
        j = gz + dj
      const b = map.tileGrid[(i + GRID_HALF) * GRID_SIZE + j + GRID_HALF]
      const across = pageAt(pages, 2 * i, 2 * j) !== page
      if (across ? !sure : b) continue
      const cx = 2 * i + ox,
        cz = 2 * j + oz
      const u = a.x - clamp(a.x, cx - 1, cx + 1),
        v = a.z - clamp(a.z, cz - 1, cz + 1)
      const d2 = u * u + v * v
      if (d2 >= r * r) continue
      const d = Math.sqrt(d2)
      const nx = d ? u / d : -di,
        nz = d ? v / d : -dj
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
const paths = new WeakMap<Layout, Map<number, (Block | undefined)[]>>()
export function route(game: Game, a: Combatant, target: Combatant, map = layout(game)): Point {
  const { pages } = map
  // Each page is open ground. Across a gap, make for the edge that faces it.
  if (pages && !pages.whole) {
    const own = pageOver(pages, a.x, a.z)
    if (own < 0 || own === pageOver(pages, target.x, target.z)) return target
    // Whoever throws things has no need to cross.
    if ((a as Partial<Actor>).role !== 'warrior' && distance(a, target) < 11) return target
    const x = pages.x + pages.off[own * 2],
      z = pages.z + pages.off[own * 2 + 1]
    return {
      x: own & 1 ? Math.max(x + 0.7, target.x) : Math.min(x - 0.7, target.x),
      z: own & 2 ? Math.max(z + 0.7, target.z) : Math.min(z - 0.7, target.z),
    }
  }
  if (Math.max(Math.abs(a.x), Math.abs(a.z), Math.abs(target.x), Math.abs(target.z)) < 8) return target
  const start = tileAtXY(game, map, a.x, a.z),
    goal = tileAtXY(game, map, target.x, target.z)
  if (!start || !goal || start === goal) return target
  const steps = Math.ceil(distance(a, target))
  const r = radius(a) * 0.9,
    dx = (target.x - a.x) / steps,
    dz = (target.z - a.z) / steps
  const { tileGrid, blocks } = map
  let straight = true
  for (let i = 1; i < steps; i++) {
    const x = a.x + i * dx,
      z = a.z + i * dz
    if (Math.abs(x) < 7 && Math.abs(z) < 7) continue
    const gx0 = Math.round((x - r) * 0.5) + GRID_HALF
    const gx1 = Math.round((x + r) * 0.5) + GRID_HALF
    const gz0 = Math.round((z - r) * 0.5) + GRID_HALF
    const gz1 = Math.round((z + r) * 0.5) + GRID_HALF
    if (gx0 < 0 || gx1 >= GRID_SIZE || gz0 < 0 || gz1 >= GRID_SIZE) {
      straight = false
      break
    }
    const b00 = tileGrid[gx0 * GRID_SIZE + gz0]
    if (!b00 || (b00.gate !== undefined && !activeIn(game, blocks, b00))) {
      straight = false
      break
    }
    if (gx1 !== gx0) {
      const b10 = tileGrid[gx1 * GRID_SIZE + gz0]
      if (!b10 || (b10.gate !== undefined && !activeIn(game, blocks, b10))) {
        straight = false
        break
      }
    }
    if (gz1 !== gz0) {
      const b01 = tileGrid[gx0 * GRID_SIZE + gz1]
      if (!b01 || (b01.gate !== undefined && !activeIn(game, blocks, b01))) {
        straight = false
        break
      }
      if (gx1 !== gx0) {
        const b11 = tileGrid[gx1 * GRID_SIZE + gz1]
        if (!b11 || (b11.gate !== undefined && !activeIn(game, blocks, b11))) {
          straight = false
          break
        }
      }
    }
  }
  if (straight) return target
  const { walls } = map
  const damage = game.damage
  let bits = 0
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i]
    bits = bits * 2 + ((damage[w.id] ?? 0) >= w.hp ? 1 : 0)
  }
  const id = goal.id * 16 + bits
  let cache = paths.get(map)
  if (!cache) paths.set(map, (cache = new Map()))
  let next = cache.get(id)
  if (!next) {
    if (cache.size >= 12) cache.clear()
    next = Array.from<Block | undefined>({ length: blocks.length })
    next[goal.id] = goal
    cache.set(id, next)
    const queue = [goal]
    for (let qi = 0; qi < queue.length; qi++) {
      const current = queue[qi]
      const cx = (homeX(current) >> 1) + GRID_HALF
      const cz = (homeZ(current) >> 1) + GRID_HALF
      for (let d = 0; d < 4; d++) {
        const nx = cx + CARDINAL[d][0]
        const nz = cz + CARDINAL[d][1]
        if (nx < 0 || nx >= GRID_SIZE || nz < 0 || nz >= GRID_SIZE) continue
        const b = tileGrid[nx * GRID_SIZE + nz]
        if (b && !next[b.id] && (b.gate === undefined || activeIn(game, blocks, b))) {
          next[b.id] = current
          queue.push(b)
        }
      }
    }
  }
  return next[start.id] ?? target
}

export function hasContactMeta(p: Point, r: number, m: StructMeta) {
  if (p.x < m.minX - r || p.x > m.maxX + r || p.z < m.minZ - r || p.z > m.maxZ + r) return false
  const b = m.block
  const c = m.cos,
    s = m.sin
  const dx = p.x - b.x,
    dz = p.z - b.z
  const x = dx * c - dz * s
  const z = dx * s + dz * c
  const hw = m.hw,
    hd = m.hd
  const u = x - (x < -hw ? -hw : x > hw ? hw : x)
  const v = z - (z < -hd ? -hd : z > hd ? hd : z)
  return u * u + v * v < r * r
}

// Circle versus an oriented box. The separating normal also determines the
// component of knockback transferred to breakable cover on a collision.
export function contactMeta(p: Point, r: number, m: StructMeta) {
  if (p.x < m.minX - r || p.x > m.maxX + r || p.z < m.minZ - r || p.z > m.maxZ + r) return
  const b = m.block
  const c = m.cos,
    s = m.sin
  const dx = p.x - b.x,
    dz = p.z - b.z
  const x = dx * c - dz * s
  const z = dx * s + dz * c
  const hw = m.hw,
    hd = m.hd
  const u = x - (x < -hw ? -hw : x > hw ? hw : x)
  const v = z - (z < -hd ? -hd : z > hd ? hd : z)
  const d2 = u * u + v * v
  if (d2 >= r * r) return
  if (d2 > 0) {
    const d = Math.sqrt(d2)
    return { x: (u * c + v * s) / d, z: (v * c - u * s) / d, depth: r - d }
  }
  const xGap = hw - Math.abs(x)
  const zGap = hd - Math.abs(z)
  if (xGap < zGap) {
    const sign = x < 0 ? -1 : 1
    return { x: c * sign, z: -s * sign, depth: r + xGap }
  }
  const sign = z < 0 ? -1 : 1
  return { x: s * sign, z: c * sign, depth: r + zGap }
}

export function contact(p: Point, r: number, b: Block) {
  if (Math.abs(p.x - b.x) > b.w + r || Math.abs(p.z - b.z) > b.w + r) return
  const c = Math.cos(b.yaw),
    s = Math.sin(b.yaw)
  const dx = p.x - b.x,
    dz = p.z - b.z
  const x = dx * c - dz * s
  const z = dx * s + dz * c
  const hw = b.w * 0.5,
    hd = b.d * 0.5
  const u = x - (x < -hw ? -hw : x > hw ? hw : x)
  const v = z - (z < -hd ? -hd : z > hd ? hd : z)
  const d2 = u * u + v * v
  if (d2 >= r * r) return
  if (d2 > 0) {
    const d = Math.sqrt(d2)
    return { x: (u * c + v * s) / d, z: (v * c - u * s) / d, depth: r - d }
  }
  const xGap = hw - Math.abs(x)
  const zGap = hd - Math.abs(z)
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
const EMPTY_BLOCKS: Block[] = []
export function nearbyIn(map: Layout, x: number, z: number): readonly Block[] {
  const { pages } = map
  if (pages && !pages.whole) {
    // Cover never stands near a seam, so a body only meets its own page's.
    const k = pageOver(pages, x, z) * 2
    if (k < 0) return EMPTY_BLOCKS
    x -= pages.off[k]
    z -= pages.off[k + 1]
  }
  const gx = Math.round(x * 0.5)
  const gz = Math.round(z * 0.5)
  const ix = gx + GRID_HALF
  const iz = gz + GRID_HALF
  if (ix < 0 || ix >= GRID_SIZE || iz < 0 || iz >= GRID_SIZE) {
    const center = { x: 2 * gx, z: 2 * gz }
    const meta = map.structMeta
    const out: Block[] = []
    for (let i = 0; i < meta.length; i++)
      if (contactMeta(center, Math.SQRT2 + 1, meta[i])) out.push(meta[i].block)
    return out
  }
  const idx = ix * GRID_SIZE + iz
  let blocks = map.nearGrid[idx]
  if (!blocks) {
    const meta = map.structMeta
    const out: Block[] = []
    for (let i = 0; i < meta.length; i++) {
      const b = meta[i].block
      // The list is kept by a tile's place on the whole floor.
      const center = { x: 2 * gx + b.x - homeX(b), z: 2 * gz + b.z - homeZ(b) }
      if (contactMeta(center, Math.SQRT2 + 1, meta[i])) out.push(b)
    }
    blocks = out.length ? out : EMPTY_BLOCKS
    map.nearGrid[idx] = blocks
  }
  return blocks
}

export function nearby(game: Game, p: Point) {
  return nearbyIn(layout(game), p.x, p.z)
}

// Segment-box intersection for aim assist and bot sight lines.
export function obstacle(game: Game, from: Point, to: Point, map = layout(game)) {
  const meta = map.structMeta
  const blocks = map.blocks
  const damage = game.damage
  const fx = from.x,
    fz = from.z
  const ddx = to.x - fx,
    ddz = to.z - fz
  const sx0 = fx < to.x ? fx : to.x,
    sx1 = fx > to.x ? fx : to.x
  const sz0 = fz < to.z ? fz : to.z,
    sz1 = fz > to.z ? fz : to.z
  for (let i = 0; i < meta.length; i++) {
    const m = meta[i]
    if (sx1 < m.minX || sx0 > m.maxX || sz1 < m.minZ || sz0 > m.maxZ) continue
    const b = m.block
    if ((damage[b.id] ?? 0) >= b.hp) continue
    if (b.gate !== undefined && !activeIn(game, blocks, b)) continue
    const c = m.cos,
      s = m.sin
    const dx = fx - b.x,
      dz = fz - b.z
    const x = dx * c - dz * s
    const z = dx * s + dz * c
    const u = ddx * c - ddz * s
    const v = ddx * s + ddz * c
    const hw = m.hw,
      hd = m.hd
    let start = 0,
      end = 1
    if (Math.abs(u) < 1e-6) {
      if (Math.abs(x) > hw) continue
    } else {
      const inv = 1 / u
      const mid = -x * inv
      const half = hw * Math.abs(inv)
      const t0 = mid - half,
        t1 = mid + half
      if (t0 > start) start = t0
      if (t1 < end) end = t1
    }
    if (Math.abs(v) < 1e-6) {
      if (Math.abs(z) > hd) continue
    } else {
      const inv = 1 / v
      const mid = -z * inv
      const half = hd * Math.abs(inv)
      const t0 = mid - half,
        t1 = mid + half
      if (t0 > start) start = t0
      if (t1 < end) end = t1
    }
    if (start <= end) return b
  }
}

export function projectileBlock(game: Game, p: Point, y: number, r: number, map = layout(game)) {
  const meta = map.structMeta
  const blocks = map.blocks
  const damage = game.damage
  const px = p.x,
    pz = p.z
  const low = y - r
  for (let i = 0; i < meta.length; i++) {
    const m = meta[i]
    if (px < m.minX - r || px > m.maxX + r || pz < m.minZ - r || pz > m.maxZ + r) continue
    const b = m.block
    if (low >= b.h || (damage[b.id] ?? 0) >= b.hp) continue
    if (b.gate !== undefined && !activeIn(game, blocks, b)) continue
    if (hasContactMeta(p, r, m)) return b
  }
}
