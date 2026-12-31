// The little drawings that fly off a blow, eight to a row, and turned over like
// the corner of a notebook as each one flies. Red is how much of the spell's own
// color shows, green is white and blue is how clear it is. What is left is ink.
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Vector3 } from 'three'

export const FRAMES = 8
export const BOOKS = ['spark', 'ember', 'drop', 'blot', 'chip', 'leaf', 'zig', 'flake'] as const
export type Book = (typeof BOOKS)[number]
const CELL = 64

const INK = '#000000',
  DYE = '#ff0000',
  DEEP = '#a80000',
  PALE = '#ffff00',
  WHITE = '#00ff00'
type P = [number, number]
type Page = (g: CanvasRenderingContext2D, frame: number) => void

const noise = (n: number) => {
  const v = Math.sin(n * 127.1 + 3.7) * 43758.5453
  return v - Math.floor(v)
}
function shape(g: CanvasRenderingContext2D, points: P[], fill: string, line = 0, ink = INK) {
  g.beginPath()
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  if (line) {
    g.strokeStyle = ink
    g.lineWidth = line
    g.stroke()
  }
  g.fillStyle = fill
  g.fill()
}
// A ragged loop that keeps its own outline from page to page.
const ragged = (r: number, n: number, seed: number, rough: number, turn = 0): P[] =>
  Array.from({ length: n }, (_, i): P => {
    const a = (i / n) * Math.PI * 2 + turn,
      k = r * (1 - rough * noise(seed + i))
    return [Math.cos(a) * k, Math.sin(a) * k]
  })
const needle = (long: number, wide: number): P[] => [
  [0, -long],
  [wide, long * 0.24],
  [0, long],
  [-wide, long * 0.24],
]

// A splash laid flat: arms thrown out, then beads where they let go.
function splat(g: CanvasRenderingContext2D, k: number, fill: string, line: number) {
  const n = 9
  const arms = Array.from({ length: n * 2 }, (_, i): P => {
    const a = (i / (n * 2)) * Math.PI * 2
    const r = i % 2 ? 8 + 5 * k : 13 + (9 + 8 * noise(i)) * Math.min(1, k * 1.5)
    return [Math.cos(a) * r, Math.sin(a) * r]
  })
  shape(g, arms, fill, line)
  if (k < 0.5) return
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.4,
      r = 20 + 6 * k
    g.save()
    g.translate(Math.cos(a) * r, Math.sin(a) * r)
    shape(g, ragged(2.6, 6, i, 0.1), fill, line)
    g.restore()
  }
}

// A stone turning over: six corners, seen from a little further round each time.
const rock = [
  [15, 4, 2],
  [-13, 7, -5],
  [2, 17, 6],
  [-3, -16, -4],
  [5, -3, 15],
  [-6, 2, -14],
].map(([x, y, z]) => new Vector3(x, y, z))
const sides = [
  [0, 2, 4],
  [2, 1, 4],
  [1, 3, 4],
  [3, 0, 4],
  [2, 0, 5],
  [1, 2, 5],
  [3, 1, 5],
  [0, 3, 5],
]
const axis = new Vector3(0.5, 0.8, 0.3).normalize()

const pages: Record<Book, Page> = {
  spark(g, f) {
    const k = 1 - f / FRAMES
    shape(g, needle(29 * (0.45 + 0.55 * k), 6.5 * (0.35 + 0.65 * k)), DYE)
    shape(g, needle(22 * (0.4 + 0.6 * k), 3.2 * k + 0.5), PALE)
  },
  // Paper that is still burning. The pale middle goes out and it breaks in two.
  ember(g, f) {
    const k = f / (FRAMES - 1)
    g.rotate(0.35 * f)
    for (const side of k > 0.7 ? [-1, 1] : [0]) {
      g.save()
      g.translate(side * 8 * k, side * 3)
      const r = (side ? 11 : 20) * (1 - 0.35 * k)
      shape(g, ragged(r, 9, 3 + side, 0.42), k > 0.5 ? DEEP : DYE, 5)
      if (k < 0.62) shape(g, ragged(r * 0.6 * (1 - k), 7, 9, 0.4), PALE)
      g.restore()
    }
  },
  // Water is lit and not drawn, so it has no ink. A bead for four pages, then
  // the ring it leaves on the stone.
  drop(g, f) {
    if (f < 4) {
      const [w, h] = [
        [13, 19],
        [15, 17],
        [16, 15],
        [14, 18],
      ][f]
      g.beginPath()
      g.ellipse(0, 0, w, h, 0, 0, Math.PI * 2)
      g.fillStyle = '#c000ff90'
      g.fill()
      g.lineWidth = 3
      g.strokeStyle = '#ff6000ff'
      g.stroke()
      g.beginPath()
      g.ellipse(-w * 0.34, -h * 0.4, 3.6, 5, 0.4, 0, Math.PI * 2)
      g.fillStyle = WHITE
      g.fill()
      return
    }
    const k = (f - 3) / 5
    g.beginPath()
    g.arc(0, 0, 8 + 20 * k, 0, Math.PI * 2)
    g.lineWidth = 6 * (1 - k) + 1.5
    g.strokeStyle = `rgba(255,140,120,${1.1 - k})`
    g.stroke()
  },
  blot(g, f) {
    if (f < 4) shape(g, ragged(15 + (f % 2) * 2, 10, 5, 0.12, f * 0.5), DYE, 6)
    else splat(g, (f - 3) / 5, DYE, 5)
    if (f < 4)
      shape(
        g,
        ragged(3.4, 6, 2, 0.1).map(([x, y]) => [x - 5, y - 6]),
        WHITE,
      )
  },
  chip(g, f) {
    const seen = rock.map((p) => p.clone().applyAxisAngle(axis, (f * Math.PI * 2) / FRAMES))
    const faces = sides
      .map((ids) => ids.map((i) => seen[i]))
      .map(([a, b, c]) => {
        const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize()
        return { a, b, c, n, out: n.dot(new Vector3().add(a).add(b).add(c)) < 0 ? -1 : 1 }
      })
      .filter(({ n, out }) => n.z * out > 0)
    const flat = (v: Vector3): P => [v.x * 1.25, -v.y * 1.25]
    for (const { a, b, c } of faces) shape(g, [flat(a), flat(b), flat(c)], DYE, 6)
    for (const { a, b, c, n, out } of faces) {
      const lit = Math.max(0, (n.y * 0.8 + n.x * -0.3 + n.z * 0.4) * out)
      const tone = Math.round(140 + 115 * lit)
      shape(g, [flat(a), flat(b), flat(c)], `rgb(${tone},${Math.round(60 * lit)},0)`, 1.6)
    }
  },
  // A leaf rolling over in the air, thin when it is edge on.
  leaf(g, f) {
    const wide = Math.cos((f * Math.PI) / FRAMES)
    const half = 3 + 11 * Math.abs(wide)
    shape(
      g,
      [
        [0, -27],
        [half * 0.8, -11],
        [half, 3],
        [half * 0.5, 17],
        [0, 25],
        [-half * 0.5, 17],
        [-half, 3],
        [-half * 0.8, -11],
      ],
      wide > 0 ? DYE : DEEP,
      5,
    )
    if (Math.abs(wide) > 0.35)
      shape(
        g,
        [
          [0, -22],
          [1.4, 0],
          [0, 22],
          [-1.4, 0],
        ],
        INK,
      )
  },
  // A stray fork of lightning, never the same twice.
  zig(g, f) {
    const at: P[] = Array.from({ length: 6 }, (_, i) => [
      i && i < 5 ? (noise(f * 7 + i) - 0.5) * 30 : 0,
      -28 + i * 11.2,
    ])
    for (const [color, width] of [
      [DYE, 9],
      [WHITE, 4.5],
    ] as const) {
      g.beginPath()
      at.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      g.strokeStyle = color
      g.lineWidth = width
      g.lineJoin = 'miter'
      g.stroke()
    }
  },
  // A splinter of ice, catching the light once a turn.
  flake(g, f) {
    g.rotate((f * Math.PI) / FRAMES)
    shape(g, needle(26, 9), DYE, 4)
    shape(
      g,
      [
        [0, -24],
        [f % 4 < 2 ? 7 : -7, 5],
        [0, 24],
      ],
      f % 4 === 0 ? WHITE : PALE,
    )
  },
}

let made: CanvasTexture | undefined
export function flipbook() {
  if (made) return made
  const canvas = document.createElement('canvas')
  canvas.width = CELL * FRAMES
  canvas.height = CELL * BOOKS.length
  const g = canvas.getContext('2d')!
  BOOKS.forEach((book, row) => {
    for (let f = 0; f < FRAMES; f++) {
      g.save()
      g.beginPath()
      g.rect(f * CELL, row * CELL, CELL, CELL)
      g.clip()
      g.translate((f + 0.5) * CELL, (row + 0.5) * CELL)
      g.lineJoin = 'round'
      pages[book](g, f)
      g.restore()
    }
  })
  made = new CanvasTexture(canvas)
  made.minFilter = LinearMipmapLinearFilter
  made.magFilter = LinearFilter
  made.flipY = false
  // Or the clear paper round a drawing would darken its edge from far away.
  made.premultiplyAlpha = true
  return made
}
