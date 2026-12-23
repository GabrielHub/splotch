import {
  Color,
  DoubleSide,
  Euler,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Path,
  Shape,
  ShapeGeometry,
  ShapeUtils,
  Vector2,
} from 'three'
import type { printMaterial } from './printMaterial.ts'
import { Face, Sculpt, type V } from './stands.ts'
import { batch } from './surroundings.ts'
import { ease, turning } from './ascent.ts'
import type { Game, GameEvent, Hazard } from './model.ts'
import { front, plateOf, PLATES, PRESS, RUB } from './systems/crown.ts'
import { TURN } from './systems/tower.ts'

// What the Maker works with on the top floor: a plate as big as the page, an
// eraser, and the hand that holds the eraser and turns the page. They are drawn
// from the hazards alone, so a late join and a replay see the same thing.
const HALF = 17
const THICK = 1.5
const TAU = Math.PI * 2
const rim = (x: number, y: number, z: number, r: number, sides = 28): V[] =>
  Array.from({ length: sides }, (_, i): V => {
    const a = (i * TAU) / sides
    return [x + Math.sin(a) * r, y, z + Math.cos(a) * r]
  })

function plate(cuts: (typeof PLATES)[number]) {
  const m = new Sculpt()
  const edge: V[] = [
    [-HALF, 0, -HALF],
    [-HALF, 0, HALF],
    [HALF, 0, HALF],
    [HALF, 0, -HALF],
  ]
  const holes = cuts.map(([x, z, r]) => rim(x, 0, z, r))
  const flat = (loop: V[]) => loop.map(([x, , z]) => new Vector2(x, z))
  const outline = flat(edge).toReversed()
  const inner = holes.map(flat)
  const points = [...outline, ...inner.flat()]
  for (const [a, b, c] of ShapeUtils.triangulateShape(outline, inner)) {
    const tri = [a, b, c].map((i): V => [points[i].x, THICK, points[i].y])
    const [p, q, r] = tri
    const up = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]) > 0
    m.face(up ? tri : tri.toReversed(), 74)
  }
  const raise = (loop: V[], y: number): V[] => loop.map(([x, , z]) => [x, y, z])
  m.join(edge, raise(edge, THICK), 40)
  cuts.forEach(([x, z, r], i) => {
    // The wall of the hole faces in, and a bright collar goes round the top.
    m.join(raise(holes[i], THICK).toReversed(), holes[i].toReversed(), 150)
    const low = rim(x, THICK, z, r + 0.42),
      high = rim(x, THICK + 0.26, z, r + 0.36),
      lip = rim(x, THICK + 0.26, z, r)
    m.join(low, high, 236, Face.dye)
    m.join(high, lip, 255, Face.dye)
    m.join(lip, raise(holes[i], THICK), 120)
  })
  // The backs of the type it prints with, locked in rows.
  let n = 0
  for (let z = -HALF + 1.6; z < HALF - 1; z += 2.1)
    for (let x = -HALF + 1.5; x < HALF - 1; x += 1.5) {
      n++
      const near = cuts.some(([cx, cz, r]) => Math.hypot(cx - x, cz - z) < r + 1.35)
      if (near || n % 7 === 0) continue
      const tall = 0.14 + ((n * 37) % 11) * 0.03
      m.brick(x, THICK, z, 1.24, tall, 1.6, 60 + ((n * 53) % 9) * 16, 0.08)
      if (n % 3 === 0) m.brick(x, THICK + tall, z, 0.7, 0.05, 0.9, 28)
    }
  for (const s of [-1, 1]) {
    m.brick(s * (HALF - 0.35), THICK, 0, 0.7, 0.8, HALF * 2, 214, 0.1)
    m.brick(0, THICK, s * (HALF - 0.35), HALF * 2, 0.8, 0.7, 214, 0.1)
  }
  return m.geometry()
}

// The danger under it, in the same shape.
function shade(cuts: (typeof PLATES)[number]) {
  const s = new Shape()
  s.moveTo(-HALF, -HALF)
  s.lineTo(HALF, -HALF)
  s.lineTo(HALF, HALF)
  s.lineTo(-HALF, HALF)
  for (const [x, z, r] of cuts) s.holes.push(new Path().absarc(x, -z, r, 0, TAU, true))
  return new ShapeGeometry(s, 24).rotateX(-Math.PI / 2)
}

function eraser() {
  const m = new Sculpt()
  // Worn to a slope at the end that rubs.
  const loop = (z: number, h: number, w: number): V[] => [
    [-w, 0, z],
    [-w, h, z],
    [w, h, z],
    [w, 0, z],
  ]
  const ends = [
    loop(1.7, 0.5, RUB.half - 0.25),
    loop(1.15, 1.5, RUB.half - 0.05),
    loop(-2.6, 1.7, RUB.half - 0.05),
  ]
  for (let i = 1; i < ends.length; i++) m.join(ends[i - 1], ends[i], 252, i === 1 ? Face.stone : Face.dye)
  m.face(ends[0].toReversed(), 226)
  m.face(ends[2], 190)
  // Its paper sleeve.
  m.brick(0, 0.02, -1.7, RUB.half * 2 + 0.1, 1.86, 2.5, 34, 0.04)
  m.brick(0, 0.03, -1.7, RUB.half * 2 + 0.14, 1.9, 0.5, 248, 0.04)
  return m.geometry()
}

// Seen from above with the fingers reaching +z, curled over what they hold.
function hand() {
  const m = new Sculpt()
  const link = (from: V, to: V, r0: number, r1: number, gray: number) => {
    const ring = ([x, y, z]: V, r: number): V[] =>
      Array.from({ length: 8 }, (_, i): V => {
        const a = ((i + 0.5) * TAU) / 8
        return [x + Math.cos(a) * r, y + Math.sin(a) * r, z]
      })
    const a = ring(from, r0),
      b = ring(to, r1)
    m.join(b, a, gray)
    m.face(a.toReversed(), gray)
    m.face(b, gray)
  }
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 1.12
    const reach = [2.5, 3.1, 2.9, 2.1][i]
    link([x, 1.1, -0.2], [x * 1.05, 1.7, reach * 0.55], 0.62, 0.56, 246)
    link([x * 1.05, 1.7, reach * 0.55], [x * 1.05, 0.5, reach], 0.56, 0.42, 238)
    m.brick(x * 1.05, 0.62, reach + 0.16, 0.5, 0.1, 0.42, 255, 0.08)
  }
  link([-2.1, 0.7, -1.9], [-3.1, 0.5, -0.1], 0.72, 0.62, 236)
  link([-3.1, 0.5, -0.1], [-2.7, 0.3, 1.5], 0.62, 0.42, 244)
  m.brick(0, 0.2, -1.9, 4.6, 1.7, 3.8, 248, 0.7)
  // Its cuff and sleeve, printer's black with a stripe of the stage.
  m.brick(0, 0, -4.3, 4, 1.9, 1.5, 252, 0.6)
  m.brick(0, -0.2, -9.6, 4.9, 2.4, 9.4, 26, 0.7)
  m.brick(0, 0.1, -5.6, 5.1, 2.2, 0.9, 230, 0.7, Face.dye)
  return m.geometry()
}

const at = new Object3D()
const RED = new Color('#ff1450')
const DARK = new Color('#17121f')

export class PageTools {
  readonly root = new Group()
  private readonly plates
  private readonly shades: Mesh<ShapeGeometry, MeshBasicMaterial>[]
  private readonly eraser
  private readonly hand
  private readonly stamped: { dx: number; dz: number; charge: number; age: number }[] = []

  constructor(material: ReturnType<typeof printMaterial>) {
    this.plates = PLATES.map((cuts) => batch(plate(cuts), 2.5, 2, material))
    this.eraser = batch(eraser(), 2.5, 4, material)
    this.hand = batch(hand(), 2.5, 6, material)
    const fill = () =>
      new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false })
    this.shades = PLATES.map((cuts) => {
      const mesh = new Mesh(shade(cuts), fill())
      mesh.position.y = 0.07
      mesh.renderOrder = 5
      mesh.visible = false
      return mesh
    })
    this.root.add(...this.batches.map((b) => b.mesh), ...this.shades)
  }

  private get batches() {
    return [...this.plates, this.eraser, this.hand]
  }

  reset() {
    this.stamped.length = 0
  }

  event(e: GameEvent) {
    if (e.kind === 'press') this.stamped.push({ dx: e.dx, dz: e.dz, charge: e.charge ?? 0.1, age: 0 })
  }

  private press(h: Pick<Hazard, 'dx' | 'dz' | 'charge'>, y: number, dye?: Color) {
    at.position.set(0, y, 0)
    at.rotation.set(0, Math.atan2(h.dx, h.dz), 0)
    at.scale.setScalar(1)
    this.plates[PLATES.indexOf(plateOf(h))].put(at, dye)
  }

  // `age` is how far past the last word from a room this picture is.
  update(dt: number, game: Game, age: number, dye: Color | undefined, turn: number | undefined) {
    for (const b of this.batches) b.mesh.count = 0
    for (const s of this.shades) s.visible = false
    for (const s of this.stamped) s.age += dt
    while (this.stamped.length && this.stamped[0].age > 1.6) this.stamped.shift()
    for (const h of game.hazards) {
      if (h.kind === 'press') {
        const life = Math.max(0, h.life - age)
        const f = 1 - life / h.duration
        const s = this.shades[PLATES.indexOf(plateOf(h))]
        s.visible = true
        s.rotation.y = Math.atan2(h.dx, h.dz)
        // Pale at first, then darker as the plate shuts out the light.
        s.material.color.copy(RED).lerp(DARK, Math.max(0, f - 0.55) * 1.5)
        s.material.opacity = ease(f * 5) * (0.2 + 0.42 * f * f) + 0.05 * Math.sin(f * f * 60)
        // It waits out of sight and falls all at once.
        const fall = 0.42
        if (life < fall) this.press(h, 27 * (life / fall) ** 1.5 + 0.12, dye)
      } else if (h.kind === 'rub') {
        const life = Math.max(0, h.life - age)
        const to = front({ ...h, life })
        const early = to === -Infinity
        // It comes down on its row while the warning runs, then sets off.
        const f = early
          ? (h.duration - life) / (h.duration * (RUB.warn / (RUB.warn + (2 * RUB.from) / RUB.speed)))
          : 1
        const far = early ? -RUB.from - 2 + 3 * ease(f) : to
        const shake = early ? 0 : Math.sin(far * 2.4) * 0.32
        at.position.set(
          h.x + h.dx * far + h.dz * shake,
          early ? 9 * (1 - ease(f)) ** 2 : 0.05,
          h.z + h.dz * far - h.dx * shake,
        )
        at.rotation.set(0, Math.atan2(h.dx, h.dz) + shake * 0.12, 0)
        at.scale.setScalar(1)
        this.eraser.put(at, dye)
        at.position.y += 1.5
        at.position.x -= h.dx * 2
        at.position.z -= h.dz * 2
        this.hand.put(at, dye)
      }
    }
    // The plate rests a moment on what it struck, then goes back up.
    for (const s of this.stamped) {
      const up = Math.max(0, s.age - PRESS.rest)
      const y = 0.12 + 46 * up * up
      if (y < 30) this.press(s, y, dye)
    }
    if (turn !== undefined && turn < TURN + 0.2) {
      // One hand drags the edge of the page over, from right to left.
      const k = turning(turn)
      const x = 19 - 40 * k
      at.position.set(
        x,
        1.4 + 5.5 * Math.sin(k * Math.PI) + 9 * (1 - ease(turn / 0.4)),
        2.5 * Math.sin(k * 3),
      )
      at.quaternion.setFromEuler(new Euler(0, -Math.PI / 2, 0.5 - k, 'YXZ'))
      at.scale.setScalar(1.5)
      this.hand.put(at, dye)
    }
    for (const b of this.batches) b.flush()
  }

  // Something of each kind has to be on screen while shaders are built.
  rehearse() {
    for (const s of this.shades) s.visible = true
  }

  dispose() {
    for (const b of this.batches) {
      b.mesh.geometry.dispose()
      b.mesh.dispose()
    }
    for (const s of this.shades) {
      s.geometry.dispose()
      s.material.dispose()
    }
  }
}
