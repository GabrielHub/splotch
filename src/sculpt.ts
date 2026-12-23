// How a creature is cut. Every piece is a closed solid with a few large flat
// faces, a rolled edge that catches the sun, halftone where it turns away from
// it and an ink line of its own, exactly like the fighters. See the creature
// rules in docs/ART_DIRECTION.md.
import {
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  ShapeUtils,
  Uint16BufferAttribute,
  Vector2,
  Vector3,
} from 'three'

export type V = readonly [number, number, number]
// Which ink a face takes, how light it is printed and how much halftone it gets.
export type Tone = number | readonly [slot: number, tone?: number, dots?: number]
export type Ringed = readonly [x: number, y: number, z: number, r: number]
export type Bend = (p: Vector3) => readonly [to: string, share: number]
export type Cut = {
  // Width of the ink line. 0 leaves it out, for light and for paint on a face.
  line?: number
  // Width of the rolled edge.
  roll?: number
  // Follows a second joint by a share, for a skin that bends without a seam.
  bend?: Bend
}

// The inks of `inkMaterial`. The last three are a creature's own.
export const INK = 0,
  CORE = 1,
  CLOTH = 2,
  BONE = 3,
  RUBBER = 4,
  VISOR = 5,
  STEEL = 6,
  WHITE = 7,
  GLOW = 8,
  CORE2 = 10,
  CLOTH2 = 11,
  GLOW2 = 12

const LINE = 0.0105,
  ROLL = 0.02
const TAU = Math.PI * 2
const key = new Vector3(-0.38, 0.72, 0.58).normalize()
const a = new Vector3(),
  b = new Vector3(),
  c = new Vector3()

export class Sculpt {
  readonly pivots: Record<string, [number, number, number]> = {}
  readonly parents: Record<string, string | undefined> = {}
  private readonly names: string[] = []
  private index = 0
  private positions: number[] = []
  private normals: number[] = []
  private art: number[] = []
  private bones: number[] = []
  private weights: number[] = []
  private place = new Matrix4()

  // A new joint, at a point in the frame of `at`. What follows hangs from it.
  joint(name: string, at: V, parent?: string) {
    this.index = this.names.push(name) - 1
    a.set(...at).applyMatrix4(this.place)
    this.pivots[name] = [a.x, a.y, a.z]
    this.parents[name] = parent
  }
  on(name: string) {
    this.index = this.names.indexOf(name)
  }
  // Everything cut inside `make` is moved, turned and sized together.
  at(move: V, turn: V, make: () => void, size: number | V = 1) {
    const before = this.place.clone()
    this.place.multiply(new Matrix4().makeTranslation(...move))
    this.place.multiply(new Matrix4().makeRotationFromEuler(new Euler(...turn, 'YXZ')))
    this.place.multiply(
      typeof size === 'number' ? new Matrix4().makeScale(size, size, size) : new Matrix4().makeScale(...size),
    )
    make()
    this.place = before
  }
  // Once as drawn for the left, once mirrored for the right.
  both(make: (side: number) => void) {
    make(1)
    const before = this.place.clone()
    this.place.multiply(new Matrix4().makeScale(-1, 1, 1))
    make(-1)
    this.place = before
  }

  private push(p: Vector3, n: Vector3, slot: number, tone: number, dots: number, bend?: Bend) {
    this.positions.push(p.x, p.y, p.z)
    this.normals.push(n.x, n.y, n.z)
    this.art.push(slot, tone, dots)
    let to = 0,
      share = 0
    if (bend) {
      const [name, k] = bend(p)
      to = this.names.indexOf(name)
      share = Math.min(1, Math.max(0, k))
    }
    this.bones.push(share === 1 ? to : this.index, share === 1 ? 0 : to, 0, 0)
    this.weights.push(share === 1 ? 1 : 1 - share, share === 1 ? 0 : share, 0, 0)
  }

  // Any closed solid. Faces may be wound either way as long as they agree.
  solid(points: V[], faces: number[][], paint: Tone | ((face: number) => Tone), cut: Cut = {}) {
    const { line = LINE, roll = ROLL, bend } = cut
    const at = points.map((p) => new Vector3(...p).applyMatrix4(this.place))
    let volume = 0
    for (const f of faces)
      for (let i = 2; i < f.length; i++) volume += a.copy(at[f[0]]).dot(b.copy(at[f[i - 1]]).cross(at[f[i]]))
    const wound = volume < 0 ? faces.map((f) => [...f].reverse()) : faces
    const flat = wound.map((f) => {
      const n = new Vector3()
      f.forEach((v, i) => {
        const w = f[(i + 1) % f.length]
        n.add(c.copy(at[v]).cross(at[w]))
      })
      return n.lengthSq() < 1e-12 ? undefined : n.normalize()
    })
    const around = at.map(() => [] as Vector3[])
    wound.forEach((f, i) => flat[i] && f.forEach((v) => around[v].push(flat[i]!)))
    const soft = around.map((ns) => ns.reduce((sum, n) => sum.add(n), new Vector3()).normalize())
    const out = around.map((ns, v) => line / Math.max(0.6, ...ns.map((n) => n.dot(soft[v]))))
    const low = Math.min(...at.map((p) => p.y)),
      tall = Math.max(0.001, Math.max(...at.map((p) => p.y)) - low)
    wound.forEach((f, i) => {
      const n = flat[i]
      if (!n) return
      const own = typeof paint === 'function' ? paint(i) : paint
      const [slot, tone = 1, dots] = typeof own === 'number' ? [own] : own
      const plain = slot === INK || slot === GLOW || slot === GLOW2 || slot === WHITE
      const lit = n.dot(key)
      const print = plain ? tone : tone * (0.9 + 0.2 * lit)
      // Halftone gathers at the foot of a face that looks away from the light.
      const grain = (p: Vector3) =>
        plain ? 0 : (dots ?? (lit < 0.12 ? 0.74 : 0.2)) * Math.max(0, 1 - ((p.y - low) / tall) * 1.7)
      const inner =
        roll && !plain
          ? inset(
              f.map((v) => at[v]),
              n,
              roll,
            )
          : undefined
      const face = inner ?? f.map((v) => at[v])
      for (let k = 2; k < face.length; k++)
        for (const p of [face[0], face[k - 1], face[k]]) this.push(p, n, slot, print, grain(p), bend)
      if (inner)
        f.forEach((v, k) => {
          const j = (k + 1) % f.length,
            w = f[j]
          for (const [p, m, edge] of [
            [at[v], soft[v], 1.13],
            [at[w], soft[w], 1.13],
            [inner[j], n, 1],
            [at[v], soft[v], 1.13],
            [inner[j], n, 1],
            [inner[k], n, 1],
          ] as const)
            this.push(p, m, slot, print * edge, 0, bend)
        })
      if (!line) return
      const rim = f.map((v) => at[v].clone().addScaledVector(soft[v], out[v])).reverse()
      const back = n.clone().negate()
      for (let k = 2; k < rim.length; k++)
        for (const p of [rim[0], rim[k - 1], rim[k]]) this.push(p, back, INK, 1, 0, bend)
    })
  }

  // Skins a stack of outlines, all with the same number of points. An outline
  // of one point closes to a tip. `paint` takes the band and the side.
  loft(
    outlines: V[][],
    paint: Tone | ((band: number, side: number) => Tone),
    cut?: Cut & { cap?: Tone; base?: Tone },
  ) {
    const points = outlines.flat()
    const from: number[] = []
    let sum = 0
    for (const o of outlines) {
      from.push(sum)
      sum += o.length
    }
    const faces: number[][] = [],
      tones: Tone[] = []
    const tone = (band: number, side: number) => (typeof paint === 'function' ? paint(band, side) : paint)
    if (outlines[0].length > 2) {
      faces.push(outlines[0].map((_, i) => from[0] + i).reverse())
      tones.push(cut?.base ?? tone(0, 0))
    }
    for (let r = 0; r + 1 < outlines.length; r++) {
      const p = outlines[r].length,
        q = outlines[r + 1].length
      for (let i = 0; i < Math.max(p, q); i++) {
        const j = (i + 1) % Math.max(p, q)
        const face = [from[r] + (p > 1 ? i : 0)]
        if (p > 1) face.push(from[r] + j)
        if (q > 1) face.push(from[r + 1] + j)
        face.push(from[r + 1] + (q > 1 ? i : 0))
        faces.push(face)
        tones.push(tone(r, i))
      }
    }
    const last = outlines.length - 1
    if (outlines[last].length > 2) {
      faces.push(outlines[last].map((_, i) => from[last] + i))
      tones.push(cut?.cap ?? tone(last - 1, 0))
    }
    this.solid(points, faces, (i) => tones[i], cut)
  }

  // A box with its corners cut off, standing on y=0. `top` is the size of the
  // upper face against the lower.
  block(
    paint: Tone,
    at: V,
    [w, h, d]: V,
    cut: Cut & { bevel?: number; top?: number; turn?: V; cap?: Tone } = {},
  ) {
    const { bevel = 0.18, top = 1, turn = [0, 0, 0] } = cut
    const e = Math.min(w, d) * bevel,
      up = Math.min(h * 0.3, e)
    const ring = (y: number, k: number, by: number): V[] => {
      const x = (w / 2) * k - by,
        z = (d / 2) * k - by,
        n = e * k
      return [
        [-x + n, y, z],
        [x - n, y, z],
        [x, y, z - n],
        [x, y, -z + n],
        [x - n, y, -z],
        [-x + n, y, -z],
        [-x, y, -z + n],
        [-x, y, z - n],
      ]
    }
    this.at(at, turn, () =>
      this.loft(
        [ring(0, 1, up * 0.6), ring(up, 1, 0), ring(h - up, top, 0), ring(h, top, up * 0.6)],
        paint,
        cut,
      ),
    )
  }

  // A cut lump, `n` sides around and `rows` up.
  lump(
    paint: Tone | ((band: number, side: number) => Tone),
    at: V,
    [w, h, d]: V,
    cut: Cut & { n?: number; rows?: number; turn?: V; power?: number } = {},
  ) {
    const { n = 8, rows = 3, turn = [0, 0, 0], power = 1 } = cut
    const outlines: V[][] = []
    for (let r = 0; r <= rows; r++) {
      const v = ((r + 0.42) / (rows + 0.84)) * Math.PI
      const y = -Math.cos(v),
        k = Math.sin(v) ** power
      outlines.push(
        Array.from({ length: n }, (_, i): V => {
          const u = ((i + 0.5) / n) * TAU
          return [Math.sin(u) * k * w, y * h, Math.cos(u) * k * d]
        }),
      )
    }
    this.at(at, turn, () => this.loft(outlines, paint, cut))
  }

  // Rings of [height, radius] about the vertical, with few enough sides to
  // read as cut. `squash` flattens it front to back.
  turned(
    paint: Tone | ((band: number, side: number) => Tone),
    rings: readonly (readonly [number, number])[],
    cut: Cut & { n?: number; at?: V; turn?: V; squash?: number; cap?: Tone; base?: Tone } = {},
  ) {
    const { n = 10, at = [0, 0, 0], turn = [0, 0, 0], squash = 1 } = cut
    this.at(at, turn, () =>
      this.loft(
        rings.map(([y, r]) =>
          r < 1e-3
            ? [[0, y, 0] as V]
            : Array.from({ length: n }, (_, i): V => {
                const u = ((i + 0.5) / n) * TAU
                return [Math.sin(u) * r, y, Math.cos(u) * r * squash]
              }),
        ),
        paint,
        cut,
      ),
    )
  }

  // A limb, horn or cable along a bent spine. A radius of 0 ends in a point.
  limb(
    paint: Tone | ((band: number, side: number) => Tone),
    spine: readonly Ringed[],
    cut: Cut & { n?: number; flat?: number; cap?: Tone } = {},
  ) {
    const { n = 7, flat = 1 } = cut
    let u = new Vector3()
    const t = new Vector3(),
      w = new Vector3()
    this.loft(
      spine.map(([x, y, z, r], i) => {
        const p = spine[Math.max(0, i - 1)],
          q = spine[Math.min(spine.length - 1, i + 1)]
        t.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize()
        if (!i) u.set(0, Math.abs(t.y) < 0.85 ? 1 : 0, Math.abs(t.y) < 0.85 ? 0 : 1)
        w.crossVectors(t, u).normalize()
        u = new Vector3().crossVectors(w, t)
        if (r < 1e-3) return [[x, y, z] as V]
        return Array.from({ length: n }, (_, j): V => {
          const s = Math.sin(((j + 0.5) / n) * TAU) * r,
            k = Math.cos(((j + 0.5) / n) * TAU) * r * flat
          return [x + u.x * k + w.x * s, y + u.y * k + w.y * s, z + u.z * k + w.z * s]
        })
      }),
      paint,
      cut,
    )
  }

  // A flat shape of any outline with some thickness, drawn facing +Z. Paint,
  // badges and the lit shapes of a face are these.
  sign(
    paint: Tone,
    outline: readonly (readonly [number, number])[],
    cut: Cut & { at?: V; turn?: V; deep?: number; size?: number } = {},
  ) {
    const { at = [0, 0, 0], turn = [0, 0, 0], deep = 0.02, size = 1 } = cut
    const flat = outline.map(([x, y]) => new Vector2(x * size, y * size))
    if (ShapeUtils.isClockWise(flat)) flat.reverse()
    const n = flat.length
    const faces = ShapeUtils.triangulateShape(flat, [])
    this.at(at, turn, () =>
      this.solid(
        [...flat.map(({ x, y }): V => [x, y, 0]), ...flat.map(({ x, y }): V => [x, y, deep])],
        [
          ...faces.map((f) => [...f].reverse()),
          ...faces.map((f) => f.map((v) => v + n)),
          ...flat.map((_, i) => [i, (i + 1) % n, ((i + 1) % n) + n, i + n]),
        ],
        paint,
        { line: 0, roll: 0, ...cut },
      ),
    )
  }

  // Part of a tube with some thickness: a coat, a collar, a petal, a shutter.
  // Rings are [height, radius, forward?], swept from one angle to another. 0 faces +Z.
  shell(
    paint: Tone | ((band: number, side: number) => Tone),
    rings: readonly (readonly [number, number, number?])[],
    from: number,
    to: number,
    cut: Cut & { n?: number; thick?: number; at?: V; turn?: V; squash?: number } = {},
  ) {
    const { n = 5, thick = 0.05, at = [0, 0, 0], turn = [0, 0, 0], squash = 1 } = cut
    const arc = (y: number, r: number, z: number, i: number): V => {
      const u = from + ((to - from) * i) / n
      return [Math.sin(u) * r, y, Math.cos(u) * r * squash + z]
    }
    this.at(at, turn, () =>
      this.loft(
        rings.map(([y, r, z = 0]) => [
          ...Array.from({ length: n + 1 }, (_, i) => arc(y, r, z, i)),
          ...Array.from({ length: n + 1 }, (_, i) => arc(y, Math.max(0.01, r - thick), z, n - i)),
        ]),
        paint,
        cut,
      ),
    )
  }

  finish() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    geometry.setAttribute('art', new Float32BufferAttribute(this.art, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(this.bones, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(this.weights, 4))
    geometry.computeBoundingSphere()
    return { geometry, pivots: this.pivots, parents: this.parents }
  }
}

// The same convex outline drawn in by `width`, or nothing if it has no room.
function inset(loop: Vector3[], n: Vector3, width: number) {
  const count = loop.length
  if (count < 3 || count > 16) return
  const mid = loop.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(count)
  const inward = loop.map((p, i) => {
    const q = loop[(i + 1) % count]
    return new Vector3().crossVectors(n, b.subVectors(q, p)).normalize()
  })
  let room = Infinity
  for (let i = 0; i < count; i++) {
    if (loop[i].distanceToSquared(loop[(i + 1) % count]) < 1e-10) return
    room = Math.min(room, a.subVectors(mid, loop[i]).dot(inward[i]))
  }
  const w = Math.min(width, room * 0.4)
  if (w < 0.004) return
  const inner = loop.map((p, i) => {
    const u = inward[(i + count - 1) % count],
      v = inward[i]
    const open = 1 + u.dot(v)
    return open < 0.15
      ? undefined
      : p
          .clone()
          .addScaledVector(u, w / open)
          .addScaledVector(v, w / open)
  })
  return inner.every((p): p is Vector3 => !!p) ? inner : undefined
}
