// Undertow: what lives in the drain. A flange for a brow, a grate for a jaw
// and black glass behind it, on a body of plated pipe. Every stretch turns
// blows but the last, where the plates have come off and it is lit from inside.
import type { Rig } from '../carved'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { CLOTH, CLOTH2, CORE, CORE2, GLOW, INK, Sculpt, VISOR, type Bend, type Tone, type V } from '../sculpt'
import { AIM, BEACHED, CHARGE, UNDER } from '../systems/bosses/undertow'
import { clamp, Creature, Lag, smooth, Spring, toward } from './creature'
import { eyes } from './parts'

const ALONG: V = [Math.PI / 2, 0, 0]
const sides = [1, -1] as const
// The head stands above the first stretch, on a neck that bends in two places.
const ROOT: V = [0, 0.46, -0.78],
  BEND: V = [0, 0.62, -0.42],
  HEAD: V = [0, 1.1, 0]
const SIZE = 0.88

function carveHead() {
  const m = new Sculpt()
  m.joint('root', ROOT)
  m.joint('neck', BEND, 'root')
  m.joint('head', HEAD, 'neck')
  const bend: Bend = (p) =>
    p.z < -0.42 ? ['neck', smooth((p.z + 0.72) / 0.3)] : ['head', smooth((p.z + 0.4) / 0.26)]
  // The pipe between its plates, one skin from the body to the skull.
  for (const [from, to, r] of [
    [0, 0.36, 0.44],
    [0.3, 0.68, 0.48],
    [0.62, 1, 0.52],
  ]) {
    const on = (k: number): [number, number, number] => {
      const u = 1 - k
      return [
        0,
        u * u * ROOT[1] + 2 * u * k * 0.62 + k * k * 1.06,
        u * u * -0.95 + 2 * u * k * -0.62 + k * k * -0.12,
      ]
    }
    m.on(from < 0.3 ? 'root' : 'neck')
    m.limb(
      from === 0.3 ? CLOTH2 : CLOTH,
      [from, (from + to) / 2, to].map((k): [number, number, number, number] => [
        ...on(k),
        r * (k === from || k === to ? 0.94 : 1.04),
      ]),
      {
        n: 10,
        bend:
          from < 0.3
            ? (p) => ['neck', bend(p)[0] === 'neck' ? bend(p)[1] : 1]
            : (p) => ['head', bend(p)[0] === 'head' ? bend(p)[1] : 0],
      },
    )
  }
  m.on('head')
  m.at(
    HEAD,
    [0, 0, 0],
    () => {
      m.turned(
        [CORE, 1],
        [
          [-0.72, 0.56],
          [-0.36, 0.8],
          [0.42, 0.9],
          [0.58, 0.8],
        ],
        { n: 10, turn: ALONG },
      )
      m.turned(
        [CORE2, 1],
        [
          [0.4, 0.97],
          [0.46, 1.02],
          [0.7, 1.02],
          [0.77, 0.9],
        ],
        { n: 10, turn: ALONG },
      )
      m.turned(
        VISOR,
        [
          [0.6, 0.84],
          [0.79, 0.8],
        ],
        { n: 10, turn: ALONG },
      )
      // Four bolts hold the flange on.
      for (const a of [0.6, 2.54, 3.74, 5.68])
        m.turned(
          CLOTH2,
          [
            [0.7, 0.1],
            [0.84, 0.08],
          ],
          { n: 6, at: [Math.sin(a) * 0.93, Math.cos(a) * 0.93, 0], turn: ALONG },
        )
      m.joint('glare', [0, 0.18, 0.8], 'head')
      m.both(() =>
        m.sign(
          GLOW,
          [
            [-0.26, 0.02],
            [0.26, 0.2],
            [0.24, 0.02],
            [-0.12, -0.12],
          ],
          { at: [0.36, 0.2, 0.8] },
        ),
      )
      m.joint('dazed', [0, 0.18, 0.8], 'head')
      eyes(m, 'cross', 0.34, 0.2, 0.8, 0.36)
      // What is down the drain, seen when the grate drops.
      m.joint('throat', [0, -0.42, 0.8], 'head')
      m.sign(
        GLOW,
        [
          [-0.24, 0.16],
          [0, 0.05],
          [0.24, 0.16],
          [0.56, -0.22],
          [0.3, -0.13],
          [0, -0.26],
          [-0.3, -0.13],
          [-0.56, -0.22],
        ],
        { at: [0, -0.4, 0.795] },
      )
      m.joint('jaw', [0, -0.84, 0.72], 'head')
      m.shell(
        [CORE2, 1],
        [
          [0.76, 0.86],
          [0.8, 1.05],
          [0.94, 1.05],
          [0.98, 0.94],
        ],
        -0.86,
        0.86,
        { n: 4, thick: 0.18, turn: ALONG },
      )
      for (let i = 0; i < 5; i++) {
        const x = -0.52 + i * 0.26,
          low = -0.86 + Math.abs(i - 2) ** 2 * 0.075
        m.limb(
          [CORE2, 1],
          [
            [x, low, 0.9, 0.075],
            [x * 1.04, -0.26, 0.88, 0.065],
          ],
          { n: 6 },
        )
      }
      m.limb(
        [CORE2, 1],
        [
          [-0.64, -0.26, 0.89, 0.07],
          [0.64, -0.26, 0.89, 0.07],
        ],
        { n: 6 },
      )
      m.joint('crest', [0, 0.84, 0], 'head')
      m.sign(
        [CORE, 1],
        [
          [-0.95, 0.5],
          [0.5, 0.82],
          [-0.02, 1.22],
          [-0.95, 1.86],
          [-0.86, 1.32],
          [-1.3, 1.2],
          [-1.05, 0.9],
        ],
        { at: [-0.05, 0, 0], turn: [0, -Math.PI / 2, 0], deep: 0.1, line: 0.011 },
      )
      m.both((side) => {
        m.joint('fin' + side, [0.84, 0, 0.1], 'head')
        const fin = (paint: Tone, k: number, deep: number, z: number) =>
          m.sign(
            paint,
            (
              [
                [0, 0.24],
                [0.72, 0.62],
                [0.62, 0.22],
                [1.02, 0.08],
                [0.6, -0.12],
                [0.66, -0.52],
                [0, -0.26],
              ] as const
            ).map(([x, y]) => [x * k, y * k] as const),
            { at: [0.8, 0, 0.12 + z], turn: [0, 0.8, 0], deep, line: z ? 0 : 0.011 },
          )
        fin(CLOTH2, 1, 0.05, 0)
        fin(GLOW, 0.62, 0.01, 0.055)
      })
      // The plug, still on its chain.
      m.joint('plug', [-0.98, 0.18, 0.55], 'head')
      m.limb(
        INK,
        [
          [-1.0, 0.2, 0.55, 0.025],
          [-1.04, -0.3, 0.55, 0.025],
        ],
        { n: 5, line: 0 },
      )
      m.turned(
        INK,
        [
          [-0.5, 0.15],
          [-0.34, 0.2],
          [-0.3, 0.12],
        ],
        { n: 8, at: [-1.04, 0, 0.55], line: 0 },
      )
    },
    SIZE,
  )
  return m.finish()
}

function carveCoil() {
  const m = new Sculpt()
  const y = 0
  // Thicker than it is long.
  m.at(
    [0, 0.57, 0],
    [0, 0, 0],
    () => {
      m.joint('body', [0, y, 0])
      // The pipe runs on under the next stretch, so that none of it comes apart in a turn.
      m.lump(CLOTH, [0, y, -0.42], [0.36, 0.36, 0.36], { n: 8 })
      m.lump(CLOTH, [0, y, 0.42], [0.36, 0.36, 0.36], { n: 8 })
      m.turned(
        CLOTH,
        [
          [-0.45, 0.36],
          [0.45, 0.36],
        ],
        { n: 10, at: [0, y, 0], turn: ALONG },
      )
      m.joint('plates', [0, y, 0], 'body')
      m.turned(
        [CORE, 1],
        [
          [-0.32, 0.42],
          [-0.22, 0.49],
          [0.2, 0.5],
          [0.32, 0.44],
        ],
        { n: 10, at: [0, y, 0], turn: ALONG },
      )
      m.turned(
        [CORE2, 1],
        [
          [0.14, 0.52],
          [0.17, 0.555],
          [0.31, 0.555],
          [0.34, 0.5],
        ],
        { n: 10, at: [0, y, 0], turn: ALONG },
      )
      m.joint('crest', [0, y + 0.44, 0], 'plates')
      m.sign(
        [CORE, 1],
        [
          [-0.34, 0.4],
          [0.14, 0.44],
          [-0.08, 0.7],
          [-0.46, 1.0],
        ],
        { at: [-0.035, y, 0], turn: [0, -Math.PI / 2, 0], deep: 0.07, line: 0.011 },
      )
      m.joint('tail', [0, y, 0.1], 'body')
      m.turned(
        [GLOW, 1],
        [
          [-1.15, 0],
          [-0.86, 0.2],
          [-0.5, 0.47],
          [-0.1, 0.5],
          [0.2, 0.4],
        ],
        { n: 9, at: [0, y, 0], turn: ALONG },
      )
      // Torn ends where the next one used to be.
      m.both(() =>
        m.sign(
          CLOTH2,
          [
            [0, 0],
            [0.42, 0.42],
            [0.95, 0.62],
            [0.74, 0.24],
            [1.02, 0.02],
            [0.5, -0.08],
          ],
          { at: [0.06, y, -0.85], turn: [0, 1.05, 0], deep: 0.05, line: 0.011 },
        ),
      )
    },
    [1.14, 1.14, 1],
  )
  return m.finish()
}

let head: ReturnType<typeof carveHead> | undefined
let coil: ReturnType<typeof carveCoil> | undefined
const PINK = 0xff5fd2,
  LIT = 0x5ff6ff

// How steeply it is going up or down, for a body that only knows which way it faces.
class Slope {
  private y?: number
  private readonly k = new Spring(3.2, 0.6)
  read(y: number, dt: number) {
    const v = this.y === undefined || dt <= 0 || Math.abs(y - this.y) > 2 ? 0 : (y - this.y) / dt
    this.y = y
    return this.k.to(clamp(-v / 8, -1, 1), dt)
  }
}

export class Undertow extends Creature {
  private readonly slope = new Slope()
  private readonly breach = new Spring(1.7, 0.26)
  private readonly gape = new Spring(3.4, 0.3)
  private readonly nod = new Spring(2, 0.22)
  private readonly sail = new Lag(1.7, 0.18)
  private readonly gills = new Lag(2.2, 0.2)
  private readonly chain = new Lag(1.3, 0.1)
  private aimed = 0
  private rush = 0
  private flop = 0
  private under = false
  private struck = 0
  constructor() {
    super([0x2563ff, 0x1c1c46, LIT, 0x7b86a4, 0x33337a, LIT], (head ??= carveHead()))
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    const state = rig ? undefined : actor?.undertow?.state
    const size = this.root.scale.x || 1
    // Up out of the floor, past where it means to stop, and back.
    if (this.under && state !== undefined && state !== UNDER) {
      this.breach.set(-1.5)
      this.breach.v = 11
      this.gape.v = 9
    }
    this.under = state === UNDER
    const beached = state === BEACHED
    this.aimed += ((state === AIM ? 1 : (pose.charge ?? 0)) - this.aimed) * toward(7, dt)
    this.rush += ((state === CHARGE ? 1 : 0) - this.rush) * toward(state === CHARGE ? 22 : 6, dt)
    this.flop += ((beached ? 1 : (rig?.limp ?? 0)) - this.flop) * toward(8, dt)
    const { aimed, rush, flop } = this
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) this.nod.v += beached ? 2.4 : 0.8
    this.struck = hit
    const gape = this.gape.to(
      rig ? rig.roar : beached ? 0.55 + 0.12 * Math.sin(t * 2.4) : Math.max(aimed * 0.75, rush),
      dt,
    )
    const rise = this.breach.to(0, dt)
    const steep = rig ? 0 : this.slope.read(this.root.position.y, dt) * (beached ? 0 : 1)
    const calm = 1 - Math.max(aimed, rush, flop)

    this.relax()
    const { root, neck, head, glare, dazed, throat, jaw, crest, plug } = this.bone
    const sway = Math.sin(t * 3.2)
    root.position.y += rise * 0.6 - (rig?.land ?? 0) * 0.25
    root.rotation.set(-0.3 * aimed + 0.12 * rush + 0.45 * steep, 0.16 * sway * calm, 0)
    // It rears up and back to aim, stretches out low to charge, and lies on its cheek beached.
    neck.rotation.set(
      -0.3 * aimed + 0.16 * rush + 0.2 * flop + 0.3 * steep + 0.04 * Math.sin(t * 1.7) * calm,
      0.14 * Math.sin(t * 3.2 - 0.7) * calm + 0.3 * flop,
      0.08 * sway * calm,
    )
    head.position.y +=
      0.04 * Math.sin(t * 2.1) * calm +
      0.1 * aimed -
      0.12 * rush -
      0.12 * flop +
      0.3 * clamp(gape) * (1 - aimed)
    head.position.z += -0.26 * aimed + 0.34 * rush + 0.1 * flop
    const shake = (aimed * aimed * 0.02 + 0.025 * (rig?.roar ?? 0)) * Math.sin(t * 47)
    head.rotation.set(
      // For the camera above it looks up a little.
      -0.16 * (rig ? rig.court : 1) +
        0.36 * aimed -
        0.34 * rush +
        0.12 * flop -
        0.16 * (rig?.roar ?? 0) +
        0.4 * steep +
        this.nod.to(0, dt) * 0.4,
      -0.26 * Math.sin(t * 3.2 - 0.4) * calm + shake,
      0.1 * Math.sin(t * 1.3) * calm + 0.95 * flop + shake,
    )
    jaw.rotation.x = clamp(gape * 0.95 + 0.03 * Math.sin(t * 2.6), 0, 1.25)
    const wide = clamp(gape)
    throat.scale.set(0.5 + 0.5 * wide, Math.max(0.001, wide * (1 + 0.1 * Math.sin(t * 31))), 1)

    this.root.updateMatrixWorld(true)
    this.sail.follow(crest, dt, 0.6 * size)
    this.gills.follow(head, dt, 0.6 * size)
    this.chain.follow(plug, dt, 0.8 * size)
    crest.rotation.set(
      clamp((this.sail.z / size) * 0.8, -0.35, 0.35) - 0.2 * rush,
      0,
      clamp((-this.sail.x / size) * 1.4, -0.5, 0.5) + 0.06 * Math.sin(t * 2.3) + 0.3 * flop,
    )
    for (const s of sides) {
      const fin = this.bone['fin' + s]
      const beat = 0.2 * Math.sin(t * (4 + 5 * aimed) + s * 0.6)
      // Flared when it threatens, flat to its neck when it charges.
      fin.rotation.y = s * (beat * calm - 0.75 * aimed - 0.5 * (rig?.roar ?? 0) + 0.7 * rush + 0.5 * flop)
      fin.rotation.y += clamp((this.gills.x / size) * 0.8, -0.4, 0.4)
      fin.rotation.z = s * (0.12 * Math.sin(t * 3 + s) - 0.5 * flop)
    }
    // Whatever the head does, the plug hangs straight down.
    head.getWorldQuaternion(this.level).invert()
    plug.quaternion.copy(this.level)
    plug.scale.setScalar(1 - 0.75 * flop)
    plug.rotateX(clamp((-this.chain.z / size) * 2, -1, 1))
    plug.rotateZ(clamp((this.chain.x / size) * 2, -1, 1))

    const blink = rig ? 1 : 1 - 0.95 * clamp(1 - Math.abs(((t % 5.3) - 5) / 0.08))
    const out = flop > 0.5
    if (out) glare.scale.setScalar(0.001)
    else glare.scale.set(1 + 0.08 * aimed, (1 + 0.5 * aimed + 0.3 * wide) * blink, 1)
    dazed.scale.setScalar(out ? 1 : 0.001)
    this.art.effects.palette.value[GLOW].set(LIT).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    this.sink(fall)
  }
}

export class Coil extends Creature {
  private readonly slope = new Slope()
  private readonly fin = new Lag(1.9, 0.18)
  private readonly shed = new Spring(2.6, 0.3)
  private struck = 0
  private readonly jolt = new Spring(3, 0.25)
  constructor() {
    super([0x2563ff, 0x1c1c46, PINK, 0x7b86a4, 0x33337a, PINK], (coil ??= carveCoil()))
    this.animate(0)
  }
  // A part of a bigger creature, drawn as one with it.
  get limb() {
    return true
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor) {
    const fall = this.begin(dt, pose)
    const t = this.clock
    // Each stretch moves a little later than the one in front.
    const phase = actor ? Number(actor.id.slice(4)) * 0.95 : 0
    const size = this.root.scale.x || 1
    const hit = pose.hit ?? 0
    if (hit > this.struck + 0.25) this.jolt.v += 3
    this.struck = hit
    const last = clamp(this.shed.to(pose.gauge ?? 0, dt), 0, 1.25)
    const jolt = this.jolt.to(0, dt)

    this.relax()
    const { body, plates, crest, tail } = this.bone
    const wave = Math.sin(t * 3.2 - phase)
    const steep = this.slope.read(this.root.position.y, dt)
    body.position.y += 0.05 * Math.max(0, Math.sin(t * 3.2 - phase - 0.8)) + 0.05 * jolt
    body.rotation.set(
      // On stage the whole of it is turned already.
      this.root.rotation.x ? 0 : 0.95 * steep,
      0.2 * wave * (1 - 0.4 * last),
      0.12 * Math.sin(t * 3.2 - phase - 1.1) + 0.12 * jolt,
    )
    // The plates burst outward as they come off.
    plates.scale.setScalar(
      last > 0.98 ? 0.001 : 1 + 0.06 * jolt + 0.35 * smooth(last * 1.6) * (last < 0.6 ? 1 : 0),
    )
    if (last > 0.6) plates.scale.setScalar(Math.max(0.001, 1.3 * (1 - smooth((last - 0.6) / 0.38))))
    this.root.updateMatrixWorld(true)
    this.fin.follow(crest, dt, 0.5 * size)
    crest.rotation.z = clamp((-this.fin.x / size) * 1.6, -0.6, 0.6) + 0.07 * Math.sin(t * 2.7 - phase)
    crest.rotation.x = clamp((this.fin.z / size) * 0.8, -0.3, 0.3)
    const beat = 1 + 0.07 * Math.sin(t * 9) + 0.12 * jolt
    tail.scale.set(Math.max(0.001, last * beat), Math.max(0.001, last * beat), Math.max(0.001, last))
    tail.rotation.set(0.12 * Math.sin(t * 3.1), 0.42 * Math.sin(t * 4.4), 0)
    const fx = this.art.effects
    fx.palette.value[GLOW].set(PINK).multiplyScalar(1 - fall)
    fx.power.value = hit * 0.2
    fx.pigment.value.set(PINK)
    this.sink(fall)
  }
}
