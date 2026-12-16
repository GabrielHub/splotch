import { BufferGeometry, Float32BufferAttribute } from 'three'
import { noise } from './pigment.ts'

// Per-face finish controls the screen-printed marks, the parts of a prop
// that take dye, and the moving fabric and spectators above the ring.
const Face = {
  stone: 0,
  floor: 1,
  bolt: 2,
  foot: 3,
  brim: 4,
  dye: 5,
  seal: 6,
  fan: 7,
  flag: 8,
  arm: 9,
  visor: 10,
  rim: 11,
}
type V = [number, number, number]

// Build an entire section in one geometry for instancing. Vertices are split
// at the edges so the bevels and cut stone catch highlights individually.
class Sculpt {
  phase = 0
  pos: number[] = []
  finish: number[] = []
  uv: number[] = []
  winding: number[] = []
  face(vertices: V[], gray: number, style = Face.stone, tex?: number[]) {
    const base = this.pos.length / 3
    const value = (gray / 255) ** 2.2
    vertices.forEach((v, i) => {
      this.pos.push(...v)
      this.finish.push(value, style, this.phase)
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

  // Sections widen at the outer radius. No overlap where adjacent stands meet.
  tier(y: number, z: number, h: number, d: number, gray: number, style = Face.stone) {
    const a = z - d / 2,
      b = z + d / 2,
      k = Math.tan(Math.PI / 32)
    const ring = (y: number): V[] => [
      [-(16.5 + a) * k, y, a],
      [-(16.5 + b) * k, y, b],
      [(16.5 + b) * k, y, b],
      [(16.5 + a) * k, y, a],
    ]
    this.join(ring(y), ring(y + h), gray, style)
    this.face(ring(y + h), gray, style)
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
    m.face(upper, 255, Face.floor)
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
        cell.map(([x, , z]) => [x, -0.166, z]),
        edge,
        52,
      )
    })
    m.brick(0, -0.55, 0, 2, 0.38, 2, 32)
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

function arcade(m: Sculpt) {
  m.tier(0.04, 6.79, 5.96, 0.92, 74)
  m.tier(5.98, 6.79, 0.38, 1.08, 210)
  m.tier(6.36, 7.07, 5.2, 0.65, 48)
  for (const side of [-1, 1]) {
    m.brick(side * 1.94, 6.1, 6.51, 0.65, 4.24, 0.9, 169, 0.12)
    m.brick(side * 1.94, 6.28, 6.51, 0.78, 1, 1.12, 205, 0.08)
    m.brick(side * 1.94, 9.2, 6.51, 0.79, 0.28, 1.1, 218, 0.08)
  }
  for (let i = 0; i < 11; i++) {
    const a = ((i + 0.014) * Math.PI) / 11,
      b = ((i + 0.986) * Math.PI) / 11
    const p = (t: number, r: number, z: number): V => [Math.cos(t) * r, 9.47 + Math.sin(t) * r, z]
    const radius = i === 5 ? 2.19 : 2.08,
      z = i === 5 ? 5.75 : 5.89
    m.face([p(a, 1.59, z), p(b, 1.59, z), p(b, radius, z), p(a, radius, z)], i === 5 ? 255 : 201)
    m.face([p(a, 1.59, z), p(a, 1.59, 6.82), p(b, 1.59, 6.82), p(b, 1.59, z)], 138)
  }
  m.tier(11.49, 6.79, 0.23, 1.69, 152)
  m.tier(11.72, 6.79, 0.47, 1.51, 211)
  m.tier(12.19, 6.79, 0.12, 1.65, 252)
  for (const side of [-1, 1]) {
    m.brick(side * 1.38, 12.31, 6.79, 1.33, 0.72, 1.24, 213, 0.11)
    m.brick(side * 1.38, 12.92, 6.79, 1.47, 0.28, 1.36, 234, 0.1)
  }
}

function banner(m: Sculpt) {
  m.brick(0.08, 7.9, 6.34, 2.16, 3.72, 0.09, 28)
  m.brick(0, 7.56, 6.02, 2.12, 4.3, 0.1, 47)
  m.brick(0, 11.38, 5.86, 2.55, 0.13, 0.14, 166, 0.04)
  m.face(
    [
      [-1.06, 7.57, 5.97],
      [1.06, 7.57, 5.97],
      [0, 6.74, 5.94],
    ],
    47,
  )
  m.face(
    [
      [1.03, 8.31, 5.95],
      [-1.03, 8.31, 5.95],
      [-1.03, 10.37, 5.95],
      [1.03, 10.37, 5.95],
    ],
    255,
    Face.seal,
  )
  for (const x of [-0.88, 0.88]) m.brick(x, 7.52, 5.95, 0.055, 3.85, 0.04, 209)
  for (let j = 0; j < 2; j++) {
    const y = 7.55 + j * 0.28
    for (const s of [-1, 1]) {
      const arc: V[] = [
        [0, y - 0.52, 5.91],
        [0.82 * s, y, 5.91],
        [0.82 * s, y + 0.15, 5.91],
        [0, y - 0.37, 5.91],
      ]
      m.face(s < 0 ? arc : arc.reverse(), 236, Face.dye)
    }
  }
}

function spectator(m: Sculpt, x: number, y: number, z: number, random: () => number) {
  const h = 0.27 + 0.28 * random(),
    gray = 86 + 145 * random()
  const raised = random() < 0.5
  const celebrant = random() < 0.52
  m.phase = 9.42 * random()
  const shoulders = m.ring(x, y + h, z, 0.51, 0.38)
  m.join(m.ring(x, y - 0.085, z, 0.38, 0.28), shoulders, gray * 0.51, Face.fan)
  m.face(shoulders, gray * 0.76, Face.fan)
  const chin = m.ring(x, y + h, z, 0.43, 0.36)
  const brow = m.ring(x, y + h + 0.395, z, 0.53, 0.45)
  const crown = m.ring(x, y + h + 0.47, z, 0.44, 0.39)
  m.join(chin, brow, gray, Face.fan)
  m.join(brow, crown, gray * 1.14, Face.fan)
  m.face(crown, gray, Face.fan)
  const v = z - 0.231
  m.face(
    [
      [x + 0.172, y + h + 0.06, v],
      [x - 0.172, y + h + 0.06, v],
      [x - 0.21, y + h + 0.34, v],
      [x + 0.21, y + h + 0.34, v],
    ],
    245,
    Face.visor,
  )
  if (celebrant) {
    for (const side of [-1, 1]) {
      const a: V = [x + 0.21 * side, y + h + 0.47, z - 0.14],
        b: V = [x + 0.07 * side, y + h + 0.47, z - 0.14]
      const c: V = [x + 0.19 * side, y + h + 0.47, z + 0.05]
      const tip: V = [x + 0.254 * side, y + h + (side < 0 ? 0.68 : 0.599), z + 0.037]
      for (const tri of [
        [a, b, tip],
        [b, c, tip],
        [c, a, tip],
      ]) {
        m.face(side < 0 ? tri.reverse() : tri, gray, Face.fan)
      }
    }
  } else {
    m.brick(x, y + h + 0.47, z, 0.089, 0.08, 0.37, gray * 0.55, 0, Face.fan)
  }
  for (const side of [-1, 1]) {
    const waving = raised && (side > 0 || celebrant)
    const top = waving ? h + 0.49 : h - 0.04
    const arm = side * 0.25 + x
    m.join(
      m.ring(arm, y + 0.06, z - 0.065, 0.114, 0.081),
      m.ring(arm, y + top, z - 0.113, 0.14, 0.13),
      gray * 0.64,
      waving ? Face.arm : Face.fan,
    )
    m.brick(arm, y + top, z - 0.125, 0.174, 0.18, 0.194, gray * 1.08, 0, waving ? Face.arm : Face.fan)
  }
}

function pennant(m: Sculpt, x: number, y: number, z: number) {
  m.brick(x, y - 2.03, z, 0.065, 2.11, 0.065, 45)
  m.brick(x, y, z, 0.111, 0.112, 0.111, 216)
  const edge = (t: number, low: boolean): V => [
    x + t * 1.47,
    y - (low ? 0.79 - 0.38 * t : 0.04 + 0.21 * t),
    z + 0.045,
  ]
  for (let i = 0; i < 8; i++) {
    const a = i / 8,
      b = (i + 1) / 8
    const corners = [edge(b, true), edge(a, true), edge(a, false), edge(b, false)]
    m.face(corners, 245, Face.flag, [b, 1, a, 1, a, 0, b, 0])
    m.face(corners.reverse(), 223, Face.flag, [b, 0, a, 0, a, 1, b, 1])
  }
}

export function audience(variant: number) {
  const m = new Sculpt()
  const random = noise(0.3781 * (variant + 1))
  for (let i = 0; i < 5; i++) {
    const z = 1 + i * 1.06,
      y = 3.49 + i * 0.62
    const columns = 5 + Math.floor(i * 0.4)
    for (let j = 0; j < columns; j++) {
      if (random() < 0.105) continue
      const x = (j + 0.5 - columns * 0.5) * 0.638
      const v = z + 0.29 * (random() - 0.5)
      spectator(m, x, y, v, random)
    }
  }
  if (variant % 2 === 1) pennant(m, -1.32, 6.63, 1.52)
  return m.geometry()
}

export function stands(variant: number) {
  const m = new Sculpt()
  // Seen through a breach in the neighbouring section.
  m.tier(-10, 13.1, 9.23, 27, 42)
  arcade(m)
  if (variant === 0 || variant === 2) banner(m)
  for (let i = 0; i < 5; i++) {
    const z = 1 + i * 1.06,
      y = 3.49 + i * 0.62
    m.tier(0.2, z, y - 0.2, 1.08, 85 + i * 14)
    m.tier(y - 0.16, z, 0.18, 1.1, 156 + i * 13)
  }
  m.tier(-0.68, 0, 4.1, 1, 129)
  m.tier(0.13, 0, 0.22, 1.15, 60)
  m.tier(2.95, 0, 0.24, 1.09, 59)
  m.tier(3.18, 0, 0.33, 1.19, 215)
  m.tier(3.51, 0, 0.09, 1.12, 212, Face.rim)
  // Recessed wall panel and colored enamel badges.
  m.brick(0, 0.29, -0.51, 2.97, 2.7, 0.07, 60)
  m.brick(0, 0.38, -0.53, 2.89, 2.55, 0.079, 173, 0.02, Face.dye)
  for (const s of [-1, 1]) {
    m.brick(s * 1.41, 0.15, -0.56, 0.19, 2.99, 0.19, 123, 0.04)
    m.brick(s * 1.41, 0.39, -0.64, 0.14, 2.33, 0.092, 209, 0.018)
    m.brick(s * 1.41, 2.76, -0.58, 0.33, 0.29, 0.41, 217, 0.036)
  }
  if (variant === 0 || variant === 2) {
    m.brick(0, 0.43, -0.605, 2.31, 2.45, 0.12, 29, 0.045)
    m.face(
      [
        [1.05, 0.63, -0.68],
        [-1.05, 0.63, -0.68],
        [-1.05, 2.73, -0.68],
        [1.05, 2.73, -0.68],
      ],
      255,
      Face.seal,
    )
  } else {
    for (let i = 0; i < 3; i++) {
      const x = i * 0.67 - 0.91
      const s = variant === 1 ? 1 : -1
      for (const dy of [-1, 1]) {
        const strip: V[] = [
          [x * s, 1.67 + dy * 0.89, -0.59],
          [(x + 0.52) * s, 1.67 + dy * 0.89, -0.59],
          [(x + 1.04) * s, 1.67, -0.59],
          [(x + 0.52) * s, 1.67, -0.59],
        ]
        m.face(dy * s > 0 ? strip : strip.reverse(), 77)
      }
    }
  }
  return m.geometry()
}

// A breached sector reveals the buried masonry and the drop beyond the lip.
// Falling fighters can clear the gap before they reach the lower terraces.
export function breach() {
  const m = new Sculpt()
  const random = noise(0.7406)
  m.tier(-1.68, -0.54, 1.28, 0.62, 41)
  m.tier(-0.4, -0.28, 0.47, 0.31, 69)
  m.tier(0.07, -0.28, 0.026, 0.31, 197, Face.dye)
  for (let j = -3; j <= 3; j++) {
    const x = j * 0.412
    m.face(
      [
        [x - 0.18, 0.102, -0.43],
        [x - 0.045, 0.102, -0.13],
        [x + 0.18, 0.102, -0.13],
        [x + 0.045, 0.102, -0.43],
      ],
      26,
    )
  }
  m.tier(-9, 6, 1, 14, 28)
  m.tier(-9, 8.7, 6.64, 2.1, 39)
  m.tier(-9, 7.05, 5.35, 1.28, 35)
  for (let i = 0; i < 7; i++) {
    m.tier(-9, 10.8 + 2.5 * i, 7.34 + i * 0.19, 2.5, 62 + i * 7)
    m.tier(-1.65 + i * 0.19, 10.8 + 2.5 * i, 0.15, 2.5, 64 + i * 9)
  }
  for (let i = 0; i < 15; i++) {
    const x = random() * 2.55 - 1.275,
      z = random() * 6.04 + 0.38
    const y = -5.1 + random() * 1.69
    const width = 0.5 + random() * 0.72,
      depth = 0.6 + random() * 0.58
    const lo = m.ring(x, -8, z, width, depth, 0.08)
    const upper = m.ring(x, y, z, width, depth, 0.08)
    const a = random() - 0.5,
      b = random() - 0.5
    for (const p of upper) p[1] += (p[0] - x) * a + (p[2] - z) * b
    m.join(lo, upper, 36)
    m.face(upper, 55 + random() * 37)
  }
  for (let j = 0; j < 5; j++) {
    const x = -1.34 + j * 0.68
    const h = 0.11 + random() * 0.51
    const lo = m.ring(x, -5, 0.33, 0.62, 0.81, 0.08)
    const hi = m.ring(x, -0.95 + h, 0.35, 0.55, 0.72, 0.08)
    const t = random() - 0.5
    for (const p of hi) p[1] += t * (p[0] - x) + random() * 0.11
    m.join(lo, hi, 63)
    m.face(hi, 126, Face.dye)
  }
  return m.geometry()
}
