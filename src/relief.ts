import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'
import {
  clamp,
  dFdx,
  dFdy,
  floor,
  Fn,
  fract,
  mix,
  sin,
  smoothstep,
  texture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { patches } from './grain.ts'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'

// The grain of the stone, which only the light of a spell can pick out. The sun
// is drawn in broad flat bands and leaves it alone.
export const grained = look('relief', {
  title: 'Spells rake across the grain of the stone',
  on: true,
  ms: 0.3,
  // How deep the cuts seem.
  amount: 0.55,
})

const SIZE = 256
// Metres that the picture covers before it starts again.
const TILE = 2.6

// The height of one tile, from 0 to 1, that meets itself at every side: shallow
// strokes of a chisel, each with a tilt of its own, and a scatter of pits.
export function chiseled(size = SIZE) {
  const roll = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1
  const high = new Float32Array(size * size).fill(0.5)
  const near = (d: number) => d - Math.round(d)
  for (let n = 0; n < 110; n++) {
    const [x, y, turn] = [roll(n), roll(n + 300), roll(n + 600) * 0.9 - 0.45 + (n % 3 ? 0 : 1.2)]
    const [long, wide] = [0.05 + 0.08 * roll(n + 900), 0.022 + 0.03 * roll(n + 1200)]
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const reach = Math.ceil((long + wide) * size)
    const [cx, cy] = [Math.round(x * size), Math.round(y * size)]
    for (let j = -reach; j <= reach; j++)
      for (let i = -reach; i <= reach; i++) {
        const [u, v] = [(cx + i) / size, (cy + j) / size]
        const [dx, dy] = [near(u - x), near(v - y)]
        const [a, b] = [(dx * c + dy * s) / long, (dy * c - dx * s) / wide]
        const inside = Math.max(Math.abs(a), Math.abs(b))
        if (inside > 1) continue
        // Deep at one long side and level with the stone at the other.
        const at = ((cy + j + size) % size) * size + ((cx + i + size) % size)
        high[at] = Math.min(high[at], 0.5 - 0.42 * (0.5 - b * 0.5) * Math.min(1, (1 - inside) * 5))
      }
  }
  for (let n = 0; n < 520; n++) {
    const [x, y, r] = [roll(n + 2000), roll(n + 3000), 1 + 2.6 * roll(n + 4000) ** 3]
    const [cx, cy] = [Math.round(x * size), Math.round(y * size)]
    for (let j = -4; j <= 4; j++)
      for (let i = -4; i <= 4; i++) {
        const at = ((cy + j + size) % size) * size + ((cx + i + size) % size)
        high[at] -= 0.3 * Math.max(0, 1 - Math.hypot(i, j) / r)
      }
  }
  return high
}
// Its slopes in red and green, how rough it is in blue and how open in alpha.
// Worn high places have been polished by boots, and the bottom of a cut hasn't.
function cut() {
  const high = chiseled()
  const data = new Uint8Array(SIZE * SIZE * 4)
  const at = (i: number, j: number) => high[((j + SIZE) % SIZE) * SIZE + ((i + SIZE) % SIZE)]
  for (let j = 0, o = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++, o += 4) {
      const [here, x, y] = [at(i, j), at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)]
      const around = (at(i - 3, j) + at(i + 3, j) + at(i, j - 3) + at(i, j + 3)) / 4
      data[o] = 127.5 + 127.5 * Math.max(-1, Math.min(1, x * 7))
      data[o + 1] = 127.5 + 127.5 * Math.max(-1, Math.min(1, y * 7))
      data[o + 2] = 255 * Math.max(0, Math.min(1, 1.2 - here * 1.5))
      data[o + 3] = 255 * Math.max(0, Math.min(1, 1 - 2.2 * Math.max(0, around - here)))
    }
  const map = new DataTexture(data, SIZE, SIZE)
  map.wrapS = map.wrapT = RepeatWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}
let map: DataTexture | undefined

// The grain at a spot on a face, given in metres: two slopes, how rough it is and
// how open. Two pieces of the picture, each from a place of its own, change over
// along a wandering line, so that the eye never finds where it repeats. The same
// picture again, much smaller, is the fine tooth of the stone up close.
export const grain = Fn(([at]: Shade[]) => {
  const picture = texture((map ??= cut())) as Shade
  const [px, py] = [dFdx(at).toVar(), dFdy(at).toVar()]
  const read = (move: Shade, size: number): Shade =>
    picture.sample(at.mul(size).add(move)).grad(px.mul(size), py.mul(size))
  const which = patches(at.mul(0.23)).mul(9).toVar()
  const cell = floor(which).toVar()
  const place = (n: Shade): Shade => fract(sin(vec2(n.mul(3.1), n.mul(7.7)).add(0.7)).mul(437.5))
  const one = read(place(cell), 1 / TILE).toVar()
  const two = read(place(cell.add(1)), 1 / TILE)
  const turn = smoothstep(0.3, 0.7, fract(which).add(one.a.sub(0.5).mul(0.25)))
  const broad = mix(one, two, turn).toVar()
  const fine = read(vec2(0.37, 0.71), 4.3 / TILE).toVar()
  const slopes = broad.xy.sub(0.5).mul(2).add(fine.xy.sub(0.5).mul(0.9))
  return vec4(
    slopes,
    clamp(broad.z.add(fine.z.sub(0.5).mul(0.5)), 0, 1),
    broad.w.mul(fine.w.mul(0.4).add(0.6)),
  )
})
// Light that comes in low can't reach the bottom of a cut that is hardly open.
export const pried = (facing: Shade, open: Shade): Shade =>
  clamp(facing.add(open.mul(open).mul(2.6)).sub(1), 0, 1)

// The face bent by its grain. `side` and `up` are the ways that the two numbers
// of `at` run, as the camera sees them.
export const bent = (normal: Shade, side: Shade, up: Shade, slopes: Shade): Shade =>
  normal.sub(vec3(side.mul(slopes.x).add(up.mul(slopes.y))).mul(grained.strength))
