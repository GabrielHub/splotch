// Penny, the bank, and the magpies that rob it. China is stiff, so the pig's
// body never bends. Its neck, legs, ears, tail and the ticket on its ear do.
import { MathUtils, Quaternion, Vector3 } from 'three'
import { Carved, ease, type Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import {
  BONE,
  CLOTH,
  CLOTH2,
  CORE,
  CORE2,
  GLOW,
  GLOW2,
  INK,
  Sculpt,
  STEEL,
  VISOR,
  WHITE,
  type V,
} from '../sculpt'
import { AIM, CHARGE, LEAP, OVER, PIGGY, SNEEZE, SNUFFLE } from '../systems/bosses/piggy'
import { eyes, glyphs } from './parts'

const TAU = Math.PI * 2
const { clamp, lerp } = MathUtils

// Something loose on the end of something moving. It overshoots, then settles.
class Spring {
  x = 0
  v = 0
  private readonly stiff: number
  private readonly drag: number
  constructor(stiff: number, drag: number) {
    this.stiff = stiff
    this.drag = drag
  }
  to(goal: number, dt: number) {
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.012) {
      const h = Math.min(left, 0.012)
      this.v += ((goal - this.x) * this.stiff - this.v * this.drag) * h
      this.x += this.v * h
    }
    return this.x
  }
  set(x: number) {
    this.x = x
    this.v = 0
  }
}

// The body is a lathe laid on its side: how far along it is, and its radius.
const HULL: readonly (readonly [number, number])[] = [
  [-1.2, 0.4],
  [-0.95, 0.8],
  [-0.3, 1],
  [0.45, 0.98],
  [0.95, 0.74],
]
const SIDES = 10
// A point on the flat faces of the body, `u` round from its belly.
function glaze(u: number, z: number, out = 0): V {
  let i = 1
  while (i < HULL.length - 1 && HULL[i][0] < z) i++
  const [[z0, r0], [z1, r1]] = [HULL[i - 1], HULL[i]]
  const off = u - (Math.round((u * SIDES) / TAU) * TAU) / SIDES
  const r = (lerp(r0, r1, (z - z0) / (z1 - z0)) * Math.cos(Math.PI / SIDES)) / Math.cos(off) + out
  return [Math.sin(u) * r, -Math.cos(u) * r, z]
}

// Every length below is in the units the pig was drawn in, and this is how big
// that is on the actor.
const K = 0.76
const MID: V = [0, 0.86, -0.08]
const FEET: V[] = [
  [0.42, 0, 0.42],
  [-0.42, 0, 0.42],
  [0.42, 0, -0.6],
  [-0.42, 0, -0.6],
]
const ANKLE = 0.13

function pig() {
  const m = new Sculpt()
  m.joint('hull', MID)
  m.at(MID, [0, 0, 0], () => {
    m.at(
      [0, 0, 0],
      [Math.PI / 2, 0, 0],
      () =>
        m.turned(
          CORE,
          HULL.map(([y, r]) => [y, r] as const),
          { n: SIDES },
        ),
      K,
    )
  })
  m.at(
    MID,
    [0, 0, 0],
    () => {
      // The slot, wide enough to see down.
      m.block([CORE2, 1], [0, 0.89, -0.1], [0.54, 0.14, 1.06], { bevel: 0.2 })
      m.block(INK, [0, 0.99, -0.1], [0.26, 0.055, 0.84], { bevel: 0.1, line: 0 })
      m.sign(
        [GLOW2, 1],
        [
          [-0.045, -0.36],
          [0.045, -0.36],
          [0.045, 0.36],
          [-0.045, 0.36],
        ],
        { at: [0, 1.046, -0.1], turn: [-Math.PI / 2, 0, 0], deep: 0.008 },
      )
      // Gold in every crack from the last time it was dropped.
      for (const crack of [
        [
          [2.62, 0.5],
          [2.3, 0.22],
          [2.36, -0.06],
          [1.98, 0.16],
          [1.72, 0.02],
        ],
        [
          [2.3, 0.22],
          [2.05, 0.5],
          [2.12, 0.74],
        ],
        [
          [3.72, -0.72],
          [4.02, -0.42],
          [3.94, -0.14],
          [4.34, -0.34],
          [4.6, -0.2],
        ],
        [
          [4.02, -0.42],
          [4.28, -0.72],
        ],
        [
          [3.55, 0.52],
          [3.86, 0.66],
          [4.1, 0.5],
        ],
      ])
        for (let i = 1; i < crack.length; i++)
          m.limb(
            [GLOW2, 1],
            [
              [...glaze(crack[i - 1][0], crack[i - 1][1], 0.005), 0.036],
              [...glaze(crack[i][0], crack[i][1], 0.005), i === crack.length - 1 ? 0.012 : 0.032],
            ],
            { n: 4, roll: 0, line: 0.008 },
          )
      // The door it was emptied by, on one flank.
      m.at([0.94, -0.02, -0.16], [0, Math.PI / 2, 0], () => {
        m.at([0, 0, 0], [Math.PI / 2, 0, 0], () => {
          m.turned(
            [CORE2, 1],
            [
              [-0.1, 0.45],
              [0.05, 0.42],
            ],
            { n: 10 },
          )
          m.turned(
            CLOTH,
            [
              [0, 0.33],
              [0.09, 0.29],
            ],
            { n: 10 },
          )
        })
      })
      // On the other, a flower somebody small painted over the damage.
      const at = glaze(TAU * 0.75, -0.12, 0.004)
      m.at(at, [0, -Math.PI / 2, 0], () => {
        for (let i = 0; i < 5; i++)
          m.sign(WHITE, glyphs.dot, {
            at: [0.2 * Math.sin((i * TAU) / 5), 0.2 * Math.cos((i * TAU) / 5), 0],
            size: 0.25,
            deep: 0.012,
          })
        m.sign([CORE2, 1], glyphs.dot, { size: 0.18, deep: 0.02 })
      })
      // The wheel on the door.
      m.joint('dial', [1.04, -0.02, -0.16], 'hull')
      m.at([1.04, -0.02, -0.16], [0, Math.PI / 2, 0], () => {
        for (let i = 0; i < 5; i++) {
          const a = (i * TAU) / 5
          m.limb(
            [CORE2, 1],
            [
              [0, 0, 0.02, 0.055],
              [Math.sin(a) * 0.27, Math.cos(a) * 0.27, 0.02, 0.05],
            ],
            { n: 5 },
          )
        }
        m.lump([CORE2, 1], [0, 0, 0.04], [0.1, 0.1, 0.08], { n: 6 })
      })

      m.joint('tail', [0, 0.28, -1.1], 'hull')
      m.limb(
        [CLOTH2, 1.1],
        [
          [0, 0.24, -1, 0.1],
          [0.16, 0.38, -1.3, 0.09],
          [0.16, 0.56, -1.42, 0.08],
        ],
      )
      m.joint('tip', [0.16, 0.54, -1.42], 'tail')
      m.limb(
        [CLOTH2, 1.1],
        [
          [0.17, 0.5, -1.4, 0.075],
          [-0.02, 0.68, -1.38, 0.075],
          [-0.05, 0.82, -1.54, 0.06],
          [0.08, 0.96, -1.6, 0],
        ],
      )

      // The head: black glass under a heavy brow.
      m.joint('head', [0, 0, 0.72], 'hull')
      m.at([0, 0.02, 0.92], [0.06, 0, 0], () => {
        // A rolled neck, deep enough to fill the gap when the head goes down.
        m.turned(
          [CLOTH2, 1],
          [
            [-0.5, 0.6],
            [-0.3, 0.68],
            [-0.08, 0.68],
            [0.12, 0.6],
          ],
          { n: 10, turn: [Math.PI / 2, 0, 0] },
        )
        m.block(CORE, [0, -0.52, 0.12], [1.28, 1.14, 0.72], { bevel: 0.24, top: 0.92 })
        // The brow comes down over the glass in the middle.
        m.loft(
          [
            [
              [-0.67, 0.36, 0.3],
              [0, 0.27, 0.3],
              [0.67, 0.36, 0.3],
              [0.62, 0.36, 0.56],
              [0, 0.27, 0.68],
              [-0.62, 0.36, 0.56],
            ],
            [
              [-0.65, 0.6, 0.26],
              [0, 0.56, 0.26],
              [0.65, 0.6, 0.26],
              [0.5, 0.57, 0.46],
              [0, 0.54, 0.54],
              [-0.5, 0.57, 0.46],
            ],
          ],
          CORE,
        )
        m.sign(
          VISOR,
          [
            [-0.52, -0.2],
            [0.52, -0.2],
            [0.55, 0.36],
            [-0.55, 0.36],
          ],
          { at: [0, 0.12, 0.46], turn: [-0.04, 0, 0], deep: 0.05, line: 0.012 },
        )
        m.both(() =>
          m.limb(BONE, [
            [0.4, -0.38, 0.42, 0.13],
            [0.62, -0.32, 0.68, 0.12],
            [0.66, -0.06, 0.86, 0.075],
            [0.58, 0.2, 0.9, 0],
          ]),
        )
        m.both(() =>
          m.limb(
            [CORE2, 1],
            [
              [0.585, -0.33, 0.63, 0.145],
              [0.64, -0.27, 0.73, 0.135],
            ],
            { n: 7 },
          ),
        )
        // One lit shape each for angry, hungry and knocked silly.
        for (const [name, glyph, size, x, y] of [
          ['slash', 'slash', 0.38, 0.3, 0.2],
          ['wide', 'dot', 0.24, 0.32, 0.2],
          ['cross', 'cross', 0.27, 0.32, 0.18],
        ] as const) {
          m.joint(name, [0, y, 0.52], 'head')
          eyes(m, glyph, x, y, 0.515, size)
        }
        m.joint('snout', [0, -0.2, 0.44], 'head')
        m.at([0, -0.2, 0.44], [Math.PI / 2, 0, 0], () =>
          m.turned(
            [CLOTH2, 1.15],
            [
              [0, 0.38],
              [0.3, 0.35],
              [0.32, 0.39],
              [0.42, 0.39],
              [0.46, 0.33],
            ],
            { n: 10, squash: 0.86 },
          ),
        )
        m.both(() =>
          m.sign(
            INK,
            glyphs.dot.map(([x, y]) => [x * 0.75, y * 1.15] as const),
            {
              at: [0.14, -0.2, 0.9],
              size: 0.2,
              deep: 0.012,
            },
          ),
        )
        for (const s of [1, -1]) {
          m.joint('ear' + s, [s * 0.42, 0.5, 0.34], 'head')
          m.at([s * 0.44, 0.46, 0.34], [-0.1, s * 0.34, s * -0.5], () => {
            const leaf = [
              [-0.25, 0],
              [0.25, 0],
              [0.29, 0.3],
              [0.05, 0.68],
              [-0.24, 0.34],
            ].map(([x, y]) => [x * s, y] as const)
            m.sign(CORE, leaf, { deep: 0.13, line: 0.0105, roll: 0.02 })
            m.sign(
              [CLOTH2, 1],
              leaf.map(([x, y]) => [x * 0.6, y * 0.62 + 0.1]),
              { at: [0, 0, 0.13], deep: 0.015 },
            )
          })
        }
        // A pawn ticket, still tied to one ear.
        m.joint('tag', [0.86, 0.72, 0.32], 'ear1')
        m.at([0.86, 0.72, 0.34], [0, 0.35, 0], () => {
          m.limb(
            INK,
            [
              [0, 0.02, 0, 0.016],
              [0, -0.16, 0, 0.016],
            ],
            { n: 4, line: 0 },
          )
          m.sign(
            WHITE,
            [
              [-0.15, -0.6],
              [0.15, -0.6],
              [0.15, -0.24],
              [0.07, -0.14],
              [-0.07, -0.14],
              [-0.15, -0.24],
            ],
            { deep: 0.03, line: 0.0105 },
          )
          for (const y of [-0.34, -0.43])
            m.sign([CLOTH2, 1], glyphs.bar, { at: [0, y, 0.032], size: 0.2, deep: 0.008 })
        })
      })
    },
    K,
  )
  // Legs run from the ankle to somewhere well inside the body, so they can
  // reach without coming apart. `aim` stretches them.
  FEET.forEach((foot, i) => {
    m.joint('leg' + i, [0, 0, 0])
    m.block(CORE, [0, 0, 0], [0.36, 1, 0.36], { bevel: 0.24, top: 1.3 })
    m.joint('hoof' + i, foot)
    m.at(foot, [0, 0, 0], () => {
      m.block([CORE2, 1], [0, 0, 0], [0.42, 0.17, 0.44], { bevel: 0.2, top: 0.94 })
      m.block(INK, [0, 0.01, 0.2], [0.035, 0.12, 0.05], { bevel: 0.1, line: 0 })
    })
  })
  return m.finish()
}

function bird() {
  const m = new Sculpt()
  m.joint('body', [0, 0.72, 0])
  // A tailcoat, with a white front.
  m.at([0, 0.74, 0.02], [Math.PI / 2 - 0.22, 0, 0], () =>
    m.turned(
      CLOTH,
      [
        [-0.5, 0.06],
        [-0.28, 0.2],
        [0.08, 0.31],
        [0.34, 0.22],
        [0.44, 0.1],
      ],
      { n: 8 },
    ),
  )
  m.lump(WHITE, [0, 0.67, 0.19], [0.25, 0.24, 0.28], { n: 7, line: 0.008 })
  m.both(() => {
    m.limb(STEEL, [
      [0.1, 0.56, -0.02, 0.035],
      [0.12, 0.32, -0.08, 0.03],
    ])
    for (const x of [-0.07, 0.07])
      m.limb(STEEL, [
        [0.12, 0.33, -0.08, 0.03],
        [0.12 + x, 0.25, 0.06, 0],
      ])
  })
  m.joint('head', [0, 0.94, 0.24])
  m.lump(CLOTH, [0, 1.04, 0.32], [0.23, 0.21, 0.24], { n: 8 })
  m.shell(
    VISOR,
    [
      [0.98, 0.21],
      [1.05, 0.245],
      [1.14, 0.22],
    ],
    -1.1,
    1.1,
    { n: 4, thick: 0.06, at: [0, 0, 0.33], line: 0.006 },
  )
  eyes(m, 'slash', 0.11, 1.09, 0.545, 0.15, [-0.1, 0.42, 0])
  m.limb(
    [CORE2, 1],
    [
      [0, 1.0, 0.5, 0.095],
      [0, 0.97, 0.7, 0.06],
      [0, 0.89, 0.86, 0],
    ],
    { n: 6 },
  )
  // Slicked back.
  m.limb(CLOTH, [
    [0, 1.2, 0.26, 0.09],
    [0, 1.29, 0.06, 0.06],
    [0, 1.38, -0.1, 0],
  ])
  m.joint('tail', [0, 0.72, -0.36])
  for (const [x, long, paint] of [
    [-0.13, 0.62, CLOTH],
    [0.13, 0.62, CLOTH],
    [0, 0.95, CORE],
  ] as const)
    m.at([x * 0.6, 0.72, -0.34], [-Math.PI / 2 - 0.08, 0, x * 1.2], () =>
      m.sign(
        paint,
        [
          [-0.06, 0],
          [0.06, 0],
          [0.12, long * 0.8],
          [0, long],
          [-0.12, long * 0.8],
        ],
        { deep: 0.035, line: 0.0105, at: [0, 0, x ? -0.03 : 0] },
      ),
    )
  for (const s of [1, -1]) {
    // Two joints a side, so the tip trails the arm.
    m.joint('wing' + s, [s * 0.2, 0.84, 0.05])
    const flat = (points: [number, number][], paint: number, y: number) =>
      m.at([0, y, 0], [-Math.PI / 2, 0, 0], () =>
        m.sign(
          paint,
          points.map(([x, z]) => [s * x, -z] as const),
          { deep: 0.04, line: 0.0105 },
        ),
      )
    flat(
      [
        [0.14, 0.26],
        [0.62, 0.32],
        [0.66, -0.16],
        [0.14, -0.26],
      ],
      CLOTH,
      0.84,
    )
    m.joint('tip' + s, [s * 0.62, 0.86, 0.08], 'wing' + s)
    flat(
      [
        [0.56, 0.31],
        [0.98, 0.2],
        [1.0, -0.12],
        [0.6, -0.14],
      ],
      WHITE,
      0.845,
    )
    for (let i = 0; i < 3; i++)
      flat(
        [
          [0.6 + i * 0.17, -0.04],
          [0.76 + i * 0.17, 0],
          [0.92 + i * 0.2, -0.42 + i * 0.09],
          [0.74 + i * 0.19, -0.44 + i * 0.07],
        ],
        CORE,
        0.835 - i * 0.012,
      )
  }
  // What it is carrying off.
  m.joint('coin', [0, 0.9, 0.84])
  m.turned(
    [GLOW2, 1],
    [
      [-0.03, 0.17],
      [0.03, 0.17],
    ],
    { n: 10, at: [0, 0.8, 0.84], turn: [Math.PI / 2, 0, 0], roll: 0.03 },
  )
  return m.finish()
}

let pigArt: ReturnType<typeof pig> | undefined, birdArt: ReturnType<typeof bird> | undefined

const hip = new Vector3(),
  foot = new Vector3(),
  held = new Vector3(),
  ankle = new Vector3(),
  flat = new Quaternion(),
  toes = new Quaternion()
const across = new Vector3(1, 0, 0)

abstract class Creature extends Carved {
  constructor(inks: readonly number[], { parents, ...art }: ReturnType<Sculpt['finish']>) {
    super([inks[0], inks[1], inks[2]], { ...art, pivots: { ...art.pivots } })
    for (let i = 0; i < 3; i++) this.art.effects.palette.value[10 + i].set(inks[3 + i])
    // Hang each joint from the one it belongs to.
    for (const [name, parent] of Object.entries(parents)) {
      if (!parent) continue
      const at = art.pivots[name],
        from = art.pivots[parent]
      this.bone[parent].add(this.bone[name])
      this.pivots[name] = [at[0] - from[0], at[1] - from[1], at[2] - from[2]]
      this.bone[name].position.fromArray(this.pivots[name])
    }
    this.root.updateMatrixWorld(true)
  }
  protected rest(dt: number, pose: Pose, rig?: Rig) {
    this.clock += dt
    this.attackTime += dt
    const fx = this.art.effects
    fx.hitFlash.value = Math.max(this.flash.update(dt, pose.hit ?? 0), rig?.flash ?? 0)
    fx.shock.value = Math.min(1, Math.max(0, (this.shockTime -= dt)) * 8)
    fx.scorch.value = Math.max(pose.heat ?? 0, fx.scorch.value - dt * 1.15)
    fx.heat.value = pose.heat ?? 0
    for (const key in this.bone) {
      const b = this.bone[key]
      b.position.fromArray(this.pivots[key])
      b.rotation.set(0, 0, 0)
      b.scale.setScalar(1)
    }
    return this.dead >= 0 ? ease((this.dead += dt) / 1.45) : 0
  }
}

// How far a leg carries it in one step, and how much of a stride it is down for.
const STEP = 0.52,
  DOWN = 0.5
const GOLD = 0xffc22e

export class Penny extends Creature {
  private state = -1
  private stride = 0
  private yaw = 0
  private hurt = 0
  private speed = 0
  // Over on its side, head down, and the springs its loose parts hang on.
  private readonly over = new Spring(90, 8.5)
  private readonly dip = new Spring(160, 20)
  private readonly rear = new Spring(130, 13)
  private readonly squat = new Spring(260, 17)
  private readonly nod = new Spring(210, 15)
  private readonly shove = new Spring(240, 13)
  private readonly lean = new Spring(80, 12)
  private readonly ear = new Spring(170, 9)
  private readonly tail = new Spring(130, 7)
  private readonly tag = new Spring(75, 3.6)
  constructor() {
    super([0xff9dbb, 0x2a2230, 0xfff3c8, GOLD, 0xe0668e, GOLD], (pigArt ??= pig()))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.rest(dt, pose, rig)
    const t = this.clock,
      { bone } = this,
      fx = this.art.effects
    const k = rig ? undefined : actor?.piggy
    const state = k?.state ?? -1
    const lying = rig ? rig.grip : state === OVER ? 1 : 0
    this.bare(state === OVER)
    if (state === OVER) for (const u of [fx.heat, fx.scorch]) u.value = Math.min(u.value, 0.25)

    // What it has just stopped doing carries on into the next thing.
    if (state !== this.state) {
      if (this.state === CHARGE) this.rear.v -= 3.4
      if (this.state === LEAP) this.squat.v += 5
      if (this.state === SNEEZE) this.nod.v += 13
      if (state === OVER) this.over.v += 2.5
      this.state = state
    }
    const hit = pose.hit ?? 0
    if (hit > this.hurt + 0.2) {
      this.shove.v += 1.5
      this.tag.v += 5
      this.ear.v -= 5
    }
    this.hurt = hit

    const speed = pose.speed ?? 0
    const gained = dt > 0 ? clamp((speed - this.speed) / dt, -60, 60) : 0
    this.speed = speed
    const yaw = actor ? Math.atan2(actor.dx, actor.dz) : 0
    const turned = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw))
    this.yaw = yaw
    const lean = this.lean.to(clamp(dt > 0 ? (turned / dt) * 0.05 : 0, -0.16, 0.16), dt)

    const run = clamp(speed * 0.6, 0, 1)
    const gallop = state === CHARGE ? 1 : 0
    const reach = STEP * (1 + 0.5 * gallop)
    this.stride += (speed * DOWN * dt) / (reach * (this.root.scale.x || 1))
    const beat = this.stride * TAU
    const aim = state === AIM ? clamp(1 - k!.clock / PIGGY.aim, 0, 1) : 0
    const wind = state === SNEEZE ? clamp(1 - k!.clock / PIGGY.sneeze.seconds, 0, 1) : 0
    const draw = state === SNUFFLE ? 1 : (rig?.air ?? 0)
    const height = !rig && state === LEAP ? clamp(actor!.y / 2.5, 0, 1) : 0
    const crouch = state === LEAP && height < 0.05 ? 1 : 0

    const over = rig ? rig.grip : this.over.to(lying, dt)
    if (rig) this.over.set(rig.grip)
    const up = 1 - clamp(over, 0, 1)
    const dip = this.dip.to(
      Math.max(state === AIM ? 0.5 + 0.5 * aim : 0, gallop, 0.35 * draw, rig?.look ?? 0) * up,
      dt,
    )
    const rear = this.rear.to((0.32 * wind + 0.42 * (rig?.roar ?? 0) + 0.2 * height) * -1, dt)
    const sag = this.squat.to(crouch * 0.2 + aim * 0.05 + (rig?.land ?? 0) * 0.24, dt)
    const shove = this.shove.to(0, dt)

    // The body: carried on its legs, or rolled over onto its flank with the
    // slot toward the near edge.
    const { hull, head, snout } = bone
    const side = actor && actor.dx < 0 ? -1 : 1
    const fill = k?.fill ?? 0
    const breath = 0.012 * Math.sin(t * 2.3)
    const fat = 1 + 0.13 * fill + 0.05 * draw * Math.sin(t * 9) + breath
    const kick = rig?.kick ?? (state === OVER ? clamp(k!.clock / PIGGY.over, 0.25, 1) : 0)
    hull.scale.set(fat, fat, 1 + 0.05 * fill)
    const bounce = run * Math.abs(Math.sin(beat)) * (0.05 + 0.05 * gallop)
    hull.position.y += (bounce - sag + 0.05 * fill) * up + 0.03 * height - 0.06 * over
    hull.position.z += (-0.12 * aim - 0.16 * shove) * up
    hull.rotation.set(
      (rear + 0.1 * dip + run * 0.045 * Math.sin(beat * 2 + 0.6) * (1 + 1.6 * gallop) - 0.08 * shove) * up,
      0,
      side * 1.24 * over +
        over * kick * 0.05 * Math.sin(t * 11) +
        (lean + run * 0.05 * Math.sin(beat) * (1 - 0.6 * gallop) + 0.012 * aim * Math.sin(t * 47)) * up,
    )
    // Rearing turns about its back legs, not its middle.
    if (rear < 0) hull.position.y -= rear * 0.42 * up
    hull.updateMatrix()

    // The head leads, and gets there a little late.
    const nod = this.nod.to(0.32 * dip - 0.42 * wind - 0.3 * (rig?.roar ?? 0) + 0.2 * draw + 0.25 * over, dt)
    head.rotation.x = nod - 0.04 * run * Math.sin(beat * 2)
    head.rotation.y = up * (0.05 * Math.sin(t * 0.9) * (1 - dip) + 0.03 * aim * Math.sin(t * 31))
    head.rotation.z = 0.04 * Math.sin(t * 1.3) * up + side * 0.16 * over
    head.position.z += 0.05 * draw - 0.07 * aim + 0.08 * gallop
    const sniff = draw * (0.16 + 0.12 * Math.sin(t * 23))
    snout.scale.set(1 + sniff + 0.3 * wind, 1 + sniff + 0.3 * wind, 1 + 0.35 * draw - 0.25 * wind)
    snout.rotation.z = 0.06 * Math.sin(t * 6.1) * Math.max(0, Math.sin(t * 0.7)) * up

    // Whatever is loose is left behind by whatever moves.
    const jolt = -gained * 0.012 + hull.rotation.x * 0.5
    const ear = this.ear.to(jolt - 0.55 * gallop + 0.42 * draw - 0.2 * run * Math.sin(beat * 2), dt)
    const tail = this.tail.to(jolt + 0.3 * run * Math.sin(beat), dt)
    const tag = this.tag.to(0.8 * gallop - jolt * 1.4 + 0.4 * run * Math.sin(beat * 2 + 1), dt)
    for (const s of [1, -1]) {
      bone['ear' + s].rotation.set(
        ear + 0.06 * Math.sin(t * 2.7 + s),
        0,
        s * (0.05 * Math.sin(t * 1.9 + s) - 0.2 * over),
      )
    }
    bone.tag.rotation.set(
      tag - ear - head.rotation.x - hull.rotation.x,
      0,
      // With that ear on the floor, the ticket lies down on it too.
      -hull.rotation.z - head.rotation.z + 0.1 * Math.sin(t * 2.2) * up + (side < 0 ? 1.5 * over : 0),
    )
    bone.tail.rotation.set(tail * 0.5, 0.35 * Math.sin(t * (gallop ? 19 : 5)), 0)
    bone.tip.rotation.set(tail * 0.8, 0.5 * Math.sin(t * (gallop ? 19 : 5) - 0.9), 0)
    bone.dial.rotation.x = 0.5 * Math.sin(t * 0.6) + fill * 2 + over * t * 2.4 * kick

    // Feet stay where they are put. Off the ground they go with the body.
    const free = Math.max(clamp(over * 1.6, 0, 1), clamp(height * 2, 0, 1))
    for (let i = 0; i < 4; i++) {
      const [x, , z] = FEET[i]
      const front = i < 2,
        lift = front ? clamp(-rear * 4 - 0.35, 0, 1) : 0
      const loose = Math.max(free, lift)
      // Trots on diagonals, gallops in pairs.
      const turn =
        this.stride + (gallop ? (front ? 0 : 0.42) + (x > 0 ? 0.09 : 0) : x > 0 === front ? 0 : 0.5)
      const p = turn - Math.floor(turn)
      foot.set(x, 0, z)
      let bend = 0
      if (p < DOWN) foot.z += run * reach * (0.5 - p / DOWN)
      else {
        const q = (p - DOWN) / (1 - DOWN)
        foot.z += run * reach * (ease(q) - 0.5)
        foot.y += run * (0.17 + 0.12 * gallop) * Math.sin(Math.PI * q)
        bend = run * 0.9 * Math.sin(Math.PI * q) * (1 - q)
      }
      // One hoof rakes the ground before it goes.
      if (state === AIM && i === 0) {
        const q = (t * 2.1) % 1
        foot.z += q < 0.6 ? 0.2 - 0.62 * ease(q / 0.6) : -0.42 + 0.62 * ease((q - 0.6) / 0.4)
        foot.y += q < 0.6 ? 0 : 0.2 * Math.sin((Math.PI * (q - 0.6)) / 0.4)
        bend = q < 0.6 ? 0 : 0.7
      }
      // Heels dug in at the end of a charge, and braced to breathe in.
      foot.z += (front ? 1 : 0.3) * Math.max(0, -this.rear.v) * 0.03 * up + draw * (front ? 0.1 : -0.06)
      foot.x += Math.sign(x) * 0.06 * draw
      const wave = kick * Math.sin(t * (12 + i) + i * 2.1)
      held
        // On its side it lies on its flank, with the hooves under it drawn in.
        .set(
          x * (1 + 0.1 * height - (x * side < 0 ? 0.42 * over : 0)),
          -MID[1] + 0.05 + 0.18 * height,
          z * (1 + 0.35 * height),
        )
        .add(hip.set(0, 0.05 * Math.abs(wave), 0.2 * wave * over))
        .applyMatrix4(hull.matrix)
      foot.lerp(held, loose)
      toes.setFromAxisAngle(
        across,
        bend + loose * (0.5 * wave * over + (lift ? 0.5 : 0) - height * 0.4 * (front ? 1 : -1)),
      )
      flat.identity().slerp(hull.quaternion, loose).multiply(toes)
      const hoof = bone['hoof' + i]
      hoof.position.copy(foot)
      hoof.quaternion.copy(flat)
      ankle.set(0, ANKLE, 0).applyQuaternion(flat).add(foot)
      hip.set(x * 0.92, -0.26, z * 0.92 + 0.04).applyMatrix4(hull.matrix)
      this.aim(bone['leg' + i], ankle, hip)
    }

    // Its face shows one thing at a time.
    const silly = over > 0.5 || state === OVER,
      wide = !silly && (draw > 0.5 || wind > 0)
    const blink = Math.max(0, Math.sin(t * 1.1) - 0.985) * 66
    const lid = Math.max(0.1, 1 - blink - 0.7 * hit) * (1 + 0.35 * dip) * (rig ? 1 - 0.95 * rig.shut : 1)
    bone.slash.scale.set(1, lid, 1).multiplyScalar(silly || wide ? 0.001 : 1)
    bone.wide.scale.setScalar(wide ? 1 + 0.1 * Math.sin(t * 19) + 0.25 * wind : 0.001)
    bone.cross.scale.setScalar(silly ? 1 + 0.12 * Math.sin(t * 8) : 0.001)

    const lamp = fx.palette.value[GLOW],
      gold = fx.palette.value[GLOW2]
    lamp.set(0xfff3c8)
    // The fuller it is, the more light there is behind the cracks.
    gold.set(GOLD).multiplyScalar(0.9 + 0.35 * fill + 0.2 * over)
    if (k?.fury) {
      gold.offsetHSL(-0.045 - 0.03 * Math.sin(t * 7), 0, 0.06)
      lamp.set(0xffc27a)
    }
    lamp.multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    fx.power.value = Math.max(k?.fury ? 0.06 + 0.04 * Math.sin(t * 7) : 0, 0.28 * wind)
    fx.pigment.value.set(wind ? 0xff6a24 : 0xffb84a)
    this.sink(fall)
  }
}

export class Magpie extends Creature {
  private readonly bank = new Spring(60, 9)
  private yaw = 0
  constructor() {
    super([0x5b4fb0, 0x2f2650, 0xfff3c8, GOLD, 0x4a3f86, GOLD], (birdArt ??= bird()))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor) {
    const fall = this.rest(dt, pose)
    const t = this.clock,
      { bone } = this
    const phase = actor ? Number(actor.id.slice(4)) * 1.7 : 0
    const laden = Math.min(3, actor?.range ?? 0)
    const bite = actor?.windup ? actor.charge : 0
    const speed = Math.min(1, (pose.speed ?? 0) * 0.25)
    const yaw = actor ? Math.atan2(actor.dx, actor.dz) : 0
    const turned = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw))
    this.yaw = yaw
    const lean = this.bank.to(clamp(dt > 0 ? (-turned / dt) * 0.12 : 0, -0.7, 0.7), dt)
    // Down hard, up easy. The more it carries, the harder it works.
    const at = t * (13 + 3 * laden) + phase
    const beat = Math.sin(at + 0.45 * Math.sin(at))
    const { skin } = this
    skin.position.y = 0.42 + 0.1 * Math.sin(t * 3.1 + phase) - 0.09 * beat - 0.06 * laden + 0.35 * bite
    skin.rotation.set(0.08 + 0.3 * speed - 0.6 * bite, 0, lean + 0.3 * (pose.hit ?? 0))
    for (const s of [1, -1]) {
      bone['wing' + s].rotation.set(0, s * 0.18 * speed, s * (0.16 + 0.72 * beat + 0.5 * bite))
      bone['tip' + s].rotation.z = s * (0.5 * Math.sin(at - 1.1) - 0.1)
    }
    // The head stays level while the rest of it bobs.
    bone.head.rotation.x = -skin.rotation.x * 0.8 - 0.35 * bite + 0.12 * laden
    bone.head.position.y += 0.05 * beat
    bone.coin.position.y += 0.05 * beat - 0.02 * laden
    bone.coin.rotation.y = 0.5 * Math.sin(t * 5 + phase)
    bone.coin.scale.setScalar(laden ? 0.8 + 0.25 * laden : 0.001)
    bone.tail.rotation.x = 0.12 * Math.sin(at - 1.6) - 0.35 * bite
    bone.tail.rotation.y = -lean * 0.4
    this.art.effects.palette.value[GLOW].set(0xfff3c8).multiplyScalar(1 - fall)
    this.sink(fall)
  }
}
