// The Gutter: a book that has sewn its own mouth shut. It stands in the fold
// between four pages with a clawed hand planted on each. See the rules it
// lives by in systems/bosses/gutter.ts.
import { Vector3 } from 'three'
import { Carved, ease, type Rig } from '../carved'
import { floorPages, THREAD } from '../floorPages'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { BONE, CLOTH, CLOTH2, CORE, CORE2, GLOW, GLOW2, Sculpt, STEEL, VISOR } from '../sculpt'
import { CAUGHT, RISE, SINK } from '../systems/bosses/gutter'
import { glyphs, mitt } from './parts'

const CLOTHBOUND = 0xc23b54,
  SPINE = 0x2a2132,
  CORE_LIGHT = 0xffe9b8,
  // Endpapers, then its hands.
  PAPER = 0xfff2da,
  GLOVE = 0x7a2440
const sides = [-1, 1]
const PAGES = 4
// The hinge of the book.
const HINGE = [0, 1.85, -0.3] as const
const TALL = 2.3
const HAND = 0.6

let carving: ReturnType<Sculpt['finish']> | undefined
function cut() {
  const m = new Sculpt()
  m.joint('body', [0, 0, 0])
  // A trunk of sewn sections that goes down out of sight between the pages.
  m.turned(
    CLOTH,
    [
      [-0.9, 0.62],
      [0.1, 0.56],
      [0.75, 0.36],
      [1.2, 0.3],
    ],
    { n: 8 },
  )
  for (const y of [-0.55, -0.15, 0.25])
    m.turned(
      STEEL,
      [
        [y, 0.65 - y * 0.08],
        [y + 0.12, 0.65 - y * 0.08],
      ],
      { n: 8 },
    )
  // The spine of the book, with its raised bands.
  m.block(CORE, [0, 0.7, -0.5], [0.5, TALL, 0.24], { bevel: 0.3 })
  for (let i = 0; i < 4; i++)
    m.block([CORE2, 1], [0, 1.0 + i * 0.5, -0.52], [0.58, 0.12, 0.32], { bevel: 0.3 })
  m.both((s) => {
    m.joint('leaf' + s, HINGE)
    m.block(CORE, [0.78, 0.7, -0.38], [1.46, TALL, 0.15], { bevel: 0.08 })
    m.block([CORE2, 1], [0.76, 0.76, -0.28], [1.32, TALL - 0.12, 0.05], { bevel: 0.08 })
    // Metal corners, worn to points.
    for (const [y, way] of [
      [0.68, 1],
      [0.72 + TALL, -1],
    ] as const)
      m.sign(
        STEEL,
        [
          [0.06, 0],
          [0.06, 0.46 * way],
          [-0.4, 0],
        ],
        { at: [1.5, y, -0.4], deep: 0.19, line: 0.011 },
      )
    // Half a clasp on the outer edge.
    m.block(STEEL, [1.56, 1.6, -0.34], [0.16, 0.44, 0.24], { bevel: 0.25 })
    for (let i = 0; i < PAGES; i++) {
      m.joint('page' + s + i, HINGE)
      const w = 1.2 - i * 0.07,
        h = TALL - 0.2 - i * 0.06
      m.block([BONE, 0.84 + 0.05 * i], [w / 2 + 0.16, 1.85 - h / 2, -0.24 + i * 0.055], [w, h, 0.04], {
        bevel: 0.05,
        roll: 0,
      })
      // Lines of print, on the one that shows.
      if (i === PAGES - 1)
        for (let k = 0; k < 6; k++)
          m.sign(
            CLOTH,
            [
              [0, 0],
              [0.62 - 0.17 * ((k * 2) % 3), 0],
              [0.62 - 0.17 * ((k * 2) % 3), 0.055],
              [0, 0.055],
            ],
            { at: [0.56, 1.2 + k * 0.23, -0.24 + i * 0.055 + 0.04], deep: 0.012 },
          )
    }
    // The torn edge the stitches go through: its lip.
    m.joint('lip' + s, HINGE)
    m.sign(
      [BONE, 1],
      [
        [0, -1],
        [0.2, -0.92],
        [0.4, -0.62],
        [0.27, -0.42],
        [0.46, -0.1],
        [0.32, 0.14],
        [0.44, 0.5],
        [0.2, 0.92],
        [0, 1],
      ],
      { at: [0.36, 1.85, 0.2], deep: 0.07, line: 0.011 },
    )
  })
  m.joint('mouth', [0, 1.85, 0])
  m.sign(
    VISOR,
    [
      [-0.16, -1.02],
      [0.16, -1.02],
      [0.36, 0],
      [0.16, 1.02],
      [-0.16, 1.02],
      [-0.36, 0],
    ],
    { at: [0, 1.85, 0.27], deep: 0.04 },
  )
  // What is behind the stitches. Only a burst seam shows it.
  m.joint('light', [0, 1.85, 0])
  m.sign(
    GLOW,
    [
      [0, -0.8],
      [0.15, -0.2],
      [0.12, 0.3],
      [0, 0.8],
      [-0.15, 0.3],
      [-0.12, -0.2],
    ],
    { at: [0, 1.85, 0.33], deep: 0.03 },
  )
  m.joint('stitch', [0, 1.85, 0])
  m.sign(
    GLOW2,
    glyphs.zigzag.map(([x, y]) => [(y + 0.04) * 1.25, x] as const),
    { at: [0, 1.85, 0.4], size: 1.85, deep: 0.035 },
  )
  // The end of the thread is its ribbon, and it is never still.
  m.joint('ribbon', [0.1, 0.95, 0.46])
  m.sign(
    GLOW2,
    [
      [-0.07, 0.03],
      [0.07, 0.03],
      [0.08, -0.5],
      [-0.08, -0.5],
    ],
    { at: [0.1, 0.95, 0.46], deep: 0.03, line: 0.01 },
  )
  m.joint('tail', [0.1, 0.46, 0.46])
  m.sign(
    GLOW2,
    [
      [-0.08, 0.02],
      [0.08, 0.02],
      [0.12, -0.55],
      [0, -0.42],
      [-0.12, -0.55],
    ],
    { at: [0.1, 0.46, 0.46], deep: 0.03, line: 0.01 },
  )
  for (let k = 0; k < 4; k++) {
    // Each length is cut along +Y and turned to fit. See Carved.aim.
    m.joint('upper' + k, [0, 0, 0])
    m.limb(CLOTH, [
      [0, -0.04, 0, 0.17],
      [0, 0.5, 0, 0.15],
      [0, 1, 0, 0.13],
    ])
    m.joint('elbow' + k, [0, 0, 0])
    m.lump(STEEL, [0, 0, 0], [0.19, 0.19, 0.19], { n: 7 })
    m.joint('fore' + k, [0, 0, 0])
    m.limb(CLOTH, [
      [0, 0, 0, 0.13],
      [0, 0.6, 0, 0.16],
      [0, 1, 0, 0.15],
    ])
    m.joint('hand' + k, [0, 0, 0])
    m.at([0, 0, 0], [0, 0, 0], () => mitt(m, [CLOTH2, 1.1], 0.32, {}, BONE), HAND)
  }
  return m.finish()
}

const shoulder = new Vector3(),
  elbow = new Vector3(),
  wrist = new Vector3()

export class Gutter extends Carved {
  // How far the book is open.
  private open = 0.3
  // How far the seam has burst.
  private burst = 0
  // Pressed flat like a leaf, to slip down through a fold that has closed.
  private flat = 0
  private lag = 0
  private yaw = 0
  constructor() {
    super([CLOTHBOUND, SPINE, CORE_LIGHT], (carving ??= cut()))
    const { value } = this.art.effects.palette
    value[CORE2].setHex(PAPER)
    value[CLOTH2].setHex(GLOVE)
    value[GLOW2].set(THREAD)
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const t = (this.clock += dt)
    this.attackTime += dt
    const g = actor?.gutter
    const fx = this.art.effects
    const hit = pose.hit ?? 0
    const fall = this.dead >= 0 ? ease((this.dead += dt) / 1.45) : 0
    const caught = !rig && g?.state === CAUGHT
    const crushed = caught && !g.shut
    fx.hitFlash.value = Math.max(this.flash.update(dt, hit), rig?.flash ?? 0)
    // Soot and sparks would hide the face, and a face is all it has.
    const most = crushed ? 0.1 : 0.3
    fx.shock.value = Math.min(1, Math.max(0, (this.shockTime -= dt)) * 8) * 0.3
    fx.scorch.value = Math.min(most, Math.max(pose.heat ?? 0, fx.scorch.value - dt * 1.15))
    fx.heat.value = Math.min(most, pose.heat ?? 0)
    fx.power.value = g?.fury ? 0.1 + 0.06 * Math.sin(t * 6) : 0
    fx.pigment.value.set(THREAD)
    this.bare(!!crushed)
    const lamp = (1 - fall) * (rig?.lamp ?? 1)
    fx.palette.value[GLOW].setHex(CORE_LIGHT).multiplyScalar(lamp)
    fx.palette.value[GLOW2].set(THREAD).multiplyScalar(lamp * (g?.fury ? 1 + 0.15 * Math.sin(t * 9) : 1))
    for (const key in this.bone) {
      const b = this.bone[key]
      b.position.fromArray(this.pivots[key])
      b.rotation.set(0, 0, 0)
      b.scale.setScalar(1)
    }

    const strain = g?.strain ?? 0
    // Nothing wider than the fold gets through it, so it comes and goes shut.
    const sinking = !rig && g?.state === SINK
    const folded = sinking || (!rig && g?.state === RISE && this.root.position.y < -0.9)
    this.flat += ((sinking ? 1 : 0) - this.flat) * (1 - Math.exp(-(sinking ? 12 : 30) * dt))
    const goal = rig ? rig.roar + (0.9 - rig.roar) * rig.court : folded ? 0 : crushed ? 0.42 : 0.9
    this.open += (goal - this.open) * (1 - Math.exp(-(crushed || folded ? 16 : 7) * dt))
    this.burst += ((crushed ? 1 : 0) - this.burst) * (1 - Math.exp(-14 * dt))
    const { open, burst } = this
    // Folded shut, its whole face draws in.
    const wide = Math.min(1, 0.2 + open * 1.15)
    // It breathes slowly and heavily, and shudders when a hand is about to go.
    const breath = Math.sin(t * 1.4)
    const kick = rig?.kick ?? 0
    this.skin.rotation.set(
      crushed ? 0.12 : -0.05 + 0.035 * breath,
      0,
      (crushed ? 0.1 * Math.sin(t * 17) : 0.03 * Math.sin(t * 0.9) + 0.04 * strain * Math.sin(t * 39)) +
        0.13 * kick * Math.sin(t * 23) +
        0.08 * hit * Math.sin(t * 31),
    )
    // The pages squeeze it tall and thin.
    const squeeze = crushed ? 0.14 + 0.04 * Math.sin(t * 11) : (rig?.land ?? 0) * -0.2
    this.skin.scale.set((1 - squeeze) * (1 - 0.72 * this.flat), 1 + squeeze * 0.6, 1 - squeeze)

    // It looks up at whoever reads it.
    const tilt = crushed ? -0.12 : -0.3 - 0.03 * breath
    // A blow landing, or its own fists, riffles the pages.
    const flick = Math.max(hit, 1 - Math.min(1, this.attackTime / 0.5), kick * 0.7)
    for (const s of sides) {
      const fold = 0.12 + 1.24 * (1 - open) + 0.03 * Math.sin(t * 1.4 + s)
      const leaf = this.bone['leaf' + s]
      leaf.rotation.set(tilt, -s * fold, 0)
      for (let i = 0; i < PAGES; i++) {
        const lift = 0.05 + 0.035 * open
        this.bone['page' + s + i].rotation.set(
          tilt,
          -s *
            Math.min(
              1.5,
              fold +
                lift * (i + 1) +
                0.02 * i * Math.sin(t * 2.3 + i * 1.3 + s) +
                flick * 0.09 * i * Math.abs(Math.sin(t * 27 + i * 2)),
            ),
          0,
        )
      }
      this.bone['lip' + s].rotation.set(
        tilt,
        -s * (0.3 - 0.5 * burst - 0.06 * strain + 0.03 * Math.sin(t * 2.1)),
        0,
      )
      this.bone['lip' + s].position.x -= s * 0.3 * (1 - wide)
      this.bone['lip' + s].scale.setScalar(Math.max(0.001, 1 - burst))
    }
    const { mouth, light, stitch, ribbon, tail } = this.bone
    for (const b of [mouth, light, stitch]) b.rotation.x = tilt
    const gape = 1 + 0.35 * strain + 0.1 * burst + 0.05 * Math.sin(t * 2.4)
    mouth.scale.x = gape * Math.max(wide, burst)
    // The stitches stretch as it strains and are gone once the pages shut.
    stitch.scale.set(
      Math.max(0.001, (1 + 0.3 * strain + 0.25 * hit) * (1 - burst) * wide),
      1 - 0.06 * strain,
      Math.max(0.001, 1 - burst),
    )
    stitch.position.z += 0.02 * strain * Math.sin(t * 43)
    const glow = burst * (1 + 0.14 * Math.sin(t * 13))
    light.scale.set(Math.max(0.001, 1.7 * glow), Math.max(0.001, 1.15 * glow), 1)
    // Shut, all that shows of it is what leaks out between the boards.
    light.position.z += 1.02 * burst * (1 - open)
    mouth.position.z += 0.7 * burst * (1 - open)

    // The ribbon trails whichever way it turns.
    const yaw = this.root.rotation.y
    const turned = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw))
    this.yaw = yaw
    this.lag += turned * 1.6
    this.lag *= Math.exp(-3 * dt)
    const swing = Math.max(-0.9, Math.min(0.9, this.lag)) + 0.12 * Math.sin(t * 1.9)
    ribbon.rotation.set(-0.15 + 0.06 * Math.sin(t * 1.3), 0, swing * 0.7)
    // The second length hangs from the end of the first.
    tail.position.set(
      ribbon.position.x + 0.49 * Math.sin(ribbon.rotation.z),
      ribbon.position.y - 0.49 * Math.cos(ribbon.rotation.z),
      ribbon.position.z + 0.49 * Math.sin(-ribbon.rotation.x) * 0.5,
    )
    tail.rotation.set(-0.05, 0, swing * 1.25 + 0.16 * Math.sin(t * 1.9 - 0.9))

    this.reach(t, actor, rig, caught, strain)
    this.sink(fall)
  }

  // A hand on the edge of each page, wherever that has gone.
  private reach(t: number, actor: Actor | undefined, rig: Rig | undefined, caught: boolean, strain: number) {
    const g = actor?.gutter
    const size = this.root.scale.x || 1
    const yaw = this.root.rotation.y,
      c = Math.cos(yaw),
      n = Math.sin(yaw)
    const { pages, seam } = floorPages
    for (let k = 0; k < 4; k++) {
      const sx = k & 1 ? 1 : -1,
        sz = k & 2 ? 1 : -1
      const held = !!rig || !g || (k < g.hands && !caught)
      const last = !!g && k === g.hands - 1
      // Below the floor its hands are drawn in. They come up ahead of it.
      const reach = (rig?.grabs?.[k] ?? ease((this.root.position.y + 6.5) / 3)) * (1 - this.flat)
      let x = sx * 1.3,
        y = 0,
        z = sz * 0.9
      if (actor && g) {
        const wx = seam.value.x + pages.value[k].x + sx * 0.7 - this.root.position.x,
          wz = seam.value.y + pages.value[k].y + sz * 0.7 - this.root.position.z
        x = (wx * c - wz * n) / size
        z = (wx * n + wz * c) / size
        y = -this.root.position.y / size
      }
      if (!held) {
        // The stump lashes about.
        x = sx * (0.8 + 0.14 * Math.sin(t * 9 + k))
        z = sz * 0.4 + 0.16 * Math.cos(t * 8 + k)
        y = 1.1 + 0.2 * Math.sin(t * 7 + k * 2)
      }
      // Fingers rest on the stone, and the wrist rides above it.
      y += held ? 0.14 : 0
      // Let go, it draws back to its chest.
      wrist.set(
        x * reach + sx * 0.5 * (1 - reach),
        y * reach + 0.8 * (1 - reach),
        z * reach + 0.45 * (1 - reach),
      )
      const jolt = last ? 0.05 * strain * Math.sin(t * 43) : 0
      wrist.y += Math.max(0, jolt)
      const a = Math.atan2(wrist.x, wrist.z)
      shoulder.set(0.42 * Math.sin(a), sz < 0 ? 1.05 : 0.75, 0.34 * Math.cos(a) - 0.12)
      const long = Math.hypot(wrist.x - shoulder.x, wrist.z - shoulder.z)
      // Elbows high, like a spider's, until the page is too far for it.
      // With the rest of it still below, the arm hooks over the edge instead.
      const hang = Math.min(1, Math.max(0, wrist.y - shoulder.y) / 1.2)
      elbow.lerpVectors(shoulder, wrist, 0.5 - 0.34 * hang)
      elbow.y = Math.max(shoulder.y, wrist.y) + Math.max(0.12, 0.62 - 0.2 * long) * (1 - 0.6 * hang) + jolt
      this.aim(this.bone['upper' + k], shoulder, elbow)
      this.bone['elbow' + k].position.copy(elbow)
      const fore = this.bone['fore' + k],
        hand = this.bone['hand' + k]
      this.aim(fore, elbow, wrist)
      hand.position.copy(wrist)
      hand.rotation.set(held ? 0.12 + 0.2 * (1 - reach) : 0, a, 0, 'YXZ')
      const thick = held ? 1 : 0.75
      fore.scale.x = fore.scale.z = thick
      hand.scale.setScalar(held ? 1 : 0.001)
    }
  }
}
