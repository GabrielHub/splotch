import { BufferGeometry, Float32BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute } from 'three'
import type { V } from './stands.ts'

// What wear and weather have to know about a cut piece, worked out once from its
// shape: how far each corner lies from the edges of its own face, which of those
// edges stand proud, and how far below open sky it is.

// Below the sky by this much is nowhere snow can hang from.
export const SHUT = 99
// Corners a millimetre apart are one. Nothing we cut reaches 64 m from its middle.
const GRID = 1000
const SPAN = 131072
// An edge flatter than this is only a seam between two sides of something round.
const FLAT = 0.2
// A lip may carry a bevel this tall and still count as the top.
const COPING = 0.14

type Facet = { at: V[]; n: V; mid: V }
const facetOf = (at: V[]): Facet => {
  const n: [number, number, number] = [0, 0, 0],
    mid: [number, number, number] = [0, 0, 0]
  at.forEach((a, i) => {
    const b = at[(i + 1) % at.length]
    n[0] += (a[1] - b[1]) * (a[2] + b[2])
    n[1] += (a[2] - b[2]) * (a[0] + b[0])
    n[2] += (a[0] - b[0]) * (a[1] + b[1])
    for (let k = 0; k < 3; k++) mid[k] += a[k] / at.length
  })
  const l = Math.hypot(...n) || 1
  return { at, n: [n[0] / l, n[1] / l, n[2] / l], mid }
}

// How high the piece reaches over each spot, as seen from straight above.
const CELLS = 64
function roof(facets: Facet[]) {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { at } of facets)
    for (const [x, , z] of at) {
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      z0 = Math.min(z0, z)
      z1 = Math.max(z1, z)
    }
  const size = Math.max((x1 - x0) / CELLS, (z1 - z0) / CELLS, 0.03)
  const top = new Float32Array((CELLS + 1) ** 2).fill(-Infinity)
  const cell = (v: number, from: number) => Math.min(CELLS, Math.max(0, Math.round((v - from) / size)))
  for (const { at, n, mid } of facets) {
    if (n[1] < 0.2) continue
    const xs = at.map(([x]) => x),
      zs = at.map(([, , z]) => z)
    const [i1, j1] = [cell(Math.max(...xs), x0), cell(Math.max(...zs), z0)]
    for (let i = cell(Math.min(...xs), x0); i <= i1; i++)
      for (let j = cell(Math.min(...zs), z0); j <= j1; j++) {
        const x = x0 + i * size,
          z = z0 + j * size
        let inside = false
        at.forEach(([ax, , az], k) => {
          const [bx, , bz] = at[(k + 1) % at.length]
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside
        })
        if (!inside) continue
        const y = mid[1] - (n[0] * (x - mid[0]) + n[2] * (z - mid[2])) / n[1]
        top[i * (CELLS + 1) + j] = Math.max(top[i * (CELLS + 1) + j], y)
      }
  }
  return (x: number, z: number) => top[cell(x, x0) * (CELLS + 1) + cell(z, z0)]
}

// Four distances to a corner, to the four longest edges of its face. A distance
// to a line changes evenly over a flat face, so between corners it stays true.
// It is negative where the edge folds inward or not at all, and nothing chips.
// After them comes `lip`. On an upright face that is how far below its open top
// a corner is, and on one that faces up 0 if the sky can reach it, or 1.
function brink(
  { at, n, mid }: Facet,
  across: (edge: number) => Facet | undefined,
  over: ReturnType<typeof roof>,
) {
  const edges = at
    .map((a, i) => {
      const b = at[(i + 1) % at.length]
      const way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const long = Math.hypot(...way) || 1e-6
      // Into the face, along it.
      const into = [
        (n[1] * way[2] - n[2] * way[1]) / long,
        (n[2] * way[0] - n[0] * way[2]) / long,
        (n[0] * way[1] - n[1] * way[0]) / long,
      ]
      const beyond = across(i)
      const fold =
        beyond &&
        (beyond.mid[0] - a[0]) * n[0] + (beyond.mid[1] - a[1]) * n[1] + (beyond.mid[2] - a[2]) * n[2]
      const turn = beyond ? 1 - beyond.n[0] * n[0] - beyond.n[1] * n[1] - beyond.n[2] * n[2] : 1
      return { a, i, long, into, proud: fold === undefined || (fold < 0 && turn > FLAT) }
    })
    .sort((p, q) => q.long - p.long)
    .slice(0, 4)
    .sort((p, q) => p.i - q.i)
  const top = Math.max(...at.map(([, y]) => y))
  let open = -Infinity
  if (n[1] < 0.6 && n[1] > -0.6) {
    // Just behind the middle of the top edge is where snow would be lying.
    const high = at.filter(([, y]) => y > top - 0.02)
    const x = high.reduce((sum, p) => sum + p[0], 0) / high.length - n[0] * 0.08,
      z = high.reduce((sum, p) => sum + p[2], 0) / high.length - n[2] * 0.08
    const lies = over(x, z)
    if (lies > top - 0.12 && lies < top + COPING) open = Math.max(lies, top)
  }
  return at.map((p) => {
    const far = Array.from({ length: 4 }, (_, k) => {
      const e = edges[k]
      if (!e) return -SHUT
      const d = (p[0] - e.a[0]) * e.into[0] + (p[1] - e.a[1]) * e.into[1] + (p[2] - e.a[2]) * e.into[2]
      return (e.proud ? 1 : -1) * Math.max(1e-4, d)
    })
    if (n[1] >= 0.6) {
      const [x, z] = [p[0] + (mid[0] - p[0]) * 0.1, p[2] + (mid[2] - p[2]) * 0.1]
      return [...far, over(x, z) > p[1] + 0.1 ? 1 : 0]
    }
    return [...far, open === -Infinity ? SHUT : open - p[1]]
  })
}

export function brinks(faces: V[][]) {
  const facets = faces.map(facetOf)
  const ids = new Map<number, number>()
  const name = (a: V) => {
    const [x, y, z] = a.map((v) => Math.round(v * GRID) + SPAN / 2)
    const spot = (x * SPAN + y) * SPAN + z
    let id = ids.get(spot)
    if (id === undefined) ids.set(spot, (id = ids.size))
    return id
  }
  const named = facets.map((f) => f.at.map(name))
  // The face on the other side of an edge runs along it the other way.
  const sides = new Map<number, Facet>()
  named.forEach((at, f) => at.forEach((a, i) => sides.set(a * ids.size + at[(i + 1) % at.length], facets[f])))
  const over = roof(facets)
  return facets.map((f, k) => {
    const at = named[k]
    return brink(f, (i) => sides.get(at[(i + 1) % at.length] * ids.size + at[i]), over)
  })
}

// Cut whatever lies open to the sky into small pieces, so that snow can lie on it
// in mounds. Graphics cards in a browser can't cut triangles as they draw. An
// edge is halved for its length alone, so both sides of it agree and no gap opens.
// The triangles from before are kept as `lean`, for rays that only want a shape.
const WIDE = 0.24
export function dice(geometry: BufferGeometry, size: number) {
  const index = [...geometry.index!.array]
  const names = Object.keys(geometry.attributes)
  const lists = names.map((k) => {
    const { array, itemSize } = geometry.getAttribute(k)
    return Array.from({ length: array.length / itemSize }, (_, i) =>
      Array.from(array.slice(i * itemSize, (i + 1) * itemSize)),
    )
  })
  const [position, normal, brink, lip] = ['position', 'normal', 'brink', 'lip'].map(
    (k) => lists[names.indexOf(k)],
  )
  const halves = new Map<string, number>()
  const half = (a: number, b: number) => {
    const id = Math.min(a, b) + '|' + Math.max(a, b)
    let made = halves.get(id)
    if (made === undefined) {
      made = position.length
      for (const list of lists) list.push(list[a].map((v, c) => (v + list[b][c]) / 2))
      halves.set(id, made)
    }
    return made
  }
  // Every triangle of a face starts from the same corner, so ask the face once.
  const faces = new Map<number, Set<number>>()
  index.forEach((v, i) => {
    const first = index[i - (i % 3)]
    faces.set(first, (faces.get(first) ?? new Set()).add(v))
  })
  const takes = new Set<number>()
  for (const [first, corners] of faces) {
    const open = normal[first][1] > 0.8 && [...corners].some((v) => lip[v][0] < 0.5)
    const across = [0, 1, 2, 3].map((k) => Math.max(...[...corners].map((v) => Math.abs(brink[v][k]))))
    if (open && Math.min(...across) > WIDE) takes.add(first)
  }
  const done: number[] = []
  const cut: number[][] = []
  for (let i = 0; i < index.length; i += 3) {
    const t = index.slice(i, i + 3)
    if (takes.has(t[0])) cut.push(t)
    else done.push(...t)
  }
  const long = (a: number, b: number) => Math.hypot(...position[a].map((v, c) => v - position[b][c]))
  for (let t = cut.pop(); t; t = cut.pop()) {
    // Turn it until its longest side comes first, and halve that.
    const sides = [long(t[0], t[1]), long(t[1], t[2]), long(t[2], t[0])]
    const first = sides.indexOf(Math.max(...sides))
    const [a, b, c] = [t[first], t[(first + 1) % 3], t[(first + 2) % 3]]
    if (sides[first] <= size) {
      done.push(a, b, c)
      continue
    }
    const m = half(a, b)
    cut.push([a, m, c], [m, b, c])
  }
  const next = new BufferGeometry()
  names.forEach((k, i) =>
    next.setAttribute(k, new Float32BufferAttribute(lists[i].flat(), lists[i][0].length)),
  )
  next.setIndex(done)
  next.userData.lean = index
  return next
}

// Lay some attributes side by side in one buffer. A card may take no more than
// eight, and the stone has others that change every frame.
export function pack(geometry: BufferGeometry, names: string[]) {
  const parts = names.map((k) => geometry.getAttribute(k))
  const stride = parts.reduce((sum, { itemSize }) => sum + itemSize, 0)
  const { count } = parts[0]
  const data = new Float32Array(count * stride)
  const buffer = new InterleavedBuffer(data, stride)
  let from = 0
  parts.forEach(({ array, itemSize }, k) => {
    for (let i = 0; i < count; i++)
      for (let c = 0; c < itemSize; c++) data[i * stride + from + c] = array[i * itemSize + c]
    geometry.setAttribute(names[k], new InterleavedBufferAttribute(buffer, itemSize, from))
    from += itemSize
  })
  return geometry
}
