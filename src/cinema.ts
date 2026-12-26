import {
  HalfFloatType,
  Matrix4,
  RenderTarget,
  Texture,
  Vector2,
  Vector4,
  type DepthTexture,
  type PerspectiveCamera,
  type QuadMesh,
} from 'three/webgpu'
import {
  abs,
  ceil,
  clamp,
  dot,
  exp2,
  float,
  Fn,
  fract,
  If,
  int,
  ivec2,
  length,
  Loop,
  max,
  min,
  mix,
  screenCoordinate,
  select,
  sign,
  smoothstep,
  sqrt,
  texture,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { shown } from './looks.ts'
import { bokeh, over, shutter, spread, type Lens } from './optics.ts'
import type { Shade } from './shade.ts'
import type { Vectors } from './vectors.ts'

// What a lens does to the picture of a shot: blur what is out of focus, and what
// moved while the shutter was open. Both keep the edges of a print. A point out
// of focus is a flat plate with six sides, and a body in motion keeps the edge
// it leads with and drags the rest behind it.

// How far apart the dots are that both work on, in dots of the picture.
const HALF = 2
// The side of a tile, which knows the most that anything in or beside it does.
const TILE = 16
// The most either may spread, as shares of the picture's height.
const WIDE = 0.016
const LONG = 0.05
const RINGS = 4
// The most dots a streak is made from. Fewer would step over the ink line round
// a fighter and leave a fence of them.
const STEPS = 25
// The ink line round a fighter is drawn outside it and has no depth of its own.
export const LINE = 0.0036

// The points of a honeycomb, ring by ring, each with the ring it is on. The
// iris is turned as far as the halftone is.
const comb: Vector4[] = []
for (let ring = 1; ring <= RINGS; ring++)
  for (let side = 0; side < 6; side++)
    for (let k = 0; k < ring; k++) {
      const [a, b] = [side, side + 1].map((n) => (n * Math.PI) / 3 + 0.4)
      const t = k / ring
      const share = ring / RINGS
      comb.push(
        new Vector4(
          share * (Math.cos(a) * (1 - t) + Math.cos(b) * t),
          share * (Math.sin(a) * (1 - t) + Math.sin(b) * t),
          share,
        ),
      )
    }

const target = () =>
  new RenderTarget(1, 1, { depthBuffer: false, type: HalfFloatType, generateMipmaps: false })
type Step = (sheet: QuadMesh, from: Texture, to: RenderTarget) => Texture
const inverse = new Matrix4()

export class Cinema {
  private readonly vectors: Vectors
  private readonly made = {
    aimed: target(),
    widest: target(),
    plates: target(),
    filled: target(),
    flow: target(),
    rush: target(),
  }
  private readonly depth: Shade
  // Turns the depth of a dot into metres from the camera.
  private readonly metres = uniform(new Vector2())
  // Dots of blur far behind the focus, metres to it, metres kept sharp, and the
  // most dots there may be.
  private readonly focus = uniform(new Vector4())
  private readonly gain = uniform(0)
  private readonly line = uniform(1)
  // From this picture to the last, for whatever stands still.
  private readonly back = uniform(new Matrix4())
  // How much of the way since then the shutter was open for, and the most dots.
  private readonly expose = uniform(new Vector2())
  private readonly steps: Record<
    'aim' | 'widest' | 'plate' | 'fill' | 'focused' | 'flow' | 'rush' | 'smear',
    QuadMesh
  >

  // `from` is the picture a step reads and `size` how many dots it has.
  constructor(
    quad: (node: Shade) => QuadMesh,
    from: Shade,
    size: Shade,
    depth: DepthTexture,
    vectors: Vectors,
  ) {
    this.vectors = vectors
    this.depth = texture(depth) as unknown as Shade
    this.steps = { ...this.focusing(quad, from, size), ...this.moving(quad, from, size) }
  }

  private away(at: Shade, size: Shade): Shade {
    const d = this.depth.load(ivec2(clamp(at, vec2(0), size.sub(1)))).r
    return this.metres.y.div(d.add(this.metres.x))
  }

  private focusing(quad: (node: Shade) => QuadMesh, from: Shade, size: Shade) {
    const { focus, line, made } = this
    // How many half dots a point is out of focus. Less than none in front.
    const off = (at: Shade): Shade => {
      const far = this.away(at, size).toVar()
      const past = far.sub(focus.y).toVar()
      return sign(past)
        .mul(min(max(abs(past).sub(focus.z), 0).div(far).mul(focus.x), focus.w))
        .div(HALF)
    }
    // The same, but as sharp as the sharpest thing an ink line may belong to.
    const held = (at: Shade): Shade =>
      Fn(() => {
        const out = off(at).toVar()
        for (const [x, y] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [0.7, 0.7],
          [-0.7, 0.7],
          [0.7, -0.7],
          [-0.7, -0.7],
        ]) {
          const near = off(at.add(vec2(x, y).mul(line))).toVar()
          out.assign(select(abs(near).lessThan(abs(out)), near, out))
        }
        return out
      })()
    const here = screenCoordinate.xy
    const seen = from.sample(here.mul(HALF).div(size)).level(0).rgb
    // Finished colors squared are close enough to light, and light is what a lens
    // spreads: a spark then stays bright when it is spread out.
    const aim = vec4(seen.mul(seen), held(here.mul(HALF).sub(0.5)))

    const aimed = texture(made.aimed.texture) as unknown as Shade
    const dots = vec2(aimed.size(int(0))).toVar()
    const widest = Fn(() => {
      const most = float(0).toVar()
      Loop(12, 12, ({ i, j }: { i: Shade; j: Shade }) => {
        const at = here.mul(TILE).add(
          vec2(i, j)
            .sub(5.5)
            .mul(TILE / 4),
        )
        most.assign(max(most, abs(aimed.sample(at.div(dots)).level(0).a)))
      })
      return vec4(most, 0, 0, 1)
    })()

    const reach = texture(made.widest.texture) as unknown as Shade
    const points = uniformArray(comb, 'vec4') as unknown as Shade
    const plate = Fn(() => {
      const wide = reach.sample(here.div(dots)).level(0).r.toVar()
      const c = aimed.sample(here.div(dots)).level(0).toVar()
      const out = vec4(c.rgb, 0).toVar()
      If(wide.greaterThan(0.6), () => {
        const far = vec4(c.rgb, 1)
          .mul(select(c.a.greaterThan(-0.5), 1, 0.001))
          .toVar()
        const near = vec4(c.rgb, 1)
          .mul(smoothstep(0.5, 1, c.a.negate()))
          .toVar()
        const cover = near.a.toVar()
        Loop(comb.length, ({ i }: { i: Shade }) => {
          const p = points.element(i).toVar()
          const s = aimed
            .sample(here.add(p.xy.mul(wide)).div(dots))
            .level(0)
            .toVar()
          const from = p.z.mul(wide).toVar()
          // A plate lies over this dot if it is wide enough to reach it.
          const over = smoothstep(-0.4, 0.2, abs(s.a).sub(from)).toVar()
          // Bright things win, as they would if the picture held real light.
          const bright = dot(s.rgb, vec3(0.3, 0.6, 0.1))
          const weight = over.mul(bright.mul(bright).mul(5).add(1)).toVar()
          far.addAssign(
            vec4(s.rgb, 1)
              .mul(weight)
              .mul(select(s.a.greaterThan(0), 1, 0)),
          )
          const front = select(s.a.lessThan(0), 1, 0).mul(over).toVar()
          near.addAssign(vec4(s.rgb, 1).mul(front))
          cover.addAssign(front.mul(min(wide.mul(wide).div(max(s.a.mul(s.a), 1)), 8)))
        })
        const lies = min(cover.div(comb.length * 0.7), 1).toVar()
        out.assign(vec4(mix(far.rgb.div(far.a), near.rgb.div(max(near.a, 0.001)), lies), lies))
      })
      return out
    })()

    // The points lie apart, so close the gaps between them.
    const plates = texture(made.plates.texture) as unknown as Shade
    const fill = Fn(() => {
      const wide = reach.sample(here.div(dots)).level(0).r
      const sum = plates.sample(here.div(dots)).level(0).toVar()
      for (let k = 0; k < 6; k++) {
        const p = comb[k].clone().multiplyScalar(0.18)
        sum.addAssign(plates.sample(here.add(vec2(p.x, p.y).mul(wide)).div(dots)).level(0))
      }
      return sum.div(7)
    })()

    const filled = texture(made.filled.texture) as unknown as Shade
    const focused = Fn(() => {
      const at = here.sub(0.5)
      const c = from.load(ivec2(at)).rgb.toVar()
      const soft = filled.sample(here.div(size)).level(0).toVar()
      const how = (off: Shade): Shade => smoothstep(0.5, 1.5, abs(off))
      // Most of a picture is all sharp or all soft for a few dots around, and the
      // half as fine answer will do. Only an edge is worth a closer look.
      const near = [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([x, y]) => how(aimed.sample(here.add(vec2(x, y).mul(HALF)).div(size)).level(0).a).toVar())
      const share = near[0].toVar()
      const [low, high] = [min, max].map((f) => f(f(near[0], near[1]), f(near[2], near[3])))
      If(high.sub(low).greaterThan(0.02), () => {
        share.assign(how(held(at)))
      })
      c.assign(mix(c, sqrt(max(soft.rgb, 0)), max(share, soft.a)))
      // Film that doesn't suit the light comes out bright or dark.
      If(this.gain.notEqual(0), () => {
        c.assign(clamp(sqrt(c.mul(c).mul(exp2(this.gain))), 0, 1))
      })
      return vec4(c, 1)
    })()
    return {
      aim: quad(aim),
      widest: quad(widest),
      plate: quad(plate),
      fill: quad(fill),
      focused: quad(focused),
    }
  }

  private moving(quad: (node: Shade) => QuadMesh, from: Shade, size: Shade) {
    const { made, line, expose, vectors } = this
    const here = screenCoordinate.xy
    const moved = texture(vectors.target.texture) as unknown as Shade
    const flow = Fn(() => {
      const half = size.div(HALF).ceil().toVar()
      const at = here.sub(0.5).toVar()
      const far = this.away(at.mul(HALF).add(0.5), size).toVar()
      const body = moved.sample(here.div(half)).level(0).toVar()
      const reach = line.div(HALF)
      for (const [x, y] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const near = moved
          .sample(here.add(vec2(x, y).mul(reach)).div(half))
          .level(0)
          .toVar()
        body.assign(select(near.a.greaterThan(0).and(body.a.equal(0)), near, body))
      }
      // Cover in front of a body doesn't move with it.
      const on = body.a.greaterThan(0).and(body.z.lessThan(far.add(0.4)))
      const p = here.div(half).toVar()
      const clip = vec4(p.mul(vec2(2, -2)).add(vec2(-1, 1)), this.depth.load(ivec2(at.mul(HALF))).r, 1)
      const was = this.back.mul(clip).toVar()
      const still = p.sub(was.xy.div(was.w).mul(vec2(0.5, -0.5)).add(0.5))
      const v = select(on, body.xy, still).mul(expose.x).mul(size).toVar()
      // In dots of the picture, and no more than the shot allows.
      v.mulAssign(min(1, expose.y.div(max(length(v), 0.001))))
      return vec4(v, select(on, body.z, far), 1)
    })()

    const flows = texture(made.flow.texture) as unknown as Shade
    const dots = vec2(flows.size(int(0))).toVar()
    const rush = Fn(() => {
      const most = vec3(0).toVar()
      Loop(12, 12, ({ i, j }: { i: Shade; j: Shade }) => {
        const at = here.mul(TILE).add(
          vec2(i, j)
            .sub(5.5)
            .mul(TILE / 4),
        )
        const v = flows.sample(at.div(dots)).level(0).xy.toVar()
        const l = dot(v, v).toVar()
        If(l.greaterThan(most.z), () => {
          most.assign(vec3(v, l))
        })
      })
      return vec4(most.xy, 0, 1)
    })()

    const rushes = texture(made.rush.texture) as unknown as Shade
    const smear = Fn(() => {
      const at = here.div(size).toVar()
      const out = from.load(ivec2(here)).toVar()
      const v = rushes.sample(at).level(0).xy.toVar()
      const far = length(v).toVar()
      If(far.greaterThan(1.5), () => {
        const own = flows.sample(at).level(0).xyz.toVar()
        const run = length(own.xy).toVar()
        const sum = vec4(out.rgb.mul(out.rgb), 1).toVar()
        const start = fract(dot(here, vec2(0.06711056, 0.00583715)).fract().mul(52.9829189))
        const steps = clamp(ceil(far.div(this.line.mul(0.55))), 6, STEPS).toVar()
        Loop({ start: int(0), end: int(steps), type: 'int' }, ({ i }: { i: Shade }) => {
          const t = float(i).add(start).div(steps).toVar()
          // Whatever is over there now was here a moment ago.
          const there = at.add(v.mul(t).div(size)).toVar()
          const s = flows.sample(there).level(0).xyz.toVar()
          const gone = t.mul(far)
          const front = smoothstep(-0.1, 0.25, own.z.sub(s.z)).toVar()
          const passed = smoothstep(-1, 1, length(s.xy).sub(gone))
          // What lies behind only shows where this dot moves too, so a body keeps
          // the edge it leads with.
          const self = smoothstep(-1, 1, run.sub(gone))
          const w = passed.mul(max(front, self)).toVar()
          const c = from.sample(there).level(0).rgb.toVar()
          sum.addAssign(vec4(c.mul(c), 1).mul(w))
        })
        out.rgb.assign(sqrt(sum.rgb.div(sum.a)))
      })
      return vec4(out.rgb, 1)
    })()
    return { flow: quad(flow), rush: quad(rush), smear: quad(smear) }
  }

  // Take the finished picture of a shot through its lens. The vectors are drawn.
  take(
    { step, out }: { step: Step; out: () => RenderTarget },
    from: Texture,
    depth: DepthTexture,
    camera: PerspectiveCamera,
    lens: Lens,
  ) {
    const { steps, made } = this
    const { width, height } = from.image as { width: number; height: number }
    const w = Math.ceil(width / HALF)
    const h = Math.ceil(height / HALF)
    const { elements: e } = camera.projectionMatrix
    this.see(depth)
    this.metres.value.set(e[10], e[14])
    this.line.value = LINE * height
    let last = from
    if (shown(bokeh) && lens.open > 0) {
      for (const t of [made.aimed, made.plates, made.filled]) t.setSize(w, h)
      made.widest.setSize(Math.ceil(w / TILE), Math.ceil(h / TILE))
      // Half of the width, since it spreads to both sides.
      const wide = (spread(lens.glass, lens.focus) * height * lens.open * (bokeh.amount ?? 1)) / 2
      this.focus.value.set(wide, lens.focus, lens.deep, WIDE * height)
      this.gain.value = over(lens.glass)
      step(steps.aim, last, made.aimed)
      step(steps.widest, last, made.widest)
      step(steps.plate, last, made.plates)
      step(steps.fill, last, made.filled)
      last = step(steps.focused, last, out())
    }
    if (shown(shutter)) {
      const { vectors } = this
      made.flow.setSize(w, h)
      made.rush.setSize(Math.ceil(w / TILE), Math.ceil(h / TILE))
      this.back.value.copy(vectors.before.value).multiply(inverse.copy(vectors.now.value).invert())
      const share = lens.passed > 0 ? Math.min(1.5, lens.glass.shutter / lens.passed) : 0
      this.expose.value.set(share * (shutter.amount ?? 1), LONG * height)
      step(steps.flow, last, made.flow)
      step(steps.rush, last, made.rush)
      last = step(steps.smear, last, out())
    }
    return last
  }

  // Give back the room they took.
  rest() {
    for (const t of Object.values(this.made)) t.setSize(1, 1)
  }

  // Every step, and what it is drawn to. The last of each kind goes to `out`.
  sudden(out: RenderTarget) {
    const { made, steps } = this
    const [soft, quick] = [shown(bokeh), shown(shutter)]
    const all: [QuadMesh, RenderTarget][] = []
    if (soft)
      all.push(
        [steps.aim, made.aimed],
        [steps.widest, made.widest],
        [steps.plate, made.plates],
        [steps.fill, made.filled],
        [steps.focused, out],
      )
    if (quick) all.push([steps.flow, made.flow], [steps.rush, made.rush], [steps.smear, out])
    return all
  }
  see(depth: DepthTexture) {
    this.depth.value = depth
  }
}
