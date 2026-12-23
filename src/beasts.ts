// Rigid plates on articulated joints. Share the fighter ink, shadow and contour
// passes, with a single skinned surface for all of a body's moving parts.
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from 'three'

export type V = [number, number, number]
type Section = [number, number, number, number]
const tau = Math.PI * 2
const v = (p: V) => new Vector3(...p)
const point = (a: Vector3): V => [a.x, a.y, a.z]
export const ink = 0,
  shell = 1,
  scale = 2,
  fang = 3,
  iron = 5,
  white = 7,
  light = 8

// Capitals built from bars, in a square one unit across.
const GLYPHS: Record<string, [number, number, number, number][]> = {
  E: [
    [-0.42, -0.5, -0.18, 0.5],
    [-0.18, 0.28, 0.42, 0.5],
    [-0.18, -0.11, 0.28, 0.11],
    [-0.18, -0.5, 0.42, -0.28],
  ],
  H: [
    [-0.45, -0.5, -0.2, 0.5],
    [0.2, -0.5, 0.45, 0.5],
    [-0.2, -0.11, 0.2, 0.11],
  ],
  T: [
    [-0.46, 0.26, 0.46, 0.5],
    [-0.13, -0.5, 0.13, 0.26],
  ],
  L: [
    [-0.4, -0.5, -0.14, 0.5],
    [-0.14, -0.5, 0.4, -0.26],
  ],
  F: [
    [-0.4, -0.5, -0.15, 0.5],
    [-0.15, 0.27, 0.42, 0.5],
    [-0.15, -0.09, 0.28, 0.13],
  ],
  U: [
    [-0.45, -0.5, -0.2, 0.5],
    [0.2, -0.5, 0.45, 0.5],
    [-0.2, -0.5, 0.2, -0.27],
  ],
}
export class Carving {
  readonly pivots: Record<string, V> = {}
  private positions: number[] = []
  private colors: number[] = []
  private joints: number[] = []
  private weights: number[] = []
  private index = 0
  joint(name: string, at: V) {
    this.index = Object.keys(this.pivots).length
    this.pivots[name] = at
  }
  private face(slot: number, vertices: V[], strength = 1, dots = 0) {
    for (let i = 2; i < vertices.length; i++) {
      for (const p of [vertices[0], vertices[i - 1], vertices[i]]) {
        this.positions.push(...p)
        this.colors.push(slot, strength, dots)
        this.joints.push(this.index, 0, 0, 0)
        this.weights.push(1, 0, 0, 0)
      }
    }
  }
  private band(slot: number, a: V[], b: V[], shade = 1) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length
      this.face(slot, [a[i], a[j], b[j], b[i]], shade, i % 4 === 2 ? 0.78 : 0.14)
    }
  }
  // Cut gemstone or socket with its face looking out along +Z.
  gem(slot: number, x: number, y: number, z: number, w: number, h: number, d: number, n = 8, tilt = 0) {
    const slice = (depth: number, r: number) =>
      Array.from({ length: n }, (_, i): V => {
        const a = (tau * (i + 0.5)) / n
        const u = w * Math.cos(a) * r,
          t = h * Math.sin(a) * r
        return [
          x + u * Math.cos(tilt) - t * Math.sin(tilt),
          y + t * Math.cos(tilt) + u * Math.sin(tilt),
          z + depth * d,
        ]
      })
    const back = slice(-1, 0.48),
      rim = slice(-0.24, 1),
      front = slice(0.55, 0.89),
      cap = slice(1, 0.54)
    this.band(slot, back, rim, 0.58)
    this.band(slot, rim, front, 0.86)
    this.band(slot, front, cap)
    this.face(slot, cap, 1.12)
    this.face(slot, back.reverse(), 0.65)
  }
  // A squared block with a chamfered face, rolled, tipped back by pitch and turned by yaw.
  // `letter` raises that glyph on its +Z face, the way type is cast.
  block(slot: number, at: V, size: V, yaw = 0, roll = 0, letter?: string, pitch = 0) {
    const [w, h, d] = size.map((n) => n / 2)
    const put = (x: number, y: number, z: number): V => {
      const u = x * Math.cos(roll) - y * Math.sin(roll),
        v = x * Math.sin(roll) + y * Math.cos(roll)
      const t = v * Math.cos(pitch) + z * Math.sin(pitch)
      z = z * Math.cos(pitch) - v * Math.sin(pitch)
      return [
        at[0] + u * Math.cos(yaw) + z * Math.sin(yaw),
        at[1] + t,
        at[2] - u * Math.sin(yaw) + z * Math.cos(yaw),
      ]
    }
    const c = Math.min(w, h, d) * 0.16
    const ring = (a: number, b: number, z: number) => [
      put(-a, -b, z),
      put(a, -b, z),
      put(a, b, z),
      put(-a, b, z),
    ]
    const back = ring(w - c, h - c, -d),
      rear = ring(w, h, c - d),
      front = ring(w, h, d - c),
      cap = ring(w - c, h - c, d)
    this.band(slot, back, rear, 0.6)
    this.band(slot, rear, front, 0.86)
    this.band(slot, front, cap, 1.05)
    this.face(slot, cap, 1.1)
    this.face(slot, back.reverse(), 0.6)
    if (!letter) return
    for (const [x0, y0, x1, y1] of GLYPHS[letter]) {
      const k = Math.min(w, h) * 1.36
      const near = [
        put(x0 * k, y0 * k, d),
        put(x1 * k, y0 * k, d),
        put(x1 * k, y1 * k, d),
        put(x0 * k, y1 * k, d),
      ]
      const z = d + Math.min(w, h) * 0.16
      const far = [
        put(x0 * k, y0 * k, z),
        put(x1 * k, y0 * k, z),
        put(x1 * k, y1 * k, z),
        put(x0 * k, y1 * k, z),
      ]
      this.band(ink, near, far)
      this.face(fang, far, 1.15)
    }
  }
  // Growing ridges, tendons and curved horns. Parallel transport prevents
  // adjacent polygon rings twisting as a spine bends around a corner.
  horn(slot: number, ...spine: Section[]) {
    let last: V[] | undefined
    let u = new Vector3()
    for (let i = 0; i < spine.length; i++) {
      const [x, y, z, r] = spine[i]
      const a = spine[Math.max(0, i - 1)],
        b = spine[Math.min(spine.length - 1, i + 1)]
      const t = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
      if (!i) u.set(0, Math.abs(t.y) < 0.85 ? 1 : 0, Math.abs(t.y) < 0.85 ? 0 : 1)
      const w = new Vector3().crossVectors(t, u).normalize()
      u = new Vector3().crossVectors(w, t)
      const ring = Array.from({ length: 7 }, (_, j) =>
        point(
          new Vector3(x, y, z)
            .addScaledVector(u, Math.cos((j * tau) / 7) * Math.max(r, 0.002))
            .addScaledVector(w, Math.sin((j * tau) / 7) * Math.max(r, 0.002)),
        ),
      )
      if (last) this.band(slot, last, ring)
      else this.face(slot, [...ring].reverse())
      last = ring
    }
    this.face(slot, last!)
  }
  // Rings of [height, radius] turned about the vertical, bottom to top.
  lathe(slot: number, rings: readonly [number, number][], n = 14, x = 0, z = 0) {
    let last: V[] | undefined
    for (const [y, r] of rings) {
      const ring = Array.from({ length: n }, (_, i): V => {
        const a = (tau * i) / n
        return [x + r * Math.sin(a), y, z + r * Math.cos(a)]
      })
      if (last) this.band(slot, last, ring)
      last = ring
    }
  }
  // An edged, swept plate with a raised central fold. Points go around
  // the silhouette in either direction, with the bright face toward +Z.
  blade(slot: number, ...rim: V[]) {
    const centre = rim.reduce((acc, p) => acc.add(v(p)), new Vector3()).divideScalar(rim.length)
    if (v(rim[0]).sub(centre).cross(v(rim[1]).sub(centre)).z < 0) rim.reverse()
    const bevel = rim.map((p) =>
      point(
        v(p)
          .lerp(centre, 0.13)
          .add(new Vector3(0, 0, 0.022)),
      ),
    )
    this.band(ink, rim, bevel)
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length
      this.face(
        slot,
        [bevel[i], bevel[j], [centre.x, centre.y, centre.z + 0.115]],
        i % 2 ? 1.15 : 0.69,
        i % 2 ? 0.1 : 0.7,
      )
      this.face(slot, [rim[j], rim[i], [centre.x, centre.y, centre.z - 0.085]], 0.74)
    }
  }
  finish() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('art', new Float32BufferAttribute(this.colors, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(this.joints, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(this.weights, 4))
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return { geometry, pivots: this.pivots }
  }
}
