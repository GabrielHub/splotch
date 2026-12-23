// Lampblack, who puts the lamps out, and the moths that come to help. It is a
// candle that has kept itself out for years: a snuffer pulled down over its own
// wick, and an empty lantern where a heart would be. Light either one and it
// can be hurt.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import { brightness, held } from '../lampLight'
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
  STEEL,
  VISOR,
  type V,
} from '../sculpt'
import { LAMP } from '../systems/courts'
import { AIM, CAUGHT, GULP, LUNGE, SMOTHER } from '../systems/bosses/lampblack'
import { clamp, Creature, Lag, mix, ramp, smooth, Spring, toward } from './creature'
import { eyes, glove, glyphs, mitt } from './parts'

const TAU = Math.PI * 2
const sides = [1, -1] as const
const SHOULDER: V = [0.44, 1.34, 0]
const UPPER = 0.62,
  FORE = 0.58
const HAND = 0.4
const BRIM = 1.8
// The coat: strips round an opening as wide as the lantern behind it.
const RAGS = 9,
  GAP = 0.56,
  HINGE = 1.4,
  KNEE = 0.7
// How long a strip is from hinge to hem, and how far out it hangs at rest.
const SLANT = 1.4,
  REST = 0.34
const around = (i: number) => GAP + ((i + 0.5) * (TAU - 2 * GAP)) / RAGS
// Where the bell hangs from the pole, up it and out from it, and its height.
const HOOK = { up: 2.34, out: 0.4 },
  BELL = 0.46

// A flame standing on y=0, one unit high.
const flameRings = [
  [0, 0.16],
  [0.2, 0.33],
  [0.42, 0.3],
  [0.7, 0.13],
  [1, 0],
] as const

function carve() {
  const m = new Sculpt()
  m.joint('body', [0, 0.9, 0])
  // What the coat hangs on. It folds flat when the coat does.
  m.joint('trunk', [0, 1.4, 0], 'body')
  m.turned(
    RUBBER,
    [
      [0.12, 0.44],
      [0.4, 0.4],
      [0.68, 0.3],
    ],
    { n: 8 },
  )
  m.turned(
    [CORE2, 1],
    [
      [0.66, 0.31],
      [0.76, 0.31],
    ],
    { n: 8 },
  )
  m.shell(
    INK,
    [
      [0.7, 0.33],
      [1.24, 0.33],
    ],
    1.05,
    TAU - 1.05,
    { n: 7, thick: 0.04, line: 0 },
  )
  for (const a of [-0.72, -0.25, 0.25, 0.72]) {
    m.limb(
      [CORE2, 1],
      [
        [Math.sin(a) * 0.27, 0.74, Math.cos(a) * 0.27, 0.021],
        [Math.sin(a) * 0.29, 1.0, Math.cos(a) * 0.29, 0.021],
        [Math.sin(a) * 0.26, 1.24, Math.cos(a) * 0.26, 0.021],
      ],
      { n: 5 },
    )
  }
  m.turned(
    [CORE2, 1],
    [
      [1.2, 0.31],
      [1.28, 0.28],
    ],
    { n: 8 },
  )
  m.joint('heart', [0, 0.77, 0], 'trunk')
  m.turned(
    [GLOW2, 1],
    flameRings.map(([y, r]) => [y * 0.46, r * 0.62] as const),
    {
      n: 6,
      at: [0, 0.77, 0],
      line: 0,
    },
  )

  m.on('body')
  m.turned(
    RUBBER,
    [
      [1.24, 0.34],
      [1.46, 0.3],
    ],
    { n: 8 },
  )
  // Strips of coat, each burned off at its own length.
  for (let i = 0; i < RAGS; i++) {
    const a = around(i),
      low = i % 2
    const r = 0.4 + 0.045 * low
    const half = (TAU - 2 * GAP) / RAGS / 2
    m.at([Math.sin(a) * r, HINGE, Math.cos(a) * r], [0, a, 0], () => {
      m.joint('rag' + i, [0, 0, 0], 'body')
      m.joint('tip' + i, [0, KNEE - HINGE, 0.2], 'rag' + i)
      m.on('rag' + i)
      const end = 1.3 - 0.13 * ((i * 4) % 3)
      const wide = (out: number) => Math.tan(half) * (r + out) * 1.16
      const strip = (y: number, out: number, tail = 0): V[] => {
        const w = wide(out)
        return [
          [-w, y - tail, out],
          [0, y - tail * 0.2, out + 0.025],
          [w, y - tail * 0.7, out],
          [w, y - tail * 0.7, out - 0.05],
          [0, y - tail * 0.2, out - 0.03],
          [-w, y - tail, out - 0.05],
        ]
      }
      m.loft(
        [strip(-end + 0.08, 0.46, 0.12), strip(-0.86, 0.26), strip(-0.4, 0.1), strip(0.02, 0)],
        low ? CLOTH2 : CLOTH,
        {
          bend: (p) => ['tip' + i, smooth((KNEE + 0.2 - p.y) / 0.4)],
        },
      )
    })
  }
  // A short cape over the top of it all.
  m.on('body')
  m.turned(
    CLOTH,
    [
      [1.16, 0.62],
      [1.22, 0.62],
      [1.42, 0.5],
      [1.52, 0.27],
    ],
    { n: 9 },
  )
  m.turned(
    [CORE2, 1],
    [
      [1.48, 0.29],
      [1.55, 0.28],
    ],
    { n: 8 },
  )

  m.joint('head', [0, 1.5, 0], 'body')
  m.block(VISOR, [0, 1.46, 0], [0.7, 0.44, 0.66], { bevel: 0.24 })
  m.joint('glare', [0, 1.67, 0.33], 'head')
  eyes(m, 'slash', 0.15, 1.66, 0.325, 0.25)
  m.joint('dazed', [0, 1.67, 0.33], 'head')
  eyes(m, 'cross', 0.15, 1.67, 0.325, 0.2)
  // The wick it hides.
  m.on('head')
  m.turned(
    BONE,
    [
      [1.88, 0.24],
      [1.97, 0.2],
      [2.0, 0.12],
    ],
    { n: 7 },
  )
  m.limb(
    INK,
    [
      [0, 1.96, 0, 0.03],
      [0.02, 2.12, 0, 0.024],
    ],
    { n: 5, line: 0 },
  )
  m.joint('wick', [0.02, 2.07, 0], 'head')
  m.turned(
    [GLOW2, 1],
    flameRings.map(([y, r]) => [y * 0.5, r * 0.5] as const),
    {
      n: 6,
      at: [0.02, 2.07, 0],
      line: 0,
    },
  )

  // The snuffer. It sits on the head but belongs to nobody once it comes off.
  m.joint('hat', [0, BRIM, 0])
  m.turned(
    CORE,
    [
      [BRIM, 0.6],
      [BRIM + 0.1, 0.62],
      [BRIM + 0.36, 0.39],
      [BRIM + 0.66, 0.21],
      [BRIM + 0.92, 0.1],
    ],
    { n: 10, base: INK },
  )
  m.turned(
    [CORE2, 1],
    [
      [BRIM - 0.03, 0.62],
      [BRIM - 0.01, 0.67],
      [BRIM + 0.08, 0.67],
      [BRIM + 0.11, 0.63],
    ],
    { n: 10, base: INK },
  )
  m.turned(
    [CORE2, 1],
    [
      [BRIM + 0.88, 0.13],
      [BRIM + 0.96, 0.13],
      [BRIM + 1.05, 0.06],
    ],
    { n: 7 },
  )
  // A dent, and the thumb ring it was once carried by.
  m.limb(
    CORE,
    Array.from({ length: 7 }, (_, i) => {
      const a = -0.5 + (i / 6) * 4.1
      return [0, BRIM + 0.5 + 0.15 * Math.cos(a), -0.42 - 0.16 * Math.sin(a), 0.03] as const
    }),
    { n: 5 },
  )

  m.both((s) => {
    const [x, y, z] = SHOULDER
    m.joint('arm' + s, [x, y, z], 'body')
    m.joint('fore' + s, [x, y - UPPER, z], 'arm' + s)
    m.joint('hand' + s, [x, y - UPPER - FORE, z], 'fore' + s)
    m.on('arm' + s)
    m.limb(
      CLOTH,
      [
        [x, y + 0.04, z, 0.15],
        [x, y - UPPER + 0.12, z, 0.13],
        [x, y - UPPER - 0.12, z, 0.14],
        [x, y - UPPER - FORE + 0.06, z, 0.21],
      ],
      { n: 7, bend: (p) => ['fore' + s, smooth((y - UPPER + 0.14 - p.y) / 0.28)] },
    )
    m.on('fore' + s)
    m.limb(
      CLOTH2,
      [
        [x, y - UPPER - FORE + 0.13, z, 0.22],
        [x, y - UPPER - FORE + 0.02, z, 0.24],
      ],
      { n: 7 },
    )
    m.at([x, y - UPPER - FORE, z], [0, 0, 0], () => {
      if (s > 0) {
        // Closed for good round the pole.
        m.on('hand1')
        m.at([0, -0.12, 0], [Math.PI / 2, 0, 0], () => mitt(m, RUBBER, 0.9), HAND)
        return
      }
      glove(m, RUBBER, s, 'hand-1', HAND)
      m.at(
        [0, -0.3 * HAND, 0],
        [Math.PI / 2, 0, 0],
        () => {
          m.on('tips-1')
          for (const at of [-0.31, 0, 0.31])
            m.limb(
              STEEL,
              [
                [at, 0.02, 1.0, 0.11],
                [at, -0.02, 1.24, 0.08],
                [at, -0.16, 1.6, 0],
              ],
              { n: 5 },
            )
        },
        HAND,
      )
    })
  })

  // Its pole, standing on its foot, with the bell on a hook.
  m.joint('pole', [0, 0, 0])
  m.limb(
    STEEL,
    [
      [0, 0.02, 0, 0.045],
      [0, 2.1, 0, 0.042],
      [0, 2.38, 0.05, 0.042],
      [0, 2.52, 0.2, 0.042],
      [0, 2.47, 0.35, 0.04],
      [0, HOOK.up, HOOK.out, 0.03],
    ],
    { n: 6 },
  )
  for (const y of [0.02, 1.98])
    m.turned(
      [CORE2, 1],
      [
        [y, 0.065],
        [y + 0.1, 0.065],
      ],
      { n: 6 },
    )
  m.joint('bell', [0, HOOK.up, HOOK.out], 'pole')
  m.at([0, HOOK.up, HOOK.out], [0, 0, 0], () => {
    m.turned(
      [CORE2, 1],
      [
        [-BELL, 0.37],
        [-BELL + 0.06, 0.37],
        [-0.2, 0.19],
        [-0.05, 0.13],
        [0.02, 0.05],
      ],
      { n: 8, base: INK },
    )
  })
  return m.finish()
}

let keeper: ReturnType<typeof carve> | undefined
const goal = new Vector3(),
  other = new Vector3(),
  bend = new Vector3()
const hook = new Vector3(),
  grip = new Vector3(),
  to = new Vector3()
const ax = new Vector3(),
  ay = new Vector3(),
  az = new Vector3(),
  palm = new Vector3()
const hold = new Quaternion(),
  also = new Quaternion(),
  tilt = new Euler()
const basis = new Matrix4(),
  neck = new Matrix4()
const one = new Vector3(1, 1, 1)
const UP = new Vector3(0, 1, 0)
const turned = (q: Quaternion, x: number, y: number, z: number) => q.setFromEuler(tilt.set(x, y, z, 'YXZ'))

// How far it is drawn turned from where the match has it face, for the glow of
// its eyes.
export const gaze = { turn: 0 }

export class Lampblack extends Creature {
  private state = -1
  // How long the state it is in lasts, as first seen.
  private length = 1
  // How far it is into each thing it does, eased in and out.
  private sight = 0
  private dash = 0
  private over = 0
  private caught = 0
  private gulp = 0
  // Seconds since the bell came down.
  private since = 9
  private struck = 0
  private lull = 1
  private fed = 0
  private stride = 0
  private open = 0
  // Where the bell goes down: in the world, and in the frame of the body.
  private readonly spot = new Vector3()
  private readonly mark = new Vector3()
  private away = 0
  private readonly nod = new Spring(2.3, 0.24)
  private readonly lid = new Spring(2.7, 0.18)
  private readonly press = new Spring(2.9, 0.3)
  private readonly swing = new Lag(1.25, 0.12)
  private readonly rags = Array.from({ length: RAGS }, (_, i) => new Lag(1.2 + 0.09 * ((i * 5) % 4), 0.26))
  constructor() {
    super([0x5a4c5c, 0x3a2f42, 0xffb93e, 0xc08a34, 0x211b2a, 0xffc25a], (keeper ??= carve()))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const k = rig ? undefined : actor?.lampblack
    const state = k?.state ?? 0
    if (state !== this.state) {
      // Down, unless the lamp went out by itself and it gave up halfway.
      if (this.state === SMOTHER && state !== CAUGHT && this.open > 0.9) {
        this.open = 1
        this.since = 0
        this.press.v -= 1.5
      }
      if (state === CAUGHT) this.lid.v += 5
      if (this.state === CAUGHT || this.state === GULP) this.lid.v -= 2
      this.state = state
      this.length = Math.max(0.1, k?.clock ?? 1)
    }
    this.since += dt
    this.lull += dt
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) {
      const force = Math.min(1, 0.25 + this.lull)
      this.nod.v -= 1.3 * force
      this.lid.v += 1.1 * force
      this.lull = 0
    }
    this.struck = hit
    const ease = (now: number, want: number, rate: number) => now + (want - now) * toward(rate, dt)
    const on = (want: number) => Number(state === want && !!k)
    this.sight = ease(this.sight, on(AIM), 9)
    this.dash = ease(this.dash, on(LUNGE), state === LUNGE ? 26 : 6)
    // It stays bent over the bell for a moment once it is down.
    const pressing = on(SMOTHER) || (k && this.since < 0.6 ? 1 : 0)
    this.over = ease(this.over, pressing, on(SMOTHER) ? 7 : pressing ? 30 : 5)
    // The last of its time in the light goes to getting the lid back on.
    const rouse = on(CAUGHT) ? 1 - smooth(k!.clock / 0.5) : 0
    this.caught = ease(this.caught, on(CAUGHT) * (1 - rouse), 13)
    this.gulp = ease(this.gulp, on(GULP), 7)
    this.fed = ease(this.fed, on(SMOTHER) * (k?.flare ?? 0), 10)
    const speed = Math.min(1, (pose.speed ?? 0) * 0.3)
    this.stride += dt * (2.2 + 5 * speed)

    const { sight: aim, dash, gulp, fed } = this
    const over = rig ? 0 : this.over
    const caught = rig ? rig.limp : this.caught
    const fold = rig?.fold ?? 0,
      raise = rig?.roar ?? 0,
      down = rig?.hang ?? 0
    const gone = rig?.crown ?? 0
    const free = 1 - Math.max(caught, gulp)
    this.bare(caught > 0.3)
    if (caught > 0.3) this.clean(0.25)

    this.relax()
    const { body, trunk, head, glare, dazed, heart, wick } = this.bone
    const breath = Math.sin(t * 1.6),
      creep = Math.sin(this.stride)
    const thrash = caught * Math.sin(t * 17)
    const squash = this.press.to(0, dt) - 0.16 * (rig?.land ?? 0)
    // Stooped, and it bends for whatever it does.
    const lean =
      0.1 +
      0.02 * breath +
      0.12 * speed +
      0.3 * aim +
      1.02 * dash +
      0.24 * over * this.open +
      0.3 * down -
      0.2 * raise -
      0.34 * caught -
      0.22 * gulp
    body.position.y +=
      0.03 * breath * free +
      0.045 * Math.abs(creep) * speed -
      0.2 * aim * (1 - dash) -
      0.04 * dash -
      0.06 * over +
      0.06 * caught -
      1.3 * fold
    body.position.z += -0.16 * aim * (1 - dash) - 0.1 * caught
    body.rotation.set(
      lean * (1 - fold) + 0.4 * squash,
      0.05 * Math.sin(t * 0.9) * free + 0.35 * aim * (1 - dash) + 0.05 * thrash,
      0.05 * creep * speed + 0.06 * thrash,
    )
    this.skin.scale.set(1 - 0.5 * squash, 1 + squash, 1 - 0.5 * squash)
    // What is under the coat hangs straight, and never through the floor.
    trunk.rotation.x = -body.rotation.x * (1 - 0.8 * dash)
    trunk.scale.y = clamp((this.frame('trunk', neck).elements[13] - 0.06) / 1.28, 0.02)
    head.rotation.set(
      -0.6 * lean -
        0.04 * breath +
        this.nod.to(0, dt) * 0.6 +
        0.12 * aim * (1 - dash) +
        0.85 * dash +
        0.24 * over * this.open -
        0.2 * gulp -
        0.36 * (rig ? rig.court : 1) * free * (1 - aim) * (1 - dash),
      -body.rotation.y +
        0.1 * Math.sin(t * 0.7) * free * (1 - aim) * (1 - over) +
        0.18 * caught * Math.sin(t * 11),
      0.08 * Math.sin(t * 0.8) * free + 0.12 * thrash,
    )

    // The eyes: slits, narrower to take aim, and crossed out by the light.
    const out = caught > 0.5
    if (out) glare.scale.setScalar(0.001)
    else glare.scale.set(1 + 0.1 * aim, 1 - 0.3 * aim + 0.7 * gulp + 0.3 * raise, 1)
    dazed.scale.setScalar(out ? 1 + 0.12 * Math.sin(t * 13) : 0.001)

    // Its two flames. Neither burns until it is caught, or has eaten a room.
    const meal = on(GULP) ? 1 - (k?.clock ?? 0) / this.length : 0
    const waver = 1 + 0.1 * Math.sin(t * 23) + 0.07 * Math.sin(t * 37)
    const lit = Math.max(caught, gulp * clamp(meal) * 0.9, 0.55 * fed)
    heart.scale.set(Math.max(0.001, lit * 1.05), Math.max(0.001, lit * waver), Math.max(0.001, lit * 1.05))
    wick.scale.setScalar(Math.max(0.001, caught)).multiplyScalar(waver)
    wick.rotation.z = 0.16 * Math.sin(t * 9) - 0.2 * thrash

    // The match has it turn on the team at once. It leans on the bell a moment
    // longer, then comes round.
    this.root.updateMatrixWorld()
    this.root.worldToLocal(this.mark.copy(this.spot))
    const turn = Math.atan2(this.mark.x, this.mark.z)
    this.away = turn + TAU * Math.round((this.away - turn) / TAU)
    const stay = k && state === 0 ? 1 - ramp(this.since, 0.26, 0.72) : 0
    this.skin.rotation.y = this.away * stay
    if (k) gaze.turn = this.away * stay
    if (!stay) this.away = 0

    this.carry(dt, t, { aim, dash, over, caught, gulp, fold, raise, down, speed, creep, thrash, k })
    this.lidded(t, { caught, gulp, gone, tip: (rig ? rig.court : 1) * free * (1 - dash), dt })
    this.coat(dt, t, { lean, fold, caught: rig ? 0.35 * caught : caught, gulp, dash })
    if (gone > 0) {
      // Burst. Only the snuffer is left.
      body.scale.setScalar(0.001)
      this.bone.pole.scale.setScalar(0.001)
    }

    const near = caught || pose.menu || !actor ? 1 : brightness(actor.x, actor.z)
    this.trace(Math.min(1, near * 1.6))
    const fx = this.art.effects
    const lamp = (1 - fall) * (rig?.lamp ?? 1)
    fx.palette.value[GLOW].set(0xffb93e).multiplyScalar(lamp)
    fx.palette.value[GLOW2].set(0xffc25a).multiplyScalar(1 - fall)
    fx.power.value = caught * (0.1 + 0.06 * Math.sin(t * 11)) + 1.4 * (rig?.heat ?? 0)
    fx.pigment.value.set(0xffb347)
    this.sink(fall)
  }

  // Lays the pole through `grip` with its bell hanging from `hook`. Where its
  // foot would go into the floor it leans further, and takes the grip along.
  private lay() {
    const pole = this.bone.pole
    to.subVectors(hook, grip)
    const flat = Math.hypot(to.x, to.z) || 1e-6
    const d = Math.max(HOOK.out + 0.05, to.length())
    const along = Math.sqrt(d * d - HOOK.out * HOOK.out)
    const steep =
      Math.acos(clamp((hook.y - 0.05) / Math.hypot(HOOK.up, HOOK.out), -1)) - Math.atan(HOOK.out / HOOK.up)
    const lean = Math.max(steep, Math.atan2(flat, to.y) - Math.atan2(HOOK.out, along))
    az.set(to.x / flat, 0, to.z / flat)
    ax.set(az.z, 0, -az.x)
    ay.copy(az).multiplyScalar(Math.sin(lean)).addScaledVector(UP, Math.cos(lean))
    az.multiplyScalar(Math.cos(lean)).addScaledVector(UP, -Math.sin(lean))
    pole.quaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az))
    pole.position.copy(hook).addScaledVector(ay, -HOOK.up).addScaledVector(az, -HOOK.out)
    grip.copy(pole.position).addScaledVector(ay, HOOK.up - along)
  }
  // Closes a hand on the pole, `along` it from the grip.
  private clasp(s: 1 | -1, along: number) {
    other.set(s * SHOULDER[0], SHOULDER[1], 0)
    goal.copy(grip).addScaledVector(ay, along)
    // Fingers point away from the shoulder, square to the pole.
    to.subVectors(goal, other)
    to.addScaledVector(ay, -to.dot(ay)).normalize()
    ax.copy(ay).multiplyScalar(-s)
    palm.crossVectors(ax, to)
    hold.setFromRotationMatrix(basis.makeBasis(ax, other.copy(to).negate(), palm.negate()))
    return goal.addScaledVector(to, -0.72 * HAND).addScaledVector(palm, 0.3 * HAND)
  }

  private carry(
    dt: number,
    t: number,
    p: Record<
      'aim' | 'dash' | 'over' | 'caught' | 'gulp' | 'fold' | 'raise' | 'down' | 'speed' | 'creep' | 'thrash',
      number
    > & { k?: Actor['lampblack'] },
  ) {
    const { root } = this
    const { aim, dash, over, caught, gulp, fold, raise, down, k } = p
    root.updateMatrixWorld()
    const size = root.scale.x || 1
    // At rest it stands beside it like a staff.
    const step = p.speed * p.creep
    grip.set(0.94, 1.12 + 0.06 * p.speed * Math.abs(p.creep), 0.42)
    hook.set(0.92, 2.42 + 0.06 * p.speed * Math.abs(p.creep), 0.8 + 0.1 * step)
    const pull = (w: number, gx: number, gy: number, gz: number, hx: number, hy: number, hz: number) => {
      if (w < 0.001) return
      grip.lerp(other.set(gx, gy, gz), w)
      hook.lerp(other.set(hx, hy, hz), w)
    }
    pull(fold, 1.02, 0.42, 0.42, 1.0, 2.4, 0.82)
    pull(aim, 0.86, 1.0, -0.2, 1.0, 2.05, 0.62)
    pull(dash, 0.78, 0.95, -0.1, 1.05, 1.62, 0.95)
    pull(gulp, 1.1, 1.72, 0.12, 1.32, 2.85, 0.66)
    pull(caught, 1.12, 1.05 + 0.05 * p.thrash, 0.2, 1.36, 2.44 + 0.06 * p.thrash, 0.66)
    if (over > 0.001) {
      if (k?.state === SMOTHER) {
        // Lamps stand on a post. Anywhere else it goes to the floor.
        this.spot.set(k.x, root.position.y + (k.lamp ? LAMP.h + 0.12 : 0.08), k.z)
        this.open = clamp(1 - k.clock / this.length)
      }
      this.skin.worldToLocal(this.mark.copy(this.spot))
      const far = Math.hypot(this.mark.x, this.mark.z) || 1
      const keep = clamp(far, 0.98, 1.95) / far
      this.mark.x *= keep
      this.mark.z *= keep
      // Up, a slow way down with the flame pushing back, then all at once.
      const f = this.open
      const lift = held(f)
      const shove = this.fed * (0.12 + 0.05 * Math.sin(t * 29))
      pull(
        over,
        0.4,
        0.98 + 0.12 * lift,
        0.8,
        this.mark.x,
        this.mark.y + BELL + 1.25 * lift + shove,
        this.mark.z,
      )
    }
    pull(raise, 0.62, 0.95, 0.72, 0.3, 2.7, 1.15)
    pull(down, 0.4, 1.0, 0.8, 0, BELL + 0.03, 1.1)
    // Round the brim on its way back up.
    const round = 4 * down * (1 - down) * (1 - raise)
    grip.x += 0.3 * round
    grip.y -= 0.12 * round
    hook.y += 0.7 * round
    this.lay()
    // The bell hangs plumb and swings.
    const { bell, pole } = this.bone
    root.updateMatrixWorld(true)
    this.swing.follow(bell, dt, 0.6 * size)
    const still = 1 - Math.max(over, down)
    turned(
      also,
      clamp((-this.swing.z / size) * 1.3, -0.8, 0.8) * still + 0.05 * Math.sin(t * 1.9) * still,
      0,
      clamp((this.swing.x / size) * 1.3, -0.8, 0.8) * still,
    )
    bell.quaternion.copy(pole.quaternion).invert().multiply(also)

    bend.set(1, -0.45, -0.5)
    this.reach(['arm1', 'fore1', 'hand1'], this.clasp(1, 0), bend, hold)

    // The other hand helps with the bell, and wants something the rest of the time.
    const both = Math.max(over, raise, down)
    const claw = { grip: 0.35 + 0.12 * Math.sin(t * 1.3), tips: 0.5 + 0.14 * Math.sin(t * 1.3 - 0.6) }
    goal.set(-0.86, 0.72 + 0.03 * Math.sin(t * 1.6 - 0.7), 0.52 - 0.12 * step)
    turned(hold, -0.75, 0.25, -0.12)
    const move = (
      w: number,
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
      g: number,
      c: number,
    ) => {
      if (w < 0.001) return
      goal.lerp(other.set(x, y, z), w)
      hold.slerp(turned(also, rx, ry, rz), w)
      claw.grip = mix(claw.grip, g, w)
      claw.tips = mix(claw.tips, c, w)
    }
    move(fold, -0.95, 0.3, 0.5, -1.2, 0.3, 0, 0.1, 0.3)
    // Drawn back wide, then thrown out ahead of everything else.
    move(aim, -1.12, 1.56, -0.12, -2.5, 0.5, 0.35, -0.15, 0.95)
    move(dash, -0.3, 0.98, 1.6, -1.5, 0.1, 0, 0.05, 0.35)
    move(gulp, -1.2, 1.78 + 0.05 * Math.sin(t * 9), 0.3, -2.6, 0.4, 0.4, -0.1, 0.2)
    // The light hurts. It paws at the air between.
    move(
      caught,
      -0.98 + 0.1 * p.thrash,
      1.62 + 0.12 * Math.sin(t * 8),
      0.62,
      -2.4,
      0.5,
      0.5,
      0.3 + 0.35 * p.thrash,
      0.5,
    )
    if (both > 0.001) {
      const [x, y, z] = goal
      const g = also.copy(hold)
      this.clasp(-1, 0.3)
      other.set(x, y, z)
      goal.lerp(other, 1 - both)
      hold.slerp(g, 1 - both)
      claw.grip = mix(claw.grip, 1.15, both)
      claw.tips = mix(claw.tips, 1.5, both)
    }
    bend.set(-1, -0.5, -0.45)
    this.reach(['arm-1', 'fore-1', 'hand-1'], goal, bend, hold)
    this.bone['grip-1'].rotation.x = claw.grip
    this.bone['tips-1'].rotation.x = claw.tips
    this.bone['thumb-1'].rotation.y = -0.45 * clamp(claw.grip)
  }

  // The snuffer rides on the head, and is thrown back by the flame under it.
  private lidded(
    t: number,
    { caught, gulp, gone, tip, dt }: Record<'caught' | 'gulp' | 'gone' | 'tip' | 'dt', number>,
  ) {
    const { hat } = this.bone
    const loose = Math.max(-0.02, this.lid.to(0, dt) * 0.35)
    const off = clamp(caught + 0.55 * gulp)
    this.frame('head', neck)
    goal.set(0, BRIM - 1.5 + loose + 0.06 * tip + 0.3 * off + 0.03 * caught * Math.sin(t * 21), -0.34 * off)
    turned(hold, -0.75 * off - 0.5 * loose - 0.2 * tip, 0, 0.05 * caught * Math.sin(t * 15))
    basis.compose(goal, hold, one).premultiply(neck).decompose(hat.position, hat.quaternion, other)
    if (gone <= 0) return
    // Up out of the blast, over, and down on its side, where it rocks and stops.
    const f = clamp(gone / 0.6)
    const rock = gone > 0.6 ? 0.22 * Math.sin((gone - 0.6) * 34) * (1 - (gone - 0.6) / 0.4) ** 2 : 0
    goal.set(-0.3 * f, mix(hat.position.y, 0.65, f * f) + 2.3 * f * (1 - f), 0.95 * f)
    hat.position.lerp(goal, clamp(f * 6))
    hat.quaternion.slerp(turned(hold, 0, 0.5 + rock, 2.16), 0.0001 + f)
    if (f < 1) hat.quaternion.multiply(also.setFromAxisAngle(UP, 7 * (1 - f)))
  }

  // Cloth hangs down whatever the body does, a moment late.
  private coat(
    dt: number,
    t: number,
    { lean, fold, caught, gulp, dash }: Record<'lean' | 'fold' | 'caught' | 'gulp' | 'dash', number>,
  ) {
    this.root.updateMatrixWorld(true)
    const size = this.root.scale.x || 1
    const plumb = lean * (1 - fold) * (1 - 0.75 * dash)
    for (let i = 0; i < RAGS; i++) {
      const a = around(i),
        nx = Math.sin(a),
        nz = Math.cos(a)
      const lag = this.rags[i]
      const rag = this.bone['rag' + i],
        tip = this.bone['tip' + i]
      lag.follow(tip, dt, 0.8 * size)
      const push = (lag.x * nx + lag.z * nz) / size
      const wave = Math.sin(t * 1.7 + i * 1.3)
      // The strips beside the lantern are blown wide when it burns.
      const front = Math.max(0, nz) * (caught + 0.8 * gulp)
      const flare = plumb * nz + clamp(push * 0.6, -0.1, 0.6) + 0.02 * wave + 0.22 * caught + 0.3 * front
      axis.set(-nz, 0, nx)
      // It spreads over the floor when the shoulders come down to it.
      const height = this.frame('rag' + i, neck).elements[13] - 0.05
      const least = Math.acos(clamp(height / SLANT)) - REST + this.bone.body.rotation.x * nz
      rag.quaternion.setFromAxisAngle(axis, Math.max(least, clamp(flare, -0.14, 1.25)))
      const aside = (lag.x * nz - lag.z * nx) / size
      if (front > 0.001)
        rag.quaternion.premultiply(also.setFromAxisAngle(UP, (nx > 0 ? 1 : -1) * 0.4 * front))
      tip.quaternion.setFromAxisAngle(
        axis,
        clamp(push * 0.9, -0.05, 0.7) +
          0.05 * Math.sin(t * 1.7 + i * 1.3 - 1) +
          0.12 * fold +
          0.14 * caught * wave,
      )
      tip.quaternion.premultiply(also.setFromAxisAngle(axis.set(nx, 0, nz), clamp(aside * 0.7, -0.35, 0.35)))
    }
  }
}
const axis = new Vector3()

// A moth the size of a terrier, furred with dust. The eyes on its wings catch
// the light it has come to put out.
function carveMoth() {
  const m = new Sculpt()
  m.joint('body', [0, 1.0, 0])
  m.lump(CLOTH, [0, 1.0, 0], [0.2, 0.2, 0.24], { n: 8, turn: [0.2, 0, 0] })
  // Its collar.
  m.turned(
    BONE,
    [
      [0, 0.24],
      [0.07, 0.33],
      [0.17, 0.3],
      [0.24, 0.16],
    ],
    { n: 9, at: [0, 0.98, 0.04], turn: [Math.PI / 2 - 0.35, 0, 0] },
  )
  m.joint('tail', [0, 0.98, -0.16], 'body')
  for (let i = 0; i < 3; i++)
    m.turned(
      i % 2 ? CLOTH : CORE,
      [
        [0, 0.19 - i * 0.045],
        [0.1, 0.2 - i * 0.045],
        [0.2, i === 2 ? 0.02 : 0.15 - i * 0.045],
      ],
      { n: 7, at: [0, 0.98 - i * 0.045, -0.12 - i * 0.17], turn: [-Math.PI / 2 - 0.25, 0, 0] },
    )
  m.joint('head', [0, 1.08, 0.24], 'body')
  m.block(VISOR, [0, 0.95, 0.38], [0.36, 0.28, 0.24], { bevel: 0.26 })
  eyes(m, 'slash', 0.085, 1.09, 0.5, 0.15)
  m.both((s) => {
    // Combs for feelers.
    m.joint('comb' + s, [0.08, 1.2, 0.42], 'head')
    m.sign(
      BONE,
      [
        [0, 0],
        [0.1, 0.1],
        [0.24, 0.12],
        [0.2, 0.2],
        [0.34, 0.26],
        [0.29, 0.33],
        [0.4, 0.44],
        [0.26, 0.42],
        [0.08, 0.24],
        [-0.02, 0.08],
      ],
      { at: [0.06, 1.18, 0.42], turn: [0.35, 0, 0], deep: 0.03, line: 0.01 },
    )
    for (let i = 0; i < 2; i++) {
      m.joint(`leg${s}:${i}`, [0.12, 0.86, 0.12 - 0.18 * i], 'body')
      m.limb(
        INK,
        [
          [0.12, 0.88, 0.12 - 0.18 * i, 0.03],
          [0.24, 0.72, 0.16 - 0.2 * i, 0.026],
          [0.2, 0.52, 0.1 - 0.2 * i, 0],
        ],
        { n: 5, line: 0 },
      )
    }
    const wing = (paint: number, outline: [number, number][], y: number) =>
      m.at([0, y, 0], [-Math.PI / 2, 0, 0], () =>
        m.sign(paint, outline, {
          deep: 0.035,
          line: 0.011,
          bend: (p) => ['far' + s, smooth((Math.abs(p.x) - 0.42) / 0.3)],
        }),
      )
    m.joint('hind' + s, [0.14, 1.0, -0.08], 'body')
    m.at([0, 1.0, 0], [-Math.PI / 2, 0, 0], () =>
      m.sign(
        CLOTH2,
        [
          [0.1, 0.02],
          [0.72, 0.1],
          [0.92, 0.34],
          [0.78, 0.5],
          [0.8, 0.72],
          [0.56, 0.6],
          [0.4, 0.74],
          [0.14, 0.3],
        ].map(([x, y]) => [x, -y] as const),
        { deep: 0.035, line: 0.011 },
      ),
    )
    m.joint('wing' + s, [0.16, 1.08, 0.06], 'body')
    m.joint('far' + s, [0.56, 1.08, 0.06], 'wing' + s)
    m.on('wing' + s)
    wing(
      CORE,
      [
        [0.12, 0.16],
        [0.56, 0.42],
        [0.56, -0.24],
        [0.14, -0.16],
      ],
      1.06,
    )
    m.on('far' + s)
    wing(
      CORE,
      [
        [0.56, 0.42],
        [1.12, 0.6],
        [1.36, 0.44],
        [1.24, 0.24],
        [1.3, 0.02],
        [1.08, -0.06],
        [0.94, -0.26],
        [0.56, -0.24],
      ],
      1.06,
    )
    m.at([0.86, 1.1, -0.14], [-Math.PI / 2, 0, 0], () => {
      m.sign(CLOTH2, glyphs.dot, { size: 0.42, deep: 0.012 })
      m.sign(GLOW, glyphs.dot, { size: 0.2, deep: 0.022 })
    })
    m.at([0.86, 1.055, -0.14], [Math.PI / 2, 0, 0], () => {
      m.sign(CLOTH2, glyphs.dot, { size: 0.42, deep: 0.012 })
      m.sign(GLOW, glyphs.dot, { size: 0.2, deep: 0.022 })
    })
  })
  return m.finish()
}
let wings: ReturnType<typeof carveMoth> | undefined

export class Moth extends Creature {
  private beat = 0
  private cup = 0
  private bite = 0
  private snap = 0
  private last = 0
  private readonly drag = new Spring(2.1, 0.22)
  private readonly comb = new Spring(3.4, 0.2)
  constructor() {
    super([0xe3cfa6, 0x6a5870, 0xffd98a, 0xe3cfa6, 0x3f3348, 0xffd98a], (wings ??= carveMoth()))
    this.art.effects.grain.value = 40
    this.animate(0)
  }
  // It flies like it is falling up: a few hard beats, a drop, a few more. Over
  // a lamp it closes its wings round the flame.
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const phase = actor ? (Number(actor.id.slice(4)) || 0) * 1.7 : 0
    const winding = !!actor?.windup
    const smother = winding && actor?.attack === 'heavy' ? 1 : 0
    const bite = winding && !smother ? (actor?.charge ?? 0) : 0
    if (this.last > 0.6 && !bite) this.snap = 1
    this.last = bite
    this.snap *= Math.exp(-6 * dt)
    this.cup += (smother - this.cup) * toward(7, dt)
    this.bite += (bite - this.bite) * toward(16, dt)
    const speed = Math.min(1, (pose.speed ?? 0) * 0.35),
      hit = pose.hit ?? 0
    const { cup, snap } = this
    const rear = this.bite
    const surge = 0.5 + 0.5 * Math.sin(t * 3.7 + phase)
    this.beat += dt * mix(15 + 11 * surge + 5 * speed, 38, Math.max(cup, rear))
    const u = this.beat + phase
    const flap = Math.sin(u),
      late = Math.sin(u - 0.9)
    this.relax()
    const { body, head, tail } = this.bone
    body.position.y +=
      0.3 + 0.16 * Math.sin(t * 3.7 + phase - 0.8) - 0.05 * Math.cos(u) + 0.8 * cup + 0.25 * rear
    body.position.x += (0.14 * Math.sin(t * 2.9 + phase * 2) + 0.05 * Math.sin(t * 7.1 + phase)) * (1 - cup)
    body.position.z += 0.25 * cup - 0.2 * rear + 0.35 * snap
    body.rotation.set(
      -0.1 + 0.32 * speed + 0.35 * cup - 0.6 * rear + 0.5 * snap - 0.4 * hit,
      0.14 * Math.sin(t * 1.7 + phase),
      0.16 * Math.sin(t * 2.3 + phase) + 0.3 * hit,
    )
    head.rotation.set(
      -0.5 * body.rotation.x + 0.3 * cup,
      0.2 * Math.sin(t * 1.9 + phase),
      0.12 * Math.sin(t * 5.3),
    )
    tail.rotation.x = this.drag.to(0.35 * speed - 0.5 * cup - 0.9 * rear + 0.6 * snap, dt) + 0.1 * late
    const quiver = this.comb.to(0.5 * speed + 0.4 * cup - 0.5 * hit, dt)
    const deep = 0.78 * (1 - 0.72 * cup) * (1 - 0.8 * rear)
    for (const s of sides) {
      const wing = this.bone['wing' + s],
        far = this.bone['far' + s],
        hind = this.bone['hind' + s]
      // Up to clap, down past level, the tip always behind.
      wing.rotation.set(
        0.18 * late * (1 - cup),
        -s * (0.75 * cup + 0.5 * snap - 0.3 * rear),
        s * (0.22 + deep * flap - 0.75 * cup + 0.75 * rear - 0.6 * snap),
      )
      far.rotation.z = s * (-0.42 * deep * Math.cos(u - 0.5) - 0.62 * cup - 0.2 * rear)
      hind.rotation.set(0, -s * 0.35 * cup, s * (0.1 + 0.7 * deep * late - 0.5 * cup + 0.45 * rear))
      this.bone['comb' + s].rotation.set(-quiver + 0.08 * late, 0, s * 0.12 * Math.sin(t * 6 + phase))
      for (let i = 0; i < 2; i++)
        this.bone[`leg${s}:${i}`].rotation.x = 0.5 * speed - 0.5 * cup + 0.16 * Math.sin(t * 5 + i * 2 + s)
    }
    this.art.effects.palette.value[GLOW].set(0xffd98a).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    this.sink(fall)
  }
}
