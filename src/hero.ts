import {
  Bone,
  Euler,
  Group,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector3,
  MeshBasicMaterial,
  GreaterDepth,
  type Material,
  type Mesh,
} from 'three'
import { bind, creatures, joints, seams, fighterArt, outfitName, type Joint } from './fighterArt.ts'
import { Tumble } from './tumble.ts'
import { shockPrint } from './shockPrint.ts'
import { Cloth } from './cloth.ts'
import { outline, outlineKey } from './outline.ts'
import { penWeight } from './resolution.ts'
import type { Field } from './model.ts'

export { ACCESSORIES, AVATARS, GEAR, FACES, SKINS, loadHero } from './fighterArt.ts'
type Pose = {
  speed?: number
  vx?: number
  vz?: number
  ground?: (x: number, z: number) => number
  charge?: number
  tint?: number
  hit?: number
  heat?: number
  slow?: number
  fields?: readonly Field[]
  dash?: number
  menu?: boolean
  mood?: Mood
}
export type Mood = 'win' | 'lose'
// A dim, striped print is visible only for the local fighter behind tall scenery.
const throughCover = new MeshBasicMaterial({ color: 0xffe300, depthFunc: GreaterDepth, depthWrite: false })
throughCover.onBeforeCompile = (shader) => {
  shader.uniforms.pen = penWeight
  shader.fragmentShader =
    'uniform float pen;\n' +
    shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
    if(mod((gl_FragCoord.x+gl_FragCoord.y)/pen,5.)>2.)discard;
    #include <opaque_fragment>
  `,
    )
}
const parents: Partial<Record<Joint, Joint>> = {
  ...seams,
  head: 'chest',
  armL: 'chest',
  armR: 'chest',
  handL: 'armL',
  handR: 'armR',
  shinL: 'thighL',
  shinR: 'thighR',
  footL: 'shinL',
  footR: 'shinR',
  tail: 'chest',
  orbit: 'head',
}
const wrist = new Quaternion(),
  pivot = new Quaternion(),
  slope = new Quaternion(),
  yaw = new Euler(),
  offset = new Vector3(),
  goal = new Vector3(),
  pole = new Vector3(),
  knee = new Vector3()

// Solve a two-link leg against an ankle target in model space. The knee
// tries to face the toe and the sole can roll without affecting the hip.
function plant(thigh: Bone, shin: Bone, foot: Bone, angle: number, pitch: number) {
  const a = shin.position.length()
  const b = foot.position.length()
  const maxHeight = Math.sqrt(
    Math.max(0, (a + b - 1e-5) ** 2 - (goal.x - thigh.position.x) ** 2 - (goal.z - thigh.position.z) ** 2),
  )
  thigh.position.y = Math.min(thigh.position.y, goal.y + maxHeight)
  goal.sub(thigh.position)
  const d = Math.min(a + b - 1e-5, Math.max(a - b + 1e-5, goal.length()))
  goal.normalize()
  pole.set(Math.sin(angle), 0, Math.cos(angle))
  pole.addScaledVector(goal, -pole.dot(goal)).normalize()
  const along = (d * d + a * a - b * b) / (2 * d)
  knee
    .copy(goal)
    .multiplyScalar(along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
  goal.multiplyScalar(d).sub(knee)
  thigh.quaternion.setFromUnitVectors(offset.copy(shin.position).normalize(), knee.normalize())
  pivot.setFromUnitVectors(offset.copy(foot.position).normalize(), goal.normalize())
  shin.quaternion.copy(wrist.copy(thigh.quaternion).invert()).multiply(pivot)
  foot.quaternion
    .setFromEuler(yaw.set(pitch, angle, 0, 'YXZ'))
    .premultiply(slope)
    .premultiply(pivot.invert())
}
export class Hero {
  readonly root = new Group()
  private readonly rig = {} as Record<Joint, Bone>
  private readonly body: SkinnedMesh
  private readonly effects: ReturnType<typeof fighterArt>['effects']
  private readonly role: string
  private readonly kind: string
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
  private heavy = false
  private tumble?: Tumble
  private bones?: ReturnType<typeof shockPrint>
  private shockLeft = 0
  private contours: Mesh[] = []

  constructor({
    role,
    skin,
    kind = 'player',
    face = 0,
    avatar = 0,
    gear = 0,
    accessory = 0,
  }: {
    role: string
    skin: number
    kind?: string
    face?: number
    avatar?: number
    gear?: number
    accessory?: number
  }) {
    this.kind = kind
    this.role = kind === 'player' ? role : kind === 'gunner' ? 'ranger' : 'fighter'
    const { geometry, material, effects } = fighterArt(role, skin, kind, face, avatar, gear, accessory)
    this.effects = effects
    this.body = new SkinnedMesh(geometry, material)
    this.body.frustumCulled = false
    this.body.renderOrder = 2
    this.body.castShadow = this.body.receiveShadow = true
    this.root.add(this.body)
    const pivots = creatures[kind] ?? bind
    for (const name of joints) {
      const joint = new Bone()
      joint.name = name
      joint.position.fromArray(pivots[name]).multiplyScalar(1 / 375)
      const parent = parents[name]
      if (parent) {
        const [x, y, z] = pivots[parent]
        joint.position.x -= x / 375
        joint.position.y -= y / 375
        joint.position.z -= z / 375
      }
      ;(parent ? this.rig[parent] : this.body).add(joint)
      this.rig[name] = joint
    }
    this.body.bind(new Skeleton(joints.map((name) => this.rig[name])))
    if (!(kind in creatures)) {
      this.cloth = new Cloth(kind === 'player' ? outfitName(gear) : 'Jacket', effects)
      this.rig[this.cloth.anchor].add(this.cloth.mesh)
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
      tint = 0xffffff,
      hit = 0,
      heat = 0,
      slow = 0,
      fields,
      dash: dodge = 0,
      menu = false,
      mood,
    }: Pose = {},
  ) {
    dt = Math.min(0.1, dt)
    const fx = this.effects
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
    fx.pigment.value.setHex(tint)
    fx.power.value = Math.max(charge, dodge)
    if (this.tumble) {
      this.tumble.update(dt)
      this.cloth?.update(dt, this.rig, { ground: this.fallGround, heat: fx.heat.value })
      return
    }
    this.clock += dt
    this.elapsed += dt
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
    this.coil += (charge - this.coil) * blend
    const dash = this.lunge
    this.moving += (pace - this.moving) * blend
    this.stride += dt * (Math.min(speed, 8) * 1.87 + 4.9 * this.moving)
    // Fit a tangent plane under feet and paws. Ease back to the ordinary
    // gait during knock-up instead of reaching for the ground.
    let air = 0
    if (ground && this.kind !== 'arcwing') {
      const { x, y, z } = this.root.position
      const span = this.root.scale.x * (this.kind === 'pouncer' ? 0.47 : 0.33)
      air = Math.min(1, Math.abs(y - ground(x, z)) / span)
      const grade = (dx: number, dz: number) => {
        const rise = ground(x + dx * span, z + dz * span) - ground(x - dx * span, z - dz * span)
        return Math.min(0.48, Math.max(-0.48, (0.5 * rise) / span)) * (1 - air)
      }
      this.gradeX += (grade(cs, -sn) - this.gradeX) * blend
      this.gradeZ += (grade(sn, cs) - this.gradeZ) * blend
    } else this.gradeX = this.gradeZ = 0
    slope.setFromUnitVectors(offset.set(0, 1, 0), pole.set(-this.gradeX, 1, -this.gradeZ).normalize())
    // Cross the main arc quickly, linger through follow-through and recover.
    const t = Math.min(1, this.elapsed / (this.heavy ? 0.54 : 0.32))
    const extension = Math.sin(t * (2 - t) * Math.PI)
    if (this.kind in creatures) return this.animateCreature(extension, air)
    const running = this.moving
    const breath = Math.sin(this.clock * 2.5) * (1 - running)
    const swing = Math.sin(this.stride) * this.forward
    const sidestep = Math.sin(this.stride) * this.beside
    const kick = Math.cos(this.stride) * running
    const sway = Math.sin(this.clock * 1.25) * (1 - running)
    const idle = menu ? 1 : 0
    const ranger = this.role === 'ranger'
    const blade = this.role === 'warrior'
    const strike = extension * (this.heavy ? 1.3 : 1)
    const windup = this.coil * (1 - extension)
    // Sink into each cheer so both soles stay planted.
    const cheer = mood === 'win' ? 0.5 - 0.5 * Math.cos(this.clock * 6.4) : 0
    const lift =
      0.011 * breath -
      0.089 * running +
      kick * kick * 0.076 -
      0.1 * dash -
      0.041 * windup -
      0.052 * cheer -
      (mood === 'lose' ? 0.06 : 0)
    const twist =
      0.16 * swing + 0.18 * this.beside + (blade ? 0.55 : 0.34) * strike - 0.28 * windup - 0.13 * idle
    const { chest, head, armL, armR, handL, handR, thighL, thighR, shinL, shinR, orbit } = this.rig
    chest.position.x = 0.034 * kick
    chest.position.y = 330 / 375 + lift
    chest.rotation.set(
      0.18 * this.forward + 0.07 * running + 0.57 * dash + 0.17 * strike - 0.07 * windup - 0.26 * this.flinch,
      twist,
      -0.22 * this.beside - 0.044 * kick + 0.02 * breath - 0.046 * idle,
    )
    head.rotation.set(
      -0.15 * this.forward - 0.42 * dash + 0.024 * breath - 0.09 * idle - 0.06 * strike,
      -twist * 0.77 + 0.048 * sway + 0.07 * idle,
      0.12 * this.beside + 0.042 * idle - 0.022 * breath + 0.135 * this.flinch,
    )
    orbit.position.y = (800 - 509) / 375 + 0.027 * Math.sin(this.clock * 3.4)
    orbit.rotation.set(0.04 * breath, 0.38 * this.clock, 0.07 * sway)

    const guard = this.heavy ? strike : strike * 0.18
    const arms = 0.018 + 0.032 * breath + 0.28 * dash + 0.19 * windup + 0.13 * Math.abs(this.beside)
    armL.rotation.set(
      -0.7 * swing + 0.66 * dash - 0.65 * guard - 0.62 * windup - 0.09 * idle,
      -0.3 * guard,
      arms + 0.24 * guard + 0.065 * idle + 0.14 * sidestep,
    )
    handL.rotation.set(
      -0.14 - 0.41 * running - 0.11 * sway - 0.67 * windup - 0.55 * guard - 0.18 * idle,
      0,
      -0.14 * idle,
    )
    if (blade) {
      armR.rotation.set(
        0.25 * swing + 0.67 * dash - 0.86 * strike - 0.42 * windup,
        0.38 * strike,
        -arms - 0.19 - 0.31 * windup,
      )
      handR.rotation.set(-0.31 - 0.36 * windup, 0, 0.28 + 0.19 * windup)
      // Sweep the nib through the aim direction, independent of torso twist.
      const target = yaw.set(1.51, Math.min(1.32, (t - 0.19) * 4.2), -0.47, 'YXZ')
      wrist.setFromEuler(target)
      pivot.copy(chest.quaternion).multiply(armR.quaternion).invert()
      handR.quaternion.slerp(wrist.premultiply(pivot), Math.min(1, extension * 1.42))
    } else if (ranger) {
      armR.rotation.set(
        0.16 * swing - 0.14 - 0.11 * idle - 0.94 * windup - 0.8 * strike + 0.43 * dash,
        0.31 * windup,
        -arms,
      )
      handR.rotation.set(0.02, 0.07, 0.02)
      pivot.copy(chest.quaternion).multiply(armR.quaternion).invert()
      wrist.setFromEuler(yaw.set(-0.12 * strike, 0.085, 0))
      handR.quaternion.slerp(wrist.premultiply(pivot), Math.min(1, windup + extension * 1.5))
    } else {
      armR.rotation.set(
        0.56 * swing - 0.36 * idle - 0.76 * windup - 0.97 * strike + 0.74 * dash,
        0.25 * windup + 0.31 * strike,
        -arms - 0.36 * windup - 0.08 * idle - 0.14 * sidestep,
      )
      handR.rotation.set(
        -0.15 - 0.31 * running - 0.19 * idle - 0.53 * windup - 0.28 * strike,
        -0.13 * idle,
        0.11 * idle,
      )
    }
    if (mood === 'win') {
      chest.rotation.x -= 0.13 - 0.07 * cheer
      chest.rotation.z += 0.07
      head.rotation.x -= 0.1
      if (blade || ranger) {
        // Plant the nib or show off the barrel. Mages punch the air.
        armR.rotation.set(-2.72, 0, -0.3)
        handR.rotation.set(-0.28, 0, 0.1)
      } else {
        armR.rotation.set(-0.5, 0, -1.02 - 0.12 * cheer)
        handR.rotation.set(-0.2, 0, -0.5 - 0.25 * cheer)
      }
      armL.rotation.set(0.28, 0.2, 0.62)
      handL.rotation.set(-1.05, 0, -1.2)
    } else if (mood === 'lose') {
      chest.rotation.x += 0.36 + 0.03 * breath
      head.rotation.x += 0.42
      head.rotation.y += 0.1 * sway
      armL.rotation.set(-0.42, 0, 0.1)
      armR.rotation.set(-0.42, 0, -0.1)
      handL.rotation.set(-0.16, 0, -0.06)
      handR.rotation.set(-0.16, 0, 0.06)
    }
    const sole = Math.hypot(1, this.gradeX, this.gradeZ)
    for (const side of [-1, 1]) {
      const thigh = side === 1 ? thighL : thighR
      const shin = side === 1 ? shinL : shinR
      // Counter-rotate the ankle for a flat sole during stance. During swing
      // the knee lifts first and the trailing foot rolls up off its toe.
      const step = Math.max(0, -kick * side)
      const reach = side * (0.25 * swing + 0.13 * dash - 0.041 * idle)
      const width = 0.235 + 0.018 * idle + 0.034 * windup + Math.max(-0.035, -0.185 * sidestep)
      const pitch = step * (0.35 + reach * 1.45) + 0.12 * dash
      const foot = side === 1 ? this.rig.footL : this.rig.footR
      const angle = side * 0.062 + 0.27 * this.beside
      thigh.position.set((side * 48) / 375 + 0.021 * kick, 325 / 375 + lift, 0)
      const gradeHeight = side * width * this.gradeX - reach * this.gradeZ
      goal.set(side * width, (121 / 375) * sole + gradeHeight + step * 0.105 + 0.22 * Math.abs(pitch), -reach)
      plant(thigh, shin, foot, angle, pitch)
    }
    this.cloth?.update(dt, this.rig, { ground, heat, slow, fields })
  }

  private animateCreature(strike: number, air: number) {
    const { chest, head, tail, armL, armR, handL, handR, thighL, thighR, shinL, shinR, footL, footR } =
      this.rig
    const charge = this.coil * (1 - strike)
    const breath = Math.sin(this.clock * 3.6)
    const hit = this.flinch
    if (this.kind === 'arcwing') {
      // The forewings lead the thinner trailing pair through each stroke.
      const beat = this.clock * 21
      const flutter = Math.sin(beat) * (0.48 - 0.32 * charge)
      const fold = Math.cos(beat) * 0.26
      chest.position.y =
        403 / 375 + 0.074 * Math.sin(this.clock * 4.7) + 0.016 * Math.cos(beat) + 0.12 * charge
      chest.rotation.set(0.38 * this.forward - 0.27 * hit + 0.32 * strike, 0.09 * breath, -0.3 * this.beside)
      head.rotation.set(-0.29 * this.forward - 0.23 * charge, -0.12 * breath, 0.1 * hit)
      tail.rotation.set(0.44 * this.forward + 0.16 * breath, 0, 0.14 * this.beside)
      const sweep = 0.17 + flutter + 0.4 * charge - 0.9 * strike
      armL.rotation.set(0.04, sweep, flutter * 0.48 + 0.23 * charge)
      armR.rotation.set(0.04, -sweep, -flutter * 0.48 - 0.23 * charge)
      handL.rotation.set(fold * 0.35, fold, -0.16 * charge)
      handR.rotation.set(fold * 0.35, -fold, 0.16 * charge)
      return
    }
    const beast = this.kind === 'pouncer'
    const step = this.stride * (beast ? 1.54 : 1.17)
    const stride = Math.sin(step) * this.moving
    const lift = Math.abs(Math.cos(step)) * this.moving
    const leap = beast ? air : 0
    const brace = beast ? charge * (1 - leap) : 0
    const bounce = 0.012 * breath + lift * 0.043 - 0.09 * brace - 0.078 * strike
    const rest = creatures[this.kind]
    chest.position.fromArray(rest.chest).multiplyScalar(1 / 375)
    chest.position.y += bounce
    chest.position.applyQuaternion(slope)
    chest.rotation.set(
      0.08 * this.forward - 0.21 * hit + 0.14 * strike - 0.19 * leap,
      0.1 * stride,
      beast ? 0.03 * stride : 0.19 * stride,
    )
    chest.quaternion.premultiply(slope)
    head.rotation.set(
      -0.09 * this.forward + 0.05 * breath + 0.18 * hit - 0.19 * charge + 0.19 * strike,
      -0.12 * stride,
      0.09 * stride,
    )
    tail.rotation.set(
      0.17 * breath - 0.1 * stride - 0.48 * leap,
      0.39 * Math.sin(this.clock * 4.2) + 0.22 * stride,
      0,
    )
    for (const sign of [-1, 1]) {
      const arm = sign === 1 ? armL : armR,
        hand = sign === 1 ? handL : handR
      const thigh = sign === 1 ? thighL : thighR,
        shin = sign === 1 ? shinL : shinR,
        foot = sign === 1 ? footL : footR
      const swing = stride * sign
      const bend = Math.max(0, sign * Math.cos(step)) * this.moving
      const liftLeg = (beast ? -0.73 : 0.54) * swing
      thigh.position.fromArray(sign === 1 ? rest.thighL : rest.thighR).multiplyScalar(1 / 375)
      thigh.position.y += bounce * 0.36 + 0.037 * bend
      thigh.position.applyQuaternion(slope)
      thigh.rotation.set(liftLeg + 0.74 * leap - 0.38 * brace, 0, 0.07 * sign * brace)
      shin.rotation.x = 0.42 * bend + 0.32 * brace + 0.25 * leap
      foot.rotation.x = -thigh.rotation.x - shin.rotation.x + 0.29 * bend + 0.72 * leap
      thigh.quaternion.premultiply(slope)
      if (beast) {
        arm.rotation.set(0.79 * swing - 1.16 * leap + 0.5 * brace, 0, 0.18 * sign * brace)
        hand.rotation.x = -0.65 * swing - 0.48 * brace + 0.44 * leap
      } else {
        arm.rotation.set(
          -0.65 * swing - 1.42 * charge - 1.05 * strike,
          0.22 * sign * strike,
          sign * (0.16 + 0.33 * charge),
        )
        hand.rotation.x = 0.14 * breath - 0.42 * charge + 0.56 * strike
      }
    }
  }

  trackThroughCover() {
    const silhouette = new SkinnedMesh(this.body.geometry, throughCover)
    silhouette.bind(this.body.skeleton, this.body.bindMatrix)
    silhouette.renderOrder = 1
    silhouette.frustumCulled = false
    this.root.add(silhouette)
  }
  // Cut an opponent out from the scenery. A knockout drops back into it.
  standOut() {
    const key = outlineKey()
    const through = this.kind !== 'player'
    this.contours.push(outline(this.body, key, through))
    if (this.cloth) this.contours.push(outline(this.cloth.mesh, key, through))
  }
  attack(heavy: boolean) {
    this.heavy = heavy
    this.elapsed = 0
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
    for (const c of this.contours) c.visible = false
    this.tumble ??= new Tumble(
      this.root,
      this.rig,
      vx,
      vy,
      vz,
      this.role,
      ground,
      this.cloth?.scarf,
      this.kind,
    )
  }
  reset() {
    this.tumble = undefined
    this.fallGround = undefined
    for (const c of this.contours) c.visible = true
    this.cloth?.reset()
    this.shockLeft = this.effects.scorch.value = 0
    this.elapsed = 1
    this.flinch = 0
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
    this.animate(0)
  }
  dispose() {
    this.root.removeFromParent()
    this.bones?.material.dispose()
    for (const c of this.contours) (c.material as Material).dispose()
    this.cloth?.dispose()
    this.body.skeleton.dispose()
    const mat = this.body.material
    if (!Array.isArray(mat)) mat.dispose()
  }
}
