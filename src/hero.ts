import {
  Bone,
  Color,
  type BufferGeometry,
  Group,
  Quaternion,
  SkinnedMesh,
  Vector3,
  GreaterDepth,
  type Material,
  type Mesh,
} from 'three'
import { mod } from 'three/tsl'
import {
  bind,
  creatures,
  hinges,
  joints,
  rivals,
  seams,
  fighterArt,
  shapeOf,
  cutOf,
  type Cut,
  clothName,
  equipmentTips,
  heldBy,
  palm,
  type Hinge,
  type Joint,
  type Kit,
} from './fighterArt.ts'
import { mounts } from './arsenal.ts'
import { poseArms } from './arms.ts'
import { bend, plant } from './limbs.ts'
import { Clearance } from './emotes/clear.ts'
import { Performer, type Room } from './emotes/performer.ts'
import { duration, type Hit, type Move } from './emotes/pose.ts'
import { Lunge, type Prey } from './reach.ts'
import { Recoil } from './recoil.ts'
import { Tumble } from './tumble.ts'
import { Visor } from './visor.ts'
import { shockPrint } from './shockPrint.ts'
import { Cloth } from './cloth.ts'
import { Bristles, Crest } from './crest.ts'
import { Dangle } from './dangle.ts'
import { stepFor } from './detail.ts'
import { markSilhouette, outline, outlineKey, shell } from './outline.ts'
import { LOCAL_INK } from './layers.ts'
import { temper } from './creatures/temper.ts'
import { Wild } from './creatures/wild.ts'
import { penWeight } from './resolution.ts'
import { onScreen } from './shade.ts'
import type { InkMaterial } from './inkMaterial.ts'
import { PlainBasic } from './stock.ts'
import { plantedSide } from './footfalls.ts'
import type { Field } from './model.ts'
import { CHARMS, type Hold } from './wardrobe.ts'
import { Frame } from './rig.ts'

export { ACCESSORIES, AVATARS, GEAR, FACES, SKINS } from './wardrobe.ts'
export {
  eyeGlyphs,
  hasHeroRoster,
  loadHero,
  loadHeroCore,
  loadHeroRoster,
  needsHeroRoster,
  type HeroLook,
} from './fighterArt.ts'
export type Pose = {
  speed?: number
  vx?: number
  vz?: number
  ground?: (x: number, z: number) => number
  charge?: number
  pouring?: boolean
  tint?: number
  hit?: number
  heat?: number
  slow?: number
  fields?: readonly Field[]
  dash?: number
  compression?: number
  menu?: boolean
  mood?: Mood
  // Beats a second, for a dance to follow the soundtrack.
  tempo?: number
  // Which beat the soundtrack is on, so a dance can land with it.
  pulse?: number
  // A replicated 0..1 meter the model shows: a pod's ripeness.
  gauge?: number
  // The match clock, for a gait the rules keep time with.
  time?: number
  // Whoever this fighter is hitting, for the swing to bend towards.
  prey?: Prey
}
export type Mood = 'win' | 'lose'
// Glow-slot colours a meter runs between. A pod's tip pales as it ripens.
const meters: Record<string, readonly [number, number]> = {
  pod: [0xff8fc8, 0xfff0f8],
}
const lamp = new Color()
// A dim, striped print shows the local fighter, and teammates in Horde,
// behind tall scenery and big bosses.
function throughCover(color: number) {
  const material = new PlainBasic({ color, depthFunc: GreaterDepth, depthWrite: false })
  material.maskNode = mod(onScreen.x.add(onScreen.y).div(penWeight), 5).lessThanEqual(2)
  return material
}
const behind = { local: throughCover(0xffe300), team: throughCover(0xf4ecdd) }
const parents: Partial<Record<Joint, Joint>> = {
  ...seams,
  ribs: 'chest',
  head: 'ribs',
  crest: 'head',
  eyes: 'head',
  wince: 'head',
  out: 'head',
  glad: 'head',
  armL: 'ribs',
  armR: 'ribs',
  handL: 'armL',
  handR: 'armR',
  shinL: 'thighL',
  shinR: 'thighR',
  footL: 'shinL',
  footR: 'shinR',
  fistL: 'handL',
  fistR: 'handR',
  prop: 'fistR',
  tuft: 'prop',
  tail: 'ribs',
  charm: 'prop',
  lamp: 'prop',
}
const holds: Record<string, Hold> = { warrior: 'blade', ranger: 'level' }
// The shortest a leg folds, from the hip to the ankle.
const TUCK = 182 / 375
const axisY = new Vector3(0, 1, 0)
const turn = new Quaternion(),
  slope = new Quaternion(),
  offset = new Vector3(),
  goal = new Vector3(),
  pole = new Vector3()

export class Hero {
  readonly root = new Group()
  private readonly rig = {} as Record<Joint, Bone>
  private readonly body: SkinnedMesh
  // Every triangle of it. The body may be wearing a thinned one.
  private readonly geometry: BufferGeometry
  private cut?: Cut
  private step = -1
  // What a ray meets. The mesh without rolled edges has a third of the faces.
  get solid() {
    const { body, geometry } = this
    const { effects } = body.material as InkMaterial
    return {
      mesh: body,
      colors: effects.palette.value as Color[],
      shape: this.cut?.rough ?? shapeOf(geometry),
    }
  }
  private readonly effects: ReturnType<typeof fighterArt>['effects']
  private readonly role: string
  private readonly kind: string
  private readonly foe: boolean
  private readonly cloth?: Cloth
  private fallGround?: Pose['ground']
  private clock = 0
  private stride = 0
  private moving = 0
  private forward = 0
  private beside = 0
  private lunge = 0
  private flinch = 0
  private coil = 0
  private gradeX = 0
  private gradeZ = 0
  private elapsed = 1
  // How much of the stroke is left to see, and whether a dodge has cut it short.
  private stroke = 1
  private broken = false
  private dodged = 0
  private ripe = 0
  private heavy = false
  private tumble?: Tumble
  private bones?: ReturnType<typeof shockPrint>
  private shockLeft = 0
  private contours: Mesh[] = []
  // Its print through cover.
  private behind?: Mesh
  private readonly hold: Hold
  private readonly held?: string
  private readonly swings: Dangle[] = []
  private performer?: Performer
  private wild?: Wild
  private readonly clearance?: Clearance
  private readonly crest?: Crest
  private readonly tuft?: Bristles
  private readonly visor?: Visor
  private readonly recoil = new Recoil(this.rig)
  private readonly warp = new Lunge()
  // The part of the weapon that lands, or the bare fist, from the elbow.
  private readonly edge = new Vector3()
  // A move puts something down hard: a boot, a body or a weapon.
  onHit?: (hit: Hit) => void

  constructor({
    role,
    skin,
    kind = 'player',
    face = 0,
    avatar = 0,
    gear = 0,
    accessory = 0,
    ...kit
  }: {
    role: string
    skin: number
    kind?: string
    face?: number
    avatar?: number
    gear?: number
    accessory?: number
  } & Kit) {
    this.foe = kind !== 'player'
    const print = kind
    // A Misprint wears its original's outfit, cloth, weapon and stance.
    if (kind === 'misprint') kind = 'player'
    this.kind = kind
    this.role = kind === 'player' ? role : (rivals[kind]?.pose ?? 'fighter')
    const { geometry, material, effects } = fighterArt(role, skin, print, face, avatar, gear, accessory, kit)
    if (kind === 'player') {
      const { name, hold } = heldBy(role, kit.weapon)
      this.held = name
      this.hold = hold
    } else {
      this.held = this.role === 'warrior' ? 'Brushblade' : this.role === 'ranger' ? 'Paint rail' : undefined
      this.hold = holds[this.role] ?? 'open'
    }
    this.effects = effects
    this.geometry = geometry
    this.edge.copy(palm.handR).divideScalar(375)
    const tip = this.hold === 'blade' && this.held && equipmentTips.get(this.held)
    if (tip) this.edge.lerp(tip, 0.7)
    this.body = new SkinnedMesh(geometry, material)
    // Sorting only needs a centre. Three would otherwise pose every vertex on
    // a fighter's first frame to find a bound.
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    this.body.boundingSphere = geometry.boundingSphere!.clone()
    this.body.frustumCulled = false
    // A pointer finds the shape. It has no use for the rims.
    const shape = shapeOf(geometry)
    this.body.raycast = (ray, hits) => {
      const worn = this.body.geometry
      this.body.geometry = shape
      SkinnedMesh.prototype.raycast.call(this.body, ray, hits)
      this.body.geometry = worn
    }
    this.body.onBeforeShadow = () => this.roughly(true)
    this.body.onAfterShadow = () => this.roughly(false)
    this.body.renderOrder = 2
    this.body.castShadow = this.body.receiveShadow = true
    this.root.add(this.body)
    const pivots = creatures[kind] ?? bind
    const pivot = (name: Joint) => pivots[name in hinges ? hinges[name as Hinge].of : name]
    for (const name of joints) {
      this.rig[name] = new Bone()
      this.rig[name].name = name
    }
    for (const name of joints) {
      const joint = this.rig[name]
      const parent = parents[name]
      joint.position.fromArray(pivot(name))
      if (parent) joint.position.sub(offset.fromArray(pivot(parent)))
      joint.position.multiplyScalar(1 / 375)
      ;(parent ? this.rig[parent] : this.body).add(joint)
    }
    this.body.bind(new Frame(joints.map((name) => this.rig[name])))
    if (kind === 'player' && this.held) {
      const { charm, lamp } = mounts[this.held]
      if (lamp) this.swings.push(new Dangle(this.rig.lamp, lamp, 0.3))
      if (kit.charm && CHARMS[kit.charm]) this.swings.push(new Dangle(this.rig.charm, charm, 0.2))
    }
    if (kind === 'player') this.crest = new Crest(this.rig)
    if (this.held === 'Brush staff') this.tuft = new Bristles(this.rig)
    if (!(kind in creatures)) {
      this.visor = new Visor(this.rig, kind !== 'player', effects.eyes)
      this.clearance = new Clearance(this.rig, this.body, geometry)
      this.cloth = new Cloth(
        kind === 'player' ? clothName(gear, accessory) : kind in rivals ? rivals[kind].hem : 'Jacket',
        effects,
        kind === 'player' ? 4 : 2,
      )
      if (this.cloth.mesh) this.rig[this.cloth.anchor].add(this.cloth.mesh)
    }
    this.animate(0, {})
  }

  animate(
    dt: number,
    {
      vx,
      vz,
      ground,
      speed = Math.hypot(vx ?? 0, vz ?? 0),
      charge = 0,
      pouring = false,
      tint = 0xffffff,
      hit = 0,
      heat = 0,
      slow = 0,
      fields,
      dash: dodge = 0,
      compression = 0,
      menu = false,
      mood,
      tempo = 1.8,
      pulse,
      gauge = 0,
      prey,
    }: Pose = {},
  ) {
    dt = Math.min(0.1, dt)
    const fx = this.effects
    const meter = meters[this.kind]
    fx.hitFlash.value = hit
    this.shockLeft = Math.max(0, this.shockLeft - dt)
    fx.shock.value = Math.min(1, this.shockLeft * 9)
    if (this.bones) {
      this.bones.visible = this.shockLeft > 0
      this.bones.material.uniforms.strength.value = fx.shock.value
    }
    fx.scorch.value = Math.max(heat, fx.scorch.value - dt * 1.15)
    fx.heat.value = this.tumble
      ? Math.max(0, fx.heat.value - dt * 2)
      : heat * (0.84 + 0.16 * Math.sin(this.clock * 16))
    fx.wet.value = Math.min(1, slow * 3)
    // A meter lights the glow slot and rims the body like a charge does. It
    // goes out as the body falls.
    this.ripe += ((this.tumble ? 0 : gauge) - this.ripe) * (1 - Math.exp(-6 * dt))
    const glow = !meter ? 0 : this.ripe * (0.66 + 0.08 * Math.sin(this.clock * 13))
    const own = Math.max(charge, dodge)
    if (meter && glow > own) fx.pigment.value.setHex(meter[0]).lerp(lamp.setHex(meter[1]), this.ripe)
    else fx.pigment.value.setHex(tint)
    fx.power.value = Math.max(own, glow)
    const part = this.performing?.face
    const acting = part && this.performed >= part.from ? part.sign : undefined
    this.visor?.update(dt, { hit, charge, mood, acting, down: !!this.tumble })
    if (this.tumble) {
      this.tumble.update(dt)
      this.crest?.update(dt)
      this.tuft?.update(dt)
      this.cloth?.update(dt, this.rig, { ground: this.fallGround, heat: fx.heat.value })
      for (const swing of this.swings) swing.update(dt)
      return
    }
    this.clock += dt
    this.elapsed += dt
    // Hold the forward stroke under pressure, then play its recovery as
    // the last of the water leaves the glove.
    if (pouring) {
      this.heavy = false
      this.elapsed = Math.min(this.elapsed, 0.12)
    }
    // A dodge ends the stroke it interrupts. The blow has already landed, so the
    // arm lets go of it from where it was as the body drops into the dive. One
    // thrown in the same breath still shows, so nobody is hit by a blow unseen. A
    // swing that bit is held at its start for a moment, which counts as well.
    if (dodge > this.dodged + 0.3 && this.elapsed > 0.08) this.broken = true
    this.dodged = dodge
    if (pouring) this.broken = false
    this.stroke = this.broken ? this.stroke * Math.exp(-30 * dt) : 1
    if (this.broken) this.elapsed = this.stroke > 0.02 ? this.elapsed - dt : 1
    // The player aims independently of travel. Resolve the travel vector into
    // this pose's frame and blend across an aim reversal without flipping legs.
    const yawAngle = this.root.rotation.y
    const sn = Math.sin(yawAngle),
      cs = Math.cos(yawAngle)
    const blend = 1 - Math.exp(-18 * dt)
    const pace = Math.min(1, speed / 3.8)
    const normalize = pace / Math.max(0.01, Math.hypot(vx ?? 0, vz ?? 0))
    this.forward +=
      ((vx === undefined || vz === undefined ? pace : (vx * sn + vz * cs) * normalize) - this.forward) * blend
    this.beside += (((vx ?? 0) * cs - (vz ?? 0) * sn) * normalize - this.beside) * blend
    this.lunge += (dodge - this.lunge) * (1 - Math.exp(-26 * dt))
    this.flinch += (hit - this.flinch) * (1 - Math.exp(-26 * dt))
    this.coil += ((pouring ? 0 : charge) - this.coil) * blend
    const dash = this.lunge
    this.moving += (pace - this.moving) * blend
    const lastStride = this.stride
    this.stride += dt * (Math.min(speed, 8) * 1.87 + 4.9 * this.moving)
    // Fit a tangent plane under feet and paws. Ease back to the ordinary
    // gait during knock-up instead of reaching for the ground.
    let air = 0
    if (ground && this.kind !== 'arcwing') {
      const { x, y, z } = this.root.position
      const span = this.root.scale.x * (this.kind === 'pouncer' ? 0.47 : 0.33)
      air = Math.min(1, Math.abs(y - ground(x, z)) / span)
      if (air < 1) {
        const weight = 1 - air
        const riseX = ground(x + cs * span, z - sn * span) - ground(x - cs * span, z + sn * span)
        const riseZ = ground(x + sn * span, z + cs * span) - ground(x - sn * span, z - cs * span)
        const gx = Math.min(0.48, Math.max(-0.48, (0.5 * riseX) / span)) * weight
        const gz = Math.min(0.48, Math.max(-0.48, (0.5 * riseZ) / span)) * weight
        this.gradeX += (gx - this.gradeX) * blend
        this.gradeZ += (gz - this.gradeZ) * blend
      } else {
        this.gradeX -= this.gradeX * blend
        this.gradeZ -= this.gradeZ * blend
      }
    } else this.gradeX = this.gradeZ = 0
    slope.setFromUnitVectors(offset.set(0, 1, 0), pole.set(-this.gradeX, 1, -this.gradeZ).normalize())
    // Cross the main arc quickly, linger through follow-through and recover.
    const t = Math.min(1, this.elapsed / (this.heavy ? 0.54 : 0.32))
    const extension = Math.sin(t * (2 - t) * Math.PI) * this.stroke
    if (this.kind in creatures) return this.animateCreature(extension, air, compression, dt)
    const running = this.moving * (1 - air)
    const breath = Math.sin(this.clock * 2.5) * (1 - running)
    const swing = Math.sin(this.stride) * this.forward * (1 - air)
    const sidestep = Math.sin(this.stride) * this.beside * (1 - air)
    const kick = Math.cos(this.stride) * running
    const sway = Math.sin(this.clock * 1.25) * (1 - running)
    const idle = menu ? 1 : 0
    const blade = this.role === 'warrior'
    const strike = extension * (this.heavy ? 1.3 : 1)
    const windup = this.coil * (1 - extension)
    // Sink into each cheer so both soles stay planted.
    const cheer = mood === 'win' ? 0.5 - 0.5 * Math.cos(this.clock * 6.4) : 0
    const lift =
      0.011 * breath -
      0.089 * running +
      kick * kick * 0.076 -
      0.16 * compression -
      0.06 * dash -
      0.041 * windup -
      0.052 * cheer -
      (mood === 'lose' ? 0.06 : 0)
    // The spine takes a share of every lean and twist, so the hips lead and
    // the shoulders follow.
    const twist =
      0.16 * swing + 0.18 * this.beside + (blade ? 0.55 : 0.34) * strike - 0.28 * windup - 0.13 * idle
    const { chest, head, thighL, thighR, shinL, shinR } = this.rig
    chest.position.set(0.034 * kick, 330 / 375 + lift, 0)
    chest.rotation.set(
      0.18 * this.forward +
        0.07 * running +
        0.57 * dash +
        0.17 * strike -
        0.07 * windup -
        0.26 * this.flinch +
        0.3 * compression,
      twist,
      -0.22 * this.beside - 0.044 * kick + 0.02 * breath - 0.046 * idle,
    )
    head.rotation.set(
      -0.15 * this.forward - 0.42 * dash + 0.024 * breath - 0.09 * idle - 0.06 * strike - 0.18 * compression,
      -twist * 0.77 + 0.048 * sway + 0.07 * idle,
      0.12 * this.beside + 0.042 * idle - 0.022 * breath + 0.135 * this.flinch,
    )

    if (mood === 'win') {
      chest.rotation.x -= 0.13 - 0.07 * cheer
      chest.rotation.z += 0.07
      head.rotation.x -= 0.1
    } else if (mood === 'lose') {
      chest.rotation.x += 0.36 + 0.03 * breath
      head.rotation.x += 0.42
      head.rotation.y += 0.1 * sway
    }
    const { x: pitch, y: yaw, z: roll } = chest.rotation
    chest.rotation.set(pitch * 0.62, yaw * 0.6, roll * 0.5)
    bend(
      this.rig,
      'ribs',
      pitch * 0.38 + 0.02 * breath,
      yaw * 0.4 - 0.13 * swing,
      roll * 0.5 + 0.05 * kick * this.forward,
    )
    head.rotation.y += 0.13 * swing * 0.77
    poseArms(this.rig, this.hold, {
      mood,
      cheer,
      idle,
      breath,
      swing,
      sidestep,
      dash,
      windup,
      extension,
      t,
      stroke: this.stroke,
      heavy: this.heavy,
    })
    // An enemy bends the shared pose into its own.
    const stance = temper(this.kind, this.rig, {
      clock: this.clock,
      run: running,
      windup,
      strike: extension,
      swing,
      kick,
      hit: this.flinch,
    })
    chest.position.y -= stance.drop
    // Pivot the whole puppet for Spin. Keep root yaw (aim) untouched
    // and sample the ground under the rotating stance in its own frame.
    const spinning = this.kind === 'player' && blade && this.heavy && t < 1
    let gradeX = this.gradeX,
      gradeZ = this.gradeZ
    let stepAround = 0
    if (spinning) {
      const phase = Math.min(1, Math.max(0, (t - 0.09) / 0.83))
      let angle = 2 * Math.PI * phase * phase * (3 - 2 * phase)
      // Cut short, it goes home whichever way is nearer.
      if (this.broken) angle = (angle > Math.PI ? angle - 2 * Math.PI : angle) * this.stroke
      const c = Math.cos(angle),
        s = Math.sin(angle)
      turn.setFromAxisAngle(axisY, angle)
      chest.quaternion.premultiply(turn)
      gradeX = c * this.gradeX - s * this.gradeZ
      gradeZ = s * this.gradeX + c * this.gradeZ
      slope.setFromUnitVectors(axisY, pole.set(-gradeX, 1, -gradeZ).normalize())
      stepAround = s
    }
    this.warp.aim(
      spinning ? undefined : prey,
      this.root.position,
      yawAngle,
      this.root.scale.x,
      extension,
      0.35 + this.edge.length(),
    )
    chest.position.add(this.recoil.hips).add(this.warp.hips)
    const sole = Math.hypot(1, gradeX, gradeZ)
    for (let side = -1; side <= 1; side += 2) {
      const thigh = side === 1 ? thighL : thighR
      const shin = side === 1 ? shinL : shinR
      // Counter-rotate the ankle for a flat sole during stance. During swing
      // the knee lifts first and the trailing foot rolls up off its toe.
      const step = Math.max(0, -kick * side, side * stepAround, air * (0.85 + 0.25 * side))
      const reach = side * (0.25 * stance.long * swing + 0.13 * dash - 0.041 * idle) - 0.09 * stepAround
      const width = 0.235 + 0.018 * idle + 0.034 * windup + stance.wide + Math.max(-0.035, -0.185 * sidestep)
      const pitch = step * (0.35 + reach * 1.45) + 0.12 * dash
      const foot = side === 1 ? this.rig.footL : this.rig.footR
      const angle = side * 0.062 + 0.27 * this.beside
      thigh.position.set((side * 48) / 375 + 0.021 * kick, 325 / 375 + lift - stance.drop, 0)
      thigh.position.add(this.recoil.hips).add(this.warp.hips)
      const gradeHeight = side * width * gradeX - reach * gradeZ
      goal.set(
        side * width,
        (121 / 375) * sole + gradeHeight + step * 0.105 * stance.high + 0.22 * Math.abs(pitch),
        -reach,
      )
      // Tuck a lifted boot no higher than the hem of the shorts.
      const across = Math.hypot(goal.x - thigh.position.x, goal.z - thigh.position.z)
      const over = goal.y - thigh.position.y + Math.sqrt(Math.max(0, TUCK * TUCK - across * across))
      goal.y -= Math.max(0, Math.min(over, 0.1)) * step
      plant(thigh, shin, foot, goal, angle, pitch, slope)
      if (spinning) {
        thigh.position.applyQuaternion(turn)
        thigh.quaternion.premultiply(turn)
      }
    }
    this.warp.bend(this.rig, this.edge)
    if (this.performer?.move) {
      const { move, time } = this.performer
      let step = dt
      if (move.loop !== undefined) {
        // Lean toward the nearest beat rather than jump to it.
        const off = pulse === undefined ? 0 : pulse - time - Math.round(pulse - time)
        step = Math.max(0, dt * tempo + off * (1 - Math.exp(-4 * dt)))
      }
      for (const hit of this.performer.update(step, dt)) this.onHit?.(hit)
    }
    // The stances are keyed once for everyone. Bend each arm around whatever
    // this fighter wears. A move does the same for itself.
    else this.clearance?.settle(dt, this.hold === 'level')
    this.recoil.update(dt)
    this.crest?.update(dt)
    this.tuft?.update(dt)
    this.cloth?.update(dt, this.rig, { ground, heat, slow, fields })
    for (const swing of this.swings) swing.update(dt)
    if (this.kind === 'player' && ground && speed > 1.35 && air < 0.3 && !spinning && !dodge) {
      const side = plantedSide(lastStride, this.stride)
      if (side) return side === 1 ? this.rig.footL : this.rig.footR
    }
  }

  // A prop holds its place and only shudders when struck. A pod swells about
  // the base of its bulb as it ripens.
  private standStill() {
    const { chest, head } = this.rig
    const hit = this.flinch
    chest.position.fromArray(creatures[this.kind].chest).multiplyScalar(1 / 375)
    chest.rotation.set(-0.12 * hit, 0, 0.07 * hit * Math.sin(this.clock * 47))
    head.rotation.set(0.06 * hit, 0, 0)
    if (this.kind === 'pod') {
      head.rotation.z = 0.045 * Math.sin(this.clock * 1.7)
      head.scale.setScalar(0.55 + 0.6 * this.ripe + 0.03 * this.ripe ** 2 * Math.sin(this.clock * 7))
    }
  }

  private animateCreature(strike: number, air: number, compression: number, dt: number) {
    if (rivals[this.kind]?.still) return this.standStill()
    this.wild ??= new Wild(this.kind)
    this.wild.animate(this.rig, {
      dt,
      clock: this.clock,
      stride: this.stride,
      moving: this.moving,
      forward: this.forward,
      beside: this.beside,
      charge: this.coil * (1 - strike),
      strike,
      hit: this.flinch,
      air,
      compression,
      slope,
    })
  }

  get model() {
    return this.body
  }
  get loose() {
    return this.cloth?.mesh
  }
  // Leave only the pen lines, for a piece that isn't unlocked yet.
  sketch() {
    this.effects.palette.value = this.effects.palette.value.map(
      (ink, slot) => new Color(slot === 0 ? ink : slot === 8 ? 0x8d858b : 0xfffdf6),
    )
  }

  // Leave out what is too small to see when a metre of it is this many pixels.
  // A player's rolled edges are half as fine as the first step allows. Without a
  // number everything is drawn.
  seen(pixels?: number) {
    this.step = pixels ? stepFor(this.foe ? pixels : 2 * pixels, this.step) : -1
    const cut = pixels ? cutOf(this.geometry, this.step) : undefined
    if (cut === this.cut) return
    this.cut = cut
    this.body.geometry = cut?.whole ?? this.geometry
    const [body] = this.contours
    if (body) body.geometry = shell(cut?.edge ?? this.geometry)
  }
  // For a shadow or a reflection.
  roughly(on: boolean) {
    const { cut } = this
    // The closet hangs up part of a body, which has no thinner copy to change to.
    if (cut) this.body.geometry = on ? cut.rough : cut.whole
  }

  trackThroughCover(teammate = false) {
    if (!teammate) {
      markSilhouette(this.body, LOCAL_INK)
      if (this.cloth?.mesh) markSilhouette(this.cloth.mesh, LOCAL_INK)
    }
    const silhouette = new SkinnedMesh(shapeOf(this.geometry), teammate ? behind.team : behind.local)
    silhouette.boundingSphere = this.body.boundingSphere
    silhouette.bind(this.body.skeleton, this.body.bindMatrix)
    silhouette.renderOrder = 1
    silhouette.frustumCulled = false
    this.root.add(silhouette)
    this.behind = silhouette
  }
  // Cut an opponent out from the scenery. A knockout drops back into it.
  // In Versus the line is the team's color, on people at this screen too.
  standOut(team?: string, local = false) {
    const key = local ? LOCAL_INK : outlineKey()
    this.contours.push(outline(this.body, key, this.foe, undefined, team))
    if (this.cloth?.mesh) this.contours.push(outline(this.cloth.mesh, key, this.foe, undefined, team))
  }
  // How much of its outline shows. A body in the dark has none.
  trace(k: number) {
    for (const c of this.contours) (c.material as Material).opacity = k
  }
  // Play a move over the idle stance. An entrance starts mid-air, so it cuts.
  // `at` starts part of the way in, or waits when it is below zero.
  perform(move: Move | undefined, cut = false, at = 0, room?: Room) {
    if (!move) return this.performer?.stop()
    this.performer ??= new Performer(this.body, this.rig, this.geometry, this.hold, this.held)
    this.performer.start(move, cut, at, room)
  }
  get performing() {
    return this.performer?.move
  }
  // Seconds, or beats, into the move.
  get performed() {
    return this.performer?.time ?? 0
  }
  // Has left for good.
  get gone() {
    return !!this.performer?.gone
  }
  // Whether a move is on its first time through.
  get entering() {
    return !!this.performing && !this.repeating
  }
  // Whether a dance has been through once already.
  get repeating() {
    const { performer } = this
    return !!performer?.move && performer.time > duration(performer.move)
  }
  // Where the figure is against its own root while it jumps about.
  get offset() {
    return this.body.position
  }
  attack(heavy: boolean) {
    this.heavy = heavy
    this.elapsed = 0
    this.broken = false
  }
  // A blow travelling this way across the court. It moves the drawing only.
  buffet(dx: number, dz: number, power: number) {
    if (this.tumble || this.kind in creatures) return
    const { y } = this.root.rotation
    const c = Math.cos(y),
      s = Math.sin(y)
    this.recoil.hit(dx * c - dz * s, dx * s + dz * c, power)
  }
  shock() {
    if (!this.bones) {
      this.bones = shockPrint(this.body, this.kind)
      this.root.add(this.bones)
    }
    this.shockLeft = 0.38
  }
  scorch() {
    this.effects.scorch.value = this.effects.heat.value = 1
  }
  fall(vx: number, vz: number, vy = 4.8, ground?: (x: number, z: number) => number) {
    this.fallGround = ground
    this.performer?.stop()
    this.recoil.rest()
    // The ragdoll throws the chest about in one piece. Hand it the lean of the
    // shoulders, so the head and arms start from where they were.
    const { chest, ribs } = this.rig
    chest.position.add(offset.copy(ribs.position).applyQuaternion(chest.quaternion))
    chest.quaternion.multiply(ribs.quaternion)
    bend(this.rig, 'ribs', 0, 0, 0)
    for (const c of this.contours) c.visible = false
    this.tumble ??= new Tumble(
      this.root,
      this.rig,
      vx,
      vy,
      vz,
      this.held,
      ground,
      this.cloth?.scarf,
      this.kind,
    )
  }
  reset() {
    this.performer?.stop()
    this.tumble = undefined
    this.fallGround = undefined
    for (const c of this.contours) c.visible = true
    this.cloth?.reset()
    this.shockLeft = this.effects.scorch.value = 0
    this.elapsed = 1
    this.broken = false
    this.flinch = this.ripe = this.dodged = 0
    this.moving =
      this.stride =
      this.forward =
      this.beside =
      this.lunge =
      this.coil =
      this.gradeX =
      this.gradeZ =
        0
    this.body.skeleton.pose()
    this.clearance?.reset()
    this.visor?.reset()
    this.recoil.rest()
    for (const swing of this.swings) swing.hang()
    this.animate(0)
  }
  dispose() {
    this.root.removeFromParent()
    // It wears a material that every fighter shares. Three would remember the mesh
    // for as long as that is there, and the whole fighter with it.
    this.behind?.dispatchEvent({ type: 'dispose' } as never)
    this.bones?.material.dispose()
    for (const c of this.contours) (c.material as Material).dispose()
    this.cloth?.dispose()
    this.body.skeleton.dispose()
    const mat = this.body.material
    if (!Array.isArray(mat)) mat.dispose()
  }
}
