import { Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { splash } from '../closet/shapes.ts'
import type { Hit } from './pose.ts'

const INK = 0x151319
const POOL = 6,
  DROPS = 54
const up = new Vector3(0, 1, 0)
const way = new Vector3()

type Blot = { root: Group; paint: Mesh; age: number; size: number }
type Drop = { mesh: Mesh; speed: Vector3; size: number }

// Ink thrown up where something lands on the menu stage. It spreads at once,
// then dries back into the page.
export class Splatter {
  readonly root = new Group()
  private readonly blots: Blot[] = []
  private readonly drops: Drop[] = []
  private blot = 0
  private drop = 0

  constructor() {
    const flat = (color: number) => new MeshBasicMaterial({ color, toneMapped: false, depthWrite: false })
    const rim = flat(INK)
    for (let i = 0; i < POOL; i++) {
      const root = new Group()
      const geometry = splash(0.72, 1.3 + i * 0.77)
      const edge = new Mesh(geometry, rim),
        paint = new Mesh(geometry, flat(INK))
      edge.scale.setScalar(1.07)
      paint.position.z = 0.002
      // Above the stage floor and any puddle a fighter stands on.
      edge.renderOrder = -1
      paint.renderOrder = 0
      root.rotation.x = -Math.PI / 2
      root.position.y = 0.012 + i * 0.0006
      root.visible = false
      root.add(edge, paint)
      this.root.add(root)
      this.blots.push({ root, paint, age: Infinity, size: 1 })
    }
    const bead = new IcosahedronGeometry(1, 1)
    for (let i = 0; i < DROPS; i++) {
      const mesh = new Mesh(bead, new MeshBasicMaterial({ color: INK, toneMapped: false }))
      mesh.visible = false
      this.root.add(mesh)
      this.drops.push({ mesh, speed: new Vector3(), size: 1 })
    }
  }

  burst(x: number, z: number, kind: Hit['kind'], colors: readonly number[]) {
    const heavy = kind === 'land'
    if (heavy) {
      const blot = this.blots[this.blot++ % POOL]
      blot.age = 0
      blot.size = 0.85 + 0.35 * Math.random()
      blot.root.position.x = x
      blot.root.position.z = z
      blot.root.rotation.z = Math.random() * 6.28
      ;(blot.paint.material as MeshBasicMaterial).color.setHex(colors[1] ?? colors[0])
    }
    const count = heavy ? 16 : 4
    for (let i = 0; i < count; i++) {
      const drop = this.drops[this.drop++ % DROPS]
      const a = ((i + Math.random()) / count) * Math.PI * 2
      const out = (heavy ? 1.5 : 0.8) * (0.6 + Math.random())
      drop.speed.set(Math.cos(a) * out, (heavy ? 2.5 : 1.3) * (0.6 + 0.8 * Math.random()), Math.sin(a) * out)
      drop.mesh.position.set(x + Math.cos(a) * 0.3, 0.05, z + Math.sin(a) * 0.3)
      drop.size = (heavy ? 0.05 : 0.026) * (0.5 + Math.random())
      drop.mesh.scale.setScalar(drop.size)
      drop.mesh.visible = true
      const ink = i % 5 === 4 ? INK : colors[i % colors.length]
      ;(drop.mesh.material as MeshBasicMaterial).color.setHex(ink)
    }
  }

  update(dt: number) {
    for (const blot of this.blots) {
      const { root, size } = blot
      blot.age += dt
      const t = blot.age
      root.visible = t < 1.5
      if (!root.visible) continue
      const spread = 1 - Math.exp(-22 * t)
      const dry = Math.min(1, Math.max(0, (t - 0.45) / 1.05))
      root.scale.setScalar(Math.max(0.001, size * spread * (1 - dry * dry)))
    }
    for (const { mesh, speed, size } of this.drops) {
      if (!mesh.visible) continue
      speed.y -= 11 * dt
      mesh.position.addScaledVector(speed, dt)
      if (mesh.position.y < 0) {
        mesh.visible = false
        continue
      }
      // Beads stretch along their flight.
      mesh.quaternion.setFromUnitVectors(up, way.copy(speed).normalize())
      mesh.scale.set(size, size * (1 + speed.length() * 0.28), size)
    }
  }
  clear() {
    for (const blot of this.blots) {
      blot.root.visible = false
      blot.age = Infinity
    }
    for (const { mesh } of this.drops) mesh.visible = false
  }
}
