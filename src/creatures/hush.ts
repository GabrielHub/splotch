// Hush: a conductor with nobody left to play. A long coat hanging in the air,
// organ pipes up its back, a fermata for a halo and a single bar of light for
// a face. One hand keeps time. The other asks you to be quiet.
import { Euler, Quaternion, Vector3 } from 'three'
import type { Rig } from '../carved'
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
  RUBBER,
  Sculpt,
  VISOR,
  type Bend,
  type V,
} from '../sculpt'
import { BEAT, OPEN, PLAYING, WRITING } from '../systems/bosses/staff'
import { clamp, Creature, Lag, mix, smooth, Spring, toward } from './creature'
import { eyes, glyphs, mitt } from './parts'

const TAU = Math.PI * 2
const sides = [1, -1] as const
const SHOULDER: V = [0.5, 1.58, 0]
const UPPER = 0.66,
  FORE = 0.62
const WAIST = 0.98,
  KNEE = 0.52

function carve() {
  const m = new Sculpt()
  m.joint('body', [0, 1.1, 0])
  m.joint('waist', [0, WAIST, 0], 'body')
  m.joint('hem', [0, KNEE, 0], 'waist')
  const hang: Bend = (p) =>
    p.y > 0.76 ? ['waist', smooth((1.16 - p.y) / 0.4)] : ['hem', smooth((0.72 - p.y) / 0.4)]
  // One long coat, open down the front. There is nothing in it.
  const open = 0.27
  m.on('body')
  m.shell(
    CLOTH,
    [
      [0.78, 0.7],
      [1.1, 0.58],
      [1.42, 0.5],
      [1.74, 0.5],
    ],
    open,
    TAU - open,
    { n: 9, thick: 0.07, bend: (p) => ['waist', smooth((1.16 - p.y) / 0.4)] },
  )
  m.on('waist')
  m.shell(
    CLOTH,
    [
      [0.1, 0.98],
      [0.42, 0.84],
      [0.8, 0.7],
    ],
    open,
    TAU - open,
    { n: 9, thick: 0.07, bend: hang },
  )
  m.on('hem')
  m.shell(
    [CORE2, 1],
    [
      [0.04, 1.0],
      [0.14, 0.99],
    ],
    open,
    TAU - open,
    { n: 9, thick: 0.1 },
  )
  // Its tails, cut to points.
  m.joint('tails', [0, 0.1, 0], 'hem')
  for (const [a, l] of [
    [2.2, 0.3],
    [2.75, 0.44],
    [TAU - 2.75, 0.44],
    [TAU - 2.2, 0.3],
  ])
    m.at([Math.sin(a) * 0.93, 0.08, Math.cos(a) * 0.93], [0, a, 0], () =>
      m.sign(
        CLOTH2,
        [
          [-0.26, 0.1],
          [0.26, 0.1],
          [0.2, -0.1],
          [0, -l],
          [-0.2, -0.1],
        ],
        { deep: 0.05, line: 0.011 },
      ),
    )
  m.on('body')
  m.turned(
    RUBBER,
    [
      [0.5, 0.42],
      [1.0, 0.42],
      [1.66, 0.38],
    ],
    { n: 8, bend: (p) => ['waist', smooth((1.16 - p.y) / 0.4)] },
  )
  // A row of buttons that only go halfway.
  for (const y of [1.46, 1.28, 1.1])
    m.turned(
      BONE,
      [
        [0, 0.055],
        [0.05, 0.045],
      ],
      { n: 6, at: [0, y, 0.38], turn: [Math.PI / 2, 0, 0] },
    )
  m.both((side) => {
    m.on('body')
    m.shell(
      [CORE, 1],
      [
        [1.5, 0.56],
        [1.74, 0.64],
        [2.16, 0.86],
      ],
      0.72,
      2.6,
      { n: 3, thick: 0.06 },
    )
    // The pipes, tallest outside. Each pair is one part of the music.
    for (let i = 0; i < 3; i++) {
      const x = 0.32 + i * 0.29,
        top = 2.62 + i * 0.42
      m.joint(`pipe${side}:${i}`, [x, 1.36, -0.58], 'body')
      m.limb(
        CLOTH2,
        [
          [x, 1.12, -0.54, 0.09],
          [x * 1.03, 1.36, -0.58, 0.15],
          [x * 1.14, top, -0.68, 0.15],
        ],
        { n: 7 },
      )
      m.limb(
        CORE,
        [
          [x * 1.13, top - 0.16, -0.67, 0.175],
          [x * 1.14, top - 0.03, -0.68, 0.175],
        ],
        { n: 7 },
      )
      m.joint(`voice${side}:${i}`, [x * 1.14, top, -0.68], `pipe${side}:${i}`)
      m.limb(
        [GLOW2, 1],
        [
          [x * 1.14, top - 0.04, -0.68, 0.11],
          [x * 1.14, top + 0.03, -0.68, 0.1],
        ],
        { n: 7 },
      )
      m.joint(`slot${side}:${i}`, [x * 1.045, 1.66, -0.445], `pipe${side}:${i}`)
      m.sign(
        [GLOW2, 1],
        [
          [-0.07, 0],
          [0.07, 0],
          [0, 0.2],
        ],
        { at: [x * 1.045, 1.6, -0.445] },
      )
    }
  })
  m.joint('head', [0, 1.76, 0], 'body')
  m.turned(
    VISOR,
    [
      [1.68, 0.18],
      [1.8, 0.35],
      [2.1, 0.44],
      [2.42, 0.37],
      [2.58, 0.17],
    ],
    { n: 10 },
  )
  const FACE: V = [0, 2.14, 0.425]
  m.joint('glare', FACE, 'head')
  m.sign(GLOW, glyphs.bar, { at: FACE, size: 0.44 })
  // Singing, its bar opens to a whole note.
  m.joint('sung', FACE, 'head')
  const ring = (rx: number, ry: number): [number, number][] =>
    Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * TAU,
        x = Math.cos(a) * rx,
        y = Math.sin(a) * ry
      return [x * 0.95 - y * 0.3, x * 0.3 + y * 0.95]
    })
  m.sign(GLOW, ring(0.22, 0.17), { at: FACE })
  m.sign(VISOR, ring(0.09, 0.11), { at: [0, 2.14, 0.44] })
  m.joint('dazed', FACE, 'head')
  eyes(m, 'cross', 0.17, 2.16, 0.42, 0.24)
  m.joint('halo', [0, 2.5, 0], 'head')
  m.limb(
    [CORE2, 1],
    Array.from({ length: 9 }, (_, i) => {
      const a = (Math.PI * i) / 8
      return [-0.76 * Math.cos(a), 2.5 + 0.62 * Math.sin(a), 0, 0.03 + 0.09 * Math.sin(a)] as const
    }),
  )
  m.joint('dot', [0, 2.82, 0], 'halo')
  m.lump([GLOW, 1], [0, 2.82, 0], [0.11, 0.11, 0.11], { n: 8 })
  m.both((s) => {
    const [x, y, z] = SHOULDER
    m.joint('arm' + s, [x, y, z], 'body')
    m.joint('fore' + s, [x, y - UPPER, z], 'arm' + s)
    m.joint('hand' + s, [x, y - UPPER - FORE, z], 'fore' + s)
    m.at([x, y, z], [0, 0, 0], () => {
      m.on('arm' + s)
      m.limb(
        CLOTH,
        [
          [0, 0.08, 0, 0.17],
          [0, -UPPER + 0.1, 0, 0.16],
          [0, -UPPER - 0.1, 0, 0.17],
          [0, -UPPER - FORE + 0.06, 0, 0.23],
        ],
        { n: 8, bend: (p) => ['fore' + s, smooth((y - UPPER + 0.13 - p.y) / 0.26)] },
      )
      m.on('fore' + s)
      m.limb(
        [CORE2, 1],
        [
          [0, -UPPER - FORE + 0.12, 0, 0.245],
          [0, -UPPER - FORE + 0.02, 0, 0.25],
        ],
        { n: 8 },
      )
      m.on('hand' + s)
      m.at([0, -UPPER - FORE, 0], [Math.PI / 2, 0, 0], () => {
        if (s < 0) {
          m.at([0, 0, 0.14], [0, 0, 0], () => mitt(m, BONE, 0.85), 0.42)
          m.joint('baton', [0, -0.06, 0.32], 'hand-1')
          // Up and on from the fingertips.
          m.limb(
            [CORE2, 1],
            [
              [-0.02, -0.2, 0.12, 0.05],
              [0.02, 0.1, 0.38, 0.042],
              [0.2, 0.98, 1.02, 0.012],
            ],
            { n: 5 },
          )
          return
        }
        // The first finger, held up along the edge of a fist. The rest are
        // folded away behind it, so that it can only mean one thing.
        m.block(BONE, [0.05, -0.2, 0.12], [0.46, 0.36, 0.36], { bevel: 0.26 })
        for (const [x, z] of [
          [0.03, 0.3],
          [0.19, 0.27],
        ])
          m.block(BONE, [x, -0.34, z], [0.17, 0.4, 0.2], { bevel: 0.3 })
        m.limb(
          BONE,
          [
            [-0.04, -0.3, 0.02, 0.07],
            [-0.02, -0.44, 0.14, 0.075],
            [0.14, -0.5, 0.22, 0.065],
          ],
          { n: 6 },
        )
        m.joint('finger', [-0.15, -0.02, 0.28], 'hand1')
        m.block(BONE, [-0.12, -0.15, 0.52], [0.18, 0.2, 0.7], { bevel: 0.32 })
      })
    })
  })
  return m.finish()
}

// The stolen notes. Black glass like every face here, lit with the shape of
// the element each one answers to.
const RUNES: Record<string, [number, number][]> = {
  tidenote: [
    [0, 0.6],
    [0.34, 0.04],
    [0.32, -0.24],
    [0.14, -0.42],
    [-0.14, -0.42],
    [-0.32, -0.24],
    [-0.34, 0.04],
  ],
  embernote: [
    [0.06, 0.62],
    [0.2, 0.2],
    [0.38, 0.3],
    [0.36, -0.2],
    [0.16, -0.44],
    [-0.16, -0.44],
    [-0.36, -0.2],
    [-0.34, 0.12],
    [-0.18, 0],
  ],
  sparknote: [
    [0.14, 0.6],
    [0.06, 0.12],
    [0.36, 0.12],
    [-0.14, -0.6],
    [-0.04, -0.1],
    [-0.34, -0.1],
  ],
  rootnote: [
    [0, 0.58],
    [0.34, 0.2],
    [0.3, -0.16],
    [0.06, -0.36],
    [0.06, -0.58],
    [-0.06, -0.58],
    [-0.06, -0.36],
    [-0.3, -0.16],
    [-0.34, 0.2],
  ],
}
function carveNote(kind: string) {
  const m = new Sculpt()
  m.joint('head', [0, 0.52, 0])
  m.at([0, 0.52, 0], [0, 0, 0.32], () => {
    m.turned(
      [CORE, 1],
      [
        [-0.2, 0.42],
        [-0.1, 0.52],
        [0.12, 0.52],
        [0.2, 0.44],
      ],
      { n: 10, squash: 0.82, turn: [Math.PI / 2, 0, 0] },
    )
    m.turned(
      VISOR,
      [
        [0.18, 0.4],
        [0.24, 0.37],
      ],
      { n: 10, squash: 0.82, turn: [Math.PI / 2, 0, 0] },
    )
  })
  m.sign(GLOW, RUNES[kind], { at: [0, 0.52, 0.245], size: 0.52 })
  m.joint('stem', [0.44, 0.66, 0], 'head')
  m.limb(
    INK,
    [
      [0.44, 0.62, 0, 0.055],
      [0.44, 1.66, 0, 0.05],
    ],
    { n: 6, line: 0 },
  )
  m.joint('flag', [0.44, 1.6, 0], 'stem')
  m.sign(
    [CORE, 1],
    [
      [0, 0.08],
      [0.16, -0.12],
      [0.42, -0.24],
      [0.44, -0.56],
      [0.3, -0.36],
      [0, -0.28],
    ],
    { at: [0.44, 1.6, -0.035], deep: 0.07, line: 0.011 },
  )
  return m.finish()
}

let cast: ReturnType<typeof carve> | undefined
const goal = new Vector3(),
  other = new Vector3(),
  pole = new Vector3()
const hold = new Quaternion(),
  also = new Quaternion(),
  tilt = new Euler()
const turned = (q: Quaternion, x: number, y: number, z: number) => q.setFromEuler(tilt.set(x, y, z, 'YXZ'))

// Where the hand is on each beat of four: down, in, out and up.
const STROKES: readonly (readonly [number, number])[] = [
  [-0.92, 1.12],
  [-0.5, 1.34],
  [-1.42, 1.38],
  [-1.0, 1.98],
]

export class Hush extends Creature {
  private readonly coat = new Lag(1.1, 0.24)
  private readonly tail = new Lag(1.3, 0.2)
  private readonly crown = new Lag(1.7, 0.2)
  private readonly dip = new Spring(2.6, 0.35)
  private readonly nod = new Spring(2.3, 0.25)
  private readonly lit = Array.from({ length: 3 }, () => new Spring(2.4, 0.2))
  private low = 0
  private pen = 0
  private play = 0
  private beat = 0
  private struck = 0
  constructor() {
    super([0x4a3f8c, 0x2b2050, 0xfff0c2, 0x8f7bff, 0x352a5a, 0xfff0c2], (cast ??= carve()))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const h = rig ? undefined : actor?.hush
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) this.nod.v += h?.state === OPEN ? 1.6 : 0.6
    this.struck = hit
    const ease = (now: number, on: boolean, rate: number) => now + ((on ? 1 : 0) - now) * toward(rate, dt)
    this.low = ease(this.low, h?.state === OPEN, 9)
    this.pen = ease(this.pen, h?.state === WRITING, 8)
    this.play = ease(this.play, h?.state === PLAYING, 12)
    const { low, pen, play } = this
    const sing = rig?.sing ?? 0

    const time = h ? h.song / BEAT : t * 0.9
    const count = Math.floor(time)
    // Every beat it plays lands in the whole body.
    if (count !== this.beat && play > 0.5) this.dip.v -= count % 4 ? 0.9 : 1.6
    this.beat = count
    const dip = this.dip.to(0, dt)

    this.relax()
    const { body, waist, hem, tails, head, glare, sung, dazed, halo, dot, finger, baton } = this.bone
    const calm = 1 - low
    const breath = Math.sin(t * 1.5)
    // It hangs in the air until the silence breaks.
    body.position.y += (0.56 + 0.06 * breath) * calm + dip * 0.5 - 0.06 * low
    body.rotation.set(
      0.06 * play + 0.3 * low - 0.14 * sing + 0.06 * dip,
      0.09 * Math.sin(t * 0.8) * calm - 0.16 * pen * Math.sin(t * 2.2),
      0.035 * Math.sin(t * 1.1) * calm + 0.1 * low,
    )
    this.root.updateMatrixWorld(true)
    const size = this.root.scale.x || 1
    this.coat.follow(waist, dt, 0.9 * size)
    this.tail.follow(hem, dt, 0.9 * size)
    waist.rotation.set(
      clamp((-this.coat.z / size) * 0.7, -0.4, 0.4) + 0.03 * Math.sin(t * 1.5 - 0.8) - 0.3 * low,
      0,
      clamp((this.coat.x / size) * 0.7, -0.4, 0.4) + 0.03 * Math.sin(t * 1.2),
    )
    // Fallen, the coat heaps up under it.
    waist.scale.set(1 + 0.12 * low, 1 - 0.28 * low, 1 + 0.12 * low)
    hem.rotation.set(
      clamp((-this.tail.z / size) * 0.9, -0.5, 0.5) + 0.05 * Math.sin(t * 1.5 - 1.7),
      0,
      clamp((this.tail.x / size) * 0.9, -0.5, 0.5) + 0.05 * Math.sin(t * 1.2 - 0.9),
    )
    tails.scale.y = 1 - 0.85 * low
    head.rotation.set(
      -0.24 * (rig ? rig.court : 1) * calm - 0.32 * sing + 0.1 * low + 0.35 * this.nod.to(0, dt) + 0.12 * pen,
      0.1 * Math.sin(t * 0.7) * calm + 0.2 * pen * Math.sin(t * 2.2 - 0.5),
      0.09 * Math.sin(t * 0.9 + 1) * calm + 0.28 * low,
    )
    this.crown.follow(halo, dt, 0.5 * size)
    halo.position.y += 0.03 * Math.sin(t * 2.1) + 0.12 * sing - 0.16 * low
    halo.rotation.set(
      clamp((this.crown.z / size) * 1.2, -0.4, 0.4),
      0,
      clamp((-this.crown.x / size) * 1.2, -0.4, 0.4) + 0.5 * low,
    )
    // The dot counts the beats, and swells for the one that hurts.
    const pulse = play > 0.01 ? Math.exp(-(time - count) * 5) : 0
    dot.scale.setScalar(1 + 0.8 * pulse * play + 0.12 * breath + 0.7 * sing)

    const shut = rig ? rig.shut : clamp(1 - Math.abs(((t % 5.7) - 5.4) / 0.08)) * calm
    const voice = Math.max(sing, play * clamp(pulse * 1.6))
    const out = low > 0.5
    if (out) glare.scale.setScalar(0.001)
    else
      glare.scale.set(1 - 0.35 * pen, Math.max(0.03, (1 - 0.94 * shut) * (1 - voice) * (1 - 0.35 * pen)), 1)
    sung.scale.setScalar(out ? 0.001 : Math.max(0.001, voice * 1.15))
    dazed.scale.setScalar(out ? 1 : 0.001)

    // What has been given back sounds in the pipes again.
    const voices = h?.voices ?? 0
    for (let i = 0; i < 3; i++) {
      const on = clamp(
        this.lit[i].to(rig ? Math.max(sing, 0.001) : voices > i || low > 0.5 ? 1 : 0, dt),
        0,
        1.4,
      )
      for (const s of sides) {
        const pipe = this.bone[`pipe${s}:${i}`],
          mouth = this.bone[`voice${s}:${i}`]
        const puff = on * (play + low + sing) * Math.max(0, Math.sin(time * Math.PI + i))
        pipe.rotation.z = s * -0.03 * breath - s * 0.06 * low * (i + 1)
        pipe.scale.y = 1 + 0.05 * puff
        this.bone[`slot${s}:${i}`].scale.setScalar(Math.max(0.001, Math.min(1.15, on)))
        mouth.scale.set(Math.max(0.001, on), Math.max(0.001, on * (1 + 2 * puff)), Math.max(0.001, on))
      }
    }

    // The finger stays up, whatever else it is doing, until there is no more quiet to keep.
    const away = rig ? rig.part : 0
    goal.set(0.13, 1.76 + 0.02 * breath, 0.72)
    goal.lerp(other.set(1.02, 1.05, 0.42), away)
    pole.set(1, -0.7, 0.1)
    turned(hold, -Math.PI + 0.1, -1.15, 0)
    hold.slerp(turned(also, -0.5, 0.3, 0.2), away)
    if (sing > 0.001) {
      goal.lerp(other.set(1.25, 2.3 + 0.05 * Math.sin(t * 5), 0.35), sing)
      hold.slerp(turned(also, -Math.PI + 0.3, 0, -0.5), sing)
    }
    if (low > 0.001) {
      goal.lerp(other.set(0.56, 2.0, 0.12), low)
      hold.slerp(turned(also, -Math.PI + 0.2, 0, 0.5), low)
    }
    this.reach(['arm1', 'fore1', 'hand1'], goal, pole, hold)
    finger.rotation.x = 0.06 * Math.sin(t * 2.2) + 1.3 * low + 0.5 * away * (1 - sing)

    // The other hand conducts: still at rest, scribbling as it writes, and
    // from stroke to stroke as it plays.
    goal.set(-1.12, 1.18 + 0.04 * Math.sin(t * 1.5 + 1), 0.55)
    let flick = 0.05 * Math.sin(t * 1.3)
    if (pen > 0.001) {
      const u = Math.sin(t * 2.2)
      other.set(-0.92 + 0.42 * u, 1.55 + 0.1 * Math.sin(t * 17), 0.82)
      goal.lerp(other, pen)
      flick += pen * 0.35 * Math.sin(t * 17 + 1)
    }
    if (play > 0.001) {
      const u = time - count,
        [ax, ay] = STROKES[((count % 4) + 4) % 4],
        [bx, by] = STROKES[(((count + 1) % 4) + 4) % 4]
      // It bounces off each beat, hangs, then falls into the next.
      const k = u ** 2.6
      other.set(mix(ax, bx, k), mix(ay, by, k) + 0.3 * Math.sin(Math.PI * Math.min(1, u * 1.15)), 0.72)
      goal.lerp(other, play)
      flick += play * 0.7 * (Math.exp(-u * 7) - 0.4 * u)
    }
    if (sing > 0.001) goal.lerp(other.set(-1.25, 2.3 + 0.05 * Math.sin(t * 5 + 1), 0.35), sing)
    if (low > 0.001) goal.lerp(other.set(-0.58, 2.0, 0.12), low)
    pole.set(-1, -0.7, 0.05)
    turned(hold, -1.15, -0.25, -0.1)
    hold.slerp(turned(also, -Math.PI + 0.2, 0, 0.3), Math.max(sing, low))
    this.reach(['arm-1', 'fore-1', 'hand-1'], goal, pole, hold)
    baton.rotation.x = flick - 0.5 * low

    const fx = this.art.effects
    const lamp = (1 - fall) * (rig?.lamp ?? 1)
    fx.palette.value[GLOW].set(0xfff0c2).multiplyScalar(lamp)
    fx.palette.value[GLOW2].set(0xfff0c2).multiplyScalar(lamp)
    this.sink(fall)
  }
}

const NOTES: Record<string, readonly [number, number]> = {
  tidenote: [0x1fb4f0, 0xa8f3ff],
  embernote: [0xff5a2a, 0xffd08a],
  sparknote: [0xffc61f, 0xfff3b0],
  rootnote: [0x3fbf4a, 0xd4ff8a],
}
const casts: Record<string, ReturnType<typeof carveNote>> = {}
export class Note extends Creature {
  private readonly ring = new Spring(3.2, 0.12)
  private readonly wave = new Lag(2, 0.2)
  private struck = 0
  constructor(kind: string) {
    const [color, light] = NOTES[kind]
    super([color, 0x241d33, light], (casts[kind] ??= carveNote(kind)))
    this.art.effects.grain.value = 40
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor) {
    const fall = this.begin(dt, pose)
    const t = this.clock + (actor ? Number(actor.id.slice(4)) * 1.3 || 0 : 0)
    const hit = pose.hit ?? 0
    // Struck, it rings on for a while.
    if (hit > this.struck + 0.25) this.ring.v += 7
    this.struck = hit
    const ring = this.ring.to(0, dt)
    this.relax()
    const { head, stem, flag } = this.bone
    head.position.y += 0.3 + 0.13 * Math.sin(t * 2.2)
    head.rotation.set(
      0.05 * Math.sin(t * 1.4),
      0.16 * Math.sin(t * 0.9),
      0.1 * Math.sin(t * 1.7) + 0.3 * ring,
    )
    stem.rotation.z = -0.05 * Math.sin(t * 1.7 - 0.6) - 0.22 * ring
    this.root.updateMatrixWorld(true)
    const size = this.root.scale.x || 1
    this.wave.follow(flag, dt, 0.4 * size)
    flag.rotation.set(
      0,
      0.3 * Math.sin(t * 3.1) + clamp((this.wave.z / size) * 2, -0.6, 0.6),
      0.1 * Math.sin(t * 2.7) + 0.3 * ring,
    )
    this.art.effects.power.value = 0.25 * Math.min(1, Math.abs(ring))
    this.sink(fall)
  }
}
