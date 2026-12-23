// A rigid, jointed body on one skinned surface. Guardians and every other
// carved figure share the fighter's ink, contour, hit flash and exit.
import { Bone, Box3, Group, Skeleton, SkinnedMesh, Vector3, type Material, type Mesh } from 'three'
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

// How far through its entrance a boss is. See arrival in guardian.ts.
export type Entrance = {
  elapsed: number
  lift: number
  leap: number
  land: number
  top: number
  // When the camera starts to leave the close-up and when it is back over the
  // court, how far back it stands and how steeply it looks down.
  cut: [number, number]
  back: number
  pitch: number
  gate: { x: number; z: number }
  x: number
  y: number
  z: number
  yaw: number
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
  constructor(inks: Inks, { geometry, pivots }: ReturnType<Carving['finish']>) {
    this.art = inkMaterial(...inks)
    this.pivots = pivots
    const skin = (this.skin = new SkinnedMesh(geometry, this.art.material))
    skin.frustumCulled = false
    skin.castShadow = skin.receiveShadow = true
    // Write depth before the local player's striped through-cover pass.
    skin.renderOrder = 0
    skin.boundingSphere = geometry.boundingSphere!.clone()
    this.root.add(skin)
    for (const [key, origin] of Object.entries(pivots)) {
      const b = (this.bone[key] = new Bone())
      b.name = key
      b.position.fromArray(origin)
      skin.add(b)
    }
    skin.bind(new Skeleton(Object.values(this.bone)))
  }
  abstract animate(dt: number, pose?: Pose, actor?: Actor, entry?: Entrance, owner?: Actor): void
  standOut() {
    this.key = outlineKey()
    this.contour = outline(this.skin, this.key, true)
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
  // Frame the posed silhouette, including antennae, at the same position in
  // the existing title art. The viewport and camera light stay unchanged.
  portrait() {
    this.animate(0.05, { menu: true, gauge: 0.8 })
    this.root.rotation.set(0.21, -0.31, 0)
    this.root.updateMatrixWorld(true)
    this.skin.skeleton.update()
    const box = new Box3().setFromObject(this.root, true)
    const size = box.getSize(new Vector3())
    const scale = 2.52 / Math.max(size.x, size.y)
    this.root.scale.setScalar(scale)
    this.root.position.copy(box.getCenter(new Vector3())).multiplyScalar(-scale)
    this.root.position.y += 1.15
  }
  dispose() {
    this.root.removeFromParent()
    this.skin.skeleton.dispose()
    this.art.material.dispose()
    if (this.contour) (this.contour.material as Material).dispose()
  }
}
