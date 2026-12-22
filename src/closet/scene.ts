import {
  BufferGeometry,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Path,
  Raycaster,
  Shape,
  ShapeGeometry,
  SkinnedMesh,
  Vector2,
  Vector3,
  type Intersection,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
} from 'three'
import { joints, type Joint } from '../fighterArt.ts'
import { Hero } from '../hero.ts'
import { outline } from '../outline.ts'
import { SKINS } from '../wardrobe.ts'
import { WEAPON_PARTS, count, hang, price, wear, worn, type Look, type Part } from './parts.ts'

const torso: Joint[] = ['chest', 'coat', 'sleeveL', 'sleeveR', 'armL', 'armR', 'thighL', 'thighR', 'tail']
const hand: Joint[] = ['handR', 'lamp', 'charm']
// The joints cut out of a fighter to hang each kind of choice. Paint shows
// the whole fighter.
const cuts: Record<Part, readonly Joint[]> = {
  avatar: ['head'],
  face: ['head'],
  weapon: hand,
  tint: hand,
  finish: hand,
  charm: ['charm'],
  gear: torso,
  accessory: torso,
  skin: joints,
}
// Where the camera looks, how close it stands and how tall a choice hangs.
const views: Record<Part, { y: number; distance: number; size: number }> = {
  avatar: { y: 1.24, distance: 6.6, size: 0.98 },
  face: { y: 1.24, distance: 6.4, size: 0.86 },
  weapon: { y: 1.16, distance: 6.7, size: 1.25 },
  tint: { y: 1.16, distance: 6.1, size: 1.2 },
  finish: { y: 1.16, distance: 6.1, size: 1.2 },
  charm: { y: 1.12, distance: 6.1, size: 0.66 },
  gear: { y: 1.1, distance: 6.3, size: 1.05 },
  accessory: { y: 1.1, distance: 6.3, size: 1.05 },
  skin: { y: 1.02, distance: 7, size: 1.35 },
}
// Which way the fighter and the choices turn to show a part. A blade or a
// barrel is thin from the front.
export const facing = (part: Part) =>
  part === 'accessory' ? Math.PI : part !== 'charm' && WEAPON_PARTS.includes(part) ? -0.5 : 0
const VISOR = 5,
  NEON = 8
const KEY = 200 // stencil value of the traced part
const PINK = 0xff1b68

// Outfits share their vertices, so a cut only needs its own triangle list.
const cutouts = new WeakMap<BufferGeometry, Map<Part, BufferGeometry>>()
function cutout(source: BufferGeometry, part: Part, eyes = false) {
  let made = cutouts.get(source)
  if (!made) cutouts.set(source, (made = new Map()))
  let geometry = made.get(part)
  if (geometry && !eyes) return geometry
  const wanted = new Set(cuts[part].map((name) => joints.indexOf(name)))
  const { skinIndex, art } = source.attributes
  const all = source.index!
  const kept: number[] = []
  for (let i = 0; i < all.count; i += 3) {
    const v = all.getX(i)
    // A seam blends into its moving cuff, so either bone claims the triangle.
    if (!wanted.has(skinIndex.getX(v)) && !(skinIndex.getY(v) && wanted.has(skinIndex.getY(v)))) continue
    if (eyes && art.getX(v) !== VISOR && art.getX(v) !== NEON) continue
    kept.push(v, all.getX(i + 1), all.getX(i + 2))
  }
  geometry = new BufferGeometry()
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute)
  geometry.setIndex(kept)
  geometry.boundingSphere = source.boundingSphere
  if (!eyes) made.set(part, geometry)
  return geometry
}

const point = new Vector3()
function bounds(body: SkinnedMesh, low: Vector3, high: Vector3) {
  low.setScalar(Infinity)
  high.setScalar(-Infinity)
  const index = body.geometry.index!
  for (let i = 0; i < index.count; i++) {
    body.getVertexPosition(index.getX(i), point)
    low.min(point)
    high.max(point)
  }
}

export function splash(radius: number, seed: number) {
  const shape = new Shape()
  const spokes = 64
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2
    const spike = i % 5 === 0 ? 0.5 * Math.abs(Math.sin(i * seed)) : 0
    const r = radius * (0.8 + 0.09 * Math.sin(3 * a + seed) + 0.05 * Math.sin(7 * a) + spike)
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  return new ShapeGeometry(shape)
}
// Hangs where taking nothing is a choice.
function crossedOut() {
  const ring = new Shape().absarc(0, 0, 0.3, 0, Math.PI * 2)
  for (const s of [-1, 1]) {
    // Two half moons leave the slash between them.
    const [a, b] = [-0.12, Math.PI - 0.72].map((r) => r + (s < 0 ? Math.PI : 0) + 0.78)
    ring.holes.push(new Path().absarc(0, 0, 0.215, a, b))
  }
  return new ShapeGeometry(ring, 24)
}
export const flat = (color: number) =>
  new MeshBasicMaterial({ color, side: DoubleSide, toneMapped: false, depthWrite: false })

export type Trace = { stamp: SkinnedMesh | Mesh; line: Mesh }
// Trace a part with a loose pen line. Its own pixels stay clear of ink.
export function tracePart({ model, loose }: Hero, look: Look, part: Part): Trace {
  let stamp: SkinnedMesh | Mesh
  const blank = new MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false })
  if (part === 'accessory' && loose && look.accessory) {
    stamp = new Mesh(loose.geometry, blank)
    loose.add(stamp)
  } else {
    const skin = new SkinnedMesh(
      cutout(model.geometry, part === 'charm' && !look.charm ? 'weapon' : part, part === 'face'),
      blank,
    )
    skin.bind(model.skeleton, model.bindMatrix)
    skin.boundingSphere = model.boundingSphere
    model.parent!.add(skin)
    stamp = skin
  }
  stamp.frustumCulled = false
  const line = outline(stamp, KEY, true)
  stamp.renderOrder = 4
  line.renderOrder = 5
  return { stamp, line }
}
export function eraseTrace({ stamp, line }: Trace) {
  for (const mesh of [stamp, line]) {
    mesh.removeFromParent()
    ;(mesh.material as MeshBasicMaterial).dispose()
  }
}
// The part of a fighter under the pointer.
export function partAt(hit: Intersection, hero: Hero, look: Look, current: Part): Part {
  if (hit.object === hero.loose) return look.accessory ? 'accessory' : 'gear'
  const { skinIndex, art } = hero.model.geometry.attributes
  const joint = joints[skinIndex.getX(hit.face!.a)]
  if (joint === 'head') {
    const slot = art.getX(hit.face!.a)
    return slot === VISOR || slot === NEON ? 'face' : 'avatar'
  }
  if (joint === 'charm') return 'charm'
  // Tapping the weapon again moves on to its paint, then its finish.
  if (joint.startsWith('hand') || joint === 'lamp')
    return WEAPON_PARTS[(WEAPON_PARTS.indexOf(current) + 1) % WEAPON_PARTS.length]
  if (joint.startsWith('foot') || joint.startsWith('shin')) return 'skin'
  // Turn the fighter around to reach what hangs from the shoulders.
  return Math.cos(hero.root.rotation.y) < -0.2 ? 'accessory' : 'gear'
}

type Choice = { hero: Hero; holder: Group; index: number; at: number; scale: number }
export type Hit = { part: Part } | { choice: number }

// Everything that can be put on hangs in the air around the fighter.
export class Closet {
  readonly root = new Group()
  part: Part = 'weapon'
  hovered?: Hit
  private look!: Look
  private choices: Choice[] = []
  private current = 0
  private hero?: Hero
  private traces = new Map<Part, Trace>()
  private puddle = new Mesh(splash(1.02, 1.7), flat(0xffffff))
  private burst = new Mesh(splash(1.42, 2.3), flat(0xffffff))
  private drip = new Mesh(splash(0.5, 3.1), flat(0xffffff))
  private rim = new Mesh(this.puddle.geometry, flat(0x151319))
  private blank = new Mesh(crossedOut(), flat(0x151319))
  private ray = new Raycaster()
  private at = { y: 1.1, distance: 6.6 }
  private entered = 0

  constructor() {
    this.burst.position.set(0.08, 1.32, -1.5)
    this.drip.position.set(1.32, 0.42, -1.49)
    for (const mesh of [this.rim, this.puddle]) mesh.rotation.x = -Math.PI / 2
    this.rim.scale.setScalar(1.035)
    this.rim.position.y = 0.003
    this.puddle.position.y = 0.006
    this.burst.renderOrder = this.drip.renderOrder = -3
    this.rim.renderOrder = -2
    this.puddle.renderOrder = -1
    this.root.add(this.burst, this.drip, this.rim, this.puddle)
  }

  // Dress the scene for the worn look. `xp` decides which choices are inked.
  show(look: Look, part: Part, hero: Hero, xp: number) {
    const moved = part !== this.part || !this.choices.length
    this.part = part
    this.look = look
    this.current = worn(look, part)
    if (hero !== this.hero) {
      this.hero = hero
      this.clearTraces()
    }
    const { primary, secondary } = SKINS[look.skin]
    this.burst.material.color.setHex(primary)
    this.puddle.material.color.setHex(primary)
    this.drip.material.color.setHex(secondary)
    if (moved) this.fill(xp)
  }

  private fill(xp: number) {
    this.empty()
    this.entered = 0
    const { size } = views[this.part]
    const n = count(this.part)
    const low = new Vector3(),
      high = new Vector3()
    for (let index = 0; index < n; index++) {
      const hero = new Hero(wear(this.look, this.part, index))
      // Let the pose and any cloth settle, then keep it as a still.
      for (let i = 0; i < 12; i++) hero.animate(1 / 30, { menu: true })
      if (price(this.part, index) > xp) hero.sketch()
      if (this.part !== 'skin') hero.model.geometry = cutout(hero.model.geometry, this.part)
      if (hero.loose) hero.loose.visible = cuts[this.part].includes('chest')
      hero.root.updateMatrixWorld(true)
      const bare = !hero.model.geometry.index!.count
      if (bare) {
        low.set(-0.5, -0.5, 0)
        high.set(0.5, 0.5, 0)
      } else bounds(hero.model, low, high)
      hero.root.position.copy(low).add(high).multiplyScalar(-0.5)
      const holder = new Group()
      holder.add(hero.root)
      if (bare) holder.add(this.blank)
      this.root.add(holder)
      // A bare glove shouldn't hang as big as a sword.
      const scale = Math.min(
        this.part === 'charm' ? 2.2 : 1.3,
        size / Math.max(high.y - low.y, high.x - low.x),
      )
      const at = hang(index, this.current, n)
      this.choices.push({ hero, holder, index, at, scale })
    }
  }

  private trace(part: Part) {
    let made = this.traces.get(part)
    if (!made) this.traces.set(part, (made = tracePart(this.hero!, this.look, part)))
    return made
  }

  update(dt: number, camera: PerspectiveCamera, still: boolean) {
    this.entered += dt
    const ease = still ? 1 : 1 - Math.exp(-11 * dt)
    const view = views[this.part]
    const tall = camera.aspect < 0.88
    this.at.y += (view.y - this.at.y) * ease
    this.at.distance += (view.distance * (tall ? 1.32 : 1) - this.at.distance) * ease
    // A tall screen keeps its choices on a shelf below the boots.
    const drop = tall ? 0.42 : 0.2
    camera.position.set(0, this.at.y + 0.34 - drop, this.at.distance)
    camera.lookAt(0, this.at.y - drop, 0)
    camera.updateMatrixWorld()
    const halfHeight = Math.tan(MathUtils.degToRad(camera.fov / 2)) * this.at.distance
    const halfWidth = halfHeight * camera.aspect
    // A long weapon needs elbow room beside the one in hand.
    const reach = WEAPON_PARTS.includes(this.part) ? 1.24 : 1
    // Keep the neighbors near the fighter on a very wide screen.
    const first = tall ? 0.36 * halfWidth : Math.min(0.46 * halfWidth, 1.75) * reach
    const second = tall ? 0.8 * halfWidth : Math.min(0.81 * halfWidth, 3.05) * (reach > 1 ? 1.08 : 1)
    const n = this.choices.length
    for (const choice of this.choices) {
      const { holder, index } = choice
      const goal = hang(index, this.current, n)
      // The far side of the ring wraps around out of sight.
      if (Math.abs(goal - choice.at) > n / 2) choice.at = goal + Math.sign(goal)
      choice.at += (goal - choice.at) * ease
      const away = Math.abs(choice.at)
      const near = Math.min(1, away)
      const shown = near * MathUtils.clamp(2.6 - away, 0, 1)
      holder.visible = shown > 0.02
      if (!holder.visible) continue
      const side = Math.sign(choice.at)
      const x = away < 1 ? first * away : first + (second - first) * (away - 1)
      const pop = still ? 1 : 1 - Math.exp(-9 * Math.max(0, this.entered - 0.05 * Math.abs(goal)))
      const lit = this.hovered && 'choice' in this.hovered && this.hovered.choice === index
      const bob = still ? 0 : 0.025 * Math.sin(this.entered * 1.6 + index * 2.1)
      holder.position.set(side * x, (tall ? -0.62 : this.at.y + 0.02) + bob, tall ? 0.9 : -0.25 * away)
      const turn = facing(this.part) * (WEAPON_PARTS.includes(this.part) ? 1.7 : 1)
      holder.rotation.y = turn - side * 0.3 + (still ? 0 : 0.07 * Math.sin(this.entered + index))
      holder.scale.setScalar(
        choice.scale * shown * pop * (away > 1.5 ? 0.86 : 1) * (tall ? 0.72 : 1) * (lit ? 1.13 : 1),
      )
    }
    const over = this.hovered && 'part' in this.hovered ? this.hovered.part : undefined
    for (const part of new Set([this.part, over])) if (part && part !== 'skin') this.trace(part)
    for (const [part, { stamp, line }] of this.traces) {
      stamp.visible = line.visible = over ? part === over : part === this.part
      ;(line.material as MeshBasicMaterial).color.setHex(part === over ? PINK : 0xffffff)
    }
    const inked = over === 'skin' || (!over && this.part === 'skin')
    this.rim.material.color.setHex(over === 'skin' ? PINK : 0x151319)
    this.rim.scale.setScalar(inked ? 1.07 : 1.035)
  }

  // What the pointer is on, in normalized device coordinates.
  pick(x: number, y: number, camera: PerspectiveCamera): Hit | undefined {
    this.ray.setFromCamera(new Vector2(x, y), camera)
    // Choices are small, so their whole box is the target.
    let best: Hit | undefined,
      depth = Infinity
    for (const { holder, index } of this.choices) {
      if (!holder.visible || index === this.current) continue
      const radius = views[this.part].size * 0.5 * (camera.aspect < 0.88 ? 0.72 : 1)
      if (this.ray.ray.distanceToPoint(holder.position) > radius) continue
      const d = holder.position.distanceTo(camera.position)
      if (d < depth) {
        depth = d
        best = { choice: index }
      }
    }
    if (best) return best
    const { model, loose } = this.hero!
    const targets: Object3D[] = loose ? [model, loose, this.puddle] : [model, this.puddle]
    const hit = this.ray.intersectObjects(targets, false)[0]
    if (!hit) return
    return { part: hit.object === this.puddle ? 'skin' : partAt(hit, this.hero!, this.look, this.part) }
  }

  private clearTraces() {
    for (const made of this.traces.values()) eraseTrace(made)
    this.traces.clear()
  }
  private empty() {
    for (const { hero, holder } of this.choices) {
      hero.dispose()
      holder.removeFromParent()
    }
    this.choices = []
  }
  enter(scene: Scene) {
    if (!this.root.parent) scene.add(this.root)
  }
  leave() {
    this.root.removeFromParent()
    this.clearTraces()
    this.empty()
    this.hero = this.hovered = undefined
  }
}
