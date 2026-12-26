// The Maker, the Maker's hands, and what rolls about Kingpin's alley. Each has
// a sculpt and a pose. Forward is +Z at rest.
import { Color, Euler, Quaternion, Vector3, type NodeMaterial } from 'three/webgpu'
import { light, shell } from './beasts'
import { Carved, type Cast, type Inks, type Rig } from './carved'
import * as alley from './creatures/alley'
import { hand, maker, SOLES } from './creatures/maker'
import type { Pose } from './hero'
import type { Actor } from './model'
import {
  DOWN,
  DRAG,
  HOVER,
  IN_PERSON,
  PINNED,
  REACH,
  handIndex,
  stateOf,
  taken,
} from './systems/bosses/maker'
import { BOWLED, dyeOf, dyes } from './systems/bosses/kingpin'
import { CLOTH, CLOTH2, CORE2, GLOW, Sculpt } from './sculpt'
import { ON_EDGE } from './systems/upright'
import { veil } from './veil'

const sides = [-1, 1]
export type FigureKind =
  | 'maker'
  | 'tidehand'
  | 'emberhand'
  | 'sparkhand'
  | 'roothand'
  | 'barehand'
  | 'pin'
  | 'inkball'
// The Maker's eyeshade and apron.
const SHADE = 0x3fae4a,
  APRON = 0xfff1dc
const inks: Record<FigureKind, Inks> = {
  maker: [0xf4ecdd, 0x241d33, 0xffd23e, SHADE, APRON, 0xffd23e],
  tidehand: [0x1fb4f0, 0x241d33, 0xa8f3ff],
  emberhand: [0xff5a2a, 0x241d33, 0xffd08a],
  sparkhand: [0xffd21f, 0x241d33, 0xfff7b0],
  roothand: [0x54c93a, 0x241d33, 0xd8ff9a],
  // Without a glove, for the work it does itself.
  barehand: [0xf4ecdd, 0x241d33, 0xffd23e],
  pin: [0xfff1d6, 0xff3148, 0xffffff],
  inkball: [0x3b3350, 0x1c1728, 0x8a7ca8],
}
export const isFigure = (kind: string): kind is FigureKind => kind in inks

const cut = (carve: (m: Sculpt) => void) => () => {
  const m = new Sculpt()
  carve(m)
  return m.finish()
}
const moulds: Record<FigureKind, () => Cast> = {
  maker: cut(maker),
  tidehand: cut(hand('tide')),
  emberhand: cut(hand('ember')),
  sparkhand: cut(hand('spark')),
  roothand: cut(hand('root')),
  barehand: cut(hand()),
  pin: alley.pin,
  inkball: alley.inkball,
}
const casts: { [K in FigureKind]?: Cast } = {}
const art = (kind: FigureKind) => (casts[kind] ??= moulds[kind]())

const HOT = new Color()
const turn = new Quaternion(),
  spindle = new Vector3()
const TILT = new Quaternion(),
  LOOK = new Quaternion()
const wrist = new Vector3(),
  shoulder = new Vector3()

export class Figure extends Carved {
  readonly kind: FigureKind
  private grip = 0
  private readonly head = new Euler()
  private apart = 3.4
  private squash = 0
  private readonly spin = new Quaternion()
  // A part of a bigger creature, drawn as one with it.
  get limb() {
    return handIndex(this.kind) >= 0
  }
  constructor(kind: FigureKind) {
    super(inks[kind], art(kind))
    this.kind = kind
    if (handIndex(kind) >= 0) this.art.material.maskNode = veil()
    this.animate(0)
  }
  standOut() {
    super.standOut()
    if (handIndex(this.kind) >= 0) (this.contour!.material as NodeMaterial).maskNode = veil()
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig, owner?: Actor) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock,
      fx = this.art.effects
    for (const key in this.bone) {
      const b = this.bone[key]
      b.position.fromArray(this.pivots[key])
      b.rotation.set(0, 0, 0)
      b.scale.setScalar(1)
    }
    const lamp = fx.palette.value[light]
    lamp.set(inks[this.kind][2])
    switch (this.kind) {
      case 'maker':
        this.face(dt, t, pose, actor, rig)
        break
      case 'pin':
        this.skittle(t, pose, actor)
        break
      case 'inkball':
        this.tumble(dt, pose, actor)
        break
      default:
        this.glove(dt, t, pose, actor, rig, owner)
    }
    lamp.multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    this.sink(fall)
  }
  // Out on the page it is as blank as the page, and every element it takes in
  // stays on it: water in the coat, fire in the apron, Spark in the eyes and
  // Growth in the eyeshade.
  private fillIn(m: NonNullable<Actor['maker']>, t: number, full: boolean) {
    const { palette, power, pigment } = this.art.effects
    const slots = [CLOTH, CLOTH2, GLOW, CORE2]
    const colors = [0x1fa4ec, 0xff4a2a, 0xffd21f, 0x57c93d]
    const paper = [0xc9c4c6, 0xf7f4ee, 0x8d8892, 0xe4e0da]
    for (let i = 0; i < 4; i++) {
      const k = full ? 1 : taken(m, i)
      palette.value[slots[i]].set(paper[i]).lerp(HOT.set(colors[i]), k >= 0.99 ? 1 : k * 0.55)
    }
    power.value = m.stamp ? 0.2 + 0.12 * Math.sin(t * 22) : 0
    pigment.value.set(0xffffff)
  }
  private face(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const m = actor?.maker
    const here = m?.act === IN_PERSON
    // Looking over the top of the page, all of it below the chest is behind the page.
    const over = !rig && m?.act === ON_EDGE
    // The blow that fills it ends the fight, and a room may not send that last color.
    if (here) this.fillIn(m, t, !!rig)
    const lean = !rig && m?.lean ? 1 : 0
    const { body, coat, mask, jaw, glare, hurt, wink, lid, crown } = this.bone
    this.squash += (lean - this.squash) * (1 - Math.exp(-4 * dt))
    // Both arms go up, stay there, and come down on somebody.
    const stamp = rig ? rig.sing : m?.stamp ? Math.min(1, (1.3 - m.stamp) / 0.4) : 0
    this.grip += (stamp - this.grip) * (1 - Math.exp(-(stamp ? 9 : 24) * dt))
    const up = this.grip
    const pace = here ? (pose.speed ?? 0) : 0
    const step = t * 5.2
    const stride = Math.min(1, pace)
    // On the page it stands in its boots. Behind the edge they are not there.
    const size = here ? 0.62 : over ? 0.78 : 1
    this.skin.scale.setScalar(size)
    this.skin.position.y = here ? size * (SOLES + 0.07 * stride * Math.abs(Math.sin(step)) + 0.12 * up) : 0
    // Leaning in, it lifts its face to the light, and to the camera above.
    this.skin.rotation.x = here ? 0.1 * stride - 0.12 * up : 0.26 - (over ? 0 : this.squash * 0.7)
    this.skin.rotation.z = here ? 0.05 * stride * Math.sin(step) : 0
    const breath = 0.012 * Math.sin(t * 1.7)
    body.scale.set(1 + breath, 1 + breath * 2, 1 + breath)
    coat.rotation.x = -0.06 * stride
    coat.scale.setScalar(over ? 0.001 : 1)
    for (const s of sides) {
      const boot = this.bone['boot' + s],
        arm = this.bone['arm' + s],
        string = this.bone['string' + s]
      string.scale.setScalar(over ? 0.001 : 1)
      const swing = Math.sin(step + (s > 0 ? 0 : Math.PI))
      boot.scale.setScalar(here ? 1 : 0.001)
      arm.scale.setScalar(here ? 1 : 0.001)
      boot.position.y += 0.26 * stride * Math.max(0, swing)
      boot.position.z += 0.4 * stride * Math.cos(step + (s > 0 ? 0 : Math.PI))
      boot.rotation.x = -0.35 * stride * Math.max(0, swing)
      arm.rotation.x = (1 - up) * (0.5 * stride * swing - 0.08) - 2.7 * up
      arm.rotation.z = s * (0.06 + 0.04 * Math.sin(t * 1.7) + 0.2 * up)
      string.rotation.set(
        0.14 * Math.sin(t * 2.3 + s) + 0.5 * stride,
        0,
        s * (0.1 * Math.sin(t * 1.9) + 0.25 * up),
      )
    }
    // The head turns to follow what it is looking at, and tips when it is hit.
    const hit = pose.hit ?? 0
    const look = rig ? rig.look : 0.55 * Math.sin(t * 0.7)
    const head = this.head.set(
      -0.5 + 0.85 * (rig?.bow ?? 0) + 0.04 * Math.sin(t * 1.3) - 0.12 * up - 0.12 * hit,
      look * 0.42,
      0.08 * look,
    )
    const turned = LOOK.setFromEuler(head)
    const neck = this.pivots.mask
    for (const [name, b] of [
      ['mask', mask],
      ['jaw', jaw],
      ['glare', glare],
      ['hurt', hurt],
      ['wink', wink],
      ['lid', lid],
      ['crown', crown],
    ] as const) {
      const p = this.pivots[name]
      b.position
        .set(p[0] - neck[0], p[1] - neck[1], p[2] - neck[2])
        .applyQuaternion(turned)
        .add(mask.position)
      b.quaternion.copy(turned)
    }
    // Whichever shape is lit says what it is doing: a round eye at work, a
    // narrow one about to strike, a cross when it is hurt.
    const shut = rig?.shut ?? 0
    const struck = hit > 0.35 ? 1 : 0
    const cross = !struck && ((up > 0.2 && !rig) || (!rig && !!m && !lean && !here)) ? 1 : 0
    const blink = Math.max(0, Math.sin(t * 0.9) - 0.985) * 60
    const open = Math.max(0.05, 1 - Math.min(1, blink) - shut)
    const wide = 1 + 0.06 * Math.sin(t * 2) + (rig?.roar ?? 0) * 0.35 + 0.15 * lean
    const eye = (b: typeof jaw, on: number) => b.scale.set(on * wide || 0.001, on * wide * open || 0.001, 1)
    eye(jaw, 1 - Math.max(struck, cross))
    eye(glare, cross)
    eye(hurt, struck)
    wink.scale.set(1, open * (1 + 1.2 * lean), 1)
    // Shut, the eyeshade comes right down.
    lid.rotateX(0.7 * shut + 0.3 * up - 0.2 * this.squash)
  }
  private glove(dt: number, t: number, pose: Pose, actor?: Actor, rig?: Rig, owner?: Actor) {
    const i = actor ? handIndex(actor.kind) : 1
    const state = owner?.maker && !rig ? stateOf(owner as never, i) : 0
    const fill = actor?.prop?.fill ?? 0
    // Curled while it waits, spread wide over its mark, flat once it lands.
    const goal = rig ? rig.grip * 0.55 : [0.62, 0.12, 0, 0.3, 0.05, 0.42][state]
    this.grip += (goal - this.grip) * (1 - Math.exp(-(state === DOWN ? 26 : 7) * dt))
    const fight = state === PINNED ? 1 : 0
    const spread = state === HOVER || state === DOWN ? 0.16 : state === REACH || state === DRAG ? 0.02 : 0.07
    for (let j = 0; j < 3; j++) {
      const wave =
        state === 0 ? 0.13 * Math.sin(t * 2.4 - j * 0.7 + i) : fight * 0.2 * Math.sin(t * 13 + j * 1.9)
      const curl = this.grip * 1.15 + wave
      const finger = this.bone['finger' + j],
        tip = this.bone['tip' + j]
      finger.rotation.set(curl, (j - 1) * spread, 0)
      // The tip rides the end of its finger. The skeleton is flat.
      const p = this.pivots['tip' + j],
        q = this.pivots['finger' + j]
      tip.position
        .set(p[0] - q[0], p[1] - q[1], p[2] - q[2])
        .applyQuaternion(finger.quaternion)
        .add(finger.position)
      tip.rotation.set(curl * 2.1, (j - 1) * spread, 0)
    }
    const thumb = this.bone.thumb
    thumb.rotation.y = -this.grip * 0.7 + spread
    // Dragging, it stands on its edge and leads with the palm.
    const edge = state === REACH || state === DRAG ? 1 : 0
    const way = actor && actor.x > 0 ? 1 : -1
    this.skin.rotation.z += (edge * way * (state === DRAG ? 0.35 : 0.8) - this.skin.rotation.z) * 0.2
    this.skin.rotation.x += ((state === HOVER ? -0.28 : 0) - this.skin.rotation.x) * 0.15
    this.skin.position.y = fight * 0.05 * Math.abs(Math.sin(t * 17))
    // The sleeve runs back over the north rim to a shoulder off the page. Once
    // the Maker comes forward the sleeves keep clear of its face.
    const maker = owner?.maker
    const wide = maker && !rig && (maker.lean > 0 || maker.act > 0) ? 11 : 3.4
    this.apart += (wide - this.apart) * (1 - Math.exp(-3 * dt))
    // On stage it comes up from below the edge, where the rest of it hangs.
    const root = this.root
    const s = root.scale.x || 1
    const hung = rig ? 1 - rig.court : 0
    const mix = (a: number, b: number) => a + (b - a) * hung
    wrist.set(0, 0.25, -0.72)
    shoulder
      .set(
        mix(actor ? (i - 1.5) * this.apart : 0, root.position.x * 0.75) - root.position.x,
        mix(4, -9) - root.position.y,
        mix(-25, -19) - root.position.z,
      )
      .applyQuaternion(TILT.copy(root.quaternion).invert())
      .divideScalar(s)
    if (!actor) shoulder.set(0, 0.8, -3)
    // The arm hangs from the hand's own tilt, so undo it. Otherwise a hand
    // on its edge rolls the far end of the sleeve through the floor.
    else shoulder.sub(this.skin.position).applyQuaternion(TILT.copy(this.skin.quaternion).invert())
    this.aim(this.bone.arm, wrist, shoulder)
    const fx = this.art.effects
    fx.power.value = state === PINNED ? 0.12 : fill * 0.35
    fx.pigment.value.set(0xffffff)
    fx.palette.value[shell].set(inks[this.kind][0])
    if (fight) fx.palette.value[shell].lerp(HOT.set(0x6f6680), 0.62)
  }
  private skittle(t: number, pose: Pose, actor?: Actor) {
    const fall = actor?.prop?.fill ?? 0
    const { body } = this.bone
    // Down in the first half of its slide, then it lies there and thins out.
    const over = Math.min(1, fall * 4)
    body.rotation.x = 1.5 * over * over * (3 - 2 * over)
    body.rotation.y = fall * 1.8
    body.position.y += 0.4 * over
    body.rotation.z = (pose.hit ?? 0) * 0.13 * Math.sin(t * 28)
    body.scale.setScalar(1 - Math.max(0, fall - 0.85) * 6)
  }
  // Rolled by the ground it covers. The spin is only a look, so each client
  // turns its own from the velocity it was sent.
  private tumble(dt: number, pose: Pose, actor?: Actor) {
    const { body } = this.bone
    const speed = pose.speed ?? 0
    if (actor && speed > 0.02) {
      spindle.set(actor.vz / speed, 0, -actor.vx / speed)
      this.spin.premultiply(turn.setFromAxisAngle(spindle, (speed * dt) / (0.53 * actor.scale)))
      this.spin.normalize()
    }
    body.quaternion.copy(this.spin)
    const fx = this.art.effects
    const code = actor?.prop ? dyeOf(actor as never) : 0
    // Fire's red is close to the red of a warning. So an element only colors
    // the stripe of a black ball, and the one to watch turns red all over.
    const bowled = code === BOWLED
    this.clean(0)
    fx.palette.value[light].set(bowled ? '#fff6e4' : dyes[code])
    fx.palette.value[shell].set(bowled ? dyes[code] : inks.inkball[0])
    fx.power.value = bowled ? 0.18 : 0
    fx.pigment.value.set(0xff124e)
  }
}
