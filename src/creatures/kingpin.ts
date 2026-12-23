// Kingpin: a bowling pin that runs the alley. It leans on two great fists and
// has almost no foot to stand on, so one good roll at the bottom topples it.
import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { CLOTH, CLOTH2, CORE, CORE2, GLOW2, RUBBER, Sculpt, VISOR, WHITE, type Bend } from '../sculpt'
import { AIM, FLAT, GUARD, KINGPIN, SET } from '../systems/bosses/kingpin'
import { clamp, Creature, Lag, mix, Plant, ramp, smooth, Spring, toward } from './creature'
import { eyes, glove, glyphs } from './parts'

const TAU = Math.PI * 2

const SHOULDER = [0.88, 1.36, 0] as const
const ARM = 0.6,
  FORE = 0.58
const REACH = ARM + FORE
// How high a wrist is with its knuckles on the floor. None goes lower.
const CLEAR = 0.85

function carve() {
  const m = new Sculpt()
  m.joint('hips', [0, 0, 0])
  m.joint('chest', [0, 0.72, 0], 'hips')
  // The wood gives a little at the belly.
  const bend: Bend = (p) => ['chest', smooth((p.y - 0.4) / 0.75)]
  m.on('hips')
  m.turned(
    CORE,
    [
      [0, 0.3],
      [0.07, 0.4],
      [0.42, 0.64],
      [0.8, 0.74],
      [1.15, 0.66],
      [1.45, 0.5],
      [1.66, 0.4],
    ],
    { n: 10, bend },
  )
  m.turned(
    RUBBER,
    [
      [-0.01, 0.33],
      [0.05, 0.43],
      [0.13, 0.48],
      [0.15, 0.42],
    ],
    { n: 10 },
  )
  // A bowling shirt worn open, in black satin with red piping.
  m.shell(
    CLOTH,
    [
      [0.5, 0.8],
      [0.8, 0.87],
      [1.2, 0.86],
      [1.52, 0.66],
    ],
    0.55,
    TAU - 0.55,
    { n: 9, thick: 0.08, bend },
  )
  m.both(() =>
    m.shell(
      CLOTH2,
      [
        [0.5, 0.86],
        [0.8, 0.93],
        [1.2, 0.92],
        [1.46, 0.73],
      ],
      0.5,
      0.85,
      { n: 1, thick: 0.07, bend },
    ),
  )
  m.on('chest')
  m.both(() =>
    m.shell(
      [CORE2, 1],
      [
        [1.3, 0.82],
        [1.56, 0.74],
        [1.74, 0.52],
      ],
      0.35,
      1.3,
      { n: 2, thick: 0.08 },
    ),
  )
  // The back of the shirt, for whoever is behind it: a strike.
  m.sign([CORE2, 1], glyphs.cross, {
    at: [0, 1.02, -0.85],
    turn: [0.02, Math.PI, 0],
    size: 0.62,
    deep: 0.05,
    line: 0.012,
  })
  // Its tails hang free.
  for (const [i, from, to] of [
    [0, 1.05, 2.2],
    [1, 2.32, TAU - 2.32],
    [2, TAU - 2.2, TAU - 1.05],
  ] as const) {
    const a = (from + to) / 2
    m.joint('tail' + i, [Math.sin(a) * 0.8, 0.54, Math.cos(a) * 0.8], 'hips')
    m.shell(
      CLOTH,
      [
        [0.2, 0.93],
        [0.56, 0.84],
      ],
      from,
      to,
      { n: 3, thick: 0.05 },
    )
    m.shell(
      [CORE2, 1],
      [
        [0.15, 0.95],
        [0.22, 0.945],
      ],
      from,
      to,
      { n: 3, thick: 0.07 },
    )
  }
  // The towel every bowler carries.
  m.joint('towel', [0.62, 0.66, 0.66], 'hips')
  m.at([0.62, 0.66, 0.66], [0, 0.76, 0], () => {
    m.block([WHITE, 0.97], [0, -0.52, 0.02], [0.3, 0.56, 0.07], { bevel: 0.1, top: 0.8 })
    m.block([CORE2, 1], [0, -0.42, 0.02], [0.31, 0.07, 0.085], { bevel: 0.1, roll: 0 })
  })
  m.both((side) => {
    const [x, y, z] = SHOULDER
    m.joint('arm' + side, [x, y, z], 'chest')
    m.joint('fore' + side, [x, y - ARM, z], 'arm' + side)
    m.joint('hand' + side, [x, y - REACH, z], 'fore' + side)
    m.at([x, y, z], [0, 0, 0], () => {
      m.on('arm' + side)
      const elbow: Bend = (p) => ['fore' + side, smooth((y - ARM + 0.12 - p.y) / 0.24)]
      m.limb(
        CORE,
        [
          [0, -0.05, 0, 0.21],
          [0, -0.36, 0, 0.24],
          [0, -0.52, 0, 0.2],
          [0, -0.62, 0, 0.2],
          [0, -0.72, 0, 0.22],
          [0, -0.9, 0, 0.31],
          [0, -1.04, 0, 0.29],
          [0, -1.17, 0, 0.21],
        ],
        { n: 8, bend: elbow },
      )
      m.lump(CLOTH, [0.02, 0.02, 0], [0.4, 0.36, 0.42], { n: 8 })
      m.turned(
        CLOTH,
        [
          [-0.33, 0.35],
          [0, 0.39],
        ],
        { n: 8 },
      )
      m.turned(
        [CORE2, 1],
        [
          [-0.39, 0.36],
          [-0.31, 0.37],
        ],
        { n: 8 },
      )
      m.on('fore' + side)
      m.turned(
        RUBBER,
        [
          [-1.2, 0.29],
          [-1.13, 0.335],
          [-0.98, 0.345],
          [-0.94, 0.31],
        ],
        { n: 8 },
      )
      m.at([0, -REACH, 0], [0, 0, 0], () => glove(m, [CORE2, 1], side, 'hand' + side, 1))
    })
  })
  m.on('chest')
  m.turned(
    [CORE2, 1],
    [
      [1.57, 0.47],
      [1.64, 0.45],
    ],
    { n: 10 },
  )
  m.joint('head', [0, 1.68, 0], 'chest')
  m.turned(
    [CORE2, 1],
    [
      [1.68, 0.43],
      [1.75, 0.42],
    ],
    { n: 10 },
  )
  m.turned(
    CORE,
    [
      [1.6, 0.38],
      [1.78, 0.4],
      [2.02, 0.6],
      [2.34, 0.63],
      [2.58, 0.5],
      [2.7, 0.26],
    ],
    { n: 10 },
  )
  m.shell(
    VISOR,
    [
      [1.93, 0.6],
      [2.03, 0.67],
      [2.27, 0.69],
      [2.35, 0.66],
    ],
    -0.95,
    0.95,
    { n: 4, thick: 0.12 },
  )
  // One face lit at a time: awake, and out for the count.
  m.joint('glare', [0, 2.14, 0.66], 'head')
  eyes(m, 'slash', 0.26, 2.14, 0.635, 0.38, [0, 0.38, 0])
  m.joint('dazed', [0, 2.14, 0.66], 'head')
  eyes(m, 'cross', 0.26, 2.14, 0.635, 0.3, [0, 0.38, 0])
  m.joint('crown', [0, 2.42, 0], 'head')
  m.turned(
    [GLOW2, 0.94],
    [
      [2.38, 0.6],
      [2.41, 0.67],
      [2.5, 0.68],
      [2.52, 0.61],
    ],
    { n: 7 },
  )
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU,
      k = [1, 0.7, 1.15, 0.75, 1.05, 0.7, 0.9][i]
    m.at([Math.sin(a) * 0.585, 2.44, Math.cos(a) * 0.585], [0, a, 0], () =>
      m.at([0, 0, 0], [0.2, 0, 0], () =>
        m.sign(
          [GLOW2, 1],
          [
            [-0.27, 0],
            [0.27, 0],
            [0.24, 0.2],
            [0, 0.18 + 0.27 * k],
            [-0.24, 0.2],
          ],
          { deep: 0.13, at: [0, 0, -0.06], line: 0.011 },
        ),
      ),
    )
  }
  return m.finish()
}

let cast: ReturnType<typeof carve> | undefined
const sides = [1, -1] as const
const LIMBS = {
  1: ['arm1', 'fore1', 'hand1'],
  [-1]: ['arm-1', 'fore-1', 'hand-1'],
} as const
// The hand it bowls with.
const THROW = -1

const home = new Vector3(),
  goal = new Vector3(),
  other = new Vector3(),
  pole = new Vector3()
const loose = new Quaternion(),
  wound = new Quaternion()
const across = new Vector3(1, 0, 0),
  up = new Vector3(0, 1, 0)
const torso = new Matrix4()

export class Kingpin extends Creature {
  private state = -1
  // How long the state it is in lasts, as first seen.
  private length = 1
  // Seconds since it let a ball go.
  private thrown = 9
  private readonly over = new Spring(1.15, 0.5)
  private readonly rock = new Spring(1.5, 0.12)
  private readonly nod = new Spring(2.6, 0.32)
  private readonly press = new Spring(3.4, 0.3)
  private readonly hat = new Spring(3, 0.22)
  private readonly tails = [new Lag(1.5, 0.35), new Lag(1.35, 0.35), new Lag(1.6, 0.35)]
  private readonly towel = new Lag(1.9, 0.25)
  private readonly fists = { 1: new Plant(), [-1]: new Plant() }
  private raise = 0
  private tuck = 0
  private flail = 0
  private struck = 0
  private lull = 1
  constructor() {
    super([0xfff4e0, 0x2b2333, 0xffc414, 0xf2263f, 0x3a2f46, 0xffc414], (cast ??= carve()))
    this.animate(0)
  }
  private jolt(force: number) {
    this.press.v -= force * 4.6
    this.nod.v += force * 5
    this.hat.v += force * 1.6
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const k = rig ? undefined : actor?.kingpin
    const state = k?.state ?? GUARD
    if (state !== this.state) {
      if (this.state === AIM && state === GUARD) this.thrown = 0
      if (this.state === SET && state === GUARD) this.jolt(1)
      this.state = state
      this.length = Math.max(0.1, k?.clock ?? 1)
    }
    this.thrown += dt
    this.lull += dt
    const left = k?.clock ?? 0,
      done = clamp(1 - left / this.length)
    const flat = state === FLAT && !!k

    // A blow rocks it on its foot. Under constant fire it only shudders.
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) {
      const force = Math.min(1, 0.25 + this.lull)
      this.rock.v += force * (Math.sin(t * 9) > 0 ? 0.9 : -0.9)
      this.nod.v -= force * 1.4
      this.hat.v += force * 0.5
      this.lull = 0
    }
    this.struck = hit

    // Its time on the floor is the time to hit it, so no blast may hide it and
    // no soot may cover its face.
    this.bare(flat)
    if (flat) this.clean(0.25)
    this.relax()
    const { hips, chest, head, crown, glare, dazed } = this.bone
    const pins = k ? (6 - k.pins) / 6 : 0
    const nervous = flat || state === SET ? 0 : pins
    // Down with a bounce, and up again as it leaps to its next post.
    let over = this.over.to(flat ? 1 : (rig?.over ?? 0), dt)
    if (over > 1) over = 2 - over
    if (over < 0) over = 0
    if (rig) {
      this.over.set(rig.over)
      over = rig.over
    }
    const up1 = 1 - over
    // The last second of it, it finds its fists again.
    const rouse = flat ? 1 - smooth((left - 0.2) / 1.1) : 0

    this.raise += ((rig?.roar ?? 0) - this.raise) * toward(rig ? 40 : 10, dt)
    const leap = state === SET && k ? done : 0
    // Fists over its head on the way up, driven down ahead of it.
    const aloft = rig
      ? rig.air
      : leap * (leap < 0.82 ? 1 : 0)
        ? ramp(leap, 0.12, 0.45) * (1 - ramp(leap, 0.7, 0.82))
        : 0
    this.tuck += (aloft - this.tuck) * toward(rig ? 60 : 16, dt)
    this.flail += ((rig ? rig.kick : flat ? 1 - rouse : 0) - this.flail) * toward(9, dt)
    const swing = this.thrown < 1 ? this.thrown : 1
    const draw = state === AIM ? done : 0
    // Back and up with the ball, a held breath, then through.
    const back = state === AIM ? ramp(draw, 0.12, 0.72) : 0
    const through = this.thrown < 1 ? ramp(swing, 0, 0.17) : 0
    const settle = ramp(swing, 0.42, 0.95)
    const tremble = state === AIM ? ramp(draw, 0.6, 0.95) * Math.sin(t * 46) * 0.018 : 0

    const breath = Math.sin(t * (1.5 + 1.8 * nervous))
    const land = rig?.land ?? 0
    const sway = this.rock.to(0, dt) + (0.025 + 0.055 * nervous) * Math.sin(t * (1.15 + 2.6 * nervous))
    const squash = this.press.to(0, dt) - land * 0.24
    const nod = this.nod.to(0, dt)

    // Stance: it looms over its fists. Winding up turns the chest away.
    const lean = (0.13 + 0.02 * breath) * up1
    hips.rotation.set(
      lean +
        0.16 * back -
        0.05 * through * (1 - settle) -
        0.22 * this.raise -
        0.12 * this.tuck -
        1.64 * over +
        0.12 * land,
      0,
      sway * up1 + 0.05 * over * Math.sin(t * 6.5) * this.flail,
    )
    // Tipped, it stands on its rim.
    const rim = 0.4 * (Math.abs(Math.sin(hips.rotation.x)) + Math.abs(Math.sin(hips.rotation.z)))
    hips.position.y = 0.97 * over + (0.01 + 0.01 * breath + rim) * up1
    // The actor lies at its middle, the carving pivots at its foot.
    hips.position.z = (KINGPIN.waist / (this.root.scale.x || 1)) * over
    chest.rotation.set(
      0.17 * up1 +
        0.025 * breath +
        0.1 * back +
        0.24 * through * (1 - settle) -
        0.3 * this.raise -
        0.2 * this.tuck +
        0.2 * land +
        0.35 * rouse * over,
      THROW * (0.5 * back - 0.62 * through * (1 - settle)) + tremble,
      -sway * 0.7,
    )
    this.skin.scale.set(1 - squash * 0.7, 1 + squash, 1 - squash * 0.7)
    // The head stays on its prey whatever the chest does.
    head.rotation.set(
      -0.16 * up1 -
        0.12 * back -
        0.2 * through * (1 - settle) +
        0.34 * this.raise +
        nod * 0.5 +
        0.25 * land +
        (rig ? -0.32 * rig.limp : 0) +
        0.4 * rouse * over,
      -chest.rotation.y * 0.9 + (flat ? 0.5 * Math.sin(t * 2.3) * (1 - rouse) : 0.05 * Math.sin(t * 0.7)),
      0.1 * back * THROW + 0.09 * Math.sin(t * 0.53) * up1 - sway * 0.5,
    )

    // Which face is lit.
    const out = Math.max(flat ? 1 - ramp(rouse, 0.35, 0.6) : 0, rig?.limp ?? 0)
    const blink = rig || state === AIM ? 1 : 1 - 0.94 * clamp(1 - Math.abs(((t % 4.7) - 4.5) / 0.08))
    const wide = 1 + 0.5 * back + 0.45 * (rig?.look ?? 0) + (k?.fury ? 0.12 + 0.06 * Math.sin(t * 9) : 0)
    if (out > 0.5) glare.scale.setScalar(0.001)
    else glare.scale.set(1 + 0.12 * (wide - 1), wide * blink, 1)
    dazed.scale.setScalar(out > 0.5 ? 1 + 0.12 * Math.sin(t * 11) : 0.001)

    // The crown is only resting there. `lost`, it lands on its points behind
    // the head, tips over and settles flat on the floor.
    const lost = clamp((rig?.crown ?? 0) * over)
    const loft = (rig?.crown ?? 0) * up1
    const perch = Math.max(0, this.hat.to(0, dt))
    crown.position.y += perch * 0.9 + loft + 0.16 * over * (1 - rouse)
    crown.position.z -= 0.08 * over
    crown.rotation.set(
      perch * 1.2 + loft * 0.25 - 0.2 * over,
      0,
      0.05 * Math.sin(t * 1.3) - sway * 1.2 + loft * 0.18 + 0.12 * over,
    )
    if (lost > 0) {
      this.frame('head', torso).invert()
      const down = ramp(lost, 0.35, 1)
      const roll = Math.PI * (1 - down)
      // Whatever way up it is, its lowest edge is on the floor or above it.
      const high = 0.04 + 0.66 * Math.abs(Math.sin(roll)) + (roll > 1.57 ? 0.5 * -Math.cos(roll) : 0)
      home.set(
        0.45 * lost,
        high + 1.4 * (1 - ramp(lost, 0, 0.45)),
        this.bone.hips.position.z - 2.6 - 0.8 * lost,
      )
      crown.position.lerp(home.applyMatrix4(torso), ramp(lost, 0, 0.3))
      loose.setFromRotationMatrix(torso).multiply(wound.setFromAxisAngle(across, -roll))
      crown.quaternion.slerp(loose, ramp(lost, 0, 0.3))
    }

    this.arms(dt, t, { back, through, settle, over, rouse, tremble, rig, leap })

    // Cloth trails whatever the body just did.
    this.root.updateMatrixWorld(true)
    const size = this.root.scale.x || 1
    for (let i = 0; i < 3; i++) {
      const b = this.bone['tail' + i]
      const lag = this.tails[i]
      lag.follow(b, dt, 0.8 * size)
      const [sx, sz] = [lag.x / size, lag.z / size]
      // Outward only: there is a pin in the way.
      const nx = b.position.x / 0.8,
        nz = b.position.z / 0.8
      const flare = Math.max(-0.12, sx * nx + sz * nz) * 1.5 + 0.03 * Math.sin(t * 1.7 + i) + 0.5 * over
      b.quaternion.setFromAxisAngle(home.set(-nz, 0, nx), -flare)
      b.rotateOnAxis(home.set(nx, 0, nz), clamp((sx * nz - sz * nx) * 0.7, -0.35, 0.35))
    }
    this.towel.follow(this.bone.towel, dt, 0.7 * size)
    this.bone.towel.rotation.set(
      Math.min(0.12, -this.towel.z / size) * 1.6 - 0.05 - 0.5 * over,
      0,
      clamp((this.towel.x / size) * 1.5, -0.1, 0.9),
    )

    const fx = this.art.effects
    fx.palette.value[8].set(0xffc414).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    fx.power.value = k?.fury ? 0.1 + 0.06 * Math.sin(t * 6) : 0
    fx.pigment.value.set(0xff3148)
    this.sink(fall)
  }

  private arms(
    dt: number,
    t: number,
    p: {
      back: number
      through: number
      settle: number
      over: number
      rouse: number
      tremble: number
      rig?: Rig
      leap: number
    },
  ) {
    const { root } = this
    root.updateMatrixWorld()
    const world = this.world.copy(root.matrixWorld).invert()
    const size = root.scale.x || 1
    const { over, rig } = p
    const free = Math.max(
      over,
      this.tuck,
      this.raise,
      p.leap > 0 && p.leap < 0.98 ? 1 : 0,
      rig ? 1 - rig.court : 0,
    )
    this.frame('chest', torso)
    for (const s of sides) {
      const fist = this.fists[s]
      const bowls = s === THROW ? Math.max(p.back, this.thrown < 1 ? 1 - p.settle : 0) : 0
      // Where this fist wants to lean on the floor.
      home.set(s * 1.42, 0, 0.52).applyMatrix4(root.matrixWorld)
      if (free > 0.5 || bowls > 0.5) fist.drop(home)
      else fist.update(home, dt, !this.fists[s === 1 ? -1 : 1].stepping, 0.42 * size, 0.34)
      if (fist.landed) this.jolt(0.16)
      goal.copy(fist.at).applyMatrix4(world)
      goal.y += CLEAR + 0.55 * fist.lift
      pole.set(s * 0.75, 0.25, -0.8)
      this.level.setFromAxisAngle(up, s * -0.28)
      let grip = 1.2,
        tips = 1.5

      const [sx, sy] = SHOULDER
      const chest = (x: number, y: number, z: number) => other.set(s * x, y - 0.72, z).applyMatrix4(torso)
      const blend = (w: number, g: number, c: number) => {
        goal.lerp(other, w)
        grip = mix(grip, g, w)
        tips = mix(tips, c, w)
      }
      // How much the wrist follows the arm and not the floor.
      let slack = 0
      if (bowls > 0) {
        // A straight arm swung from the shoulder, up behind and right through.
        const a =
          -2.25 * p.back * (1 - p.through) + (p.through ? mix(-2.25, 1.95, p.through) : 0) + p.tremble * 3
        chest(sx + 0.12 + 0.35 * p.through, sy - REACH * 0.97 * Math.cos(a), REACH * 0.97 * Math.sin(a))
        blend(
          smooth(bowls * 1.6),
          mix(0.9, 0.1, ramp(p.through, 0.75, 1)),
          mix(1.2, 0.15, ramp(p.through, 0.75, 1)),
        )
        slack = smooth(bowls * 1.6)
        pole.lerp(home.set(s * 0.9, 0.1, -0.4), slack)
      } else if (s !== THROW && p.back) {
        // The other one points at the ball.
        chest(sx - 0.1, sy + 0.3, REACH * 0.96)
        blend(0.92 * p.back, 0.75, 1.3)
        slack = p.back
      }
      if (this.tuck > 0.001) {
        chest(0.66, sy + 0.98, 0.18 + 0.08 * Math.sin(t * 13 + s))
        blend(this.tuck, 1.25, 1.5)
        slack = Math.max(slack, this.tuck)
      }
      if (this.raise > 0.001) {
        chest(1.12, sy + 0.86, -0.12)
        blend(this.raise, 1.3, 1.5)
        slack = Math.max(slack, this.raise)
      }
      if (rig && rig.court < 1 && !this.tuck && !this.raise) slack = Math.max(slack, rig.limp)
      if (over > 0.001) {
        // On its back: pawing at the air, then feeling for the floor.
        const w = t * 7.5 + (s > 0 ? 0 : 2.1)
        chest(
          1.2 + 0.18 * Math.sin(w),
          sy - 0.1 + 0.34 * Math.cos(w),
          mix(0.15, 0.75, this.flail) + 0.25 * Math.sin(w * 0.7),
        )
        blend(over * (1 - p.rouse), 0.25 + 0.3 * Math.sin(w), 0.4)
        home.set(s * 1.35, CLEAR, this.bone.hips.position.z - 1.15)
        other.copy(home)
        blend(over * p.rouse, 1.2, 1.5)
        slack = Math.max(slack, over * (1 - p.rouse))
        pole.lerp(home.set(s, 0.6, 0.3), over)
      } else if (this.flail > 0.001) {
        // Windmilling to stay up.
        const a = t * 11 * s
        chest(sx + 0.4, sy + 0.75 * Math.cos(a), 0.8 * Math.sin(a))
        blend(this.flail, 0.1, 0.2)
        slack = Math.max(slack, this.flail)
      }
      goal.y = Math.max(goal.y, CLEAR)
      this.reach(LIMBS[s], goal, pole, this.level)
      if (slack) {
        // Ease the wrist from flat on the floor to straight along the arm.
        const hand = this.bone['hand' + s]
        loose.identity()
        if (s === THROW && p.through) loose.setFromAxisAngle(across, -0.35 * p.through)
        wound.copy(hand.quaternion).slerp(loose, slack)
        hand.quaternion.copy(wound)
      }
      this.bone['grip' + s].rotation.x = grip
      this.bone['tips' + s].rotation.x = tips
      this.bone['thumb' + s].rotation.y = 0.5 * clamp(grip)
    }
  }
}
