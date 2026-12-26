import { DataTexture, NearestFilter, RedFormat, RepeatWrapping } from 'three'
import { ivec2, screenCoordinate, select, texture } from 'three/tsl'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'

// Grain with no clumps and no gaps. Whatever share of its dots you ask for lies
// evenly over the page, so a rough guess for each pixel looks like fine paper
// and not like dirt or like a weave.
export const blueNoise = look('blueNoise', {
  title: 'Evenly spread grain in steam and in the clouds of the High Court',
  on: true,
  free: true,
  ms: 0,
})
const SIZE = 64
const CELLS = SIZE * SIZE

// Void and cluster, after Robert Ulichney. Each dot in turn goes where the ones
// before it are thinnest. Its number is the level it appears at.
export function evenGrain() {
  const REACH = 7
  const pull: number[] = []
  for (let y = -REACH; y <= REACH; y++)
    for (let x = -REACH; x <= REACH; x++) pull.push(Math.exp(-(x * x + y * y) / (2 * 1.9 ** 2)))
  const near = new Float32Array(CELLS)
  const on = new Uint8Array(CELLS)
  const put = (at: number, sign: number) => {
    on[at] = sign > 0 ? 1 : 0
    const cx = at % SIZE,
      cy = (at / SIZE) | 0
    let k = 0
    for (let y = -REACH; y <= REACH; y++)
      for (let x = -REACH; x <= REACH; x++)
        near[((cy + y + SIZE) % SIZE) * SIZE + ((cx + x + SIZE) % SIZE)] += sign * pull[k++]
  }
  // The most crowded dot, or the emptiest gap.
  const find = (dot: number) => {
    let best = -1
    for (let i = 0; i < CELLS; i++)
      if (on[i] === dot && (best < 0 || (dot ? near[i] > near[best] : near[i] < near[best]))) best = i
    return best
  }
  let seed = 0x1f35
  const first = Math.floor(CELLS / 10)
  for (let n = 0; n < first;) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const at = (seed >>> 8) % CELLS
    if (on[at]) continue
    put(at, 1)
    n++
  }
  // Shake the first few loose until they stand as far apart as they can.
  for (let i = 0; i < CELLS; i++) {
    const crowded = find(1)
    put(crowded, -1)
    const gap = find(0)
    put(gap, 1)
    if (gap === crowded) break
  }
  const rank = new Uint16Array(CELLS)
  const start = on.slice()
  for (let n = first - 1; n >= 0; n--) {
    const at = find(1)
    put(at, -1)
    rank[at] = n
  }
  start.forEach((dot, at) => dot && put(at, 1))
  for (let n = first; n < CELLS; n++) {
    const at = find(0)
    put(at, 1)
    rank[at] = n
  }
  return Uint8Array.from(rank, (r) => (r * 256) / CELLS)
}

let sheet: Shade | undefined
function grain() {
  if (!sheet) {
    const map = new DataTexture(evenGrain(), SIZE, SIZE, RedFormat)
    map.wrapS = map.wrapT = RepeatWrapping
    map.minFilter = map.magFilter = NearestFilter
    map.needsUpdate = true
    sheet = texture(map) as Shade
  }
  return sheet
}
// The grain at a cell of the picture, from 0 to 1.
export const grainAt = (cell: Shade): Shade => grain().load(ivec2(cell).bitAnd(SIZE - 1)).r
export const grainHere = (): Shade => grainAt(screenCoordinate.xy)
// It, or the woven grain that was there before.
export const grainOr = (cell: Shade, woven: Shade): Shade =>
  select(blueNoise.value.greaterThan(0), grainAt(cell), woven)
