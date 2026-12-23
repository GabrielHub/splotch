// The Maker, the Maker's hands, and what rolls about Kingpin's alley. Each has
// a sculpt and a pose. Forward is +Z at rest.
import { Color, Quaternion, Vector3, type Material } from 'three'
import { Carving, fang, ink, iron, light, scale, shell, white } from './beasts'
import { Carved, type Cast, type Inks, type Rig } from './carved'
import * as alley from './creatures/alley'
import type { Pose } from './hero'
import type { Actor } from './model'
import { DOWN, DRAG, HOVER, PINNED, REACH, handIndex, stateOf } from './systems/bosses/maker'
import { BOWLED, dyeOf, dyes } from './systems/bosses/kingpin'
import { veiled } from './veil'

const sides = [-1, 1]
export type FigureKind = 'maker' | 'tidehand' | 'emberhand' | 'sparkhand' | 'roothand' | 'pin' | 'inkball'
const inks: Record<FigureKind, Inks> = {
  maker: [0xf4ecdd, 0x241d33, 0xffd23e],
  tidehand: [0x1fb4f0, 0x241d33, 0xa8f3ff],
  emberhand: [0xff5a2a, 0x241d33, 0xffd08a],
  sparkhand: [0xffd21f, 0x241d33, 0xfff7b0],
  roothand: [0x54c93a, 0x241d33, 0xd8ff9a],
  pin: [0xfff1d6, 0xff3148, 0xffffff],
  inkball: [0x3b3350, 0x1c1728, 0x8a7ca8],
}
export const isFigure = (kind: string): kind is FigureKind => kind in inks

// Whoever runs the press. A hood of wet black, a crown of type and a blank
// sheet for a face with one wide eye behind a loupe.
function maker(m: Carving) {
  m.joint('body', [0, 0.4, 0])
  m.gem(scale, 0, 0.35, -0.3, 1.5, 0.75, 0.7, 10)
  m.gem(ink, 0, 0.1, -0.2, 1.7, 0.6, 0.6, 10)
  for (const s of sides) {
    m.horn(scale, [s * 0.8, 0.7, -0.3, 0.5], [s * 1.5, 0.45, -0.25, 0.42], [s * 2.1, -0.3, -0.1, 0.3])
    for (let i = 0; i < 4; i++)
      m.blade(
        i % 2 ? scale : iron,
        [s * (0.3 + i * 0.3), 0.92 - i * 0.12, 0.1],
        [s * (0.62 + i * 0.32), 0.86 - i * 0.14, 0.16],
        [s * (0.7 + i * 0.34), 0.1 - i * 0.12, 0.32],
        [s * (0.34 + i * 0.3), 0.2 - i * 0.12, 0.34],
      )
  }
  m.joint('mask', [0, 1.15, 0])
  m.gem(scale, 0, 1.55, -0.2, 0.86, 0.92, 0.62, 12)
  m.gem(ink, 0, 1.5, 0.16, 0.72, 0.78, 0.34, 12)
  m.gem(shell, 0, 1.48, 0.32, 0.6, 0.68, 0.26, 12)
  for (let i = 0; i < 3; i++) {
    // Faint setting lines. The page was wiped, not clean.
    m.gem(9, -0.16 + i * 0.06, 1.02 + i * 0.07, 0.565, 0.2 - i * 0.03, 0.012, 0.02, 4)
  }
  m.gem(ink, 0, 1.56, 0.5, 0.35, 0.33, 0.12, 14)
  m.gem(white, 0, 1.56, 0.56, 0.29, 0.27, 0.09, 14)
  m.gem(iron, 0.4, 1.9, 0.5, 0.06, 0.2, 0.05, 6, -0.6)
  m.joint('jaw', [0, 1.56, 0.62])
  m.gem(light, 0, 1.56, 0.62, 0.19, 0.19, 0.07, 12)
  m.gem(ink, 0, 1.56, 0.68, 0.085, 0.12, 0.05, 8)
  m.joint('lid', [0, 1.84, 0.5])
  m.gem(scale, 0, 1.84, 0.56, 0.38, 0.12, 0.17, 8)
  m.joint('crown', [0, 2.2, -0.1])
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 3) * 1.15
    const x = 0.7 * Math.sin(a),
      z = 0.42 * Math.cos(a) - 0.2
    const h = 0.42 + 0.16 * ((i * 5) % 3)
    m.horn(iron, [x, 2.12, z, 0.13], [x * 1.12, 2.2 + h, z, 0.13])
    m.gem(light, x * 1.12, 2.22 + h, z, 0.115, 0.06, 0.115, 4, 0.78)
  }
}

// A left or right hand, gloved in one element, with a sleeve that runs back
// off the page. Palm down at rest, fingers toward the court.
function hand(m: Carving) {
  m.joint('body', [0, 0.18, -0.35])
  m.gem(shell, 0, 0.24, -0.02, 0.58, 0.22, 0.56, 10)
  m.gem(ink, 0, 0.08, 0, 0.52, 0.12, 0.5, 10)
  // The rune printed on the back of the glove.
  m.gem(ink, 0, 0.44, -0.04, 0.27, 0.05, 0.27, 8)
  m.gem(light, 0, 0.48, -0.04, 0.2, 0.05, 0.2, 8)
  for (const s of sides) m.gem(scale, s * 0.36, 0.36, 0.3, 0.13, 0.1, 0.14, 6)
  m.gem(iron, 0, 0.26, -0.56, 0.46, 0.3, 0.14, 10)
  m.gem(light, 0, 0.26, -0.68, 0.41, 0.27, 0.06, 10)
  for (let i = 0; i < 4; i++) {
    const x = -0.42 + i * 0.28,
      z = 0.42 - 0.07 * Math.abs(i - 1.4),
      l = [0.5, 0.62, 0.64, 0.52][i]
    m.joint('finger' + i, [x, 0.22, z])
    m.horn(
      shell,
      [x, 0.22, z - 0.05, 0.13],
      [x * 1.12, 0.3, z + l * 0.55, 0.125],
      [x * 1.16, 0.26, z + l, 0.115],
    )
    m.joint('tip' + i, [x * 1.16, 0.26, z + l])
    m.horn(
      shell,
      [x * 1.16, 0.26, z + l - 0.03, 0.12],
      [x * 1.2, 0.2, z + l * 1.5, 0.11],
      [x * 1.22, 0.1, z + l * 1.85, 0.075],
    )
    m.horn(fang, [x * 1.21, 0.18, z + l * 1.66, 0.07], [x * 1.24, 0.04, z + l * 2.15, 0])
  }
  m.joint('thumb', [0.48, 0.2, -0.12])
  m.horn(
    shell,
    [0.44, 0.2, -0.14, 0.16],
    [0.86, 0.26, 0.1, 0.14],
    [1.02, 0.18, 0.44, 0.11],
    [1.02, 0.06, 0.62, 0.05],
  )
  // The arm is one unit long and carved at the origin, so stretching it to
  // the rim in the pose never moves the end that meets the wrist.
  m.joint('arm', [0, 0, 0])
  m.horn(scale, [0, 0, 0, 0.2], [0.04, 0.12, 0, 0.24], [-0.04, 0.5, 0, 0.28], [0, 1, 0, 0.36])
  for (let i = 0; i < 5; i++)
    m.lathe(
      iron,
      [
        [0.1 + i * 0.17, 0.24 + i * 0.02],
        [0.115 + i * 0.17, 0.28 + i * 0.02],
        [0.14 + i * 0.17, 0.25 + i * 0.02],
      ],
      8,
    )
}

// A pufferfish. Every part hangs off the skin of one ball, so that filling
// the ball carries its face and fins out with it. See `puffer`.

type Mould = (m: Carving) => Cast | void
const moulds: Record<FigureKind, Mould> = {
  maker,
  tidehand: hand,
  emberhand: hand,
  sparkhand: hand,
  roothand: hand,
  pin: alley.pin,
  inkball: alley.inkball,
}
// The four hands share one carving, as the four notes do, and differ only in ink.
const carvings = new Map<Mould, Cast>()
function art(kind: FigureKind) {
  const mould = moulds[kind]
  let model = carvings.get(mould)
  if (!model) {
    const m = new Carving()
    carvings.set(mould, (model = mould(m) ?? m.finish()))
  }
  return model
}

const HOT = new Color()
const turn = new Quaternion(),
  spindle = new Vector3()
const TILT = new Quaternion()
const wrist = new Vector3(),
  shoulder = new Vector3()

export class Figure extends Carved {
  readonly kind: FigureKind
  private gauge = 0
  private grip = 0
  private squash = 0
  private readonly spin = new Quaternion()
  // A part of a bigger creature, drawn as one with it.
  get limb() {
    return handIndex(this.kind) >= 0
  }
  constructor(kind: FigureKind) {
    super(inks[kind], art(kind))
    this.kind = kind
    if (handIndex(kind) >= 0) veiled(this.art.material)
    this.animate(0)
  }
  standOut() {
    super.standOut()
    if (handIndex(this.kind) >= 0) veiled(this.contour!.material as Material)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig, owner?: Actor) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock,
      fx = this.art.effects
    this.gauge += ((pose.gauge ?? 0) - this.gauge) * (1 - Math.exp(-9 * dt))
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
        this.face(t, pose, actor, rig)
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
  private face(t: number, pose: Pose, actor?: Actor, rig?: Rig) {
    const m = actor?.maker
    const lean = !rig && m?.lean ? 1 : 0
    const { mask, jaw, lid, crown } = this.bone
    this.squash += (lean - this.squash) * 0.06
    const nod = 0.03 * Math.sin(t * 1.3)
    // Leaning in, it lifts its face to the light, and to the camera above.
    this.skin.rotation.x = 0.26 - this.squash * 0.7
    for (const b of [mask, crown]) b.rotation.x = nod
    // The eye tracks slowly along the court and widens when it is hurt.
    const look = 0.11 * Math.sin(t * 0.7)
    jaw.position.x += rig ? 0.17 * rig.look : look
    jaw.position.y -= 0.05
    jaw.scale.setScalar(
      1 - 0.3 * lean + 0.1 * Math.sin(t * 2) + (pose.hit ?? 0) * 0.3 + (rig?.roar ?? 0) * 0.3,
    )
    const blink = Math.max(0, Math.sin(t * 0.9) - 0.985) * 60
    const shut = rig?.shut ?? 0
    // Closed, the lid covers the whole eye.
    lid.scale.y = 1 + 2.1 * shut
    lid.position.y -= Math.min(0.42, 0.3 * blink + 0.3 * shut) - lean * 0.12
    crown.position.y += 0.04 * Math.sin(t * 2.4)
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
    for (let j = 0; j < 4; j++) {
      const wave =
        state === 0 ? 0.13 * Math.sin(t * 2.4 - j * 0.7 + i) : fight * 0.2 * Math.sin(t * 13 + j * 1.9)
      const curl = this.grip * 1.15 + wave
      const finger = this.bone['finger' + j],
        tip = this.bone['tip' + j]
      finger.rotation.set(curl, (j - 1.5) * spread, 0)
      // The tip rides the end of its finger. The skeleton is flat.
      const p = this.pivots['tip' + j],
        q = this.pivots['finger' + j]
      tip.position
        .set(p[0] - q[0], p[1] - q[1], p[2] - q[2])
        .applyQuaternion(finger.quaternion)
        .add(finger.position)
      tip.rotation.set(curl * 2.1, (j - 1.5) * spread, 0)
    }
    const thumb = this.bone.thumb
    thumb.rotation.y = -this.grip * 0.7 + spread
    // Dragging, it stands on its edge and leads with the palm.
    const edge = state === REACH || state === DRAG ? 1 : 0
    const way = actor && actor.x > 0 ? 1 : -1
    this.skin.rotation.z += (edge * way * (state === DRAG ? 0.35 : 0.8) - this.skin.rotation.z) * 0.2
    this.skin.rotation.x += ((state === HOVER ? -0.28 : 0) - this.skin.rotation.x) * 0.15
    this.skin.position.y = fight * 0.05 * Math.abs(Math.sin(t * 17))
    // The sleeve runs back over the north rim to a shoulder off the page.
    // On stage it comes up from below the edge, where the rest of it hangs.
    const root = this.root
    const s = root.scale.x || 1
    const hung = rig ? 1 - rig.court : 0
    const mix = (a: number, b: number) => a + (b - a) * hung
    wrist.set(0, 0.26, -0.7)
    shoulder.set(
      (mix(actor ? (i - 1.5) * 3.4 : 0, root.position.x * 0.75) - root.position.x) / s,
      (mix(4, -9) - root.position.y) / s,
      (mix(-25, -19) - root.position.z) / s,
    )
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
