// Hellbox: the furnace broken type is melted down in, stood on its own four
// stamps. The iron glows as it takes heat and splits when it is quenched.
import { Color, Vector3 } from 'three'
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { CLOTH, CORE, CORE2, GLOW, GLOW2, INK, Sculpt, STEEL, VISOR } from '../sculpt'
import { HELLBOX } from '../systems/bosses/hellbox'
import { clamp, Creature, Lag, mix, Plant, ramp, smooth, Spring, toward } from './creature'
import { eyes, glyphs } from './parts'

const IRON = 0x5b6178,
  FIRE = 0xff7a1c,
  TYPE = 0xe9e2d2,
  CRACK = 0xffc24a
// The foot of the box over the floor, as it stands.
const FLOOR = 0.7
// Where the front stamps and the back feet are put down.
const FRONT = { x: 1.42, z: 0.78, top: 0.84 },
  REAR = { x: 0.78, z: -0.72, top: 0.36 }
const UPPER = 0.56,
  LOWER = 0.52
const THIGH = 0.3,
  SHIN = 0.3
const sides = [1, -1] as const

const HEAP: readonly [
  x: number,
  y: number,
  z: number,
  size: number,
  yaw: number,
  roll: number,
  letter: string,
][] = [
  [-0.5, 1.16, 0.32, 0.5, 0.3, 0.2, 'E'],
  [0.08, 1.2, 0.38, 0.54, -0.2, -0.14, 'H'],
  [0.58, 1.14, 0.22, 0.46, 0.35, 0.3, 'T'],
  [-0.24, 1.44, -0.06, 0.52, -0.3, 0.1, 'T'],
  [0.4, 1.46, -0.1, 0.5, 0.2, -0.25, 'E'],
]
const crack = (points: [number, number][]) => {
  const w = 0.045
  return [
    ...points.map(([x, y]) => [x + w, y] as [number, number]),
    ...points.map(([x, y]) => [x - w, y] as [number, number]).reverse(),
  ]
}

function carve() {
  const m = new Sculpt()
  m.joint('box', [0, FLOOR, 0])
  m.at([0, FLOOR, 0], [0, 0, 0], () => {
    m.block(CORE, [0, 0, 0], [1.75, 1.15, 1.35], { bevel: 0.12, top: 1.12 })
    // Straps at the foot and the rim, with rivets.
    for (const y of [0.06, 0.95])
      m.block(CLOTH, [0, y, 0], [1.96 + y * 0.14, 0.2, 1.55 + y * 0.14], { bevel: 0.12 })
    m.both(() => {
      m.block(CLOTH, [0.72, 0.1, 0.7], [0.24, 0.9, 0.16], { bevel: 0.2, turn: [0.06, 0, 0] })
      m.block(CLOTH, [0.72, 0.1, -0.72], [0.24, 0.9, 0.16], { bevel: 0.2, turn: [-0.06, 0, 0] })
      m.block(CLOTH, [0.93, 0.1, 0], [0.16, 0.9, 0.24], { bevel: 0.2, turn: [0, 0, -0.06] })
      for (const y of [0.16, 1.05])
        for (const x of [0.32, 0.86])
          m.block(STEEL, [x, y - 0.05, 0.8 + (y > 1 ? 0.06 : 0)], [0.1, 0.1, 0.07], { bevel: 0.3 })
    })
    // The mouth of the furnace, with its grate for teeth.
    m.sign(
      VISOR,
      [
        [-0.56, -0.3],
        [0.56, -0.3],
        [0.62, 0.3],
        [-0.62, 0.3],
      ],
      { at: [0, 0.56, 0.72], turn: [-0.05, 0, 0], deep: 0.06, line: 0.02 },
    )
    m.joint('glare', [0, 0.64, 0.8], 'box')
    eyes(m, 'slash', 0.27, 0.64, 0.79, 0.4)
    m.joint('dazed', [0, 0.64, 0.8], 'box')
    eyes(m, 'cross', 0.27, 0.62, 0.79, 0.3)
    m.joint('fire', [0, 0.27, 0.79], 'box')
    for (let i = 0; i < 5; i++)
      m.sign(
        GLOW,
        [
          [-0.1, 0],
          [0.1, 0],
          [0.02, 0.13 + (i % 2) * 0.08],
        ],
        { at: [-0.4 + i * 0.2, 0.27, 0.79] },
      )
    // What the quenching opens up. Shut until then.
    m.joint('crack', [0, 0.5, 0], 'box')
    m.sign(
      GLOW2,
      crack([
        [-0.72, 1.12],
        [-0.6, 0.86],
        [-0.76, 0.66],
        [-0.62, 0.42],
        [-0.78, 0.2],
        [-0.68, 0.02],
      ]),
      { at: [0, 0, 0.83] },
    )
    m.sign(
      GLOW2,
      crack([
        [0.5, 1.14],
        [0.7, 0.9],
        [0.6, 0.72],
        [0.8, 0.5],
        [0.7, 0.3],
      ]),
      { at: [0, 0, 0.85] },
    )
    m.both(() =>
      m.sign(
        GLOW2,
        crack([
          [-0.3, 1.1],
          [-0.42, 0.8],
          [-0.22, 0.6],
          [-0.36, 0.3],
          [-0.2, 0.05],
        ]),
        {
          at: [1.03, 0, 0],
          turn: [0, Math.PI / 2, 0],
        },
      ),
    )
    m.sign(
      GLOW2,
      crack([
        [-0.2, 1.1],
        [0.1, 0.8],
        [-0.1, 0.5],
        [0.16, 0.2],
      ]),
      { at: [0, 0, -0.85], turn: [0, Math.PI, 0] },
    )
    // Melt under the heap, lit from below.
    m.on('box')
    m.block([GLOW, 0.9], [0, 1.1, 0], [1.5, 0.08, 1.1], { line: 0 })
    HEAP.forEach(([x, y, z, s, yaw, roll, letter], i) => {
      m.joint('type' + i, [x, y, z], 'box')
      m.at([x, y - s * 0.4, z], [-0.35, yaw, roll], () => {
        m.block([CORE2, 1], [0, 0, 0], [s, s, s], { bevel: 0.08 })
        m.sign(INK, glyphs[letter], { at: [0, s / 2, s / 2], size: s * 0.7, deep: 0.03 })
      })
    })
    // The lid is a jaw, hinged at the back.
    m.joint('lid', [0, 1.2, -0.72], 'box')
    m.at([0, 1.2, -0.72], [0, 0, 0], () => {
      m.block(CLOTH, [0, 0, 0.75], [2.0, 0.22, 1.56], { bevel: 0.12 })
      m.block(CORE, [0, 0.2, 0.72], [1.5, 0.16, 1.05], { bevel: 0.2 })
      m.both(() => m.block(STEEL, [0.6, -0.06, -0.06], [0.3, 0.24, 0.24], { bevel: 0.25 }))
      m.block(STEEL, [0, 0.34, 0.95], [0.6, 0.1, 0.14], { bevel: 0.2 })
      // Hasps, bitten off when it burst its locks.
      for (const x of [-0.6, 0, 0.6]) {
        m.block(STEEL, [x, -0.16, 1.47], [0.26, 0.3, 0.12], { bevel: 0.2 })
        m.limb(
          [STEEL, 1.1],
          [
            [x - 0.05, -0.12, 1.48, 0.09],
            [x - 0.05, -0.3, 1.5, 0],
          ],
          { n: 4 },
        )
      }
    })
    m.on('box')
    m.limb(STEEL, [
      [0.62, 0.9, -0.82, 0.17],
      [0.66, 1.9, -0.92, 0.16],
    ])
    m.limb(CLOTH, [
      [0.655, 1.82, -0.91, 0.22],
      [0.665, 1.98, -0.93, 0.22],
    ])
    // A chain with the key that locks type into its frame.
    m.joint('chain', [-0.98, 0.98, 0.5], 'box')
    for (let i = 0; i < 3; i++)
      m.block(STEEL, [-1.03, 0.82 - i * 0.14, 0.5], i % 2 ? [0.05, 0.17, 0.12] : [0.12, 0.17, 0.05], {
        bevel: 0.25,
      })
    m.joint('key', [-1.03, 0.54, 0.5], 'chain')
    m.block([GLOW2, 0.92], [-1.03, 0.24, 0.5], [0.09, 0.3, 0.09], { bevel: 0.2 })
    m.block([GLOW2, 0.92], [-1.03, 0.2, 0.5], [0.3, 0.09, 0.1], { bevel: 0.2 })
  })
  m.both((side) => {
    // Arms: two pistons and a block of type each.
    const [x, y, z] = [0.98, FLOOR + 0.78, 0.28]
    m.joint('arm' + side, [x, y, z], 'box')
    m.joint('fore' + side, [x, y - UPPER, z], 'arm' + side)
    m.joint('hand' + side, [x, y - UPPER - LOWER, z], 'fore' + side)
    m.at([x, y, z], [0, 0, 0], () => {
      m.on('arm' + side)
      m.lump(CLOTH, [0, 0, 0], [0.33, 0.33, 0.33], { n: 8 })
      m.limb(CORE, [
        [0, -0.1, 0, 0.22],
        [0, -UPPER, 0, 0.24],
      ])
      m.on('fore' + side)
      m.lump(CLOTH, [0, -UPPER, 0], [0.27, 0.27, 0.27], { n: 8 })
      m.limb(STEEL, [
        [0, -UPPER - 0.1, 0, 0.17],
        [0, -UPPER - LOWER, 0, 0.17],
      ])
      m.on('hand' + side)
      m.at([0, -UPPER - LOWER - FRONT.top, 0], [0, 0.12, 0], () => {
        m.block([CORE2, 1], [0, 0, 0], [0.88, 0.76, 0.88], { bevel: 0.08 })
        m.block(CLOTH, [0, 0.71, 0], [0.7, 0.18, 0.7], {})
        const letter = side > 0 ? 'H' : 'T'
        m.sign(INK, glyphs[letter], { at: [0, 0.38, 0.44], size: 0.6, deep: 0.04 })
        // It prints with its sole.
        m.sign(INK, glyphs[letter], { at: [0, 0.0, 0], turn: [Math.PI / 2, 0, 0], size: 0.6, deep: 0.03 })
      })
    })
    const [hx, hy, hz] = [0.64, FLOOR + 0.1, -0.56]
    m.joint('hip' + side, [hx, hy, hz], 'box')
    m.joint('knee' + side, [hx, hy - THIGH, hz], 'hip' + side)
    m.joint('foot' + side, [hx, hy - THIGH - SHIN, hz], 'knee' + side)
    m.at([hx, hy, hz], [0, 0, 0], () => {
      m.on('hip' + side)
      m.limb(CLOTH, [
        [0, 0.05, 0, 0.22],
        [0, -THIGH - 0.06, 0, 0.19],
      ])
      m.on('knee' + side)
      m.limb(STEEL, [
        [0, -THIGH + 0.04, 0, 0.14],
        [0, -THIGH - SHIN, 0, 0.14],
      ])
      m.on('foot' + side)
      m.block(CLOTH, [0, -THIGH - SHIN - REAR.top, 0], [0.56, 0.4, 0.56], { top: 0.8 })
    })
  })
  return m.finish()
}

let cast: ReturnType<typeof carve> | undefined
const ARMS = { 1: ['arm1', 'fore1', 'hand1'], [-1]: ['arm-1', 'fore-1', 'hand-1'] } as const
const LEGS = { 1: ['hip1', 'knee1', 'foot1'], [-1]: ['hip-1', 'knee-1', 'foot-1'] } as const
const home = new Vector3(),
  goal = new Vector3(),
  other = new Vector3(),
  pole = new Vector3()
const tint = new Color()

export class Hellbox extends Creature {
  private readonly press = new Spring(2.8, 0.3)
  private readonly lid = new Spring(3.2, 0.24)
  private readonly rock = new Spring(1.9, 0.2)
  private readonly heap = HEAP.map((_, i) => new Spring(2.1 + 0.35 * i, 0.16))
  private readonly chain = new Lag(1.6, 0.18)
  private readonly quoin = new Lag(2.4, 0.18)
  private readonly feet = [new Plant(), new Plant(), new Plant(), new Plant()]
  private length = 1
  private last = 0
  private air = 0
  private slump = 0
  private hot = 0
  private pound = 0
  private echo = 9
  private struck = 0
  constructor() {
    super([IRON, 0x2a2531, FIRE, TYPE, 0x42303a, CRACK], (cast ??= carve()))
    this.animate(0)
  }
  private jolt(force: number) {
    this.press.v -= 5.4 * force
    this.lid.v += 9 * force
    for (const [i, h] of this.heap.entries()) h.v += force * (3.4 + 1.3 * ((i * 7) % 5) * 0.4)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const k = rig ? undefined : actor?.hellbox
    const leap = k?.leap ?? 0
    if (leap > this.last) this.length = leap
    if (this.last && !leap && k && !k.open) {
      this.jolt(1)
      this.echo = 0
    }
    this.last = leap
    this.echo += dt
    const p = leap ? clamp(1 - leap / this.length) : 0
    // A crouch for the first third, then the flight.
    const crouch = leap ? ramp(p, 0, 0.26) * (1 - ramp(p, 0.32, 0.4)) : 0
    const flight = leap ? clamp((p - 0.34) / 0.66) : 0
    const heat = rig ? rig.heat : (k?.heat ?? 0)
    this.hot += (heat - this.hot) * toward(7, dt)
    const open = !!k && k.open > 0
    const waking = open ? 1 - smooth((k.open - 0.1) / 0.7) : 0
    this.slump += ((open ? 1 - waking : (rig?.limp ?? 0)) - this.slump) * toward(open ? 11 : 7, dt)
    const slump = this.slump
    const flying = rig ? rig.air : flight > 0 && flight < 1 ? 1 : 0
    this.air += (flying - this.air) * toward(rig ? 60 : 22, dt)
    // The second stamp of its fury comes down on the arms alone.
    let raise = 0
    if (k?.fury && this.echo < 0.8 && !leap && !open) {
      const before = this.pound
      this.pound = ramp(this.echo, 0.12, 0.42) * (1 - ramp(this.echo, HELLBOX.echo - 0.09, HELLBOX.echo))
      raise = this.pound
      if (before > 0 && raise === 0 && this.echo > 0.5) this.jolt(0.8)
    } else this.pound = 0
    if (rig) raise = rig.part

    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) {
      this.lid.v += 2.4
      this.rock.v += Math.sin(t * 9) > 0 ? 0.35 : -0.35
      for (const h of this.heap) h.v += 0.7
    }
    this.struck = hit
    const land = rig?.land ?? 0,
      roar = rig?.roar ?? 0
    // It idles like an engine, faster with heat in it.
    const chug = Math.sin(t * (4 + 9 * this.hot)) * (0.012 + 0.012 * this.hot) * (1 - this.air)
    const breath = Math.sin(t * 1.6) * 0.035 * (1 - slump) * (1 - this.air)
    const give = this.press.to(0, dt)

    this.relax()
    const { box, lid, glare, dazed, fire, crack: split } = this.bone
    const fold = rig?.fold ?? 0
    const stand = rig?.legs
    const s = (i: number) => (stand ? 1 - stand[i] : 1 - fold)
    const up = stand ? (s(0) + s(1) + s(2) + s(3)) / 4 : 1 - fold
    box.position.y =
      0.03 +
      (FLOOR - 0.03) * up * (1 - 0.62 * slump) +
      (breath + chug + give * 0.9 - 0.34 * crouch - 0.24 * land) * up +
      0.16 * raise
    box.rotation.set(
      0.05 * up +
        0.14 * crouch +
        this.air * mix(-0.42, 0.34, smooth(flight * 1.25 - 0.2)) -
        0.3 * raise -
        0.12 * roar +
        0.12 * slump +
        (stand ? 0.16 * (s(0) + s(1) - s(2) - s(3)) * 0.5 : 0),
      0,
      this.rock.to(0, dt) + 0.17 * slump + (stand ? 0.13 * (s(1) + s(3) - s(0) - s(2)) * 0.5 : 0),
    )
    // Tipped, the low edge would go under.
    box.position.y +=
      0.7 * Math.abs(Math.sin(box.rotation.x)) * (1 - this.air) + 0.8 * Math.abs(Math.sin(box.rotation.z))
    this.skin.scale.set(
      1 - give * 0.35 + 0.05 * land,
      1 + give * 0.5 - 0.06 * land + 0.06 * this.air * (1 - flight),
      1 - give * 0.35 + 0.05 * land,
    )

    // The lid chatters over the fire and flies open on a landing.
    const chatter = Math.max(0, Math.sin(t * 27)) * 0.05 * this.hot * this.hot
    const jaw = clamp(
      0.4 +
        0.2 * this.hot +
        chatter +
        0.5 * roar +
        0.34 * this.air +
        0.3 * crouch +
        0.75 * slump +
        this.lid.to(0, dt) * 0.4 -
        0.25 * fold,
      0.12,
      1.35,
    )
    lid.rotation.x = -jaw
    this.heap.forEach((h, i) => {
      const b = this.bone['type' + i]
      const y =
        h.to(0, dt) +
        (0.14 + 0.05 * i) * this.air * (1 - flight) +
        roar * 0.14 * Math.abs(Math.sin(t * 12 + i * 2))
      b.position.y += Math.max(-0.05, y)
      b.rotation.set(
        0.5 * y * (i % 2 ? 1 : -1),
        0,
        0.7 * y * (i % 3 ? 1 : -1) + 0.03 * this.hot * Math.sin(t * 31 + i),
      )
    })

    const dead = slump > 0.5
    const blink = rig ? 1 : 1 - 0.94 * clamp(1 - Math.abs(((t % 5.3) - 5) / 0.08))
    glare.scale.set(
      dead ? 0.001 : 1,
      dead ? 0.001 : (1 + 0.35 * Math.max(crouch, raise, rig?.look ?? 0)) * blink,
      dead ? 0.001 : 1,
    )
    dazed.scale.setScalar(dead ? 1 : 0.001)
    const flick = 0.75 + 0.2 * Math.sin(t * 17) + 0.15 * Math.sin(t * 29)
    fire.scale.set(1, Math.max(0.001, (0.45 + 1.1 * this.hot + 0.5 * roar) * flick * (1 - slump)), 1)
    const gap = open ? 1 - 0.6 * waking : rig ? smooth((this.hot - 0.75) * 4) * 0.8 : 0
    split.scale.set(gap > 0.01 ? 1 : 0.001, Math.max(0.001, gap), gap > 0.01 ? 1 : 0.001)

    this.stance(dt, flight, raise, up, slump)
    this.root.updateMatrixWorld(true)
    const size = this.root.scale.x || 1
    for (const [name, lag, most] of [
      ['chain', this.chain, 0.6],
      ['key', this.quoin, 0.5],
    ] as const) {
      lag.follow(this.bone[name], dt, most * size)
      this.bone[name].rotation.set(
        clamp((-lag.z / size) * 1.6, -0.9, 0.9) - (name === 'chain' ? box.rotation.x : 0),
        0,
        // Away from the iron, never into it.
        Math.min(0.04, clamp((lag.x / size) * 1.6, -1, 0.04)) -
          (name === 'chain' ? Math.max(0, box.rotation.z) : 0),
      )
    }
    this.glow(t, open, slump, fall, rig)
    this.sink(fall)
  }

  private stance(dt: number, flight: number, raise: number, up: number, slump: number) {
    const { root } = this
    root.updateMatrixWorld()
    const size = root.scale.x || 1
    const loose = this.air > 0.4
    const inverse = this.world.copy(root.matrixWorld).invert()
    sides.forEach((side, i) => {
      for (const front of [true, false]) {
        const spot = front ? FRONT : REAR
        const n = i * 2 + (front ? 0 : 1),
          foot = this.feet[n]
        const wide = 1 + 0.1 * slump
        // Folded away, the back ones are under the box and the front ones hard against it.
        home
          .set(
            side * spot.x * wide * mix(front ? 0.98 : 0.8, 1, up),
            0,
            spot.z * mix(front ? 0.6 : 0.6, 1, up),
          )
          .applyMatrix4(root.matrixWorld)
        // Diagonal pairs step together.
        const pair = this.feet[n ^ 1].stepping || this.feet[n ^ 2].stepping
        if (loose || raise > 0.05 || up < 1) foot.drop(home)
        else foot.update(home, dt, !pair, 0.3 * size, 0.24)
        if (foot.landed) this.lid.v += 0.8
        goal.copy(foot.at).applyMatrix4(inverse)
        goal.y += spot.top + 0.4 * foot.lift
        if (!front && up < 1) goal.y *= mix(0.35, 1, up)
        const box = this.bone.box
        if (this.air > 0.001) {
          if (front) {
            // Up over its head, and then ahead of it into the floor.
            const drive = smooth(flight * 2.4 - 1.35)
            other.set(
              side * mix(1.35, 1.12, drive),
              box.position.y + mix(1.75, 0.42, drive),
              mix(0.1, 0.95, drive),
            )
          } else other.set(side * 0.8, box.position.y - mix(0.05, 0.32, flight), -0.95)
          goal.lerp(other, this.air)
        }
        if (front && raise > 0.001) {
          other.set(side * 1.3, box.position.y + 1.8, 0.5)
          goal.lerp(other, raise)
        }
        if (front) {
          pole.set(side, 0.5, -0.5)
          this.reach(
            ARMS[side],
            goal,
            pole,
            this.level.setFromAxisAngle(
              yaw.set(0, 0, 1),
              side * -0.25 * Math.max(this.air * (1 - flight), raise),
            ),
          )
        } else {
          pole.set(side * 0.6, 0.1, -1)
          this.reach(LEGS[side], goal, pole, this.level.identity())
          this.bone['foot' + side].scale.setScalar(mix(0.5, 1, up))
        }
      }
    })
  }

  // Dull lead, then cherry, then nearly white. Quenched it goes pale.
  private glow(t: number, open: boolean, slump: number, fall: number, rig?: Rig) {
    const fx = this.art.effects,
      paint = fx.palette.value,
      heat = this.hot
    const lamp = (1 - fall) * (rig?.lamp ?? 1)
    paint[CORE].set(IRON).lerp(tint.set(heat < 0.75 ? 0xd8330f : 0xff5a12), heat)
    if (open) paint[CORE].lerp(tint.set(0xa9b9cd), slump)
    paint[CORE2].set(TYPE).lerp(tint.set(0xffd98a), heat * (1 - slump))
    paint[GLOW].set(FIRE).lerp(tint.set(0xfff0b8), heat)
    if (open) paint[GLOW].lerp(tint.set(0x8df2ff), slump)
    paint[GLOW].multiplyScalar(lamp)
    // The crack is where to hit it, so it is the brightest thing on the court.
    paint[GLOW2].set(CRACK).lerp(tint.set(0xfff3c4), 0.5 + 0.5 * Math.sin(t * 9))
    fx.power.value = heat > 0.75 ? 0.24 + 0.14 * Math.sin(t * 9) : 0
    fx.pigment.value.set(0xff7a1c)
  }
}
const yaw = new Vector3()
