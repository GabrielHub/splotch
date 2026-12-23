import { Color, Group, Object3D } from 'three'
import { ease } from './ascent.ts'
import { noise } from './pigment.ts'
import type { printMaterial } from './printMaterial.ts'
import { Face, Sculpt, type V } from './stands.ts'
import { batch } from './surroundings.ts'

// What was on the page before the Maker started taking it away. It is only ever
// seen once, in color, as the last hand lets go.
const WALLS = ['#ff8a5c', '#5cc8f2', '#ffd45e', '#8fdc74', '#f6a5c8', '#fff1d8', '#b7a5f0'].map(
  (c) => new Color(c),
)
const ROOFS = ['#d8344f', '#2368c4', '#f0862e', '#2f8f57', '#7a4bc2'].map((c) => new Color(c))
const LEAVES = ['#4fc05a', '#8bd84a', '#f3b2cf'].map((c) => new Color(c))

function walls() {
  const m = new Sculpt()
  m.brick(0, 0, 0, 1.7, 1.6, 1.5, 190, 0.04, Face.dye)
  m.brick(0.4, 0, 0.72, 0.42, 0.86, 0.12, 18)
  m.brick(-0.4, 0.5, 0.72, 0.42, 0.46, 0.12, 250)
  m.brick(-0.4, 0.5, 0.76, 0.05, 0.46, 0.12, 20)
  return m.geometry()
}
function roof() {
  const m = new Sculpt()
  const f: V[] = [
      [-1.05, 1.56, 0.92],
      [1.05, 1.56, 0.92],
      [0, 2.55, 0.92],
    ],
    b: V[] = f.map(([x, y]) => [x, y, -0.92])
  m.face(f, 210, Face.dye)
  m.face([b[1], b[0], b[2]], 130, Face.dye)
  m.face([f[1], b[1], b[2], f[2]], 200, Face.dye)
  m.face([b[0], f[0], f[2], b[2]], 150, Face.dye)
  m.brick(0.55, 1.9, -0.3, 0.3, 0.9, 0.3, 40)
  return m.geometry()
}
function tree() {
  const m = new Sculpt()
  m.brick(0, 0, 0, 0.24, 1.1, 0.24, 46)
  m.brick(0, 0.9, 0, 1.3, 0.8, 1.3, 170, 0.3, Face.dye)
  m.brick(0.1, 1.6, 0, 0.9, 0.7, 0.9, 210, 0.26, Face.dye)
  return m.geometry()
}

const at = new Object3D()
type Plot = {
  x: number
  z: number
  yaw: number
  size: number
  tall: number
  far: number
  tree: boolean
  n: number
}

export class Town {
  readonly root = new Group()
  private readonly walls
  private readonly roofs
  private readonly trees
  private readonly plots: Plot[] = []

  constructor(material: ReturnType<typeof printMaterial>) {
    this.walls = batch(walls(), 2.5, 90, material)
    this.roofs = batch(roof(), 2.5, 90, material)
    this.trees = batch(tree(), 2.5, 60, material)
    for (const b of this.batches) this.root.add(b.mesh)
    const random = noise(7)
    // Streets on every side but the one the picture is taken from.
    for (let i = -9; i <= 9; i++)
      for (let j = -9; j <= 5; j++) {
        const x = i * 3.7 + (random() - 0.5) * 0.7,
          z = j * 4.1 + (random() - 0.5) * 0.7
        if (Math.abs(x) < 17.4 && z > -17.6) continue
        if (i % 4 === 0 || random() < 0.08) continue
        this.plots.push({
          x,
          z,
          yaw: z < -15 ? (random() - 0.5) * 0.5 : x > 0 ? -1.1 : 1.1,
          size: 1.35 + random() * 0.5,
          tall: 0.9 + random() * 0.75,
          far: Math.hypot(x, z),
          tree: random() < 0.28,
          n: Math.floor(random() * 1000),
        })
      }
  }
  private get batches() {
    return [this.walls, this.roofs, this.trees]
  }

  // `age` is how long ago the color got out, `reach` how far it has run.
  update(age: number | undefined, reach: (seconds: number) => number) {
    for (const b of this.batches) b.mesh.count = 0
    if (age !== undefined)
      for (const p of this.plots) {
        // Each one pops up out of the paper as the color gets to it.
        let since = age
        if (reach(age) < p.far) continue
        for (let t = age; t > 0 && reach(t) >= p.far; t -= 0.05) since = age - t
        const k = Math.min(1, since / 0.55)
        const up = ease(k) + 0.22 * Math.sin(k * Math.PI) * (1 - k * 0.4)
        at.position.set(p.x, -2.4 - 3 * (1 - up), p.z)
        at.rotation.set(0, p.yaw, 0)
        at.scale.set(p.size, Math.max(0.01, p.size * p.tall * up), p.size)
        if (p.tree) this.trees.put(at, LEAVES[p.n % LEAVES.length])
        else {
          this.walls.put(at, WALLS[p.n % WALLS.length])
          this.roofs.put(at, ROOFS[(p.n >> 3) % ROOFS.length])
        }
      }
    for (const b of this.batches) b.flush()
  }

  dispose() {
    for (const { mesh } of this.batches) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}
