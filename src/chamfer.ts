import type { DecodedFighter, FighterRun } from './fighterCodec.ts'

// Rolls light over the edges of flat-cut pieces. Every facet gets a narrow rim
// whose normals lean toward its neighbours, so an edge catches the sun the way
// a sanded one does. The outline and the download stay the same: this runs once
// on the decoded model, and the original triangles are kept for the passes that
// only need a shape.
const PX = 1 / 375
const WIDTH = 5.5 * PX
// Below this a facet is too small for a rim to show.
const LEAST = 2.2 * PX
const LIT = 0.11,
  CREASE = 0.17

export type ChamferedRun = FighterRun & { lean?: Uint16Array }

// Corners closer than this many steps to the metre are one.
const GRID = 3000

const done = new WeakMap<DecodedFighter, Chamfered>()
// The first fighters load twice, once alone and once with everyone else.
export function chamfer(model: DecodedFighter) {
  const made = done.get(model)
  if (made) return made
  const work = roll(model)
  for (;;) {
    const { value, done: over } = work.next()
    if (over) {
      done.set(model, value)
      return value
    }
  }
}
// The same in short turns, so a menu that is already moving keeps moving.
export async function chamferGently(model: DecodedFighter) {
  if (done.has(model)) return
  const work = roll(model)
  let since = performance.now()
  for (;;) {
    const { value, done: over } = work.next()
    if (over) return void done.set(model, value)
    if (performance.now() - since < 5) continue
    await new Promise((resolve) => setTimeout(resolve))
    since = performance.now()
  }
}
// Printed patterns lie flat on each facet, so they go by which way it faced
// before its corners leaned: along x, y or z, as 1, 2 or 3.
type Chamfered = DecodedFighter & { runs: ChamferedRun[]; facing: Uint8Array }
export function facingOf(x: number, y: number, z: number) {
  const [a, b, c] = [Math.abs(x), Math.abs(y), Math.abs(z)]
  return a > c && a > b ? 1 : b > c ? 2 : 3
}
function* roll(model: DecodedFighter): Generator<undefined, Chamfered, void> {
  const { positions: P, normals: N, uvs: U } = model
  // Pieces only roll into others on the same bone in the same outfit.
  const groups = new Map<string, FighterRun[]>()
  for (const run of model.runs) {
    const key = `${run.filter}|${run.joint}`
    const group = groups.get(key)
    if (group) group.push(run)
    else groups.set(key, [run])
  }
  // At most two more corners for each that came in, one either side of the rim.
  // The first stay as they were, for whoever is drawn without it.
  const px = new Float32Array(model.vertCount * 9),
    nx = new Float32Array(model.vertCount * 9),
    ux = new Float32Array(model.vertCount * 6),
    facing = new Uint8Array(model.vertCount * 3)
  let made = 0
  const weld = new Int32Array(model.vertCount)
  let table = new Int32Array(1 << 12)
  const runs: ChamferedRun[] = []
  for (const group of groups.values()) {
    // Weld the corners that facets share, and note which facet is across each edge.
    let welds = 0
    const corners = group.reduce((sum, run) => sum + run.vertCount, 0)
    if (table.length < 2 * corners) table = new Int32Array(2 << Math.ceil(Math.log2(corners)))
    else table.fill(0)
    const wrap = table.length - 1
    const facets: { run: FighterRun; loop: number[]; tris: number[]; at: number[] }[] = []
    for (const run of group) {
      if (run.slot === 0) continue
      for (let i = 0; i < run.vertCount; i++) {
        const v = run.vertOffset + i
        const x = Math.round(P[v * 3] * GRID),
          y = Math.round(P[v * 3 + 1] * GRID),
          z = Math.round(P[v * 3 + 2] * GRID)
        let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & wrap
        for (; ; slot = (slot + 1) & wrap) {
          const o = table[slot] - 1
          if (o < 0) {
            table[slot] = v + 1
            weld[v] = welds++
            break
          }
          if (
            Math.round(P[o * 3] * GRID) === x &&
            Math.round(P[o * 3 + 1] * GRID) === y &&
            Math.round(P[o * 3 + 2] * GRID) === z
          ) {
            weld[v] = weld[o]
            break
          }
        }
      }
      for (const facet of facetsOf(run)) facets.push({ run, ...facet, at: [0, 0, 0] })
    }
    const soft = new Float32Array(welds * 3)
    const across = new Map<number, number>()
    const edge = (a: number, b: number) => weld[a] * welds + weld[b]
    facets.forEach(({ loop, at }, f) => {
      const n = loop[0] * 3
      loop.forEach((v, i) => {
        for (let k = 0; k < 3; k++) at[k] += P[v * 3 + k] / loop.length
        across.set(edge(v, loop[(i + 1) % loop.length]), f)
        const id = weld[v] * 3
        for (let k = 0; k < 3; k++) soft[id + k] += N[n + k]
      })
    })
    const byRun = new Map<FighterRun, typeof facets>()
    for (const facet of facets) {
      const own = byRun.get(facet.run)
      if (own) own.push(facet)
      else byRun.set(facet.run, [facet])
    }
    for (const run of group) {
      const from = made
      const { vertOffset: first } = run,
        last = first + run.vertCount
      px.set(P.subarray(first * 3, last * 3), from * 3)
      nx.set(N.subarray(first * 3, last * 3), from * 3)
      ux.set(U.subarray(first * 2, last * 2), from * 2)
      for (let v = first; v < last; v++)
        facing[from + v - first] = facingOf(N[v * 3], N[v * 3 + 1], N[v * 3 + 2])
      made += run.vertCount
      const next: ChamferedRun = { ...run, vertOffset: from, lean: run.indices }
      runs.push(next)
      const own = byRun.get(run)
      if (!own) continue
      const indices: number[] = []
      for (const { loop, tris, at } of own) {
        const inner = rim(P, N, loop, at)
        if (!inner) {
          indices.push(...tris)
          continue
        }
        const n = loop[0] * 3
        // How far each edge folds: above zero for a ridge, below for a crease.
        const folds = loop.map((v, i) => {
          const f = across.get(edge(loop[(i + 1) % loop.length], v))
          if (f === undefined) return 0
          const o = facets[f].loop[0] * 3
          const bend = 1 - (N[n] * N[o] + N[n + 1] * N[o + 1] + N[n + 2] * N[o + 2])
          if (bend < 0.012) return 0
          const c = facets[f].at
          const out =
            (c[0] - P[v * 3]) * N[n] + (c[1] - P[v * 3 + 1]) * N[n + 1] + (c[2] - P[v * 3 + 2]) * N[n + 2]
          return (out > 0 ? -1 : 1) * Math.min(1, bend * 2.4)
        })
        if (folds.every((fold) => fold === 0)) {
          indices.push(...tris)
          continue
        }
        const start = made - from
        loop.forEach((v, i) => {
          const weights = inner[i].weights
          for (let k = 0; k < 3; k++) {
            px[made * 3 + k] = inner[i].at[k]
            nx[made * 3 + k] = N[n + k]
          }
          let shade = 0,
            dots = 0
          loop.forEach((w, k) => {
            shade += weights[k] * U[w * 2]
            dots += weights[k] * U[w * 2 + 1]
          })
          facing[made] = facing[from + v - run.vertOffset]
          ux[made * 2] = shade
          ux[made * 2 + 1] = dots
          made++
        })
        // Lean the outer corners toward everything that meets there.
        loop.forEach((v, i) => {
          const local = v - run.vertOffset,
            id = weld[v] * 3
          const length = Math.hypot(soft[id], soft[id + 1], soft[id + 2]) || 1
          for (let k = 0; k < 3; k++) {
            px[made * 3 + k] = P[v * 3 + k]
            nx[made * 3 + k] = soft[id + k] / length
          }
          facing[made] = facing[from + local]
          const fold = (folds[i] + folds[(i + loop.length - 1) % loop.length]) / 2
          ux[made * 2] = U[v * 2] * (1 + fold * (fold > 0 ? LIT : CREASE))
          ux[made * 2 + 1] = U[v * 2 + 1]
          made++
        })
        for (const t of tris) indices.push(start + loop.indexOf(t + run.vertOffset))
        loop.forEach((v, i) => {
          const j = (i + 1) % loop.length
          const a = start + loop.length + i,
            b = start + loop.length + j
          indices.push(a, b, start + j, a, start + j, start + i)
        })
      }
      next.vertCount = made - from
      next.indices = Uint16Array.from(indices)
    }
    yield
  }
  return {
    ...model,
    vertCount: made,
    positions: px.slice(0, made * 3),
    normals: nx.slice(0, made * 3),
    uvs: ux.slice(0, made * 2),
    facing: facing.slice(0, made),
    runs,
  }
}

// Each facet has corners of its own, so it is a run of triangles that share them.
function facetsOf(run: FighterRun) {
  const { indices, vertOffset } = run
  const facets: { loop: number[]; tris: number[] }[] = []
  let tris: number[] = []
  const known = new Uint8Array(run.vertCount)
  const close = () => {
    const loop = outlineOf(tris)
    if (loop) facets.push({ tris, loop: loop.map((v) => v + vertOffset) })
    else facets.push({ tris, loop: tris.slice(0, 3).map((v) => v + vertOffset) })
  }
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]]
    if (tris.length && !known[a] && !known[b] && !known[c]) {
      close()
      tris = []
    }
    tris.push(a, b, c)
    known[a] = known[b] = known[c] = 1
  }
  if (tris.length) close()
  return facets
}
function outlineOf(tris: number[]) {
  const from: number[] = [],
    to: number[] = []
  for (let i = 0; i < tris.length; i++) {
    const a = tris[i],
      b = tris[i % 3 === 2 ? i - 2 : i + 1]
    let inside = false
    for (let k = 0; k < tris.length && !inside; k++)
      inside = tris[k] === b && tris[k % 3 === 2 ? k - 2 : k + 1] === a
    if (inside) continue
    from.push(a)
    to.push(b)
  }
  const loop = [from[0]]
  for (let v = to[0]; v !== from[0]; v = to[from.indexOf(v)]) {
    if (v === undefined || loop.length > from.length) return
    loop.push(v)
  }
  return loop.length === from.length ? loop : undefined
}

// The same outline, drawn in by the width of the rim. Only convex facets with
// room for one get it. `weights` place each corner among the old ones.
function rim(P: Float32Array, N: Float32Array, loop: number[], at: number[]) {
  const count = loop.length
  if (count < 3 || count > 16) return
  const n = loop[0] * 3
  const [a, b, c] = [N[n], N[n + 1], N[n + 2]]
  // A flat frame on the facet.
  let [x, y, z] = Math.abs(a) < 0.8 ? [0, c, -b] : [-c, 0, a]
  const l = Math.hypot(x, y, z)
  x /= l
  y /= l
  z /= l
  const [s, t, r] = [b * z - c * y, c * x - a * z, a * y - b * x]
  const flat = loop.map((v) => {
    const [dx, dy, dz] = [P[v * 3] - at[0], P[v * 3 + 1] - at[1], P[v * 3 + 2] - at[2]]
    return [dx * x + dy * y + dz * z, dx * s + dy * t + dz * r]
  })
  const sides = flat.map((p, i) => {
    const q = flat[(i + 1) % count]
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]]
    const length = Math.hypot(dx, dy)
    // Inward for a loop that runs counterclockwise about the normal.
    return length < 1e-6
      ? undefined
      : { x: -dy / length, y: dx / length, d: (p[0] * dy - p[1] * dx) / length }
  })
  let room = Infinity
  for (const side of sides) {
    if (!side) return
    // The centre is this far inside the edge.
    if (side.d <= 0) return
    room = Math.min(room, side.d)
  }
  const width = Math.min(WIDTH, 0.42 * room)
  if (width < LEAST) return
  const inner = []
  for (let i = 0; i < count; i++) {
    const u = sides[(i + count - 1) % count]!,
      v = sides[i]!
    const turn = u.x * v.y - u.y * v.x
    if (turn < -1e-4) return
    const open = 1 + u.x * v.x + u.y * v.y
    if (open < 0.12) return
    const p = [flat[i][0] + ((u.x + v.x) * width) / open, flat[i][1] + ((u.y + v.y) * width) / open]
    inner.push({
      at: [at[0] + p[0] * x + p[1] * s, at[1] + p[0] * y + p[1] * t, at[2] + p[0] * z + p[1] * r] as [
        number,
        number,
        number,
      ],
      weights: place(p, flat),
    })
  }
  return inner
}
// Mean value coordinates.
function place(p: number[], flat: number[][]) {
  const count = flat.length
  const far = flat.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))
  const half = flat.map((q, i) => {
    const o = flat[(i + 1) % count]
    const [ax, ay, bx, by] = [q[0] - p[0], q[1] - p[1], o[0] - p[0], o[1] - p[1]]
    return Math.tan(Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / 2)
  })
  const weights = far.map((d, i) => (half[i] + half[(i + count - 1) % count]) / Math.max(d, 1e-7))
  const total = weights.reduce((sum, w) => sum + w, 0)
  return weights.map((w) => w / total)
}
