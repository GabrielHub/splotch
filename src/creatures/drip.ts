// A Drip: ink that got loose in a paint tin. The tin is all it has to stand
// on, so it hops, and what's inside slops about a moment late.
import { Vector3 } from 'three'
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { CORE, CORE2, INK, Sculpt, STEEL, VISOR, WHITE, type Bend } from '../sculpt'
import { clamp, Creature, Lag, mix, Spring, toward } from './creature'
import { eyes, glove } from './parts'

const TAU = Math.PI * 2
const LIP = 0.62
const smooth = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const ARM = 0.25,
  FORE = 0.24

function carve() {
  const m = new Sculpt()
  m.joint('tin', [0, 0, 0])
  m.turned(
    STEEL,
    [
      [0, 0.4],
      [0.05, 0.45],
      [LIP - 0.04, 0.58],
    ],
    { n: 10 },
  )
  // The label, torn, and the rolled lip.
  m.shell(
    [WHITE, 0.98],
    [
      [0.17, 0.5],
      [0.44, 0.56],
    ],
    -0.9,
    0.9,
    { n: 4, thick: 0.03 },
  )
  m.sign(CORE, dash, { at: [0, 0.3, 0.515], turn: [-0.2, 0, 0], size: 0.24, deep: 0.03, line: 0.008 })
  m.turned(
    STEEL,
    [
      [LIP - 0.05, 0.6],
      [LIP - 0.02, 0.64],
      [LIP + 0.02, 0.64],
      [LIP + 0.04, 0.6],
    ],
    { n: 10 },
  )
  // Its wire handle, hanging down the back.
  m.joint('handle', [0, LIP - 0.04, 0], 'tin')
  m.limb(
    INK,
    [0, 0.2, 0.4, 0.6, 0.8, 1].map((k): [number, number, number, number] => {
      const a = Math.PI * k
      return [0.655 * Math.cos(a), LIP - 0.04, -0.7 * Math.sin(a), 0.028]
    }),
    { n: 5, line: 0 },
  )
  m.block([CORE2, 1], [0, LIP - 0.09, -0.7], [0.26, 0.1, 0.1], { bevel: 0.2 })
  m.joint('body', [0, LIP - 0.12, 0], 'tin')
  m.joint('neck', [0, 1.06, 0], 'body')
  m.joint('tip', [0, 1.36, -0.05], 'neck')
  // One skin from the tin to the curl of its tip.
  const bend: Bend = (p) =>
    p.y < 1.2 ? ['neck', smooth((p.y - 0.8) / 0.4)] : ['tip', smooth((p.y - 1.24) / 0.24)]
  const ring = (y: number, z: number, r: number, squash = 1) =>
    Array.from({ length: 10 }, (_, i): [number, number, number] => {
      const u = ((i + 0.5) / 10) * TAU
      return [Math.sin(u) * r, y, Math.cos(u) * r * squash + z]
    })
  m.on('body')
  m.loft([ring(0.5, 0, 0.5), ring(0.72, 0, 0.58), ring(0.95, 0, 0.55), ring(1.12, -0.01, 0.44)], CORE, {
    bend: (p) => ['neck', smooth((p.y - 0.8) / 0.4)],
  })
  m.on('neck')
  m.loft(
    [
      ring(1.08, -0.01, 0.45),
      ring(1.26, -0.03, 0.3),
      ring(1.44, -0.08, 0.17),
      ring(1.6, -0.2, 0.1),
      [[0, 1.66, -0.42]],
    ],
    CORE,
    { bend: (p) => (p.y < 1.2 ? ['neck', 0] : bend(p)) },
  )
  // Ink has run over the lip and set there.
  m.on('tin')
  for (const [a, long, w] of [
    [1.25, 0.24, 0.1],
    [2.2, 0.36, 0.12],
    [-1.4, 0.3, 0.11],
    [-2.5, 0.2, 0.1],
  ])
    m.at([Math.sin(a) * 0.61, LIP + 0.05, Math.cos(a) * 0.61], [0, a, 0], () =>
      m.limb(
        CORE,
        [
          [0, 0, -0.06, w],
          [0, -0.06, 0.03, w],
          [0, -long * 0.7, 0, w * 0.8],
          [0, -long, -0.03, w * 0.55],
        ],
        { n: 6, flat: 0.7 },
      ),
    )
  m.on('body')
  m.shell(
    VISOR,
    [
      [0.75, 0.56],
      [0.82, 0.63],
      [0.98, 0.61],
      [1.05, 0.52],
    ],
    -0.85,
    0.85,
    { n: 4, thick: 0.12 },
  )
  m.joint('eyes', [0, 0.9, 0.6], 'body')
  eyes(m, 'bar', 0.2, 0.9, 0.6, 0.2, [0.05, 0.32, 0.16])
  m.both((side) => {
    const [x, y, z] = [0.52, 0.86, 0.02]
    m.joint('arm' + side, [x, y, z], 'body')
    m.joint('fore' + side, [x, y - ARM, z], 'arm' + side)
    m.joint('hand' + side, [x, y - ARM - FORE, z], 'fore' + side)
    m.on('arm' + side)
    m.at([x, y, z], [0, 0, 0], () => {
      m.limb(
        CORE,
        [
          [0, 0.02, 0, 0.13],
          [0, -ARM + 0.06, 0, 0.1],
          [0, -ARM - 0.06, 0, 0.1],
          [0, -ARM - FORE, 0, 0.12],
        ],
        { n: 6, bend: (p) => ['fore' + side, smooth((y - ARM + 0.07 - p.y) / 0.14)] },
      )
      m.at([0, -ARM - FORE, 0], [0, 0, 0], () => glove(m, [CORE2, 1], side, 'hand' + side, 0.5))
    })
  })
  return m.finish()
}
const dash: [number, number][] = [
  [0, 0.5],
  [0.3, 0],
  [0.32, -0.22],
  [0.14, -0.42],
  [-0.14, -0.42],
  [-0.32, -0.22],
  [-0.3, 0],
]

let cast: ReturnType<typeof carve> | undefined
const LIMBS = {
  1: ['arm1', 'fore1', 'hand1'],
  [-1]: ['arm-1', 'fore-1', 'hand-1'],
} as const
const goal = new Vector3(),
  pole = new Vector3()

export class Drip extends Creature {
  private readonly slop = new Lag(2.1, 0.2)
  private readonly top = new Lag(2.8, 0.22)
  private readonly wire = new Spring(2.4, 0.12)
  private readonly press = new Spring(4, 0.28)
  private hop = 0
  private air = 0
  private pace = 0
  private wind = 0
  private struck = 0
  constructor() {
    super([0x3fb7ea, 0x2a3f8f, 0xfaffff, 0x24407f, 0x2a3f8f, 0xfaffff], (cast ??= carve()))
    this.art.effects.palette.value[STEEL].set(0xb9b4c2)
    this.art.effects.grain.value = 40
    this.animate(0)
  }
  attack(heavy: boolean) {
    super.attack(heavy)
    this.press.v += 3
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, _rig?: Rig) {
    const fall = this.begin(dt, pose)
    const t = this.clock + (actor ? Number(actor.id.slice(4)) * 1.7 || 0 : 0)
    this.relax()
    const { tin, handle, body, neck, tip, eyes } = this.bone
    const speed = pose.speed ?? 0
    this.pace += (clamp(speed * 0.45) - this.pace) * toward(9, dt)
    const run = this.pace

    // Hops: long in the air, a short beat on the ground, more of them the faster it goes.
    const before = this.hop % 1
    this.hop += dt * (1.1 + 0.55 * Math.min(speed, 4)) * (run > 0.03 ? 1 : 0)
    if (run <= 0.03 && before > 0) this.hop = before + dt * 2.2 >= 1 ? 0 : before + dt * 2.2
    const beat = this.hop % 1
    const up = beat < 0.24 ? 0 : Math.sin((Math.PI * (beat - 0.24)) / 0.76)
    if (this.air > 0.05 && beat < before) {
      this.press.v -= 2.6 + 2.2 * run
      this.wire.v += 7
    }
    this.air = up
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) {
      this.press.v -= 3.4
      this.wire.v += 6
    }
    this.struck = hit

    const winding = actor?.attack ? clamp(actor.charge || 0.6) : 0
    this.wind += (winding - this.wind) * toward(winding ? 11 : 22, dt)
    const wind = this.wind
    const strike = this.attackTime < 0.42 ? 1 - smooth(this.attackTime / 0.42) : 0
    // Coiled down before each jump and before it swings.
    const crouch = beat < 0.24 ? Math.sin((Math.PI * beat) / 0.24) * run : 0
    const give = this.press.to(0, dt) - 0.1 * crouch - 0.05 * wind
    const breath = 0.018 * Math.sin(t * 2.6)

    const size = this.root.scale.x || 1
    tin.position.y = 0.34 * up * (0.35 + 0.65 * run)
    const roll = 0.13 * run * Math.sin(Math.PI * this.hop)
    tin.rotation.set(0.3 * run * (0.5 - beat) * up - 0.18 * wind + 0.34 * strike, 0, roll)
    // Tipped, the tin stands on its rim.
    tin.position.y += 0.42 * (Math.abs(Math.sin(tin.rotation.x)) + Math.abs(Math.sin(tin.rotation.z)))
    handle.rotation.x = -clamp(0.75 + this.wire.to(0, dt) * 0.35 + 0.3 * up, 0.1, 1.05)

    const tall = 1 + clamp(give, -0.3, 0.3) + breath + 0.1 * up + 0.1 * wind
    body.scale.set(1 / Math.sqrt(tall), tall, 1 / Math.sqrt(tall))
    body.rotation.x = 0.1 * run - 0.22 * wind + 0.42 * strike
    body.position.y += 0.05 * up

    this.root.updateMatrixWorld(true)
    this.slop.follow(neck, dt, 0.5 * size)
    this.top.follow(tip, dt, 0.5 * size)
    neck.rotation.set(
      clamp((this.slop.z / size) * 1.8, -0.55, 0.55) + 0.05 * Math.sin(t * 2.1),
      0,
      clamp((-this.slop.x / size) * 1.8, -0.55, 0.55) + 0.05 * Math.sin(t * 1.6),
    )
    tip.rotation.set(
      clamp((this.top.z / size) * 2.6, -0.9, 0.9) - 0.4 * strike,
      0,
      clamp((-this.top.x / size) * 2.6, -0.9, 0.9) + 0.1 * Math.sin(t * 2.7),
    )
    const blink = 1 - 0.92 * clamp(1 - Math.abs(((t % 3.9) - 3.7) / 0.07))
    eyes.scale.set(1 + 0.15 * wind, (1 + 0.9 * wind + 0.5 * hit) * blink, 1)
    eyes.position.y += 0.015 * Math.sin(t * 1.1)

    for (const s of [1, -1] as const) {
      // Out for balance as it hops, up behind to swing, then both down in front.
      const w = Math.sin(TAU * this.hop * 0.5 + (s > 0 ? 0 : 1.2))
      goal.set(
        s * mix(0.84 + 0.08 * up, 0.62, Math.max(wind, strike)),
        LIP + 0.1 + 0.2 * up + 0.05 * w * run + tin.position.y * 0.6,
        0.2 + 0.1 * w * run,
      )
      if (wind > 0.01) goal.lerp(pole.set(s * 0.6, 1.42 + tin.position.y, -0.12), wind)
      if (strike > 0.01)
        goal.lerp(
          pole.set(s * 0.3, 0.5, 0.86),
          smooth(strike * 1.8) * (this.attackTime < 0.07 ? this.attackTime / 0.07 : 1),
        )
      goal.y = Math.max(goal.y, 0.5)
      pole.set(s, 0.1, -0.5)
      this.reach(LIMBS[s], goal, pole)
      this.bone['grip' + s].rotation.x = mix(0.5, 1.2, Math.max(wind, strike))
      this.bone['tips' + s].rotation.x = mix(0.6, 1.4, Math.max(wind, strike))
    }
    this.art.effects.palette.value[8].set(0xfaffff).multiplyScalar(1 - fall)
    // Felled, it empties out where it stood.
    this.sink(fall, 0)
  }
}
