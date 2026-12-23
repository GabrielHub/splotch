import { Vector3 } from 'three'
import { beastArt, type BeastKind } from './beasts'
import { Carved, ease, type Inks, type Rig } from './carved'
import type { Pose } from './hero'
import { enraged } from './enemies'
import type { Actor } from './model'

const inks: Record<BeastKind, Inks> = {
  monolith: [0xff3219, 0x372034, 0xff1640],
  thicket: [0x96df39, 0x14834c, 0xff459a],
}
const sides = [-1, 1]

export class Guardian extends Carved {
  private stride = 0
  private readonly elbow = new Vector3()
  private readonly wrist = new Vector3()
  private readonly shoulder = new Vector3()
  readonly kind: BeastKind
  constructor(kind: BeastKind) {
    super(inks[kind], beastArt(kind))
    this.kind = kind
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const t = (this.clock += dt)
    const stride = (this.stride += dt * (pose.speed ?? 0) * 2.6)
    const run = Math.min(1, (pose.speed ?? 0) * 0.32)
    const strike = 1 - ease((this.attackTime += dt) / (this.heavy ? 0.52 : 0.32))
    const open = actor?.stun ? 1 : 0
    const rage = !!actor && enraged(actor)
    const hiss = actor?.brood && actor.brood.sent > 0 ? 1 : 0
    // Thicket's whole body turns with the vines it sweeps.
    const sweeping = actor?.thicket?.vines ? 0.55 : 0
    const power = Math.max(pose.charge ?? 0, hiss, actor?.monolith?.rake ? 1 : 0, sweeping)
    const fall = this.dead >= 0 ? ease((this.dead += dt) / 1.45) : 0
    const roar = rig ? rig.roar : Math.max(strike, power, open, Math.sin(fall * Math.PI))
    const pitch = -0.37 + 0.28 * (rig ? 1 - rig.court : 0)
    const hit = pose.hit ?? 0
    const breathe = Math.sin(t * (rage ? 6 : 3.5))
    const limp = rig?.limp ?? 0
    const kick = rig?.kick ?? 0
    const collapse = (rig?.land ?? 0) * 0.32 + open * 0.26 + limp * 0.4
    const bob = 0.029 * breathe + 0.053 * run * Math.sin(2 * stride) - collapse
    const fx = this.art.effects
    fx.hitFlash.value = Math.max(this.flash.update(dt, hit), rig?.flash ?? 0)
    fx.shock.value = Math.min(1, Math.max(0, (this.shockTime -= dt)) * 8)
    fx.scorch.value = Math.max(pose.heat ?? 0, fx.scorch.value - dt * 1.15)
    fx.heat.value = pose.heat ?? 0
    fx.power.value = rage ? 0.22 + 0.17 * breathe : 0
    fx.pigment.value.set(0xff3700)
    const lamp = fx.palette.value[8]
    lamp.set(inks[this.kind][2])
    lamp.multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    const bones = this.bone
    for (const key in bones) {
      const b = bones[key]
      b.position.fromArray(this.pivots[key])
      b.position.y += bob
      b.rotation.set(0, 0, 0)
    }
    bones.body.rotation.x = 0.08 * strike - 0.08 * hit
    bones.mask.rotation.x =
      pitch - 0.18 * roar + 0.18 * strike + 0.028 * breathe + 0.31 * open + fall * 0.72 + limp * 0.62
    bones.mask.position.z += 0.12 * strike - 0.065 * power
    if (bones.jaw) bones.jaw.rotation.x = 0.045 + 0.31 * roar + 0.025 * breathe
    // Thicket's side heads hang outward, or they would meet in the middle.
    const sag = this.kind === 'thicket' ? -0.5 : 0.9
    for (const s of sides) {
      const flank = bones['flank' + s]
      if (flank) {
        flank.rotation.z =
          s * (0.03 * breathe - 0.17 * roar - (rage ? 0.15 : 0) + open * 0.26 + fall * 0.9 + limp * sag)
        if (this.kind === 'thicket') {
          flank.position.x += s * roar * 0.24
          flank.position.z += strike * 0.29
        }
        flank.rotation.x = this.kind === 'thicket' ? pitch + 0.09 * Math.cos(t * 3 + s) : 0.07 * roar
      }
      const tusk = bones['tusk' + s]
      if (tusk) tusk.rotation.y = s * (roar * 0.36 + 0.04 * breathe)
      for (let i = 0; i < 3; i++) {
        const leg = bones['leg' + s + ':' + i]
        if (!leg) continue
        leg.position.y -= bob
        const step = s * (i ? 1 : -1)
        leg.rotation.y = run * 0.34 * Math.sin(stride) * step
        leg.rotation.z = run * 0.3 * s * Math.max(0, Math.cos(stride) * step) + s * fall * 1.4
        // On its back, every leg runs on without the others.
        if (kick) {
          leg.rotation.z += kick * 0.42 * Math.sin(t * 21 + i * 2 + s)
          leg.rotation.y += kick * 0.5 * Math.cos(t * 17 + i * 3 - s)
        }
      }
      this.claw(s, run, stride, bob, power, strike, rig, actor?.monolith?.beat)
    }
    this.sink(fall)
  }
  private claw(
    s: number,
    run: number,
    stride: number,
    bob: number,
    power: number,
    strike: number,
    rig: Rig | undefined,
    beat = 0,
  ) {
    const { wrist, shoulder, elbow, bone } = this
    const stretch = rig?.hang ?? 0
    const kick = rig?.kick ?? 0
    const grab = rig?.grabs?.[s > 0 ? 1 : 0] ?? 0
    const step = Math.max(0, s * Math.cos(stride)) * run
    const height = 0.36 + step * 0.29
    shoulder.set(s * 0.56, 0.95 + bob, 0.04)
    wrist.set(
      s * (1.11 + power * 0.18),
      height + power * 0.53,
      0.82 + 0.27 * s * run * Math.sin(stride) + 0.32 * strike,
    )
    // Pinch both claws inward before the delayed centre strike.
    if (beat === 2) {
      wrist.x = s * 0.5
      wrist.y += 0.49
      wrist.z += 0.56
    }
    if (kick) {
      wrist.x += s * kick * 0.4
      // It lies on its back, so up is down.
      wrist.y -= kick * (0.5 + 0.4 * Math.sin(this.clock * 19 + s))
      wrist.z += kick * 0.4 * Math.cos(this.clock * 15 - s)
    }
    if (rig && stretch) {
      wrist.y +=
        ((rig.top - this.root.position.y) / this.root.scale.y +
          0.29 -
          2 * (1 - grab) +
          Math.sin(grab * Math.PI) * 0.69 -
          wrist.y) *
        stretch
      wrist.x += (s * 0.89 - wrist.x) * stretch
      wrist.z += (0.98 * grab - wrist.z) * stretch
    }
    elbow.copy(shoulder).lerp(wrist, 0.47)
    elbow.x += s * (0.48 + power * 0.17)
    elbow.y += 0.43 - 0.31 * stretch
    this.aim(bone['arm' + s], shoulder, elbow)
    this.aim(bone['fore' + s], elbow, wrist)
    const claw = bone['claw' + s]
    claw.position.copy(wrist)
    claw.rotation.set(-0.49 * stretch * (1 - grab) - 0.31 * power, s * -0.24 * (1 - stretch), s * 0.07)
    if (this.kind === 'thicket') claw.rotation.y += 0.35 * Math.sin(this.clock * 3 + s) * (1 - stretch)
  }
}
