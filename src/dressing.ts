import { along, hung, type Spot, type Step } from './curve.ts'
import { look } from './looks.ts'
import { Face, Sculpt, type V } from './stands.ts'
import type { Place } from './systems/tower.ts'

// What runs in a line beyond the rim of a court: mains, railings and chains. Each
// stage's are cut as one part that never moves, so they cost one draw.
export const dressing = look('dressing', {
  title: 'Pipes, railings and chains beyond the rim',
  on: true,
  free: true,
  ms: 0,
})

const cross = (a: Spot, b: Spot): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
// A loop of corners round a line that runs `on` through a point. `w` is how far it
// reaches to the sides and `h` up and down.
function loop(
  at: Spot,
  on: Spot,
  across: readonly [number, number],
  w: number,
  h: number,
  sides: number,
): V[] {
  const e: Spot = [across[0], 0, across[1]]
  const up = cross(on, e)
  return Array.from({ length: sides }, (_, i): V => {
    const a = ((i + 0.5) * 2 * Math.PI) / sides
    // Four corners make a square bar, so push them out to its full width.
    const out = sides === 4 ? Math.SQRT2 : 1
    const [u, v] = [w * out * Math.cos(a), h * out * Math.sin(a)]
    return [at[0] + e[0] * u + up[0] * v, at[1] + up[1] * v, at[2] + e[2] * u + up[2] * v]
  })
}
type Way = readonly Step[]
const last = <T>(list: readonly T[]) => list[list.length - 1]

// A round pipe along a line, with a collar every few steps.
function pipe(m: Sculpt, way: Way, r: number, gray: number, collar: number) {
  const rings = way.map((s) => loop(s.at, s.on, s.across, r, r, 10))
  for (let i = 1; i < rings.length; i++) m.join(rings[i - 1], rings[i], gray)
  m.face(rings[0].toReversed(), 40)
  m.face(last(rings), 40)
  way.forEach((s, i) => {
    if (i % collar) return
    const end = (d: number): Spot => [s.at[0] + s.on[0] * d, s.at[1] + s.on[1] * d, s.at[2] + s.on[2] * d]
    const [low, high] = [-0.3, 0.3].map((d) => loop(end(d), s.on, s.across, r * 1.28, r * 1.28, 10))
    const shade = i % (2 * collar) ? 44 : 214
    m.join(low, high, shade, i % (2 * collar) ? Face.stone : Face.dye)
    m.face(low.toReversed(), shade * 0.6)
    m.face(high, shade)
  })
}
// A square bar from one spot to another.
function bar(
  m: Sculpt,
  a: Spot,
  b: Spot,
  across: readonly [number, number],
  w: number,
  h: number,
  gray: number,
  style?: number,
) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  const on: Spot = [(b[0] - a[0]) / d, (b[1] - a[1]) / d, (b[2] - a[2]) / d]
  const [low, high] = [a, b].map((p) => loop(p, on, across, w / 2, h / 2, 4))
  m.join(low, high, gray, style)
  m.face(low.toReversed(), gray * 0.7)
  m.face(high, Math.min(255, gray * 1.2), style)
}
// Posts on the steps of a line and two rails between them. Some are missing.
function railing(m: Sculpt, way: Way, tall: number, lost: (i: number) => boolean) {
  const over = ([x, y, z]: Spot, up: number): Spot => [x, y + up, z]
  way.forEach((s, i) => {
    if (lost(i)) return
    bar(m, over(s.at, -0.2), over(s.at, tall), s.across, 0.2, 0.2, 52)
    bar(m, over(s.at, tall), over(s.at, tall + 0.22), s.across, 0.34, 0.34, 226, Face.dye)
    const next = way[i + 1]
    if (!next || lost(i + 1)) return
    for (const [up, gray] of [
      [tall * 0.45, 96],
      [tall * 0.88, 206],
    ])
      bar(m, over(s.at, up), over(next.at, up), s.across, 0.1, 0.12, gray)
  })
}
// Links turned a quarter from one to the next, along whatever hangs there.
function chain(m: Sculpt, a: Spot, b: Spot, slack: number) {
  const way = along(hung(a, b, slack), 0.42)
  way.forEach((s, i) => {
    const next = way[i + 1]
    if (next) bar(m, s.at, next.at, s.across, i % 2 ? 0.3 : 0.1, i % 2 ? 0.1 : 0.3, i % 2 ? 60 : 150)
  })
}
// Spots round the court, by angle from the near side. See surroundings.ts.
const round = (a: number, r: number, y: number): Spot => [Math.sin(a) * r, y, Math.cos(a) * r]
const arc = (from: number, to: number, n: number, at: (a: number, i: number) => Spot) =>
  Array.from({ length: n }, (_, i) => at(from + ((to - from) * i) / (n - 1), i))

const PARTS: Partial<Record<Place, () => Sculpt>> = {
  // Two mains that climb over and under each other round the back of the hall.
  Spillway() {
    const m = new Sculpt()
    const low = arc(1.45, 4.83, 12, (a, i) => round(a, 25 + (i % 2) * 1.6, -4.4 + (i % 3) * 0.9))
    const high = arc(1.7, 4.6, 10, (a, i) => round(a, 25.6 - (i % 2) * 2.2, -2.2 - (i % 2) * 2.6))
    pipe(m, along(low, 1.4), 0.95, 150, 4)
    pipe(m, along(high, 1.1), 0.46, 188, 5)
    return m
  },
  // The quay the street ended at, and the chains its lamps were hung by.
  'Drowned Quarter'() {
    const m = new Sculpt()
    const edge = arc(1.5, 4.78, 13, (a, i) => round(a, 24.4 + (i % 2) * 0.7, -3.1))
    const way = along(edge, 1.5)
    for (const [i, s] of way.entries()) {
      const next = way[i + 1]
      const foot = ([x, y, z]: Spot): Spot => [x, y - 0.55, z]
      if (next) bar(m, foot(s.at), foot(next.at), s.across, 1.5, 0.7, i % 3 ? 122 : 158)
    }
    railing(m, way, 1.25, (i) => i % 11 === 6 || i % 17 === 3)
    // From the head of each lamp to the houses behind it.
    for (const [i, a] of [1.75, 2.32, 2.82, 3.46, 3.96, 4.53].entries())
      chain(m, round(a, 19.6, 1.9), round(a + (i % 2 ? 0.1 : -0.1), 28, 1.6), 1.7)
    return m
  },
}
export const dressed = (place: Place) => !!PARTS[place]
export const dress = (place: Place) => PARTS[place]!().geometry()

// A worn stone of a street, and the kerb along it, both lying along x.
export function sett() {
  const m = new Sculpt()
  m.join(m.ring(0, 0, 0, 0.62, 0.4, 0.05), m.ring(0, 0.03, 0, 0.56, 0.34, 0.07), 90)
  m.face(m.ring(0, 0.03, 0, 0.56, 0.34, 0.07), 214)
  return m.geometry()
}
export function kerb() {
  const m = new Sculpt()
  m.join(m.ring(0, 0, 0, 1, 0.24, 0.03), m.ring(0, 0.07, 0, 0.94, 0.18, 0.03), 40)
  m.face(m.ring(0, 0.07, 0, 0.94, 0.18, 0.03), 150)
  return m.geometry()
}
