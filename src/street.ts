import { Object3D } from 'three'
import { kerb, sett } from './dressing.ts'
import { layPaving } from './floorCast.ts'
import { look, shown } from './looks.ts'
import type { Block } from './model.ts'
import { noise } from './pigment.ts'
import type { printMaterial } from './printMaterial.ts'
import { roads, WIDTH } from './roads.ts'
import { batch } from './surroundings.ts'
import type { Place } from './systems/tower.ts'
import { GRID_HALF, GRID_SIZE, type Layout } from './terrain.ts'

const paved = look('street', {
  title: 'Streets of worn stone across a court',
  on: true,
  free: true,
  ms: 0.06,
})
const at = new Object3D()
// Metres from one row of stones to the next, and how many lie side by side.
const ROW = 0.52
const ABREAST = 4
type Laid = { x: number; z: number; yaw: number; size: number; kerb: boolean; on: Block }

// The stones of a court's streets. They lie on the paving and go wherever it goes.
export class Street {
  private readonly setts: ReturnType<typeof batch>
  private readonly kerbs: ReturnType<typeof batch>
  private laid: Laid[] = []
  private was = true

  constructor(material: ReturnType<typeof printMaterial>) {
    this.setts = batch(sett(), 0, 420, material)
    this.kerbs = batch(kerb(), 0, 180, material)
    for (const { mesh } of this.batches) layPaving(mesh, mesh.material)
  }
  get batches() {
    return [this.setts, this.kerbs]
  }

  lay(map: Layout, place: Place | undefined, seed: number) {
    this.laid = []
    const random = noise(seed * 0.618 + 0.37)
    // The last stone laid on each strand. Stones bunch up inside a bend, so leave
    // out any that would lie on the one before it.
    const last = new Map<string, { x: number; z: number }>()
    const put = (x: number, z: number, yaw: number, size: number, isKerb: boolean, strand: string) => {
      const before = last.get(strand)
      if (before && Math.hypot(x - before.x, z - before.z) < (isKerb ? 0.8 : 0.4)) return
      last.set(strand, { x, z })
      const on = map.tileGrid[(Math.round(x / 2) + GRID_HALF) * GRID_SIZE + Math.round(z / 2) + GRID_HALF]
      if (on) this.laid.push({ x, z, yaw, size, kerb: isKerb, on })
    }
    for (const way of roads(map, place, ROW))
      way.forEach(({ at: [x, , z], across: [u, v], yaw }, i) => {
        for (let k = 0; k < ABREAST; k++) {
          // Each row lies half a stone over from the last. Some have gone.
          const side = (k - (ABREAST - 1) / 2 + (i % 2 ? 0.25 : -0.25)) * (WIDTH / ABREAST)
          const [worn, lean, big] = [random(), random(), random()]
          if (worn < 0.16) continue
          put(
            x + u * side,
            z + v * side,
            yaw + Math.PI / 2 + (lean - 0.5) * 0.16,
            0.62 + big * 0.12,
            false,
            'row' + k,
          )
        }
        // A kerb is about as long as two rows.
        if (i % 2 === 0)
          for (const s of [-1, 1])
            if (random() > 0.1)
              put(x + u * s * (WIDTH / 2 + 0.22), z + v * s * (WIDTH / 2 + 0.22), yaw, 1, true, 'kerb' + s)
      })
  }

  // Whether it was switched since it was last put down.
  get stale() {
    return this.was !== shown(paved)
  }
  // `rise` says how high a stone of the paving is, or nothing when it isn't there.
  put(rise: (b: Block) => number | undefined) {
    this.was = shown(paved)
    for (const { mesh } of this.batches) mesh.count = 0
    if (this.was)
      for (const { x, z, yaw, size, kerb, on } of this.laid) {
        const y = rise(on)
        if (y === undefined) continue
        at.position.set(x, y, z)
        at.rotation.set(0, yaw, 0)
        at.scale.set(size, 1, size)
        ;(kerb ? this.kerbs : this.setts).put(at)
      }
    for (const b of this.batches) b.flush()
  }
}
