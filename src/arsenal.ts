// The interchangeable weapons and the charms that hang from them. They are
// carved here rather than in art/fighter.py, so they cost no extra download.
// Sizes are turnaround pixels. Weapons use glove space: +Z leaves the
// knuckles and +Y is the thumb edge, as in arms.ts.
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  ShapeUtils,
  Vector2,
  Vector3,
} from 'three'
import type { DecodedFighter, FighterRun } from './fighterCodec.ts'

type P = [number, number, number]
type Tone = number | ((v: Vector3) => number)
type Paint = number | [slot: number, shade: Tone, dots?: Tone]
type Painter = Paint | ((row: number, side: number) => Paint)
type Trim = { line?: number; cap?: Paint; base?: Paint }

const INK = 0,
  CREAM = 3,
  RUBBER = 4,
  GLASS = 6,
  FLASH = 7,
  STEEL = 9
// Weapon paint, its trim and the part that lights with a charge. The suit's
// own are slots 1, 2 and 8.
export const TINT = 10,
  TRIM = 11,
  GLOW = 12
const TAU = Math.PI * 2
const PX = 1 / 375

export const elbow = new Vector3(-162, 357, 8)
// forearm() in art/fighter.py for the right hand.
export const fromGlove = ({ x, y, z }: Vector3) =>
  new Vector3(0.8 * x - 0.6 * z, -0.6 * x - 0.8 * z, y).add(elbow)

type Batch = { positions: number[]; normals: number[]; uvs: number[]; indices: number[] }

class Bench {
  readonly batches = new Map<string, Batch>()
  private filter = ''
  private joint = 0
  private place = (v: Vector3) => v

  at(filter: string, joint: number, place: (v: Vector3) => Vector3) {
    this.filter = filter
    this.joint = joint
    this.place = place
  }
  private face(slot: number, points: Vector3[], normal: Vector3, shade: number[], dots: number[]) {
    const key = `${this.filter}|${this.joint}|${slot}`
    let batch = this.batches.get(key)
    if (!batch) this.batches.set(key, (batch = { positions: [], normals: [], uvs: [], indices: [] }))
    const from = batch.positions.length / 3
    points.forEach((p, i) => {
      batch.positions.push(p.x * PX, p.y * PX, p.z * PX)
      batch.normals.push(normal.x, normal.y, normal.z)
      batch.uvs.push(shade[i], dots[i])
    })
    for (const [a, b, c] of triangulate(points, normal)) batch.indices.push(from + a, from + b, from + c)
  }
  // Skin a run of matching rings, close both ends and wrap it in an inside-out
  // copy for the pen line, the way put() does in art/fighter.py.
  loft(rings: P[][], paint: Painter, { line = 3, cap, base }: Trim = {}) {
    const k = rings[0].length
    const local = rings.flat().map((p) => new Vector3(...p))
    const points = local.map((p) => this.place(p.clone()))
    const tone = (r: number, i: number) => (typeof paint === 'function' ? paint(r, i) : paint)
    const last = (rings.length - 1) * k
    const faces = [{ ids: Array.from({ length: k }, (_, i) => k - 1 - i), paint: base ?? tone(0, 0) }]
    for (let r = 0; r < rings.length - 1; r++)
      for (let i = 0; i < k; i++) {
        const a = r * k + i,
          b = r * k + ((i + 1) % k)
        faces.push({ ids: [a, b, b + k, a + k], paint: tone(r, i) })
      }
    faces.push({
      ids: Array.from({ length: k }, (_, i) => last + i),
      paint: cap ?? tone(rings.length - 2, k - 1),
    })
    let volume = 0
    for (const { ids } of faces)
      for (let i = 2; i < ids.length; i++)
        volume += points[ids[0]].dot(side.crossVectors(points[ids[i - 1]], points[ids[i]]))
    if (volume < 0) for (const { ids } of faces) ids.reverse()

    const normals = faces.map(({ ids }) => newell(ids.map((i) => points[i])))
    const smooth = points.map(() => new Vector3())
    faces.forEach(({ ids }, f) => ids.forEach((i) => smooth[i].add(normals[f])))
    for (const n of smooth) n.normalize()
    const spread = points.map(() => 0.65)
    faces.forEach(({ ids }, f) =>
      ids.forEach((i) => (spread[i] = Math.max(spread[i], smooth[i].dot(normals[f])))),
    )
    faces.forEach(({ ids, paint: p }, f) => {
      const [slot, shade, dots] = typeof p === 'number' ? [p, 1, 0] : [p[0], p[1], p[2] ?? 0]
      const read = (value: Tone) =>
        ids.map((i) => (typeof value === 'function' ? Math.max(0, value(local[i])) : value))
      this.face(
        slot,
        ids.map((i) => points[i]),
        normals[f],
        read(shade),
        read(dots),
      )
      if (!line) return
      const shell = [...ids]
        .reverse()
        .map((i) => points[i].clone().addScaledVector(smooth[i], (1.42 * line) / spread[i]))
      this.face(
        INK,
        shell,
        normals[f].clone().negate(),
        ids.map(() => 1),
        ids.map(() => 0),
      )
    })
  }
  // Turned on a lathe: [height, radius] steps up the prop's own length.
  turn(steps: [number, number][], paint: Painter, trim?: Trim, { x = 0, z = 0, n = 8 } = {}) {
    this.loft(
      steps.map(([y, r]) => circle(n, (c, s) => [x + r * c, y, z + r * s])),
      paint,
      trim,
    )
  }
  // The same, lying along +Z.
  barrel(steps: [number, number][], paint: Painter, trim?: Trim, { x = 0, y = 0, n = 8 } = {}) {
    this.loft(
      steps.map(([z, r]) => circle(n, (c, s) => [x + r * c, y + r * s, z])),
      paint,
      trim,
    )
  }
  // A round rod through a path of points.
  rod(path: P[], radius: number | number[], paint: Painter, trim?: Trim, n = 6) {
    const spine = path.map((p) => new Vector3(...p))
    let u: Vector3 | undefined
    const rings = spine.map((p, i) => {
      const along = spine[Math.min(i + 1, spine.length - 1)]
        .clone()
        .sub(spine[Math.max(0, i - 1)])
        .normalize()
      u ??= new Vector3(Math.abs(along.x) < 0.8 ? 1 : 0, Math.abs(along.x) < 0.8 ? 0 : 1, 0)
      const w = new Vector3().crossVectors(along, u).normalize()
      u = new Vector3().crossVectors(w, along)
      const r = typeof radius === 'number' ? radius : radius[i]
      return circle(n, (c, s) =>
        p
          .clone()
          .addScaledVector(u!, r * c)
          .addScaledVector(w, r * s)
          .toArray(),
      )
    })
    this.loft(rings, paint, trim)
  }
  // Cut from sheet. The outline is [forward, up] and `from`..`to` its depth.
  cut(outline: [number, number][], from: number, to: number, paint: Painter, trim: Trim = { line: 0 }) {
    this.loft(
      [from, to].map((x) => outline.map(([z, y]): P => [x, y, z])),
      paint,
      trim,
    )
  }
  // The same sheet laid on both faces of a blade.
  both(outline: [number, number][], depth: number, paint: Paint) {
    for (const s of [-1, 1]) this.cut(outline, s * depth * 0.4, s * depth, paint)
  }
}

const side = new Vector3()
const circle = (n: number, at: (c: number, s: number) => P) =>
  Array.from({ length: n }, (_, i) => at(Math.cos(((i + 0.5) * TAU) / n), Math.sin(((i + 0.5) * TAU) / n)))
// A box section with its corners taken off.
const slab = (w: number, h: number, at: (u: number, v: number) => P, b = 0.3) =>
  (
    [
      [-1 + b, 1],
      [1 - b, 1],
      [1, 1 - b],
      [1, -1 + b],
      [1 - b, -1],
      [-1 + b, -1],
      [-1, -1 + b],
      [-1, 1 - b],
    ] as const
  ).map(([u, v]) => at(u * w, v * h))
function newell(points: Vector3[]) {
  const n = new Vector3()
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]
    n.x += (a.y - b.y) * (a.z + b.z)
    n.y += (a.z - b.z) * (a.x + b.x)
    n.z += (a.x - b.x) * (a.y + b.y)
  })
  return n.normalize()
}
function triangulate(points: Vector3[], normal: Vector3) {
  if (points.length === 4)
    return [
      [0, 1, 2],
      [0, 2, 3],
    ]
  const u = new Vector3(Math.abs(normal.x) < 0.8 ? 1 : 0, Math.abs(normal.x) < 0.8 ? 0 : 1, 0)
  const w = new Vector3().crossVectors(normal, u).normalize()
  u.crossVectors(w, normal)
  // Seen from outside the outline runs counterclockwise, so ears keep it.
  return ShapeUtils.triangulateShape(
    points.map((p) => new Vector2(p.dot(u), p.dot(w))),
    [],
  )
}

// A single stage prop, cut and outlined with the same tools as the weapons.
// The bridge sits just behind the origin, with the neck running towards +X.
export function guitar() {
  const b = new Bench()
  b.at('Encore', 0, (p) => p.set(p.z, p.y, p.x))
  const hot = 0xff2462,
    edge = 0x981548,
    gold = 0xffdf12,
    paper = 0xfff6d9
  // A swept, double-cut body with a cream pickguard and a bolt on the wing.
  b.cut(
    [
      [-165, 128],
      [-31, 86],
      [86, 116],
      [53, 62],
      [78, 32],
      [103, 26],
      [103, -28],
      [65, -34],
      [46, -71],
      [77, -96],
      [1, -84],
      [-158, -127],
      [-91, -9],
    ],
    -18,
    16,
    edge,
    { line: 4, cap: hot },
  )
  b.cut(
    [
      [-69, 51],
      [54, 30],
      [88, 12],
      [61, -35],
      [-80, -77],
      [-51, -14],
    ],
    15,
    18,
    paper,
  )
  b.cut(
    [
      [-143, 116],
      [-74, 70],
      [-99, 71],
      [-73, 24],
      [-135, 88],
      [-110, 83],
    ],
    16,
    19,
    gold,
  )
  const strip = (x: number, y: number, w: number, h: number, z: number, color: number) =>
    b.cut(
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      z - 4,
      z,
      color,
    )
  b.cut(
    [
      [37, 27],
      [341, 21],
      [341, -21],
      [37, -27],
    ],
    -11,
    21,
    INK,
    { line: 2 },
  )
  for (let x = 70; x < 335; x += 27) strip(x, -20, 4, 40, 23, 0x967e91)
  for (const x of [-43, 14]) strip(x, -31, 17, 62, 23, INK)
  for (const y of [-12, 0, 12]) strip(-42, y, 388, 3, 25, paper)
  for (let i = 0; i < 4; i++) strip(349 + i * 19, 14 - i * 4, 12, 35, 4, INK)
  b.cut(
    [
      [330, 22],
      [362, 34],
      [442, 16],
      [391, -26],
      [330, -20],
    ],
    -14,
    22,
    edge,
    { line: 3, cap: gold },
  )
  b.cut(
    [
      [354, 17],
      [420, 13],
      [377, -11],
    ],
    22,
    24,
    INK,
  )

  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  for (const [key, batch] of b.batches) {
    const color = new Color(Number(key.split('|')[2]) || 0x151319)
    const offset = positions.length / 3
    for (const n of batch.indices) indices.push(n + offset)
    for (const p of batch.positions) positions.push(p)
    for (let i = 0; i < batch.positions.length; i += 3) colors.push(color.r, color.g, color.b)
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('color', new Float32BufferAttribute(colors, 3))
    .setIndex(indices)
}

// Author a prop standing on the fist, then lean it toward the knuckles and
// turn its face a little about its own length.
function grip(z: number, lean: number, twist = 0) {
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean)
  const spin = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), twist)
  const pose = new Matrix4().makeRotationFromQuaternion(tilt.multiply(spin)).setPosition(0, 0, z)
  return (v: Vector3) => fromGlove(v.applyMatrix4(pose))
}
const swung = grip(100, 0.68, -0.38)
// A nib is flat, so it turns farther to show its face from the front.
const speared = grip(100, 0.68, -0.95)
const planted = grip(94, -0.42)
const level = grip(0, 0)
// Where the hair of the brush staff is tied in, and where it ends.
export const hair = [312, 530].map((y) => planted(new Vector3(0, y, 0))) as [Vector3, Vector3]

type Mount = {
  // Where a charm is tied, and where a lantern swings.
  charm: Vector3
  lamp?: Vector3
  // The far end, which props the weapon off the floor after a knockout.
  tip?: Vector3
  // Height in the glove at which running paint starts.
  brim: number
}
const spot = (place: (v: Vector3) => Vector3, x: number, y: number, z: number) => place(new Vector3(x, y, z))

export const mounts: Record<string, Mount> = {
  Gloves: { charm: spot(level, 30, -36, 22), brim: 0 },
  'Brush staff': {
    charm: spot(planted, 0, 262, 22),
    tip: spot(planted, 0, 520, 30),
    brim: 250,
  },
  'Ink lantern': {
    charm: spot(planted, 0, 168, 18),
    lamp: spot(planted, 0, 330, 128),
    tip: spot(planted, 0, 380, 60),
    brim: 200,
  },
  'Stamp seal': { charm: spot(level, 0, -40, 160), tip: spot(level, 0, 0, 262), brim: 30 },
  'Paint rail': { charm: spot(level, 0, -86, 94), brim: 130 },
  'Spray can': { charm: spot(level, 0, -86, 94), tip: spot(level, 0, 120, 290), brim: 105 },
  Slingshot: { charm: spot(level, 0, -96, 94), tip: spot(level, 0, 285, 130), brim: 190 },
  'Fat marker': { charm: spot(level, 0, -86, 94), tip: spot(level, 0, 118, 392), brim: 130 },
  Brushblade: { charm: spot(swung, 0, -128, 0), brim: 300 },
  'Palette knife': {
    charm: spot(swung, 0, -132, 0),
    tip: spot(swung, 0, 590, 34),
    brim: 420,
  },
  'Pen spear': { charm: spot(speared, 0, 246, 26), tip: spot(speared, 0, 650, 0), brim: 380 },
  'Paint roller': {
    charm: spot(swung, 0, -124, 0),
    tip: spot(swung, 0, 500, 0),
    brim: 372,
  },
}
// Charms and the lantern are carved around their own pivot, then moved to
// the weapon in hand.
export const DANGLE: P = [-216, 285, 8]
const hung = (v: Vector3) => v.add(new Vector3(...DANGLE))

const flute =
  (shades: number[], slot = TINT) =>
  (_: number, i: number) =>
    [slot, shades[i % shades.length]] as Paint
const round = [1.12, 1.02, 0.86, 0.68, 0.62, 0.78, 0.96, 1.16]

function carve(b: Bench, hand: number, charm: number, lamp: number) {
  // --- Warrior -----------------------------------------------------------
  b.at('Palette knife', hand, swung)
  b.turn(
    [
      [-128, 14],
      [-112, 27],
      [-30, 21],
      [60, 25],
      [108, 20],
    ],
    flute(round, TRIM),
  )
  b.turn(
    [
      [108, 24],
      [142, 21],
    ],
    STEEL,
  )
  b.rod(
    [
      [0, 140, 0],
      [0, 178, 4],
      [0, 212, 34],
      [0, 262, 34],
    ],
    [13, 12, 12, 16],
    STEEL,
  )
  const leaf: [number, number][] = [
    [16, 232],
    [52, 232],
    [112, 330],
    [124, 430],
    [92, 548],
    [38, 600],
    [-20, 540],
    [-54, 420],
    [-44, 318],
  ]
  b.cut(leaf, -7, 7, [STEEL, 1.35], { line: 4 })
  b.both(
    [
      [-46, 420],
      [-14, 534],
      [38, 590],
      [86, 543],
      [116, 430],
      [106, 338],
      [84, 424],
      [58, 372],
      [40, 446],
      [14, 330],
      [-6, 418],
      [-24, 386],
    ],
    12,
    [TINT, 1.12],
  )
  b.both(
    [
      [-4, 470],
      [26, 552],
      [40, 562],
      [18, 478],
    ],
    15,
    FLASH,
  )

  b.at('Pen spear', hand, speared)
  b.turn(
    [
      [-236, 10],
      [-222, 22],
      [-168, 24],
      [-160, 17],
    ],
    flute(round, TRIM),
  )
  b.turn(
    [
      [-160, 16],
      [236, 17],
    ],
    [RUBBER, 1.3],
  )
  for (const y of [-120, 92, 214])
    b.turn(
      [
        [y, 22],
        [y + 20, 22],
      ],
      STEEL,
      { line: 2 },
    )
  b.turn(
    [
      [236, 24],
      [262, 36],
      [328, 38],
      [372, 25],
    ],
    flute(round),
  )
  b.cut(
    [
      [-26, 352],
      [-64, 436],
      [-58, 506],
      [0, 662],
      [58, 506],
      [64, 436],
      [26, 352],
    ],
    -9,
    9,
    [TRIM, 1.05],
    { line: 4 },
  )
  b.both(
    [
      [-20, 372],
      [-50, 438],
      [-46, 500],
      [-14, 584],
      [-14, 470],
    ],
    12,
    [TINT, 1.18],
  )
  b.both(
    [
      [20, 372],
      [50, 438],
      [46, 500],
      [14, 584],
      [14, 470],
    ],
    12,
    TINT,
  )
  b.both(
    [
      [-3, 470],
      [-3, 640],
      [3, 640],
      [3, 470],
    ],
    14,
    INK,
  )
  b.both(
    circle(8, (c, s) => [0, 462 + 13 * s, 13 * c]).map(([, y, z]) => [z, y]),
    15,
    INK,
  )
  b.both(
    [
      [-21, 604],
      [0, 662],
      [21, 604],
      [9, 588],
      [-4, 612],
      [-12, 594],
    ],
    16,
    GLOW,
  )

  b.at('Paint roller', hand, swung)
  b.turn(
    [
      [-126, 16],
      [-112, 29],
      [-46, 22],
      [70, 27],
      [102, 18],
    ],
    flute(round, TRIM),
  )
  b.rod(
    [
      [0, 96, 0],
      [0, 208, 0],
      [0, 252, 24],
      [0, 280, 128],
      [0, 312, 158],
      [0, 402, 158],
      [0, 424, 140],
      [0, 424, 96],
    ],
    11,
    STEEL,
    {},
    6,
  )
  b.barrel(
    [
      [-150, 58],
      [-138, 72],
      [96, 72],
      [108, 58],
    ],
    (r, i) => [r === 1 ? TINT : TRIM, round[i % 8], r === 1 && i > 3 && i < 7 ? 0.35 : 0],
    { line: 4.4, cap: RUBBER, base: RUBBER },
    { y: 424, n: 10 },
  )
  for (const z of [-157, 108])
    b.barrel(
      [
        [z, 26],
        [z + 8, 26],
      ],
      STEEL,
      { line: 2 },
      { y: 424 },
    )

  // --- Ranger ------------------------------------------------------------
  // Every launcher keeps the rail's pistol grip.
  for (const name of ['Spray can', 'Fat marker']) {
    b.at(name, hand, level)
    b.turn(
      [
        [-78, 19],
        [80, 20],
      ],
      RUBBER,
      {},
      { z: 94 },
    )
    b.turn(
      [
        [-84, 26],
        [-68, 25],
      ],
      TINT,
      {},
      { z: 94 },
    )
  }
  b.at('Spray can', hand, level)
  for (const y of [-52, 62])
    b.loft(
      [92, 150].map((z) => slab(15, 12, (u, v) => [u, y + v, z])),
      RUBBER,
    )
  const can = { z: 216, n: 10 }
  b.turn(
    [
      [-104, 66],
      [-98, 76],
      [-86, 76],
    ],
    STEEL,
    {},
    can,
  )
  b.turn(
    [
      [-86, 73],
      [152, 73],
    ],
    (_, i) => [TINT, round[(i * 0.8) | 0], i > 5 && i < 9 ? 0.34 : 0],
    { line: 4 },
    can,
  )
  b.turn(
    [
      [-34, 75],
      [74, 75],
    ],
    (_, i) => [TRIM, round[(i * 0.8) | 0]],
    { line: 0 },
    can,
  )
  b.turn(
    [
      [152, 76],
      [164, 76],
      [186, 50],
      [198, 32],
    ],
    (r) => [STEEL, r ? 1.25 : 0.9],
    {},
    can,
  )
  b.turn(
    [
      [198, 24],
      [238, 22],
    ],
    CREAM,
    {},
    can,
  )
  b.barrel(
    [
      [234, 11],
      [250, 12],
    ],
    GLOW,
    { line: 2 },
    { y: 220 },
  )
  // A bolt on the label, facing out from both sides.
  for (const s of [-1, 1])
    b.cut(
      [
        [232, 62],
        [190, 14],
        [212, 14],
        [196, -26],
        [244, 26],
        [220, 26],
      ],
      s * 70,
      s * 80,
      CREAM,
    )

  b.at('Slingshot', hand, level)
  b.turn(
    [
      [-98, 17],
      [-86, 28],
      [-20, 21],
      [60, 25],
      [92, 30],
    ],
    flute(round),
    {},
    { z: 94 },
  )
  for (const y of [-48, -20, 8])
    b.turn(
      [
        [y, 27],
        [y + 14, 27],
      ],
      TRIM,
      { line: 2 },
      { z: 94 },
    )
  for (const s of [-1, 1]) {
    b.rod(
      [
        [0, 80, 94],
        [s * 52, 122, 100],
        [s * 94, 184, 112],
        [s * 100, 268, 128],
      ],
      [27, 27, 24, 20],
      flute(round),
      { line: 3.6 },
      8,
    )
    b.rod(
      [
        [s * 99, 238, 122],
        [s * 100, 262, 127],
      ],
      26,
      TRIM,
    )
    b.rod(
      [
        [s * 100, 250, 124],
        [s * 34, 226, 6],
      ],
      7,
      GLOW,
      { line: 2.4 },
      4,
    )
  }
  b.loft(
    [184, 262].map((y) => slab(40, 8, (u, v) => [u, y, 4 + v])),
    [RUBBER, 1.4],
  )
  // The bottle in the pouch.
  b.loft(
    (
      [
        [186, 30],
        [192, 36],
        [240, 36],
        [254, 18],
      ] as const
    ).map(([y, w]) => slab(w, w, (u, v) => [u, y, 48 + v])),
    (r) => (r === 1 ? TRIM : [GLASS, 1.5]),
    { line: 3.4 },
  )
  b.turn(
    [
      [252, 20],
      [276, 17],
    ],
    CREAM,
    {},
    { z: 48 },
  )

  b.at('Fat marker', hand, level)
  const pen = { y: 122, n: 8 }
  b.loft(
    [70, 88].map((y) => slab(20, 44, (u, v) => [u, y, 110 + v])),
    RUBBER,
  )
  b.barrel(
    [
      [-92, 42],
      [-84, 56],
      [-14, 58],
    ],
    flute(round, TRIM),
    {},
    pen,
  )
  b.barrel(
    [
      [-14, 54],
      [246, 54],
      [262, 44],
    ],
    (r, i) => [TINT, round[i] * (r ? 0.8 : 1), i > 3 && i < 7 ? 0.3 : 0],
    { line: 4 },
    pen,
  )
  b.barrel(
    [
      [60, 56],
      [176, 56],
    ],
    (_, i) => [CREAM, Math.min(1.05, round[i] + 0.1)],
    { line: 0 },
    pen,
  )
  b.barrel(
    [
      [84, 57.5],
      [104, 57.5],
    ],
    TRIM,
    { line: 0 },
    pen,
  )
  b.barrel(
    [
      [262, 46],
      [304, 34],
    ],
    [RUBBER, 1.5],
    {},
    pen,
  )
  // Chisel nib, soaked through.
  b.loft(
    [
      slab(24, 28, (u, v) => [u, 122 + v, 302]),
      slab(24, 28, (u, v) => [u, 122 + v, 340]),
      slab(17, 24, (u, v) => [u, 126 + v, 372 + v * 0.7]),
    ],
    (r) => (r ? GLOW : CREAM),
    { cap: GLOW, line: 3.4 },
  )
  b.loft(
    [-70, 34].map((z) => slab(9, 7, (u, v) => [u, 184 + v, z])),
    STEEL,
  )

  // --- Mage --------------------------------------------------------------
  b.at('Brush staff', hand, planted)
  b.turn(
    [
      [-206, 8],
      [-190, 18],
      [-120, 15],
      [150, 17],
      [250, 23],
    ],
    flute(round),
  )
  for (const y of [-128, 128])
    b.turn(
      [
        [y, 22],
        [y + 18, 22],
      ],
      TRIM,
      { line: 2 },
    )
  b.turn(
    [
      [244, 26],
      [256, 36],
      [306, 34],
      [316, 40],
    ],
    (r) => [STEEL, r === 1 ? 1.2 : 0.8],
  )
  // Bristles, bent as if mid stroke. The wet end lights with a charge.
  b.loft(
    (
      [
        [312, 36, 0],
        [352, 56, 0],
        [408, 58, 2],
        [462, 40, 12],
        [502, 18, 30],
        [530, 2, 52],
      ] as const
    ).map(([y, r, z]) => circle(8, (c, s) => [r * c, y + 0.14 * r * s, z + r * s])),
    (r, i) => (r < 2 ? [CREAM, round[i], r && i > 3 && i < 7 ? 0.4 : 0] : [GLOW, round[i]]),
    { line: 4 },
  )

  b.at('Ink lantern', hand, planted)
  b.turn(
    [
      [-204, 8],
      [-190, 17],
      [-120, 14],
      [170, 15],
    ],
    flute(round),
  )
  b.turn(
    [
      [150, 22],
      [176, 24],
    ],
    TRIM,
  )
  b.rod(
    [
      [0, 172, 0],
      [0, 262, 0],
      [0, 330, 18],
      [0, 370, 60],
      [0, 368, 108],
      [0, 338, 132],
    ],
    [15, 15, 15, 14, 12, 5],
    flute(round),
    {},
    8,
  )
  b.at('Ink lantern', lamp, hung)
  b.rod(
    [
      [0, 8, 0],
      [0, -26, 0],
    ],
    4,
    INK,
    { line: 0 },
  )
  b.turn(
    [
      [-22, 8],
      [-34, 30],
      [-56, 62],
      [-64, 62],
    ],
    (r, i) => [r === 2 ? TRIM : TINT, round[(i * 1.34) | 0]],
    { line: 3.8 },
    { n: 6 },
  )
  b.turn(
    [
      [-64, 42],
      [-104, 50],
      [-142, 42],
    ],
    (r) => [GLOW, r ? 0.86 : 1.1],
    { line: 0 },
    { n: 6 },
  )
  for (const [c, s] of circle(6, (x, z) => [x, z, 0]))
    b.rod(
      [
        [46 * c, -62, 46 * s],
        [54 * c, -104, 54 * s],
        [46 * c, -144, 46 * s],
      ],
      5,
      INK,
      { line: 0 },
      4,
    )
  b.turn(
    [
      [-140, 56],
      [-152, 58],
      [-166, 38],
      [-176, 12],
    ],
    (r, i) => [r ? TRIM : TINT, round[(i * 1.34) | 0]],
    {},
    { n: 6 },
  )

  b.at('Stamp seal', hand, level)
  b.barrel(
    [
      [112, 20],
      [140, 26],
      [158, 22],
      [176, 34],
      [190, 40],
    ],
    flute(round, TRIM),
  )
  b.loft(
    (
      [
        [188, 58],
        [196, 74],
        [226, 78],
      ] as const
    ).map(([z, w]) => slab(w, w, (u, v) => [u, v, z], 0.22)),
    (_, i) => [TINT, round[i], i > 3 && i < 6 ? 0.3 : 0],
    { line: 4.2 },
  )
  b.loft(
    [226, 246].map((z) => slab(70, 70, (u, v) => [u, v, z], 0.22)),
    [RUBBER, 1.3],
  )
  // The carved face: a splat that lights with a charge.
  b.loft(
    [244, 254].map((z) =>
      Array.from({ length: 16 }, (_, i): P => {
        const r = i % 2 ? 26 : i % 4 ? 56 : 44
        return [r * Math.cos((i * TAU) / 16), r * Math.sin((i * TAU) / 16), z]
      }),
    ),
    GLOW,
    { line: 0 },
  )

  // --- Charms ------------------------------------------------------------
  const cord = (name: string, length: number) => {
    b.at(name, charm, hung)
    b.rod(
      [
        [0, 6, 0],
        [0, -length, 0],
      ],
      3.4,
      INK,
      { line: 0 },
      4,
    )
  }
  cord('Ink drop', 40)
  b.turn(
    [
      [-34, 3],
      [-58, 15],
      [-80, 27],
      [-98, 26],
      [-110, 13],
    ],
    (_, i) => [8, round[i]],
  )
  cord('Bolt', 34)
  const flat = (pts: [number, number][], z: number, paint: Paint, trim?: Trim) =>
    b.loft(
      [-z, z].map((d) => pts.map(([x, y]): P => [x, y, d])),
      paint,
      trim,
    )
  flat(
    [
      [12, -28],
      [-26, -76],
      [-3, -76],
      [-14, -118],
      [28, -64],
      [5, -64],
      [24, -28],
    ],
    7,
    [1, 1.1],
  )
  cord('Star', 34)
  const star = (r: number) =>
    Array.from({ length: 10 }, (_, i): [number, number] => {
      const a = (i * TAU) / 10,
        d = i % 2 ? r * 0.48 : r
      return [d * Math.sin(a), -70 + d * Math.cos(a)]
    })
  flat(star(40), 7, CREAM)
  flat(star(24), 9, 2, { line: 0 })
  cord('Die', 34)
  b.loft(
    [-34, -86].map((y) => slab(26, 26, (u, v) => [u, y, v], 0.14)),
    [CREAM, 1.02],
  )
  const pip = (at: (u: number, v: number, d: number) => P) =>
    b.loft(
      [25, 28].map((d) => circle(6, (c, s) => at(5.5 * c, 5.5 * s, d))),
      INK,
      { line: 0 },
    )
  for (const s of [-1, 1]) {
    for (const [x, y] of [
      [-12, -48],
      [0, -60],
      [12, -72],
    ])
      pip((u, v, d) => [x + u, y + v, s * d])
    for (const [z, y] of [
      [-11, -49],
      [11, -71],
    ])
      pip((u, v, d) => [s * d, y + v, z + u])
  }
}

let carved: DecodedFighter | undefined
// The same shape as an unpacked model file, so both join one shared mesh.
export function arsenal(joint: (name: 'handR' | 'charm' | 'lamp') => number): DecodedFighter {
  if (carved) return carved
  const bench = new Bench()
  carve(bench, joint('handR'), joint('charm'), joint('lamp'))
  const runs: FighterRun[] = []
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = []
  for (const [key, batch] of bench.batches) {
    const [filter, id, slot] = key.split('|')
    runs.push({
      filter,
      joint: Number(id),
      slot: Number(slot),
      vertOffset: positions.length / 3,
      vertCount: batch.positions.length / 3,
      indices: Uint16Array.from(batch.indices),
    })
    for (const n of batch.positions) positions.push(n)
    for (const n of batch.normals) normals.push(n)
    for (const n of batch.uvs) uvs.push(n)
  }
  const tips: DecodedFighter['tips'] = {}
  for (const [name, { tip }] of Object.entries(mounts))
    if (tip) tips[name] = tip.clone().sub(elbow).multiplyScalar(PX).toArray()
  return (carved = {
    vertCount: positions.length / 3,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    runs,
    panels: [],
    glyphs: {},
    tips,
  })
}
