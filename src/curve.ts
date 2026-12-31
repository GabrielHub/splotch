// A line through a few points, walked in even steps. Whatever is laid in a row
// uses it: a pipe is swept along one, a chain hangs from one, and a railing or a
// road stands its pieces on the steps.
export type Spot = readonly [x: number, y: number, z: number]
export type Step = {
  at: Spot
  // The way on from here, one metre long, and the way across it on the level.
  on: Spot
  across: readonly [x: number, z: number]
  // Metres walked so far.
  far: number
  // How to turn a piece modelled along x so that it lies along the line.
  yaw: number
}

const length = (a: Spot, b: Spot) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
// The curve goes through every point, and never loops or overshoots between two
// that stand close together: Catmull and Rom's, with its knots spread by the root
// of the distance.
function between(a: Spot, b: Spot, c: Spot, d: Spot, t: number): Spot {
  const gap = (p: Spot, q: Spot) => Math.max(1e-4, Math.sqrt(length(p, q)))
  const t1 = gap(a, b),
    t2 = t1 + gap(b, c),
    t3 = t2 + gap(c, d)
  const s = t1 + (t2 - t1) * t
  const mix = (p: Spot, q: Spot, from: number, to: number): Spot => {
    const k = (s - from) / (to - from)
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]
  }
  const [ab, bc, cd] = [mix(a, b, 0, t1), mix(b, c, t1, t2), mix(c, d, t2, t3)]
  return mix(mix(ab, bc, 0, t2), mix(bc, cd, t1, t3), t1, t2)
}

const FINE = 24
// Walk a line through the points in steps as near to `every` metres as fit it whole.
// A closed one comes back to its first point, which isn't given twice.
export function along(points: readonly Spot[], every: number, closed = false): Step[] {
  const n = points.length
  const past = (a: Spot, b: Spot): Spot => [2 * a[0] - b[0], 2 * a[1] - b[1], 2 * a[2] - b[2]]
  const point = (i: number): Spot => {
    if (closed) return points[(i + n) % n]
    if (i < 0) return past(points[0], points[1])
    return i < n ? points[i] : past(points[n - 1], points[n - 2])
  }
  const line: Spot[] = [points[0]]
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let k = 1; k <= FINE; k++)
      line.push(between(point(i - 1), point(i), point(i + 1), point(i + 2), k / FINE))
  const walked = [0]
  for (let i = 1; i < line.length; i++) walked.push(walked[i - 1] + length(line[i - 1], line[i]))
  const whole = walked.at(-1)!
  const count = Math.max(1, Math.round(whole / every))
  const steps: Step[] = []
  for (let s = 0, i = 0; s <= count; s++) {
    if (closed && s === count) break
    const far = (whole * s) / count
    while (i < line.length - 2 && walked[i + 1] < far) i++
    const [a, b] = [line[i], line[i + 1]]
    const d = Math.max(1e-6, length(a, b))
    const k = (far - walked[i]) / d
    const on: Spot = [(b[0] - a[0]) / d, (b[1] - a[1]) / d, (b[2] - a[2]) / d]
    const flat = Math.hypot(on[0], on[2]) || 1
    steps.push({
      at: [a[0] + on[0] * k * d, a[1] + on[1] * k * d, a[2] + on[2] * k * d],
      on,
      across: [-on[2] / flat, on[0] / flat],
      far,
      yaw: Math.atan2(-on[2], on[0]),
    })
  }
  return steps
}

// What hangs between two points, `slack` metres lower in the middle.
export function hung(a: Spot, b: Spot, slack: number, points = 7): Spot[] {
  return Array.from({ length: points }, (_, i): Spot => {
    const t = i / (points - 1)
    const [x, y, z] = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t)
    return [x, y - slack * 4 * t * (1 - t), z]
  })
}
