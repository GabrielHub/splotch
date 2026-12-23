// Bellows: a pufferfish patched together out of sailcloth, with a diver's port
// for a face. Every blow blows it up. How full it is shows three ways: its
// size, its quills, and the bolts round the glass that light one by one.
import { Quaternion, Vector3 } from 'three'
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { CLOTH, CLOTH2, CORE, CORE2, GLOW, INK, Sculpt, STEEL, VISOR, type Bend, type V } from '../sculpt'
import { BELLOWS, BRISTLE, BURST, FLAT, GULP, RISE, SWIM } from '../systems/bosses/bellows'
import { clamp, Creature, Lag, mix, ramp, smooth, Spring, toward } from './creature'
import { eyes, glyphs } from './parts'

const TAU = Math.PI * 2
const GORES = 6
// A sack of six gores between six straps. The middle of a gore goes in and out
// with the air, and the straps hold.
const ROWS = [-78, -52, -26, 0, 26, 52, 78].map((d) => (d * Math.PI) / 180)
// The quills: which way each one points, how long it is, and whether it stands
// on a gore or on a strap. None where the port, the fins or the tail are.
const QUILLS = [
  ...[60, 120, 180, 240, 300].map((a) => [a, 50, 0.6, 1]),
  ...[60, 120, 240, 300].map((a) => [a, 8, 0.66, 1]),
  ...[60, 120, 180, 240, 300].map((a) => [a, -40, 0.56, 1]),
  ...[90, 150, 210, 270].map((a) => [a, 30, 0.44, 0]),
].map(([turn, up, long, gore]) => {
  const a = (turn * Math.PI) / 180,
    b = (up * Math.PI) / 180
  const out = new Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b))
  // Laid flat it points back, away from the face.
  const back = new Vector3(0, up >= 0 ? 0.8 : -0.45, -1)
  back.addScaledVector(out, -back.dot(out)).normalize()
  return { out, long, gore: !!gore, hinge: new Vector3().crossVectors(out, back).normalize() }
})
const BOLTS = 10
const FACES = ['calm', 'glare', 'held', 'wide', 'spent'] as const
type Face = (typeof FACES)[number]

// Its radius in metres, and how far its quills are up, at this much air.
const held = (air: number) => BELLOWS.size.least + (BELLOWS.size.most - BELLOWS.size.least) * air
const girth = (air: number) => held(air) * (0.52 + 0.16 * air)
const stood = (air: number) => ramp(air, 0.18, 0.92)
// How far it reaches with its quills, and how high its middle floats so that
// they clear the floor. In metres.
export function puffed(air: number) {
  const r = girth(air),
    up = stood(air)
  return { r: r * (1.1 + 0.52 * up), mid: r * (1.06 + 0.24 * up) + 0.36 }
}

function carve() {
  const m = new Sculpt()
  m.joint('core', [0, 0, 0])
  m.joint('body', [0, 0, 0], 'core')
  m.joint('puff', [0, 0, 0], 'core')
  m.on('body')
  // The front gore folds inwards behind the port, and that is its throat.
  const point = (r: number, i: number): V => {
    const a = ((i - 1) / (GORES * 2)) * TAU,
      y = Math.sin(ROWS[r]),
      k = Math.cos(ROWS[r])
    if (i === 1 && Math.abs(r - 3) < 2) return [0, y * 0.6, 0.3]
    return [Math.sin(a) * k, y, Math.cos(a) * k]
  }
  const bend: Bend = (p) => {
    const a = Math.atan2(p.x, p.z),
      d = Math.hypot(p.x, p.z)
    const on = Math.abs(Math.cos((a * GORES) / 2))
    const deep = Math.hypot(p.x, p.y, p.z) < 0.7
    return ['puff', deep || d < 0.3 ? 0 : smooth((on - 0.35) / 0.4)]
  }
  m.loft(
    ROWS.map((_, r) => Array.from({ length: GORES * 2 }, (_, i) => point(r, i))),
    (band, side) => {
      if ((side === 0 || side === 1) && band > 1 && band < 4) return [VISOR, 1]
      const patch = Math.floor((side + 1) / 2) % 2
      if (band < 2) return [CORE2, patch ? 0.93 : 1]
      if (band > 4) return CLOTH
      return [CORE, patch ? 0.88 : 1]
    },
    { bend, cap: CLOTH, base: [CORE2, 0.9] },
  )
  // Straps over the seams, stitched down with a buckle each.
  for (let i = 0; i < GORES; i++) {
    const a = ((i + 0.5) / GORES) * TAU
    m.at([0, 0, 0], [0, a, 0], () => {
      m.loft(
        ROWS.map((b) => {
          const y = Math.sin(b),
            z = Math.cos(b)
          return [
            [-0.075, y * 0.97, z * 0.97],
            [0.075, y * 0.97, z * 0.97],
            [0.06, y * 1.05, z * 1.05],
            [-0.06, y * 1.05, z * 1.05],
          ] as V[]
        }),
        CLOTH,
      )
      m.at([0, 0.32, 0.99], [-0.34, 0, 0], () => m.block(STEEL, [0, -0.08, 0.04], [0.23, 0.17, 0.07]))
    })
  }
  // A square of other cloth sewn on where it tore before.
  m.on('puff')
  for (const [a, y, turn] of [
    [2.24, 0.12, 0.35],
    [-1.02, -0.36, -0.3],
  ] as const)
    m.at([Math.sin(a) * 0.96, y, Math.cos(a) * 0.96], [-y, a, turn], () =>
      m.block([CLOTH2, 1.1], [0, -0.13, -0.03], [0.27, 0.27, 0.08], { bevel: 0.08 }),
    )

  // The port: a brass-bolted ring that stands proud, with the glass on a hinge.
  m.joint('port', [0, 0, 0], 'core')
  m.at([0, 0, 0], [Math.PI / 2, 0, 0], () => {
    // A ring of its own thickness, so that the throat stays open.
    for (let i = 0; i < BOLTS; i++) {
      const a = (i / BOLTS) * TAU
      m.shell(
        STEEL,
        [
          [0.72, 0.68],
          [1.16, 0.72],
          [1.24, 0.66],
        ],
        a,
        a + TAU / BOLTS,
        { n: 1, thick: 0.18 },
      )
    }
  })
  m.sign(VISOR, glyphs.dot, { at: [0, 0, 0.38], size: 1.14, deep: 0.04 })
  m.joint('gullet', [0, 0, 0.44], 'port')
  m.sign(GLOW, glyphs.dot, { at: [0, 0, 0.44], size: 0.5, deep: 0.03 })
  m.on('port')
  for (let i = 0; i < 4; i++)
    m.at([0, 0, 0.56], [0, 0, (i / 4) * TAU + 0.4], () => m.block(CLOTH2, [0, 0.05, 0], [0.1, 0.5, 0.05]))
  for (let i = 0; i < BOLTS; i++) {
    // From the bottom up on both sides, as water would fill it.
    const a = Math.PI + ((i % 2 ? 1 : -1) * (Math.floor(i / 2) + 0.5) * TAU) / BOLTS
    const at: V = [Math.sin(a) * 0.6, Math.cos(a) * 0.6, 1.22]
    m.on('port')
    m.block(INK, [at[0], at[1] - 0.075, at[2] - 0.01], [0.15, 0.15, 0.05], { bevel: 0.3, line: 0 })
    m.joint('bolt' + i, at, 'port')
    m.block(GLOW, [at[0], at[1] - 0.065, at[2]], [0.13, 0.13, 0.09], { bevel: 0.3 })
  }
  m.joint('hatch', [0, 0.52, 1.2], 'port')
  m.at([0, 0, 1.13], [Math.PI / 2, 0, 0], () => {
    m.turned(
      CLOTH,
      [
        [0, 0.52],
        [0.1, 0.55],
        [0.16, 0.5],
      ],
      { n: 10 },
    )
    m.turned(
      VISOR,
      [
        [0.05, 0.47],
        [0.18, 0.46],
        [0.22, 0.4],
      ],
      { n: 10 },
    )
  })
  m.block(STEEL, [0, 0.46, 1.17], [0.34, 0.15, 0.16])
  const front = 1.355
  m.joint('calm', [0, 0.02, front], 'hatch')
  eyes(m, 'dot', 0.19, 0.04, front, 0.2)
  m.joint('glare', [0, 0.02, front], 'hatch')
  eyes(m, 'slash', 0.2, 0.05, front, 0.34)
  m.joint('wide', [0, 0.02, front], 'hatch')
  eyes(m, 'dot', 0.2, 0.05, front, 0.33)
  m.both(() => m.sign(VISOR, glyphs.dot, { at: [0.2, 0.05, front + 0.012], size: 0.17, deep: 0.02 }))
  m.joint('spent', [0, 0.02, front], 'hatch')
  eyes(m, 'cross', 0.2, 0.03, front, 0.27)
  // Eyes screwed shut over a breath it can hardly hold.
  m.joint('held', [0, 0.02, front], 'hatch')
  m.both(() =>
    m.sign(
      GLOW,
      [
        [0.15, 0.14],
        [-0.13, 0],
        [0.15, -0.14],
        [0.15, -0.05],
        [0.04, 0],
        [0.15, 0.05],
      ],
      { at: [0.2, 0.05, front], size: 1.05 },
    ),
  )

  // The relief valve on its back, screwed down tight.
  m.joint('valve', [0, 0.95, 0], 'core')
  m.turned(
    STEEL,
    [
      [0.9, 0.2],
      [1.08, 0.18],
      [1.1, 0.27],
      [1.17, 0.27],
    ],
    { n: 8 },
  )
  m.joint('wheel', [0, 1.17, 0], 'valve')
  m.turned(
    STEEL,
    [
      [1.14, 0.06],
      [1.3, 0.06],
    ],
    { n: 6 },
  )
  m.turned(
    [CORE, 1.05],
    [
      [1.27, 0.23],
      [1.31, 0.29],
      [1.36, 0.23],
    ],
    { n: 6 },
  )
  m.block([CORE, 1.05], [0.27, 1.27, 0], [0.16, 0.1, 0.12])

  QUILLS.forEach(({ out, long }, i) => {
    m.joint('quill' + i, [out.x, out.y, out.z], 'core')
    const at = (d: number, r: number) => [out.x * d, out.y * d, out.z * d, r] as const
    m.limb(CLOTH, [at(0.94, 0.15), at(1.03, 0.14), at(1.06, 0.1)], { n: 6 })
    m.limb([CORE2, 1.06], [at(1.0, 0.09), at(1 + long * 0.5, 0.06), at(1 + long, 0)], { n: 5 })
  })

  // Oars of sailcloth, stiffened with battens, in two pieces so they can fold.
  const oar = (shape: [number, number][], paint: V) =>
    m.sign([CLOTH2, paint[0]], shape, { deep: 0.06, line: 0.012, roll: 0.02 })
  m.both((side) => {
    m.joint('fin' + side, [0.98, -0.1, 0.02], 'core')
    m.at([0.98, -0.1, 0.02], [0, 0, 0], () => {
      m.lump(CLOTH, [0, 0, 0.03], [0.14, 0.14, 0.14], { n: 6 })
      oar(
        [
          [0.02, 0.1],
          [0.36, 0.28],
          [0.36, -0.26],
          [0.02, -0.1],
        ],
        [1, 0, 0],
      )
      m.limb(CLOTH, [
        [0, 0, 0.03, 0.055],
        [0.4, 0.01, 0.03, 0.045],
      ])
      m.joint('tip' + side, [0.35, 0, 0.03], 'fin' + side)
      oar(
        [
          [0.34, 0.27],
          [0.72, 0.44],
          [0.66, 0.16],
          [0.8, 0.02],
          [0.64, -0.14],
          [0.68, -0.4],
          [0.34, -0.25],
        ],
        [1.12, 0, 0],
      )
      for (const [x, y] of [
        [0.67, 0.36],
        [0.74, 0.02],
        [0.63, -0.33],
      ] as const)
        m.limb(CLOTH, [
          [0.34, y * 0.3, 0.03, 0.045],
          [x, y, 0.03, 0.02],
        ])
    })
  })
  m.joint('tail', [0, 0.02, -0.94], 'core')
  m.limb(CLOTH, [
    [0, 0.02, -0.86, 0.24],
    [0, 0.02, -1.02, 0.17],
    [0, 0.02, -1.28, 0.11],
  ])
  m.turned(
    [CORE2, 1],
    [
      [-0.05, 0.2],
      [0.05, 0.2],
    ],
    { at: [0, 0.02, -1.06], turn: [Math.PI / 2, 0, 0], n: 7 },
  )
  m.joint('fluke', [0, 0.02, -1.24], 'tail')
  m.at([0.03, 0.02, -1.22], [0, Math.PI / 2, 0], () => {
    oar(
      [
        [0, 0.08],
        [0.4, 0.56],
        [0.56, 0.5],
        [0.36, 0],
        [0.5, -0.42],
        [0.34, -0.46],
        [0, -0.08],
      ],
      [1.06, 0, 0],
    )
    for (const [x, y] of [
      [0.44, 0.47],
      [0.35, 0],
      [0.38, -0.38],
    ] as const)
      m.limb(CLOTH, [
        [0, 0, 0.03, 0.05],
        [x, y, 0.03, 0.02],
      ])
  })
  // Ballast, on short ropes from its straps. It hangs down whatever it does.
  for (const [i, a] of [Math.PI / 2, -Math.PI / 2, Math.PI].entries()) {
    const y = -0.42,
      r = 0.95
    const x = Math.sin(a === Math.PI ? a - Math.PI / 6 : a) * r,
      z = Math.cos(a === Math.PI ? a - Math.PI / 6 : a) * r
    m.joint('bag' + i, [x, y, z], 'core')
    m.at([x, y, z], [0, a, 0], () => {
      m.limb(
        [CORE2, 0.9],
        [
          [0, 0.02, 0, 0.03],
          [0, -0.2, 0, 0.03],
        ],
      )
      m.lump(CLOTH, [0, -0.32, 0], [0.13, 0.16, 0.12], { n: 6 })
      m.block([CORE2, 1], [0, -0.22, 0], [0.12, 0.05, 0.12])
    })
  }
  return m.finish()
}

let cast: ReturnType<typeof carve> | undefined
const spun = new Quaternion(),
  down = new Quaternion()
const sides = [1, -1] as const

export class Bellows extends Creature {
  private state = SWIM
  private length = 1
  // Its air, as the picture shows it. It overshoots a little with each breath.
  private readonly swell = new Spring(1.7, 0.42, BELLOWS.start)
  // Taller and thinner, or the other way about.
  private readonly jelly = new Spring(2.7, 0.2)
  private readonly gape = new Spring(3.1, 0.42)
  private readonly pitch = new Spring(1.6, 0.6)
  private readonly bank = new Spring(1.4, 0.5)
  private readonly stand = new Spring(3.2, 0.45)
  private readonly sag = new Spring(1.5, 0.62)
  private readonly bags = [new Lag(1.5, 0.25), new Lag(1.4, 0.25), new Lag(1.3, 0.25)]
  private spin = 0
  private stroke = 0
  private twist = 0
  private heading = 0
  private struck = 0
  private lull = 1
  private face: Face = 'calm'
  constructor() {
    super([0xff9326, 0x2a2433, 0x8ff2ff, 0xffe7bd, 0x57457e, 0xffffff], (cast ??= carve()))
    this.animate(0)
  }
  private seat(name: string, w: number, h: number, l: number, k: number) {
    const b = this.bone[name]
    b.position.set(b.position.x * w * k, b.position.y * h * k, b.position.z * l * k)
    return b
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const b = rig ? undefined : actor?.bellows
    const state = b?.state ?? SWIM
    const total = Math.max(b?.clock ?? 0, 0)
    if (state !== this.state) {
      if (this.state === RISE) this.jelly.v = -5.5
      if (state === BURST) this.jelly.v = 5
      if (state === FLAT) this.jelly.v = -3
      this.state = state
      this.length = Math.max(0.1, total)
    } else if (total > this.length) {
      // The second of an angry pair.
      this.length = total
      if (state === RISE) this.jelly.v = -5.5
    }
    const done = b ? clamp(1 - total / this.length) : 0
    const flat = state === FLAT
    this.bare(flat)
    if (flat) this.clean(0.25)
    this.lull += dt
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) {
      // A blow rings through it like a drum, and through a sack hardly at all.
      const force = Math.min(1, 0.3 + this.lull)
      this.jelly.v -= force * (flat ? 0.7 : 1.7)
      this.pitch.v -= force * 0.9
      this.lull = 0
    }
    this.struck = hit

    const goal = rig ? rig.air : (b?.air ?? BELLOWS.start)
    if (rig) this.swell.set(goal)
    const air = Math.max(0, rig ? goal : this.swell.to(goal, dt))
    const sag = rig ? rig.limp : clamp(this.sag.to(flat ? 1 : 0, dt), 0, 1.1)
    if (rig) this.sag.set(sag)
    // Coming round, it draws itself up off the floor over the last second.
    const wake = flat ? smooth((1.1 - total) / 1.1) : 0
    const slack = sag * (1 - 0.7 * wake)

    // It trembles when it is nearly full, and just before its quills fly.
    const full = ramp(air, 0.74, 1)
    const brink = state === BRISTLE ? ramp(done, 0.25, 0.9) : (rig?.kick ?? 0)
    const shake = state === BURST ? 0 : Math.max(0.55 * full * (1 - slack), brink)
    const quake = shake * Math.sin(t * 43)

    // Its breath in its mouth: how far the glass is up.
    let open = 0
    if (rig) open = rig.roar
    else if (state === GULP)
      open = ramp(done, 0, 0.12) * (1 - ramp(done, 0.93, 1)) * (1 + 0.05 * Math.sin(t * 23))
    else if (state === BURST) open = 0.8 + 0.28 * Math.sin(t * 34)
    else if (flat) open = 0.85 * (1 - wake)
    const gape = rig ? open : this.gape.to(open, dt)
    if (rig) this.gape.set(open)

    // Shape. Rising it crouches, stretches, then comes down broad.
    let form = 0
    if (state === RISE)
      form =
        -0.2 * ramp(done, 0, 0.07) * (1 - ramp(done, 0.07, 0.14)) +
        0.13 * ramp(done, 0.1, 0.2) -
        0.1 * ramp(done, 0.45, 0.7)
    if (state === GULP) form = -0.06 * gape
    if (state === BRISTLE) form = -0.07 * ramp(done, 0.4, 0.9)
    if (rig) form = -0.25 * rig.land
    this.jelly.to(form, dt)
    const jelly = clamp(this.jelly.x, -0.34, 0.34)
    const breath = 0.022 * Math.sin(t * (flat ? 1.7 : 2.3)) * (1 + slack)
    const draw = state === BRISTLE ? 0.08 * ramp(done, 0.3, 0.95) : 0
    const w = (1 - jelly * 0.6 + breath + 0.022 * quake - draw) * (1 + 0.8 * slack),
      h = (1 + jelly + breath - 0.022 * quake - draw) * (1 - 0.48 * slack),
      l = (1 - jelly * 0.35 + breath - draw + 0.1 * gape * (state === BURST ? 1 : 0.3)) * (1 + 0.6 * slack)
    // The gores hang in folds between the straps, or strain out past them.
    const bulge = mix(mix(0.8, 1.13, smooth(air * 1.1)), 0.66, slack) + 0.015 * quake + 0.5 * breath

    this.relax()
    const { core, body, puff, port, hatch, gullet, valve, wheel, tail, fluke } = this.bone
    const size = actor ? girth(air) / (rig ? actor.scale : this.root.scale.x || 1) : 0.55
    this.skin.scale.setScalar(size)
    const metres = actor ? girth(air) : size
    // Afloat it clears the floor. Spent, it lies on it.
    const bob = 0.07 * Math.sin(t * 1.9)
    const { r, mid } = puffed(air)

    // Rolling, its longest quills come round underneath.
    const round = Math.abs(Math.sin(this.spin / 2))
    const afloat =
      (actor ? mix(mid, Math.max(mid, r + 0.12), round) : size * 1.4) / metres + (rig ? 0 : bob / metres)
    core.position.y = mix(afloat * Math.max(1, h * 1.04), 1.02 * h + 0.5 * round, clamp(slack))
    if (rig) this.stand.set(stood(air))
    // They lie back, then stand up all at once before they fly.
    const ready =
      state === BRISTLE ? mix(0, 1.12, ramp(done, 0.28, 0.5)) : stood(air) * (state === BURST ? 0.55 : 1)
    const up = (rig ? stood(air) : this.stand.to(ready * (1 - slack), dt)) + 0.05 * quake
    const loosed = clamp(this.attackTime / 0.75)
    body.scale.set(w, h, l)
    puff.scale.set(w * bulge, h * mix(bulge, 1, 0.5), l * bulge)
    QUILLS.forEach(({ gore, hinge }, i) => {
      const q = this.seat('quill' + i, w, h, l, gore ? bulge : 1)
      q.quaternion.setFromAxisAngle(hinge, (1 - up) * 1.36 + 0.03 * Math.sin(t * 3 + i * 1.7))
      const s = state === SWIM || state === BRISTLE ? mix(0.05, 1, smooth((loosed - 0.3) / 0.7)) : 1
      q.scale.setScalar(s * mix(0.92, 1.04, up))
    })

    // The port keeps its shape when the sack does not.
    port.position.set(0, -0.12 * slack, (l - 1) * 0.9 + 0.1 * (bulge - 1))
    port.rotation.x = -0.5 * slack
    port.scale.setScalar(1 + 0.06 * gape - 0.04 * full)
    hatch.rotation.x = -1.75 * gape + 0.02 * quake
    gullet.scale.setScalar(0.35 + 0.65 * clamp(gape) * (1 + 0.12 * Math.sin(t * (flat ? 4 : 19))))
    for (let i = 0; i < BOLTS; i++) {
      // Lit from the bottom. The last ones blink.
      const lit = clamp(air * BOLTS * 1.06 - i)
      const blink = air > 0.86 && Math.sin(t * 17) < 0 ? 0.55 : 1
      this.bone['bolt' + i].scale.setScalar(Math.max(0.001, smooth(lit) * blink * (flat ? 0 : 1)))
    }
    const look = rig?.look ?? 0
    let face: Face = 'calm'
    if (flat && wake < 0.6) face = 'spent'
    else if (rig)
      face =
        rig.kick > 0.25 ? 'held' : look > 0.3 || rig.roar > 0.5 ? 'wide' : rig.limp > 0.5 ? 'spent' : 'calm'
    else if (state === BURST) face = 'wide'
    else if (state === GULP || state === RISE) face = 'glare'
    else if (state === BRISTLE) face = done > 0.3 ? 'held' : 'glare'
    else if (air > 0.8) face = 'held'
    else if (b?.fury) face = 'glare'
    this.face = face
    const wink = Math.sin(t * 0.83 + 1) > 0.988 ? 0.12 : 1
    for (const f of FACES) {
      const e = this.bone[f]
      const on = f === this.face
      e.scale.set(on ? 1 : 0.001, on ? (f === 'calm' ? wink : 1) : 0.001, on ? 1 : 0.001)
    }

    // The valve sits up on the swell and rattles when it holds too much.
    valve.position.y = 0.95 * h
    valve.rotation.set(-0.2 + 0.05 * quake - 0.3 * slack, 0, 0.07 * shake * Math.sin(t * 57) + 0.3 * slack)
    this.twist += dt * (state === BURST ? 24 : state === GULP ? 7 : 5 * full)
    wheel.rotation.y = this.twist
    wheel.position.y += 0.05 * full * Math.abs(Math.sin(t * 21))

    // Swimming. The tail pushes, the body answers, and the oars trim.
    const pace = pose.speed ?? 0
    this.stroke +=
      dt *
      (state === BURST
        ? 34
        : state === RISE
          ? 17
          : state === GULP
            ? 13
            : 3.6 + 1.6 * Math.min(4, pace) + 3 * full)
    const swish = Math.sin(this.stroke),
      late = Math.sin(this.stroke - 1.1)
    const small = mix(1.3, 0.86, air) * (1 - 0.1 * slack)
    const wag = (state === BURST ? 0.75 : 0.42) * (1 - 0.85 * slack)
    this.seat('tail', w, h, l, mix(1, bulge, 0.8))
    tail.scale.setScalar(small)
    tail.rotation.set(0.12 * slack, wag * swish, 0)
    fluke.rotation.y = wag * 1.3 * late
    for (const s of sides) {
      const fin = this.seat('fin' + s, w, h, l, 1)
      fin.scale.setScalar(small)
      // On its way up it rows, falling it holds them up like a diver.
      const phase = this.stroke * (state === RISE ? 1 : 0.8) + (s > 0 ? 0 : state === RISE ? 0 : 0.8)
      const beat = Math.sin(phase),
        after = Math.sin(phase - 0.9)
      const dive = state === RISE ? ramp(done, 0.6, 0.8) : 0
      const deep = (state === RISE ? 0.7 : 0.32) * (1 - dive) * (1 - slack)
      fin.rotation.set(
        0,
        s * (0.35 + 0.3 * after * (1 - slack) - 0.5 * gape * (1 - slack)),
        s * (deep * beat + 0.8 * dive + 0.1 * slack + 0.05 * quake),
      )
      this.bone['tip' + s].rotation.set(
        0,
        s * 0.25 * after * (1 - slack),
        s * (deep * 1.1 * after - 0.12 * slack),
      )
    }

    // It leans into the water it swims through, and rolls into its turns.
    const yaw = this.root.rotation.y
    let turned = yaw - this.heading
    turned -= Math.round(turned / TAU) * TAU
    this.heading = yaw
    const rate = dt > 0 ? clamp(turned / dt, -3, 3) : 0
    const nose =
      state === RISE
        ? -0.35 * ramp(done, 0, 0.2) + 0.95 * ramp(done, 0.4, 0.75)
        : state === GULP
          ? -0.1 * gape
          : state === BRISTLE
            ? 0.12
            : flat
              ? -0.1
              : 0.05 * pace
    this.pitch.to(rig ? 0 : nose, dt)
    this.bank.to(rig || flat ? 0 : -0.12 * rate, dt)
    // Let go, it spins like a balloon.
    if (state === BURST) this.spin += dt * 13
    else {
      // And finishes the turn it was in.
      const rest = Math.round(this.spin / TAU) * TAU
      this.spin += (rest - this.spin) * toward(flat ? 13 : 7, dt)
    }
    core.rotation.set(
      this.pitch.x + 0.03 * Math.sin(t * 1.4) * (1 - slack),
      -0.12 * wag * late,
      this.bank.x + this.spin + 0.05 * Math.sin(t * 1.3) * (1 - slack) + 0.02 * quake,
    )

    // Whatever way it is turned, ballast hangs down.
    this.root.updateWorldMatrix(true, false)
    this.root.getWorldQuaternion(spun)
    down.copy(core.quaternion).invert()
    this.bags.forEach((lag, i) => {
      const bag = this.seat('bag' + i, w, h, l, 1)
      this.skin.updateWorldMatrix(true, true)
      lag.follow(bag, dt, 1.2)
      const most = slack > 0.5 ? 0.3 : 1
      this.level.setFromAxisAngle(across, clamp(lag.z * 1.1 * most, -1, 1) + (i === 2 ? 1.4 * slack : 0))
      bag.quaternion.copy(state === BURST ? this.level : down.clone().multiply(this.level))
      this.level.setFromAxisAngle(
        ahead,
        clamp(-lag.x * 1.1 * most, -1, 1) + (i === 2 ? 0 : i ? -1 : 1) * 1.45 * slack,
      )
      bag.quaternion.multiply(this.level)
      bag.scale.setScalar(mix(1.2, 0.85, air))
    })
    const fx = this.art.effects
    fx.power.value =
      state === BRISTLE
        ? 0.18 * brink * (1 + Math.sin(t * 20))
        : 0.16 * full * (1 + Math.sin(t * 14)) * (1 - slack)
    fx.pigment.value.set(0xfff3d2)
    this.sink(fall)
  }
}
const across = new Vector3(1, 0, 0),
  ahead = new Vector3(0, 0, 1)
