// Thicket: a flower that grew through a glasshouse and kept it. The house is
// its face, and the petals close over it. Its roots never move, so the whole
// plant twists on them to look at you. Burn the crop and it falls open.
import { Quaternion, Vector3, Euler } from 'three'
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { enraged } from '../enemies'
import {
  BONE,
  CLOTH2,
  CORE,
  CORE2,
  CLOTH,
  GLOW,
  Sculpt,
  VISOR,
  type Bend,
  type Tone,
  type V,
} from '../sculpt'
import { vineBearing } from '../systems/bosses/thicket'
import { clamp, Creature, mix, smooth, Spring, toward } from './creature'
import { eyes } from './parts'

const TAU = Math.PI * 2
const sides = [1, -1] as const
const PETALS = 6,
  SEPALS = 5,
  WHIPS = 3
const SHOULDER: V = [0.46, 0.92, 0.12]
const UPPER = 0.98,
  FORE = 0.92
const HOUSE = 1.02

// Round the back and sides only. In front one would hide the face.
const leafAt = (i: number) => 1.25 + (i / (SEPALS - 1)) * (TAU - 2.5)
// Each opens about the edge of the bud where it stands.
const hinge = (a: number) => new Vector3(Math.cos(a), 0, -Math.sin(a))
const HINGES = Array.from({ length: PETALS }, (_, i) => hinge((i / PETALS) * TAU))
const LEAVES = Array.from({ length: SEPALS }, (_, i) => hinge(leafAt(i)))

// One petal or leaf standing at the edge of the bud, facing +Z.
type Row = readonly [y: number, z: number, wide: number, bow: number]
function blade(m: Sculpt, rows: readonly Row[], tip: V, paint: Tone, thick: number, bend?: Bend) {
  m.loft(
    [
      ...rows.map(([y, z, w, b]): V[] => [
        [-w, y, z - b],
        [0, y, z],
        [w, y, z - b],
        [w * 0.9, y, z - b - thick],
        [0, y, z - thick],
        [-w * 0.9, y, z - b - thick],
      ]),
      [tip],
    ],
    paint,
    { bend },
  )
}

function carve() {
  const m = new Sculpt()
  m.joint('base', [0, 0, 0])
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.2,
      l = 1 + 0.16 * Math.sin(i * 2.4)
    m.limb(CLOTH2, [
      [Math.sin(a) * 0.2, 0.74, Math.cos(a) * 0.2, 0.25],
      [Math.sin(a) * 0.72, 0.42, Math.cos(a) * 0.72, 0.2],
      [Math.sin(a + 0.3) * 1.2 * l, 0.1, Math.cos(a + 0.3) * 1.2 * l, 0.13],
      [Math.sin(a + 0.5) * 1.62 * l, 0.02, Math.cos(a + 0.5) * 1.62 * l, 0],
    ])
  }
  m.lump(CLOTH2, [0, 0.6, 0], [0.5, 0.36, 0.5])
  // Where the vines on the floor begin. Each is turned to the one it carries.
  for (let i = 0; i < WHIPS; i++) {
    m.joint('whip' + i, [0, 0.3, 0], 'base')
    m.limb(
      [CORE, 1],
      [
        [0, 0.34, 0.2, 0.17],
        [0, 0.66, 0.75, 0.16],
        [0, 0.44, 1.35, 0.14],
        [0, 0.14, 1.85, 0.12],
        [0, 0.1, 2.3, 0.07],
      ],
    )
    for (const [y, z] of [
      [0.8, 0.8],
      [0.58, 1.3],
      [0.26, 1.8],
    ])
      m.limb(
        BONE,
        [
          [0, y - 0.05, z, 0.07],
          [0, y + 0.2, z + 0.12, 0],
        ],
        { n: 5 },
      )
  }
  m.joint('stem', [0, 0.62, 0], 'base')
  m.limb(CORE, [
    [0, 0.5, 0, 0.36],
    [0, 0.8, 0, 0.4],
    [0, HOUSE, 0, 0.52],
  ])
  m.joint('house', [0, HOUSE, 0], 'stem')
  m.at([0, HOUSE, 0], [0, 0, 0], () => {
    const wall = (w: number, d: number, roof: number, lift = 0): [number, number][] => [
      [-w, lift],
      [w, lift],
      [w * 1.04, 0.72],
      [0, roof - lift * 0.4],
      [-w * 1.04, 0.72],
    ]
    const slab = (paint: Tone, w: number, z0: number, z1: number, roof: number, lift = 0) =>
      m.loft(
        [
          wall(w, 0, roof, lift).map(([x, y]): V => [x, y, z0]),
          wall(w, 0, roof, lift).map(([x, y]): V => [x, y, z1]),
        ],
        paint,
      )
    slab(BONE, 0.5, -0.36, 0.42, 1.2)
    slab(VISOR, 0.42, 0.4, 0.47, 1.06, 0.08)
    // The roof is two sheets of glass, one of them slipped.
    m.both((s) =>
      m.at([0.29, 0.98, 0.02], [0, 0, -0.76], () =>
        m.block(CLOTH, [0, 0, 0], [0.86, 0.08, 1.02], {
          bevel: 0.08,
          turn: [s > 0 ? 0.05 : 0, s > 0 ? 0.05 : 0, 0],
        }),
      ),
    )
    // Glazing bars. They cross its eyes.
    m.block(BONE, [0, 0.08, 0.475], [0.045, 0.9, 0.03], { bevel: 0.1 })
    m.block(BONE, [0, 0.36, 0.475], [0.84, 0.045, 0.03], { bevel: 0.1 })
    m.joint('glare', [0, 0.62, 0.46], 'house')
    m.both(() =>
      m.sign(
        GLOW,
        [
          [-0.17, -0.06],
          [0.17, 0.12],
          [0.17, -0.02],
          [-0.02, -0.13],
          [-0.17, -0.14],
        ],
        { at: [0.215, 0.6, 0.462], deep: 0.02 },
      ),
    )
    m.joint('dazed', [0, 0.6, 0.46], 'house')
    eyes(m, 'cross', 0.21, 0.6, 0.462, 0.26)
    m.joint('maw', [0, 0.32, 0.46], 'house')
    m.sign(
      GLOW,
      [
        [-0.34, 0],
        [-0.17, -0.07],
        [0, 0.01],
        [0.17, -0.07],
        [0.34, 0],
        [0.32, -0.2],
        [0.16, -0.12],
        [0, -0.22],
        [-0.16, -0.12],
        [-0.32, -0.2],
      ],
      { at: [0, 0.32, 0.462], deep: 0.02 },
    )
  })
  for (let i = 0; i < PETALS; i++) {
    const a = (i / PETALS) * TAU
    m.at([0, 0, 0], [0, a, 0], () => {
      m.joint('petal' + i, [0, 0.98, 0.42], 'stem')
      m.joint('curl' + i, [0, 1.82, 1.0], 'petal' + i)
      m.on('petal' + i)
      // One sheet from edge to tip, so no slit opens where it folds.
      blade(
        m,
        [
          [0.94, 0.5, 0.28, 0.08],
          [1.36, 0.96, 0.52, 0.2],
          [1.6, 1.06, 0.57, 0.23],
          [1.84, 1.1, 0.58, 0.24],
          [2.06, 1.08, 0.52, 0.22],
          [2.28, 1.0, 0.41, 0.19],
        ],
        [0, 2.78, 0.66],
        [CORE2, i % 2 ? 0.9 : 1.04],
        0.1,
        (p) => ['curl' + i, smooth((p.y - 1.5) / 0.64)],
      )
    })
  }
  for (let i = 0; i < SEPALS; i++) {
    const a = leafAt(i)
    m.at([0, 0, 0], [0, a, 0], () => {
      m.joint('sepal' + i, [0, 0.86, 0.44], 'stem')
      blade(
        m,
        [
          [0.8, 0.52, 0.3, 0.08],
          [1.2, 1.08, 0.5, 0.18],
          [1.62, 1.26, 0.42, 0.16],
        ],
        [0, 2.2, 1.24],
        [CORE, 1],
        0.09,
      )
    })
  }
  m.both((s) => {
    const [x, y, z] = SHOULDER
    m.joint('arm' + s, [x, y, z], 'stem')
    m.joint('fore' + s, [x, y - UPPER, z], 'arm' + s)
    m.joint('leaf' + s, [x, y - UPPER - FORE, z], 'fore' + s)
    m.at([x, y, z], [0, 0, 0], () => {
      m.on('arm' + s)
      m.limb(
        [CORE, 1],
        [
          [0, 0.1, 0, 0.17],
          [0, -UPPER, 0, 0.15],
        ],
      )
      m.on('fore' + s)
      m.lump(CORE, [0, -UPPER, 0], [0.19, 0.19, 0.19], { n: 7 })
      m.limb(
        [CORE, 1],
        [
          [0, -UPPER, 0, 0.15],
          [0, -UPPER - FORE - 0.04, 0, 0.1],
        ],
      )
      for (let i = 0; i < 3; i++)
        m.limb(
          BONE,
          [
            [0, -UPPER - 0.14 - i * 0.26, -0.08, 0.07],
            [0, -UPPER - 0.06 - i * 0.26, -0.34, 0],
          ],
          { n: 5 },
        )
      m.on('leaf' + s)
      m.at([0, -UPPER - FORE, 0], [0, 0, 0], () =>
        m.sign(
          [CORE2, 1],
          [
            [-0.1, -0.08],
            [0.12, -0.08],
            [0.36, 0.42],
            [0.26, 0.95],
            [-0.12, 1.45],
            [-0.05, 0.85],
            [-0.16, 0.4],
          ],
          { at: [0, 0, -0.05], deep: 0.1, line: 0.011 },
        ),
      )
    })
  })
  return m.finish()
}

let cast: ReturnType<typeof carve> | undefined
const goal = new Vector3(),
  other = new Vector3(),
  pole = new Vector3()
const hold = new Quaternion(),
  tilt = new Euler()

export class Thicket extends Creature {
  private readonly petals = Array.from({ length: PETALS }, (_, i) => new Spring(1.5 + 0.13 * i, 0.24))
  private readonly sepals = Array.from({ length: SEPALS }, (_, i) => new Spring(1.8 + 0.1 * i, 0.28))
  private readonly curls = Array.from({ length: PETALS }, (_, i) => new Spring(1.9 + 0.1 * i, 0.16))
  private readonly whips = Array.from({ length: WHIPS }, () => new Spring(2.2, 0.35))
  private readonly twist = new Spring(1.3, 0.35)
  private readonly nod = new Spring(2.1, 0.24)
  private yaw?: number
  private turned = 0
  private slump = 0
  private wind = 0
  private roar = 0
  private way = 0
  private bearing = 0
  private struck = 0
  constructor() {
    super([0x2fae4e, 0x175038, 0xffd84a, 0xff4f9a, 0x6a4634, 0xffd84a], (cast ??= carve()))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const v = rig ? undefined : actor?.thicket
    const stunned = !rig && !!actor?.stun
    const rage = !!actor && enraged(actor)
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) {
      this.nod.v += 1.1
      for (const p of this.petals) p.v += 0.9
    }
    this.struck = hit
    const warned = !!v && v.warn > 0 && v.vines > 0
    this.slump += ((stunned ? 1 : (rig?.limp ?? 0)) - this.slump) * toward(rig ? 30 : stunned ? 7 : 4, dt)
    this.wind += ((warned ? 1 : (pose.charge ?? 0)) - this.wind) * toward(6, dt)
    this.roar += ((rig ? rig.roar : 0) - this.roar) * toward(40, dt)
    const sweeping = v && v.vines && !v.warn ? (v.way === 1 ? 1 : -1) : 0
    this.way += (sweeping - this.way) * toward(3, dt)
    const { slump, wind, roar, way } = this
    const bud = rig ? rig.fold : 0
    const awake = 1 - slump
    const breath = Math.sin(t * (rage ? 3.4 : 1.9))

    // How far round it has looked, without a jump at half a turn.
    const yaw = this.root.rotation.y
    const step = this.yaw === undefined ? 0 : Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw))
    this.yaw = yaw
    this.turned += step
    const late = clamp(this.twist.to(this.turned, dt) - this.turned, -0.7, 0.7)

    this.relax()
    const { base, stem, house, glare, dazed, maw } = this.bone
    // The roots stay where they are, whichever way it looks.
    base.rotation.y = -yaw
    stem.rotation.y = yaw + late * 0.5
    const land = rig?.land ?? 0
    stem.scale.set(1 + 0.1 * land, 1 - 0.14 * land + 0.012 * breath, 1 + 0.1 * land)
    other.set(
      -0.1 * wind + 0.05 * slump - 0.1 * roar + 0.02 * breath + 0.25 * this.nod.to(0, dt),
      0,
      0.05 * Math.sin(t * 0.9) * awake - 0.14 * way + 0.1 * slump,
    )
    // Leaning is in the frame of its look, and the stem hangs from the still roots.
    tilt.set(other.x, stem.rotation.y, other.z, 'YXZ')
    stem.quaternion.setFromEuler(tilt)
    house.rotation.set(
      // It tips its face up a little for the camera above.
      -0.2 * (rig ? rig.court : 1) * awake - 0.12 * roar - 0.1 * slump + 0.1 * wind,
      late * 0.35,
      0.05 * Math.sin(t * 1.3 + 1) * awake + 0.16 * slump,
    )
    house.scale.setScalar(1 - 0.14 * bud)
    house.position.y += 0.02 * breath + 0.1 * wind - 0.12 * slump

    const shake = (0.03 * wind + 0.05 * roar) * Math.sin(t * 43)
    for (let i = 0; i < PETALS; i++) {
      const petal = this.bone['petal' + i],
        curl = this.bone['curl' + i]
      const front = i === 0
      // Closed, half open, flared to threaten, or dropped to show what they guarded.
      const flop = 1.35 + 0.22 * Math.sin(i * 2.7)
      let open = 0.02 + 0.07 * breath * (1 - bud) + 0.16 * wind + 0.5 * roar
      if (i === 1 || i === PETALS - 1) open += 0.34
      if (front) open = 1.42 + 0.08 * breath + 0.12 * roar
      // The front one draws in before it folds out, or the roots would catch it.
      const shut = front ? smooth(bud * 2.2) : bud
      open = mix(mix(open, front ? 1.65 : flop, slump), -0.3, shut)
      const swung = this.petals[i].to(open, dt)
      // The roots stop it.
      const x = front ? Math.min(1.5, swung) : swung
      petal.quaternion.setFromAxisAngle(HINGES[i], x + shake * (i % 2 ? 1 : -1))
      if (front) {
        // It hangs out over the roots like a lip.
        petal.scale.setScalar(mix(0.52, 1, smooth((bud - 0.45) / 0.55)))
        petal.position.y += 0.1 * (1 - bud)
        petal.position.z += 0.08 * (1 - bud)
      }
      const bend = mix(
        mix(-0.06 + 0.55 * roar - 0.3 * wind + 0.08 * Math.sin(t * 1.9 - 0.9 + i), 0.55, slump),
        -0.5,
        bud,
      )
      curl.quaternion.setFromAxisAngle(HINGES[i], this.curls[i].to(front ? mix(0, bend, bud) : bend, dt))
    }
    for (let i = 0; i < SEPALS; i++) {
      const open = mix(
        mix(0.06 + 0.05 * Math.sin(t * 1.9 - 1.6) + 0.12 * wind + 0.4 * roar, 1.15, slump),
        -0.22,
        bud,
      )
      this.bone['sepal' + i].quaternion.setFromAxisAngle(LEAVES[i], this.sepals[i].to(open, dt))
    }

    // Up from the roots along each vine it sweeps the floor with.
    const count = v?.vines ?? 0
    if (v && count) this.bearing = v.turn
    for (let i = 0; i < WHIPS; i++) {
      const whip = this.bone['whip' + i]
      const k = clamp(this.whips[i].to(i < count ? 1 : 0, dt), 0, 1.15)
      whip.rotation.set(-0.28 * wind * k, vineBearing(this.bearing, i, Math.max(2, count)), 0, 'YXZ')
      whip.scale.setScalar(Math.max(0.001, k))
    }

    const blink = rig ? 1 : 1 - 0.95 * clamp(1 - Math.abs(((t % 4.7) - 4.4) / 0.08))
    const out = slump > 0.5
    if (out) glare.scale.setScalar(0.001)
    else glare.scale.set(1 + 0.04 * wind, (1 + 0.5 * wind + 0.3 * roar) * blink, 1)
    dazed.scale.setScalar(out ? 1 : 0.001)
    maw.scale.set(1, Math.max(0.001, clamp(roar + 0.7 * wind) * (1 + 0.12 * Math.sin(t * 33))), 1)

    for (const s of sides) {
      const sway = Math.sin(t * 1.4 + s * 0.9)
      goal.set(s * (1.62 + 0.05 * sway) + 0.35 * way, 1.95 + 0.1 * sway, 0.78 - 0.4 * way * s)
      if (wind > 0.001) goal.lerp(other.set(s * 1.5, 2.6 + 0.03 * Math.sin(t * 39 + s), 0.25), smooth(wind))
      if (roar > 0.001) goal.lerp(other.set(s * 2.0, 2.45 + 0.04 * Math.sin(t * 37 + s), 0.5), roar)
      if (slump > 0.001) goal.lerp(other.set(s * 1.75, 0.2, 1.15), slump)
      if (bud > 0.001) goal.lerp(other.set(s * 0.95, 1.95, 1.05), bud)
      // The arms hang from the stem, which has turned: into the frame of the body.
      pole.set(s * 1.0, mix(-0.5, 0.9, slump), -0.35)
      tilt.set(
        mix(mix(0.85 + 0.12 * sway - 0.75 * wind, 1.5, slump), -0.35, bud),
        s * mix(0.35, 0.1, slump),
        s * mix(-0.25 - 0.3 * roar, -0.5, bud),
        'YXZ',
      )
      this.reach(['arm' + s, 'fore' + s, 'leaf' + s], goal, pole, hold.setFromEuler(tilt))
    }

    const fx = this.art.effects
    fx.palette.value[GLOW].set(0xffd84a).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    fx.power.value = rage ? 0.12 + 0.08 * breath : 0
    fx.pigment.value.set(0xff4f9a)
    this.sink(fall)
  }
}
