import { Vector2, Vector3 } from 'three'
import { Fn, step, uniform, uniformArray, vec3 } from 'three/tsl'
import { pageAt, type Pages } from './pages.ts'
import type { Shade } from './shade.ts'

// Where the pages of a moving floor are. Every texture laid on the court is
// kept as if the floor were whole, and the shaders look it up through these.
// The color of whatever is sewn: the folds, and the boss that sewed them.
export const THREAD = '#43e0c8'
export const floorPages = {
  pages: { value: Array.from({ length: 4 }, () => new Vector2()) },
  // The two seams, and whether the floor is apart.
  seam: uniform(new Vector3()),
}

export function turnPages(p?: Pages) {
  const { pages, seam } = floorPages
  seam.value.set(p?.x ?? 0, p?.z ?? 0, p && !p.whole ? 1 : 0)
  for (let k = 0; k < 4; k++) pages.value[k].set(p?.off[k * 2] ?? 0, p?.off[k * 2 + 1] ?? 0)
}

const pageAt4 = uniformArray(floorPages.pages.value, 'vec2')
const seams = floorPages.seam
// A point of the world on the closed floor. z is 0 over a gap.
export const board = Fn(([p]: [Shade]) => {
  const found = vec3(p, 0).toVar()
  // The page a point lies on is the one whose corner of the seams it is in.
  for (let k = 0; k < 4; k++) {
    const b = p.sub(pageAt4.element(k))
    const side = step(seams.xy, b)
    // The first page that claims a point has it.
    const mine = found.z.lessThan(0.5).and(side.x.add(side.y.mul(2)).sub(k).abs().lessThan(0.5))
    found.assign(mine.select(vec3(b, 1), found))
  }
  return seams.z.lessThan(0.5).select(vec3(p, 1), found)
}).setLayout({ name: 'board', type: 'vec3', inputs: [{ name: 'p', type: 'vec2' }] })
// How far something standing at this point has been carried.
export const carriedAt = Fn(([p]: [Shade]) => p.sub(board(p).xy)).setLayout({
  name: 'carriedAt',
  type: 'vec2',
  inputs: [{ name: 'p', type: 'vec2' }],
})

// The parts of the world where a square of the closed floor is now.
export function strewn(
  p: Pages | undefined,
  left: number,
  top: number,
  span: number,
  put: (x0: number, z0: number, x1: number, z1: number) => void,
) {
  if (!p || p.whole) return put(left, top, left + span, top + span)
  for (let k = 0; k < 4; k++) {
    const x0 = k & 1 ? Math.max(left, p.x) : left,
      x1 = k & 1 ? left + span : Math.min(left + span, p.x)
    const z0 = k & 2 ? Math.max(top, p.z) : top,
      z1 = k & 2 ? top + span : Math.min(top + span, p.z)
    if (x0 >= x1 || z0 >= z1 || pageAt(p, (x0 + x1) / 2, (z0 + z1) / 2) !== k) continue
    put(x0 + p.off[k * 2], z0 + p.off[k * 2 + 1], x1 + p.off[k * 2], z1 + p.off[k * 2 + 1])
  }
}
