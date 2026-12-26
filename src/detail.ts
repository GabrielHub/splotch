import { look } from './looks.ts'

// Fewer triangles for a body that is small on the screen. Every piece is thinned
// by itself and only its triangles change, so a thinned fighter wears the same
// corners, bones and paint as the whole one.
//
// How far a thinned surface may stray, in metres. A body is drawn with the
// coarsest one that stays within a pixel of the truth, so nobody sees it change.
export const STRAYS = [0.008, 0.016, 0.032] as const
const ROUGH = 0.032

// It wins time back, so a slow machine is the last that should go without.
export const detail = look('detail', {
  title: 'Fewer triangles for fighters that are small on the screen',
  on: true,
  free: true,
  // It saves this much with 24 grunts on the court.
  ms: -0.6,
})

// Triangles of one ink on one joint, as corners of the shared mesh.
export type Piece = { slot: number; joint: number; indices: number[] }
type Corners = { positions: Float32Array; normals: Float32Array }
// What a body is drawn with, and what its outline is.
export type Layer = { whole: number[]; edge: number[] }
// One layer for each of `STRAYS`, the edge of the part drawn whole, and a rough
// copy that is good enough for a shadow, a ray or a reflection.
export type Thin = { edge: number[]; steps: Layer[]; rough: number[] }

type Simplifier = typeof import('three/addons/libs/meshopt_simplifier.module.js').MeshoptSimplifier
let simplifier: Promise<Simplifier> | undefined
export const getSimplifier = () =>
  (simplifier ??= import('three/addons/libs/meshopt_simplifier.module.js').then(
    async ({ MeshoptSimplifier }) => {
      await MeshoptSimplifier.ready
      return MeshoptSimplifier
    },
  ))

// Which step a body takes when a metre of it is this many pixels, or -1 to be
// drawn whole. `last` is the step it has now. It keeps that a little past the
// edge, so that a drifting camera doesn't have it flicker between two.
export function stepFor(pixels: number, last = -1) {
  const fits = (most: number) => STRAYS.findLastIndex((stray) => stray * pixels <= most)
  const step = fits(1)
  return last > step && last <= fits(1.2) ? last : step
}

const ways = [-1, 0, 1]
  .flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z])))
  .filter((way) => way.some(Boolean))
  .map((way) => way.map((v) => v / Math.hypot(...way)))
// How far these corners reach each way, and which one reaches furthest.
function reach(spots: Float32Array, corners: ArrayLike<number>) {
  const far = new Float32Array(ways.length)
  const tip = new Uint32Array(ways.length)
  ways.forEach(([x, y, z], way) => {
    let most = -Infinity
    for (let i = 0; i < corners.length; i++) {
      const v = corners[i] * 3
      const d = x * spots[v] + y * spots[v + 1] + z * spots[v + 2]
      if (d <= most) continue
      most = d
      tip[way] = corners[i]
    }
    far[way] = most
  })
  return { far, tip }
}

// Every facet has corners of its own. `Permissive` lets the simplifier join
// facets anyway, or it could take nothing away.
function fewer(
  tool: Simplifier,
  { positions, normals }: Corners,
  indices: number[],
  stray: number,
  // Enough to keep a big flat face flat, and not to save a small one.
  shading = 0.02,
) {
  const known = new Map<number, number>()
  const local = Uint32Array.from(indices, (v) => {
    if (!known.has(v)) known.set(v, known.size)
    return known.get(v)!
  })
  const corners = [...known.keys()]
  const take = (from: Float32Array) =>
    Float32Array.from(corners.flatMap((v) => [from[v * 3], from[v * 3 + 1], from[v * 3 + 2]]))
  const spots = take(positions)
  const slants = take(normals)
  const weights = [shading, shading, shading]
  const cut = (lock: Uint8Array | null) =>
    tool.simplifyWithAttributes(local, spots, 3, slants, 3, weights, lock, 3, stray, [
      'ErrorAbsolute',
      'Permissive',
    ])[0]
  let left = cut(null)
  // Taking the tip off a horn moves its surface hardly at all, but anyone can
  // see it is gone. Hold on to the tips then, and try again.
  const { far, tip } = reach(spots, local)
  const now = reach(spots, left).far
  if (far.some((d, way) => d - now[way] > stray)) {
    const lock = new Uint8Array(corners.length)
    for (const v of tip) lock[v] = 1
    left = cut(lock)
  }
  return Array.from(left, (i) => corners[i])
}

type Solid = { lo: number[]; hi: number[]; indices: number[] }
// The separate solids in a list of triangles. Corners in one place are one.
function solids({ positions }: Corners, indices: number[]): Solid[] {
  const spots = new Map<number, number>()
  const above: number[] = []
  const top = (a: number) => {
    while (above[a] !== a) a = above[a]
    return a
  }
  const at = indices.map((v) => {
    const place = (k: number) => Math.round(positions[v * 3 + k] * 3000) + 8192
    const key = (place(0) * 16384 + place(1)) * 16384 + place(2)
    let spot = spots.get(key)
    if (spot === undefined) {
      spots.set(key, (spot = above.length))
      above.push(spot)
    }
    return spot
  })
  for (let i = 0; i < at.length; i += 3) for (const k of [1, 2]) above[top(at[i + k])] = top(at[i])
  const found = new Map<number, Solid>()
  indices.forEach((v, i) => {
    const id = top(at[i])
    let solid = found.get(id)
    if (!solid)
      found.set(id, (solid = { lo: Array(3).fill(Infinity), hi: Array(3).fill(-Infinity), indices: [] }))
    solid.indices.push(v)
    for (let k = 0; k < 3; k++) {
      solid.lo[k] = Math.min(solid.lo[k], positions[v * 3 + k])
      solid.hi[k] = Math.max(solid.hi[k], positions[v * 3 + k])
    }
  })
  return [...found.values()]
}

const NEAR = 0.001
const FINE = 0.07
const holds = (a: Solid, b: Solid) => a.lo.every((v, k) => v <= b.lo[k] + NEAR && a.hi[k] >= b.hi[k] - NEAR)
// A thin inside-out shell draws each solid's ink line and covers all of it, so
// the shells alone are the silhouette of a part. Here are those, turned the
// right way round to be seen from outside, and the few solids that have none.
function silhouette(corners: Corners, pieces: Piece[]) {
  const found: number[][] = []
  for (const joint of new Set(pieces.map((p) => p.joint))) {
    const group = pieces.filter((p) => p.joint === joint)
    const lines = group.filter((p) => p.slot === 0).flatMap((p) => p.indices)
    if (!lines.length) continue
    const around = solids(corners, lines)
    for (const { indices } of around)
      found.push(indices.map((_, i) => indices[i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i]))
    const rest = group.filter((p) => p.slot !== 0).flatMap((p) => p.indices)
    for (const solid of solids(corners, rest))
      if (!around.some((shell) => holds(shell, solid))) found.push(solid.indices)
  }
  return found
}

// In short turns, since the menu is moving meanwhile.
export function* thin(
  tool: Simplifier,
  corners: Corners,
  pieces: Piece[],
): Generator<undefined, Thin, undefined> {
  const edges = silhouette(corners, pieces)
  // A groove or an eye is no wider than a few strays. Its size sets a limit of
  // its own, or it would close up.
  const parts = pieces.flatMap(({ indices }) =>
    solids(corners, indices).map(({ lo, hi, indices }) => ({
      indices,
      most: FINE * Math.min(...hi.map((v, k) => v - lo[k])),
    })),
  )
  yield
  const steps: Layer[] = []
  for (const stray of STRAYS) {
    const step: Layer = { whole: [], edge: [] }
    for (const { indices, most } of parts) {
      step.whole.push(...(most < 0.001 ? indices : fewer(tool, corners, indices, Math.min(stray, most))))
      yield
    }
    for (const list of edges) {
      step.edge.push(...fewer(tool, corners, list, stray, 0))
      yield
    }
    steps.push(step)
  }
  const rough: number[] = []
  for (const { indices } of parts) {
    rough.push(...fewer(tool, corners, indices, ROUGH))
    yield
  }
  return { edge: edges.flat(), steps, rough }
}
