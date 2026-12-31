import { CanvasTexture, NoColorSpace, RepeatWrapping } from 'three'
import {
  clamp,
  float,
  Fn,
  fwidth,
  If,
  max,
  min,
  mix,
  round,
  smoothstep,
  texture,
  uniform,
  vec2,
} from 'three/tsl'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'
import { PLACES, type Place } from './systems/tower.ts'

// One sheet holds the ornament of every stage, a strip to each. Whatever long
// narrow band a stage has, on its cover, its gates or the rim of the court,
// wears the strip of that stage.
export const trims = look('trims', {
  title: 'Each stage prints its own ornament along edges and bands',
  on: true,
  ms: 0,
})

type Pen = CanvasRenderingContext2D
// A strip is drawn on a square from 0 to 1 that repeats sideways.
type Strip = (pen: Pen) => void
const dot = (pen: Pen, x: number, y: number, r: number) => {
  pen.beginPath()
  pen.arc(x, y, r, 0, Math.PI * 2)
  pen.fill()
}
const path = (pen: Pen, points: number[], width = 0.09) => {
  pen.lineWidth = width
  pen.beginPath()
  for (let i = 0; i < points.length; i += 2) pen.lineTo(points[i], points[i + 1])
  pen.stroke()
}
const shape = (pen: Pen, points: number[]) => {
  pen.beginPath()
  for (let i = 0; i < points.length; i += 2) pen.lineTo(points[i], points[i + 1])
  pen.fill()
}
const arch = (pen: Pen, x: number, y: number, r: number, from = Math.PI, to = 0) => {
  pen.lineWidth = 0.09
  pen.beginPath()
  pen.arc(x, y, r, from, to)
  pen.stroke()
}
const rivets: Strip = (pen) => {
  for (const x of [0.25, 0.75]) dot(pen, x, 0.5, 0.13)
  path(pen, [0, 0.12, 1, 0.12], 0.05)
  path(pen, [0, 0.88, 1, 0.88], 0.05)
}
const teeth: Strip = (pen) => shape(pen, [0, 0.1, 1, 0.1, 0.5, 0.86])
// A meander that turns back on itself, as on a temple.
const key: Strip = (pen) => path(pen, [0, 0.84, 0, 0.16, 0.76, 0.16, 0.76, 0.6, 0.4, 0.6, 0.4, 0.4], 0.11)
const STRIPS: Record<Place, Strip> = {
  // Waves, curling over.
  Floodgate: (pen) => {
    arch(pen, 0.5, 0.72, 0.42)
    arch(pen, 0.62, 0.62, 0.16, Math.PI * 1.1, Math.PI * 0.4)
  },
  Spillway: rivets,
  // A stem with a leaf to each side.
  Glasshouse: (pen) => {
    path(pen, [0, 0.5, 1, 0.5], 0.06)
    shape(pen, [0.1, 0.5, 0.3, 0.12, 0.52, 0.16, 0.36, 0.46])
    shape(pen, [0.55, 0.5, 0.75, 0.88, 0.97, 0.84, 0.81, 0.54])
  },
  // Scales, one row over the next.
  'Drowned Quarter': (pen) => {
    for (const x of [0, 0.5, 1]) arch(pen, x, 0.1, 0.25, 0, Math.PI)
    for (const x of [0.25, 0.75]) arch(pen, x, 0.5, 0.25, 0, Math.PI)
  },
  // Paint over the lip, in runs of two lengths.
  'Color Kitchen': (pen) => {
    pen.fillRect(0, 0, 1, 0.2)
    for (const [x, y] of [
      [0.25, 0.66],
      [0.72, 0.42],
    ]) {
      pen.fillRect(x - 0.12, 0.1, 0.24, y - 0.1)
      dot(pen, x, y, 0.12)
    }
  },
  'Skittle Alley': (pen) => shape(pen, [0.5, 0.1, 0.84, 0.5, 0.5, 0.9, 0.16, 0.5]),
  'High Court': key,
  // Rules and pips from a case of type.
  'Type Foundry': (pen) => {
    path(pen, [0.12, 0.2, 0.12, 0.8], 0.14)
    path(pen, [0.36, 0.2, 0.36, 0.8], 0.06)
    dot(pen, 0.7, 0.5, 0.15)
  },
  // Pipes standing in a row.
  'Choir Loft': (pen) => {
    for (const [x, y] of [
      [0.17, 0.3],
      [0.5, 0.16],
      [0.83, 0.3],
    ]) {
      path(pen, [x, y, x, 0.9], 0.16)
      dot(pen, x, y, 0.08)
    }
  },
  // Tallies: four strokes and one across.
  'Counting House': (pen) => {
    for (const x of [0.2, 0.36, 0.52, 0.68]) path(pen, [x, 0.18, x, 0.82], 0.055)
    path(pen, [0.08, 0.72, 0.8, 0.28], 0.055)
  },
  // Thread through a folded sheet.
  Bindery: (pen) => {
    path(pen, [0.14, 0.5, 0.62, 0.5], 0.12)
    dot(pen, 0.14, 0.5, 0.09)
    dot(pen, 0.62, 0.5, 0.09)
  },
  // Small flames.
  'Lamp House': (pen) => shape(pen, [0.5, 0.08, 0.72, 0.5, 0.66, 0.8, 0.5, 0.9, 0.34, 0.8, 0.28, 0.5]),
  'Crown Press': (pen) =>
    shape(pen, [0.08, 0.84, 0.08, 0.24, 0.3, 0.52, 0.5, 0.14, 0.7, 0.52, 0.92, 0.24, 0.92, 0.84]),
  'Loose Leaf': teeth,
  'High Water': teeth,
  'Clean Sheet': teeth,
  'Final Proof': key,
}
const CELL = 64
const ROWS = 32
function sheet() {
  const canvas = document.createElement('canvas')
  canvas.width = CELL * 2
  canvas.height = CELL * ROWS
  const pen = canvas.getContext('2d')!
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.fillStyle = pen.strokeStyle = '#fff'
  PLACES.forEach((place, row) => {
    for (const side of [0, 1]) {
      pen.save()
      pen.beginPath()
      pen.rect(side * CELL, row * CELL, CELL, CELL)
      pen.clip()
      pen.translate(side * CELL, row * CELL)
      pen.scale(CELL, CELL)
      STRIPS[place](pen)
      pen.restore()
    }
  })
  const map = new CanvasTexture(canvas)
  map.colorSpace = NoColorSpace
  map.flipY = false
  map.wrapS = RepeatWrapping
  map.anisotropy = 4
  return map
}

// The strip that is worn, or -1 on a court outside the tower.
const row = uniform(-1) as Shade
export const wearTrim = (place: Place | undefined) => void (row.value = place ? PLACES.indexOf(place) : -1)

// Bands between these two heights in metres are worth a strip, if they run for at
// least this many times their height.
const LOW = 0.08,
  HIGH = 0.62,
  LONG = 2.6
let map: CanvasTexture | undefined

// How much ink the ornament puts on a spot of a face. `brink` has the distances
// to its four sides, which say which way the face runs and how far along it the
// spot is. See brinks.ts.
export const trimmed = Fn(([brink]: Shade[]) => {
  const picture = texture((map ??= sheet())) as Shade
  const far = brink.abs().toVar()
  const spans = vec2(far.x.add(far.z), far.y.add(far.w)).toVar()
  const lying = spans.x.lessThan(spans.y)
  const tall = min(spans.x, spans.y).toVar()
  const long = max(spans.x, spans.y).toVar()
  const across = lying.select(far.x, far.y).div(tall).toVar()
  const along = lying
    .select(far.y, far.x)
    .div(long)
    .mul(max(1, round(long.div(tall))))
    .toVar()
  const pixel = max(fwidth(along), fwidth(across)).toVar()
  const ink = float(0).toVar()
  // The staves of a pipe or a drum are long and narrow too, but have no edge.
  const edged = lying.select(min(brink.x, brink.z), min(brink.y, brink.w)).greaterThan(0)
  const fits = tall
    .greaterThan(LOW)
    .and(tall.lessThan(HIGH))
    .and(long.greaterThan(tall.mul(LONG)))
    .and(edged)
  If(trims.value.greaterThan(0).and(row.greaterThanEqual(0)).and(fits).and(long.lessThan(12)), () => {
    // Keep clear of the strips above and below as it shrinks.
    const v = clamp(mix(-0.12, 1.12, across), 0.02, 0.98)
    const size = clamp(pixel.mul(CELL), 1, 16).log2()
    const read = picture.sample(vec2(along.mul(0.5), row.add(v).div(ROWS))).level(size).r
    ink.assign(read.mul(smoothstep(0.1, 0.3, pixel).oneMinus()))
  })
  return ink
})
