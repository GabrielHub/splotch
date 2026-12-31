import {
  DataTexture,
  LinearFilter,
  RedFormat,
  StorageTexture,
  Vector4,
  type ComputeNode,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  Break,
  cameraPosition,
  dot,
  float,
  Fn,
  If,
  instanceIndex,
  int,
  ivec2,
  Loop,
  max,
  min,
  normalize,
  select,
  smoothstep,
  sqrt,
  step,
  texture,
  textureStore,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look, shown } from './looks.ts'
import { broken, type Block, type Game } from './model.ts'
import { canTrace } from './rays.ts'
import type { Shade } from './shade.ts'
import { FIELD } from './sunlight.ts'
import { active, layout } from './terrain.ts'

// How high whatever stands on the court reaches, seen from above. Smoke asks it
// how near a wall is behind it, and thins out there instead of ending in a
// straight cut. The picture's own depth would answer that too, but
// a copy in the middle of a frame costs 2.5 ms at 4K.
export const softSmoke = look('softSmoke', {
  title: 'Smoke that thins out where it meets a wall, without a hard cut at a fighter',
  on: true,
  ms: 0.1,
})

const CELLS = 256
const CELL = FIELD / CELLS
// The tallest thing it can hold, in metres.
const TOP = 6
// How far off smoke begins to thin.
const NEAR = 0.55

// The most fighters it can hold.
const MOST = 32

class Bulk {
  // The walls are drawn here, and sent only when one falls. Sending a map each
  // frame costs 3.5 ms, so the card adds the fighters to one of its own. Without
  // WebGPU smoke meets the walls alone.
  private readonly bytes = new Uint8Array(CELLS * CELLS)
  private readonly map = new DataTexture(this.bytes, CELLS, CELLS, RedFormat)
  private readonly crowd = new StorageTexture(CELLS, CELLS)
  private readonly walls = texture(this.map) as Shade
  private readonly fighters = texture(this.crowd) as Shade
  // Where each stands in xy, how wide in z and how high in w.
  private readonly bodies = Array.from({ length: MOST }, () => new Vector4())
  private readonly count = uniform(0, 'int')
  private readonly stand: ComputeNode
  // 1 while the map is kept up to date.
  private readonly live = uniform(0) as Shade
  private standing = ''

  constructor() {
    for (const map of [this.map, this.crowd]) {
      map.minFilter = map.magFilter = LinearFilter
      map.generateMipmaps = false
    }
    this.map.needsUpdate = true
    const list = uniformArray(this.bodies, 'vec4') as Shade
    this.stand = Fn(() => {
      const i = int(instanceIndex).toVar()
      const cell = ivec2(i.mod(CELLS), i.div(CELLS)).toVar()
      const p = vec2(cell).add(0.5).div(CELLS).sub(0.5).mul(FIELD).toVar()
      const high = float(0).toVar()
      Loop({ start: int(0), end: this.count, type: 'int' }, ({ i }: { i: Shade }) => {
        const body = list.element(i).toVar()
        const off = p.sub(body.xy).div(body.z).toVar()
        high.assign(max(high, body.w.mul(sqrt(max(0, dot(off, off).oneMinus())))))
      })
      textureStore(this.crowd, cell, vec4(high.div(TOP)))
    })().compute(CELLS * CELLS) as unknown as ComputeNode
  }

  // How much of a cover is cut away to show who is behind it, from 0 to 1. The
  // arena keeps this.
  cutaway?: ReadonlyMap<Block, number>
  // The height it is drawn at. In steps, so that the map isn't sent for every one
  // of the frames it takes to go down.
  private high(b: Block) {
    const cut = Math.round((this.cutaway?.get(b) ?? 0) * 6) / 6
    const rise = b.rise ?? 0
    return rise + (b.h - rise) * (1 - cut * (b.holds || b.blank || b.lamp ? 0.6 : 1))
  }
  // Lay a wall on the map.
  private wall(b: Block) {
    const { x, z, w, d, yaw } = b
    const h = this.high(b)
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
    const far = Math.hypot(w, d) / 2
    const first = (v: number) => Math.max(0, Math.floor((v - far) / CELL + CELLS / 2))
    const last = (v: number) => Math.min(CELLS - 1, Math.ceil((v + far) / CELL + CELLS / 2))
    for (let j = first(z); j <= last(z); j++)
      for (let i = first(x); i <= last(x); i++) {
        const dx = (i + 0.5 - CELLS / 2) * CELL - x,
          dz = (j + 0.5 - CELLS / 2) * CELL - z
        if (Math.abs(dx * c - dz * s) < w / 2 && Math.abs(dx * s + dz * c) < d / 2)
          this.bytes[j * CELLS + i] = Math.min(255, (h / TOP) * 255)
      }
  }

  // Call it on a frame that draws smoke.
  update(game: Game) {
    this.live.value = Number(shown(softSmoke))
    if (!shown(softSmoke)) return
    const up = layout(game).covers.filter((b) => active(game, b) && !broken(game, b))
    const at = (b: Block) => `${b.id}@${b.x.toFixed(1)},${b.z.toFixed(1)},${this.high(b).toFixed(1)}`
    const key = game.layout + up.map(at).join()
    if (key !== this.standing) {
      this.standing = key
      this.bytes.fill(0)
      up.forEach((b) => this.wall(b))
      this.map.needsUpdate = true
    }
    let n = 0
    for (const a of game.actors) {
      if (a.hp <= 0 || n >= MOST) continue
      this.bodies[n++].set(a.x, a.z, 0.62 * a.scale, a.y + 2.1 * a.scale)
    }
    this.count.value = n
  }
  // Before the picture is drawn.
  render(renderer: WebGPURenderer) {
    if (this.live.value && canTrace(renderer)) renderer.compute(this.stand)
  }
  warm(renderer: WebGPURenderer) {
    if (canTrace(renderer)) renderer.compute(this.stand)
  }
  rest() {
    this.live.value = 0
  }

  // How far a point is under the top of whatever stands there. Above 0 is inside.
  private readonly under = (map: Shade, p: Shade): Shade =>
    map.sample(p.xz.div(FIELD).add(0.5)).level(0).r.mul(TOP).sub(p.y)
  // The same for a ball of smoke or flame, which may reach a little way through
  // the floor. The floor is not a wall.
  private readonly within = (p: Shade): Shade => {
    const high = this.walls.sample(p.xz.div(FIELD).add(0.5)).level(0).r.toVar()
    return select(high.greaterThan(0.02), high.mul(TOP).sub(p.y), -1) as Shade
  }

  // For a flat puff: 1 in the open, 0 where it touches a wall behind it. A
  // fighter only takes the hard edge off where the puff cuts through. Smoke is
  // cover, so it may never thin out in front of one.
  readonly clear = Fn(([p]: [Shade]) => {
    const open = float(1).toVar()
    If(this.live.greaterThan(0), () => {
      const away = normalize(p.sub(cameraPosition)).toVar()
      for (const share of [0, 0.35, 0.7, 1]) {
        const met = smoothstep(-0.12, 0.12, this.under(this.walls, p.add(away.mul(share * NEAR))))
        open.assign(min(open, max(share, met.oneMinus())))
      }
      open.mulAssign(smoothstep(-0.02, 0.16, this.under(this.fighters, p)).oneMinus())
    })
    return open
  })
  // Whether a wall stands inside a ball of smoke at all. Most have nothing in
  // them, so ask that once for the whole ball.
  readonly holds = Fn(([center, size]: [Shade, Shade]) => {
    const deep = float(-1).toVar()
    If(this.live.greaterThan(0), () => {
      for (const [x, z] of [
        [0, 0],
        [0.7, 0],
        [-0.7, 0],
        [0, 0.7],
        [0, -0.7],
        [0.5, 0.5],
        [-0.5, 0.5],
        [0.5, -0.5],
        [-0.5, -0.5],
      ])
        deep.assign(max(deep, this.within(center.add(size.mul(vec3(x, -0.6, z))))))
    })
    return step(0, deep)
  })
  // How far a ray gets through such a ball before it meets something, as a share
  // of its way from one side to the other.
  readonly reach = Fn(([from, way]: [Shade, Shade]) => {
    const far = float(2).toVar()
    const steps = 7
    Loop(steps, ({ i }: { i: Shade }) => {
      const t = float(i).add(0.5).div(steps).toVar()
      If(this.within(from.add(way.mul(t))).greaterThan(0), () => {
        far.assign(t.sub(0.5 / steps))
        Break()
      })
    })
    return far
  })
}
export const bulk = new Bulk()
