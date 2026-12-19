import { Bone, Box3, Group, Skeleton, SkinnedMesh, Vector3, type Mesh, type Material } from 'three'
import { beastArt } from './beasts'
import { inkMaterial } from './fighterArt'
import { outline, outlineKey } from './outline'
import type { Pose } from './hero'
import { enraged, type BossKind } from './enemies'
import type { Actor, Game } from './model'
import { broken } from './model'
import { layout } from './terrain'
import { ground } from './collision'
import { TOUCHDOWN, VAULT } from './systems/tower'

const inks: Record<BossKind, [number, number, number]> = {
  monolith: [0xff3219, 0x372034, 0xff1640],
  overprint: [0xfe3579, 0x512158, 0x61fff3],
  kiln: [0xaf3725, 0x51323c, 0xff911c],
  dynamo: [0xffb515, 0x243159, 0xfffb64],
  thicket: [0x96df39, 0x14834c, 0xff459a],
}
const up = new Vector3(0, 1, 0),
  link = new Vector3()
const sides = [-1, 1]
const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

// Slaved to the match clock, including when a spectator joins partway
// through the climb. Both claws grip the actual gate until the vault.
export function arrival(game: Game, boss: Actor) {
  const gate = layout(game).walls[2]
  const top = broken(game, gate) ? ground(game, gate) : gate.h
  const elapsed = VAULT - game.timer
  const lift = ease((elapsed - 0.42) / 0.91)
  const leap = ease((elapsed - 1.4) / (VAULT - TOUCHDOWN - 1.4))
  const land = Math.sin(Math.PI * ease((TOUCHDOWN - game.timer) / 0.41))
  return {
    elapsed,
    lift,
    leap,
    land,
    top,
    gate,
    x: gate.x + (boss.x - gate.x) * leap,
    y: (top - 4.5 + lift * 3.98) * (1 - leap) + leap * boss.y + Math.sin(Math.PI * leap) * 3.1,
    z: gate.z - 2.33 + (boss.z - gate.z + 2.33) * leap,
    yaw: Math.atan2(boss.dx, boss.dz) * leap,
  }
}
type Entrance = ReturnType<typeof arrival>
export class Guardian {
  readonly root = new Group()
  private readonly skin: SkinnedMesh
  private readonly bone: Record<string, Bone> = {}
  private readonly pivots
  private readonly art
  private contour?: Mesh
  private clock = 0
  private stride = 0
  private attackTime = 1
  private shockTime = 0
  private dead = -1
  private heavy = false
  private readonly elbow = new Vector3()
  private readonly wrist = new Vector3()
  private readonly shoulder = new Vector3()
  readonly kind: BossKind
  constructor(kind: BossKind) {
    this.kind = kind
    this.art = inkMaterial(...inks[kind])
    const { geometry, pivots } = beastArt(kind)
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
    this.animate(0)
  }
  standOut() {
    this.contour = outline(this.skin, outlineKey(), true)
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
  private aim(b: Bone, a: Vector3, end: Vector3) {
    b.position.copy(a)
    link.subVectors(end, a)
    b.scale.y = link.length()
    b.quaternion.setFromUnitVectors(up, link.normalize())
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, entry?: Entrance) {
    const t = (this.clock += dt)
    const stride = (this.stride += dt * (pose.speed ?? 0) * 2.6)
    const hovering = this.kind === 'overprint' || this.kind === 'dynamo'
    const run = Math.min(1, (pose.speed ?? 0) * 0.32)
    const strike = 1 - ease((this.attackTime += dt) / (this.heavy ? 0.52 : 0.32))
    const open = actor?.stun ? 1 : 0
    const rage = !!actor && enraged(actor)
    const hiss = actor?.brood && actor.brood.sent > 0 ? 1 : 0
    const power = Math.max(
      pose.charge ?? 0,
      hiss,
      actor?.kiln?.firing ||
        actor?.kiln?.vent ||
        actor?.monolith?.rake ||
        actor?.overprint?.pulse ||
        actor?.thicket?.thorns === 2
        ? 1
        : 0,
      actor?.dynamo?.beam ? 0.9 : 0,
    )
    const fall = this.dead >= 0 ? ease((this.dead += dt) / 1.45) : 0
    const roar = pose.menu
      ? 0.88
      : entry
        ? entry.lift * (1 - entry.leap)
        : Math.max(strike, power, open, Math.sin(fall * Math.PI))
    const pitch = pose.menu ? 0 : entry ? -0.09 : -0.37
    const hit = pose.hit ?? 0
    const breathe = Math.sin(t * (rage ? 6 : 3.5))
    const collapse = (entry?.land ?? 0) * 0.32 + open * 0.26
    const bob =
      (hovering ? 0.16 : 0) +
      (hovering ? 0.093 : 0.029) * breathe +
      0.053 * run * Math.sin(2 * stride) -
      collapse
    const fx = this.art.effects
    fx.hitFlash.value = Math.max(
      hit,
      entry?.land ? entry.land * 0.3 : 0,
      pose.glare ? 0.27 + 0.18 * breathe : 0,
    )
    fx.shock.value = Math.min(1, Math.max(0, (this.shockTime -= dt)) * 8)
    fx.scorch.value = Math.max(pose.heat ?? 0, fx.scorch.value - dt * 1.15)
    fx.heat.value = pose.heat ?? 0
    fx.power.value = rage ? 0.22 + 0.17 * breathe : 0
    fx.pigment.value.set(0xff3700)
    const lamp = fx.palette.value[8]
    lamp.set(inks[this.kind][2])
    if (this.kind === 'kiln')
      lamp
        .set(actor?.kiln?.shock ? 0x92e7ff : pose.glare ? 0xffffff : 0xff631b)
        .lerp(fx.palette.value[7], (pose.gauge ?? 0) * 0.7)
    lamp.multiplyScalar(1 - fall)
    const bones = this.bone
    for (const key in bones) {
      const b = bones[key]
      b.position.fromArray(this.pivots[key])
      b.position.y += bob
      b.rotation.set(0, 0, 0)
    }
    bones.body.rotation.x = 0.08 * strike - 0.08 * hit
    bones.mask.rotation.x = pitch - 0.18 * roar + 0.18 * strike + 0.028 * breathe + 0.31 * open + fall * 0.72
    bones.mask.position.z += 0.12 * strike - 0.065 * power
    if (bones.jaw) bones.jaw.rotation.x = 0.045 + 0.31 * roar + 0.025 * breathe
    if (bones.tail) bones.tail.rotation.y = 0.31 * Math.sin(t * 2.5)
    if (bones.wheel0) {
      for (let i = 0; i < 2; i++) {
        const ring = bones['wheel' + i]
        const flip = actor?.overprint?.beat === 2 ? 1.35 : 0
        ring.rotation.set(
          pitch,
          0,
          (i ? -1 : 1) * (t * (0.32 + i * 0.24) + roar * 0.61 + flip + fall * 2),
          'XYZ',
        )
        ring.scale.setScalar(1 + 0.07 * roar + (rage ? 0.08 : 0))
      }
    }
    for (const s of sides) {
      const flank = bones['flank' + s]
      if (flank) {
        const flap = this.kind === 'dynamo' ? 0.25 * Math.sin(t * 4) : 0.03 * breathe
        flank.rotation.z = s * (flap - 0.17 * roar - (rage ? 0.15 : 0) + open * 0.26 + fall * 0.9)
        if (this.kind === 'thicket') {
          flank.position.x += s * roar * 0.24
          flank.position.z += strike * 0.29
        }
        if (this.kind === 'dynamo')
          flank.rotation.y = -s * (power * 0.44 + (entry ? Math.sin(Math.PI * entry.leap) * 0.8 : 0))
        flank.rotation.x = this.kind === 'thicket' ? pitch + 0.09 * Math.cos(t * 3 + s) : 0.07 * roar
      }
      const tusk = bones['tusk' + s]
      if (tusk) tusk.rotation.y = s * (roar * 0.36 + 0.04 * breathe)
      for (let i = 0; i < 3; i++) {
        const tendril = bones['tendril' + s + ':' + i]
        if (tendril) tendril.rotation.x = 0.38 * Math.sin(3 * t + i + s) + power * 0.34
        const leg = bones['leg' + s + ':' + i]
        if (!leg) continue
        leg.position.y -= bob
        const step = s * (i ? 1 : -1)
        leg.rotation.y = run * 0.34 * Math.sin(stride) * step
        leg.rotation.z = run * 0.3 * s * Math.max(0, Math.cos(stride) * step) + s * fall * 1.4
      }
      this.limb(s, run, stride, bob, power, strike, entry, hovering, pose.menu, actor?.monolith?.beat)
    }
    if (this.dead >= 0) {
      this.skin.rotation.z = fall * 0.62
      this.skin.position.y = -fall * 1.85
      this.skin.visible = fall < 1
      this.skin.scale.setScalar(Math.max(0.001, 1 - ease((fall - 0.33) / 0.66)))
      if (this.contour) {
        this.contour.visible = false
      }
    }
  }
  private limb(
    s: number,
    run: number,
    stride: number,
    bob: number,
    power: number,
    strike: number,
    entry: Entrance | undefined,
    hover: boolean,
    portrait = false,
    beat = 0,
  ) {
    const { wrist, shoulder, elbow, bone } = this
    const stretch = entry ? 1 - entry.leap : 0
    const grab = entry ? ease((entry.elapsed - (s > 0 ? 0.24 : 0.02)) / 0.46) : 0
    const step = Math.max(0, s * Math.cos(stride)) * run
    const height = portrait ? 0.59 : hover ? 0.54 + bob : 0.36 + step * 0.29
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
    if (entry) {
      wrist.y +=
        ((entry.top - entry.y) / this.root.scale.y +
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
    if (this.kind === 'overprint') {
      claw.rotation.z += s * (this.clock * 1.7 + strike * 1.3) * (1 - stretch)
      claw.rotation.x -= 0.36 * (1 - stretch)
    }
    if (this.kind === 'thicket') claw.rotation.y += 0.35 * Math.sin(this.clock * 3 + s) * (1 - stretch)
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
