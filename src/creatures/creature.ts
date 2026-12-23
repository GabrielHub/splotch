// The rig every sculpted creature moves on. Joints hang from one another,
// arms and legs bend to reach a point, feet stay where they were put down and
// anything loose follows a moment late. All of it runs the same at any frame rate.
import { Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import { Carved, type Cast, type Inks } from '../carved'

const TAU = Math.PI * 2
// Coarser halftone than a fighter's: these are seen from further off.
const GRAIN = 26

export const mix = (a: number, b: number, k: number) => a + (b - a) * k
// The share of the way to a target covered in `dt` at this rate a second.
export const toward = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
export const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x))
export const smooth = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
// 0 up to `from`, 1 from `to` on.
export const ramp = (x: number, from: number, to: number) => smooth((x - from) / (to - from))

// A value on a spring: `hz` swings a second, `damp` under 1. Solved exactly,
// so 60 and 240 frames a second land on the same curve.
export class Spring {
  x: number
  v = 0
  private readonly hz: number
  private readonly damp: number
  constructor(hz: number, damp: number, x = 0) {
    this.hz = hz
    this.damp = damp
    this.x = x
  }
  to(target: number, dt: number) {
    const w = TAU * this.hz,
      z = this.damp
    const ring = w * Math.sqrt(1 - z * z)
    const fade = Math.exp(-z * w * dt),
      c = Math.cos(ring * dt),
      s = Math.sin(ring * dt)
    const d = this.x - target,
      v = this.v
    this.x = target + fade * (d * c + ((v + z * w * d) / ring) * s)
    this.v = fade * (v * c - ((z * w * v + w * w * d) / ring) * s)
    return this.x
  }
  set(x: number) {
    this.x = x
    this.v = 0
  }
}

// Something that hangs from a point and trails it: a coat tail, a tassel, a
// cable. `x` and `z` are how far it lags in the frame it hangs in.
export class Lag {
  x = 0
  z = 0
  private readonly at: [Spring, Spring, Spring]
  private started = false
  constructor(hz: number, damp: number) {
    this.at = [new Spring(hz, damp), new Spring(hz, damp), new Spring(hz, damp)]
  }
  follow(joint: Object3D, dt: number, most = 0.8) {
    joint.getWorldPosition(point)
    const [x, y, z] = this.at
    // A cut to another place is not a movement.
    if (!this.started || Math.hypot(x.x - point.x, y.x - point.y, z.x - point.z) > 4) {
      x.set(point.x)
      y.set(point.y)
      z.set(point.z)
      this.started = true
    }
    offset.set(x.to(point.x, dt), y.to(point.y, dt), z.to(point.z, dt)).sub(point)
    joint.parent!.getWorldQuaternion(spun).invert()
    offset.applyQuaternion(spun)
    this.x = clamp(offset.x, -most, most)
    this.z = clamp(offset.z, -most, most)
  }
}

// A foot, or a fist that carries weight. It stays on its spot in the world
// until the body has moved too far from it, then it steps.
export class Plant {
  readonly at = new Vector3()
  // How high the step has lifted it, 0 to 1.
  lift = 0
  // Whether it came down in this frame.
  landed = false
  private readonly from = new Vector3()
  private step = 1
  private started = false
  get stepping() {
    return this.step < 1
  }
  // `home` is where it would like to be. `free` says its neighbour is down.
  update(home: Vector3, dt: number, free: boolean, reach: number, seconds: number) {
    this.landed = false
    if (!this.started || this.at.distanceTo(home) > reach * 6) this.drop(home)
    if (this.step >= 1 && free && Math.hypot(this.at.x - home.x, this.at.z - home.z) > reach) {
      this.step = 0
      this.from.copy(this.at)
    }
    if (this.step >= 1) {
      this.at.y = home.y
      return
    }
    this.step = Math.min(1, this.step + dt / seconds)
    const k = this.step
    this.at.lerpVectors(this.from, home, k * k * (3 - 2 * k))
    this.lift = Math.sin(Math.PI * k ** 0.8)
    this.landed = k === 1
  }
  drop(home: Vector3) {
    this.at.copy(home)
    this.started = true
    this.step = 1
    this.lift = 0
  }
}

const point = new Vector3(),
  offset = new Vector3(),
  spun = new Quaternion()
const chain = new Matrix4(),
  back = new Matrix4(),
  basis = new Matrix4()
const goal = new Vector3(),
  dir = new Vector3(),
  out = new Vector3(),
  elbow = new Vector3(),
  axis = new Vector3(),
  along = new Vector3(),
  third = new Vector3()
const upper = new Quaternion(),
  lower = new Quaternion(),
  held = new Quaternion()

export abstract class Creature extends Carved {
  private readonly rest: Record<string, Vector3> = {}
  // Scratch space for a pose, one of each to a body.
  protected readonly world = new Matrix4()
  protected readonly level = new Quaternion()
  constructor(inks: Inks, cast: Cast) {
    super(inks, cast)
    for (const key in this.bone) this.rest[key] = this.bone[key].position.clone()
    this.art.effects.grain.value = GRAIN
  }
  // Every joint back to how it was carved. Each frame poses it from there.
  protected relax() {
    for (const key in this.bone) {
      const b = this.bone[key]
      b.position.copy(this.rest[key])
      b.quaternion.identity()
      b.scale.setScalar(1)
    }
  }
  // From the frame of a joint to that of the whole body.
  protected frame(name: string, to: Matrix4) {
    let b: Object3D | null = this.bone[name]
    to.identity()
    while (b && b !== this.skin) {
      b.updateMatrix()
      to.premultiply(b.matrix)
      b = b.parent
    }
    return to
  }
  // Bends a limb carved hanging straight down so that its end reaches `to`.
  // The middle joint points towards `pole`. Both are in the frame of the body,
  // as is `turn`, which the end is held at if given.
  protected reach(names: readonly [string, string, string], to: Vector3, pole: Vector3, turn?: Quaternion) {
    const [a, b, c] = names.map((n) => this.bone[n])
    this.frame(a.parent!.name, chain)
    back.copy(chain).invert()
    goal.copy(to).applyMatrix4(back).sub(a.position)
    const l1 = b.position.length(),
      l2 = c.position.length()
    const far = clamp(goal.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.004)
    dir.copy(goal).normalize()
    out.copy(pole).transformDirection(back)
    out.addScaledVector(dir, -out.dot(dir)).normalize()
    const k = (l1 * l1 + far * far - l2 * l2) / (2 * far)
    elbow
      .copy(dir)
      .multiplyScalar(k)
      .addScaledVector(out, Math.sqrt(Math.max(0, l1 * l1 - k * k)))
    axis.crossVectors(dir, out)
    const face = (q: Quaternion) => {
      along.normalize()
      q.setFromRotationMatrix(basis.makeBasis(axis, along, third.crossVectors(axis, along)))
    }
    along.copy(elbow).negate()
    face(upper)
    along.copy(elbow).addScaledVector(dir, -far)
    face(lower)
    a.quaternion.copy(upper)
    b.quaternion.copy(upper).invert().multiply(lower)
    if (!turn) return
    held.setFromRotationMatrix(back).multiply(turn)
    c.quaternion.copy(lower).invert().multiply(held)
  }
}
