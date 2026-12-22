import { BufferGeometry, Float32BufferAttribute } from 'three'
import { noise } from './pigment.ts'

// Per-face finish controls the screen-printed marks, the parts of a prop
// that take dye, and the moving counterweights and lift machinery.
export const Face = {
  stone: 0,
  floor: 1,
  bolt: 2,
  foot: 3,
  brim: 4,
  dye: 5,
  seal: 6,
  wheel: 7,
  crystal: 8,
  ore: 9,
  orrery: 10,
  rim: 11,
  // Water, ink and metal in motion. One runs down, the other is drawn up.
  pour: 12,
  draw: 13,
}
export type V = [number, number, number]

// Build an entire section in one geometry for instancing. Vertices are split
// at the edges so the bevels and cut stone catch highlights individually.
export class Sculpt {
  pos: number[] = []
  finish: number[] = []
  uv: number[] = []
  winding: number[] = []
  face(vertices: V[], gray: number, style = Face.stone, tex?: number[]) {
    const base = this.pos.length / 3
    const value = (gray / 255) ** 2.2
    vertices.forEach((v, i) => {
      this.pos.push(...v)
      // Only plain quads have four physical edges at the UV boundary.
      this.finish.push(value, style, vertices.length === 4 && !tex ? 1 : 0)
      if (tex) this.uv.push(tex[i * 2], tex[i * 2 + 1])
      else this.uv.push(i === 1 || i === 2 ? 1 : 0, i < 2 ? 1 : 0)
      if (i >= 2) this.winding.push(base, base + i - 1, base + i)
    })
  }

  join(low: V[], high: V[], gray: number, style = Face.stone) {
    low.forEach((p, i) => {
      const j = (i + 1) % low.length
      this.face([p, low[j], high[j], high[i]], gray, style)
    })
  }

  ring(x: number, y: number, z: number, w: number, d: number, c = 0): V[] {
    const a = w / 2,
      b = d / 2
    if (c <= 0)
      return [
        [x - a, y, z - b],
        [x - a, y, z + b],
        [x + a, y, z + b],
        [x + a, y, z - b],
      ]
    return [
      [x - a + c, y, z - b],
      [x - a, y, z - b + c],
      [x - a, y, z + b - c],
      [x - a + c, y, z + b],
      [x + a - c, y, z + b],
      [x + a, y, z + b - c],
      [x + a, y, z - b + c],
      [x + a - c, y, z - b],
    ]
  }

  brick(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    gray: number,
    c = 0,
    style = Face.stone,
  ) {
    const low = this.ring(x, y, z, w, d, c)
    const high = this.ring(x, y + h, z, w, d, c)
    this.join(low, high, gray, style)
    this.face(high, gray, style)
  }

  geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('finish', new Float32BufferAttribute(this.finish, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.winding)
    g.computeVertexNormals()
    return g
  }
}

export function slab(ruined: boolean) {
  const m = new Sculpt()
  const size = 2
  if (!ruined) {
    const upper = m.ring(0, 0, 0, size - 0.036, size - 0.036, 0.046)
    const mid = m.ring(0, -0.024, 0, size, size, 0.048)
    m.join(m.ring(0, -0.72, 0, size, size, 0.048), mid, 68)
    m.join(mid, upper, 183)
    // A fan keeps the centre of the stone attached to the impact height field.
    for (let i = 0; i < upper.length; i++) {
      m.face([[0, 0, 0], upper[i], upper[(i + 1) % upper.length]], 255, Face.floor)
    }
  } else {
    // Clip each shard by the perpendicular bisectors to its neighbours. A
    // small bevel on each Voronoi cell leaves a hairline gap in the rubble.
    const random = noise(0.456)
    const sites = Array.from({ length: 13 }, () => [random() * 2 - 1, random() * 2 - 1])
    sites.forEach(([cx, cz], i) => {
      let cell = m.ring(0, 0, 0, size, size)
      sites.forEach(([nx, nz], j) => {
        if (i === j) return
        const dist = ([x, , z]: V) => (x - (cx + nx) * 0.5) * (nx - cx) + (z - (cz + nz) * 0.5) * (nz - cz)
        const clipped: V[] = []
        cell.forEach((a, k) => {
          const b = cell[(k + 1) % cell.length]
          const da = dist(a),
            db = dist(b)
          if (da <= 0) clipped.push(a)
          if (da <= 0 !== db <= 0) {
            const t = da / (da - db)
            clipped.push([a[0] + (b[0] - a[0]) * t, 0, a[2] + (b[2] - a[2]) * t])
          }
        })
        cell = clipped
      })
      const h = random() * 0.064 - 0.052,
        dx = random() * 0.123 - 0.055,
        dz = random() * 0.13 - 0.063
      const face = (shrink: number, offset: number) =>
        cell.map(([x, , z]): V => [
          x + (cx - x) * shrink,
          h + (x - cx) * dx + (z - cz) * dz + offset,
          z + (cz - z) * shrink,
        ])
      const top = face(0.073, 0)
      const edge = face(0.016, -0.033)
      m.face(top, 158 + random() * 63, Face.floor)
      m.join(edge, top, 113 + random() * 63)
      m.join(
        cell.map(([x, , z]) => [x, -0.65, z]),
        edge,
        52,
      )
    })
    m.brick(0, -1.26, 0, 2, 0.18, 2, 33)
  }
  return m.geometry()
}

export function bumper(outline = false) {
  const m = new Sculpt()
  const widths = [3.5, 3.38, 3.31, 3.24, 3.17]
  const levels = [0, 0.52, 1.05, 1.58, 2.11, 2.45]
  for (let i = 0; i < 5; i++) {
    const y = levels[i],
      h = levels[i + 1] - y
    const w = widths[i],
      d = 1.5 - i * 0.095
    const style = i === 0 ? Face.foot : i === 4 ? Face.brim : Face.bolt
    const base = i === 0 ? 141 : i === 4 ? 74 : 227
    const inset = i === 0 ? 0.29 : 0.22
    if (outline) {
      const a = m.ring(0, y - 0.006, 0, w + 0.051, d + 0.051, 0.097)
      const b = m.ring(0, y + h - 0.075, 0, w - inset + 0.105, d - inset + 0.105, 0.103)
      const c = m.ring(0, y + h + 0.014, 0, w - inset - 0.038, d - inset - 0.038, 0.078)
      m.join(a, b, 0)
      m.join(b, c, 0)
      m.face(a.reverse(), 0)
      m.face(c, 0)
      continue
    }
    const bottom = m.ring(0, y, 0, w - 0.045, d - 0.045, 0.093)
    const line = m.ring(0, y + 0.048, 0, w, d, 0.083)
    const toe = m.ring(0, y + 0.077, 0, w - 0.01, d - 0.01, 0.091)
    const slope = m.ring(0, y + h - 0.11, 0, w - inset, d - inset, 0.077)
    const bevel = m.ring(0, y + h - 0.048, 0, w - inset - 0.085, d - inset - 0.085, 0.06)
    const top = m.ring(0, y + h - 0.019, 0, w - inset - 0.149, d - inset - 0.149, 0.045)
    m.join(bottom, line, 12)
    m.join(line, toe, 22)
    m.join(toe, slope, base, style)
    m.join(slope, bevel, Math.min(255, base * 1.52), style)
    m.join(bevel, top, 12)
    m.face(top, base + 12, style)
    if (i < 4) {
      const bridge = m.ring(0, y + h + 0.06, 0, w - 0.183, d - 0.19, 0.048)
      m.join(top, bridge, 10)
      m.face(bottom.reverse(), 17)
    }
  }
  // Dark collar remains seated if the paving under it is cracked.
  m.brick(0, -0.4, 0, 3.38, 0.404, 1.42, 24, 0.1)
  return m.geometry()
}

// Fit every silhouette to the bumper's collision box. The same instances
// still take ink, fracture, cast shadows and cut away in front of a fighter.
export function chapterCover(floor: number) {
  if (floor < 2) return bumper()
  const m = new Sculpt()
  m.brick(0, -0.4, 0, 3.5, 0.7, 1.5, 35, 0.09)
  m.brick(0, 0.3, 0, 3.38, 0.16, 1.43, 189, 0.09, Face.foot)
  const roller = (y: number, r: number, shade: number) => {
    const rim = (x: number, radius: number) =>
      Array.from({ length: 10 }, (_, i): V => {
        const a = (i * Math.PI) / 5
        return [x, y + radius * Math.cos(a), radius * Math.sin(a)]
      })
    m.join(rim(-1.62, r), rim(1.62, r), shade, Face.foot)
    for (const side of [-1, 1]) {
      const collar = rim(side * 1.72, r + 0.06)
      const hole = rim(side * 1.73, r * 0.62)
      const base = rim(side * 1.38, r + 0.06)
      if (side < 0) {
        base.reverse()
        collar.reverse()
        hole.reverse()
      }
      m.join(base, collar, 53)
      m.join(collar, hole, 209)
      m.face(hole, 13)
    }
  }
  if (floor === 2) {
    // Spillway mains, paired and clamped to a stone footing.
    roller(0.92, 0.47, 177)
    roller(1.91, 0.47, 232)
    for (const x of [-0.85, 0.85]) m.brick(x, 0.45, 0, 0.19, 2, 1.11, 48, 0.04)
  } else if (floor === 3) {
    // Folded, two-tone leaves sprout from a reclaimed window box.
    m.brick(0, 0.46, 0, 3.21, 0.79, 1.21, 216, 0.13, Face.foot)
    m.brick(0, 1.25, 0, 3.5, 0.19, 1.5, 43, 0.09)
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 0.44
      for (const side of [-1, 1]) {
        const lean = Math.sin(i * 4 + side) * 0.29
        const h = 2.24 + 0.21 * Math.cos(i * 2 + side)
        const stem: V = [x, 1.36, 0]
        const crease: V = [x + lean * 0.5, 1.79, side * 0.23]
        const tip: V = [x + lean, h, side * 0.66]
        for (const edge of [-1, 1]) {
          const wing: V = [x + lean * 0.5 + edge * 0.3, 1.92, side * 0.46]
          const leaf = [stem, wing, tip, crease]
          m.face(leaf, edge > 0 ? 161 : 239, Face.foot)
          m.face(leaf.reverse(), edge > 0 ? 216 : 126, Face.foot)
        }
      }
    }
  } else if (floor === 4) {
    // A table's rail: a timber body, a fat cushion on both sides and brass
    // sights let into the top.
    m.brick(0, 0.46, 0, 3.3, 1.5, 0.98, 74, 0.08, Face.foot)
    for (const side of [-1, 1]) {
      m.brick(0, 1.02, side * 0.52, 3.36, 0.62, 0.42, 232, 0.12, Face.brim)
      m.brick(0, 0.62, side * 0.52, 3.2, 0.2, 0.2, 24)
    }
    m.brick(0, 1.96, 0, 3.5, 0.34, 1.24, 148, 0.12, Face.foot)
    for (const x of [-1.2, -0.4, 0.4, 1.2]) m.brick(x, 2.3, 0, 0.17, 0.05, 0.17, 252, 0.07)
    for (const x of [-1.52, 1.52]) m.brick(x, 0.46, 0, 0.4, 1.9, 1.42, 44, 0.1)
  } else if (floor === 5) {
    // Poster type locked upright in an iron frame, faces to both sides.
    for (const x of [-1.56, 1.56]) m.brick(x, 0.46, 0, 0.26, 1.42, 1.29, 69, 0.05)
    m.brick(0, 0.46, 0, 3.3, 0.24, 1.33, 56, 0.06)
    // Each bar is x, y, width and height on a face one unit across.
    const letters: [number, number, number, number[][]][] = [
      [
        -0.88,
        1.12,
        1.58,
        [
          [-0.32, 0, 0.24, 1],
          [0.32, 0, 0.24, 1],
          [0, 0.4, 0.42, 0.2],
        ],
      ],
      [0.06, 0.72, 1.3, [[0, 0, 0.36, 1]]],
      [
        0.94,
        1,
        1.66,
        [
          [0, 0, 0.26, 0.8],
          [0, 0.78, 0.92, 0.22],
        ],
      ],
    ]
    for (const [x, w, h, bars] of letters) {
      m.brick(x, 0.7, 0, w, h, 1.02, 176, 0.05, Face.foot)
      for (const side of [-1, 1])
        for (const [bx, by, bw, bh] of bars)
          m.brick(
            x + bx * w * 0.8 * side,
            0.7 + h * 0.16 + by * h * 0.68,
            side * 0.55,
            bw * w * 0.8,
            bh * h * 0.68,
            0.13,
            240,
          )
    }
  } else if (floor === 6) {
    // A low rank of organ pipes, tallest at the ends.
    m.brick(0, 0.46, 0, 3.3, 0.3, 1.3, 40, 0.09)
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 0.55
      const h = 1.72 + 0.2 * Math.abs(i - 2.5)
      const top = m.ring(x, h + 0.35, 0, 0.52, 0.94, 0.17)
      m.join(m.ring(x, 0.76, 0, 0.52, 0.94, 0.17), top, i % 2 ? 232 : 186, Face.foot)
      m.face(m.ring(x, h + 0.34, 0, 0.5, 0.9, 0.17), 14)
      for (const s of [-1, 1]) {
        m.brick(x, 0.95, s * 0.47, 0.28, 0.5, 0.05, 14)
        m.brick(x, h + 0.02, s * 0.48, 0.53, 0.14, 0.04, 214, 0, Face.dye)
      }
    }
  } else {
    // At the press, bright sheets feed out under the ink drum.
    m.brick(0, 0.46, 0, 3.26, 0.65, 1.28, 34, 0.08)
    for (let i = 0; i < 4; i++) m.brick(0, 0.49 + i * 0.18, 0, 2.28, 0.15, 1.48, 245)
    roller(1.81, 0.58, 223)
    for (const x of [-1.36, 1.36]) m.brick(x, 0.46, 0, 0.35, 1.99, 1.42, 46, 0.06)
  }
  return m.geometry()
}

// The lock's teeth point towards the suspended district behind it.
export function gate() {
  const m = new Sculpt()
  m.brick(0, -1.35, 0, 6, 1.67, 1.18, 43, 0.14)
  m.brick(0, 0.32, 0, 5.87, 2.77, 0.79, 44, 0.09)
  m.brick(0, 3.07, 0, 5.99, 0.21, 1.14, 33, 0.11)
  m.brick(0, 3.27, 0, 5.96, 0.22, 1.1, 216, 0.09, Face.rim)
  for (const s of [-1, 1]) {
    m.brick(s * 2.56, 0, 0, 0.87, 3.55, 1.33, 135, 0.1)
    m.brick(s * 2.56, 0.21, 0, 0.99, 0.58, 1.45, 201, 0.18)
    m.brick(s * 2.56, 2.73, 0, 0.96, 0.38, 1.45, 50, 0.15)
    m.brick(s * 2.56, 3.09, 0, 1.04, 0.54, 1.49, 214, 0.14)
    m.brick(s * 2.56, 3.61, 0, 0.75, 0.18, 1.15, 76, 0.14)
    for (let i = 0; i < 3; i++) {
      const x = s * (1.18 + i * 0.36)
      m.brick(x, 0.41, 0, 0.28, 2.55, 0.93, 116 + i * 22, 0.04, Face.dye)
    }
    m.brick(s * 2.56, 0.8, 0, 0.28, 1.93, 1.36, 39)
    m.brick(s * 2.56, 1, 0, 0.092, 1.53, 1.38, 241, 0, Face.dye)
  }
  for (const s of [-1, 1]) {
    const z = s * 0.59
    const rhomb = (size: number, dep: number): V[] => [
      [0, 1.79 - size, z * dep],
      [s * size, 1.79, z * dep],
      [0, 1.79 + size, z * dep],
      [-s * size, 1.79, z * dep],
    ]
    m.face(rhomb(1.59, 1.03), 35)
    m.face(rhomb(1.39, 1.05), 246, Face.dye)
    m.face(rhomb(1.32, 1.08), 26)
    m.face(
      [
        [s * -0.79, 1.03, z * 1.14],
        [s * 0.79, 1.03, z * 1.14],
        [s * 0.79, 2.61, z * 1.14],
        [s * -0.79, 2.61, z * 1.14],
      ],
      255,
      Face.seal,
    )
  }
  return m.geometry()
}

// Segmented cantilevers continue below each visible lip. Matching this mesh
// to the current footprint also cuts away the seam on a newly raised bridge.
export function parapet() {
  const m = new Sculpt()
  m.brick(0, -0.4, 0, 2, 0.53, 0.47, 52)
  m.brick(0, 0.12, 0, 1.977, 0.046, 0.44, 194, 0, Face.dye)
  m.brick(0, 0.16, 0, 1.966, 0.023, 0.23, 42)
  m.brick(0, -0.42, 0, 1.99, 0.091, 0.57, 203)
  m.brick(0, -1.25, 0, 1.99, 0.85, 0.44, 92)
  m.brick(0, -1.29, 0, 1.99, 0.2, 0.69, 163)
  m.brick(0, -5.3, 0, 2, 4, 0.36, 46)
  m.join(m.ring(0, -6.8, 0, 0.72, 0.44), m.ring(0, -1.3, 0, 1.72, 0.64), 77)
  m.brick(0, -4.72, 0.24, 0.16, 3.33, 0.23, 195, 0, Face.dye)
  return m.geometry()
}

function prism(m: Sculpt, x: number, y: number, z: number, r: number, h: number) {
  const ring = m.ring(x, y, z, r, r, 0.24 * r)
  const low = m.ring(x, y - h * 0.75, z, r * 0.61, r * 0.61, 0.146 * r)
  m.join(low, ring, 181, Face.crystal)
  for (let i = 0; i < ring.length; i++) {
    m.face(
      [ring[i], ring[(i + 1) % ring.length], [x + r * 0.18, y + h, z]],
      i % 3 === 0 ? 239 : 154,
      Face.crystal,
    )
  }
}

export function tower() {
  const m = new Sculpt()
  m.join(m.ring(0, -23, 0, 2.11, 2.11, 0.58), m.ring(0, -4, 0, 3.98, 4, 0.74), 58)
  for (const s of [-1, 1]) {
    m.join(m.ring(s * 1.2, -16, -1.24, 0.32, 1), m.ring(s * 1.6, -4, -1.77, 0.9, 1.36), 102)
    m.join(m.ring(s * 1.2, -16, 1.24, 0.32, 1), m.ring(s * 1.6, -4, 1.77, 0.9, 1.36), 102)
    m.join(m.ring(s * 2.18, -11, 0, 0.22, 0.72), m.ring(s * 2.3, -4, 0, 0.85, 1.47), 151)
    m.brick(s * 2.27, -6.6, 0, 1.14, 0.27, 1.81, 192, 0.13)
    m.brick(s * 2.39, -8.29, 0, 0.09, 3.28, 1.63, 42)
    m.brick(s * 2.27, -8.38, 0, 1.1, 0.17, 1.69, 212, 0.13)
    // Suspended counterweights on alternating iron links.
    const x = s * 2.4
    for (let i = 0; i < 10; i++) {
      const y = -8.38 - i * 0.65
      if (i % 2 === 0) {
        const frame = (y: number, r: number): V[] => [
          [x - r, y, -0.1],
          [x - r, y, 0.1],
          [x + r, y, 0.1],
          [x + r, y, -0.1],
        ]
        const a = frame(y, 0.26),
          b = frame(y - 0.87, 0.26)
        const c = frame(y - 0.15, 0.12),
          d = frame(y - 0.72, 0.12)
        m.join(b, a, 72)
        m.join(c, d, 66)
        for (const [u, v] of [
          [0, 3],
          [2, 1],
        ]) {
          m.face([a[u], a[v], c[v], c[u]], 164)
          m.face([c[u], d[u], b[u], a[u]], 133)
          m.face([b[v], b[u], d[u], d[v]], 104)
          m.face([d[v], c[v], a[v], b[v]], 133)
        }
      } else m.brick(x, y - 0.87, 0, 0.14, 0.87, 0.47, 67)
    }
    m.join(m.ring(x, -16.94, 0, 0.14, 0.14), m.ring(x, -15.46, 0, 0.83, 0.83), 124)
    m.brick(x, -15.46, 0, 0.85, 0.52, 0.85, 78)
    m.brick(x, -15.07, 0, 0.87, 0.11, 0.87, 217)
    for (const h of [-2.68, -1.14, 0.32]) m.brick(s * 1.82, h, 0, 0.96, 0.075, 1.95, 66, 0.04)
  }
  for (let i = -1; i <= 1; i++) {
    m.join(m.ring(i * 0.52, -21, -1.28, 0.16, 0.3), m.ring(i * 0.78, -4, -1.98, 0.32, 0.31), 29)
    m.brick(i * 0.78, -6.71, -2, 0.12, 2.41, 0.18, 163)
  }
  m.brick(0, -7, 0, 4.35, 0.53, 4.4, 164, 0.85)
  m.brick(0, -4.35, 0, 4.62, 0.69, 4.68, 184, 0.76)
  m.brick(0, -3.64, 0, 4.43, 0.36, 4.4, 52, 0.64)
  m.brick(0, -3.28, 0, 4.68, 0.33, 4.6, 238, 0.71)
  for (const s of [-1, 1]) {
    m.brick(s * 1.82, -3, 0, 0.82, 3.97, 1.83, 147, 0.13)
    m.brick(s * 1.82, -2.98, 0, 1.01, 0.57, 2.11, 193, 0.12)
    m.brick(s * 1.82, 0.47, 0, 1, 0.53, 2.08, 221, 0.17)
    m.brick(s * 1.82, -13, -1.6, 0.28, 8.8, 0.32, 43)
    m.brick(s * 1.82, -9.72, -1.6, 0.1, 5.51, 0.46, 222)
  }
  // Broken voussoirs above the flywheel.
  for (let i = 0; i < 13; i++) {
    const a = (Math.PI * (i + 0.016)) / 13,
      b = (Math.PI * (i + 0.982)) / 13
    const at = (angle: number, r: number, z: number): V => [
      Math.cos(angle) * r,
      0.91 + Math.sin(angle) * r,
      z,
    ]
    const r = i === 6 ? 2.54 : 2.28
    const back = [at(a, 1.41, 1), at(b, 1.41, 1), at(b, r, 1), at(a, r, 1)]
    const front = [at(a, 1.41, -1), at(b, 1.41, -1), at(b, r, -1), at(a, r, -1)]
    m.join(front, back, 121)
    m.face(front, 185)
    m.face(back.reverse(), 210)
  }
  prism(m, 0, 0, 0, 1.06, 2.15)
  for (const s of [-1, 1]) prism(m, s * 1.85, 1.67, 0, 0.58, 1.69)
  return m.geometry()
}

export function flywheel() {
  const m = new Sculpt()
  const p = (a: number, r: number, z: number): V => [Math.cos(a) * r, Math.sin(a) * r, z]
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16,
      b = a + Math.PI / 16
    const r = i % 2 === 0 ? 2.54 : 2.23
    const front = [p(a, 1.91, -0.22), p(b, 1.91, -0.22), p(b, r, -0.22), p(a, r, -0.22)]
    const back = [p(a, 1.91, 0.22), p(b, 1.91, 0.22), p(b, r, 0.22), p(a, r, 0.22)]
    m.join(front, back, 65, Face.wheel)
    m.face(front, 174, Face.wheel)
    m.face(back.reverse(), 184, Face.wheel)
    if (i % 4 === 0) {
      m.face(
        [p(a, 0.69, -0.05), p(a + 0.28, 0.69, -0.05), p(a + 0.13, 1.95, -0.05), p(a, 1.95, -0.05)],
        117,
        Face.wheel,
      )
    }
  }
  return m.geometry()
}

export function skerry() {
  const m = new Sculpt()
  const random = noise(0.834)
  const ring = m.ring(0, 0, 0, 2, 2, 0.5)
  for (const v of ring) v[1] = random() * 0.25
  m.face(ring, 162, Face.ore)
  m.join(m.ring(0.3, -1, 0, 0.74, 0.8, 0.15), ring, 75, Face.ore)
  return m.geometry()
}

// One spindle beneath each concourse. The teeth, relief and windows share a
// pivot so the mechanism turns without submitting an object per tooth.
export function orrery() {
  const m = new Sculpt()
  const point = (a: number, r: number, h: number): V => [Math.cos(a) * r, h, Math.sin(a) * r]
  function band(a: number, b: number, inner: number, outer: number, h: number, gray: number) {
    const layer = (y: number) => [
      point(a, inner, y),
      point(b, inner, y),
      point(b, outer, y),
      point(a, outer, y),
    ]
    const hi = layer(h)
    m.join(layer(-0.69), hi, 52, Face.orrery)
    m.face(hi, gray, Face.orrery)
  }
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI) / 36,
      b = ((i + 1) * Math.PI) / 36
    band(a, b, 5.4, 6.54, 0, 144)
    band(a, b, 5.59, 5.92, 0.02, 65)
    if (i % 2 === 0) band(a, b, 6.54, 7.23, 0, 161)
    if (i % 6 === 0) {
      band(a, b + 0.1, 2.25, 5.4, 0, 98)
      band(a + 0.04, b + 0.06, 2.25, 5.4, 0.04, 183)
    }
    band(a, b, 1.84, 2.25, 0.09, 192)
  }
  return m.geometry()
}
