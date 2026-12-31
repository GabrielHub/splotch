// What is left when cover, a prop or a gate gives way: its own pieces. Each is a
// rigid body. It falls, turns, knocks its corners on the stone, leans on the
// others and lies still, then sinks away before it can be mistaken for cover.
import { Euler, Group, Quaternion, Vector3, type BufferGeometry, type Color, Object3D } from 'three'
import { contact, ground } from './collision.ts'
import { shatter, type Piece } from './fracture.ts'
import { REFLECTED, SOLID } from './layers.ts'
import { look } from './looks.ts'
import type { Block, Game } from './model.ts'
import type { printMaterial } from './printMaterial.ts'
import { batch } from './surroundings.ts'
import { tileAt } from './terrain.ts'

export const pieces = look('pieces', { title: 'Cover breaks into its own pieces', on: true, free: true })

const STEP = 1 / 90
const GRAVITY = 21,
  BOUNCE = 0.24,
  GRIP = 0.62
// Seconds a piece lies about, and how long it takes to go.
const STAY = 1.25,
  GO = 0.45
// Broken up, it takes less room than it did whole, so the floor can be read.
const PACK = 0.74
// A gate is as wide as three fighters and may stand between them and the
// camera. It drops where it stood, small and soon gone.
const GATE = { pack: 0.42, stay: 0.7 }
const LIMIT = 6

type Bit = {
  kind: string
  piece: number
  // The middle of it, and the way it is turned.
  at: Vector3
  turn: Quaternion
  speed: Vector3
  spin: Vector3
  scale: Vector3
  corners: Vector3[]
  radius: number
  // How readily a push at its edge turns it.
  ease: number
  color?: Color
  age: number
  still: number
  pack: number
  stay: number
}
type Kind = { pieces: Piece[]; batches: ReturnType<typeof batch>[] }

const place = new Object3D()
const arm = new Vector3(),
  spot = new Vector3(),
  slide = new Vector3(),
  kick = new Vector3()
const roll = new Quaternion()

// Push a body at a point `arm` from its middle.
function strike(b: Bit, push: Vector3) {
  b.speed.add(push)
  b.spin.addScaledVector(kick.crossVectors(arm, push), b.ease)
}

export class Rubble {
  readonly root = new Group()
  private readonly kinds = new Map<string, Kind>()
  private readonly uncut = new Map<string, [BufferGeometry, number]>()
  private readonly bits: Bit[] = []
  private readonly material: ReturnType<typeof printMaterial>
  private time = 0

  constructor(material: ReturnType<typeof printMaterial>) {
    this.material = material
  }

  // Take on a model that may break. `finish` is the kind of print it wears. A
  // new stage has enough to do in its first frame, so cutting waits its turn.
  learn(kind: string, source: BufferGeometry, count: number, finish: number) {
    if (this.kinds.has(kind)) return void this.uncut.set(kind, [source, count])
    const cut = shatter(source, count)
    const batches = cut.map(({ geometry }) => batch(geometry, finish, LIMIT, this.material))
    for (const { mesh } of batches) {
      mesh.layers.enable(REFLECTED)
      mesh.layers.enable(SOLID)
      this.root.add(mesh)
    }
    this.kinds.set(kind, { pieces: cut, batches })
  }

  private cut(kind: string) {
    const [source, count] = this.uncut.get(kind)!
    this.uncut.delete(kind)
    const known = this.kinds.get(kind)!
    known.pieces = shatter(source, count)
    known.batches.forEach((b, i) => b.reshape(known.pieces[i].geometry))
  }
  // One model a frame.
  prepare() {
    for (const kind of this.uncut.keys()) return this.cut(kind)
  }

  // `whole` is how the model stood as it broke, and `from` the way the blow went.
  burst(kind: string, whole: Object3D, color?: Color, from?: { dx: number; dz: number }) {
    if (this.uncut.has(kind)) this.cut(kind)
    const { pieces } = this.kinds.get(kind)!
    const gate = kind === 'gate'
    pieces.forEach(({ center, half }, piece) => {
      if (this.bits.filter((b) => b.kind === kind && b.piece === piece).length >= LIMIT) return
      const { scale } = whole
      const offset = center.clone().multiply(scale)
      const reach = half.clone().multiply(scale)
      const radius = reach.length() * 0.62
      const out = offset.clone().applyQuaternion(whole.quaternion)
      const speed = new Vector3(out.x, 0, out.z).multiplyScalar(1.3 + Math.random() * 1.9)
      speed.x += (from?.dx ?? 0) * (1.6 + 2.2 * Math.random())
      speed.z += (from?.dz ?? 0) * (1.6 + 2.2 * Math.random())
      speed.y = gate ? -1 : 0.8 + 2.6 * Math.random() + 0.7 * Math.max(0, out.y)
      if (gate) speed.multiplyScalar(0.45)
      this.bits.push({
        kind,
        piece,
        at: out.add(whole.position),
        turn: whole.quaternion.clone(),
        speed,
        spin: new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(9),
        scale: scale.clone(),
        corners: Array.from({ length: 8 }, (_, i) =>
          new Vector3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).multiply(reach).multiplyScalar(0.84),
        ),
        radius,
        ease: 1 / (0.42 * reach.lengthSq()),
        color,
        age: 0,
        still: 0,
        pack: gate ? GATE.pack : PACK,
        stay: gate ? GATE.stay : STAY,
      })
    })
  }

  get busy() {
    return this.bits.length > 0
  }
  // `edge` is whether the page stands on its edge, where everything falls to its foot.
  update(dt: number, game: Game, blocks: readonly Block[], edge: boolean) {
    this.time += Math.min(dt, 0.06)
    while (this.time >= STEP) {
      this.time -= STEP
      this.step(game, blocks, edge)
    }
    let kept = 0
    for (const b of this.bits) {
      b.age += dt
      if (b.age < b.stay + GO && b.at.y > -9) this.bits[kept++] = b
    }
    this.bits.length = kept
    this.draw()
  }

  private step(game: Game, blocks: readonly Block[], edge: boolean) {
    const { bits } = this
    for (const b of bits) {
      // One that has settled stays put until something knocks it.
      if (b.still > 0.25) continue
      if (edge) b.speed.z += GRAVITY * STEP
      else b.speed.y -= GRAVITY * STEP
      b.at.addScaledVector(b.speed, STEP)
      const { x, y, z } = b.spin
      roll.set(x * STEP * 0.5, y * STEP * 0.5, z * STEP * 0.5, 1).normalize()
      b.turn.premultiply(roll).normalize()
      if (!edge) this.land(b, game)
      if (Math.abs(b.speed.x) + Math.abs(b.speed.z) > 0.1)
        for (const block of blocks) {
          if (b.at.y > block.h) continue
          const hit = contact(b.at, b.radius * 0.8, block)
          if (!hit) continue
          b.at.x += hit.x * hit.depth
          b.at.z += hit.z * hit.depth
          const into = Math.min(0, b.speed.x * hit.x + b.speed.z * hit.z) * 1.35
          b.speed.x -= into * hit.x
          b.speed.z -= into * hit.z
        }
      const calm = b.speed.lengthSq() < 0.1 && b.spin.lengthSq() < 0.5
      b.still = calm ? b.still + STEP : 0
    }
    // They lie on and beside each other, never inside.
    for (let i = 0; i < bits.length; i++)
      for (let j = i + 1; j < bits.length; j++) {
        const [a, b] = [bits[i], bits[j]]
        const room = 0.62 * (a.radius + b.radius)
        arm.subVectors(b.at, a.at)
        const far = arm.length()
        if (far >= room || far < 1e-4 || (a.still > 0.25 && b.still > 0.25)) continue
        arm.divideScalar(far)
        const apart = (room - far) * 0.12
        a.at.addScaledVector(arm, -apart)
        b.at.addScaledVector(arm, apart)
        const into = slide.subVectors(b.speed, a.speed).dot(arm)
        if (into >= 0) continue
        a.speed.addScaledVector(arm, into * 0.55)
        b.speed.addScaledVector(arm, -into * 0.55)
      }
  }

  // Every corner under the stone is pushed back by as much as stops it there.
  private land(b: Bit, game: Game) {
    if (b.at.y > b.radius * 1.7 || !tileAt(game, b.at)) return
    const floor = ground(game, b.at)
    let deep = 0
    for (const corner of b.corners) {
      arm.copy(corner).applyQuaternion(b.turn)
      const under = floor - (b.at.y + arm.y)
      if (under <= 0) continue
      deep = Math.max(deep, under)
      spot.crossVectors(b.spin, arm).add(b.speed)
      if (spot.y >= 0) continue
      const heft = 1 + b.ease * (arm.x * arm.x + arm.z * arm.z)
      const up = (-spot.y * (spot.y < -1.4 ? 1 + BOUNCE : 1)) / heft
      slide.set(spot.x, 0, spot.z)
      const along = slide.length()
      if (along > 1e-4) slide.multiplyScalar(-Math.min(GRIP * up, along / heft) / along)
      slide.y = up
      strike(b, slide)
    }
    if (!deep) return
    b.at.y += deep * 0.5
    b.speed.multiplyScalar(0.985)
    b.spin.multiplyScalar(0.955)
  }

  private draw() {
    for (const { batches } of this.kinds.values()) for (const { mesh } of batches) mesh.count = 0
    for (const b of this.bits) {
      const kind = this.kinds.get(b.kind)!
      const size = Math.min(1, (b.stay + GO - b.age) / GO) * (b.pack + (1 - b.pack) * Math.exp(-5 * b.age))
      place.scale.copy(b.scale).multiplyScalar(size)
      place.quaternion.copy(b.turn)
      arm.copy(kind.pieces[b.piece].center).multiply(place.scale).applyQuaternion(b.turn)
      place.position.copy(b.at).sub(arm)
      // It shrinks towards the floor it lies on.
      place.position.y -= (1 - size) * b.radius * 0.6
      kind.batches[b.piece].put(place, b.color, 0.3)
    }
    this.flush()
  }
  private flush() {
    for (const { batches } of this.kinds.values()) for (const b of batches) b.flush()
  }

  // One of each, so the first to break in a fight is ready to draw.
  rehearse() {
    place.position.set(0, 0.2, 0)
    place.rotation.copy(new Euler())
    place.scale.setScalar(0.1)
    for (const { batches } of this.kinds.values()) for (const b of batches) b.put(place)
    this.flush()
  }
  reset() {
    this.bits.length = 0
    for (const { batches } of this.kinds.values())
      for (const { mesh } of batches) {
        mesh.count = 0
        mesh.visible = false
      }
  }
  dispose() {
    for (const { batches } of this.kinds.values())
      for (const { mesh } of batches) {
        mesh.geometry.dispose()
        mesh.dispose()
      }
  }
}
