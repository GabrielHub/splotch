// A body of jelly as a ring of weights on springs. A blow pushes the near ones
// in, the rest are squeezed out to make room, and the dent rolls round and dies
// away. Each weight is a joint of the carving, so its shadow, its outline and
// its reflection dent along with it.
import { Vector3, type Bone } from 'three'
import type { Cast } from '../carved'
import { look, shown } from '../looks'

export const dents = look('dents', {
  title: 'Slimes that dent where they are hit',
  on: true,
  free: true,
  ms: 0,
})

const TAU = Math.PI * 2
const COUNT = 8
const name = (i: number) => 'lobe' + i
const lobes = Array.from({ length: COUNT }, (_, i) => {
  const a = (i * TAU) / COUNT
  return new Vector3(Math.sin(a), 0, Math.cos(a))
})
// The foot of a slime sticks to the floor and its top is free.
const loose = (y: number) => {
  const t = Math.min(1, Math.max(0, y / 0.42))
  return 0.25 + 0.75 * t * t * (3 - 2 * t)
}

// Hang the skin of a finished carving on the weights around it.
export function soften(cast: Cast): Cast {
  const { geometry, pivots, parents } = cast
  const names = Object.keys(pivots)
  const body = names.indexOf('body')
  const { position, skinIndex, skinWeight } = geometry.attributes
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== body) continue
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
    // The middle of the top belongs to all of them, so none of them moves it.
    const k = loose(y) * Math.min(1, Math.hypot(x, z) / 0.42)
    const turn = ((Math.atan2(x, z) / TAU + 1) % 1) * COUNT
    const near = Math.floor(turn) % COUNT,
      along = turn - Math.floor(turn)
    skinIndex.setXYZW(i, body, names.length + near, names.length + ((near + 1) % COUNT), 0)
    skinWeight.setXYZW(i, 1 - k, k * (1 - along), k * along, 0)
  }
  const more = Object.fromEntries(lobes.map((n, i) => [name(i), [n.x * 0.55, 0.4, n.z * 0.55] as const]))
  return {
    geometry,
    pivots: { ...pivots, ...more },
    parents: { ...parents, ...Object.fromEntries(lobes.map((_, i) => [name(i), 'body'])) },
  }
}

const STEP = 1 / 120
// Back to its place, along with its neighbours, and out when others are pushed in.
const HOME = 150,
  KIN = 60,
  ROOM = 700,
  DRAG = 5.5
const DEEPEST = 0.4
const pull = new Vector3()

export class SoftBody {
  private readonly out = lobes.map(() => new Vector3())
  private readonly speed = lobes.map(() => new Vector3())
  private awake = false
  private time = 0

  // A blow travelling along (dx, dz) in the body's own frame.
  hit(dx: number, dz: number, power: number) {
    const far = Math.hypot(dx, dz)
    if (!shown(dents) || far < 1e-4) return
    this.awake = true
    lobes.forEach((n, i) => {
      const facing = Math.max(0, -(n.x * dx + n.z * dz) / far)
      const push = power * dents.strength.value * facing ** 2
      this.speed[i].x += (dx / far) * push
      this.speed[i].z += (dz / far) * push
    })
  }
  // Coming down hard throws it out on every side.
  splat(power: number) {
    if (!shown(dents)) return
    this.awake = true
    lobes.forEach((n, i) => this.speed[i].addScaledVector(n, power * (0.8 + 0.4 * Math.sin(i * 2.4))))
  }

  private step() {
    const { out, speed } = this
    let squeezed = 0
    lobes.forEach((n, i) => (squeezed -= out[i].dot(n) / COUNT))
    lobes.forEach((n, i) => {
      const [before, after] = [out[(i + COUNT - 1) % COUNT], out[(i + 1) % COUNT]]
      pull.addVectors(before, after).multiplyScalar(KIN / 2)
      pull.addScaledVector(out[i], -HOME - KIN).addScaledVector(n, ROOM * squeezed)
      speed[i].addScaledVector(pull, STEP).multiplyScalar(1 - DRAG * STEP)
    })
    out.forEach((p, i) => p.addScaledVector(speed[i], STEP).clampLength(0, DEEPEST))
  }

  // Lays the weights over a pose that has just been put back to rest. Returns
  // how far the front has been pushed, for the face that hangs there.
  update(dt: number, bones: Record<string, Bone>): Vector3 {
    if (!this.awake) return this.out[0]
    this.time += Math.min(dt, 0.1)
    while (this.time >= STEP) {
      this.time -= STEP
      this.step()
    }
    const rest = this.out.every((p, i) => p.lengthSq() < 1e-6 && this.speed[i].lengthSq() < 1e-4)
    if (rest) this.settle()
    this.out.forEach((p, i) => bones[name(i)].position.add(p))
    return this.out[0]
  }
  settle() {
    this.awake = false
    for (const v of [...this.out, ...this.speed]) v.set(0, 0, 0)
  }
}
