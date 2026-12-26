import {
  HalfFloatType,
  LinearFilter,
  Matrix4,
  RenderTarget,
  Vector2,
  type DepthTexture,
  type PerspectiveCamera,
  type QuadMesh,
  type Texture,
} from 'three/webgpu'
import {
  abs,
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  If,
  ivec2,
  length,
  max,
  min,
  mix,
  screenCoordinate,
  screenSize,
  select,
  smoothstep,
  sqrt,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { enlarged } from './enlarge.ts'
import { look } from './looks.ts'
import { LINE } from './cinema.ts'
import type { Shade } from './shade.ts'
import type { Vectors } from './vectors.ts'

// Anti-aliasing and enlarging from the pictures before this one. Every picture is
// drawn a part of a dot aside from the last, and the places in between fill up.

export const temporal = look('temporal', {
  title: 'Sharper edges gathered over many pictures, at any resolution (TAA and TSR)',
  on: false,
  gpu: true,
  free: true,
  // At its own size. Enlarging to it costs 1 ms more than FSR 1 does.
  ms: 3.7,
  // How many pictures it remembers.
  amount: 16,
  why: 'Clearer than FSR 1 on stone, but spells and marks on the floor lag behind themselves, and those are what a player reads',
})

// Bounce around inside one dot without ever drawing a pattern in it.
const halton = (i: number, base: number) => {
  let [f, r] = [1, 0]
  for (; i > 0; i = Math.floor(i / base)) r += (i % base) * (f /= base)
  return r
}
const BEAT = 16
export const nudge = (beat: number): [number, number] => {
  const i = (beat % BEAT) + 1
  return [halton(i, 2) - 0.5, halton(i, 3) - 0.5]
}

// Brightness apart from color. Lines are mostly brightness.
const split = (c: Shade): Shade => {
  const y = dot(c, vec3(0.25, 0.5, 0.25))
  return vec3(y, c.r.sub(c.b).mul(0.5), c.g.sub(y))
}
const joined = (c: Shade): Shade => {
  const pale = c.x.sub(c.z)
  return vec3(pale.add(c.y), c.x.add(c.z), pale.sub(c.y))
}

const target = () =>
  new RenderTarget(1, 1, {
    depthBuffer: false,
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: false,
  })
const inverse = new Matrix4()
const NEW = 3

export class Temporal {
  readonly past = [target(), target()]
  private readonly before = texture(this.past[0].texture) as unknown as Shade
  private readonly depth: Shade
  private readonly moved: Shade
  private readonly aside = uniform(new Vector2())
  private readonly back = uniform(new Matrix4())
  private readonly most = uniform(0)
  private readonly vectors: Vectors
  private beat = 0
  private fresh = true
  readonly resolve: QuadMesh

  constructor(
    quad: (node: Shade) => QuadMesh,
    from: Shade,
    size: Shade,
    depth: DepthTexture,
    vectors: Vectors,
  ) {
    this.vectors = vectors
    this.depth = texture(depth) as unknown as Shade
    this.moved = texture(vectors.target.texture) as unknown as Shade
    this.resolve = quad(this.gathered(from, size))
  }

  private gathered(from: Shade, size: Shade): Shade {
    const { aside, before, depth, moved } = this
    return Fn(() => {
      const here = screenCoordinate.xy.div(screenSize).toVar()
      // This place in the new picture, in its own dots. They were all drawn aside.
      const at = here.mul(size).toVar()
      const middle = floor(at.add(aside)).add(0.5).toVar()
      // The larger the picture is made, the fewer of the new dots speak for a place.
      const tight = screenSize.x.div(size.x).mul(screenSize.y.div(size.y)).mul(-2.3).toVar()
      const sum = vec4(0).toVar()
      const mean = vec3(0).toVar()
      const square = vec3(0).toVar()
      const near = vec3(middle, 1).toVar()
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          const p = clamp(middle.add(vec2(x, y)), 0.5, size.sub(0.5)).toVar()
          const c = split(from.load(ivec2(p)).rgb).toVar()
          const off = p.sub(aside).sub(at).toVar()
          const w = exp(dot(off, off).mul(tight)).toVar()
          sum.addAssign(vec4(c, 1).mul(w))
          mean.addAssign(c)
          square.addAssign(c.mul(c))
          // An edge moves with whichever side of it is closer.
          if (!x === !y) {
            const d = depth.load(ivec2(p)).r.toVar()
            near.assign(select(d.lessThan(near.z), vec3(p, d), near))
          }
        }
      const now = sum.rgb.div(sum.a).toVar()
      const share = min(sum.a, 1).add(0.02).toVar()
      mean.divAssign(9)
      const wide = sqrt(max(square.div(9).sub(mean.mul(mean)), 0))
        .mul(1.1)
        .add(0.004)
        .toVar()

      const spot = near.xy.sub(aside).div(size).toVar()
      const clip = vec4(spot.mul(vec2(2, -2)).add(vec2(-1, 1)), near.z, 1)
      const was = this.back.mul(clip).toVar()
      const body = moved.sample(spot).level(0).toVar()
      // The ink line round a fighter goes where the fighter goes.
      for (const [x, y] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const beside = moved
          .sample(
            spot.add(
              vec2(x, y)
                .mul(LINE)
                .mul(vec2(size.y.div(size.x), 1)),
            ),
          )
          .level(0)
          .toVar()
        body.assign(select(beside.a.greaterThan(0).and(body.a.equal(0)), beside, body))
      }
      const still = spot.sub(was.xy.div(was.w).mul(vec2(0.5, -0.5)).add(0.5))
      const moving = select(body.a.greaterThan(0), body.xy, still).toVar()
      const then = here.sub(moving).toVar()

      const old = this.remembered(before, then).toVar()
      const kept = split(old.rgb).toVar()
      // Nothing that isn't around here now can have been here a moment ago.
      const off = kept.sub(mean).div(wide).toVar()
      const far = max(abs(off.x), max(abs(off.y), abs(off.z))).toVar()
      kept.assign(mean.add(off.div(max(far, 1)).mul(wide)))
      const run = length(moving.mul(screenSize))
      const count = min(old.a, this.most.div(run.mul(1.5).add(1)))
        .div(max(far, 1))
        .toVar()
      // One picture says otherwise by more than the places between its dots could.
      const change = abs(now.x.sub(kept.x)).div(wide.x)
      count.mulAssign(smoothstep(0.7, 1.3, change).oneMinus())
      const lost = then.x
        .lessThan(0)
        .or(then.y.lessThan(0))
        .or(then.x.greaterThan(1))
        .or(then.y.greaterThan(1))
      If(lost, () => {
        count.assign(0)
      })
      // Where there is next to nothing to go by, one picture has to do. That is
      // most of a ring or a mark that slides over the stone, since the stone under
      // it hasn't moved.
      If(count.lessThan(NEW), () => {
        const dots = (p: Shade): Shade => from.load(ivec2(clamp(p, vec2(0), size.sub(1)))).rgb
        const smooth = (p: Shade): Shade => from.sample(p.div(size)).level(0).rgb
        const alone = split(enlarged(dots, smooth, at.add(aside)))
        now.assign(mix(alone, now, count.div(NEW)))
        share.assign(mix(1, share, count.div(NEW)))
      })
      const out = joined(mix(kept, now, share.div(count.add(share))))
      return vec4(clamp(out, 0, 1), count.add(share))
    })()
  }

  // Read the last picture between its dots without softening it. See Jimenez, 2016.
  private remembered(picture: Shade, at: Shade): Shade {
    return Fn(() => {
      const p = at.mul(screenSize).toVar()
      const mid = floor(p.sub(0.5)).add(0.5).toVar()
      const f = p.sub(mid).toVar()
      const g = f.mul(f).toVar()
      const h = g.mul(f).toVar()
      const w0 = h.mul(-0.5).add(g).sub(f.mul(0.5)).toVar()
      const w3 = h.sub(g).mul(0.5).toVar()
      const w2 = h.mul(-1.5).add(g.mul(2)).add(f.mul(0.5)).toVar()
      const w1 = float(1).sub(w0).sub(w2).sub(w3).toVar()
      const inner = w1.add(w2).toVar()
      const one = mid.sub(1).div(screenSize).toVar()
      const two = mid.add(w2.div(inner)).div(screenSize).toVar()
      const three = mid.add(2).div(screenSize).toVar()
      const tap = (x: Shade, y: Shade): Shade => picture.sample(vec2(x, y)).level(0)
      const middle = tap(two.x, two.y).toVar()
      const sum = middle.mul(inner.x.mul(inner.y)).toVar()
      const total = inner.x.mul(inner.y).toVar()
      const add = (x: Shade, y: Shade, w: Shade) => {
        sum.addAssign(tap(x, y).mul(w))
        total.addAssign(w)
      }
      add(two.x, one.y, inner.x.mul(w0.y))
      add(two.x, three.y, inner.x.mul(w3.y))
      add(one.x, two.y, w0.x.mul(inner.y))
      add(three.x, two.y, w3.x.mul(inner.y))
      return vec4(clamp(sum.rgb.div(total), 0, 1), middle.a)
    })()
  }

  // Draw the next picture a part of a dot aside. Returns what puts it back.
  lean(camera: PerspectiveCamera, width: number, height: number) {
    const [x, y] = nudge(this.beat++)
    this.aside.value.set(x, y)
    const { elements: e } = camera.projectionMatrix
    const [across, down] = [(2 * x) / width, (2 * y) / height]
    e[8] -= across
    e[9] += down
    return () => {
      e[8] += across
      e[9] -= down
    }
  }

  // The picture so far, `width` dots wide.
  gather(
    step: (sheet: QuadMesh, from: Texture, to: RenderTarget) => Texture,
    from: Texture,
    depth: DepthTexture,
    width: number,
    height: number,
  ) {
    const { past, vectors } = this
    if (past[0].width !== width || past[0].height !== height) {
      for (const t of past) t.setSize(width, height)
      this.fresh = true
    }
    this.see(depth)
    this.before.value = past[0].texture
    this.most.value = this.fresh ? 0 : (temporal.amount ?? 16)
    this.fresh = false
    this.back.value.copy(vectors.before.value).multiply(inverse.copy(vectors.now.value).invert())
    past.reverse()
    return step(this.resolve, from, past[0])
  }
  see(depth: DepthTexture) {
    this.depth.value = depth
  }
  // Forget what came before, as when the camera cuts.
  forget() {
    this.fresh = true
  }
  rest() {
    for (const t of this.past) t.setSize(1, 1)
    this.fresh = true
  }
}
