import { texture } from 'three/tsl'
import { BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Object3D } from 'three'
import { SHAFT } from './ascent'
import { SOLID } from './layers.ts'
import { shown } from './looks.ts'
import { dress, dressed, dressing } from './dressing.ts'
import { cardOf } from './floorCards'
import { CROWN, type Place } from './systems/tower'
import { flowNoise } from './magic'
import { Sea } from './sea.ts'
import type { Shade } from './shade.ts'
import { Shoal } from './shoal'
import { noise } from './pigment.ts'
import { layPaving } from './floorCast.ts'
import type { printMaterial } from './printMaterial.ts'
import { Face, Sculpt, flywheel, orrery, skerry, tower, type V } from './stands.ts'

const scratch = new Object3D()
const TAU = Math.PI * 2
const tint = new Color()

export function batch(
  geo: BufferGeometry,
  kind: number,
  limit: number,
  material: ReturnType<typeof printMaterial>,
) {
  const mesh = new InstancedMesh(geo, material, limit)
  layPaving(mesh, material, true)
  const wear = new InstancedBufferAttribute(new Float32Array(limit * 4), 4)
  geo.setAttribute('wear', wear)
  geo.setAttribute('kind', new InstancedBufferAttribute(new Float32Array(limit).fill(kind), 1))
  mesh.castShadow = kind > 0 && kind < 3
  mesh.receiveShadow = kind < 4
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.visible = false
  return {
    mesh,
    reshape(next: BufferGeometry) {
      next.setAttribute('wear', wear)
      next.setAttribute('kind', mesh.geometry.getAttribute('kind'))
      mesh.geometry.dispose()
      mesh.geometry = next
    },
    put(at: Object3D, dye?: Color, damage = 0) {
      if (mesh.count >= limit) return
      at.updateMatrix()
      mesh.setMatrixAt(mesh.count, at.matrix)
      wear.setXYZW(mesh.count++, dye?.r ?? -1, dye?.g ?? -1, dye?.b ?? -1, damage)
    },
    illuminate(i: number, dye: Color) {
      wear.setXYZW(i, dye.r, dye.g, dye.b, 0)
      wear.needsUpdate = true
    },
    flush() {
      const count = mesh.count
      mesh.visible = count > 0
      if (count === 0) return
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, count * 16)
      mesh.instanceMatrix.needsUpdate = true
      wear.clearUpdateRanges()
      wear.addUpdateRange(0, count * 4)
      wear.needsUpdate = true
    },
  }
}
type Batch = ReturnType<typeof batch>

type Axis = 'x' | 'y' | 'z'
function drum(
  m: Sculpt,
  [x, y, z]: V,
  r: number,
  length: number,
  axis: Axis,
  gray: number,
  style: number = Face.stone,
  sides = 12,
) {
  const rim = (at: number, radius: number) =>
    Array.from({ length: sides }, (_, i): V => {
      const a = (i * TAU) / sides
      const u = radius * Math.cos(a),
        v = radius * Math.sin(a)
      if (axis === 'y') return [x + v, y + at, z + u]
      if (axis === 'x') return [x + at, y + u, z + v]
      return [x + v, y - u, z + at]
    })
  const low = rim(-length / 2, r),
    high = rim(length / 2, r)
  m.join(low, high, gray, style)
  m.face(high, Math.min(255, gray * 1.2), style)
  m.face(low.reverse(), gray * 0.6, style)
}

// One bay of the shaft, eight metres tall, drawn facing +z. Buttress, lamp,
// ledge and rack repeat on every level so the climb has something to count.
export const BAY = 8
const SHAFT_RADIUS = 19
const BAYS = 12
export function shaft() {
  const m = new Sculpt()
  m.brick(0, 0, -0.6, 10.3, BAY, 1.1, 58)
  // Courses of stone, laid with an uneven bond.
  for (let row = 0; row < 4; row++)
    for (let i = 0; i < 4; i++) {
      const x = -3.5 + i * 2.3 + (row % 2) * 0.6
      if ((row === 1 || row === 2) && Math.abs(x) < 1.7) continue
      m.brick(
        x,
        0.35 + row * 1.85,
        0,
        2.1,
        1.66,
        0.22 + ((i * 7 + row * 5) % 3) * 0.1,
        92 + ((i * 5 + row * 3) % 4) * 19,
        0.08,
      )
    }
  for (const s of [-1, 1]) {
    m.brick(s * 4.9, 0, 0.45, 1.15, BAY, 1.7, 148, 0.2)
    m.brick(s * 4.9, 5.9, 0.5, 1.5, 0.9, 2.2, 214, 0.2)
    m.brick(s * 4.9, 0.6, 1.34, 0.24, 4.8, 0.12, 235, 0, Face.dye)
  }
  // A lamp slot between two jambs.
  m.brick(0, 1.9, 0, 2.5, 3.9, 0.25, 24, 0.12)
  m.brick(0, 2.2, 0.14, 1.5, 3.3, 0.16, 255, 0.2, Face.dye)
  m.brick(0, 3.68, 0.2, 1.62, 0.26, 0.24, 20)
  m.brick(0, 1.5, 0.2, 3.1, 0.42, 0.9, 205, 0.1)
  // The ledge catches the light as it goes by.
  m.brick(0, BAY - 0.8, 0.4, 10.3, 0.8, 1.9, 74)
  m.brick(0, BAY - 0.14, 0.45, 10.3, 0.14, 2.1, 240)
  // The rack that the lift climbs.
  m.brick(-3, 0, 0.4, 0.5, BAY, 0.5, 40)
  for (let i = 0; i < 10; i++) m.brick(-3, i * 0.8 + 0.1, 0.8, 0.86, 0.36, 0.42, 176)
  drum(m, [2.9, BAY / 2, 0.7], 0.34, BAY, 'y', 124, Face.stone, 8)
  m.brick(2.9, 3, 0.7, 0.95, 0.4, 0.95, 42, 0.2)
  return m.geometry()
}

// Loose pen strokes that hang in the air of the shaft.
function stroke() {
  const m = new Sculpt()
  m.join(m.ring(0, -3.4, 0, 0.02, 0.02), m.ring(0, 0, 0, 0.1, 0.1), 235, Face.dye)
  m.join(m.ring(0, 0, 0, 0.1, 0.1), m.ring(0, 2.2, 0, 0.02, 0.02), 235, Face.dye)
  return m.geometry()
}

// Floodgate. A sluice in its frame with the river coming over the sill.
function sluice() {
  const m = new Sculpt()
  for (const s of [-1, 1]) {
    m.brick(s * 4.3, -26, 0, 1.9, 30, 3, 112, 0.3)
    m.brick(s * 4.3, 3.4, 0, 2.5, 0.8, 3.5, 224, 0.3)
    for (let i = 0; i < 4; i++) m.brick(s * 4.3, -21 + i * 5.6, 0.2, 2.3, 0.7, 3.1, 186, 0.2)
    m.brick(s * 4.3, -9, 1.55, 0.36, 10.5, 0.14, 235, 0, Face.dye)
  }
  m.brick(0, 2.2, 0, 8, 1.1, 2.1, 58, 0.1)
  m.brick(0, -3.2, -0.6, 6.8, 5.2, 0.7, 77)
  for (let i = 0; i < 4; i++) m.brick(-2.55 + i * 1.7, -3, -0.2, 0.4, 5, 0.5, 178)
  m.brick(0, -4.1, 0.3, 6.8, 0.7, 2.3, 207, 0.1)
  // The sheet leans out as it falls.
  for (let i = 0; i < 3; i++) {
    const at = (y: number): V[] => {
      const d = 0.9 + (-3.9 - y) * 0.09
      return [
        [-3.3, y, d + 0.1 * i],
        [3.3, y, d + 0.1 * i],
      ]
    }
    const hi = at(-3.5 - i * 7.6),
      lo = at(-3.5 - (i + 1) * 7.6)
    m.face([lo[0], lo[1], hi[1], hi[0]], 250 - i * 24, Face.pour)
  }
  return m.geometry()
}
// Still water far below, in overlapping plates.
function pool() {
  const m = new Sculpt()
  m.face(m.ring(0, 0, 0, 2, 2, 0.5), 176, Face.pour)
  return m.geometry()
}

// Spillway. A main as wide as a house, with a sight glass where the ink
// can be seen going up.
function main() {
  const m = new Sculpt()
  drum(m, [0, -11, 0], 2.1, 46, 'y', 132, Face.stone, 14)
  for (let i = 0; i < 7; i++) {
    const y = -30 + i * 6.4
    drum(m, [0, y, 0], 2.5, 0.9, 'y', i % 2 ? 58 : 208, Face.stone, 14)
    drum(m, [0, y + 0.7, 0], 2.32, 0.4, 'y', 32, Face.stone, 14)
  }
  for (const y of [-24, -11.2, 1.6]) {
    m.brick(0, y, 1.95, 1.7, 4.6, 0.7, 24, 0.2)
    m.brick(0, y + 0.3, 2.1, 1.1, 4, 0.56, 214, 0.12, Face.draw)
  }
  return m.geometry()
}
function elbow() {
  const m = new Sculpt()
  drum(m, [0, 0, 0], 1.15, 17, 'x', 156, Face.stone, 10)
  for (const x of [-7, -2.4, 2.4, 7]) drum(m, [x, 0, 0], 1.45, 0.7, 'x', x % 7 ? 212 : 48, Face.stone, 10)
  drum(m, [0, 1.6, 0], 0.4, 1.4, 'y', 60, Face.stone, 8)
  drum(m, [0, 2.4, 0], 1.3, 0.24, 'y', 232, Face.dye, 10)
  return m.geometry()
}

// Glasshouse. A rib of the greenhouse, arched towards the court.
function rib() {
  const m = new Sculpt()
  const at = (i: number): V => {
    const a = (i / 9) * 1.32
    return [0, -20 + 27 * Math.sin(a), 11 * (1 - Math.cos(a))]
  }
  for (let i = 0; i < 9; i++) {
    const a = at(i),
      b = at(i + 1)
    const loop = ([x, y, z]: V, w: number): V[] => [
      [x - w, y, z - 0.24],
      [x - w, y, z + 0.24],
      [x + w, y, z + 0.24],
      [x + w, y, z - 0.24],
    ]
    m.join(loop(a, 0.32), loop(b, 0.32), 196)
    for (const s of [-1, 1]) {
      const pane: V[] = [
        [s * 0.5, a[1] + 0.2, a[2]],
        [s * 4.6, a[1] + 0.2, a[2]],
        [s * 4.6, b[1] - 0.2, b[2]],
        [s * 0.5, b[1] - 0.2, b[2]],
      ]
      if (s < 0) pane.reverse()
      // Some panes are out.
      if ((i * 5 + s) % 4) m.face(pane, 74 + ((i * 37) % 60), Face.dye)
      m.brick(s * 2.5, a[1] - 0.1, a[2], 4.7, 0.2, 0.26, 222)
    }
  }
  return m.geometry()
}
function crown() {
  const m = new Sculpt()
  const random = noise(0.311)
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4,
      r = 0.42 * Math.sqrt(i)
    const c: V = [Math.sin(a) * r, 0.9 - r * r * 0.17 + random() * 0.3, Math.cos(a) * r]
    const lean = a + (random() - 0.5)
    const s = 0.62 + random() * 0.4
    const tip: V = [c[0] + Math.sin(lean) * s * 1.5, c[1] - 0.5, c[2] + Math.cos(lean) * s * 1.5]
    const side = (d: number): V => [
      c[0] + Math.sin(lean + d) * s * 0.8,
      c[1] - 0.03,
      c[2] + Math.cos(lean + d) * s * 0.8,
    ]
    m.face([c, side(-0.6), tip], 236, Face.dye)
    m.face([c, tip, side(0.6)], 138, Face.dye)
  }
  return m.geometry()
}
// One tree, and the one house that was kept.
function homestead() {
  const m = new Sculpt()
  const hex = (x: number, y: number, z: number, r: number) =>
    Array.from({ length: 7 }, (_, i): V => {
      const a = (i * TAU) / 7
      const w = r * (1 + 0.13 * Math.sin(i * 2.3))
      return [x + Math.sin(a) * w, y, z + Math.cos(a) * w]
    })
  m.join(hex(0.8, -26, 0, 3.3), hex(-0.3, -13, 0.3, 1.7), 62)
  m.join(hex(-0.3, -13, 0.3, 1.7), hex(0, -4, 0, 1.5), 80)
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26
    m.join(hex(0, -7, 0, 0.8), hex(Math.sin(a) * 4.1, -1.4, Math.cos(a) * 4.1, 0.24), 70)
  }
  m.brick(0, -1.6, 0, 7.6, 0.5, 6.6, 190, 0.9)
  m.brick(0, -1.1, 0, 4, 2.9, 3.3, 244)
  const gable = (z: number): V[] => [
    [-2.4, 1.7, z],
    [2.4, 1.7, z],
    [0, 4, z],
  ]
  const front = gable(2),
    back = gable(-2)
  m.face(front, 236)
  m.face([back[1], back[0], back[2]], 160)
  m.face([front[1], back[1], back[2], front[2]], 214, Face.dye)
  m.face([back[0], front[0], front[2], back[2]], 126, Face.dye)
  m.brick(1.1, 2.6, -0.6, 0.7, 2.1, 0.7, 90)
  m.brick(0, -1.1, 1.7, 0.95, 1.8, 0.1, 30)
  for (const s of [-1, 1]) {
    m.brick(s * 1.25, 0.1, 1.7, 0.8, 0.9, 0.12, 20)
    m.brick(s * 1.25, 0.2, 1.75, 0.6, 0.7, 0.12, 255, 0, Face.crystal)
  }
  return m.geometry()
}

// Skittle Alley. Pins as tall as houses, standing about in the dark below
// the court, and the racks their ink balls come home to.
function turned(m: Sculpt, at: (across: number, along: number, angle: number) => V, dyed: boolean) {
  const outline: [number, number][] = [
    [0, 1.7],
    [0.5, 2.1],
    [5.2, 3.5],
    [8, 3.3],
    [12, 1.75],
    [13.4, 1.55],
    [14.2, 1.55],
    [15, 1.6],
    [15.8, 1.75],
    [17.6, 2],
    [19.4, 1.5],
    [20.2, 0.6],
  ]
  const sides = 14
  const loop = ([y, r]: [number, number]) =>
    Array.from({ length: sides }, (_, i) => at(r, y, (i * TAU) / sides))
  for (let i = 1; i < outline.length; i++) {
    const band = i === 5 || i === 7
    m.join(
      loop(outline[i - 1]),
      loop(outline[i]),
      band ? 236 : i < 2 ? 60 : 226,
      band && dyed ? Face.dye : Face.stone,
    )
  }
  m.face(loop(outline.at(-1)!), 240)
}
function giant() {
  const m = new Sculpt()
  turned(m, (r, y, a) => [r * Math.sin(a), y - 20, r * Math.cos(a)], true)
  return m.geometry()
}
function toppled() {
  const m = new Sculpt()
  turned(m, (r, y, a) => [y - 10, r * Math.cos(a), r * Math.sin(a)], true)
  return m.geometry()
}
function ballrack() {
  const m = new Sculpt()
  for (const s of [-1, 1]) {
    m.brick(s * 6.2, -16, 0, 0.8, 17.4, 3.4, 70, 0.2)
    m.brick(s * 6.2, 1.4, 0, 1.2, 0.5, 3.9, 214, 0.2)
  }
  for (const y of [-2.6, -7.6]) {
    for (const z of [-0.95, 0.95]) m.brick(0, y, z, 12, 0.36, 0.4, 150)
    for (let i = 0; i < 4; i++) {
      // One place is always empty.
      if (y < -5 && i === 2) continue
      const x = -4.5 + i * 3
      const loop = (k: number) => {
        const a = -Math.PI / 2 + (k * Math.PI) / 8
        return Array.from({ length: 12 }, (_, j): V => {
          const t = (j * TAU) / 12
          const r = 1.38 * Math.cos(a) + 0.01
          return [x + r * Math.sin(t), y + 1.55 + 1.38 * Math.sin(a), r * Math.cos(t)]
        })
      }
      for (let k = 0; k < 8; k++)
        m.join(loop(k), loop(k + 1), k === 4 ? 235 : 34, k === 4 ? Face.dye : Face.stone)
    }
  }
  return m.geometry()
}

// Type Foundry. A forme taller than the court, its letters locked in rows
// between two posts, and the crucible that feeds it.
function forme() {
  const m = new Sculpt()
  const random = noise(0.427)
  for (const s of [-1, 1]) {
    m.brick(s * 4.5, -27, 0, 1.3, 31.4, 1.7, 66, 0.2)
    m.brick(s * 4.5, 4.4, 0, 1.8, 0.5, 2.2, 214, 0.2)
  }
  m.brick(0, -8.2, 0, 7.8, 13, 0.5, 34)
  for (const y of [-8.7, 4]) m.brick(0, y, 0, 8.4, 0.6, 1.3, 128, 0.1)
  for (let row = 0; row < 4; row++) {
    const y = -7.9 + row * 3
    m.brick(0, y - 0.24, 0.2, 7.7, 0.16, 0.9, 222)
    // Sorts of uneven width fill each line, and one or two never came back.
    for (let x = -3.8; x < 3;) {
      const w = Math.min(3.8 - x, 1.2 + random() * 0.9)
      const at = x + w / 2
      x += w
      if (random() < 0.14) continue
      const out = 0.5 + random() * 0.5
      m.brick(at, y, out / 2, w - 0.12, 2.6, out + 0.5, 108 + random() * 70, 0.06)
      // The face of the letter stands proud: a stem, then a bar or a bowl.
      const z = out + 0.27
      const ink = random() < 0.3 ? Face.dye : Face.stone
      const stem = random() < 0.5 ? -1 : 1
      m.brick(at + stem * w * 0.24, y + 0.35, z, w * 0.2, 1.9, 0.16, 244, 0, ink)
      for (const h of random() < 0.5 ? [0.35, 1.1, 1.95] : [1.95, 0.35])
        m.brick(at, y + h, z, w * 0.66, 0.3, 0.16, 244, 0, ink)
    }
  }
  return m.geometry()
}
function crucible() {
  const m = new Sculpt()
  drum(m, [0, 0, 0], 2.7, 3.4, 'y', 62, Face.stone, 12)
  drum(m, [0, 1.8, 0], 3, 0.5, 'y', 178, Face.stone, 12)
  drum(m, [0, 2.02, 0], 2.5, 0.14, 'y', 255, Face.pour, 12)
  m.brick(0, 1.5, 3.1, 1.7, 0.4, 1.6, 120)
  m.brick(0, 1.9, 3.1, 1.2, 0.12, 1.7, 255, 0, Face.pour)
  m.face(
    [
      [-0.6, -20, 4.6],
      [0.6, -20, 4.6],
      [0.6, 2, 4],
      [-0.6, 2, 4],
    ],
    255,
    Face.pour,
  )
  return m.geometry()
}

// Choir Loft. A rank of organ pipes on its case, every mouth sewn shut.
function organ() {
  const m = new Sculpt()
  m.brick(0, -30, -0.4, 10.6, 22, 3, 60, 0.2)
  for (const x of [-4.2, -1.4, 1.4, 4.2]) {
    m.brick(x, -20, 1.1, 1.8, 9.5, 0.2, 20, 0.3)
    m.brick(x, -10.3, 1.1, 1.8, 0.3, 0.4, 226, 0, Face.dye)
  }
  m.brick(0, -9.4, 0, 11.4, 0.8, 4, 222, 0.2)
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 1.55
    const h = 9.5 + Math.abs(i - 3) * 1.9 - (i % 2) * 1.1
    const r = 0.66
    m.join(m.ring(x, -8.6, 0.3, 0.4, 0.4), m.ring(x, -7.1, 0.3, 2 * r, 2 * r, 0.38), 128)
    drum(m, [x, -7.1 + h / 2, 0.3], r, h, 'y', i % 2 ? 176 : 206, Face.stone, 12)
    drum(m, [x, -7.1 + h - 0.9, 0.3], r + 0.07, 0.5, 'y', 232, Face.dye, 12)
    drum(m, [x, -7.1 + h, 0.3], r - 0.12, 0.08, 'y', 16, Face.stone, 12)
    m.brick(x, -6.2, 0.3 + r - 0.04, 0.72, 1.5, 0.14, 18, 0.1)
    for (let j = 0; j < 3; j++) m.brick(x, -5.95 + j * 0.42, 0.44 + r, 0.86, 0.1, 0.1, 240)
  }
  return m.geometry()
}
function stalls() {
  const m = new Sculpt()
  m.brick(0, -14, -0.4, 6.6, 14, 2.6, 74, 0.1)
  m.brick(0, 0, 0, 6.8, 0.3, 3.4, 168, 0.1)
  m.brick(0, 0.3, -1.4, 6.8, 2.7, 0.3, 92, 0.1)
  m.brick(0, 3, -1.4, 7, 0.26, 0.6, 230, 0, Face.dye)
  for (let i = 0; i < 5; i++) m.brick(-3.2 + i * 1.6, 0.3, -0.4, 0.18, 1.5, 1.9, 214, 0.05)
  return m.geometry()
}
// A leaf of blank music, curling as it hangs.
function page() {
  const m = new Sculpt()
  const at = (i: number, lift = 0): V[] => {
    const z = -1.2 + i * 0.6
    const y = 0.5 * Math.sin(i * 1.1) + i * 0.16 + lift
    return [
      [-0.85, y, z],
      [0.85, y + 0.22, z],
    ]
  }
  for (let i = 0; i < 4; i++) {
    const [a, b] = at(i),
      [c, d] = at(i + 1)
    m.face([a, c, d, b], 250 - i * 9)
    m.face([a, b, d, c], 120)
  }
  for (let line = 0; line < 5; line++) {
    const [p, q] = at(1 + line * 0.24, 0.03)
    const [s, t] = at(1.07 + line * 0.24, 0.03)
    m.face([p, s, t, q], 24)
  }
  return m.geometry()
}

// High Court. A hall of white columns with no walls and no floor under it,
// standing in the cloud. The middle bay is the only one with its roof on.
function column(m: Sculpt, x: number, z: number, foot: number, top: number, r = 0.82) {
  const h = top - foot
  m.brick(x, foot - 0.5, z, r * 3, 0.5, r * 3, 214, 0.12)
  drum(m, [x, foot + 0.18, z], r * 1.24, 0.36, 'y', 236, Face.stone, 12)
  for (let i = 0; i < 12; i++) {
    // Flutes: every other face of the shaft is cut back.
    const a = (i * TAU) / 12,
      b = ((i + 1) * TAU) / 12
    const at = (t: number, y: number, k: number): V => [x + r * k * Math.sin(t), y, z + r * k * Math.cos(t)]
    m.face(
      [at(a, foot + 0.36, 1), at(b, foot + 0.36, 1), at(b, top, 0.84), at(a, top, 0.84)],
      i % 2 ? 250 : 206,
    )
  }
  drum(m, [x, foot + h - 0.1, z], r * 0.98, 0.24, 'y', 230, Face.dye, 12)
  drum(m, [x, foot + h + 0.18, z], r * 1.25, 0.34, 'y', 244, Face.stone, 12)
  m.brick(x, foot + h + 0.35, z, r * 2.9, 0.36, r * 2.9, 232, 0.08)
}
function temple() {
  const m = new Sculpt()
  for (let i = 0; i < 4; i++)
    m.brick(0, -5.4 + i * 0.7, 1.2 - i * 0.7, 21 - i * 0.9, 0.7, 12 - i * 1.2, 214 + i * 10, 0.1)
  m.brick(0, -7, -1, 17, 1.6, 8, 150, 0.8)
  for (const x of [-7.6, -4.6, -1.6, 1.6, 4.6, 7.6]) column(m, x, 2.2, -2.1, 5)
  m.brick(0, -2.6, -2.6, 13, 8, 0.6, 120)
  m.brick(0, -2.1, -2.2, 3.2, 6, 0.3, 44)
  m.brick(0, 5.7, 0, 18.4, 0.9, 7, 238, 0.1)
  m.brick(0, 6.6, 0, 19, 0.34, 7.6, 235, 0.1, Face.dye)
  const gable = (z: number, w: number, y: number, h: number): V[] => [
    [-w, y, z],
    [w, y, z],
    [0, y + h, z],
  ]
  const f = gable(3.8, 9.5, 6.94, 3.5),
    b = gable(-3.8, 9.5, 6.94, 3.5)
  m.face(f, 226)
  m.face([b[1], b[0], b[2]], 150)
  m.face([f[1], b[1], b[2], f[2]], 250)
  m.face([b[0], f[0], f[2], b[2]], 196)
  m.face(gable(3.86, 7.4, 7.3, 2.6), 90)
  // The balance in the gable.
  m.brick(0, 7.4, 3.9, 0.22, 1.9, 0.14, 235, 0, Face.dye)
  m.brick(0, 9.05, 3.9, 4.6, 0.2, 0.14, 235, 0, Face.dye)
  for (const s of [-1, 1]) {
    m.brick(s * 2.2, 8.0, 3.9, 0.08, 1.1, 0.1, 235, 0, Face.dye)
    m.brick(s * 2.2, 7.85, 3.9, 1.3, 0.2, 0.14, 235, 0, Face.dye)
  }
  return m.geometry()
}
function colonnade() {
  const m = new Sculpt()
  // The footings stop short. Deep walls would show through the cloud's soft edge.
  m.brick(0, -4.8, 0, 11, 1.2, 3.2, 150, 0.6)
  m.brick(0, -3.6, 0, 13, 0.8, 4, 238, 0.2)
  for (const x of [-4.8, -1.6, 1.6, 4.8]) column(m, x, 0, -2.3, 3.6, 0.7)
  m.brick(0, 4.3, 0, 12.4, 0.8, 2.4, 240, 0.1)
  m.brick(0, 5.1, 0, 12.8, 0.26, 2.8, 235, 0.1, Face.dye)
  // Long cloth between the columns.
  for (const x of [-3.2, 3.2]) {
    m.brick(x, -1.6, 0.3, 1.5, 5.7, 0.1, 200, 0, Face.dye)
    m.brick(x, 4, 0.3, 2.4, 0.2, 0.3, 60)
  }
  return m.geometry()
}
// A piece of the hall that has come away, with two columns still up.
function islet() {
  const m = new Sculpt()
  const loop = (y: number, r: number): V[] =>
    Array.from({ length: 9 }, (_, i): V => {
      const a = (i * TAU) / 9
      const w = r * (1 + 0.16 * Math.sin(i * 2.7))
      return [w * Math.sin(a), y, w * Math.cos(a)]
    })
  m.join(loop(-6, 0.5), loop(-2.6, 2.5), 104)
  m.join(loop(-2.6, 2.5), loop(-0.5, 3.4), 140)
  m.join(loop(-0.5, 3.4), loop(0, 3.2), 236)
  m.face(loop(0, 3.2), 246)
  column(m, -1.2, -0.6, 0.5, 4.6, 0.5)
  drum(m, [1.3, 0.8, 0.5], 0.62, 1.6, 'y', 240, Face.stone, 12)
  drum(m, [0.7, 0.5, 2], 0.5, 1.7, 'x', 224, Face.stone, 12)
  return m.geometry()
}
// Counting House. Money piled up from somewhere far below, never quite straight.
function hoard() {
  const m = new Sculpt()
  let x = 0,
    z = 0
  for (let i = 0; i < 26; i++) {
    x += 0.32 * Math.sin(i * 2.3)
    z += 0.26 * Math.cos(i * 1.7)
    const top = i === 25
    drum(m, [x, i * 1.02 - 26, z], 2.7, 0.94, 'y', i % 4 === 1 ? 92 : 214, i % 4 ? Face.stone : Face.dye, 16)
    if (top) {
      drum(m, [x, i * 1.02 - 25.5, z], 2.2, 0.08, 'y', 120, Face.stone, 16)
      drum(m, [x, i * 1.02 - 25.44, z], 1.1, 0.1, 'y', 250, Face.dye, 10)
    }
  }
  return m.geometry()
}
// A wall of little drawers, each with a name on it. A few were left open.
function drawers() {
  const m = new Sculpt()
  m.brick(0, -26, -0.7, 11.6, 31, 3, 52, 0.2)
  m.brick(0, 5, -0.5, 12.6, 0.8, 4, 224, 0.2)
  m.brick(0, 5.8, -0.6, 10.6, 0.5, 3, 200, 0.2, Face.dye)
  for (let row = 0; row < 8; row++)
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 2.16,
        y = 2.9 - row * 1.86
      const out = (row * 7 + i * 3) % 11 === 0 ? 1.1 : 0
      m.brick(x, y, 0.8 + out / 2, 1.96, 1.62, 0.5 + out, row % 2 ? 168 : 188, 0.06)
      if (out) m.brick(x, y + 1.6, 0.95 + out / 2, 1.6, 0.05, 0.3 + out, 16)
      m.brick(x, y + 0.86, 1.08 + out, 1.1, 0.42, 0.08, 246, 0)
      m.brick(x, y + 0.4, 1.12 + out, 0.4, 0.2, 0.24, 240, 0, Face.dye)
    }
  return m.geometry()
}
// A counting frame as tall as a house, stopped halfway through a sum.
function abacus() {
  const m = new Sculpt()
  for (const x of [-5.6, 5.6]) m.brick(x, -24, 0, 0.9, 32, 1.4, 44, 0.12)
  m.brick(0, 7.6, 0, 13.2, 1, 1.7, 226, 0.14)
  for (let row = 0; row < 8; row++) {
    const y = 5.8 - row * 2.1
    drum(m, [0, y, 0], 0.14, 11, 'x', 190, Face.stone, 6)
    const across = (row * 5 + 3) % 8
    for (let i = 0; i < 8; i++) {
      const x = i < across ? -4.7 + i * 0.78 : 4.7 - (7 - i) * 0.78
      drum(m, [x, y, 0], 0.86, 0.62, 'x', i === 3 || i === 4 ? 40 : 222, row % 3 ? Face.stone : Face.dye, 10)
    }
  }
  return m.geometry()
}
// Every pot holds one of the four colors, each duller than a live spell.
const PIGMENTS = ['#5fa9c4', '#d0705c', '#dcbf62', '#86b56a']
// Color Kitchen. A mixing bowl on a ring stand, brimming, with a runnel of
// paint down its side.
function basin() {
  const m = new Sculpt()
  const r = (y: number) => 5.2 * Math.sqrt(Math.max(0.02, 1 - ((y - 3.4) / 6.4) ** 2))
  drum(m, [0, -13.4, 0], 2.7, 21, 'y', 64, Face.stone, 12)
  drum(m, [0, -3.2, 0], 3.9, 0.8, 'y', 190, Face.stone, 16)
  const ring = (y: number, s: number) =>
    Array.from({ length: 16 }, (_, i): V => [s * Math.sin((i * TAU) / 16), y, s * Math.cos((i * TAU) / 16)])
  const steps = [-2.8, -1.8, -0.4, 1.4, 3.2]
  for (let i = 1; i < steps.length; i++)
    m.join(ring(steps[i - 1], r(steps[i - 1])), ring(steps[i], r(steps[i])), i % 2 ? 214 : 236)
  drum(m, [0, 3.35, 0], 5.6, 0.5, 'y', 246, Face.stone, 16)
  drum(m, [0, 3.62, 0], 5, 0.12, 'y', 255, Face.dye, 16)
  // Whoever was stirring let go halfway. Two arms of it still show.
  const swirl = (arm: number, i: number, edge: number): V => {
    const a = arm * Math.PI + i * 0.42
    const r = 0.35 + i * 0.36 + edge * (0.1 + i * 0.045)
    return [r * Math.sin(a), 3.7, r * Math.cos(a)]
  }
  for (const arm of [0, 1])
    for (let i = 0; i < 11; i++)
      m.face([swirl(arm, i, 0), swirl(arm, i, 1), swirl(arm, i + 1, 1), swirl(arm, i + 1, 0)], 150, Face.dye)
  for (const [a, w, drop] of [
    [0.2, 0.9, 6.5],
    [0.62, 0.5, 3.4],
    [-0.5, 0.6, 4.6],
  ]) {
    const x = Math.sin(a) * 5.5,
      z = Math.cos(a) * 5.5
    m.brick(x, 3.7 - drop, z, w, drop, 0.5, 255, 0.12, Face.dye)
    m.brick(x, 3.2 - drop, z, w * 1.3, 0.8, 0.7, 255, 0.2, Face.dye)
  }
  return m.geometry()
}
// A tube of paint as tall as a house, squeezed flat and rolled at one end.
function tube() {
  const m = new Sculpt()
  drum(m, [0, 6.6, 0], 0.9, 1.5, 'y', 30, Face.stone, 10)
  drum(m, [0, 7.3, 0], 1.05, 0.3, 'y', 212, Face.stone, 10)
  m.join(m.ring(0, 4.9, 0, 4.4, 3.6, 1.1), m.ring(0, 5.9, 0, 1.8, 1.8, 0.5), 226)
  m.join(m.ring(0, -2.2, 0, 4.8, 2.6, 0.8), m.ring(0, 4.9, 0, 4.4, 3.6, 1.1), 244)
  m.join(m.ring(0, -0.6, 0, 4.86, 3.1, 0.9), m.ring(0, 2.7, 0, 4.7, 3.5, 1), 255, Face.dye)
  m.join(m.ring(0, -7.4, 0, 5.4, 0.8, 0.2), m.ring(0, -2.2, 0, 4.8, 2.6, 0.8), 206)
  for (let i = 0; i < 3; i++)
    m.brick(0, -8.1 - i * 0.55, 0.2 - i * 0.2, 5.6, 0.7, 1.2 - i * 0.2, i % 2 ? 90 : 170, 0.2)
  m.brick(0, -30, 0, 4, 20.6, 1.6, 50, 0.3)
  return m.geometry()
}
// Tins stacked three deep, lids off.
function tins() {
  const m = new Sculpt()
  for (const [x, y, z, r, h] of [
    [-1.6, 0, 0.2, 1.5, 2.6],
    [1.6, 0, -0.1, 1.5, 2.6],
    [0.1, 2.7, 0, 1.35, 2.3],
  ]) {
    drum(m, [x, y + h / 2, z], r, h, 'y', 226, Face.stone, 12)
    drum(m, [x, y + h * 0.46, z], r + 0.06, h * 0.5, 'y', 255, Face.dye, 12)
    drum(m, [x, y + h, z], r + 0.12, 0.2, 'y', 80, Face.stone, 12)
    drum(m, [x, y + h + 0.09, z], r - 0.12, 0.08, 'y', 255, Face.dye, 12)
  }
  m.brick(0, -14, 0, 6.6, 14, 3.6, 60, 0.3)
  return m.geometry()
}

// Crown Press. A stand of rollers with the sheet running between them.
function rollers() {
  const m = new Sculpt()
  drum(m, [0, 0, 0], 3.6, 24, 'z', 214, Face.stone, 20)
  drum(m, [0, 0, 0], 3.75, 1.1, 'z', 230, Face.dye, 20)
  drum(m, [3.4, -5.6, 0], 2.5, 24, 'z', 40, Face.stone, 16)
  drum(m, [-3.2, -6.2, 0], 1.6, 24, 'z', 148, Face.dye, 12)
  for (const s of [-1, 1]) {
    m.brick(0, -24, s * 12.8, 10.6, 27.4, 1.5, 70, 0.6)
    m.brick(0, 3.4, s * 12.8, 11.4, 0.7, 2.1, 236, 0.5)
    drum(m, [0, 0, s * 13.7], 2.1, 0.5, 'z', 196, Face.stone, 12)
    drum(m, [0, 0, s * 14], 0.8, 0.5, 'z', 34, Face.stone, 8)
  }
  return m.geometry()
}
function sheet() {
  const m = new Sculpt()
  m.brick(0, -0.3, 0, 46, 0.3, 62, 255)
  // Streets, ruled before the houses are set on them.
  for (const x of [-9.3, 0, 9.3]) m.brick(x, 0, 0, 0.5, 0.04, 54, 30)
  for (const z of [-16.7, 0, 16.7]) m.brick(0, 0, z, 41, 0.04, 0.5, 30)
  // Registration marks and the margin of the page.
  for (const s of [-1, 1]) {
    m.brick(s * 21.5, 0, 0, 0.3, 0.05, 58, 26)
    for (const t of [-1, 1]) {
      m.brick(s * 19, 0, t * 27, 3, 0.06, 0.22, 230, 0, Face.dye)
      m.brick(s * 19, 0, t * 27, 0.22, 0.06, 3, 230, 0, Face.dye)
    }
  }
  return m.geometry()
}
// A house of the town below, pulled up off the page by the press.
function house() {
  const m = new Sculpt()
  m.brick(0, 0, 0, 1.7, 1.4, 1.5, 205)
  const f: V[] = [
      [-1, 1.4, 0.86],
      [1, 1.4, 0.86],
      [0, 2.4, 0.86],
    ],
    b: V[] = f.map(([x, y]) => [x, y, -0.86])
  m.face(f, 238)
  m.face([b[1], b[0], b[2]], 130)
  m.face([f[1], b[1], b[2], f[2]], 38)
  m.face([b[0], f[0], f[2], b[2]], 78)
  m.brick(0.4, 0, 0.72, 0.4, 0.8, 0.1, 18)
  m.brick(-0.4, 0.5, 0.72, 0.4, 0.4, 0.1, 18)
  return m.geometry()
}

// Lamp House. A tall flue with a tin hood, and the flame it was built to catch
// the soot of. Most have gone out.
function flue(burning: boolean) {
  const m = new Sculpt()
  m.brick(0, -30, -0.8, 4.4, 30, 3, 74, 0.2)
  for (let i = 0; i < 7; i++) m.brick(0, -27 + i * 4, -0.7, 4.8, 0.5, 3.3, i % 2 ? 128 : 52, 0.2)
  m.brick(0, 5.2, -0.8, 2.2, 7, 2, 96, 0.2)
  m.brick(0, 12, -0.8, 2.9, 0.7, 2.7, 190, 0.2)
  m.join(m.ring(0, 2, 0.4, 5, 5, 1), m.ring(0, 5.4, -0.6, 1.9, 1.7, 0.3), 168)
  m.join(m.ring(0, 1.7, 0.4, 5.2, 5.2, 1), m.ring(0, 2, 0.4, 5, 5, 1), 224)
  // The soot it has caught, thick under the lip.
  m.face(m.ring(0, 1.72, 0.4, 5.1, 5.1, 1).toReversed(), 8)
  m.brick(0, -0.2, 0.6, 2.6, 0.5, 2.6, 60, 0.4)
  if (burning) {
    m.join(m.ring(0, 0.3, 0.6, 0.7, 0.7, 0.2), m.ring(0, 0.9, 0.6, 0.86, 0.86, 0.24), 255, Face.crystal)
    m.join(m.ring(0, 0.9, 0.6, 0.86, 0.86, 0.24), m.ring(0, 1.7, 0.6, 0.06, 0.06, 0.02), 255, Face.crystal)
  }
  return m.geometry()
}
// Shelves of black ink in jars, stoppered and never used.
function shelves() {
  const m = new Sculpt()
  const random = noise(0.519)
  for (const s of [-1, 1]) m.brick(s * 4.4, -20, 0, 0.6, 24, 2.4, 86, 0.1)
  m.brick(0, -20, -1, 8.6, 24, 0.3, 30)
  for (let row = 0; row < 5; row++) {
    const y = -11 + row * 3
    m.brick(0, y, 0, 8.8, 0.3, 2.4, 168)
    for (let i = 0; i < 5; i++) {
      if (random() < 0.2) continue
      const x = -3.4 + i * 1.7 + (random() - 0.5) * 0.3
      const h = 1 + random() * 0.8
      m.brick(x, y + 0.3, 0, 1.1, h, 1.1, 22, 0.3)
      m.brick(x, y + 0.3 + h, 0, 0.6, 0.3, 0.6, 208, 0.15)
      m.brick(x, y + 0.6, 0.54, 0.6, 0.5, 0.08, 232)
    }
  }
  return m.geometry()
}
// A lamp on a long chain, hung out over the drop.
function pendant() {
  const m = new Sculpt()
  for (let i = 0; i < 14; i++)
    m.brick(0, 1.6 + i * 1.3, 0, i % 2 ? 0.34 : 0.12, 1.1, i % 2 ? 0.12 : 0.34, 120)
  m.join(m.ring(0, 0.4, 0, 2.6, 2.6, 0.6), m.ring(0, 1.7, 0, 0.5, 0.5, 0.1), 150)
  m.brick(0, -0.5, 0, 0.9, 0.9, 0.9, 255, 0.2, Face.crystal)
  m.brick(0, -0.8, 0, 1.3, 0.3, 1.3, 60, 0.3)
  return m.geometry()
}
// Drowned Quarter. Tall houses of the street the court used to be part of,
// their windows dark, and the lamps that stood along it.
function terrace() {
  const m = new Sculpt()
  m.brick(0, -26, 0, 5.4, 27, 4.6, 118)
  m.brick(0, 0.6, 0, 5.9, 0.6, 5.1, 214)
  for (let row = 0; row < 7; row++) {
    const y = -1.9 - row * 3.4
    for (const x of [-1.55, 0, 1.55]) {
      // A few have lost their shutters.
      const open = (row * 5 + x * 2) % 3 !== 0
      m.brick(x, y - 0.6, 2.24, 0.95, 1.9, 0.16, 12)
      m.brick(x, y - 0.78, 2.3, 1.25, 0.2, 0.36, 206)
      if (open) for (const s of [-1, 1]) m.brick(x + s * 0.62, y - 0.6, 2.3, 0.3, 1.9, 0.1, 235, 0, Face.dye)
    }
    if (row % 2) m.brick(0, y + 2, 0, 5.7, 0.24, 4.9, 182)
  }
  const gable = (z: number): V[] => [
    [-2.95, 1.2, z],
    [2.95, 1.2, z],
    [0, 4.9, z],
  ]
  const f = gable(2.55),
    b = gable(-2.55)
  m.face(f, 196)
  m.face([b[1], b[0], b[2]], 90)
  m.face([f[1], b[1], b[2], f[2]], 235, Face.dye)
  m.face([b[0], f[0], f[2], b[2]], 150, Face.dye)
  // Half the slates went with the flood.
  for (let i = 0; i < 4; i++) m.brick(0.75 + i * 0.52, 3.6 - i * 0.66, 0.6 - (i % 2) * 1.7, 0.7, 0.3, 1.3, 26)
  m.brick(0, 2.3, 2.5, 0.9, 1, 0.14, 12, 0.2)
  m.brick(-1.5, 2.6, -0.8, 0.9, 3, 0.9, 84)
  m.brick(-1.5, 5.6, -0.8, 1.2, 0.3, 1.2, 214)
  return m.geometry()
}
function streetlamp() {
  const m = new Sculpt()
  drum(m, [0, -9, 0], 0.2, 20, 'y', 60, Face.stone, 8)
  for (const y of [-6, -2, 0.7]) drum(m, [0, y, 0], 0.34, 0.3, 'y', 214, Face.stone, 8)
  m.brick(0, 1.1, 0, 0.7, 0.16, 0.7, 40)
  m.join(m.ring(0, 1.26, 0, 0.6, 0.6), m.ring(0, 2.3, 0, 0.96, 0.96), 255, Face.crystal)
  m.join(m.ring(0, 2.3, 0, 1.2, 1.2), m.ring(0, 2.8, 0, 0.3, 0.3), 30)
  m.brick(0, 2.8, 0, 0.16, 0.34, 0.16, 220)
  return m.geometry()
}
// Branches that fork flat, like a fan held up to the light.

type Put = (x: number, y: number, z: number, yaw: number, size?: number | V, dyed?: boolean | string) => void
// Whatever lies under the court or on the near side would sweep across the
// camera on its way down, so `under` and near pieces come up from below.
type Piece = {
  geometry: () => BufferGeometry
  limit: number
  under?: boolean
  lay: (put: Put, random: () => number) => void
}
// Face the middle of the court from `r` metres away.
const around = (
  put: Put,
  a: number,
  r: number,
  y: number,
  size?: number | V,
  dyed: boolean | string = true,
) => put(Math.sin(a) * r, y, Math.cos(a) * r, a + Math.PI, size, dyed)

const rocks = (count: number): Piece => ({
  geometry: skerry,
  limit: 96,
  lay(put, random) {
    for (let i = 0; i < count; i++) {
      const a = i * 2.4,
        r = 14 + random() * 28,
        s = 0.15 + random() ** 2 * 2
      put(
        Math.sin(a) * r,
        -7 - random() * 13,
        Math.cos(a) * r,
        random() * 6,
        [s, s * (2 + random() * 3), s],
        false,
      )
    }
  },
})

// What stands around each court, by floor. The camera looks down, so the mass sits
// from the rim of the court into the depths and little rises above it.
// Angles run from the near side, 0, to the far side, pi.
export const stages: Record<string, Piece[]> = {
  Floodgate: [
    {
      geometry: sluice,
      limit: 8,
      lay(put) {
        for (const a of [2.1, 2.62, 3.14, 3.66, 4.18]) around(put, a, 31, 1 - Math.abs(a - Math.PI) * 2)
        for (const a of [1.35, 4.93]) around(put, a, 33, -3)
      },
    },
    {
      geometry: pool,
      under: true,
      limit: 80,
      lay(put, random) {
        for (let i = 0; i < 80; i++) {
          const r = 5.4 * Math.sqrt(i)
          put(Math.sin(i * 2.4) * r, -24 - random() * 0.5, Math.cos(i * 2.4) * r, random() * 0.3, 5.2)
        }
      },
    },
    rocks(70),
  ],
  Spillway: [
    {
      geometry: main,
      limit: 18,
      lay(put, random) {
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * TAU + 0.17
          // Beside the court they stop short, or they stand in front of the
          // camera when a fighter goes out to that edge.
          const near = Math.cos(a)
          const top = near > 0.2 ? -13 : (near > -0.6 ? -8 : -1) - random() * 3
          around(put, a, 27 + (i % 3) * 4.5, top, 1 + random() * 0.35)
        }
      },
    },
    {
      geometry: elbow,
      limit: 26,
      lay(put, random) {
        for (let i = 0; i < 26; i++)
          around(put, (i / 26) * TAU, 14 + (i % 4) * 5, -10 - (i % 5) * 2.6 - random(), 0.8 + random() * 0.5)
      },
    },
    rocks(18),
  ],
  Glasshouse: [
    {
      geometry: rib,
      limit: 12,
      lay(put) {
        for (let i = 0; i < 12; i++) {
          const a = 1.25 + (i / 11) * 3.78
          around(put, a, 36, -1)
        }
      },
    },
    {
      geometry: crown,
      under: true,
      limit: 90,
      lay(put, random) {
        for (let i = 0; i < 90; i++) {
          const r = 12 + Math.sqrt(i) * 2.8
          put(
            Math.sin(i * 2.4) * r,
            -10 - random() * 9,
            Math.cos(i * 2.4) * r,
            random() * 6,
            1.7 + random() * 1.5,
          )
        }
      },
    },
    { geometry: homestead, limit: 1, lay: (put) => put(-21, -0.5, -24, 0.72, 1.15) },
    rocks(24),
  ],
  'Drowned Quarter': [
    {
      geometry: terrace,
      limit: 15,
      lay(put, random) {
        // The far side of the street stands. The near side went down with it.
        for (let i = 0; i < 9; i++) {
          const a = 1.72 + (i / 8) * 2.84
          around(put, a, 27 + (i % 3) * 3.4, -3.4 + (i % 2) * 2.2 + random() * 1.4, 0.95 + random() * 0.3)
        }
        for (let i = 0; i < 6; i++) {
          const a = -1.3 + i * 0.52
          put(Math.sin(a) * 25, -15 - random() * 3, Math.cos(a) * 25, a + random() - 0.5, 1)
        }
      },
    },
    {
      geometry: streetlamp,
      limit: 8,
      lay(put) {
        for (const a of [1.75, 2.32, 2.82, 3.46, 3.96, 4.53]) around(put, a, 19.6, -1)
      },
    },
    rocks(48),
  ],
  'Skittle Alley': [
    {
      geometry: giant,
      limit: 13,
      lay(put, random) {
        for (let i = 0; i < 13; i++) {
          const a = 1.3 + (i / 12) * 3.68
          around(put, a, 27 + (i % 3) * 6, (i % 3) * 2.5 - 3 - random() * 2, 0.8 + random() * 0.35)
        }
      },
    },
    {
      geometry: ballrack,
      limit: 5,
      lay(put) {
        for (const a of [1.75, 2.6, 3.68, 4.53]) around(put, a, 23, -2)
      },
    },
    {
      geometry: toppled,
      under: true,
      limit: 12,
      lay(put, random) {
        for (let i = 0; i < 12; i++) {
          const r = 9 + i * 1.9
          put(
            Math.sin(i * 2.4) * r,
            -19 - random() * 4,
            Math.cos(i * 2.4) * r,
            random() * TAU,
            0.75 + random() * 0.4,
          )
        }
      },
    },
    rocks(26),
  ],
  'Counting House': [
    {
      geometry: drawers,
      limit: 6,
      lay(put) {
        for (const a of [2.08, 2.5, 3.78, 4.2]) around(put, a, 30, -1.5)
      },
    },
    { geometry: abacus, limit: 1, lay: (put) => around(put, Math.PI, 31, 0, 1.1) },
    {
      geometry: hoard,
      limit: 34,
      lay(put, random) {
        for (let i = 0; i < 34; i++) {
          const a = i * 2.4
          // Beside and behind the court they stand tall. In front they stay low.
          const back = 0.5 - 0.5 * Math.cos(a)
          around(
            put,
            a + random() * 0.3,
            17.5 + (i % 6) * 3.3,
            -11 + back * 9 - random() * 5,
            0.55 + random() * 0.5,
          )
        }
      },
    },
    rocks(22),
  ],
  Bindery: [
    {
      geometry: sheet,
      limit: 7,
      lay(put) {
        // Great folded sheets stood on edge round the far side.
        for (let i = 0; i < 7; i++) {
          const a = 1.5 + (i / 6) * 3.28
          around(put, a, 34 + (i % 2) * 5, -9 - (i % 3) * 2, [0.3, 1, 0.24])
        }
      },
    },
    {
      geometry: page,
      limit: 60,
      lay(put, random) {
        for (let i = 0; i < 60; i++) {
          const r = 6 + Math.sqrt(i) * 3.6
          put(
            Math.sin(i * 2.4) * r,
            -9 - random() * 12,
            Math.cos(i * 2.4) * r,
            random() * 6,
            1 + random() * 1.4,
            i % 4 === 0,
          )
        }
      },
    },
    rocks(14),
  ],
  'Type Foundry': [
    {
      geometry: forme,
      limit: 9,
      lay(put, random) {
        for (let i = 0; i < 9; i++) {
          const a = 1.5 + (i / 8) * 3.28
          around(put, a, 28 + (i % 2) * 5, -1.5 + (i % 2) * 3, 0.85 + random() * 0.35)
        }
      },
    },
    {
      geometry: crucible,
      limit: 10,
      lay(put) {
        for (let i = 0; i < 10; i++) around(put, (i / 10) * TAU + 0.3, 21.5 + (i % 2) * 3, -10 - (i % 3) * 2)
      },
    },
    {
      geometry: pool,
      under: true,
      limit: 60,
      lay(put, random) {
        for (let i = 0; i < 60; i++) {
          const r = 6 * Math.sqrt(i)
          put(Math.sin(i * 2.4) * r, -26 - random(), Math.cos(i * 2.4) * r, random() * 3, 3.4)
        }
      },
    },
    rocks(40),
  ],
  'Choir Loft': [
    {
      geometry: organ,
      limit: 9,
      lay(put, random) {
        // Ranks close in around the far side, as if the court were the console.
        for (let i = 0; i < 9; i++) {
          const a = 1.42 + (i / 8) * 3.44
          around(put, a, 29 + (i % 2) * 6, -2 + (i % 2) * 3.5, 1 + random() * 0.25)
        }
      },
    },
    {
      geometry: stalls,
      limit: 34,
      lay(put) {
        // Empty seats for everyone who used to sing, stepping down into the dark.
        for (let row = 0; row < 2; row++)
          for (let i = 0; i < 17; i++)
            around(put, ((i + row * 0.5) / 17) * TAU, 18.5 + row * 4.5, -11 + row * 2.4)
      },
    },
    {
      geometry: page,
      limit: 46,
      lay(put, random) {
        for (let i = 0; i < 46; i++) {
          const r = 15 + random() * 17
          put(
            Math.sin(i * 2.4) * r,
            -5 - random() * 13,
            Math.cos(i * 2.4) * r,
            random() * 6,
            0.8 + random(),
            i % 3 === 0,
          )
        }
      },
    },
    rocks(16),
  ],
  'High Court': [
    { geometry: temple, limit: 1, lay: (put) => put(0, -1.5, -33, 0, 1.1) },
    {
      geometry: colonnade,
      limit: 8,
      lay(put) {
        for (const s of [-1, 1])
          for (const [i, a] of [2.56, 2.06, 1.6].entries())
            around(put, Math.PI + s * (Math.PI - a), 27 + i, -1 - i * 1.3)
      },
    },
    {
      geometry: islet,
      limit: 14,
      lay(put, random) {
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4 + 0.4,
            r = 21 + random() * 15
          const near = Math.cos(a) > 0.1
          put(
            Math.sin(a) * r,
            (near ? -8 : -4) - random() * 4,
            Math.cos(a) * r,
            random() * TAU,
            0.7 + random() * 0.6,
          )
        }
      },
    },
  ],
  'Color Kitchen': [
    {
      geometry: basin,
      limit: 8,
      lay(put, random) {
        for (let i = 0; i < 7; i++) {
          const a = 1.4 + (i / 6) * 3.48
          around(put, a, 28 + (i % 2) * 5, -6.5 + (i % 2) * 4, 0.85 + random() * 0.35, PIGMENTS[(i * 3) % 4])
        }
      },
    },
    {
      geometry: tube,
      limit: 7,
      lay(put, random) {
        for (let i = 0; i < 6; i++)
          around(put, 1.7 + i * 0.58, 21.5 + random() * 2, -6 - random() * 3, 0.7, PIGMENTS[(i + 1) % 4])
      },
    },
    {
      geometry: tins,
      limit: 16,
      lay(put, random) {
        for (let i = 0; i < 16; i++)
          around(
            put,
            (i / 16) * TAU + 0.2,
            17.5 + (i % 3) * 3.4,
            -11 - (i % 3) * 2.2,
            0.8 + random() * 0.4,
            PIGMENTS[(i * 3 + 2) % 4],
          )
      },
    },
    {
      geometry: pool,
      under: true,
      limit: 60,
      lay(put, random) {
        for (let i = 0; i < 60; i++) {
          const r = 6 * Math.sqrt(i)
          put(Math.sin(i * 2.4) * r, -25 - random(), Math.cos(i * 2.4) * r, random() * 3, 3.6)
        }
      },
    },
    rocks(20),
  ],
  'Crown Press': [
    // Keep the far rim low. The last guardian reaches over it.
    {
      geometry: rollers,
      limit: 5,
      lay(put) {
        for (const s of [-1, 1]) {
          put(s * 27.5, -5, -4, s > 0 ? Math.PI : 0, 1)
          put(s * 30, -7, 25, s > 0 ? Math.PI : 0, 1)
        }
        put(0, -7, -46, Math.PI / 2, 1.5)
      },
    },
    { geometry: sheet, limit: 1, under: true, lay: (put) => put(0, -8.5, -4, 0, [1.25, 1, 1.2]) },
    {
      geometry: house,
      under: true,
      limit: 170,
      lay(put, random) {
        // Streets of the town, printed row by row.
        for (let i = -8; i <= 8; i++)
          for (let j = -7; j <= 7; j++) {
            if (i % 4 === 0 || j % 5 === 0 || random() < 0.14) continue
            const s = 1.1 + random() * 0.6
            put(
              i * 2.9,
              -8.5,
              j * 4 - 4,
              (random() > 0.5 ? 1 : 0) * Math.PI * 0.5,
              [s, s * (0.8 + random()), s],
              false,
            )
          }
      },
    },
  ],
  // Little rises near the court, so its own lamps are what the eye goes to.
  'Lamp House': [
    {
      geometry: () => flue(false),
      limit: 9,
      lay(put, random) {
        for (let i = 0; i < 9; i++) {
          const a = 1.3 + (i / 8) * 3.68
          if (i % 3 !== 1) around(put, a, 27 + (i % 2) * 6, -4 - random() * 3, 0.9 + random() * 0.3, false)
        }
      },
    },
    {
      geometry: () => flue(true),
      limit: 3,
      lay(put, random) {
        for (const i of [1, 4, 7]) around(put, 1.3 + (i / 8) * 3.68, 26 + i, -4 - random() * 2)
      },
    },
    {
      geometry: shelves,
      limit: 12,
      lay(put, random) {
        for (let i = 0; i < 12; i++) around(put, 1.05 + (i / 11) * 4.18, 22 + (i % 2) * 9, -7 - random() * 5)
      },
    },
    {
      geometry: pendant,
      under: true,
      limit: 16,
      lay(put, random) {
        for (let i = 0; i < 16; i++) {
          const r = 17 + random() * 14
          put(Math.sin(i * 2.4) * r, -13 - random() * 12, Math.cos(i * 2.4) * r, random() * 6, 0.9)
        }
      },
    },
    rocks(20),
  ],
}

// Other pages, hung up behind and below this one.
const leaves = (count: number, near: number): Piece => ({
  geometry: page,
  limit: 60,
  lay(put, random) {
    for (let i = 0; i < count; i++) {
      const r = near + random() * 22
      const s = 1.4 + random() * 2.4
      put(Math.sin(i * 2.4) * r, -9 - random() * 22, Math.cos(i * 2.4) * r, random() * 6, s, i % 4 === 0)
    }
  },
})
stages['Loose Leaf'] = [
  leaves(54, 12),
  { geometry: homestead, limit: 1, lay: (put) => put(-23, -14, -20, 0.6, 1) },
]
// The street the team came from, up to the eaves.
stages['High Water'] = [
  {
    geometry: house,
    under: true,
    limit: 150,
    lay(put, random) {
      for (let i = -8; i <= 8; i++)
        for (let j = -8; j <= 7; j++) {
          const x = i * 5.2 + random() * 1.4,
            z = j * 5.4 + random() * 1.4
          if (Math.max(Math.abs(x), Math.abs(z)) < 19 || i % 4 === 0) continue
          const s = 2 + random() * 0.8
          put(x, -5.6 - random() * 1.6, z, random() > 0.5 ? Math.PI / 2 : 0, [s, s, s], random() < 0.35)
        }
    },
  },
]
stages['Clean Sheet'] = []
stages['Final Proof'] = [stages['Crown Press'][0], leaves(40, 20)]

const spires: Piece = {
  geometry: tower,
  limit: 14,
  lay() {},
}
const spindles: Piece = { geometry: orrery, limit: 8, lay() {} }
const wheels: Piece = { geometry: flywheel, limit: 14, lay() {} }

// One stage's skyline. `near` holds what stands in front of the court.
type Raised = {
  place?: Place | null
  seed: number
  // Whether it was raised with what runs in lines beyond the rim.
  dressed?: boolean
  stage: Group
  near: Group
  pieces: Batch[]
  spires?: Batch
  gears: ((color: Color) => void)[]
}
const raised = (): Raised => ({
  place: null,
  seed: -1,
  stage: new Group(),
  near: new Group(),
  pieces: [],
  gears: [],
})

// The skyline of one court, and the shaft between two of them. The root of
// each moves as one piece, so a whole stage can be carried past the lift.
export class Surroundings {
  readonly root = new Group()
  private readonly bays: Batch
  private readonly strokes: Batch
  // Whatever lives in the water of the Drowned Quarter.
  readonly shoal: Shoal
  // And the water that has come up round High Water.
  readonly sea: Sea
  private readonly material: ReturnType<typeof printMaterial>
  // The stage that stands, and the next one, raised out of sight before the
  // climb needs it.
  private here = raised()
  private ahead = raised()

  constructor(material: ReturnType<typeof printMaterial>, seconds: { value: number }) {
    this.material = material
    this.shoal = new Shoal(seconds)
    this.sea = new Sea(texture(flowNoise()) as Shade, seconds)
    this.bays = batch(shaft(), 4, 144, material)
    this.strokes = batch(stroke(), 4, 64, material)
    for (const { stage, near } of [this.here, this.ahead]) this.root.add(stage, near)
    this.root.add(this.bays.mesh, this.strokes.mesh)
  }

  // Everything here comes from the stage and its layout seed, so the next
  // stage can be raised before the match has moved on to it.
  build(place: Place | undefined, seed: number) {
    if (place === this.here.place && seed === this.here.seed && this.here.dressed === shown(dressing)) return
    if (place === this.ahead.place && seed === this.ahead.seed) {
      ;[this.here, this.ahead] = [this.ahead, this.here]
      this.clear(this.ahead)
    } else this.raise(this.here, place, seed)
    this.shoal.root.visible = place === 'Drowned Quarter'
    this.here.near.add(this.shoal.root, this.sea.mesh)
  }

  // Raise the next stage early. It stands far below the court for one frame,
  // so its shapes reach the graphics card too.
  prepare(place: Place | undefined, seed: number) {
    const { ahead } = this
    const fresh = place !== ahead.place || seed !== ahead.seed
    if (fresh) this.raise(ahead, place, seed)
    ahead.stage.position.y = ahead.near.position.y = -400
    ahead.stage.visible = ahead.near.visible = fresh
  }

  private raise(to: Raised, place: Place | undefined, seed: number) {
    this.clear(to)
    to.place = place
    to.seed = seed
    to.dressed = shown(dressing)
    const random = noise(seed * 0.618)
    const card = cardOf(place)
    const dye = card && new Color(card.color)
    // Floodgate stands among the old spires, like the courts of Versus.
    if (!place || place === 'Floodgate') this.skyline(to, random, dye)
    if (to.dressed && place && dressed(place)) {
      const lines = this.add(to, { geometry: () => dress(place), limit: 1 })
      scratch.position.set(0, 0, 0)
      scratch.rotation.set(0, 0, 0)
      scratch.scale.setScalar(1)
      lines.put(scratch, dye)
      lines.flush()
    }
    for (const piece of place ? stages[place] : [rocks(96)]) {
      const far = piece.under ? undefined : this.add(to, piece)
      const near = this.add(to, piece, to.near)
      piece.lay((x, y, z, yaw, size = 1, dyed: boolean | string = true) => {
        scratch.position.set(x, y, z)
        scratch.rotation.set(0, yaw, 0)
        if (typeof size === 'number') scratch.scale.setScalar(size)
        else scratch.scale.set(...size)
        ;(far && z < 4 ? far : near).put(
          scratch,
          typeof dyed === 'string' ? tint.set(dyed) : dyed ? dye : undefined,
        )
      }, random)
      far?.flush()
      near.flush()
    }
    if (
      place === 'Glasshouse' ||
      place === 'Drowned Quarter' ||
      place === 'Color Kitchen' ||
      place === 'Choir Loft' ||
      place === 'High Court' ||
      place === 'Lamp House' ||
      (place && CROWN.includes(place))
    )
      return
    const far = this.add(to, spindles),
      near = this.add(to, spindles, to.near)
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI * 0.25 + 0.18
      const r = i % 2 ? 24 : 28
      scratch.position.set(r * Math.sin(a), -8 - random() * 7, r * Math.cos(a))
      scratch.rotation.set(0.15 * random(), 0, 0.17 * random())
      scratch.scale.setScalar(i % 2 ? 1.46 : 0.94)
      const b = scratch.position.z < 4 ? far : near
      const n = b.mesh.count
      b.put(scratch, dye)
      to.gears.push((color) => b.illuminate(n, color))
    }
    far.flush()
    near.flush()
  }

  private add(to: Raised, { geometry, limit }: Pick<Piece, 'geometry' | 'limit'>, group = to.stage) {
    const b = batch(geometry(), 4, limit, this.material)
    to.pieces.push(b)
    b.mesh.layers.enable(SOLID)
    group.add(b.mesh)
    return b
  }

  private skyline(to: Raised, random: () => number, dye?: Color) {
    const towers = (to.spires = this.add(to, spires))
    const spokes = this.add(to, wheels)
    for (let i = 0; i < 14; i++) {
      const a = (i + 0.12 + random() * 0.24) * Math.PI * 0.2,
        far = i >= 4
      const x = far ? Math.sin(a) * (35 + random() * 9) : (i % 2 ? 1 : -1) * (21 + random() * 3)
      const z = far ? Math.cos(a) * (35 + random() * 9) : (i < 2 ? -1 : 1) * (22 + random() * 3)
      const h = (z > 0 ? -7 : far ? 1 : -1) + random() * 7
      const s = far ? 1.1 + random() * 1.2 : 1.12
      const yaw = Math.atan2(x, z)
      scratch.position.set(x, h, z)
      scratch.scale.setScalar(s)
      scratch.rotation.set(0, yaw, 0)
      towers.put(scratch, dye)
      scratch.position.set(x - Math.sin(yaw) * 2.4 * s, h - 0.5 * s, z - Math.cos(yaw) * 2.4 * s)
      spokes.put(scratch)
    }
    towers.flush()
    spokes.flush()
  }

  // A broken lock powers the spindle beneath its district.
  gear(i: number, color: Color) {
    this.here.gears[i]?.(color)
  }
  spire(i: number, color: Color) {
    this.here.spires?.illuminate(i, color)
  }

  // Hold the stage at its own height, or carry it `y` metres off.
  carry(y: number) {
    const { stage, near, place } = this.here
    this.sea.show(place === 'High Water')
    stage.position.y = y
    near.position.y = -Math.abs(y)
    stage.visible = near.visible = y > -58 && y < 46
  }

  // The walls run from one stage's ink into the next one's.
  climb(height: number | undefined, from: Color, to: Color) {
    const { bays, strokes } = this
    bays.mesh.count = strokes.mesh.count = 0
    if (height !== undefined) {
      const levels = Math.floor((SHAFT.to - SHAFT.from) / BAY)
      scratch.scale.setScalar(1)
      for (let level = 0; level < levels; level++) {
        const y = SHAFT.from + level * BAY - height
        if (y < -46 || y > 22) continue
        const dye = level < levels / 2 ? from : to
        for (let i = 0; i < BAYS; i++) {
          const a = ((i + (level % 2) * 0.5) / BAYS) * TAU
          // The bays behind the camera would only cover the view.
          if (Math.cos(a) > 0.6) continue
          scratch.position.set(Math.sin(a) * SHAFT_RADIUS, y, Math.cos(a) * SHAFT_RADIUS)
          scratch.rotation.set(0, a + Math.PI, 0)
          bays.put(scratch, dye)
        }
      }
      for (let i = 0; i < 64; i++) {
        const y = SHAFT.from + ((i * 0.618) % 1) * (SHAFT.to - SHAFT.from) - height * 1.25 + 8
        if (y < -30 || y > 12) continue
        const a = i * 2.4,
          r = 6.5 + ((i * 0.377) % 1) * 9
        if (Math.cos(a) * r > 6) continue
        scratch.position.set(Math.sin(a) * r, y, Math.cos(a) * r)
        scratch.rotation.set(0, a, 0)
        strokes.put(scratch, i % 2 ? from : to)
      }
    }
    bays.flush()
    strokes.flush()
  }

  private clear(from: Raised) {
    for (const { mesh } of from.pieces) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.dispose()
    }
    Object.assign(from, { place: null, seed: -1, pieces: [], spires: undefined, gears: [] })
    from.stage.visible = from.near.visible = false
  }

  dispose() {
    this.clear(this.here)
    this.clear(this.ahead)
    this.shoal.dispose()
    this.sea.dispose()
    for (const { mesh } of [this.bays, this.strokes]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}
