// Rigid plates on articulated joints. Share the fighter ink, shadow and contour
// passes, with a single skinned surface for all of a guardian's moving parts.
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from 'three'
import type { BossKind } from './enemies'

type V = [number, number, number]
type Section = [number, number, number, number]
const tau = Math.PI * 2
const sides = [-1, 1]
const v = (p: V) => new Vector3(...p)
const point = (a: Vector3): V => [a.x, a.y, a.z]
const ink = 0,
  shell = 1,
  scale = 2,
  fang = 3,
  iron = 5,
  white = 7,
  light = 8

class Carving {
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

function eye(m: Carving, side: number, x: number, y: number, z: number, r: number, tilt = 0.36) {
  m.gem(ink, side * x, y, z, r, r * 0.54, 0.095, 6, side * tilt)
  m.gem(light, side * x, y, z + 0.06, r * 0.86, r * 0.37, 0.06, 6, side * tilt)
  m.gem(white, side * x, y, z + 0.11, r * 0.15, r * 0.27, 0.02, 5)
}
function fangs(m: Carving, y: number, z: number, w: number, n: number, h: number, sign: number) {
  for (let i = 0; i < n; i++) {
    const t = (i * 2) / (n - 1) - 1
    const x = w * t,
      depth = z - 0.22 * t * t
    const length = h * (i % 2 ? 0.65 : 1) * (1 + 0.38 * t * t)
    m.horn(
      fang,
      [x, y, depth, (w / n) * 0.91],
      [x * 0.97, y + sign * length * 0.55, depth + 0.05, (w / n) * 0.58],
      [x * 0.89, y + sign * length, depth + 0.03, 0],
    )
  }
}
function monolith(m: Carving) {
  // Fortress beetle. Interlocking scarlet armour opens around the brood maw.
  m.gem(scale, 0, 1, -0.24, 0.93, 0.85, 0.99)
  for (let i = 0; i < 4; i++) {
    const z = -1.06 + i * 0.32
    m.gem(i === 0 ? iron : shell, 0, 1.18 + i * 0.073, z, 0.6 + i * 0.135, 0.58, 0.23)
    m.gem(light, 0, 1.71 + i * 0.073, z, 0.07, 0.045, 0.18)
  }
  m.gem(ink, 0, 1, 0.39, 0.86, 0.83, 0.61, 10)
  m.gem(2, 0, 0.83, 0.92, 0.58, 0.47, 0.16)
  m.gem(ink, 0, 0.82, 1, 0.5, 0.41, 0.12)
  m.gem(light, 0, 0.82, 1.105, 0.28, 0.22, 0.025)
  m.gem(ink, 0, 0.82, 1.13, 0.19, 0.17, 0.02)
  fangs(m, 1.1, 1.17, 0.48, 9, 0.255, -1)
  m.joint('jaw', [0, 0.65, 0.61])
  m.gem(shell, 0, 0.51, 0.79, 0.62, 0.26, 0.36, 6)
  fangs(m, 0.64, 1.16, 0.47, 8, 0.21, 1)
  for (const s of sides) {
    m.joint('flank' + s, [s * 0.4, 1.03, 0.22])
    m.horn(iron, [s * 0.6, 1.33, 0.15, 0.33], [s * 1.07, 1.62, 0.02, 0.23], [s * 1.43, 2.17, -0.22, 0])
    m.horn(fang, [s * 1.07, 1.62, 0.02, 0.207], [s * 1.29, 1.91, -0.08, 0.125], [s * 1.43, 2.18, -0.22, 0])
    m.blade(
      shell,
      [s * 0.26, 1.63, 0.58],
      [s * 0.93, 1.84, 0.26],
      [s * 1.26, 1.42, 0.43],
      [s * 0.8, 0.81, 0.76],
      [s * 0.54, 1, 0.88],
    )
    for (let j = 0; j < 3; j++)
      m.blade(
        iron,
        [s * (0.82 - j * 0.045), 1.44 - j * 0.18, 0.69],
        [s * (1.44 - j * 0.09), 1.7 - j * 0.23, 0.38],
        [s * (1.1 - j * 0.08), 1.28 - j * 0.2, 0.56],
      )
    m.joint('tusk' + s, [s * 0.59, 1.18, 0.77])
    m.horn(shell, [s * 0.58, 1.13, 0.78, 0.21], [s * 0.78, 0.79, 0.99, 0.19], [s * 0.63, 0.39, 1.23, 0.145])
    m.horn(fang, [s * 0.65, 0.46, 1.2, 0.163], [s * 0.44, 0.34, 1.33, 0.111], [s * 0.24, 0.61, 1.38, 0])
    m.horn(fang, [s * 0.73, 0.72, 1, 0.105], [s * 0.53, 0.81, 1.26, 0])
  }
  m.joint('mask', [0, 1.25, 0.5])
  m.gem(iron, 0, 1.48, 0.42, 0.78, 0.56, 0.49)
  for (const s of sides) {
    m.horn(shell, [s * 0.46, 1.68, 0.51, 0.255], [s * 0.72, 2.08, 0.32, 0.17], [s * 0.77, 2.48, 0.11, 0])
    m.blade(shell, [0, 1.88, 0.8], [s * 0.98, 2.16, 0.41], [s * 0.65, 1.51, 0.84], [s * 0.1, 1.32, 1.12])
    eye(m, s, 0.29, 1.33, 0.97, 0.251)
    eye(m, s, 0.55, 1.49, 0.81, 0.114)
    eye(m, s, 0.51, 1.22, 0.87, 0.091)
  }
  m.blade(shell, [0, 1.18, 1.11], [0.23, 1.76, 0.85], [0, 2.66, 0.53], [-0.23, 1.76, 0.85])
  m.blade(iron, [0, 1.46, 1.1], [0.088, 1.8, 1.01], [0, 2.17, 0.86], [-0.088, 1.8, 1.01])
}
function overprint(m: Carving) {
  // Two independently turning, notched print wheels around a slit pupil.
  m.gem(iron, 0, 1.29, 0, 0.87, 0.87, 0.68, 12)
  for (let k = 0; k < 2; k++) {
    m.joint('wheel' + k, [0, 1.29, 0])
    const n = k ? 12 : 8
    const at = (a: number, r: number, z: number): V => [r * Math.sin(a), 1.29 + r * Math.cos(a), z]
    for (let i = 0; i < n; i++) {
      const a = (tau * (i + 0.2 * k)) / n,
        step = tau / n
      const r = k ? 0.76 : 1.03,
        z = k ? 0.53 : 0.13
      m.blade(
        k ? shell : scale,
        at(a, r * 0.72, z),
        at(a + 0.42 * step, r * 1.18, z),
        at(a + step, r * (k ? 1.34 : 1.52), z - 0.32),
        at(a + 0.92 * step, r * 0.79, z),
      )
      m.blade(
        k ? fang : light,
        at(a + step * 0.32, r * 0.92, z + 0.08),
        at(a + step * 0.58, r * 1.21, z + 0.08),
        at(a + step * 0.7, r * 0.88, z + 0.12),
      )
    }
  }
  m.joint('mask', [0, 1.29, 0.53])
  m.gem(ink, 0, 1.29, 0.58, 0.7, 0.7, 0.19, 14)
  m.gem(shell, 0, 1.29, 0.68, 0.58, 0.58, 0.22, 14)
  m.gem(light, 0, 1.29, 0.78, 0.5, 0.49, 0.19, 14)
  m.gem(ink, 0, 1.29, 0.87, 0.21, 0.5, 0.15, 6)
  m.gem(white, 0.077, 1.47, 1, 0.086, 0.09, 0.024)
  for (const s of sides)
    for (let i = 0; i < 3; i++) {
      const x = s * (0.27 + i * 0.28)
      m.joint('tendril' + s + ':' + i, [x, 1.06, -0.21])
      m.horn(
        i === 1 ? shell : scale,
        [x, 1.06, -0.21, 0.16],
        [x * 1.4, 0.52, -i * 0.21, 0.139],
        [s * (0.75 + i * 0.37), 0.16, -0.31, 0.099],
        [s * (0.89 + i * 0.4), 0.39, 0.01, 0.072],
        [s * (0.81 + i * 0.4), 0.63, 0.18, 0],
      )
    }
}
function kiln(m: Carving) {
  // A basalt furnace on six squat legs. Heat shines through the gaps.
  m.gem(iron, 0, 0.96, -0.06, 1.05, 0.94, 0.96, 10)
  for (const x of [-0.69, -0.21, 0.38, 0.75]) {
    const y = Math.abs(x) < 0.5 ? 2.17 : 1.82,
      z = -0.17
    m.horn(scale, [x * 0.7, 1.27, z, 0.29], [x, y, z, 0.2])
    for (const d of [0.04, 0.19, 0.34])
      m.horn(d === 0.19 ? light : iron, [x, y - d - 0.1, z, 0.236], [x, y - d, z, 0.24])
    m.horn(light, [x, y - 0.047, z, 0.17], [x, y + 0.05, z, 0.165])
  }
  m.gem(ink, 0, 0.85, 0.5, 0.97, 0.77, 0.58)
  m.gem(light, 0, 0.83, 0.78, 0.86, 0.53, 0.36, 10)
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.193
    m.horn(
      iron,
      [x, 1.32, 1.04 - x * x * 0.51, 0.072],
      [x, 0.99, 1.162 - x * x * 0.51, 0.06],
      [x, 0.67 + (i % 2) * 0.09, 1.17 - x * x * 0.51, 0.022],
    )
  }
  m.joint('jaw', [0, 0.47, 0.61])
  m.gem(scale, 0, 0.39, 0.76, 0.92, 0.27, 0.45, 8)
  fangs(m, 0.51, 1.22, 0.72, 9, 0.205, 1)
  for (const s of sides) {
    m.joint('flank' + s, [s * 0.66, 1.16, 0.07])
    for (let i = 0; i < 3; i++) {
      const z = 0.56 - i * 0.46
      m.gem(shell, s * 0.86, 1.03, z, 0.43, 0.51, 0.24, 6)
      m.horn(light, [s * 0.91, 1.21, z, 0.195], [s * 1.14, 1.48, z, 0.132])
      m.horn(iron, [s * 1.06, 1.38, z, 0.147], [s * (1.46 - i * 0.1), 1.7, z - 0.2, 0])
    }
  }
  m.joint('mask', [0, 1.35, 0.54])
  for (const s of sides) {
    m.blade(shell, [0, 1.15, 1.12], [s * 0.99, 1.36, 0.68], [s * 0.8, 1.69, 0.32], [0, 1.76, 0.63])
    eye(m, s, 0.43, 1.36, 0.94, 0.298, 0.25)
    m.horn(fang, [s * 0.85, 0.69, 0.72, 0.16], [s * 1.06, 0.85, 1.1, 0.12], [s * 1.12, 1.29, 1.15, 0])
  }
}
function dynamo(m: Carving) {
  // A ray with lightning-shaped vanes and copper induction coils.
  m.gem(scale, 0, 1.13, 0, 0.58, 0.63, 1.13, 8)
  for (const s of sides) {
    m.joint('flank' + s, [s * 0.38, 1.05, 0.04])
    for (let i = 0; i < 4; i++) {
      const z = 0.24 - i * 0.29,
        y = 1.96 - i * 0.29
      const x = 1.94 - i * 0.17
      m.blade(
        scale,
        [s * 0.22, 1.2 - i * 0.1, z],
        [s * 1.08, y, -0.12 + z],
        [s * x, y + 0.37, z - 0.55],
        [s * 1.56, y - 0.28, z - 0.41],
        [s * 0.59, y - 0.49, z + 0.04],
      )
      m.blade(
        shell,
        [s * 0.55, 1.22 - i * 0.17, z + 0.12],
        [s * 1.13, y - 0.17, z + 0.12],
        [s * (x - 0.04), y + 0.35, z - 0.49],
        [s * 1.29, y - 0.22, z - 0.08],
      )
    }
    m.gem(iron, s * 0.73, 1.36, 0.27, 0.34, 0.32, 0.31)
    m.gem(shell, s * 0.73, 1.36, 0.45, 0.23, 0.23, 0.18)
    m.gem(light, s * 0.73, 1.36, 0.53, 0.17, 0.17, 0.14)
    m.horn(scale, [s * 0.31, 1.36, -0.31, 0.23], [s * 0.49, 2.14, -0.52, 0.14], [s * 0.66, 2.51, -0.7, 0])
    for (let i = 0; i < 4; i++)
      m.horn(
        i === 3 ? light : shell,
        [s * (0.37 + i * 0.043), 1.59 + i * 0.169, -0.43, 0.21 - i * 0.013],
        [s * (0.39 + i * 0.043), 1.68 + i * 0.169, -0.43, 0.21 - i * 0.013],
      )
    m.joint('tusk' + s, [s * 0.25, 1, 0.58])
    m.horn(shell, [s * 0.32, 1.14, 0.66, 0.153], [s * 0.64, 0.92, 1, 0.116], [s * 0.43, 0.67, 1.29, 0])
  }
  m.joint('tail', [0, 1, -0.5])
  m.horn(scale, [0, 1.1, -0.55, 0.29], [0, 0.56, -1.39, 0.16], [0, 0.87, -2.1, 0.1], [0, 1.5, -2.6, 0])
  m.joint('mask', [0, 1.2, 0.6])
  m.blade(shell, [0, 0.76, 1.42], [0.45, 1.36, 0.8], [0, 1.88, 0.16], [-0.45, 1.36, 0.8])
  for (const s of sides) eye(m, s, 0.25, 1.21, 1.065, 0.215, 0.51)
}
function thicket(m: Carving) {
  m.gem(scale, 0, 0.81, -0.09, 0.78, 0.84, 0.75)
  // The central flytrap and its two snapping offshoots.
  for (const side of [0, -1, 1]) {
    const x = side,
      y = side ? 1.68 : 1.13,
      z = side ? 0 : 0.67,
      r = side ? 0.35 : 0.67
    m.joint(side ? 'flank' + side : 'mask', [side * 0.34, 0.72, 0.05])
    if (side)
      m.horn(scale, [side * 0.33, 0.69, -0.16, 0.215], [side * 1.15, 0.99, -0.3, 0.155], [x, y, z, 0.18])
    m.gem(iron, x, y, z, r, r, r * 0.52, 10)
    const at = (a: number, d: number, h: number): V => [
      x + d * r * Math.sin(a),
      y + d * r * Math.cos(a),
      z + r * h,
    ]
    for (let i = 0; i < 10; i++) {
      const a = (tau * i) / 10
      const l = i % 2 ? 1.42 : 1.89
      m.blade(
        i % 2 ? shell : scale,
        at(a - 0.48, 0.83, 0.16),
        at(a - 0.26, 1.27, 0),
        at(a + 0.28, l, -0.35),
        at(a + 0.42, 1.17, 0.11),
        at(a + 0.32, 0.76, 0.15),
      )
      m.horn(
        fang,
        [...at(a, 0.79, 0.42), 0.139 * r],
        [...at(a + 0.03, 0.64, 0.77), 0.089 * r],
        [...at(a + 0.19, 0.42, 0.83), 0],
      )
    }
    m.gem(light, x, y, z + r * 0.52, 0.46 * r, 0.44 * r, 0.16 * r)
    m.gem(ink, x, y, z + r * 0.65, r * 0.115, r * 0.32, r * 0.1, 6)
  }
  for (const s of sides) {
    m.joint('tusk' + s, [s * 0.32, 0.61, 0.52])
    m.horn(
      shell,
      [s * 0.3, 0.59, 0.58, 0.13],
      [s * 0.64, 0.41, 0.86, 0.111],
      [s * 0.99, 0.69, 0.98, 0.075],
      [s * 0.98, 1, 0.97, 0],
    )
  }
}

// Each pair needs to support the creature's weight at the gate. On the
// court their shapes echo what the player sees in the warning.
function hook(m: Carving, kind: BossKind, s: number) {
  m.joint('claw' + s, [0, 0, 0])
  switch (kind) {
    case 'monolith':
      m.gem(iron, 0, 0, 0, 0.36, 0.255, 0.31, 7)
      m.gem(shell, 0, 0.13, -0.07, 0.395, 0.263, 0.359, 7)
      for (let i = -1; i <= 1; i++) {
        const x = i * 0.198
        m.horn(fang, [x, 0, 0.16, 0.12], [x * 1.16, -0.055, 0.35, 0.104], [x * 1.2, -0.37, 0.46, 0])
      }
      return
    case 'overprint':
      // A floating cutting wheel in the same cracked lacquer as the iris.
      m.gem(iron, 0, 0, 0, 0.33, 0.33, 0.12)
      m.gem(ink, 0, 0, 0.078, 0.238, 0.238, 0.114)
      m.gem(light, 0, 0, 0.14, 0.139, 0.139, 0.08, 6)
      for (let i = 0; i < 6; i++) {
        const angle = (i * tau) / 6
        const p = (a: number, r: number, z: number): V => [
          s * Math.sin(angle + a) * r,
          Math.cos(angle + a) * r,
          z,
        ]
        m.blade(
          i % 2 ? scale : shell,
          p(0, 0.23, 0.06),
          p(0.71, 0.29, 0.07),
          p(1.24, 0.56, 0.15),
          p(0.12, 0.42, 0.11),
        )
      }
      return
    case 'dynamo':
      // Twin prongs, with the copper collars repeated from the generating coils.
      m.gem(iron, 0, 0, 0, 0.21, 0.23, 0.34, 6)
      m.gem(shell, 0, 0, 0.16, 0.234, 0.245, 0.155, 6)
      m.gem(light, 0, 0, 0.26, 0.15, 0.16, 0.13, 6)
      for (const sign of sides) {
        const x = sign * 0.18
        m.blade(
          scale,
          [x * 0.2, 0.09, 0.08],
          [x * 1.68, 0.21, 0.17],
          [x * 1.49, -0.15, 0.39],
          [x * 0.6, -0.57, 0.52],
        )
        m.blade(
          shell,
          [x * 0.78, 0.08, 0.23],
          [x * 1.68, 0.2, 0.24],
          [x * 1.47, -0.14, 0.44],
          [x * 0.65, -0.55, 0.55],
        )
      }
      return
    case 'kiln':
      // Massive cinder blocks with a glowing core between basalt plates.
      m.gem(ink, 0, 0, 0, 0.48, 0.47, 0.49, 4)
      m.gem(light, 0, 0, 0.17, 0.505, 0.484, 0.27, 4)
      m.gem(iron, 0, 0, 0.31, 0.52, 0.485, 0.211, 4)
      for (const x of [-0.17, 0, 0.17]) {
        m.gem(light, x, 0, 0.5, 0.055, 0.18, 0.026, 6)
        m.horn(scale, [x, 0.13, -0.03, 0.13], [x, 0.39, 0, 0.09], [x, 0.57, -0.07, 0])
      }
      return
    case 'thicket':
      // A tangled root, curling back on itself under a crown of leaves.
      for (let i = -1; i <= 1; i++) {
        const x = i * 0.165
        m.horn(
          i ? scale : shell,
          [0, 0, 0, 0.123],
          [x * 1.2, 0.03, 0.19, 0.11],
          [x, -0.25, 0.33, 0.071],
          [x * 1.4 - s * 0.11, -0.42, 0.24, 0.048],
          [x * 1.46 - s * 0.18, -0.37, 0.13, 0],
        )
        m.blade(
          i ? scale : shell,
          [0, 0, 0],
          [x * 1.6 - 0.16, 0.15, 0.19],
          [x * 2.9, 0.6 - Math.abs(x), 0.06],
          [x * 1.6 + 0.16, 0.15, 0.19],
        )
        m.horn(fang, [x, -0.19, 0.24, 0.062], [x, -0.15, 0.42, 0])
      }
      m.gem(light, 0, 0.13, 0.19, 0.136, 0.173, 0.13, 6)
  }
}

function sculpt(kind: BossKind) {
  const m = new Carving()
  m.joint('body', [0, 1, 0])
  const mould = { monolith, overprint, kiln, dynamo, thicket }
  mould[kind](m)
  for (const s of sides) {
    // The paired leading limbs hook over the parapet. Upper and lower
    // segments are aligned to +Y here and aimed at the elbow and wrist in pose.
    for (const segment of ['arm', 'fore']) {
      m.joint(segment + s, [0, 0, 0])
      const r = kind === 'kiln' ? 0.23 : kind === 'monolith' ? 0.19 : 0.13
      m.horn(scale, [0, 0, 0, r * 0.65], [0, 0.32, 0, r], [0, 1, 0, r * 0.76])
      if (kind === 'thicket') {
        m.horn(
          shell,
          [0, 0, 0, r * 0.55],
          [r, 0.36, -r, r * 0.62],
          [-r, 0.67, r, r * 0.59],
          [0, 1, 0, r * 0.62],
        )
        m.horn(fang, [0, 0.5, 0, r * 0.6], [r * 2, 0.68, 0, 0])
      } else {
        m.horn(shell, [0, 0.43, 0, r * 1.19], [0, 0.78, 0, r * 1.1])
        m.horn(
          kind === 'kiln' || kind === 'dynamo' ? light : iron,
          [0, 0.73, 0, r * 1.13],
          [0, 0.81, 0, r * 1.13],
        )
      }
    }
    hook(m, kind, s)
    if (kind === 'overprint' || kind === 'dynamo') continue
    for (let i = 0; i < 2; i++) {
      const z = -0.14 - 0.69 * i,
        w = 1.47 - 0.19 * i
      m.joint('leg' + s + ':' + i, [s * 0.45, 0.78, z])
      m.horn(
        scale,
        [s * 0.38, 0.77, z, 0.21],
        [s * w, 1.06, z - 0.15, 0.14],
        [s * (w - 0.12), 0.24, z - 0.16, 0.116],
        [s * (w - 0.29), 0, z, 0],
      )
      m.horn(
        shell,
        [s * w, 0.8, z - 0.15, 0.19],
        [s * w, 1.07, z - 0.15, 0.181],
        [s * (w + 0.16), 1.34, z - 0.32, 0],
      )
    }
  }
  return m.finish()
}
const carvings = new Map<BossKind, ReturnType<typeof sculpt>>()
export function beastArt(kind: BossKind) {
  let model = carvings.get(kind)
  if (!model) carvings.set(kind, (model = sculpt(kind)))
  return model
}
