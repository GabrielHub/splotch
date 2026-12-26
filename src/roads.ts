import { along, type Spot, type Step } from './curve.ts'
import type { Point } from './model.ts'
import type { Place } from './systems/tower.ts'
import { GRID_HALF, GRID_SIZE, type Layout } from './terrain.ts'

// The streets that cross some courts, from one gate to the one across from it. A
// street finds its own way round whatever stands on the court and round the seal in
// the middle, from the layout alone, so everyone in a room sees the same one. It is
// only drawn: nobody walks faster on it.
export const ROADS: Partial<Record<Place, readonly (readonly [from: number, to: number])[]>> = {
  // Its walls are in the order near, right, far, left.
  'Drowned Quarter': [[0, 2]],
}
export const WIDTH = 1.7
// Keep off the seal, but for a corner of the ring round it.
const SEAL = 5

// The cheapest way over the stones on a grid of metres. Ground near a wall or a
// piece of cover costs more, and ground inside one far more.
function way(map: Layout, from: Point, to: Point): Point[] {
  const size = GRID_SIZE * 2
  const key = (x: number, z: number) => (x + size / 2) * size + z + size / 2
  const open = (x: number, z: number) => {
    const i = Math.round(x / 2) + GRID_HALF,
      j = Math.round(z / 2) + GRID_HALF
    const stone = map.tileGrid[i * GRID_SIZE + j]
    return !!stone && stone.gate === undefined
  }
  const cost = (x: number, z: number) => {
    let most = Math.hypot(x, z) < SEAL ? 9 : 0
    for (const { block: b, cos, sin, hw, hd } of map.structMeta) {
      if (b.kind === 'wall') continue
      const dx = x - b.x,
        dz = z - b.z
      const away = Math.hypot(
        Math.max(0, Math.abs(dx * cos - dz * sin) - hw),
        Math.max(0, Math.abs(dx * sin + dz * cos) - hd),
      )
      most = Math.max(most, away < WIDTH / 2 + 0.2 ? 30 : away < WIDTH ? 2 : 0)
    }
    // Stay a stone off the rim, or a bend cuts its corner.
    for (const [u, v] of [
      [2, 0],
      [-2, 0],
      [0, 2],
      [0, -2],
    ])
      if (!open(x + u, z + v)) most = Math.max(most, 6)
    return 1 + most
  }
  const start = { x: Math.round(from.x), z: Math.round(from.z) }
  const goal = { x: Math.round(to.x), z: Math.round(to.z) }
  const best = new Map([[key(start.x, start.z), 0]])
  const back = new Map<number, Point>()
  const line = [{ ...start, far: 0 }]
  while (line.length) {
    // The grid is small and this runs once a court, so look through all of it.
    let least = 0
    for (let i = 1; i < line.length; i++) if (line[i].far < line[least].far) least = i
    const [here] = line.splice(least, 1)
    if (here.x === goal.x && here.z === goal.z) break
    if (here.far > best.get(key(here.x, here.z))!) continue
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) {
        const x = here.x + u,
          z = here.z + v
        if ((!u && !v) || !open(x, z)) continue
        const far = here.far + Math.hypot(u, v) * cost(x, z)
        if (far >= (best.get(key(x, z)) ?? Infinity)) continue
        best.set(key(x, z), far)
        back.set(key(x, z), here)
        line.push({ x, z, far })
      }
  }
  const found: Point[] = [goal]
  while (back.has(key(found[0].x, found[0].z)) && (found[0].x !== start.x || found[0].z !== start.z))
    found.unshift(back.get(key(found[0].x, found[0].z))!)
  return found
}

const BEND = 3
export function roads(map: Layout, place: Place | undefined, every: number): Step[][] {
  return ((place && ROADS[place]) || []).map(([a, b]) => {
    const [from, to] = [map.walls[a], map.walls[b]]
    // Start on the stone in front of the gate, and go straight in for a moment.
    const inside = ({ x, z }: Point, by: number) =>
      Math.abs(x) > Math.abs(z) ? { x: x - Math.sign(x) * by, z } : { x, z: z - Math.sign(z) * by }
    const [first, last] = [inside(from, 3), inside(to, 3)]
    const path = way(map, first, last)
    // A bend every few metres is enough to go by. The curve rounds off the rest.
    const clear = (p: Point) => [first, last].every((q) => Math.hypot(p.x - q.x, p.z - q.z) > 2.2)
    const bends = path.filter((p, i) => i % BEND === 0 && clear(p))
    const points = [inside(from, 0.9), first, ...bends, last, inside(to, 0.9)]
    return along(
      points.map(({ x, z }): Spot => [x, 0, z]),
      every,
    )
  })
}
