import { ClampToEdgeWrapping, Data3DTexture, LinearFilter } from 'three'

// A table of what each color turns into. One look into it costs a shader the
// same however much was done to the colors, so all of that is worked out here.

type Rgb = [number, number, number]
type Grade = { name: string; turn: (c: Rgb) => Rgb }
// Entries along each side.
export const SIDE = 17

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const toLight = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const toPaper = (x: number) => (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055)
const each = (c: Rgb, f: (x: number, k: number) => number) => c.map(f) as Rgb
const times = (m: number[], c: Rgb): Rgb => [
  m[0] * c[0] + m[1] * c[1] + m[2] * c[2],
  m[3] * c[0] + m[4] * c[1] + m[5] * c[2],
  m[6] * c[0] + m[7] * c[1] + m[8] * c[2],
]
const gray = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

// How much each kind of cone in the eye answers to a color, and back again.
const CONES = [0.31399, 0.63951, 0.0465, 0.15537, 0.7579, 0.0867, 0.01775, 0.10944, 0.87257]
const COLORS = [5.47221, -4.64196, 0.16963, -1.12524, 2.29317, -0.16789, 0.0298, -0.19318, 1.16365]
// What is left of a color for somebody without one kind of cone (Viénot, 1999).
const MISSING = {
  red: [0, 1.05118294, -0.05116099, 0, 1, 0, 0, 0, 1],
  green: [1, 0, 0, 0.9513092, 0, 0.04866992, 0, 0, 1],
  blue: [1, 0, 0, 0, 1, 0, -0.86744736, 1.86727089, 0],
}
// Move what such an eye would lose into colors that it can tell apart.
const spread = (kind: keyof typeof MISSING) => (c: Rgb) => {
  const light = each(c, toLight)
  const seen = times(COLORS, times(MISSING[kind], times(CONES, light)))
  const [r, g, b] = each(light, (x, k) => x - seen[k])
  const shift: Rgb = kind === 'blue' ? [r + 0.7 * b, g + 0.7 * b, 0] : [0, g + 0.7 * r, b + 0.7 * r]
  const moved = each(light, (x, k) => clamp(x + shift[k]))
  // Keep it as dark to that eye as it was. A warning in red has to stand out
  // from the paper by more than its color.
  const bright = (c: Rgb) => Math.max(1e-4, gray(times(COLORS, times(MISSING[kind], times(CONES, c)))))
  const scale = Math.min(1, bright(light) / bright(moved))
  return each(moved, (x) => toPaper(x * scale))
}

// Pull shadows to one color and bright parts to another, and trim the colors.
const split = (shade: Rgb, bright: Rgb, color: number) => (c: Rgb) => {
  const y = gray(c)
  return each(c, (x, k) => clamp((y + (x - y) * color) * (shade[k] + (bright[k] - shade[k]) * y)))
}

// Chosen by number in the lab, from 1.
export const GRADES: Grade[] = [
  { name: 'warm press', turn: split([1.02, 0.96, 1.06], [1.02, 1, 0.94], 1.06) },
  { name: 'cold press', turn: split([0.9, 0.98, 1.14], [0.96, 0.99, 1.03], 0.94) },
  { name: 'old newsprint', turn: split([1.12, 1, 0.86], [1, 0.965, 0.87], 0.55) },
  { name: 'for eyes that miss red', turn: spread('red') },
  { name: 'for eyes that miss green', turn: spread('green') },
  { name: 'for eyes that miss blue', turn: spread('blue') },
]

// The color of daylight, or of a lamp, at so many kelvin (CIE and Kim, 2002).
function white(kelvin: number): Rgb {
  const t = Math.min(15000, Math.max(2000, kelvin))
  const at = (a: number, b: number, c: number, d: number) => a / t ** 3 + b / t ** 2 + c / t + d
  const x =
    t < 4000
      ? at(-0.2661239e9, -0.234358e6, 0.8776956e3, 0.17991)
      : at(-3.0258469e9, 2.1070379e6, 0.2226347e3, 0.24039)
  const y =
    t < 2222
      ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
      : t < 4000
        ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483
  const [X, Z] = [x / y, (1 - x - y) / y]
  return times([3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057], [X, 1, Z])
}
// Light the page with a lamp of that color in place of daylight, as bright as
// before. 6500 changes nothing.
export function balance(kelvin: number) {
  const [lamp, day] = [times(CONES, white(kelvin)), times(CONES, white(6500))]
  const tint = (c: Rgb) =>
    times(
      COLORS,
      each(times(CONES, c), (x, k) => (x * lamp[k]) / day[k]),
    )
  const lift = 1 / gray(tint([1, 1, 1]))
  return (c: Rgb) => each(tint(each(c, toLight)), (x) => toPaper(clamp(x * lift)))
}

// Blue is the slowest to change, as the graphics card has it.
export function fill(table: Uint8Array, grade: number, kelvin: number) {
  const { turn } = GRADES[Math.round(grade) - 1] ?? { turn: (c: Rgb) => c }
  const tint = kelvin === 6500 ? (c: Rgb) => c : balance(kelvin)
  for (let i = 0; i < SIDE ** 3; i++) {
    const c: Rgb = [i % SIDE, Math.floor(i / SIDE) % SIDE, Math.floor(i / SIDE ** 2)]
    const out = turn(tint(each(c, (x) => x / (SIDE - 1))))
    table.set([...each(out, (x) => Math.round(x * 255)), 255], i * 4)
  }
}

export function gradeTable() {
  const table = new Data3DTexture(new Uint8Array(SIDE ** 3 * 4), SIDE, SIDE, SIDE)
  table.minFilter = table.magFilter = LinearFilter
  table.wrapS = table.wrapT = table.wrapR = ClampToEdgeWrapping
  let made = ''
  return {
    table,
    // Work the table out again, if something about it has changed.
    set(grade: number, kelvin: number) {
      const wanted = grade + ' ' + kelvin
      if (made === wanted) return
      made = wanted
      fill(table.image.data as Uint8Array, grade, kelvin)
      table.needsUpdate = true
    },
  }
}
