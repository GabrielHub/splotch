import type { Game, Block, Point } from './model.ts'
import { pageAt, pageOver, pose, rolled, type Pages, type Shift } from './pages.ts'
import { COURTS, LAMP, plan, type Layer, type Piece } from './systems/courts.ts'
import { PLACES, placeOf, type Place } from './systems/tower.ts'

// Two-metre stones. A single seed plus sparse damage is enough to reconstruct
// the entire citadel, including which of its counterweight lifts are raised.
export const key = (x: number, z: number) => x * 100 + z
export const MAX_EDGE = 23
export const GRID_HALF = 14
export const GRID_SIZE = 28
export const GRID_CELLS = GRID_SIZE * GRID_SIZE

export type StructMeta = {
  block: Block
  cos: number
  sin: number
  hw: number
  hd: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  ex: number
  ez: number
}
export const cell = (p: Point) => key(2 * Math.round(p.x / 2), 2 * Math.round(p.z / 2))
export const CARDINAL = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const

// A prop shrugs off a stray blast. Hitting it with the right element is the point.
const VESSEL_HP = 60

function generate(seed: number, place?: Place) {
  // Versus, training and boss practice share a court outside the tower.
  const court = place && COURTS[place]
  function pick(n: number) {
    seed = (seed + 0x9e3779b9) | 0
    let hash = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad)
    hash = Math.imul(hash ^ (hash >>> 15), 0x735a2d97)
    return ((hash ^ (hash >>> 15)) >>> 0) % n
  }
  const blocks: Block[] = [],
    floors: Block[] = [],
    walls: Block[] = [],
    covers: Block[] = []
  const tiles = new Map<number, Block>()
  const tileGrid = Array.from<Block | undefined>({ length: GRID_CELLS })
  const nearGrid = Array.from<Block[] | undefined>({ length: GRID_CELLS })
  function add(
    kind: Block['kind'],
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    yaw: number,
    hp: number,
    gate?: number,
  ) {
    const block: Block = { id: blocks.length, kind, x, z, w, d, h, yaw, hp, gate }
    blocks.push(block)
    if (kind === 'floor') {
      floors.push(block)
      tiles.set(key(x, z), block)
      const gx = (x >> 1) + GRID_HALF
      const gz = (z >> 1) + GRID_HALF
      if (gx >= 0 && gx < GRID_SIZE && gz >= 0 && gz < GRID_SIZE) tileGrid[gx * GRID_SIZE + gz] = block
    } else if (kind === 'wall') walls.push(block)
    else covers.push(block)
    return block
  }
  const tile = (x: number, z: number, gate?: number) => add('floor', x, z, 2, 2, 0.3, 0, 96, gate)
  const stage = court && plan(court, pick)
  const wide = pick(2),
    width = stage?.width ?? 5 + wide,
    depth = stage?.depth ?? 6 - wide
  if (stage)
    for (const { i, j, rise } of stage.tiles) {
      const stone = tile(2 * i, 2 * j)
      if (rise) stone.rise = rise
    }
  else {
    const corners = [pick(3), pick(3), pick(3), pick(3)]
    for (let i = -width; i <= width; i++)
      for (let j = -depth; j <= depth; j++) {
        const corner = corners[(i > 0 ? 2 : 0) + (j > 0 ? 1 : 0)]
        if (Math.abs(i) + Math.abs(j) <= width + depth - corner) tile(2 * i, 2 * j)
      }
  }
  // Offset bridge throats lead into differently shaped expansion districts.
  // The first locked row matches its gate exactly, then fans out or doglegs.
  const pattern = pick(4)
  // Loose pages and the pages of the top floor stand clear of everything.
  const moored = !court?.loose && !court?.sealed
  for (const [side, [nx, nz]] of moored ? CARDINAL.entries() : []) {
    const edge = nx ? width : depth
    const throat = 1 + pick(2)
    const offset = pick(3) - 1
    const lead = (side + pattern) % 2 ? pick(2) : 1 + pick(2)
    const lock = edge + lead
    const yaw = (side * Math.PI) / 2
    const wall = add(
      'wall',
      nx * (2 * lock + 0.5) + nz * 2 * offset,
      nz * (2 * lock + 0.5) - nx * 2 * offset,
      4 * throat + 2,
      1,
      3.5,
      yaw,
      82,
    )
    const style = (side + pattern) % 4
    const end = Math.min((MAX_EDGE - 1) / 2, lock + 3 + pick(2))
    for (let row = edge + 1; row <= end; row++) {
      const raised = row > lock
      const expand = row > lock + 1
      const half = expand ? (style === 0 ? 3 : style === 1 ? throat : 2) : throat
      const shift = offset + (expand && style === 2 ? (offset < 0 ? -1 : 1) : 0)
      for (let col = shift - half; col <= shift + half; col++) {
        if (row === end && half > 1 && Math.abs(col - shift) === half && style !== 2) continue
        tile(2 * (nx * row + nz * col), 2 * (nz * row - nx * col), raised ? wall.id : undefined)
      }
    }
    const sign = pick(2) ? 1 : -1
    if (style !== 1) {
      const lateral = 2 * offset + (style === 2 ? (offset < 0 ? -2 : 2) : 0) + sign * 2
      add(
        'cover',
        nx * (2 * end - 2) + nz * lateral,
        nz * (2 * end - 2) - nx * lateral,
        3,
        1.35,
        2.05,
        yaw,
        56,
        wall.id,
      )
    }
  }
  // A second breach can complete a circuit. Each skyway is held down by two
  // adjacent locks. Its double-width catwalk joins the outside of both arms
  // and can carry a whole team around the central fight.
  const circuit = pick(4)
  const turns = pick(3)
  for (const corner of moored ? [circuit, (circuit + turns + 1) % 4] : []) {
    const adjacent = (corner + 1) % 4
    const first = walls[corner],
      second = walls[adjacent]
    const sx = CARDINAL[corner][0] + CARDINAL[adjacent][0]
    const sz = CARDINAL[corner][1] + CARDINAL[adjacent][1]
    const bend = pick(3)
    const link = (i: number, j: number) => {
      const x = sx * i * 2,
        z = sz * j * 2
      if (!tiles.has(key(x, z))) tile(x, z, first.id).link = second.id
    }
    // Each arm includes all centre cells at distance edge+2 and edge+3.
    // Clipped corners and wider landings distinguish straight and bent routes.
    for (let lane = 2; lane <= 3; lane++) {
      for (let i = 0; i <= width + 3; i++) link(i, depth + lane)
      for (let j = 0; j <= depth + 3; j++) link(width + lane, j)
    }
    if (bend !== 0)
      for (let i = width + 1; i <= width + 4; i++)
        for (let j = depth + 1; j <= depth + 4; j++) {
          if (i + j < width + depth + 4 || (bend === 1 && i + j > width + depth + 6)) continue
          link(i, j)
        }
  }
  // Preserve the four axial spawn lanes, diagonal three-player starts and
  // training targets. Keep the middle open for crossfire.
  const vessels: Block[] = [],
    lamps: Block[] = [],
    layered: { layer: Layer; blocks: Block[] }[] = []
  if (stage) {
    const put = (p: Piece, hp: number) => {
      const { rise = 0 } = p
      const block = add('cover', p.x, p.z, p.w, p.d, p.h + rise, p.yaw, hp)
      return rise ? Object.assign(block, { rise }) : block
    }
    for (const p of stage.lamps) lamps.push(Object.assign(put(p, LAMP.hp), { lamp: true }))
    const { weak, falls } = court.cover
    const cover = (p: Piece) => Object.assign(put(p, p.hp ?? court.hp ?? 62), { weak, falls })
    stage.covers.forEach(cover)
    for (const { layer, pieces } of stage.layers)
      layered.push({
        layer,
        blocks: pieces.map((p) => Object.assign(cover(p), { layer: layer.name })),
      })
    stage.sockets.forEach((p, i) => {
      const block = put(p, VESSEL_HP)
      block.rolls = court.rolls
      if (court.holds === 'blank') block.blank = true
      else block.holds = court.holds[i % court.holds.length]
      vessels.push(block)
    })
  } else
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx * (4.5 + pick(4) * 0.65)
        const z = sz * (sz < 0 ? 7 + pick(3) * 0.7 : 4.8 + pick(4) * 0.9)
        const yaw = ((pick(3) - 1) * Math.PI) / 4
        add('cover', x, z, 3.5, 1.5, 2.35, yaw, 62)
      }
  const structures = [...walls, ...covers]
  const structMeta: StructMeta[] = []
  const metaById = Array.from<StructMeta | undefined>({ length: blocks.length })
  for (let i = 0; i < structures.length; i++) {
    const b = structures[i]
    const cos = Math.cos(b.yaw)
    const sin = Math.sin(b.yaw)
    const hw = b.w * 0.5
    const hd = b.d * 0.5
    const ex = Math.abs(cos) * hw + Math.abs(sin) * hd + 1e-5
    const ez = Math.abs(sin) * hw + Math.abs(cos) * hd + 1e-5
    const meta: StructMeta = {
      block: b,
      cos,
      sin,
      hw,
      hd,
      minX: b.x - ex,
      maxX: b.x + ex,
      minZ: b.z - ez,
      maxZ: b.z + ez,
      ex,
      ez,
    }
    structMeta.push(meta)
    metaById[b.id] = meta
  }
  const pages: Pages | undefined = stage?.seam && {
    ...stage.seam,
    off: Array.from({ length: 8 }, () => 0),
    speed: Array.from({ length: 8 }, () => 0),
    whole: true,
  }
  if (pages)
    for (const b of blocks) {
      b.hx = b.x
      b.hz = b.z
    }
  return {
    pages,
    // The move this layout is posed for.
    posed: undefined as Shift | undefined,
    blocks,
    tiles,
    tileGrid,
    nearGrid,
    floors,
    walls,
    covers,
    vessels,
    lamps,
    layered,
    structures,
    structMeta,
    metaById,
    // The highest stone, in metres above the court.
    crest: Math.max(0, ...floors.map((b) => b.rise ?? 0)),
  }
}
export type Layout = ReturnType<typeof generate>

// Where a block stood when the floor was whole. The tile grid, the paint and
// the damage under it are all kept there.
export const homeX = (b: Block) => b.hx ?? b.x
export const homeZ = (b: Block) => b.hz ?? b.z

// Move every block to where its page is. A layout is shared between matches,
// so each asks for its own pose as it fetches the layout.
const STILL = rolled()
function settle(map: Layout, shift: Shift = STILL) {
  const pages = map.pages!
  const was = map.posed
  if (was && was.from === shift.from && was.to === shift.to && was.t === shift.t) return
  map.posed = { from: shift.from, to: shift.to, t: shift.t }
  pose(pages, shift)
  const { off } = pages
  for (const b of map.blocks) {
    const k = pageAt(pages, b.hx!, b.hz!) * 2
    b.x = b.hx! + off[k]
    b.z = b.hz! + off[k + 1]
  }
  for (const m of map.structMeta) {
    const { x, z } = m.block
    m.minX = x - m.ex
    m.maxX = x + m.ex
    m.minZ = z - m.ez
    m.maxZ = z + m.ez
  }
}
const cache = new Map<number, Layout>()
// For the dev lab, which changes what a court is laid from.
export const forgetLayouts = () => cache.clear()
// Keep block identities stable for active rooms even when another seed
// evicts this layout from the shared cache.
const pinned = new WeakMap<Game, { key: number; map: Layout }>()
export function layout(game: Game) {
  const place = placeOf(game)
  const key = (place ? PLACES.indexOf(place) + 1 : 0) * 2 ** 32 + game.layout
  const pin = pinned.get(game)
  if (pin?.key === key) {
    if (pin.map.pages) settle(pin.map, game.shift)
    return pin.map
  }
  let map = cache.get(key)
  if (!map) {
    map = generate(game.layout, place)
    if (cache.size >= 64) cache.delete(cache.keys().next().value!)
    cache.set(key, map)
  }
  pinned.set(game, { key, map })
  if (map.pages) settle(map, game.shift)
  return map
}
export function activeIn(game: Game, blocks: readonly Block[], b: Block) {
  if (b.gate === undefined) return true
  const damage = game.damage
  const g = blocks[b.gate]
  if ((damage[g.id] ?? 0) < g.hp) return false
  if (b.link === undefined) return true
  const l = blocks[b.link]
  return (damage[l.id] ?? 0) >= l.hp
}
export function active(game: Game, b: Block) {
  if (b.gate === undefined) return true
  return activeIn(game, layout(game).blocks, b)
}
export function tileAtXY(game: Game, map: Layout, x: number, z: number) {
  const { pages } = map
  if (pages && !pages.whole) {
    const k = pageOver(pages, x, z) * 2
    if (k < 0) return undefined
    x -= pages.off[k]
    z -= pages.off[k + 1]
  }
  const gx = Math.round(x * 0.5) + GRID_HALF
  const gz = Math.round(z * 0.5) + GRID_HALF
  if (gx < 0 || gx >= GRID_SIZE || gz < 0 || gz >= GRID_SIZE) return undefined
  const b = map.tileGrid[gx * GRID_SIZE + gz]
  return b && (b.gate === undefined || activeIn(game, map.blocks, b)) ? b : undefined
}
export function tileAt(game: Game, p: Point) {
  return tileAtXY(game, layout(game), p.x, p.z)
}
// Find the nearest point on a raised slab. Also used by delayed area spells
// aimed beyond a parapet, where snapping to the hub would be surprising.
export function clampTarget(game: Game, p: Point): Point {
  const map = layout(game)
  if (tileAtXY(game, map, p.x, p.z)) return { x: p.x, z: p.z }
  let best = Infinity,
    x = 0,
    z = 0
  const floors = map.floors
  const blocks = map.blocks
  for (let i = 0; i < floors.length; i++) {
    const b = floors[i]
    if (b.gate !== undefined && !activeIn(game, blocks, b)) continue
    const u = Math.max(b.x - 0.999, Math.min(b.x + 0.999, p.x))
    const v = Math.max(b.z - 0.999, Math.min(b.z + 0.999, p.z))
    const d = (u - p.x) ** 2 + (v - p.z) ** 2
    if (d < best) {
      best = d
      x = u
      z = v
    }
  }
  return { x, z }
}
