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
} from 'three'
import { bind, joints, fighterArt, type Joint } from './fighterArt.ts'
import { Tumble } from './tumble.ts'

export { FACES, SKINS, loadHero } from './fighterArt.ts'
type Pose = {
  speed?: number
  charge?: number
  tint?: number
  hit?: number
  dash?: number
  menu?: boolean
}
// A dim, striped print is visible only for the local fighter behind tall scenery.
const throughCover = new MeshBasicMaterial({ color: 0xffe300, depthFunc: GreaterDepth, depthWrite: false })
throughCover.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `
    if(mod(gl_FragCoord.x+gl_FragCoord.y,5.)>2.)discard;
    #include <opaque_fragment>
  `,
  )
}
const parents: Partial<Record<Joint, Joint>> = {
  head: 'chest',
  armL: 'chest',
  armR: 'chest',
  handL: 'armL',
  handR: 'armR',
  shinL: 'thighL',
  shinR: 'thighR',
}
const wrist = new Quaternion(),
  pivot = new Quaternion(),
  yaw = new Euler(),
  offset = new Vector3()
export class Hero {
  readonly root = new Group()
  private readonly rig = {} as Record<Joint, Bone>
  private readonly body: SkinnedMesh
  private readonly effects: ReturnType<typeof fighterArt>['effects']
  private readonly role: string
  private clock = 0
  private stride = 0
  private moving = 0
  private elapsed = 1
  private heavy = false
  private tumble?: Tumble

  constructor({
    role,
    skin,
    kind = 'player',
    face = 0,
  }: {
    role: string
    skin: number
    kind?: string
    face?: number
  }) {
    this.role = kind === 'player' ? role : kind === 'gunner' ? 'ranger' : 'fighter'
    const { geometry, material, effects } = fighterArt(role, skin, kind, face)
    this.effects = effects
    this.body = new SkinnedMesh(geometry, material)
    this.body.frustumCulled = false
    this.body.renderOrder = 2
    this.body.castShadow = this.body.receiveShadow = true
    this.root.add(this.body)
    for (const name of joints) {
      const joint = new Bone()
      joint.name = name
      joint.position.fromArray(bind[name]).multiplyScalar(1 / 375)
      const parent = parents[name]
      if (parent) {
        const [x, y, z] = bind[parent]
        joint.position.x -= x / 375
        joint.position.y -= y / 375
        joint.position.z -= z / 375
      }
      ;(parent ? this.rig[parent] : this.body).add(joint)
      this.rig[name] = joint
    }
    this.body.bind(new Skeleton(joints.map((name) => this.rig[name])))
    this.animate(0, {})
  }

  animate(
    dt: number,
    { speed = 0, charge = 0, tint = 0xffffff, hit = 0, dash = 0, menu = false }: Pose = {},
  ) {
    dt = Math.min(0.1, dt)
    const fx = this.effects
    fx.hitFlash.value = hit
    fx.pigment.value.setHex(tint)
    fx.power.value = Math.max(charge, dash)
    if (this.tumble) {
      this.tumble.update(dt)
      return
    }
    this.clock += dt
    this.elapsed += dt
    this.stride += dt * Math.min(speed, 9) * 2.84
    this.moving += (Math.min(1, speed / 4) - this.moving) * (1 - Math.exp(-18 * dt))
    const running = this.moving
    const breath = Math.sin(this.clock * 2.5) * (1 - running)
    const swing = Math.sin(this.stride) * running
    const kick = Math.cos(this.stride) * running
    const sway = Math.sin(this.clock * 1.25) * (1 - running)
    const idle = menu ? 1 : 0
    const ranger = this.role === 'ranger'
    const blade = this.role === 'warrior'
    // Cross the main arc quickly, linger through follow-through and recover.
    const t = Math.min(1, this.elapsed / (this.heavy ? 0.54 : 0.32))
    const extension = Math.sin(Math.sqrt(t) * Math.PI)
    const strike = extension * (this.heavy ? 1.3 : 1)
    const windup = charge * (1 - extension)
    const lift = 0.011 * breath + Math.abs(swing) * 0.071 - 0.1 * dash - 0.041 * windup
    const twist = 0.18 * swing + (blade ? 0.55 : 0.34) * strike - 0.28 * windup - 0.17 * idle
    const { chest, head, armL, armR, handL, handR, thighL, thighR, shinL, shinR } = this.rig
    chest.position.y = 330 / 375 + lift
    chest.rotation.set(
      0.22 * running + 0.68 * dash + 0.17 * strike - 0.07 * windup,
      twist,
      -0.035 * swing + 0.02 * breath - 0.046 * idle,
    )
    head.rotation.set(
      -0.11 * running - 0.42 * dash + 0.024 * breath - 0.09 * idle - 0.06 * strike,
      -twist * 0.77 + 0.048 * sway + 0.07 * idle,
      0.042 * idle - 0.022 * breath,
    )

    const guard = this.heavy ? strike : strike * 0.18
    const arms = 0.065 + 0.042 * breath + 0.28 * dash + 0.19 * windup
    armL.rotation.set(
      -0.7 * swing + 0.66 * dash - 0.65 * guard - 0.62 * windup - 0.09 * idle,
      -0.3 * guard,
      arms + 0.24 * guard + 0.065 * idle,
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
        -arms - 0.36 * windup - 0.08 * idle,
      )
      handR.rotation.set(
        -0.15 - 0.31 * running - 0.19 * idle - 0.53 * windup - 0.28 * strike,
        -0.13 * idle,
        0.11 * idle,
      )
    }
    for (const side of [-1, 1]) {
      const thigh = side === 1 ? thighL : thighR
      const shin = side === 1 ? shinL : shinR
      const bend = Math.max(0, -kick * side) * 1.1 + 0.2 * running + 0.45 * windup + 0.51 * dash
      const reach = side * (0.53 * swing + 0.46 * dash - 0.14 * idle)
      thigh.rotation.set(reach - 0.61 * bend, side * 0.085, side * (idle * 0.072 + 0.1 * windup))
      const grounded = 202 / 375 - offset.copy(shin.position).applyQuaternion(thigh.quaternion).y
      const blend = Math.max(running, dash)
      thigh.position.y = grounded + (325 / 375 + lift - grounded) * blend
      const planted = pivot
        .copy(thigh.quaternion)
        .invert()
        .multiply(wrist.setFromEuler(yaw.set(0, side * 0.085, 0)))
      shin.rotation.set(bend - 0.33 * reach, 0, 0)
      shin.quaternion.slerp(planted, 1 - blend)
    }
  }

  trackThroughCover() {
    const silhouette = new SkinnedMesh(this.body.geometry, throughCover)
    silhouette.bind(this.body.skeleton, this.body.bindMatrix)
    silhouette.renderOrder = 1
    silhouette.frustumCulled = false
    this.root.add(silhouette)
  }
  attack(heavy: boolean) {
    this.heavy = heavy
    this.elapsed = 0
  }
  fall(vx: number, vz: number, vy = 4.8) {
    this.tumble ??= new Tumble(this.root, this.rig, vx, vy, vz, this.role)
  }
  reset() {
    this.tumble = undefined
    this.elapsed = 1
    this.moving = this.stride = 0
    this.body.skeleton.pose()
    this.animate(0)
  }
  dispose() {
    this.root.removeFromParent()
    this.body.skeleton.dispose()
    const mat = this.body.material
    if (!Array.isArray(mat)) mat.dispose()
  }
}
