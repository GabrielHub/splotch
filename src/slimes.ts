// Bodies made of jelly: Dollop and the four slimes it is made of. One smooth
// dome each, with a face on the skin and the rest seen through it. What
// tells the small ones apart is on their heads, so they read without color.
import { Vector3 } from 'three'
import { ink, light, scale, shell, white, type Carving, type V } from './beasts'
import type { SLIMES } from './systems/bosses/dollop'

export type SlimeKind = (typeof SLIMES)[number] | 'dollop'
const sides = [-1, 1]

// The skin's own outline, from the foot up. It sags at the bottom.
const skirt: [number, number][] = [
  [0, 0.44],
  [0.03, 0.581],
  [0.1, 0.647],
  [0.2, 0.651],
  [0.34, 0.625],
  [0.5, 0.572],
  [0.64, 0.497],
  [0.76, 0.4],
  [0.85, 0.29],
]
function body(m: Carving, top: [number, number][]) {
  m.joint('body', [0, 0, 0])
  // Closed underneath, or the sun shines through it and its shadow is a ring.
  m.lathe(shell, [[0.004, 0], [0.004, 0.43], ...skirt, ...top], 26)
}
// How far out the skin is at a height, for setting a face into it.
function skin(y: number) {
  const i = Math.max(
    1,
    skirt.findIndex(([h]) => h >= y),
  )
  const [a, r] = skirt[i - 1],
    [b, s] = skirt[i]
  return r + ((s - r) * (y - a)) / (b - a)
}
function eyes(m: Carving, x: number, y: number, r: number) {
  const z = Math.sqrt(skin(y) ** 2 - x * x)
  m.joint('mask', [0, y, z])
  for (const s of sides) {
    m.gem(ink, s * x, y, z - 0.005, r, r * 1.3, 0.06, 12)
    m.gem(white, s * x - r * 0.26, y + r * 0.5, z + 0.05, r * 0.36, r * 0.42, 0.025, 8)
  }
  return z
}
function face(m: Carving) {
  const z = eyes(m, 0.22, 0.48, 0.125)
  m.gem(ink, 0, 0.32, z + 0.09, 0.085, 0.04, 0.03, 8)
}

function tideslime(m: Carving) {
  // The top runs up into the tip of a drop.
  body(m, [
    [0.94, 0.21],
    [1.05, 0.12],
    [1.17, 0.05],
    [1.27, 0],
  ])
  face(m)
  m.joint('crown', [0, 0.9, 0])
  for (const [x, y, z, r] of [
    [0.36, 1.06, 0.06, 0.08],
    [-0.33, 1.16, -0.02, 0.055],
  ])
    m.gem(light, x, y, z, r, r * 1.35, r, 8)
}
const cap: [number, number][] = [
  [0.905, 0.2],
  [0.93, 0.09],
  [0.935, 0],
]
function emberslime(m: Carving) {
  body(m, cap)
  face(m)
  // Three licks of flame, the middle one tallest.
  m.joint('crown', [0, 0.86, 0])
  m.horn(light, [0, 0.84, 0, 0.17], [0.05, 1.06, 0, 0.15], [-0.03, 1.28, 0, 0.09], [0.07, 1.5, 0, 0])
  for (const s of sides)
    m.horn(
      scale,
      [s * 0.17, 0.82, 0, 0.12],
      [s * 0.29, 1, 0, 0.1],
      [s * 0.27, 1.14, 0, 0.055],
      [s * 0.36, 1.27, 0, 0],
    )
}
function sparkslime(m: Carving) {
  body(m, cap)
  face(m)
  // Two bent wires with a point at the end of each.
  m.joint('crown', [0, 0.88, 0])
  for (const s of sides) {
    m.horn(
      ink,
      [s * 0.13, 0.86, 0, 0.045],
      [s * 0.33, 1.05, 0, 0.045],
      [s * 0.19, 1.17, 0, 0.045],
      [s * 0.41, 1.37, 0, 0.045],
    )
    m.gem(light, s * 0.43, 1.41, 0, 0.13, 0.13, 0.13, 4)
  }
}
function rootslime(m: Carving) {
  body(m, cap)
  face(m)
  // A sprout with two broad leaves.
  m.joint('crown', [0, 0.9, 0])
  m.horn(scale, [0, 0.88, 0, 0.05], [0.02, 1.08, 0, 0.04], [0, 1.2, 0, 0.035])
  for (const s of sides)
    m.blade(
      light,
      [0, 1.17, 0],
      [s * 0.2, 1.4, 0.04],
      [s * 0.52, 1.43, 0.02],
      [s * 0.42, 1.2, 0.08],
      [s * 0.2, 1.1, 0.06],
    )
}
function dollop(m: Carving) {
  // Piped in one go, with a curl left standing where the last of it broke off.
  body(m, [
    [0.92, 0.25],
    [1, 0.17],
    [1.06, 0.12],
  ])
  m.joint('crown', [0, 1, 0])
  m.horn(
    shell,
    [0, 0.98, 0, 0.17],
    [0, 1.1, 0, 0.115],
    [0.03, 1.22, 0, 0.08],
    [0.1, 1.31, 0, 0.055],
    [0.19, 1.33, 0, 0.032],
    [0.25, 1.28, 0, 0],
  )
  // Small eyes set wide make the rest of it bigger.
  const z = eyes(m, 0.3, 0.6, 0.062)
  m.joint('jaw', [0, 0.4, z])
  const mouth = Math.sqrt(skin(0.4) ** 2 - 0.01)
  m.gem(ink, 0, 0.4, mouth - 0.01, 0.17, 0.1, 0.055, 14)
  m.gem(scale, 0, 0.36, mouth + 0.03, 0.1, 0.04, 0.03, 10)
  // Runs that never finished running.
  m.joint('drips', [0, 0, 0])
  for (const [a, y, r] of [
    [0.9, 0.24, 0.07],
    [2.3, 0.3, 0.09],
    [3.9, 0.26, 0.08],
    [5.2, 0.34, 0.06],
  ]) {
    const out = skin(y)
    m.gem(shell, Math.sin(a) * out, y, Math.cos(a) * out, r, r * 1.7, r, 10)
  }
}
export const slimes = { dollop, tideslime, emberslime, sparkslime, rootslime }

// Round off the skin. Everything carved is cut in flat facets, and jelly
// has none.
type Model = ReturnType<Carving['finish']>
export function jelly(model: Model): Model {
  const { position, normal, art } = model.geometry.attributes
  const sums = new Map<string, Vector3>()
  const at = (i: number) => {
    const p: V = [position.getX(i), position.getY(i), position.getZ(i)]
    return p.map((n) => Math.round(n * 1000)).join()
  }
  const soft = (i: number) => art.getX(i) === shell
  for (let i = 0; i < position.count; i++) {
    if (!soft(i)) continue
    const key = at(i)
    const sum = sums.get(key) ?? new Vector3()
    sum.x += normal.getX(i)
    sum.y += normal.getY(i)
    sum.z += normal.getZ(i)
    sums.set(key, sum)
  }
  for (const sum of sums.values()) sum.normalize()
  for (let i = 0; i < position.count; i++) {
    if (!soft(i)) continue
    const { x, y, z } = sums.get(at(i))!
    normal.setXYZ(i, x, y, z)
    // The bands of a turned body are shaded in steps. Jelly is one shade.
    art.setY(i, 1)
  }
  return model
}
