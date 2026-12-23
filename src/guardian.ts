import { Vector3 } from 'three'
import { beastArt, type BeastKind } from './beasts'
import { Carved, ease, type Entrance, type Inks } from './carved'
import type { Pose } from './hero'
import { enraged } from './enemies'
import type { Actor, Game } from './model'
import { broken } from './model'
import { layout } from './terrain'
import { ground } from './collision'
import { TOUCHDOWN, VAULT } from './systems/tower'

const inks: Record<BeastKind, Inks> = {
  monolith: [0xff3219, 0x372034, 0xff1640],
  thicket: [0x96df39, 0x14834c, 0xff459a],
}
const sides = [-1, 1]

// Slaved to the match clock, including when a spectator joins partway
// through. Each boss comes in its own way, on the same beats: it shows
// itself during `lift`, commits during `leap` and touches down on TOUCHDOWN.
export function arrival(game: Game, boss: Actor): Entrance {
  const elapsed = VAULT - game.timer
  const lift = ease((elapsed - 0.42) / 0.91)
  const leap = ease((elapsed - 1.4) / (VAULT - TOUCHDOWN - 1.4))
  const land = Math.sin(Math.PI * ease((TOUCHDOWN - game.timer) / 0.41))
  const arc = Math.sin(Math.PI * leap)
  const at = {
    elapsed,
    lift,
    leap,
    land,
    top: 0,
    cut: [1.12, 2.76] as [number, number],
    back: 1,
    pitch: 0.47,
    gate: { x: boss.x, z: boss.z },
    x: boss.x,
    y: boss.y,
    z: boss.z,
    yaw: Math.atan2(boss.dx, boss.dz),
  }
  switch (boss.kind) {
    case 'undertow':
      // Its back rolls past the edge, then the head breaches at the camera.
      at.y += -5.2 + lift * 3.1 + leap * 2.1 + arc * 3
      at.top = lift * 1.4
      at.cut = [2.05, 2.78]
      at.back = 1.25
      at.pitch = 0.34
      return at
    case 'thicket':
      // A bulb shoulders up through the slabs and opens.
      at.y += -6 + lift * 2.6 + leap * 3.4
      // Look low enough at first to catch the face as it comes up.
      at.top = -1.9 * (1 - leap)
      at.back = 1.2
      return at
    case 'hellbox':
    case 'kingpin':
      // Its shadow comes first. It drops from the top of the tower.
      at.y += 17 * (1 - leap * leap)
      // The camera looks up to meet it and rides it down.
      at.top = Math.max(1, at.y * 0.96)
      at.cut = [2.34, 2.79]
      // Kingpin wears a tall crown.
      at.back = boss.kind === 'kingpin' ? 1.55 : 1.3
      at.pitch = 0.4 - 0.22 * (1 - leap)
      return at
    case 'bellows':
      // It sinks out of the open water above, filling as it comes.
      at.y += 9 * (1 - lift) + 3.4 * (1 - leap)
      at.yaw *= leap
      at.top = Math.max(1.4, at.y * 0.8)
      at.back = 1.35
      at.pitch = 0.36
      return at
    case 'hush':
      // No crash and no leap. It drifts down facing the team, then turns to its staff.
      at.y += 5 * (1 - lift) + 0.9 * (1 - leap)
      at.yaw *= leap
      at.top = 3.4
      return at
    case 'piggy':
      // It hops in over the edge, one bounce at a time, and lands ringing.
      at.z -= 13 * (1 - 0.35 * lift - 0.65 * leap)
      at.y += 2.6 * Math.abs(Math.sin(Math.PI * 1.5 * lift)) * (1 - leap) + arc * 3.4 - 5 * (1 - lift) ** 2
      at.top = 1.2
      at.back = 1.3
      at.pitch = 0.36
      return at
    case 'maker':
      // It rises over the rim, looks the team over and ducks back off the page.
      at.y += -4 + lift * 11 - leap * 7
      at.gate = { x: 0, z: -18 }
      at.top = 3.2 * lift
      at.cut = [1.75, 2.78]
      at.back = 1.5
      at.pitch = 0.2
      return at
  }
  // Both claws grip the actual gate until the vault.
  const gate = layout(game).walls[2]
  at.top = broken(game, gate) ? ground(game, gate) : gate.h
  at.gate = gate
  at.x = gate.x + (boss.x - gate.x) * leap
  at.y = (at.top - 4.5 + lift * 3.98) * (1 - leap) + leap * boss.y + arc * 3.1
  at.z = gate.z - 2.33 + (boss.z - gate.z + 2.33) * leap
  at.yaw *= leap
  return at
}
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
  animate(dt: number, pose: Pose = {}, actor?: Actor, entry?: Entrance) {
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
    const roar = pose.menu
      ? 0.88
      : entry
        ? entry.lift * (1 - entry.leap)
        : Math.max(strike, power, open, Math.sin(fall * Math.PI))
    const pitch = pose.menu ? 0 : entry ? -0.09 : -0.37
    const hit = pose.hit ?? 0
    const breathe = Math.sin(t * (rage ? 6 : 3.5))
    const collapse = (entry?.land ?? 0) * 0.32 + open * 0.26
    const bob = 0.029 * breathe + 0.053 * run * Math.sin(2 * stride) - collapse
    const fx = this.art.effects
    fx.hitFlash.value = Math.max(this.flash.update(dt, hit), entry?.land ? entry.land * 0.3 : 0)
    fx.shock.value = Math.min(1, Math.max(0, (this.shockTime -= dt)) * 8)
    fx.scorch.value = Math.max(pose.heat ?? 0, fx.scorch.value - dt * 1.15)
    fx.heat.value = pose.heat ?? 0
    fx.power.value = rage ? 0.22 + 0.17 * breathe : 0
    fx.pigment.value.set(0xff3700)
    const lamp = fx.palette.value[8]
    lamp.set(inks[this.kind][2])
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
    for (const s of sides) {
      const flank = bones['flank' + s]
      if (flank) {
        flank.rotation.z = s * (0.03 * breathe - 0.17 * roar - (rage ? 0.15 : 0) + open * 0.26 + fall * 0.9)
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
      }
      this.limb(s, run, stride, bob, power, strike, entry, pose.menu, actor?.monolith?.beat)
    }
    this.sink(fall)
  }
  private limb(
    s: number,
    run: number,
    stride: number,
    bob: number,
    power: number,
    strike: number,
    entry: Entrance | undefined,
    portrait = false,
    beat = 0,
  ) {
    const { wrist, shoulder, elbow, bone } = this
    const stretch = entry && this.kind === 'monolith' ? 1 - entry.leap : 0
    const grab = entry ? ease((entry.elapsed - (s > 0 ? 0.24 : 0.02)) / 0.46) : 0
    const step = Math.max(0, s * Math.cos(stride)) * run
    const height = portrait ? 0.59 : 0.36 + step * 0.29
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
    if (entry && stretch) {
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
    if (this.kind === 'thicket') claw.rotation.y += 0.35 * Math.sin(this.clock * 3 + s) * (1 - stretch)
  }
}
