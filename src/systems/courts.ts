import type { Reagent } from '../model.ts'
import { pageAt } from '../pages.ts'
import type { Place } from './tower.ts'
import { turned, UNITS, type UnitName } from './units.ts'

// The main court of each Horde stage. A run rolls its edge,
// its cover and the places its props can stand from the layout seed, so every
// client and the room server build the same one. A stage keeps its own
// proportions and its own way of setting cover, so it is still recognizable.
export type Piece = {
  x: number
  z: number
  w: number
  d: number
  h: number
  yaw: number
  hp?: number
  // How far the ground under it stands above the court.
  rise?: number
}
// A named set of cover that stands for part of a floor: some of its waves, or one
// act of its boss. See layers.ts.
export type Layer = {
  name: string
  // The first and last wave of the floor it stands for. The boss is the fifth.
  waves: readonly [first: number, last: number]
  // Half of the boss's fight: 1 until it is down to half its health, 2 after.
  act?: 1 | 2
  count: number
}
// Whether two sets can ever stand at once. If not, they may share ground.
export const meet = (a: Layer, b: Layer) =>
  a.waves[0] <= b.waves[1] && b.waves[0] <= a.waves[1] && (!a.act || !b.act || a.act === b.act)
type Turn = (pick: Pick, x: number, z: number) => number
type Pick = (n: number) => number
export type Court = {
  // Half width and depth in two-metre tiles, one of these per run.
  sizes: readonly (readonly [width: number, depth: number])[]
  // Tiles clipped from each corner, one of these per corner.
  cuts: readonly number[]
  // Notches taken out of the rim.
  bites: number
  cover: {
    least: number
    most: number
    w: number
    d: number
    h: number
    turn: Turn
    weak?: Reagent
    falls?: boolean
  }
  // What its props hold, dealt out in this order.
  holds: readonly Reagent[] | 'blank'
  // Cover stands no closer to the middle than this. Props come a little closer.
  clear: number
  // Ground its boss needs. No cover touches it.
  free?: (x: number, z: number) => boolean
  // Its props roll when they are hit.
  rolls?: boolean
  // Its boss fight has no props.
  bare?: boolean
  // A page has no gates in its sides and nothing beyond them.
  sealed?: boolean
  // Cover set by hand instead of scattered.
  set?: (pick: Pick) => Piece[]
  // How much its cover takes, when it isn't the usual.
  hp?: number
  // It is four pages that come apart. See drift.ts.
  loose?: boolean
  // How many oil lamps stand on it. They are placed before anything else.
  lamps?: number
  // Ready-made corners to look for room for, such as raised ground. Their cover
  // counts towards the court's own. See units.ts.
  units?: { from: readonly UnitName[]; count: number }
  // More of its cover, that stands for part of the floor.
  layers?: readonly Layer[]
}

const QUARTER = Math.PI / 4
// Where Kingpin stands, 6.6 out at each third of a turn. See its `post`.
const KINGPIN_POSTS = [3, 5, 1].map((n) => ({
  x: 6.6 * Math.sin((n * Math.PI) / 3),
  z: 6.6 * Math.cos((n * Math.PI) / 3),
}))
// The page's ledges, drawn as it is seen from the front. The rows are a jump
// apart. Anyone standing in the middle of the page comes down on something.
export const ROW = 3.5
// The bottom row can be marked but hardly broken, so there is always a floor.
const GROUND = 1600
function ledges(pick: Pick): Piece[] {
  const nudge = () => (pick(5) - 2) * 0.25
  const lean = pick(2) ? 1 : -1
  const ledge = (x: number, row: number, w: number, d = 0.9, hp?: number): Piece => ({
    hp,
    x,
    z: 9.2 - row * ROW,
    w,
    d,
    h: 1.7,
    yaw: 0,
  })
  return [
    ledge(-6.6, 0, 9.2, 1.7, GROUND),
    ledge(6.6, 0, 9.2, 1.7, GROUND),
    ledge(nudge(), 1, 5.4),
    ledge(-7.4 + nudge(), 2, 5),
    ledge(7.4 + nudge(), 2, 5),
    ledge(lean * 1.4, 3, 4.6),
    ledge(-lean * 7.6 + nudge(), 4, 4.4),
  ]
}
const facing: Turn = (_, x, z) => Math.atan2(x, z)
// A lamp's light counts within `r` of it, and two stand this far `apart`. It
// starts with `full` steps of oil. Its `hp` is far above that, so no blow ever
// breaks one. See lamps.ts.
export const LAMP = { w: 1.3, d: 1.3, h: 1.25, hp: 99, count: 5, r: 5, apart: 7, full: 8 }
export const COURTS: Readonly<Record<Place, Court>> = {
  // Straw bales dropped wherever the water left them. They burn.
  Floodgate: {
    sizes: [
      [6, 5],
      [5, 6],
      [6, 6],
    ],
    cuts: [1, 2, 3],
    bites: 2,
    cover: {
      least: 4,
      most: 5,
      w: 3.5,
      d: 1.5,
      h: 2.35,
      turn: (pick) => (pick(3) - 1) * QUARTER,
      weak: 'fire',
    },
    holds: ['water'],
    clear: 5,
  },
  // Long, low pipes, nearly all running with the hall.
  Spillway: {
    sizes: [
      [7, 5],
      [6, 5],
    ],
    cuts: [0, 1],
    bites: 3,
    cover: { least: 4, most: 5, w: 5, d: 1.3, h: 1.6, turn: (pick) => (pick(4) ? 0 : 2 * QUARTER) },
    holds: ['spark'],
    clear: 5,
  },
  // Beds in rings around the middle, where Thicket stands, on ground that was dug
  // and heaped up for them.
  Glasshouse: {
    sizes: [
      [6, 6],
      [6, 5],
    ],
    cuts: [2, 3, 4],
    bites: 2,
    cover: { least: 4, most: 5, w: 3.2, d: 1.3, h: 2.1, turn: facing },
    holds: ['growth'],
    clear: 5.6,
    units: { from: ['bed', 'knoll'], count: 2 },
    // Its keeper grows another when it is hurt, just as the vines get worse.
    layers: [{ name: 'overgrowth', waves: [5, 5], act: 2, count: 1 }],
  },
  // A long floor with bumpers at angles, set for bank shots.
  // Its casks roll.
  'Skittle Alley': {
    sizes: [
      [6, 7],
      [7, 7],
      [7, 6],
    ],
    cuts: [1, 2, 3],
    bites: 2,
    cover: { least: 4, most: 4, w: 3.4, d: 1.5, h: 1.3, turn: (pick) => (pick(2) ? 1 : -1) * QUARTER },
    holds: ['water', 'fire', 'spark', 'growth'],
    clear: 8.5,
    // Kingpin falls full length beside any of its three posts, and its balls
    // never roll further out than 13.4.
    free: (x, z) => Math.hypot(x, z) > 13.9 || KINGPIN_POSTS.some((p) => Math.hypot(x - p.x, z - p.z) < 5),
    rolls: true,
    bare: true,
  },
  // Low stacks of folded sheets, out toward the corners of four loose pages.
  Bindery: {
    sizes: [
      [6, 6],
      [7, 6],
      [6, 7],
      [7, 7],
    ],
    cuts: [1, 2, 3],
    bites: 3,
    cover: { least: 4, most: 4, w: 3, d: 1.5, h: 1.7, turn: (pick) => pick(2) * 2 * QUARTER },
    holds: ['water', 'fire', 'spark', 'growth'],
    clear: 5.5,
    // The Gutter reaches out over the middle.
    bare: true,
    loose: true,
  },
  // Rowing boats that came down keel up, wherever the water let go of them. It
  // takes some back halfway up the floor and lets go of others.
  'Drowned Quarter': {
    sizes: [
      [7, 6],
      [6, 7],
      [6, 6],
    ],
    cuts: [2, 3, 4],
    bites: 3,
    cover: { least: 2, most: 3, w: 4, d: 1.7, h: 1.5, turn: (pick) => (pick(8) * QUARTER) / 2 },
    holds: ['spark', 'growth'],
    clear: 5.6,
    layers: [
      { name: 'ebb', waves: [1, 2], count: 2 },
      { name: 'flow', waves: [3, 5], count: 2 },
    ],
  },
  // Tall racks of type squared to the walls. They topple.
  'Type Foundry': {
    sizes: [
      [5, 7],
      [5, 6],
    ],
    cuts: [1, 2, 3],
    bites: 2,
    cover: {
      least: 4,
      most: 5,
      w: 4.2,
      d: 1.5,
      h: 2.6,
      turn: (pick) => pick(2) * 2 * QUARTER,
      falls: true,
    },
    holds: ['fire'],
    clear: 5,
  },
  // Low ranks of organ pipes round the middle, and blank forks.
  // Hush writes its music over the floor inside 11.5 by 8 and stands at one
  // end of it, so the clipped corners stay outside that.
  'Choir Loft': {
    sizes: [[7, 6]],
    cuts: [1, 2, 3],
    bites: 2,
    cover: { least: 3, most: 4, w: 4, d: 1.4, h: 1.7, turn: facing },
    holds: 'blank',
    clear: 5,
    // A little wider than the ends it needs, for a side that slants across.
    free: (x, z) => Math.abs(x) > 8.5 && Math.abs(z) < 5.7,
    bare: true,
  },
  // Column drums set square to the hall, like a colonnade that lost most of its
  // columns. Every side is open to the sky.
  'High Court': {
    sizes: [
      [7, 6],
      [6, 7],
      [7, 7],
    ],
    cuts: [2, 3, 4],
    bites: 4,
    cover: { least: 4, most: 5, w: 3.6, d: 1.5, h: 2.4, turn: (pick) => pick(2) * 2 * QUARTER },
    holds: ['spark', 'water', 'growth', 'fire'],
    clear: 5.4,
    // Verdict and the two pans of its scales. See `VERDICT` in its module.
    free: (x, z) => [0, 6.8, -6.8].some((at) => Math.hypot(x - at, z + (at ? 7 : 8.8)) < 2.6),
  },
  // Safes squared to the walls, with long runs between them for a charge.
  'Counting House': {
    sizes: [
      [6, 6],
      [7, 6],
      [6, 7],
    ],
    cuts: [1, 2],
    bites: 2,
    cover: { least: 4, most: 5, w: 3, d: 1.7, h: 2.2, turn: (pick) => pick(2) * 2 * QUARTER },
    holds: ['water', 'fire', 'spark', 'growth'],
    clear: 6,
  },
  // Stacks of paint tins, and jars of all four colors.
  'Color Kitchen': {
    sizes: [
      [7, 6],
      [6, 7],
      [6, 6],
    ],
    cuts: [2, 3],
    bites: 2,
    cover: { least: 4, most: 5, w: 3.4, d: 1.7, h: 2.1, turn: (pick) => pick(4) * QUARTER },
    holds: ['fire', 'growth', 'water', 'spark'],
    clear: 5,
    // Dollop drops in at the far end of the middle, and it is wide.
    free: (x, z) => z < -5 && Math.abs(x) < 2.6,
  },
  // Rolls of paper on end at every angle, and all four inks.
  'Crown Press': {
    sizes: [[7, 7]],
    cuts: [4, 5, 6],
    bites: 2,
    cover: {
      least: 4,
      most: 5,
      w: 3.6,
      d: 1.7,
      h: 2.5,
      turn: (pick) => pick(4) * QUARTER,
      falls: true,
    },
    holds: ['water', 'spark', 'growth', 'fire'],
    clear: 5,
    sealed: true,
  },
  // A page on its edge. Its cover is ledges, and the bottom row is the ground.
  'Loose Leaf': {
    sizes: [[7, 7]],
    cuts: [0],
    bites: 0,
    cover: { least: 0, most: 0, w: 5, d: 1, h: 1.7, turn: () => 0 },
    holds: [],
    clear: 0,
    sealed: true,
    set: ledges,
    hp: 90,
  },
  // Rooftops with the sea coming over them. A house is wide enough to hide a team.
  'High Water': {
    sizes: [
      [7, 6],
      [7, 7],
    ],
    cuts: [2, 3],
    bites: 2,
    cover: { least: 5, most: 6, w: 3.6, d: 3.2, h: 2.4, turn: (pick) => pick(2) * 2 * QUARTER },
    holds: ['spark', 'fire'],
    clear: 4.4,
    sealed: true,
    hp: 150,
  },
  // Hardly anything is left on it.
  'Clean Sheet': {
    sizes: [[7, 7]],
    cuts: [0, 1],
    bites: 0,
    cover: { least: 2, most: 3, w: 3, d: 1.3, h: 1.3, turn: (pick) => pick(4) * QUARTER },
    holds: ['water', 'spark', 'growth', 'fire'],
    clear: 6,
    sealed: true,
  },
  // Low walls while the page lies flat, and ledges when it is stood up.
  'Final Proof': {
    sizes: [[7, 7]],
    cuts: [0],
    bites: 0,
    cover: { least: 0, most: 0, w: 5, d: 1, h: 1.5, turn: () => 0 },
    holds: [],
    clear: 0,
    sealed: true,
    set: ledges,
    hp: 160,
    bare: true,
  },
  // Soot cupboards square to the walls, and lamps well apart.
  'Lamp House': {
    sizes: [
      [6, 6],
      [7, 5],
      [6, 7],
    ],
    cuts: [1, 2, 3],
    bites: 1,
    cover: { least: 3, most: 4, w: 3, d: 1.4, h: 2.3, turn: (pick) => pick(2) * 2 * QUARTER },
    holds: ['fire'],
    clear: 5,
    lamps: LAMP.count,
  },
}

// A prop is this wide, and low enough to see over and throw over.
export const VESSEL = { w: 1.2, d: 1.2, h: 1.35 }
// Places a prop can stand. Fewer are filled at a time. See props.ts.
const SOCKETS = 9
// Room between two pieces, so nothing on foot is ever walled in.
const GAP = 1.9

const span = (p: { w: number; d: number }) => Math.hypot(p.w, p.d) / 2
function corners(p: Piece, pad: number) {
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw)
  const out: { x: number; z: number }[] = []
  // Close enough together that a notch one tile wide can't fall between two.
  for (const u of [-1, -0.5, 0, 0.5, 1])
    for (const v of [-1, 1]) {
      const x = u * (p.w / 2 + pad),
        z = v * (p.d / 2 + pad)
      out.push({ x: p.x + x * c + z * s, z: p.z + z * c - x * s })
    }
  return out
}

// How far a point is from a piece's side.
function away(p: Piece, q: { x: number; z: number }) {
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw)
  const dx = q.x - p.x,
    dz = q.z - p.z
  return Math.hypot(
    Math.max(0, Math.abs(dx * c - dz * s) - p.w / 2),
    Math.max(0, Math.abs(dx * s + dz * c) - p.d / 2),
  )
}

// A roll can leave too little room for its pieces. Take the first that has
// enough, or the fullest of a few.
const ENOUGH = 6
export function plan(court: Court, pick: Pick) {
  let best = roll(court, pick)
  const full = (p: typeof best) =>
    p.sockets.length >= ENOUGH &&
    p.covers.length >= court.cover.least &&
    p.lamps.length >= (court.lamps ?? 0) &&
    p.layers.every(({ layer, pieces }) => pieces.length >= layer.count)
  // Hills take up room, so a court with some may need more tries.
  const tries = court.units ? 15 : 7
  for (let i = 0; i < tries && !court.set && !full(best); i++) {
    const next = roll(court, pick)
    const score = (p: typeof best) =>
      p.lamps.length * 99 +
      Math.min(p.covers.length, court.cover.least) * 9 +
      p.layers.reduce((n, { pieces }) => n + pieces.length, 0) * 9 +
      p.sockets.length
    if (score(next) > score(best)) best = next
  }
  return best
}

function roll(court: Court, pick: Pick) {
  const [width, depth] = court.sizes[pick(court.sizes.length)]
  const cuts = [0, 1, 2, 3].map(() => court.cuts[pick(court.cuts.length)])
  // A notch sits on one side of the rim, clear of the bridge in the middle.
  const bites = Array.from({ length: court.bites }, () => ({
    side: pick(4),
    from: 4 + pick(2),
    end: pick(2) ? 1 : -1,
  }))
  const kept = new Set<number>()
  const at = (i: number, j: number) => i * 100 + j
  for (let i = -width; i <= width; i++)
    for (let j = -depth; j <= depth; j++) {
      if (Math.abs(i) + Math.abs(j) > width + depth - cuts[(i > 0 ? 2 : 0) + (j > 0 ? 1 : 0)]) continue
      const bitten = bites.some(({ side, from, end }) => {
        const [out, along, rim] = side % 2 ? [i, j, width] : [j, i, depth]
        return out === (side < 2 ? rim : -rim) && along * end >= from && along * end <= from + 1
      })
      if (!bitten) kept.add(at(i, j))
    }
  // A notch beside a clipped corner can strand a stone. Leave it out.
  const joined = new Set([at(0, 0)])
  for (const k of joined) for (const n of [k + 100, k - 100, k + 1, k - 1]) if (kept.has(n)) joined.add(n)
  const tiles: { i: number; j: number; rise?: number }[] = []
  for (let i = -width; i <= width; i++)
    for (let j = -depth; j <= depth; j++) if (joined.has(at(i, j))) tiles.push({ i, j })

  // The seams run between two rows of stones, a step to one side of the middle.
  const seam = court.loose ? { x: pick(2) * 2 - 1, z: pick(2) * 2 - 1 } : undefined
  const pieces: Piece[] = []
  // The set a piece belongs to, and the one that is being laid.
  const setOf = new Map<Piece, Layer>()
  let laying: Layer | undefined
  const together = (o: Piece) => !laying || !setOf.has(o) || meet(laying, setOf.get(o)!)
  // Stones that stand above the court, by where they are.
  const risen = new Map<number, number>()
  const floored = (p: { x: number; z: number }) => joined.has(at(Math.round(p.x / 2), Math.round(p.z / 2)))
  function fits(p: Piece, clear: number) {
    const r = span(p)
    // Keep both axes open for the gates, the lift's party and long shots.
    if (Math.abs(p.x) < r * 0.6 + 1.6 || Math.abs(p.z) < r * 0.6 + 1.6) return false
    const edge = corners(p, 0)
    if (edge.some((q) => Math.hypot(q.x, q.z) < clear)) return false
    // A lane runs behind every piece, so the rim never makes a dead end.
    const around = corners(p, GAP)
    if (!around.every(floored)) return false
    if (seam && around.some((q) => pageAt(seam, q.x, q.z) !== pageAt(seam, p.x, p.z))) return false
    return pieces.every(
      (o) =>
        !together(o) || (edge.every((q) => away(o, q) > GAP) && corners(o, 0).every((q) => away(p, q) > GAP)),
    )
  }
  const quarterOf = (x: number, z: number) => (x > 0 ? 2 : 0) + (z > 0 ? 1 : 0)
  // Look for level ground, well off the lift, for a unit and everything on it.
  function settle({ from, count }: NonNullable<Court['units']>) {
    const cover: Piece[] = []
    for (let t = 0, set = 0; t < 400 && set < count; t++) {
      const unit = turned(UNITS[from[pick(from.length)]], pick(4))
      const i = pick(2 * width + 1) - width,
        j = pick(2 * depth + 1) - depth
      const stones = unit.stones.map((s) => ({ ...s, i: s.i + i, j: s.j + j }))
      if (
        !stones.every(
          (s) => joined.has(at(s.i, s.j)) && Math.hypot(s.i, s.j) > 2.6 && !risen.has(at(s.i, s.j)),
        )
      )
        continue
      const standing = unit.cover.map((p) => {
        const under = unit.stones.find((s) => s.i === Math.round(p.x / 2) && s.j === Math.round(p.z / 2))
        return { ...p, x: p.x + 2 * i, z: p.z + 2 * j, rise: under?.rise }
      })
      const allowed = (p: Piece) =>
        fits(p, court.clear) && !(court.free && corners(p, 0).some((q) => court.free!(q.x, q.z)))
      if (!standing.every(allowed)) continue
      for (const s of stones) if (s.rise) risen.set(at(s.i, s.j), s.rise)
      pieces.push(...standing)
      cover.push(...standing)
      set++
    }
    return cover
  }
  // The ground slopes from the middle of one stone to the middle of the next.
  const heightAt = ({ x, z }: { x: number; z: number }) => {
    const [i, j] = [Math.floor(x / 2), Math.floor(z / 2)]
    const [u, v] = [x / 2 - i, z / 2 - j]
    const high = (a: number, b: number) => risen.get(at(i + a, j + b)) ?? 0
    return (high(0, 0) * (1 - u) + high(1, 0) * u) * (1 - v) + (high(0, 1) * (1 - u) + high(1, 1) * u) * v
  }
  // Cover stays off raised ground. A prop may stand on it, where the ground under it
  // differs by no more than `slope`.
  function even(p: Piece, slope: number) {
    if (!risen.size) return true
    if (!slope) return corners(p, 0.1).every((q) => !risen.has(at(Math.round(q.x / 2), Math.round(q.z / 2))))
    const high = corners(p, 0).map(heightAt)
    return Math.max(...high) - Math.min(...high) <= slope
  }
  // Scatter pieces, filling the four quarters evenly so no side is bare.
  function scatter(
    count: number,
    shape: { w: number; d: number; h: number },
    turn: Turn,
    clear: number,
    free?: Court['free'],
    already: readonly Piece[] = [],
    slope = 0,
  ) {
    const tries = 500
    const placed: Piece[] = []
    const quarters = [0, 0, 0, 0]
    for (const p of already) quarters[quarterOf(p.x, p.z)]++
    for (let t = 0; t < tries && placed.length < count; t++) {
      const x = (pick(width * 40 + 1) - width * 20) * 0.1,
        z = (pick(depth * 40 + 1) - depth * 20) * 0.1
      const quarter = quarterOf(x, z)
      // Once the first quarter has no room left, the others may take the rest.
      if (t < tries / 2 && quarters[quarter] > Math.min(...quarters)) continue
      const p = { x, z, w: shape.w, d: shape.d, h: shape.h, yaw: turn(pick, x, z) }
      if (!fits(p, clear) || (free && corners(p, 0).some((q) => free(q.x, q.z)))) continue
      if (!even(p, slope)) continue
      quarters[quarter]++
      pieces.push(p)
      placed.push(p)
    }
    return placed
  }
  // Far enough apart that no two pools of light run together.
  const lamps = court.lamps
    ? scatter(
        court.lamps,
        LAMP,
        () => 0,
        5.4,
        (x, z) => pieces.some((o) => Math.hypot(o.x - x, o.z - z) < LAMP.apart),
      )
    : []
  const { cover } = court
  if (court.set) return { width, depth, tiles, covers: court.set(pick), sockets: [], lamps, layers: [] }
  const bedded = court.units ? settle(court.units) : []
  const covers = [
    ...bedded,
    ...scatter(
      cover.least + pick(cover.most - cover.least + 1) - bedded.length,
      cover,
      cover.turn,
      court.clear,
      court.free,
      bedded,
    ),
  ]
  for (const tile of tiles)
    if (risen.size && risen.has(at(tile.i, tile.j))) tile.rise = risen.get(at(tile.i, tile.j))
  const layers = (court.layers ?? []).map((layer) => {
    laying = layer
    const beside = [...covers, ...pieces.filter((o) => setOf.has(o) && together(o))]
    const laid = scatter(layer.count, cover, cover.turn, court.clear, court.free, beside)
    for (const p of laid) setOf.set(p, layer)
    return { layer, pieces: laid }
  })
  laying = undefined
  const props = (count: number, slope: number, already: Piece[] = []) =>
    scatter(count, VESSEL, () => 0, 4.7, undefined, already, slope)
  const sockets = props(SOCKETS, 0.15)
  // Two hills close together leave little else, so there one may stand deeper.
  if (risen.size && sockets.length < ENOUGH) sockets.push(...props(ENOUGH - sockets.length, 0.5, sockets))
  // From the lowest corner, so that none of it hangs in the air.
  if (risen.size) for (const p of sockets) p.rise = Math.min(...corners(p, 0).map(heightAt)) || undefined
  return { width, depth, tiles, covers, sockets, seam, lamps, layers }
}
