// Verdict is a balance that somebody dressed as a judge. Its arms are the beam,
// its sword is the needle and its blindfold is the only face it has.
import type { Rig } from '../carved'
import { enemies } from '../enemies'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { CLOTH, CORE, CORE2, GLOW, GLOW2, INK, VISOR, Sculpt, type V } from '../sculpt'
import { LEVEL, SENTENCE, VERDICT, east } from '../systems/bosses/verdict'
import { Creature, toward } from './creature'
import { glyphs, mitt } from './parts'

const size = enemies.verdict.scale
// Where the beam turns, and where each fist holds its chain.
const BEAM = 1.86
// Drawn squat and then pulled up, so that it looms.
const PULL: V = [0.94, 1.13, 0.97]
const HAND: V = [VERDICT.pans.x / size / PULL[0], BEAM, (VERDICT.pans.z - VERDICT.stand.z) / size / PULL[2]]
const FACE = 2.5

const judge = (m: Sculpt) => m.at([0, 0, 0], [0, 0, 0], () => carve(m), PULL)
function carve(m: Sculpt) {
  m.joint('base', [0, 0, 0])
  m.block([CORE, 0.9], [0, 0, 0], [1.9, 0.13, 1.7], { bevel: 0.3 })
  m.block([CORE2, 1], [0, 0.13, 0], [1.66, 0.08, 1.48], { bevel: 0.3 })
  m.joint('body', [0, 0.21, 0])
  m.turned(
    CLOTH,
    [
      [0.21, 0.5],
      [0.7, 0.54],
      [1.3, 0.47],
      [2.0, 0.34],
    ],
    { n: 10 },
  )
  // The robe hangs in deep flutes, and stands open at the front.
  for (let i = 1; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2
    const long = i % 2 ? 0 : 0.07
    m.shell(
      [CORE, i % 2 ? 1 : 0.88],
      [
        [0.24 + long, i % 2 ? 0.84 : 0.77],
        [0.95, i % 2 ? 0.7 : 0.64],
        [1.62, i % 2 ? 0.6 : 0.55],
        [2.02, i % 2 ? 0.44 : 0.4],
      ],
      a - 0.37,
      a + 0.37,
      { n: 2, thick: 0.08 },
    )
    m.shell(
      [CORE2, 1],
      [
        [0.22 + long, i % 2 ? 0.87 : 0.8],
        [0.32 + long, i % 2 ? 0.86 : 0.79],
      ],
      a - 0.38,
      a + 0.38,
      { n: 2, thick: 0.11 },
    )
  }
  // Shoulders like the scrolls at the head of a column. The beam runs out of them.
  m.both(() => {
    m.at([0.62, BEAM, 0.1], [Math.PI / 2, 0, 0], () =>
      m.turned(
        [CORE, 1],
        [
          [-0.36, 0.38],
          [0.3, 0.41],
        ],
        { n: 9 },
      ),
    )
    m.limb(
      [CORE2, 1],
      Array.from({ length: 13 }, (_, i) => {
        const a = 1.2 - i * 0.72,
          d = 0.31 * (1 - i / 14)
        return [0.62 + d * Math.sin(a), BEAM + d * Math.cos(a), 0.42 + i * 0.004, 0.052] as const
      }),
      { n: 5, roll: 0 },
    )
  })
  m.block([CORE2, 1], [0, 2.0, 0.02], [1.5, 0.12, 0.78], { bevel: 0.2 })
  m.block([CORE, 1], [0, 2.12, 0.02], [1.24, 0.09, 0.62], { bevel: 0.2 })

  m.joint('mask', [0, 2.14, 0.04], 'body')
  m.turned(CLOTH, [
    [2.12, 0.24],
    [2.3, 0.22],
  ])
  // A long blank face with a heavy brow.
  m.at([0, 0, 0.06], [0, 0, 0], () => {
    m.block([CORE, 1], [0, 2.18, 0], [0.62, 0.28, 0.6], { bevel: 0.24, top: 1.16 })
    m.block([CORE, 0.96], [0, 2.66, -0.02], [0.8, 0.42, 0.76], { bevel: 0.26, top: 0.74 })
    m.block(VISOR, [0, 2.36, -0.04], [0.7, 0.34, 0.64], { bevel: 0.24 })
    // What was behind the cloth all along.
    m.sign(
      GLOW,
      [
        [-0.3, 0],
        [-0.14, 0.13],
        [0.14, 0.13],
        [0.3, 0],
        [0.14, -0.13],
        [-0.14, -0.13],
      ],
      { at: [0, FACE, 0.285], deep: 0.02 },
    )
    m.sign(INK, glyphs.spark, { at: [0, FACE, 0.306], size: 0.24 })
  })
  // The blindfold, in two halves that never quite meet.
  for (const [name, up] of [
    ['blind', 1],
    ['shut', -1],
  ] as const) {
    m.joint(name, [0, FACE, 0.06], 'mask')
    m.at([0, 0, 0.06], [0, 0, 0], () =>
      m.block(VISOR, [0, up > 0 ? FACE + 0.022 : FACE - 0.19, -0.02], [0.86, 0.168, 0.76], { bevel: 0.24 }),
    )
  }
  // The ends of its knot never hang still.
  for (const s of [-1, 1]) {
    m.joint('knot' + s, [s * 0.36, FACE, -0.24], 'mask')
    m.sign(
      [CLOTH, 1.3],
      [
        [0, 0.09],
        [0.5 * s, 0.05],
        [1.02 * s, 0.13],
        [0.88 * s, -0.04],
        [0.98 * s, -0.24],
        [0.46 * s, -0.16],
        [0, -0.09],
      ],
      { at: [s * 0.36, FACE, -0.26], deep: 0.04, line: 0.0105 },
    )
  }
  // A crown of nails, driven in from behind.
  m.joint('halo', [0, FACE + 0.1, -0.34], 'mask')
  m.at([0, FACE + 0.1, -0.36], [Math.PI / 2, 0, 0], () =>
    m.turned(
      [CORE2, 1],
      [
        [-0.05, 0.4],
        [0.05, 0.4],
      ],
      { n: 10 },
    ),
  )
  for (let i = -3; i <= 3; i++)
    m.at([0, FACE + 0.1, -0.36], [0, 0, i * 0.52], () =>
      m.limb(
        [GLOW2, 1],
        [
          [0, 0.46, 0, 0.05],
          [0, 0.58, 0, 0.075],
          [0, i % 2 ? 0.86 : 1.08, 0, 0],
        ],
        { n: 5 },
      ),
    )

  m.joint('beam', [0, BEAM, 0])
  m.block([CORE2, 1], [0, BEAM - 0.12, 0], [1.3, 0.24, 0.26], { bevel: 0.3 })
  m.both(() => {
    const [x, y, z] = HAND
    m.limb(
      CLOTH,
      [
        [0.6, y, 0.02, 0.21],
        [1.0, y + 0.02, 0.14, 0.17],
        [1.45, y + 0.02, 0.3, 0.14],
      ],
      { n: 8 },
    )
    m.limb(
      [CORE2, 1],
      [
        [1.36, y + 0.02, 0.27, 0.19],
        [1.5, y + 0.02, 0.32, 0.17],
        [2.3, y, 0.6, 0.12],
        [2.7, y, 0.73, 0.17],
        [2.82, y, 0.77, 0.16],
      ],
      { n: 8 },
    )
    for (const u of [0.3, 0.62])
      m.limb(
        CLOTH,
        [
          [1.36 + 1.24 * u, y, 0.27 + 0.43 * u, 0.185 - 0.05 * u],
          [1.36 + 1.24 * u + 0.09, y, 0.3 + 0.43 * u, 0.18 - 0.05 * u],
        ],
        { n: 8 },
      )
    m.limb(
      CLOTH,
      [
        [2.7, y, 0.74, 0.12],
        [x - 0.08, y + 0.02, z - 0.06, 0.12],
      ],
      { n: 7 },
    )
    m.at([x - 0.02, y + 0.06, z - 0.1], [0.15, 0.5, 0], () => mitt(m, [CORE, 1], 0.95), 0.52)
  })

  // The needle hangs point down until there is something to divide.
  m.joint('sword', [0, 1.98, 0.76], 'body')
  m.block([CORE2, 1], [0, 1.66, 0.76], [0.62, 0.11, 0.17], { bevel: 0.25 })
  m.block(CLOTH, [0, 1.77, 0.76], [0.12, 0.26, 0.12], { bevel: 0.25 })
  m.lump([CORE2, 1], [0, 2.09, 0.76], [0.1, 0.1, 0.1], { rows: 2 })
  m.sign(
    [CORE, 1.12],
    [
      [-0.15, 0],
      [0.15, 0],
      [0.12, -0.98],
      [0, -1.24],
      [-0.12, -0.98],
    ],
    { at: [0, 1.66, 0.73], deep: 0.06, line: 0.0105 },
  )
  m.sign(
    [CLOTH, 1],
    [
      [-0.025, 0],
      [0.025, 0],
      [0.015, -0.9],
      [-0.015, -0.9],
    ],
    { at: [0, 1.62, 0.79], deep: 0.012 },
  )
}

// One pan of the scales, on three chains that meet in the fist above it.
function pan(m: Sculpt) {
  const top = (BEAM * PULL[1] * size) / enemies.pan.scale - 0.5
  m.joint('body', [0, top, 0])
  m.turned(
    [CORE2, 1],
    [
      [0.05, 0.24],
      [0.12, 0.56],
      [0.3, 0.8],
      [0.42, 0.86],
      [0.42, 0.74],
      [0.26, 0.56],
    ],
    { n: 10, cap: CLOTH },
  )
  m.turned(
    CLOTH,
    [
      [0.02, 0.18],
      [0.08, 0.32],
    ],
    { n: 8 },
  )
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + Math.PI / 3
    const x = 0.79 * Math.sin(a),
      z = 0.79 * Math.cos(a)
    m.lump([CORE2, 1], [x, 0.44, z], [0.1, 0.1, 0.1], { n: 6, rows: 2 })
    // Links, seen first from the side and then edge on.
    const links = 6
    for (let j = 0; j < links; j++) {
      const link = (t: number, r: number) => [x * (1 - t), 0.46 + (top - 0.46) * t, z * (1 - t), r] as const
      m.limb(
        j % 2 ? [CORE2, 1] : CLOTH,
        [link(j / links, 0.03), link((j + 0.5) / links, j % 2 ? 0.055 : 0.045), link((j + 1) / links, 0.03)],
        { n: 5, roll: 0 },
      )
    }
  }
  // Blocks of lead, the weight of a town. They grow with the load.
  m.joint('load', [0, 0.24, 0], 'body')
  m.block([CLOTH, 1.1], [0, 0.26, 0], [0.84, 0.44, 0.76], { top: 0.84 })
  m.block([CLOTH, 1.25], [0.06, 0.7, 0], [0.54, 0.34, 0.5], { top: 0.8, turn: [0, 0.4, 0] })
  m.sign(GLOW, glyphs.cross, { at: [0, 0.49, 0.36], size: 0.27, turn: [-0.14, 0, 0], deep: 0.03 })
}

const GOLD = 0xffd05a
const inks = [0xfff3df, 0x2c2540, GOLD, 0xffc23d, 0x2c2540, 0xffc23d] as const
const cut = (carve: (m: Sculpt) => void) => {
  const m = new Sculpt()
  carve(m)
  return m.finish()
}
let bench: ReturnType<typeof cut> | undefined
let dish: ReturnType<typeof cut> | undefined

export class Verdict extends Creature {
  // How far its eyes are open, its sword is up and its knot is behind.
  private open = 0
  private raised = 0
  private trail = 0
  constructor() {
    super(inks, (bench ??= cut(judge)))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    this.relax()
    this.art.effects.palette.value[GLOW].set(GOLD).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    const v = actor?.verdict
    const level = !rig && v?.state === LEVEL
    const { body, mask, blind, shut, halo, beam, sword } = this.bone
    this.open += ((level ? 1 : 0) - this.open) * toward(level ? 6 : 4, dt)
    // In its death the blindfold comes off.
    const see = rig ? rig.roar : this.open
    if (level) this.clean(0.25)
    const hit = pose.hit ?? 0
    const tilt = pose.menu ? -0.1 : rig ? rig.look : (v?.tilt ?? 0)
    // Up as the stroke is aimed, down as it lands. It bends back to lift the
    // blade and comes down behind it.
    const raise = pose.menu ? 0.15 : v?.cut || v?.state === SENTENCE ? 1 : 0
    this.raised = rig ? rig.grip : this.raised + (raise - this.raised) * toward(raise ? 4 : 20, dt)
    const lift = this.raised
    const chop = !raise && !rig ? Math.min(1, lift * 2) : 0
    body.rotation.x =
      0.015 * Math.sin(t * 1.1) - 0.11 * lift + 0.3 * chop + 0.17 * see + 0.4 * (rig?.limp ?? 0)
    // The judge leans with its own scales, a little less than the beam does.
    body.rotation.z = -0.07 * tilt + 0.03 * see * Math.sin(t * 23) * hit
    body.scale.y = 1 - 0.12 * (rig?.land ?? 0)
    // It listens for the lighter side.
    mask.rotation.z = (0.2 * tilt + 0.03 * Math.sin(t * 0.7)) * (1 - see)
    mask.rotation.y = -0.22 * tilt * (1 - see) + 0.05 * Math.sin(t * 0.5) * (1 - see)
    // Level, it has to look up at whoever is in front of it.
    mask.rotation.x = 0.1 - 0.16 * lift - (rig ? 0.05 : 0.62) * see
    blind.position.y += 0.15 * see
    shut.position.y -= 0.07 * see
    halo.rotation.z = -tilt * 0.4 + 0.02 * Math.sin(t * 0.8)
    halo.scale.setScalar(1 + 0.16 * see + 0.05 * see * Math.sin(t * 8))
    beam.rotation.z = -tilt * Math.asin(VERDICT.travel / VERDICT.pans.x)
    // The needle leans the way the beam does until it is drawn.
    sword.rotation.x = -2.8 * lift - 0.17 * see
    sword.scale.setScalar(1 + 0.4 * lift)
    sword.rotation.z = 0.16 * tilt * (1 - lift) + 0.02 * Math.sin(t * 1.3)
    // The knot trails behind every move of the head, and the wind has the rest.
    const drag = mask.rotation.z + body.rotation.z
    this.trail += (drag - this.trail) * toward(3, dt)
    for (const s of [-1, 1]) {
      const end = this.bone['knot' + s]
      end.rotation.z = 0.16 * Math.sin(t * 3.1 + s) + s * 0.12 + 2.4 * (this.trail - drag)
      end.rotation.y = s * (0.35 + 0.2 * Math.sin(t * 4.3 + s * 2)) + 0.5 * chop * s
    }
    const fx = this.art.effects
    fx.power.value = level ? 0.06 + 0.05 * Math.sin(t * 8) : v?.fury ? 0.04 : 0
    fx.pigment.value.set(0xffc23d)
    this.sink(fall)
  }
}

export class Pan extends Creature {
  private swing = 0
  private full = 0
  constructor() {
    super(inks, (dish ??= cut(pan)))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig, owner?: Actor) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    this.relax()
    this.full += ((pose.gauge ?? 0) - this.full) * toward(9, dt)
    this.art.effects.palette.value[GLOW].set(GOLD).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    const { body, load } = this.bone
    const tilt = rig ? rig.look : (owner?.verdict?.tilt ?? 0)
    const side = actor && east(actor) ? 1 : -1
    // However far the beam tips, a pan stops at the floor.
    const rise = Math.max(0.02, 0.5 - (tilt * side * VERDICT.travel) / 2)
    // It swings from the fist on its chains when it is hit.
    this.swing = Math.max(this.swing - dt * 1.6, pose.hit ?? 0)
    this.skin.position.y = rise
    const sway = Math.max(this.swing, rig?.kick ?? 0)
    body.rotation.z = 0.05 * sway * Math.sin(t * (rig ? 5 : 11)) + 0.014 * Math.sin(t * 1.7 + side)
    body.rotation.x = 0.035 * sway * Math.cos(t * (rig ? 4 : 9)) + 0.01 * Math.sin(t * 1.3 + side)
    load.scale.setScalar(Math.max(0.001, Math.min(1.05, Math.sqrt(this.full * 3.4))))
    this.clean(0.1)
    this.art.effects.power.value = 0.1 * this.swing
    this.art.effects.pigment.value.set(0xffffff)
    this.sink(fall)
  }
}
