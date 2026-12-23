// A rigid, jointed body on one skinned surface. Guardians and every other
// carved figure share the fighter's ink, contour, hit flash and exit.
import {
  type BufferGeometry,
  Bone,
  Group,
  Skeleton,
  SkinnedMesh,
  Vector3,
  type Material,
  type Mesh,
} from 'three'
import type { Carving } from './beasts'
import { inkMaterial } from './fighterArt'
import type { Pose } from './hero'
import type { Actor } from './model'
import { outline, outlineKey } from './outline'
import { LOCAL_INK } from './layers'

export type Inks = [number, number, number]
const up = new Vector3(0, 1, 0),
  link = new Vector3()
export const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

// What a boss's body does in its entrance or its death, on top of where it
// stands. The staging in src/stagecraft sets these, each from 0 to 1 or so,
// and a body answers the ones it has a part for.
export type Rig = {
  // Jaws, petals or eye thrown wide.
  roar: number
  // The jolt of coming down.
  land: number
  // How far off the ground, or how full of it.
  air: number
  limp: number
  // How bright its eyes or furnace burn. 1 is as in the fight.
  lamp: number
  flash: number
  // Legs and arms thrashing.
  kick: number
  // Its hands taken away from its face.
  part: number
  look: number
  // Looking down at itself.
  bow: number
  // How closed its eye is.
  shut: number
  // Reaching for something overhead, at this height, with each claw this far there.
  hang: number
  top: number
  grabs?: readonly number[]
  // Legs drawn in, together or one by one.
  fold: number
  legs?: readonly number[]
  // What it carries inside, one by one, and how big each looks.
  load?: readonly number[]
  heat: number
  crown: number
  sing: number
  grip: number
  // 1 once it stands as it does in the fight.
  court: number
}

// How white a hit prints a big body. The first blow after a lull is bright.
// Blows that follow it closely are only a glint, so a boss under constant
// fire keeps its own colors. An opened body's faint shiver passes through.
export class HitFlash {
  private level = 0
  private rest = 1
  private last = 0
  private quiet = 1
  update(dt: number, hit: number) {
    this.level = Math.max(0, this.level - dt * 7)
    this.rest += dt
    // A fresh blow either raises the hit or, landing every frame, holds it up.
    if ((hit > this.last + 0.2 || hit > 0.75) && this.rest > 0.14) {
      this.level = Math.max(this.level, 0.2 + 0.55 * Math.min(1, this.rest / 0.9))
      this.rest = 0
    }
    this.last = hit
    // A blow on its way out passes through the shiver's range. Wait until it
    // is gone, or every hit would blink twice.
    this.quiet = hit > 0.14 ? 0 : this.quiet + dt
    return Math.max(this.level, this.quiet > 0.05 ? hit : 0)
  }
}

// The points of a carving that can touch something first: for every bone, the
// ones that reach furthest each way. Found once for each model.
const reaches = new WeakMap<BufferGeometry, number[]>()
function reach(geometry: BufferGeometry) {
  let found = reaches.get(geometry)
  if (found) return found
  const { position, skinIndex, skinWeight } = geometry.attributes
  const best = new Map<string, { i: number; far: number }>()
  for (let i = 0; i < position.count; i++) {
    let bone = 0
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, bone)) bone = j
    bone = skinIndex.getComponent(i, bone)
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          if (!x && !y && !z) continue
          const far = position.getX(i) * x + position.getY(i) * y + position.getZ(i) * z
          const key = [bone, x, y, z].join()
          const held = best.get(key)
          if (!held || far > held.far) best.set(key, { i, far })
        }
  }
  found = [...new Set([...best.values()].map((b) => b.i))]
  reaches.set(geometry, found)
  return found
}
const point = new Vector3()

type Model = ReturnType<Carving['finish']> & { parents?: Record<string, string | undefined> }
export abstract class Carved {
  readonly root = new Group()
  protected readonly skin: SkinnedMesh
  protected readonly bone: Record<string, Bone> = {}
  protected readonly pivots
  protected readonly art
  protected contour?: Mesh
  private key = 0
  protected clock = 0
  protected attackTime = 1
  protected shockTime = 0
  protected dead = -1
  protected heavy = false
  protected readonly flash = new HitFlash()
  constructor(inks: Inks, { geometry, pivots, parents }: Model) {
    this.art = inkMaterial(...inks)
    // A joint that hangs from another keeps its place in that one's frame.
    const rest: Record<string, number[]> = (this.pivots = { ...pivots })
    for (const key in parents) {
      const from = parents[key] && pivots[parents[key]]
      if (from) rest[key] = pivots[key].map((v, i) => v - from[i])
    }
    const skin = (this.skin = new SkinnedMesh(geometry, this.art.material))
    skin.frustumCulled = false
    skin.castShadow = skin.receiveShadow = true
    // Write depth before the local player's striped through-cover pass.
    skin.renderOrder = 0
    skin.boundingSphere = geometry.boundingSphere!.clone()
    this.root.add(skin)
    for (const [key, origin] of Object.entries(rest)) {
      const b = (this.bone[key] = new Bone())
      b.name = key
      b.position.fromArray(origin)
      ;(this.bone[parents?.[key] ?? ''] ?? skin).add(b)
    }
    skin.bind(new Skeleton(Object.values(this.bone)))
  }
  abstract animate(dt: number, pose?: Pose, actor?: Actor, rig?: Rig, owner?: Actor): void
  standOut() {
    this.key = outlineKey()
    this.contour = outline(this.skin, this.key, true)
  }
  // Parts of one creature share one outline, with no seams where they meet.
  join(whole: Carved) {
    if (this.key === whole.key || !this.contour) return
    this.key = whole.key
    this.bare(false)
  }
  // How far its lowest part is under the floor, as it is posed now. `floor`
  // knows the height at a point, or nothing where there is no court.
  depth(floor: (x: number, z: number) => number | undefined) {
    this.root.updateMatrixWorld(true)
    let deep = 0
    for (const i of reach(this.skin.geometry)) {
      this.skin.getVertexPosition(i, point).applyMatrix4(this.skin.matrixWorld)
      const y = floor(point.x, point.z)
      if (y !== undefined) deep = Math.max(deep, y - point.y)
    }
    return deep
  }
  // In a fight its edge shows through smoke and water. In a scene they cover it.
  stage(on: boolean) {
    if (this.contour) this.contour.renderOrder = on ? 8 : 12
  }
  // How much of its outline shows. A body in the dark has none.
  trace(k: number) {
    if (this.contour) (this.contour.material as Material).opacity = k
  }
  // Clouds of flame and soot leave this body's pixels alone while it is bared,
  // as they do the local fighter's.
  protected bare(on: boolean) {
    if (!this.contour) return
    const key = on ? LOCAL_INK : this.key
    for (const mesh of [this.skin, this.contour]) (mesh.material as Material).stencilRef = key
  }
  attack(heavy: boolean) {
    this.heavy = heavy
    this.attackTime = 0
  }
  shock() {
    this.shockTime = 0.3
  }
  scorch() {
    this.art.effects.scorch.value = 1
  }
  fall() {
    this.dead = 0
  }
  reset() {
    this.dead = -1
    this.skin.visible = true
    this.skin.position.y = this.skin.rotation.z = 0
    this.skin.scale.setScalar(1)
    if (this.contour) this.contour.visible = true
  }
  // A felled body tips over and goes down through the floor.
  protected sink(fall: number, tip = 0.62) {
    if (this.dead < 0) return
    this.skin.rotation.z = fall * tip
    this.skin.position.y = -fall * 1.85
    this.skin.visible = fall < 1
    this.skin.scale.setScalar(Math.max(0.001, 1 - ease((fall - 0.33) / 0.66)))
    if (this.contour) this.contour.visible = false
  }
  // Point a limb carved along +Y from a to end, stretching it to fit.
  protected aim(b: Bone, a: Vector3, end: Vector3) {
    b.position.copy(a)
    link.subVectors(end, a)
    b.scale.y = link.length()
    b.quaternion.setFromUnitVectors(up, link.normalize())
  }
  dispose() {
    this.root.removeFromParent()
    this.skin.skeleton.dispose()
    this.art.material.dispose()
    if (this.contour) (this.contour.material as Material).dispose()
  }
}
