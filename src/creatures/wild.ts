// The enemies on frames of their own: the Pouncer on four legs, the Arcwing on
// four wings and the Sower under its cap. Lengths are in the units of the rig.
import type { Bone, Quaternion } from 'three'
import { creatures, type Joint } from '../fighterArt'
import { mix, ramp, smooth, Spring, toward } from './creature'

type Rig = Record<Joint, Bone>
export type Motion = {
  dt: number
  clock: number
  stride: number
  moving: number
  forward: number
  beside: number
  // 0 to 1 as it winds up, and the blow out and back.
  charge: number
  strike: number
  hit: number
  // How far off the ground, and how hard it has just come down.
  air: number
  compression: number
  slope: Quaternion
}
const sides = [1, -1] as const

export class Wild {
  // What hangs behind and swings after: a tail, or a cap on its stalk.
  private readonly nod = new Spring(2.4, 0.22)
  private readonly wag = new Spring(1.9, 0.25)
  private readonly press = new Spring(3.2, 0.3)
  private beat = 0
  private leap = 0
  private last = 0
  private readonly kind: string
  constructor(kind: string) {
    this.kind = kind
  }
  animate(rig: Rig, m: Motion) {
    const turn = m.moving * 0.3 * Math.sin(m.stride)
    this.wag.to(turn - 0.5 * m.beside, m.dt)
    if (this.kind === 'arcwing') this.fly(rig, m)
    else if (this.kind === 'pouncer') this.prowl(rig, m)
    else this.waddle(rig, m)
  }

  // Short bursts of wing, a hang, then down again. It rears back with its
  // wings pinned open before it spits.
  private fly(rig: Rig, { dt, clock, forward, beside, charge, strike, hit, moving }: Motion) {
    const { chest, head, tail, armL, armR, handL, handR } = rig
    this.beat += dt * mix(17 + 7 * moving + 3 * Math.sin(clock * 1.7), 40, charge)
    const beat = Math.sin(this.beat),
      late = Math.sin(this.beat - 1)
    const deep = 0.66 * (1 - 0.86 * charge) * (1 - 0.5 * strike)
    const lift = -Math.cos(this.beat) * 0.035
    chest.position.set(
      0.05 * Math.sin(clock * 1.9),
      403 / 375 + 0.09 * Math.sin(clock * 3.1) + lift + 0.2 * charge - 0.12 * strike,
      -0.16 * charge + 0.2 * strike,
    )
    this.nod.to(0.5 * forward + 0.6 * charge - 0.8 * strike, dt)
    chest.rotation.set(
      0.42 * forward - 0.52 * charge + 0.62 * strike - 0.4 * hit,
      0.12 * Math.sin(clock * 2.3),
      -0.46 * beside + 0.05 * Math.sin(clock * 2.9) + 0.03 * charge * Math.sin(clock * 47),
    )
    head.rotation.set(
      -0.3 * forward + 0.36 * charge - 0.4 * strike,
      -0.12 * Math.sin(clock * 2.3),
      0.2 * beside + 0.2 * hit,
    )
    // The abdomen trails, and curls under when it takes aim.
    tail.rotation.set(0.7 * this.nod.x + 0.12 * late, this.wag.x * 0.6, 0.2 * beside)
    const sweep = 0.12 + deep * beat + 0.72 * charge - 1.05 * strike
    const roll = deep * 0.55 * late + 0.42 * charge - 0.2 * strike
    armL.rotation.set(0.04, sweep, roll)
    armR.rotation.set(0.04, -sweep, -roll)
    const fold = 0.34 * Math.cos(this.beat) * (1 - charge) + 0.3 * charge
    handL.rotation.set(fold * 0.35, fold, -0.25 * charge)
    handR.rotation.set(fold * 0.35, -fold, 0.25 * charge)
  }

  // A trot that opens into a bound. It sinks onto its elbows with its haunches
  // up and shuffling, then goes off like a spring.
  private prowl(rig: Rig, m: Motion) {
    const { dt, clock, forward, beside, strike, hit, compression, slope, moving } = m
    const { chest, head, tail } = rig
    const rest = creatures.pouncer
    const step = m.stride * 1.35
    const leap = (this.leap += (m.air - this.leap) * toward(20, dt))
    const crouch = smooth(m.charge * 1.25) * (1 - leap)
    const bound = ramp(moving, 0.45, 1) * (1 - leap)
    if (this.last > 0.6 && leap <= 0.6) this.press.v = -1.9
    this.last = leap
    const dip = this.press.to(0, dt)
    // Haunches settle from side to side while it picks its moment.
    const wiggle = crouch * Math.sin(clock * 15) * ramp(m.charge, 0.35, 0.8)
    const breath = Math.sin(clock * 2.4) * (1 - moving)
    const arch = bound * Math.sin(step)
    const drop =
      0.02 * breath +
      0.05 * bound * Math.cos(step) -
      0.15 * crouch -
      0.06 * strike * (1 - leap) -
      0.16 * compression +
      dip
    chest.position.fromArray(rest.chest).multiplyScalar(1 / 375)
    chest.position.y += drop
    chest.position.z += -0.1 * crouch + 0.05 * strike
    chest.position.applyQuaternion(slope)
    chest.rotation.set(
      0.16 * arch + 0.27 * crouch - 0.42 * leap * (1 - strike) + 0.3 * strike - 0.3 * hit + 0.08 * forward,
      0.07 * wiggle + 0.06 * Math.sin(step) * moving * (1 - bound),
      0.1 * wiggle - 0.16 * beside,
    )
    chest.quaternion.premultiply(slope)
    head.rotation.set(
      -0.2 * arch - 0.42 * crouch + 0.36 * leap * (1 - strike) - 0.34 * strike + 0.24 * hit + 0.04 * breath,
      -0.07 * wiggle + 0.22 * Math.sin(clock * 0.9) * (1 - moving) * (1 - crouch),
      0.12 * hit,
    )
    // The tail lashes while it waits and streams behind when it flies.
    const lash = mix(0.42, 0.85, crouch) * Math.sin(clock * mix(3.4, 9, crouch))
    tail.rotation.set(
      0.12 * breath + 0.42 * crouch - 0.2 * arch - 0.75 * leap,
      lash * (1 - leap) + this.wag.x,
      0,
    )
    for (const s of sides) {
      const [arm, hand, thigh, shin, foot] =
        s === 1
          ? [rig.armL, rig.handL, rig.thighL, rig.shinL, rig.footL]
          : [rig.armR, rig.handR, rig.thighR, rig.shinR, rig.footR]
      // Trotting, opposite corners go together. Bounding, a pair does.
      const front = mix(step + (s > 0 ? 0 : Math.PI), step + (s > 0 ? 0 : 0.5), bound)
      const back = mix(step + (s > 0 ? Math.PI : 0), step + Math.PI * 0.9 + (s > 0 ? 0.4 : 0), bound)
      const reach = mix(0.6, 0.86, bound) * moving
      const lifted = Math.max(0, Math.cos(front)) * moving
      arm.rotation.set(
        -reach * Math.sin(front) - 0.35 * lifted - 1.35 * leap + 0.9 * strike * leap - 0.72 * crouch,
        0,
        s * (0.14 * crouch + 0.1 * leap),
      )
      hand.rotation.x =
        0.8 * lifted + 0.62 * crouch + 0.55 * leap * (1 - strike) - 0.3 * strike + 0.12 * reach
      const bent = Math.max(0, Math.cos(back)) * moving
      thigh.position.fromArray(s === 1 ? rest.thighL : rest.thighR).multiplyScalar(1 / 375)
      thigh.position.y += 0.4 * drop + 0.05 * crouch + 0.04 * bent
      thigh.position.x += 0.025 * wiggle
      thigh.position.applyQuaternion(slope)
      thigh.rotation.set(
        -reach * Math.sin(back) - 0.3 * bent + 0.95 * leap - 0.45 * crouch,
        0,
        s * 0.1 * crouch,
      )
      shin.rotation.x = 0.7 * bent + 0.42 * crouch + 0.2 * leap
      foot.rotation.x = -thigh.rotation.x - shin.rotation.x + 0.5 * bent + 0.85 * leap
      thigh.quaternion.premultiply(slope)
    }
  }

  // Too much cap for its legs: it tips from foot to foot and the cap arrives
  // late. To throw it squats under the cap, then pops up tall.
  private waddle(rig: Rig, m: Motion) {
    const { dt, clock, forward, charge, strike, hit, compression, slope, moving } = m
    const { chest, head, tail } = rig
    const rest = creatures[this.kind]
    const step = m.stride * 1.17
    const stride = Math.sin(step) * moving,
      up = Math.abs(Math.cos(step)) * moving
    const breath = Math.sin(clock * 2.6) * (1 - moving)
    const squat = smooth(charge * 1.2)
    const drop = 0.014 * breath + 0.06 * up - 0.13 * squat + 0.12 * strike - 0.15 * compression - 0.05 * hit
    // The cap is heavy. Every change of height or tilt reaches it a beat after.
    this.nod.to(0.34 * squat - 0.5 * strike + 0.5 * hit + 0.1 * forward + 0.18 * up, dt)
    this.press.to(-0.3 * stride, dt)
    chest.position.fromArray(rest.chest).multiplyScalar(1 / 375)
    chest.position.y += drop
    chest.position.applyQuaternion(slope)
    chest.rotation.set(
      0.1 * forward + 0.18 * squat - 0.12 * strike - 0.28 * hit,
      0.14 * stride,
      0.25 * stride + 0.02 * squat * Math.sin(clock * 41),
    )
    chest.quaternion.premultiply(slope)
    head.rotation.set(
      this.nod.x - 0.12 * forward - 0.1 * squat,
      -0.1 * stride + 0.1 * Math.sin(clock * 0.8),
      this.press.x - 0.16 * stride,
    )
    tail.rotation.set(0.17 * breath - 0.3 * squat + 0.4 * strike, 0.3 * Math.sin(clock * 3.2) + this.wag.x, 0)
    for (const s of sides) {
      const [arm, hand, thigh, shin, foot] =
        s === 1
          ? [rig.armL, rig.handL, rig.thighL, rig.shinL, rig.footL]
          : [rig.armR, rig.handR, rig.thighR, rig.shinR, rig.footR]
      const swing = stride * s
      const bent = Math.max(0, s * Math.cos(step)) * moving + 0.55 * compression + 0.5 * squat
      thigh.position.fromArray(s === 1 ? rest.thighL : rest.thighR).multiplyScalar(1 / 375)
      thigh.position.y += 0.4 * drop + 0.04 * bent
      thigh.position.applyQuaternion(slope)
      thigh.rotation.set(0.62 * swing - 0.35 * squat, 0, s * (0.05 + 0.1 * squat))
      shin.rotation.x = 0.5 * bent
      foot.rotation.x = -thigh.rotation.x - shin.rotation.x + 0.3 * Math.max(0, s * Math.cos(step)) * moving
      thigh.quaternion.premultiply(slope)
      // Hands out for balance, up under the cap, then thrown wide.
      arm.rotation.set(
        -0.5 * swing - 2.0 * squat - 1.5 * strike,
        0.3 * s * strike,
        s * (0.24 + 0.12 * up + 0.5 * squat - 0.1 * strike),
      )
      hand.rotation.x = 0.14 * breath - 0.5 * squat + 0.6 * strike
    }
  }
}
