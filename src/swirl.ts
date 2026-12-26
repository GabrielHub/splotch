import {
  DataTexture,
  HalfFloatType,
  LinearFilter,
  RedFormat,
  StorageTexture,
  Vector4,
  type ComputeNode,
  type WebGPURenderer,
  type NodeBuilder,
} from 'three/webgpu'
import {
  clamp,
  dot,
  exp,
  Fn,
  If,
  instanceIndex,
  int,
  ivec2,
  length,
  Loop,
  max,
  min,
  mix,
  renderGroup,
  select,
  smoothstep,
  texture,
  textureStore,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { halftone } from './inkShaders.ts'
import { look, shown } from './looks.ts'
import { broken, type Game } from './model.ts'
import { computes } from './raySheet.ts'
import type { Shade } from './shade.ts'
import { FIELD } from './sunlight.ts'
import { canTrace } from './rays.ts'
import { layout } from './terrain.ts'

// The air just over the stone, worked out as a flat fluid. Spells and bodies
// shove it, walls turn it aside, and the loose ink a spell drops is carried
// round in it until it dries. Nothing in the match reads any of this.
export const inkSwirl = look('inkSwirl', {
  title: 'Loose ink that swirls behind a spell, a fluid simulation',
  on: true,
  gpu: true,
  ms: 0.2,
})

// Cells across the court for the wind and for the ink it carries.
const WIND = 256
const INK = 512
const STEP = 1 / 60
const MAX_STEPS = 2
// More rounds keep less of the wind from piling up against itself.
const ROUNDS = 5
const PUSHES = 32
// The air is still this long after the last push.
const SETTLED = 4

const sheet = (n: number) => {
  const map = new StorageTexture(n, n)
  map.type = HalfFloatType
  map.minFilter = map.magFilter = LinearFilter
  map.generateMipmaps = false
  return map
}
const at = (n: number): Shade => ivec2(int(instanceIndex).mod(n), int(instanceIndex).div(n)).toVar()
// The place of a cell on the court, in metres.
const spot = (cell: Shade, n: number): Shade => vec2(cell).add(0.5).div(n).sub(0.5).mul(FIELD).toVar()
const across = (p: Shade): Shade => p.div(FIELD).add(0.5)

export class Swirl {
  private readonly wind = sheet(WIND)
  private readonly gusty = sheet(WIND)
  private readonly press = [sheet(WIND), sheet(WIND)]
  private readonly dye = sheet(INK)
  private readonly carried = sheet(INK)
  private readonly walls = new DataTexture(new Uint8Array(WIND * WIND), WIND, WIND, RedFormat)
  // A push: where, how wide and how hard. Then the wind it leaves, how much ink
  // and whether it blows outward. Then the color of the ink.
  private readonly pushes = [0, 1, 2].map(() => Array.from({ length: PUSHES }, () => new Vector4()))
  private readonly count = uniform(0, 'int')
  // 0 for one step, to begin with clear air.
  private readonly kept = uniform(1)
  private readonly steps: ComputeNode[]
  private owed = 0
  private still = Infinity
  private standing = ''
  // What everything else reads. The wind is in metres a second.
  readonly air = texture(this.wind) as Shade
  readonly ink = texture(this.dye) as Shade
  // 1 while any of it may show, so that a quiet court asks for nothing.
  readonly awake = uniform(0).setGroup(renderGroup) as Shade

  constructor() {
    this.walls.minFilter = this.walls.magFilter = LinearFilter
    this.walls.needsUpdate = true
    this.steps = this.plan()
  }

  private plan(): ComputeNode[] {
    const { count, kept } = this
    const lists = this.pushes.map((list): Shade => uniformArray(list, 'vec4') as Shade)
    const read = (map: StorageTexture | DataTexture): Shade => texture(map) as Shade
    const [wind, gusty, dye, carried, walls] = [
      this.wind,
      this.gusty,
      this.dye,
      this.carried,
      this.walls,
    ].map(read)
    const [front, back] = this.press.map(read)
    const over = (n: number, body: () => void) => Fn(body)().compute(n * n) as unknown as ComputeNode
    const cellsBeside = (c: Shade) =>
      [ivec2(-1, 0), ivec2(1, 0), ivec2(0, -1), ivec2(0, 1)].map((d): Shade =>
        clamp(c.add(d), 0, WIND - 1).toVar(),
      )
    // Every push that touches a point, each with how strongly it does.
    const pushed = (p: Shade, touch: (near: Shade, i: Shade, away: Shade) => void) =>
      Loop({ start: int(0), end: count, type: 'int' }, ({ i }: { i: Shade }) => {
        const push = lists[0].element(i).toVar()
        const away = p.sub(push.xy).toVar()
        const q = dot(away, away).div(push.z.mul(push.z)).toVar()
        If(q.lessThan(6), () => touch(exp(q.mul(-1.4)).toVar(), i, away))
      })

    // Carry the wind along by itself, curl it where it already turns, and add
    // what shoved it since.
    const blow = over(WIND, () => {
      const c = at(WIND)
      const p = spot(c, WIND)
      const here = wind.load(c).xy
      const v = wind
        .sample(across(p.sub(here.mul(STEP))))
        .level(0)
        .xy.mul(0.985)
        .mul(kept)
        .toVar()
      const curls = cellsBeside(c).map((s): Shade => back.load(s).z.toVar())
      const own = back.load(c).z
      const rise = vec2(curls[1].abs().sub(curls[0].abs()), curls[3].abs().sub(curls[2].abs())).toVar()
      const toward = rise.div(length(rise).add(0.02))
      v.addAssign(vec2(toward.y, toward.x.negate()).mul(own).mul(0.16))
      pushed(p, (near, i, away) => {
        const push = lists[0].element(i)
        const gust = lists[1].element(i).toVar()
        const out = away.div(max(0.15, length(away))).mul(gust.w)
        v.assign(mix(v, gust.xy.add(out), min(1, near.mul(push.w))))
      })
      const open = walls.load(c).r.lessThan(0.5)
      textureStore(this.gusty, c, vec4(select(open, clamp(v, -30, 30), vec2(0)), 0, 1))
    })
    // How much of the wind runs together at each cell, and how it turns there.
    const gather = over(WIND, () => {
      const c = at(WIND)
      const [l, r, d, u] = cellsBeside(c).map((s): Shade => gusty.load(s).xy.toVar())
      const spread = r.x.sub(l.x).add(u.y).sub(d.y).mul(0.5)
      const curl = r.y.sub(l.y).sub(u.x).add(d.x).mul(0.5)
      textureStore(this.press[0], c, vec4(back.load(c).x.mul(0.7).mul(kept), spread, curl, 1))
    })
    const even = [front, back].map((from, k) =>
      over(WIND, () => {
        const c = at(WIND)
        const own = from.load(c).toVar()
        // A wall holds the pressure of the air beside it.
        const sum = cellsBeside(c)
          .map((s): Shade => select(walls.load(s).r.lessThan(0.5), from.load(s).x, own.x))
          .reduce((a, b) => a.add(b))
        textureStore(this.press[1 - k], c, vec4(sum.sub(own.y).mul(0.25), own.yz, 1))
      }),
    )
    // Let it flow from high to low, which leaves only wind that turns.
    const settle = over(WIND, () => {
      const c = at(WIND)
      const [l, r, d, u] = cellsBeside(c).map((s): Shade => front.load(s).x.toVar())
      const v = gusty.load(c).xy.sub(vec2(r.sub(l), u.sub(d)).mul(0.5))
      const open = walls.load(c).r.lessThan(0.5)
      textureStore(this.wind, c, vec4(select(open, v, vec2(0)), 0, 1))
    })
    // The ink goes with it, and more of it lands.
    const drift = over(INK, () => {
      const c = at(INK)
      const p = spot(c, INK)
      const v = wind.sample(across(p)).level(0).xy
      const ink = dye
        .sample(across(p.sub(v.mul(STEP))))
        .level(0)
        .mul(kept)
        .toVar()
      pushed(p, (near, i) => {
        const amount = near.mul(lists[1].element(i).z).toVar()
        const add = min(amount, max(0, ink.a.oneMinus()))
        ink.addAssign(vec4(lists[2].element(i).rgb, 1).mul(add))
      })
      textureStore(this.carried, c, ink)
    })
    // It dries from the thin edge inward. Thin ink fades a little faster and thick
    // ink a little slower, which keeps threads from smearing as they are carried.
    // Each cell goes by its own ink alone. Going by its neighbors would feed every
    // speckle until the stone is covered in them.
    const dry = over(INK, () => {
      const c = at(INK)
      const ink = carried.load(c).toVar()
      const lean = ink.a.mul(ink.a.sub(0.25)).mul(ink.a.oneMinus()).mul(0.045)
      const left = clamp(ink.a.add(lean).mul(0.988).sub(0.0016), 0, 1).toVar()
      textureStore(this.dye, c, vec4(ink.rgb.mul(min(1, left.div(max(ink.a, 0.0001)))), left))
    })
    return [blow, gather, ...Array.from({ length: ROUNDS }, () => even).flat(), settle, drift, dry]
  }

  // Shove the air at a point. `strength` is how much of the wind there gives
  // way, `out` blows away from the middle and `ink` is how much of it is left.
  push(
    x: number,
    z: number,
    r: number,
    vx: number,
    vz: number,
    { strength = 0.5, out = 0, ink = 0, color = NONE }: Shove = {},
  ) {
    const i = this.count.value as number
    if (i >= PUSHES || !shown(inkSwirl)) return
    this.pushes[0][i].set(x, z, r, strength)
    this.pushes[1][i].set(vx, vz, ink, out)
    this.pushes[2][i].set(color.r, color.g, color.b, 0)
    this.count.value = i + 1
    this.still = 0
  }

  // Whether this frame moves the air. Whatever keeps pushing asks first, or a
  // fast screen would see more ink than a slow one, and a held blow a blot.
  due(dt: number) {
    return dt > 0 && this.owed + dt >= STEP
  }

  // Whether anything moves that is worth drawing.
  get stirring() {
    return shown(inkSwirl) && this.still < SETTLED
  }

  // Mark the cells that a wall stands on, whenever one falls or the floor changes.
  private wall(game: Game) {
    const { covers } = layout(game)
    const up = covers.filter((b) => !broken(game, b))
    const key =
      game.layout +
      ':' +
      up.map((b) => b.id + '@' + (b.hx ?? b.x).toFixed(1) + ',' + (b.hz ?? b.z).toFixed(1)).join()
    if (key === this.standing) return
    this.standing = key
    const data = this.walls.image.data as Uint8Array
    data.fill(0)
    const cell = FIELD / WIND
    for (const b of up) {
      // The map is kept for the closed floor, like every other.
      const [x, z] = [b.hx ?? b.x, b.hz ?? b.z]
      const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)]
      const far = Math.hypot(b.w, b.d) / 2
      const from = (v: number) => Math.max(0, Math.floor((v - far + FIELD / 2) / cell))
      const to = (v: number) => Math.min(WIND - 1, Math.ceil((v + far + FIELD / 2) / cell))
      for (let j = from(z); j <= to(z); j++)
        for (let i = from(x); i <= to(x); i++) {
          const dx = (i + 0.5) * cell - FIELD / 2 - x,
            dz = (j + 0.5) * cell - FIELD / 2 - z
          if (Math.abs(dx * c - dz * s) < b.w / 2 && Math.abs(dx * s + dz * c) < b.d / 2)
            data[j * WIND + i] = 255
        }
    }
    this.walls.needsUpdate = true
  }

  update(renderer: WebGPURenderer, dt: number, game: Game) {
    this.still += dt
    this.awake.value = Number(this.stirring)
    if (!this.stirring) {
      // Whatever still lies on the sheet is not to come back with the next push.
      this.count.value = this.kept.value = 0
      this.owed = Math.min(this.owed + dt, STEP)
      return
    }
    this.wall(game)
    this.owed = Math.min(this.owed + dt, MAX_STEPS * STEP)
    while (this.owed >= STEP) {
      this.owed -= STEP
      renderer.compute(this.steps)
      this.count.value = 0
      this.kept.value = 1
    }
  }
  reset() {
    this.kept.value = this.count.value = 0
    this.still = Infinity
  }

  // Run it once before the first fight, so that nothing is built during one.
  warm(renderer: WebGPURenderer, game: Game) {
    if (!canTrace(renderer)) return
    this.wall(game)
    renderer.compute(this.steps)
    this.reset()
  }
}
type Ink = { r: number; g: number; b: number }
type Shove = { strength?: number; out?: number; ink?: number; color?: Ink }
const NONE: Ink = { r: 0, g: 0, b: 0 }

export const swirl = new Swirl()

// Loose ink over the stone, as a flat wash with a darker line where it ends.
export const swirled = Fn(([stone, p]: [Shade, Shade], builder: NodeBuilder) => {
  if (!computes(builder)) return stone
  const out = vec3(stone).toVar()
  If(swirl.awake.greaterThan(0), () => {
    const ink = swirl.ink.sample(across(p)).level(0).toVar()
    If(ink.a.greaterThan(0.02), () => {
      const dye = ink.rgb.div(max(ink.a, 0.004)).toVar()
      const dots = halftone(p.mul(4.2)).toVar()
      const over = (edge: number, dotted: number) =>
        smoothstep(edge - 0.012, edge + 0.012, ink.a.add(dots.mul(dotted))).toVar()
      const wash = over(0.1, 0.012)
      const deep = over(0.34, 0.07)
      const line = smoothstep(0, 0.03, ink.a.sub(0.12).abs()).oneMinus()
      const stain = mix(vec3(1), dye, wash.mul(0.34).add(deep.mul(0.3)))
      out.mulAssign(mix(stain, stain.mul(dye).mul(0.55), line.mul(0.5)))
    })
  })
  return out
})
