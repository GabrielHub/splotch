import type { Point } from './model.ts'

// The poses of a floor cut into four pages. Pure data, shared by the rules,
// the wire, prediction and the renderer.
//
// A move goes from one pose to another. `t` is how many seconds of it have
// run. `wait` and `turn` belong to the match that schedules them.
export type Shift = { from: number; to: number; t: number; wait?: number; turn?: number }
export const REST = 0
// Still in place, but shaking: the warning before they part.
export const LOOSE = 1
export const PART = 2
// Closed in a hurry.
export const PULL = 7
export const SLIDES = [3, 4, 5, 6] as const

// Half the width of the gap between two parted pages, and how far they slide.
const GAP = 1.3
const SLIDE = 3.6
const SECONDS = [2.1, 1.7, 1.9, 2.7, 2.7, 2.7, 2.7, 0.42]
export const seconds = (s: Shift) => SECONDS[s.to]

// A body this far under the floor has missed it.
export const FALL_OFF = 0.5

// Something lying on a page while the floor is apart: which page, how far it
// has moved from home, and where the seams are when the floor is whole.
export type Raft = { page: number; x: number; z: number; sx?: number; sz?: number }

// Offsets of the four pages. Bit 0 is the east half, bit 1 the south half.
const POSES = SECONDS.map((_, pose) => {
  const off: number[] = []
  for (let k = 0; k < 4; k++) {
    const x = k & 1 ? 1 : -1,
      z = k & 2 ? 1 : -1
    if (pose < 2 || pose === PULL) off.push(0, 0)
    else
      off.push(
        x * GAP + (pose === 3 ? -z : pose === 4 ? z : 0) * SLIDE,
        z * GAP + (pose === 5 ? -x : pose === 6 ? x : 0) * SLIDE,
      )
  }
  return off
})

export const rolled = (s?: Shift, dt = 0): Shift =>
  s ? { ...s, t: Math.min(seconds(s), s.t + dt) } : { from: REST, to: REST, t: SECONDS[REST] }
export const placed = (s: Shift) => s.t >= seconds(s)
const shut = (pose: number) => pose < 2 || pose === PULL
// Whether the floor is one piece.
export const settled = (s: Shift) => shut(s.to) && (shut(s.from) || placed(s))
export const shaking = (s: Shift) => (s.to === LOOSE ? Math.min(1, s.t / 0.5) : 0)

// The seams, and where each page is now.
export type Pages = { x: number; z: number; off: number[]; whole: boolean; speed: number[] }

export function pose(pages: Pick<Pages, 'off'> & Partial<Pages>, s: Shift) {
  const span = seconds(s)
  const u = Math.min(1, s.t / span)
  // The closing slam only gathers speed.
  const f = s.to === PULL ? u * u : u * u * u * (u * (6 * u - 15) + 10)
  const v = u >= 1 ? 0 : (s.to === PULL ? 2 * u : 30 * u * u * (1 - u) * (1 - u)) / span
  const a = POSES[s.from],
    b = POSES[s.to]
  for (let i = 0; i < 8; i++) {
    pages.off[i] = a[i] + (b[i] - a[i]) * f
    if (pages.speed) pages.speed[i] = (b[i] - a[i]) * v
  }
  pages.whole = settled(s)
}

// Codecs send what lies on a page by its place on the closed floor, so a
// page that carries it costs nothing.
export const ashore = <T extends Point & { raft?: Raft }>(o: T): T =>
  o.raft ? { ...o, x: o.x - o.raft.x, z: o.z - o.raft.z } : o
export function afloat<T extends Point & { raft?: Raft }>(o: T, off: readonly number[]): T {
  if (!o.raft) return { ...o }
  const k = o.raft.page
  const x = off[k * 2],
    z = off[k * 2 + 1]
  return { ...o, x: o.x + x, z: o.z + z, raft: { page: k, x, z } }
}
export const offsets = (s?: Shift) => {
  const off = Array.from({ length: 8 }, () => 0)
  if (s) pose({ off }, s)
  return off
}

// The page a stone belongs to, by its place on the closed floor.
export const pageAt = (p: Pick<Pages, 'x' | 'z'>, hx: number, hz: number) =>
  (hx > p.x ? 1 : 0) + (hz > p.z ? 2 : 0)

// The page over a point of the world, or -1 where they have parted.
export function pageOver(p: Pages, x: number, z: number) {
  for (let k = 0; k < 4; k++) if (pageAt(p, x - p.off[k * 2], z - p.off[k * 2 + 1]) === k) return k
  return -1
}

// The same point on the closed floor.
export function closed(p: Pages, at: Point): Point {
  const k = pageOver(p, at.x, at.z)
  return k < 0 ? { x: at.x, z: at.z } : { x: at.x - p.off[k * 2], z: at.z - p.off[k * 2 + 1] }
}
