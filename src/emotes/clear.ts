import { Matrix4, Quaternion, Vector3, type Bone, type BufferGeometry, type Object3D } from 'three'
import { bind, hinges, joints, palm, shapeOf, type Joint } from '../fighterArt.ts'
import { settle } from '../limbs.ts'

type Rig = Record<Joint, Bone>
// A box around one slice of a body part, measured from its own bone.
type Box = { low: Vector3; high: Vector3 }
type Ball = { at: Vector3; radius: number }
type Shape = {
  solids: Map<Joint, Box[]>
  hulls: Map<Joint, Box>
  weapon: Ball[]
  mitt: number
  sleeve: number
  bell: number
  // The underside of the helmet, and how high the collar stands around the neck.
  jaw: Vector3[]
  collar: Float32Array
}

const PX = 1 / 375
// How each part is sliced, by height in the bind pose. Slices follow the taper
// of a helmet or a boot far better than one box around the lot.
const cuts: Partial<Record<Joint, number[]>> = {
  head: [525, 575, 640, 700, 760],
  crest: [700, 760, 830],
  chest: [320],
  ribs: [380, 440],
  thighL: [],
  thighR: [],
  shinL: [],
  shinR: [],
  footL: [75],
  footR: [75],
}
// The collar and the helmet above it, as heights on a grid seen from above.
const CELLS = 36,
  CELL = 11 * PX,
  NECK = 76 * PX
const cellOf = (x: number, z: number) => {
  const i = Math.floor(x / CELL) + CELLS / 2,
    j = Math.floor(z / CELL) + CELLS / 2
  return i < 0 || j < 0 || i >= CELLS || j >= CELLS ? -1 : j * CELLS + i
}
const grip = palm.handR.clone().multiplyScalar(PX)
const origin = (name: Joint) => bind[name in hinges ? hinges[name as keyof typeof hinges].of : name]

// Where the sleeves and forearms hang from before anything moves them.
const sockets = {
  armL: new Vector3(103, 92, 0),
  armR: new Vector3(-103, 92, 0),
  handL: new Vector3(59, -65, 8),
  handR: new Vector3(-59, -65, 8),
}
for (const at of Object.values(sockets)) at.multiplyScalar(PX)
const chest = new Vector3().fromArray(bind.ribs).multiplyScalar(PX)
const nape = new Vector3().fromArray(bind.head).multiplyScalar(PX).sub(chest)

const shapes = new WeakMap<BufferGeometry, Shape>()
// Measure what this outfit really fills, so a wide hood or a pair of horns
// gets the room it needs.
function measure(geometry: BufferGeometry): Shape {
  let shape = shapes.get(geometry)
  if (shape) return shape
  const { position, skinIndex, skinWeight } = geometry.attributes
  const index = shapeOf(geometry).index!
  const solids = new Map<Joint, Box[]>()
  for (const [name, at] of Object.entries(cuts))
    solids.set(
      name as Joint,
      Array.from({ length: at.length + 1 }, () => ({
        low: new Vector3().setScalar(Infinity),
        high: new Vector3().setScalar(-Infinity),
      })),
    )
  const roots = new Map(
    [...solids.keys()].map((name) => [name, new Vector3().fromArray(origin(name)).multiplyScalar(PX)]),
  )
  const places = position.array
  const tips: Vector3[] = []
  const seen = new Uint8Array(position.count)
  const ends = [new Vector3(), new Vector3(), new Vector3()]
  const p = new Vector3(),
    q = new Vector3()
  const [prop, coat, crease] = [joints.indexOf('prop'), joints.indexOf('coat'), 338]
  const arm = joints.indexOf('armL'),
    cuff = joints.indexOf('sleeveL')
  const jaw = new Map<number, Vector3>()
  const collar = new Float32Array(CELLS * CELLS).fill(-Infinity)
  let sleeve = 0,
    bell = 0
  // The hair of a brush is part of the weapon.
  const tuft = joints.indexOf('tuft')
  const boneOf = (n: number) => {
    const bone = skinWeight.getY(n) > 0.5 ? skinIndex.getY(n) : skinIndex.getX(n)
    return bone === tuft ? prop : bone
  }
  for (let i = 0; i < index.count; i += 3) {
    const n = index.getX(i)
    const bone = boneOf(n)
    if (bone === prop) {
      for (let k = 0; k < 3; k++) {
        const v = index.getX(i + k)
        if (seen[v]) continue
        seen[v] = 1
        tips.push(
          p
            .fromBufferAttribute(position, v)
            .sub(q.fromArray(origin('prop')).multiplyScalar(PX))
            .clone()
            .sub(grip),
        )
      }
      continue
    }
    for (let k = 0; k < 3; k++) ends[k].fromArray(places, 3 * index.getX(i + k))
    const above = joints[bone] === 'head'
    const [a, b, c] = ends
    if (
      above
        ? Math.min(a.y, b.y, c.y) < 600 * PX
        : a.y > 400 * PX && (bone === coat || joints[bone] === 'chest' || joints[bone] === 'ribs')
    ) {
      const wide = Math.max(
        Math.abs(a.x - b.x),
        Math.abs(b.x - c.x),
        Math.abs(c.x - a.x),
        Math.abs(a.z - b.z),
        Math.abs(b.z - c.z),
        Math.abs(c.z - a.z),
      )
      const steps = Math.max(1, Math.ceil(wide / (above ? 2 * CELL : CELL)))
      for (let u = 0; u <= steps; u++)
        for (let v = 0; u + v <= steps; v++) {
          const f = u / steps,
            g = v / steps,
            h = 1 - f - g
          const x = a.x * h + b.x * f + c.x * g,
            y = a.y * h + b.y * f + c.y * g,
            z = a.z * h + b.z * f + c.z * g
          if (x * x + z * z < NECK * NECK) continue
          // Every other cell is enough for the helmet, which is checked each frame.
          const cell = above ? cellOf(x / 2, z / 2) : cellOf(x, z)
          if (cell < 0) continue
          if (!above) collar[cell] = Math.max(collar[cell], y)
          else if (y < (jaw.get(cell)?.y ?? 600 * PX))
            jaw.set(cell, (jaw.get(cell) ?? new Vector3()).set(x, y, z))
        }
    }
    if (bone === arm) sleeve = Math.max(sleeve, ends[0].z)
    if (bone === cuff) bell = Math.max(bell, ends[0].z)
    // A loose hem counts as whatever it hangs over.
    const name = bone !== coat ? joints[bone] : ends[0].y > crease * PX ? 'ribs' : 'chest'
    const boxes = solids.get(name)
    if (!boxes) continue
    q.copy(roots.get(name)!)
    // Long faces run through several slices, so cut each edge where they meet.
    for (let k = 0; k < 3; k++) {
      let a = ends[k],
        b = ends[(k + 1) % 3]
      if (a.y > b.y) [a, b] = [b, a]
      for (let c = 0; c < boxes.length; c++) {
        const from = Math.max(a.y, c ? cuts[name]![c - 1] * PX : -Infinity),
          to = Math.min(b.y, cuts[name]![c] * PX || Infinity)
        if (from > to) continue
        const rise = Math.max(1e-6, b.y - a.y)
        for (let end = 0; end < 2; end++) {
          p.lerpVectors(a, b, Math.min(1, ((end ? to : from) - a.y) / rise)).sub(q)
          boxes[c].low.min(p)
          boxes[c].high.max(p)
        }
      }
    }
  }
  for (const [name, boxes] of solids)
    solids.set(
      name,
      boxes.filter(({ low, high }) => low.x < high.x),
    )
  const hulls = new Map<Joint, Box>()
  for (const [name, boxes] of solids) {
    if (!boxes.length) continue
    const hull = { low: boxes[0].low.clone(), high: boxes[0].high.clone() }
    for (const { low, high } of boxes) {
      hull.low.min(low)
      hull.high.max(high)
    }
    hulls.set(name, hull)
  }
  shape = {
    solids,
    hulls,
    weapon: balls(tips),
    mitt: 66 * PX,
    sleeve: 0.84 * sleeve,
    bell: 0.8 * Math.max(sleeve, bell),
    jaw: [...jaw.values()].map((v) => v.sub(q.fromArray(bind.head).multiplyScalar(PX))),
    collar,
  }
  shapes.set(geometry, shape)
  return shape
}
// A string of balls along the longest way through a weapon.
function balls(points: Vector3[]): Ball[] {
  if (!points.length) return []
  const far = (from: Vector3) =>
    points.reduce((best, p) => (p.distanceToSquared(from) > best.distanceToSquared(from) ? p : best))
  const a = far(points[0]),
    b = far(a)
  const along = b.clone().sub(a)
  const length = along.length()
  along.divideScalar(length)
  const count = Math.max(2, Math.ceil(length / (55 * PX)))
  const bins: Vector3[][] = Array.from({ length: count }, () => [])
  for (const p of points) {
    const t = p.clone().sub(a).dot(along) / length
    bins[Math.min(count - 1, Math.max(0, Math.floor(t * count)))].push(p)
  }
  return bins.flatMap((bin) => {
    if (!bin.length) return []
    const low = bin[0].clone(),
      high = bin[0].clone()
    for (const p of bin) {
      low.min(p)
      high.max(p)
    }
    const at = low.add(high).multiplyScalar(0.5)
    const wide = bin.map((p) => p.distanceTo(at)).sort((x, y) => x - y)
    return [{ at, radius: Math.min(0.2, wide[Math.floor(wide.length * 0.8)]) }]
  })
}

const local = new Vector3(),
  near = new Vector3(),
  push = new Vector3(),
  total = new Vector3(),
  bent = new Vector3(),
  was = new Vector3(),
  lever = new Vector3(),
  axis = new Vector3(),
  middle = new Vector3(),
  muzzle = new Vector3()
const swing = new Quaternion(),
  parent = new Quaternion(),
  own = new Quaternion(),
  twist = new Quaternion(),
  direct = new Quaternion(),
  none = new Quaternion()
const turn = (q: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w)))
const torso = new Matrix4(),
  held = new Matrix4()

class Detour {
  readonly mitt = new Vector3()
  readonly joint = new Vector3()
  readonly shoulder = new Vector3()
}

// Keeps hands, elbows and whatever they hold outside the body. Moves are keyed
// once for everyone, but helmets, coats and weapons come in every size.
export class Clearance {
  private readonly rig: Rig
  private readonly figure: Object3D
  private readonly shape: Shape
  private readonly to = new Map<Joint, Matrix4>()
  private readonly from = new Map<Joint, Matrix4>()
  private readonly turns = new Map<Joint, Quaternion>()
  private readonly floor = new Vector3()
  private level = 0
  // How far the coat sticks out in front.
  readonly belly: number = 0
  private readonly mitts = { L: new Vector3(), R: new Vector3() }
  // How far out of their way everything is right now. The next frame starts from
  // here, so an arm keeps to the side it chose and never twitches between two.
  private readonly detour = { L: new Detour(), R: new Detour() }
  private readonly tilt = new Quaternion()
  private lift = 0
  private bow = 1
  private fade = 0
  private follow = 1
  private pace = 0
  // Below one for the stances of a fight, where the arms should never dart.
  private calm = 1
  private fresh = true

  constructor(rig: Rig, figure: Object3D, geometry: BufferGeometry) {
    this.rig = rig
    this.figure = figure
    this.shape = measure(geometry)
    for (const name of ['chest', 'ribs'] as const)
      for (const { high } of this.shape.solids.get(name) ?? []) this.belly = Math.max(this.belly, high.z)
    for (const name of this.shape.solids.keys()) {
      this.to.set(name, new Matrix4())
      this.from.set(name, new Matrix4())
      this.turns.set(name, new Quaternion())
    }
  }

  // Everything below works in the figure's own space, so the floor tips the
  // other way when the fighter does.
  private pose() {
    const { rig, figure, from } = this
    const chain = (name: Joint, under?: Joint) => {
      rig[name].updateMatrix()
      const m = from.get(name)!
      if (under) m.multiplyMatrices(from.get(under)!, rig[name].matrix)
      else m.copy(rig[name].matrix)
      this.to.get(name)!.copy(m).invert()
      this.turns.get(name)!.setFromRotationMatrix(m)
    }
    chain('chest')
    chain('ribs', 'chest')
    chain('head', 'ribs')
    chain('crest', 'head')
    for (const s of ['L', 'R'] as const) {
      chain(`thigh${s}`)
      chain(`shin${s}`, `thigh${s}`)
      chain(`foot${s}`, `shin${s}`)
    }
    this.floor.set(0, 1, 0).applyQuaternion(own.copy(figure.quaternion).invert())
    this.level = -figure.position.y
  }

  // The way out of the deepest part a ball is in. False once it is clear.
  private out(at: Vector3, radius: number, parts: readonly Joint[], side: number, result: Vector3) {
    let deepest = 0
    for (const name of parts) {
      const boxes = this.shape.solids.get(name)
      const hull = this.shape.hulls.get(name)
      if (!boxes || !hull) continue
      local.copy(at).applyMatrix4(this.to.get(name)!)
      // Most parts are nowhere near.
      if (near.copy(local).clamp(hull.low, hull.high).distanceToSquared(local) >= radius * radius) continue
      for (const { low, high } of boxes) {
        near.copy(local).clamp(low, high)
        push.copy(local).sub(near)
        const gap = push.length()
        let depth = radius - gap
        if (gap > 1e-5) push.divideScalar(gap)
        else {
          // Inside the box. An arm leaves on its own side if it can, never
          // down through a helmet or up through a boot.
          const sides = [
            [side > 0 ? high.x - local.x : local.x - low.x, side, 0, 0],
            [1.6 * (high.z - local.z) + 0.05, 0, 0, 1],
            [1.6 * (local.z - low.z) + 0.05, 0, 0, -1],
          ]
          const [room, x, y, z] = sides.reduce((a, b) => (b[0] < a[0] ? b : a))
          push.set(x, y, z)
          depth = radius + (z > 0 ? high.z - local.z : z < 0 ? local.z - low.z : room)
        }
        if (depth <= deepest) continue
        deepest = depth
        result.copy(push).applyQuaternion(this.turns.get(name)!).multiplyScalar(depth)
      }
    }
    return deepest > 1e-4
  }

  // Forget the last frame, for a move that starts from nowhere.
  reset() {
    for (const { mitt, joint, shoulder } of [this.detour.L, this.detour.R])
      for (const v of [mitt, joint, shoulder]) v.set(0, 0, 0)
    this.fresh = true
  }

  // Settle the arms, once the legs, the spine and the head are where they go.
  arms(strength: number, dt: number, level = false) {
    this.fade = Math.exp(-9 * dt)
    this.follow = this.fresh ? 1 : 1 - Math.exp(-36 * this.calm * dt)
    this.pace = this.fresh ? Infinity : 6 * this.calm * dt
    if (this.fresh) this.tilt.identity()
    this.chin()
    this.fresh = false
    this.pose()
    torso.copy(this.from.get('ribs')!)
    if (strength > 0) for (const s of ['L', 'R'] as const) this.arm(s, strength, level && s === 'R')
  }

  // How deep the helmet stands in the collar at the tilt it has now.
  private overlap(turn: Quaternion) {
    let deep = 0
    for (const point of this.shape.jaw) {
      local.copy(point).applyQuaternion(turn).add(this.rig.head.position)
      const cell = cellOf(local.x + chest.x, local.z + chest.z)
      if (cell >= 0) deep = Math.max(deep, this.shape.collar[cell] - local.y - chest.y)
    }
    return deep
  }

  // A tilted head rises a little to clear the collar, whatever is worn there.
  // What a short neck can't reach, it tilts less.
  private chin() {
    const { head } = this.rig
    const most = 14 * PX
    let deep = this.overlap(head.quaternion),
      bow = 1
    if (deep > most) {
      const flat = this.overlap(none.identity())
      bow = Math.max(0.25, Math.min(1, (most - flat) / Math.max(1e-6, deep - flat)))
      deep = this.overlap(own.identity().slerp(head.quaternion, bow))
    }
    this.lift += (Math.min(deep, most) - this.lift) * this.follow
    this.bow += (bow - this.bow) * this.follow
    head.position.y += this.lift
    head.quaternion.copy(own.identity().slerp(head.quaternion, this.bow))
  }

  // Both together for the ordinary stances, which only turn the arms. A levelled
  // barrel moves aside without losing its aim.
  settle(dt: number, level = false) {
    const { rig } = this
    for (const name of ['armL', 'armR', 'handL', 'handR'] as const) rig[name].position.copy(sockets[name])
    rig.head.position.copy(nape)
    for (const name of ['fistR', 'prop'] as const) {
      rig[name].position.set(0, 0, 0)
      rig[name].quaternion.identity()
    }
    this.calm = 0.42
    this.arms(1, dt, level)
    this.calm = 1
    if (!level) this.wrist(1, 1)
  }

  // How far the figure has to rise for its lowest part to rest on the floor.
  sunk() {
    this.pose()
    let low = 0
    for (const name of grounded)
      for (const { low: a, high: b } of this.shape.solids.get(name) ?? [])
        for (let i = 0; i < 8; i++) {
          local.set(i & 1 ? b.x : a.x, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z)
          low = Math.min(low, local.applyMatrix4(this.from.get(name)!).dot(this.floor) - this.level)
        }
    return Math.max(0, -low - 0.03)
  }

  private ease(from: Vector3, to: Vector3) {
    const far = from.distanceTo(to)
    return from.lerp(to, Math.min(this.follow, this.pace / Math.max(far, 1e-6)))
  }

  private arm(s: 'L' | 'R', strength: number, level: boolean) {
    const { rig, shape, mitts } = this
    const upper = rig[`arm${s}`],
      hand = rig[`hand${s}`]
    const tip = palm[`hand${s}`]
    const side = s === 'L' ? 1 : -1
    const shoulder = new Vector3().copy(upper.position).applyMatrix4(torso)
    const joint = bent
      .copy(hand.position)
      .applyQuaternion(upper.quaternion)
      .add(upper.position)
      .applyMatrix4(torso)
    parent.setFromRotationMatrix(torso)
    own.copy(parent).multiply(upper.quaternion).multiply(hand.quaternion)
    const reach = tip.length() * PX
    const mitt = mitts[s].copy(tip).multiplyScalar(PX).applyQuaternion(own).add(joint)
    const start = was.copy(mitt).sub(joint).normalize().clone()
    const first = joint.clone(),
      root = shoulder.clone(),
      goal = mitt.clone()
    const detour = this.detour[s]
    // Where the way is clear again, there is nothing to go round.
    if (this.out(goal, shape.mitt, body, side, total)) mitt.addScaledVector(detour.mitt, this.fade)
    joint.addScaledVector(detour.joint, this.fade)
    shoulder.addScaledVector(detour.shoulder, this.fade)
    for (let i = 0; i < 10; i++) {
      let moved = false
      if (this.out(mitt, shape.mitt, body, side, total)) {
        mitt.addScaledVector(total, 0.8)
        moved = true
      }
      if (level)
        // The aim is fixed, so the whole arm carries a long barrel clear.
        for (const { at, radius } of shape.weapon)
          if (
            at.lengthSq() > 0.0144 &&
            this.out(muzzle.copy(at).applyQuaternion(own).add(mitt), 0.7 * radius, body, side, total)
          ) {
            mitt.addScaledVector(total, 0.5)
            moved = true
          }
      const drop = shape.mitt + this.level - mitt.dot(this.floor)
      if (drop > 0) mitt.addScaledVector(this.floor, drop)
      if (s === 'R') {
        const gap = total.copy(mitt).sub(mitts.L)
        const d = gap.length()
        if (d < 2 * shape.mitt) mitt.addScaledVector(gap, (2 * shape.mitt - d) / Math.max(d, 1e-3))
      }
      if (this.out(joint, shape.sleeve + 4 * PX, upperBody, side, total)) {
        joint.addScaledVector(total, 0.8)
        moved = true
      }
      if (this.out(joint, shape.bell, legs, side, total)) {
        joint.addScaledVector(total, 0.8)
        moved = true
      }
      // A raised sleeve drops its shoulder to get under the helmet.
      if (
        this.out(middle.copy(joint).add(shoulder).multiplyScalar(0.5), shape.sleeve, upperBody, side, total)
      ) {
        joint.addScaledVector(total, 0.6)
        shoulder.addScaledVector(total, 0.6)
        moved = true
      }
      // The forearm keeps its length. The sleeve gives instead.
      if (level) joint.copy(mitt).addScaledVector(start, -reach)
      else joint.sub(mitt).normalize().multiplyScalar(reach).add(mitt)
      if (!moved) break
    }
    mitt
      .copy(this.ease(detour.mitt, mitt.sub(goal)))
      .multiplyScalar(strength)
      .add(goal)
    joint
      .copy(this.ease(detour.joint, joint.sub(first)))
      .multiplyScalar(strength)
      .add(first)
    shoulder
      .copy(this.ease(detour.shoulder, shoulder.sub(root)))
      .multiplyScalar(strength)
      .add(root)
    total.copy(mitt).sub(joint).normalize()
    swing.setFromUnitVectors(start, total)
    own.premultiply(swing)
    mitts[s].copy(tip).multiplyScalar(PX).applyQuaternion(own).add(joint)
    // Back into the shoulder's frame.
    upper.position.copy(shoulder).applyMatrix4(this.to.get('ribs')!)
    total.copy(joint).sub(shoulder).applyQuaternion(parent.invert())
    const length = total.length()
    const old = hand.position.length()
    near.copy(hand.position).applyQuaternion(upper.quaternion).normalize()
    swing.setFromUnitVectors(near, total.divideScalar(length))
    upper.quaternion.premultiply(swing)
    hand.position.multiplyScalar(length / old)
    hand.quaternion.copy(upper.quaternion).invert().multiply(parent).multiply(own)
  }

  // Turn a weapon about its grip until all of it is out of the way. False if
  // there was no room.
  private clear(turned: Quaternion, pivot: Vector3) {
    const side = -1
    for (let i = 0; i < 10; i++) {
      let worst = 0
      axis.set(0, 0, 0)
      for (const { at, radius } of this.shape.weapon) {
        const arm = at.length()
        if (arm < 0.12) continue
        bent.copy(at).applyQuaternion(own).applyQuaternion(turned)
        const spot = was.copy(bent).add(pivot)
        total.set(0, 0, 0)
        if (!this.out(spot, radius, body, side, total)) total.set(0, 0, 0)
        const drop = radius * 0.4 + this.level - spot.dot(this.floor)
        if (drop > 0) total.addScaledVector(this.floor, drop)
        const gap = near.copy(spot).sub(this.mitts.L)
        const d = gap.length()
        if (d < radius + this.shape.mitt)
          total.addScaledVector(gap, (radius + this.shape.mitt - d) / Math.max(d, 1e-3))
        const cost = total.length()
        if (cost <= worst) continue
        worst = cost
        axis.crossVectors(bent, total).divideScalar(arm * arm)
      }
      const angle = axis.length()
      if (angle < 1e-3) return true
      turned.premultiply(parent.clone().setFromAxisAngle(axis.divideScalar(angle), Math.min(0.5, angle)))
    }
    return false
  }

  // Turn the wrist until the weapon clears the body and the floor.
  wrist(strength: number, gripped: number) {
    const { rig, shape } = this
    if (strength <= 0 || !shape.weapon.length) return
    const { armR, handR, fistR, prop } = rig
    for (const bone of [armR, handR, fistR, prop]) bone.updateMatrix()
    held.copy(torso).multiply(armR.matrix).multiply(handR.matrix)
    parent.setFromRotationMatrix(held)
    held.multiply(fistR.matrix).multiply(prop.matrix)
    const pivot = lever.copy(grip).applyMatrix4(held)
    own.setFromRotationMatrix(held)
    const turned = swing.identity().slerp(this.tilt, this.fade)
    this.clear(turned, pivot)
    // Going on from the last frame can lead a long way round. Come back once
    // there is a much shorter way.
    if (turn(turned) > 0.4 && this.clear(direct.identity(), pivot) && turn(direct) < turn(turned) - 0.4)
      turned.copy(direct)
    // Swing over to a new side instead of jumping there.
    const far = this.tilt.angleTo(turned)
    turned
      .copy(this.tilt.slerp(turned, Math.min(this.follow, (1.6 * this.pace) / Math.max(far, 1e-6))))
      .slerp(own.identity(), 1 - strength)
    // The mitt turns with it while it has hold of the grip. Out of the hand,
    // the weapon turns alone.
    own.setFromRotationMatrix(held).premultiply(turned)
    total.copy(pivot)
    fistR.quaternion.premultiply(
      twist
        .copy(parent)
        .invert()
        .multiply(turned.slerp(none.identity(), 1 - gripped))
        .multiply(parent),
    )
    settle(rig, 'fistR')
    fistR.updateMatrix()
    held.copy(torso).multiply(armR.matrix).multiply(handR.matrix).multiply(fistR.matrix)
    pivot.lerp(near.copy(grip).applyMatrix4(held), gripped)
    prop.quaternion.setFromRotationMatrix(held).invert().multiply(own)
    prop.position
      .copy(pivot)
      .applyMatrix4(held.invert())
      .sub(near.copy(grip).applyQuaternion(prop.quaternion))
  }
}
// What sleeves keep out of, what may touch the floor, and what hands and weapons
// keep out of.
const upperBody: readonly Joint[] = ['head']
const legs: readonly Joint[] = ['thighL', 'thighR']
const grounded: readonly Joint[] = ['head', 'crest', 'chest', 'ribs', 'footL', 'footR']
const body: readonly Joint[] = [
  'head',
  'crest',
  'chest',
  'ribs',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'footL',
  'footR',
]
