// The Monolith: a beetle behind a slab of black glass. The slab is its shield
// and its face. What it guards is the brood on its back, and the shutters over
// that have to open before the swarm can leave.
import { Vector3 } from 'three'
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { enraged } from '../enemies'
import { BONE, CLOTH, CORE, CORE2, GLOW, GLOW2, RUBBER, Sculpt, VISOR, type V } from '../sculpt'
import { clamp, Creature, Lag, mix, Plant, smooth, Spring, toward } from './creature'
import { eyes } from './parts'

const sides = [1, -1] as const
const ROWS = [0, 1, 2] as const
const HIP = (i: number): V => [0.68, 0.74, 0.02 - i * 0.42]
// Where each foot stands, out from the middle.
const FOOT = [
  [1.7, 0.5],
  [1.76, -0.42],
  [1.5, -1.28],
] as const
const THIGH = 0.72,
  SHIN = 1.0
const SHOULDER: V = [0.84, 0.98, 0.22]
const UPPER = 0.78,
  BLADE = 1.42
const SHUTTERS = 4

function carve() {
  const m = new Sculpt()
  m.joint('body', [0, 0.7, 0])
  m.lump(CLOTH, [0, 0.7, 0.02], [0.8, 0.46, 0.62], { n: 8 })
  m.joint('back', [0, 0.78, -0.3], 'body')
  m.lump(CLOTH, [0, 0.72, -0.82], [0.95, 0.5, 0.9], { n: 10 })
  m.joint('brood', [0, 1.0, -0.78], 'back')
  m.lump([GLOW, 1], [0, 1.06, -0.78], [0.66, 0.48, 0.84], { n: 8, line: 0 })
  for (const x of [-0.3, 0.05, 0.36])
    for (const z of [-0.36, -0.74, -1.12])
      m.lump([GLOW2, 1], [x + z * 0.1, 1.38 - Math.abs(x) * 0.35, z], [0.17, 0.17, 0.17], {
        n: 6,
        line: 0.006,
      })
  m.both((side) => {
    for (let i = 0; i < SHUTTERS; i++) {
      const z = -0.24 - i * 0.36
      m.joint(`lid${side}:${i}`, [0.1, 1.62 - i * 0.05, z - 0.2], 'back')
      m.shell(
        [i % 2 ? CORE2 : CORE, 1],
        [
          [0, 1.05 - i * 0.05],
          [0.42, 1.02 - i * 0.05],
          [0.44, 0.9 - i * 0.05],
        ],
        0.1,
        1.75,
        { n: 3, thick: 0.1, at: [0, 0.62, z], turn: [-1.42, 0, 0] },
      )
    }
  })
  m.both((side) => {
    for (const i of ROWS) {
      const [x, y, z] = HIP(i)
      m.joint(`hip${side}:${i}`, [x, y, z], 'body')
      m.joint(`knee${side}:${i}`, [x, y - THIGH, z], `hip${side}:${i}`)
      m.joint(`foot${side}:${i}`, [x, y - THIGH - SHIN, z], `knee${side}:${i}`)
      m.on(`hip${side}:${i}`)
      m.at([x, y, z], [0, 0, 0], () => {
        m.lump(CLOTH, [0, 0, 0], [0.2, 0.2, 0.2], { n: 7 })
        m.limb(RUBBER, [
          [0, 0, 0, 0.13],
          [0, -THIGH, 0, 0.12],
        ])
        m.on(`knee${side}:${i}`)
        m.limb(
          [CORE, 1],
          [
            [0, -THIGH + 0.16, 0.02, 0.1],
            [0, -THIGH - 0.02, 0.05, 0.19],
            [0, -THIGH - 0.45, 0.03, 0.14],
            [0, -THIGH - SHIN, 0, 0.02],
          ],
        )
      })
    }
    // The scythes.
    const [x, y, z] = SHOULDER
    m.joint('arm' + side, [x, y, z], 'body')
    m.joint('blade' + side, [x, y - UPPER, z], 'arm' + side)
    m.joint('tip' + side, [x, y - UPPER - BLADE, z], 'blade' + side)
    m.at([x, y, z], [0, 0, 0], () => {
      m.on('arm' + side)
      m.lump(CLOTH, [0, 0, 0], [0.27, 0.27, 0.27], { n: 8 })
      m.limb(RUBBER, [
        [0, 0, 0, 0.17],
        [0, -UPPER, 0, 0.18],
      ])
      m.on('blade' + side)
      m.at([0, -UPPER, 0], [0, 0, 0], () => {
        m.lump(CORE, [0, 0.02, 0], [0.27, 0.3, 0.27], { n: 7 })
        // Its edge is the inside of the curve.
        m.limb(
          [CORE2, 1],
          [
            [0, 0.06, 0, 0.2],
            [0, -0.35, 0.16, 0.26],
            [0, -0.85, 0.17, 0.2],
            [0, -1.18, 0.09, 0.11],
            [0, -BLADE, 0, 0],
          ],
          { flat: 0.6, n: 6 },
        )
        for (let i = 0; i < 3; i++)
          m.limb(
            BONE,
            [
              [0, -0.34 - i * 0.3, 0.0 + (i === 2 ? 0.02 : 0), 0.08],
              [0, -0.46 - i * 0.3, -0.26, 0],
            ],
            { n: 5 },
          )
      })
    })
  })
  // The slab, hung from its brow so that it can swing.
  m.joint('slab', [0, 0.62, 0.46], 'body')
  m.at([0, 0.12, 0.5], [0, 0, 0], () => {
    const plate = (w: number, h: number, z0: number, z1: number, foot: number) =>
      [
        [w * 0.96, foot],
        [w, h * 0.74],
        [w * 0.7, h],
      ].map(([x, y]): V[] => [
        [-x, y, z0],
        [x, y, z0],
        [x, y, z1],
        [-x, y, z1],
      ])
    m.loft(plate(1.02, 2.02, 0, 0.34, 0), CLOTH)
    m.loft(plate(0.88, 1.9, 0.3, 0.4, 0.12), VISOR)
    m.both(() => {
      m.limb(CORE, [
        [0.8, 1.76, 0.16, 0.21],
        [1.14, 2.16, 0.1, 0.16],
        [1.12, 2.62, 0.3, 0],
      ])
      // Hooks that hold it to the body.
      m.block(CORE, [0.98, 0.5, 0.17], [0.2, 0.34, 0.42], { bevel: 0.25 })
      m.block(CORE, [0.94, 1.06, 0.17], [0.2, 0.3, 0.42], { bevel: 0.25 })
    })
    m.joint('glare', [0, 1.26, 0.41], 'slab')
    m.sign(
      GLOW,
      [
        [-0.68, 0.1],
        [0, -0.03],
        [0.68, 0.1],
        [0.6, -0.07],
        [0, -0.17],
        [-0.6, -0.07],
      ],
      { at: [0, 1.3, 0.41] },
    )
    m.joint('dazed', [0, 1.26, 0.41], 'slab')
    eyes(m, 'cross', 0.34, 1.24, 0.41, 0.36)
    // A second slit under the first. It only opens to scream.
    m.joint('maw', [0, 0.66, 0.41], 'slab')
    m.sign(
      GLOW,
      [
        [-0.52, 0.12],
        [-0.3, 0],
        [-0.12, 0.16],
        [0.1, 0],
        [0.3, 0.15],
        [0.52, 0.04],
        [0.4, -0.18],
        [0.18, -0.06],
        [0, -0.2],
        [-0.2, -0.06],
        [-0.42, -0.2],
      ],
      { at: [0, 0.66, 0.41] },
    )
  })
  return m.finish()
}

let cast: ReturnType<typeof carve> | undefined
const home = new Vector3(),
  goal = new Vector3(),
  other = new Vector3(),
  pole = new Vector3()

export class Monolith extends Creature {
  private readonly press = new Spring(2.4, 0.3)
  private readonly nod = new Spring(2, 0.25)
  private readonly rock = new Spring(1.7, 0.22)
  private readonly rump = new Lag(1.5, 0.3)
  private readonly feet = Object.fromEntries(
    sides.flatMap((s) => ROWS.map((i) => [`${s}:${i}`, new Plant()])),
  ) as Record<string, Plant>
  private readonly lids = Array.from({ length: SHUTTERS }, (_, i) => new Spring(2.6 - 0.2 * i, 0.35))
  private open = 0
  private slump = 0
  private wind = 0
  private pinch = 0
  private roar = 0
  private slash = 9
  private rake = 0
  private struck = 0
  constructor() {
    super([0xff3420, 0x30222e, 0xffb01f, 0xa31632, 0x4a3346, 0xffe08a], (cast ??= carve()))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const m = rig ? undefined : actor?.monolith
    const stunned = !rig && !!actor?.stun
    const sending = !rig && !!actor?.brood && actor.brood.sent >= 0
    const rage = !!actor && enraged(actor)
    const rake = m?.rake ?? 0
    if (this.rake > 0 && (rake === 0 || rake > this.rake + 0.1) && !stunned) {
      this.slash = 0
      this.press.v -= 2.2
    }
    this.rake = rake
    this.slash += dt
    const strike = this.slash < 0.5 ? 1 - smooth(this.slash / 0.5) : 0
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) {
      this.nod.v += 0.9
      this.rock.v += Math.sin(t * 9) > 0 ? 0.4 : -0.4
    }
    this.struck = hit
    this.wind += ((rake > 0 && !stunned ? 1 : (pose.charge ?? 0)) - this.wind) * toward(rake ? 7 : 26, dt)
    this.pinch += ((m?.beat === 2 ? 1 : 0) - this.pinch) * toward(9, dt)
    this.slump += ((stunned ? 1 : (rig?.limp ?? 0)) - this.slump) * toward(stunned ? 12 : 5, dt)
    this.open += ((sending || stunned ? 1 : rake ? 0.25 : 0) - this.open) * toward(10, dt)
    this.roar += ((rig ? rig.roar : sending ? 0.75 : 0) - this.roar) * toward(rig ? 40 : 9, dt)
    const { slump, wind, roar } = this
    const kick = rig?.kick ?? 0,
      hang = rig?.hang ?? 0,
      air = rig?.air ?? 0
    const loose = Math.max(kick, hang, air)
    const speed = pose.speed ?? 0
    const run = clamp(speed * 0.35)
    const breath = Math.sin(t * (rage ? 4.6 : 2.2))

    this.relax()
    const { body, back, brood, slab, glare, dazed, maw } = this.bone
    const give = this.press.to(0, dt) - (rig?.land ?? 0) * 0.42
    body.position.y +=
      (0.025 * breath + 0.03 * run * Math.sin(t * 13) + give * 0.75 + 0.12 * wind) * (1 - 0.5 * loose) -
      0.4 * slump -
      0.1 * strike
    body.position.z += -0.14 * wind + 0.3 * strike
    body.rotation.set(
      -0.09 * wind + 0.13 * strike - 0.1 * roar * (1 - loose) + 0.05 * slump,
      0.06 * run * Math.sin(t * 6.5),
      this.rock.to(0, dt) * 0.5 + 0.13 * slump,
    )
    // It leans back for the camera above, and drops like a visor behind a charge.
    const lean = rig ? 0.02 - 0.26 * rig.court : -0.24
    slab.rotation.x =
      lean +
      this.nod.to(0, dt) * 0.3 +
      0.02 * breath -
      0.16 * roar +
      0.1 * wind +
      0.12 * strike -
      0.1 * run +
      0.42 * slump
    // On its back the slab falls open like a drawbridge, face up.
    slab.rotation.x = mix(slab.rotation.x, 1.42 + 0.05 * Math.sin(t * 17), kick)
    slab.rotation.z = 0.02 * Math.sin(t * 0.9) - 0.1 * slump

    this.root.updateMatrixWorld(true)
    const size = this.root.scale.x || 1
    this.rump.follow(back, dt, 0.5 * size)
    back.rotation.set(
      0.05 * breath + clamp((this.rump.z / size) * 0.5, -0.2, 0.2) + 0.1 * roar - 0.08 * slump,
      clamp((-this.rump.x / size) * 0.9, -0.35, 0.35),
      0,
    )
    const pulse = 1 + 0.05 * Math.sin(t * (sending ? 19 : 5)) * (0.4 + this.open)
    brood.scale.setScalar(pulse * (0.96 + 0.08 * this.open))
    // The shutters lift from the front to the back.
    const wide = Math.max(this.open, 0.7 * roar, 0.85 * kick, rig?.flash ?? 0)
    this.lids.forEach((lid, i) => {
      const x = lid.to(wide * (0.72 + 0.07 * i), dt) + 0.02 * breath + 0.05 * wide * Math.sin(t * 23 + i * 2)
      for (const s of sides) {
        const b = this.bone[`lid${s}:${i}`]
        b.rotation.z = s * Math.max(0, x)
        b.position.x += s * 0.14 * Math.max(0, x)
      }
    })

    const out = slump > 0.5 || kick > 0.5
    const blink = rig ? 1 : 1 - 0.95 * clamp(1 - Math.abs(((t % 6.1) - 5.8) / 0.09))
    if (out) glare.scale.setScalar(0.001)
    else glare.scale.set(1 + 0.06 * wind, (1 + 0.7 * wind + 0.5 * roar) * blink, 1)
    dazed.scale.setScalar(out ? 1 : 0.001)
    maw.scale.set(
      roar > 0.02 ? 0.7 + 0.3 * roar : 0.001,
      Math.max(0.001, roar * (1.1 + 0.25 * Math.sin(t * 37))),
      1,
    )

    this.walk(dt, t, pose, loose, slump, kick, hang)
    this.scythes(t, wind, strike, run, rig)

    const fx = this.art.effects
    fx.palette.value[GLOW].set(0xffb01f).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    fx.power.value = rage ? 0.12 + 0.08 * breath : 0
    fx.pigment.value.set(0xff3700)
    this.sink(fall)
  }

  // Three feet are always down: the front and back of one side and the middle of the other.
  private walk(dt: number, t: number, pose: Pose, loose: number, slump: number, kick: number, hang: number) {
    const { root } = this
    root.updateMatrixWorld()
    const size = root.scale.x || 1
    const inverse = this.world.copy(root.matrixWorld).invert()
    const busy = [0, 0]
    for (const s of sides)
      for (const i of ROWS) if (this.feet[`${s}:${i}`].stepping) busy[(i + (s > 0 ? 0 : 1)) % 2]++
    const pace = clamp((pose.speed ?? 0) / 4)
    for (const s of sides)
      for (const i of ROWS) {
        const foot = this.feet[`${s}:${i}`],
          set = (i + (s > 0 ? 0 : 1)) % 2
        const [x, z] = FOOT[i]
        home.set(s * (x + 0.22 * slump), 0, z).applyMatrix4(root.matrixWorld)
        // Put down ahead of where it is going.
        home.x += (pose.vx ?? 0) * 0.16
        home.z += (pose.vz ?? 0) * 0.16
        if (loose > 0.02) foot.drop(home)
        else {
          const before = foot.stepping
          foot.update(home, dt, !busy[1 - set], 0.24 * size, mix(0.22, 0.14, pace))
          if (!before && foot.stepping) busy[set]++
        }
        goal.copy(foot.at).applyMatrix4(inverse)
        goal.y += 0.03 + 0.42 * foot.lift
        if (loose > 0) {
          // Off the ground they hang, and on its back each runs on alone.
          const w = t * (kick ? 17 : 3) + i * 2.1 + s
          other.set(
            s * (1.5 - 0.35 * hang + 0.25 * Math.sin(w) * (0.2 + kick)),
            0.2 + (0.16 + 0.75 * kick) * (1 + Math.cos(w)) * 0.5 - 0.35 * hang,
            z * 0.9 + 0.2 * Math.cos(w * 0.8),
          )
          goal.lerp(other, loose)
        }
        pole.set(s * 0.85, 1.4, (1 - i) * 0.2)
        this.reach([`hip${s}:${i}`, `knee${s}:${i}`, `foot${s}:${i}`], goal, pole)
      }
  }

  private scythes(t: number, wind: number, strike: number, run: number, rig?: Rig) {
    const kick = rig?.kick ?? 0
    sides.forEach((s) => {
      const sway = Math.sin(t * 1.3 + s)
      // At rest their points tap the floor in front of it.
      goal.set(
        s * (1.2 + 0.05 * sway),
        0.06 + 0.1 * Math.max(0, Math.sin(t * 1.9 + s * 1.4)) ** 6 + 0.25 * run,
        1.3 + 0.06 * sway,
      )
      pole.set(s * 0.8, 1, 0.1)
      if (wind > 0.001) {
        // Thrown wide for the outer lanes, crossed over its brow for the middle.
        other.set(s * mix(2.35, 0.55, this.pinch), mix(1.95, 2.75, this.pinch), mix(0.75, 1.1, this.pinch))
        other.y += 0.03 * Math.sin(t * 41 + s)
        goal.lerp(other, smooth(wind))
        pole.lerp(other.set(s, 0.5, -0.8), wind)
      }
      if (strike > 0.001) {
        const late = this.pinch
        other.set(s * mix(1.15, 0.22, late), 0.05, 2.05)
        goal.lerp(other, smooth(strike * 1.6))
      }
      if (this.roar > 0.001 && !rig?.hang) {
        other.set(s * 2.1, 1.7 + 0.05 * Math.sin(t * 31), 1.0)
        goal.lerp(other, this.roar * 0.8 * (1 - wind))
      }
      if (this.slump > 0.001) goal.lerp(other.set(s * 1.75, 0.05, 1.35), this.slump)
      if (kick) {
        const w = t * 15 + s * 1.3
        goal.lerp(other.set(s * 1.35, 1.0 + 0.6 * Math.sin(w), 1.0 + 0.5 * Math.cos(w)), kick)
      }
      if (rig?.air) goal.lerp(other.set(s * 1.5, 1.75, 1.25), rig.air)
      if (rig?.hang) {
        // Over the top of whatever it is climbing, one point at a time.
        const grab = rig.grabs?.[s > 0 ? 1 : 0] ?? 1
        const { position, scale } = this.root
        const top = (rig.top - position.y) / scale.y,
          ahead = rig.grip / scale.z
        other.set(
          s * 0.95,
          top + mix(-0.9, 0.02, smooth(grab * 1.6)) + 0.7 * Math.sin(Math.PI * grab),
          mix(ahead - 0.7, ahead, grab),
        )
        goal.lerp(other, rig.hang)
        pole.lerp(other.set(s, 0.5, -0.6), rig.hang)
      }
      this.reach(['arm' + s, 'blade' + s, 'tip' + s], goal, pole)
    })
  }
}
