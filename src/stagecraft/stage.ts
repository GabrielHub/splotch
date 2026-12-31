// What a boss's entrance or death puts in front of the camera. Each boss has a
// file here with an `enter` and a `leave`. Both are functions of time alone, so
// a pause, a slow lab run and a player who joins halfway all see the same frame.
import { Vector3 } from 'three'
import type { Rig } from '../carved'
import { ease } from '../carved'
import type { EffectDraw } from '../effects/draw'
import type { Actor, Block, Game, Point } from '../model'
import { CUES, type Cue } from './cues'
import type { BossKind } from '../enemies'
import { ground } from '../collision'
import { lens } from './debris'
import { activeIn, layout } from '../terrain'
import { broken } from '../model'
import { fovOf, lenses, NORMAL, PORTRAIT, trial, type Glass } from '../optics'
import { shown } from '../looks'

export { ease }
export type V = readonly [number, number, number]

// Where a body stands. `tall` and `wide` stretch it about its feet.
export type Body = {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  tall: number
  wide: number
  shown: boolean
  // 1 for a body that is meant to go through the floor. Any other is lifted
  // until all of it lies on top.
  sunk: number
}
export type Bug = { x: number; y: number; z: number; yaw: number; side: number }

export type Act = {
  // Moves the boss, sets its rig and points the camera.
  play(s: Stage): void
  // Moves one of its props. `i` counts them in spawn order.
  prop?(s: Stage, prop: Actor, i: number, at: Body): void
  // Draws what flies off it. Runs after the effects of the fight itself.
  paint?(s: Stage, fx: EffectDraw, g: Game): void
}
export type Staging = { enter: Act; leave: Act }

// One camera set-up, held or moved until the next one. Points are metres right
// of, above and in front of where the boss stands.
// With `about` they are from that point on the court instead, facing south.
//
// `lens` is what it is shot with, a portrait lens unless it says so. A longer lens steps back and a shorter one
// comes in, so what the camera looks at stays as big. `toLens` changes it on the
// way, and then the place behind seems to move by itself. `roll` leans the
// picture, in radians. The boss is in focus, or else what lies at `focus`.
export type Shot = {
  at: number
  eye: V
  look: V
  toEye?: V
  toLook?: V
  about?: Point
  lens?: Partial<Glass>
  toLens?: number
  roll?: number
  toRoll?: number
  focus?: V
  toFocus?: V
}

// 0 before `from`, 1 after `to`, eased between.
export const span = (t: number, from: number, to: number) => ease((t - from) / (to - from))
// The same without the easing.
export const ramp = (t: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (t - from) / (to - from)))
// Rises to 1 at `at` and is gone `length` later. For flashes and jolts.
export const jolt = (t: number, at: number, length: number) =>
  t < at ? 0 : Math.max(0, 1 - (t - at) / length) ** 2
export const mix = (a: number, b: number, k: number) => a + (b - a) * k

const a = new Vector3(),
  b = new Vector3(),
  eye = new Vector3(),
  look = new Vector3()

// Other places to stand if cover is in the way: a share of the distance to the
// side, and metres up.
type Stand = readonly [side: number, up: number]
const STANDS: readonly Stand[] = [
  [1, 0],
  [-1, 0],
  [0.15, 0],
  [1, 1.8],
  [-1, 1.8],
  [0.5, 0.9],
  [-0.5, 0.9],
  [0.15, 3.4],
]
// What has to be seen of the subject, as metres to its side and up, and how
// much it matters. The middle first, then both feet.
const PARTS = [
  [0, 0, 6],
  [-1.9, -1.2, 1],
  [1.9, -1.2, 1],
] as const
type Solid = Pick<Block, 'x' | 'z' | 'w' | 'd' | 'h' | 'yaw'> & { kind?: Block['kind'] }
const towards = new Vector3(),
  across = new Vector3(),
  over = new Vector3(),
  p = new Vector3()
// Whether some of it is in the picture, no further off than `far`. `tall` is half of
// what the lens sees a metre away, and `wide` how much of its width counts.
function framed(o: Solid, from: Vector3, to: Vector3, far: number, tall: number, wide: number) {
  towards.subVectors(to, from).normalize()
  across.set(-towards.z, 0, towards.x).normalize()
  over.crossVectors(across, towards)
  const c = Math.cos(o.yaw),
    s = Math.sin(o.yaw)
  // The top of a gate is taller than what stops a shot.
  const top = o.h + 0.5
  for (let i = -3; i <= 3; i++)
    for (let j = -1; j <= 1; j++)
      for (let k = 0; k <= 3; k++) {
        const x = (i / 6) * o.w,
          z = (j / 2) * o.d
        p.set(o.x + x * c + z * s, (k / 3) * top, o.z - x * s + z * c).sub(from)
        const deep = p.dot(towards)
        if (deep < 0.05 || deep > far) continue
        // The bars at the top and bottom of a shot hide the rest.
        if (Math.abs(p.dot(across)) < wide * deep && Math.abs(p.dot(over)) < 0.84 * tall * deep) return true
      }
  return false
}
// Whether something stands between the camera and most of the way to a point.
function blocks(o: Solid, from: Vector3, to: Vector3) {
  const c = Math.cos(o.yaw),
    s = Math.sin(o.yaw)
  let near = 0,
    far = 0.7
  const slab = (p: number, d: number, half: number) => {
    if (Math.abs(d) < 1e-6) return Math.abs(p) < half
    const u = (-half - p) / d,
      v = (half - p) / d
    near = Math.max(near, Math.min(u, v))
    far = Math.min(far, Math.max(u, v))
    return near < far
  }
  const x = from.x - o.x,
    z = from.z - o.z,
    dx = to.x - from.x,
    dz = to.z - from.z
  return (
    slab(x * c - z * s, dx * c - dz * s, o.w / 2 + 0.6) &&
    slab(x * s + z * c, dx * s + dz * c, o.d / 2 + 0.6) &&
    slab(from.y, to.y - from.y, o.h + 0.4)
  )
}

// Whether a shot begins where the one before it ended.
const near = (p: V, q: V) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1.5
const runsOn = (from: Shot, to: Shot) =>
  from.about === to.about && near(from.toEye ?? from.eye, to.eye) && near(from.toLook ?? from.look, to.look)

// Room to leave in front of the usual lens.
const NEAREST = 4.2
export class Stage {
  // Seconds into the act, and how long it runs.
  t = 0
  length = 1
  leaving = false
  boss!: Actor
  props: Actor[] = []
  game!: Game
  readonly body: Body = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    tall: 1,
    wide: 1,
    shown: true,
    sunk: 0,
  }
  readonly rig: Rig = {
    roar: 0,
    land: 0,
    air: 0,
    limp: 0,
    lamp: 1,
    flash: 0,
    kick: 0,
    part: 0,
    look: 0,
    bow: 0,
    shut: 0,
    hang: 0,
    top: 0,
    fold: 0,
    heat: 0,
    crown: 0,
    sing: 0,
    grip: 0,
    over: 0,
    court: 0,
  }
  // 1 hands the camera back to the fight.
  court = 0
  // How much of the daylight is gone.
  dark = 0
  readonly eye = new Vector3()
  readonly look = new Vector3()
  // The lens of the shot on now, how far it leans and what is in focus.
  glass: Partial<Glass> = {}
  roll = 0
  readonly focus = new Vector3()
  // Which shot it is, counted over both acts, so that a cut can be told.
  shot = 0
  // How far to step back so a tall screen still holds the sides, how wide the
  // picture is for its height, and the angle it is seen at, in degrees.
  back = 1
  aspect = 16 / 9
  fov = fovOf(NORMAL)
  bugs: Bug[] = []
  // Where each shot of this act is taken from. Chosen once, so a cover that
  // breaks can't move the camera.
  private stands: Stand[] = []
  // And the longest lens it has room for.
  private room: number[] = []

  // A new act. Forget the last one.
  begin() {
    this.stands.length = this.room.length = 0
  }

  open(game: Game, boss: Actor, props: Actor[], t: number, length: number, leaving: boolean) {
    this.game = game
    this.boss = boss
    this.props = props
    this.t = t
    this.length = length
    this.leaving = leaving
    this.court = this.dark = this.roll = 0
    this.bugs.length = 0
    this.rest(boss, this.body)
    // It may have been struck in the air, or under the floor. Bring it to the
    // court first. The Maker never stands on it.
    if (leaving && boss.kind !== 'maker') this.body.y = mix(boss.y, ground(game, boss), ramp(t, 0, 0.18) ** 2)
    const { rig } = this
    rig.grabs = rig.legs = rig.load = undefined
    for (const key in rig)
      if (key !== 'grabs' && key !== 'legs' && key !== 'load')
        rig[key as Exclude<keyof Rig, 'grabs' | 'legs' | 'load'>] = 0
    rig.lamp = 1
    this.eye.set(boss.x, 6, boss.z + 12)
    this.look.set(boss.x, 3, boss.z)
  }
  // Back to where the match has it.
  rest(a: Actor, at: Body) {
    at.x = a.x
    at.y = a.y
    at.z = a.z
    at.yaw = Math.atan2(a.dx, a.dz)
    at.pitch = at.roll = 0
    at.tall = at.wide = 1
    at.shown = true
    at.sunk = 0
  }
  // A point given in metres right of, above and in front of the boss. The
  // height is taken from the floor, so a body in the air can't lift the camera.
  spot([across, height, ahead]: V, out: Vector3, side = 1, about?: Point) {
    const right = across * side
    const { x, z } = about ?? this.boss
    const yaw = about ? 0 : Math.atan2(this.boss.dx, this.boss.dz)
    const s = Math.sin(yaw),
      c = Math.cos(yaw)
    return out.set(x + right * c + ahead * s, height, z - right * s + ahead * c)
  }
  // The length of the lens this far into a shot. On a tall screen the camera
  // stands far enough back as it is.
  private long({ lens, toLens }: Shot, k: number) {
    if (!shown(lenses)) return NORMAL
    const from = trial.mm ?? lens?.mm ?? PORTRAIT
    const mm = mix(from, trial.mm ?? toLens ?? from, k)
    return this.back > 1 ? Math.min(NORMAL, mm) : mm
  }
  private stepBack(from: Vector3, to: Vector3, mm = NORMAL) {
    const back = this.back * (mm / NORMAL)
    if (back !== 1) from.sub(to).multiplyScalar(back).add(to)
    // Never through the floor.
    from.y = Math.max(0.9, from.y)
    return from
  }
  // Where to take shot `i` from: as planned, or else wherever nothing is in the
  // way. It stays on the side of the shot before if it can.
  private stand(shots: readonly Shot[], i: number): Stand {
    if (this.stands[i]) return this.stands[i]
    const before = i ? this.stand(shots, i - 1) : STANDS[0]
    const all = layout(this.game).blocks
    const solid: Solid[] = all.filter(
      (o) => o.kind !== 'floor' && !broken(this.game, o) && activeIn(this.game, all, o),
    )
    // The party may be in the picture, but not in front of the boss.
    const party: Solid[] = this.game.actors
      .filter((p) => p.kind === 'player' && p.hp > 0)
      .map((p) => ({ x: p.x, z: p.z, w: 0.3, d: 0.3, h: 2.2, yaw: 0 }))
    solid.push(...party)
    const shot = shots[i]
    const hidden = ([side, up]: Stand) => {
      let sum = 0
      for (const k of [0, 0.5, 1]) {
        this.spot(shot.eye, eye, side, shot.about).lerp(
          this.spot(shot.toEye ?? shot.eye, a, side, shot.about),
          k,
        )
        this.spot(shot.look, look, side, shot.about).lerp(
          this.spot(shot.toLook ?? shot.look, a, side, shot.about),
          k,
        )
        // With the usual lens. A longer one then has to fit in, and not the other
        // way round.
        this.stepBack(eye, look, Math.min(NORMAL, this.long(shot, k))).y += up
        a.set(eye.z - look.z, 0, look.x - eye.x).normalize()
        for (const [across, over, worth] of PARTS) {
          b.copy(look).addScaledVector(a, across)
          b.y = Math.max(0.6, b.y + over)
          if (solid.some((o) => blocks(o, eye, b))) sum += worth
        }
      }
      return sum
    }
    let best = before,
      least = hidden(before)
    for (const other of STANDS) {
      if (!least) break
      const sum = hidden(other)
      if (sum < least) {
        best = other
        least = sum
      }
    }
    this.room[i] = this.longest(shot, best, solid, party)
    return (this.stands[i] = best)
  }
  // A long lens steps back, so more of what stands in front comes into the picture.
  // Step back only as far as that is neither one of the party nor a wall.
  private longest(shot: Shot, [side, up]: Stand, solid: readonly Solid[], party: readonly Solid[]) {
    const most = Math.max(this.long(shot, 0), this.long(shot, 1))
    // Whether it is in the way at this length.
    const inFront = (o: Solid, mm: number, k: number) => {
      const crew = party.includes(o)
      this.spot(shot.eye, eye, side, shot.about)
      if (shot.toEye) eye.lerp(this.spot(shot.toEye, a, side, shot.about), k)
      this.spot(shot.look, look, side, shot.about)
      if (shot.toLook) look.lerp(this.spot(shot.toLook, a, side, shot.about), k)
      this.stepBack(eye, look, mm).y += up
      const far = eye.distanceTo(look)
      const tall = (Math.tan((this.fov * Math.PI) / 360) * NORMAL) / mm
      const wide = tall * this.aspect
      const added = far * (1 - NORMAL / mm) + 0.3
      if (crew)
        return (
          Math.hypot(o.x - eye.x, o.z - eye.z) > NEAREST + added &&
          framed(o, eye, look, 0.8 * far, tall, 0.9 * wide)
        )
      // Cover at the sides makes a frame, unless the lens is right up against it. A
      // wall never does.
      const share = o.kind === 'wall' ? 0.9 : 0.45
      return (
        blocks(o, eye, look) ||
        framed(o, eye, look, 0.6 * far, tall, share * wide) ||
        framed(o, eye, look, added, tall, 0.9 * wide)
      )
    }
    for (const share of [1, 0.66, 0.33]) {
      const mm = NORMAL + (most - NORMAL) * share
      if (mm <= NORMAL) break
      const crowded = [0, 0.5, 1].some((k) => {
        const long = Math.min(mm, this.long(shot, k))
        return long > NORMAL && solid.some((o) => inFront(o, long, k) && !inFront(o, NORMAL, k))
      })
      if (!crowded) return mm
    }
    return NORMAL
  }
  // Anybody nearer to the camera than this is left out of the picture. A longer
  // lens stands further off, so there it is more.
  get nearest() {
    return NEAREST + this.further
  }
  // How much further back the camera stands than it would with the usual lens.
  get further() {
    const { mm = NORMAL } = this.glass
    return Math.max(0, this.eye.distanceTo(this.look) * (1 - NORMAL / mm))
  }
  // The longest lens for shot `i`. Shots that run on from each other share one, or
  // the picture would jump where they meet.
  private lensFor(shots: readonly Shot[], i: number) {
    let [first, last] = [i, i]
    while (first > 0 && runsOn(shots[first - 1], shots[first])) first--
    while (last < shots.length - 1 && runsOn(shots[last], shots[last + 1])) last++
    let mm = Infinity
    for (let j = first; j <= last; j++) {
      this.stand(shots, j)
      mm = Math.min(mm, this.room[j], Math.max(this.long(shots[j], 0), this.long(shots[j], 1)))
    }
    return Math.max(NORMAL, mm)
  }
  // Cuts between shots. The last one eases into the camera of the fight over
  // `home`, and a death eases out of it first.
  film(shots: readonly Shot[], home: readonly [number, number]) {
    let i = 0
    while (i < shots.length - 1 && shots[i + 1].at <= this.t) i++
    const shot = shots[i]
    const until = shots[i + 1]?.at ?? home[1]
    const k = ramp(this.t, shot.at, until)
    // Never quite still, never a jolt at either end.
    const u = mix(k, ease(k), 0.6)
    const [side, up] = this.stand(shots, i)
    this.spot(shot.eye, this.eye, side, shot.about)
    if (shot.toEye) this.eye.lerp(this.spot(shot.toEye, a, side, shot.about), u)
    this.spot(shot.look, this.look, side, shot.about)
    if (shot.toLook) this.look.lerp(this.spot(shot.toLook, b, side, shot.about), u)
    const mm = Math.min(this.long(shot, u), this.lensFor(shots, i))
    this.stepBack(this.eye, this.look, mm).y += up
    lens.copy(this.eye)
    this.shot = i + (this.leaving ? 8 : 0)
    this.glass = { ...shot.lens, mm }
    this.roll = shown(lenses) ? mix(shot.roll ?? 0, shot.toRoll ?? shot.roll ?? 0, u) * side : 0
    if (shot.focus) {
      this.spot(shot.focus, this.focus, side, shot.about)
      if (shot.toFocus) this.focus.lerp(this.spot(shot.toFocus, a, side, shot.about), span(k, 0.35, 0.65))
    } else {
      // The middle of the boss, wherever the act has put it.
      const { x, y, z, tall } = this.body
      this.focus.set(x, y + 1.6 * tall, z)
    }
    this.court = span(this.t, ...home)
    if (this.leaving) this.court = Math.max(this.court, 1 - span(this.t, 0, 0.45))
  }
  // The shake of every cue still ringing.
  get shake() {
    let sum = 0
    for (const cue of this.cues) {
      const age = this.t - cue.at
      if (age >= 0 && age < 1.2) sum += (cue.shake ?? 0) * Math.exp(-age * 5.5)
    }
    return Math.min(1, sum)
  }
  get cues(): readonly Cue[] {
    return CUES[this.boss.kind as BossKind][this.leaving ? 'leave' : 'enter']
  }
}
