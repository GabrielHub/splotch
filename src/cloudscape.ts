import * as T from 'three'
import {
  bool,
  Break,
  clamp,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  ivec2,
  ivec3,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  outputStruct,
  positionGeometry,
  pow,
  property,
  screenCoordinate,
  select,
  smoothstep,
  sqrt,
  texture,
  texture3D,
  textureSize,
  uint,
  uniform,
  uv,
  uvec3,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { MeshBasicNodeMaterial, type NodeMaterial } from 'three/webgpu'
import { LOW_SUN } from './clouds.ts'
import { grainOr } from './blueNoise.ts'
import { moonlit } from './sky.ts'
import { SOLID } from './layers.ts'
import { aside, compiled, lens, type Renderer } from './passes.ts'
import { Drawn, onScreen, type Shade } from './shade.ts'
import { FIELD } from './sunlight.ts'
import { carried } from './weather.ts'

// Real clouds for the court that stands in the sky. Like the water, they are
// a deliberate exception to the drawn style: a volume, marched through a ray
// at a time, lit by a low sun that shines into it and out of the other side.
//
// They are drawn small, then laid under the frame in two sheets. The far sheet
// holds everything along a ray and shows only where no solid stands. The near
// sheet holds what floats in front of a solid and shows only on solids. The
// depth buffer decides which, so every edge keeps its multisampling.
const NOISE = 64
// Texels of the map of the court's edge, over FIELD metres.
const EDGE = 100
// The edge map holds distances of up to this many metres, inside and out.
const SPREAD = 12

// A sheet that fills the picture, as far away as anything can be.
const sheetVertex = vec4(positionGeometry.xy, 1, 1)
// Where we are on it: from 0 to 1 across, and down from the top, which is how
// the maps we draw are kept.
const page: Shade = uv().flipY()

const hash3 = Fn(([p]: [Shade]) => {
  const v = uvec3(p).mul(uint(1664525)).add(uint(1013904223)).toVar()
  const stir = () => {
    v.x.addAssign(v.y.mul(v.z))
    v.y.addAssign(v.z.mul(v.x))
    v.z.addAssign(v.x.mul(v.y))
  }
  stir()
  v.assign(v.bitXor(v.shiftRight(uvec3(16))))
  stir()
  return vec3(v.bitAnd(uint(0xffff))).div(65535)
}).setLayout({ name: 'hash3', type: 'vec3', inputs: [{ name: 'p', type: 'ivec3' }] })

const cells = Fn(([p, n]: [Shade, Shade]) => {
  const q = p.mul(float(n)).toVar()
  const i = ivec3(floor(q)).toVar()
  const f = fract(q).toVar()
  const d = float(1).toVar()
  const near = (name: string) => ({ start: int(-1), end: int(1), type: 'int', condition: '<=', name })
  Loop(near('x'), near('y'), near('z'), ({ x, y, z }: Record<string, Shade>) => {
    const o = ivec3(x, y, z).toVar()
    const r = vec3(o)
      .add(hash3(i.add(o).add(n).mod(n)))
      .sub(f)
      .toVar()
    d.assign(min(d, dot(r, r)))
  })
  return sqrt(d).oneMinus()
}).setLayout({
  name: 'cells',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec3' },
    { name: 'n', type: 'int' },
  ],
})
const lumps = Fn(([p, n]: [Shade, Shade]) => {
  const q = p.mul(float(n)).toVar()
  const i = ivec3(floor(q)).toVar()
  const f = fract(q).toVar()
  const u = f
    .mul(f)
    .mul(f)
    .mul(f.mul(f.mul(6).sub(15)).add(10))
    .toVar()
  const corner = (x: number, y: number, z: number): Shade =>
    dot(
      hash3(
        i
          .add(ivec3(x, y, z))
          .add(n)
          .mod(n),
      )
        .mul(2)
        .sub(1),
      f.sub(vec3(x, y, z)),
    )
  const edge = (y: number, z: number): Shade => mix(corner(0, y, z), corner(1, y, z), u.x)
  const face = (z: number): Shade => mix(edge(0, z), edge(1, z), u.y)
  return mix(face(0), face(1), u.z).mul(0.62).add(0.5)
}).setLayout({
  name: 'lumps',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec3' },
    { name: 'n', type: 'int' },
  ],
})

// One slice of the noise. r: rounded heads folded over soft lumps. g and b:
// finer heads that eat into the edges. a: broad, slow lumps. All of it tiles.
const noiseAt = Fn(([p]: [Shade]) => {
  type Octave = [shift: number, size: number, share: number]
  const blend = (of: typeof cells, ...octaves: Octave[]): Shade =>
    octaves.map(([shift, size, share]) => of(p.add(shift), int(size)).mul(share)).reduce((a, b) => a.add(b))
  const soft = blend(lumps, [0, 4, 0.6], [0.31, 8, 0.28], [0.17, 16, 0.12])
  const heads = blend(cells, [0, 4, 0.625], [0, 8, 0.25], [0, 16, 0.125]).toVar()
  const fine = blend(cells, [0.13, 8, 0.625], [0.13, 16, 0.375])
  const finest = blend(cells, [0.41, 16, 0.6], [0.41, 28, 0.4])
  const broad = blend(lumps, [0.57, 3, 0.65], [0.7, 6, 0.35])
  return vec4(clamp(mix(heads, heads.add(soft.mul(0.7)).sub(0.25), 0.6), 0, 1), fine, finest, broad)
})

// The shape of the clouds, for whoever has the noise, the edge map and a clock.
// None of these has a layout, because they read more than their inputs.
export function cloud(noise: Shade, edge: Shade, clock: Shade, blown: Shade) {
  const at = (p: Shade): Shade => noise.sample(p).level(0)
  // Metres outside the edge of the court. Negative is on it.
  const outside = Fn(([p]: [Shade]) => {
    const inner = clamp(p, 0.5 - FIELD / 2, FIELD / 2 - 0.5).toVar()
    const d = edge.sample(inner.div(FIELD).add(0.5)).level(0).r
    return d
      .sub(0.5)
      .mul(2 * SPREAD)
      .add(length(p.sub(inner)))
  })
  // How high the cloud stands at a spot. It laps at the stone, heaps up around
  // the hall and falls away to a sea with towers far out.
  const crest = Fn(([p, edge]: [Shade, Shade]) => {
    const d = float(edge).toVar()
    const q = p.sub(blown).toVar()
    const broad = at(vec3(q.mul(0.0135), clock.mul(0.0016).add(0.21))).a.toVar()
    const lump = at(vec3(q.mul(0.047), clock.mul(0.003).add(0.63))).a.toVar()
    const far = length(p).toVar()
    // The near side stays low, where a heap would stand over a fighter.
    const side = smoothstep(3, 11, p.y).mul(-0.62).add(1).toVar()
    const rim = mix(-1.5, smoothstep(0.2, 0.8, lump).mul(2.3).sub(0.35).mul(side), smoothstep(-0.7, 1.5, d))
    const hall = mix(-7.5, side.mul(3.6), smoothstep(0.36, 0.68, broad.mul(0.55).add(lump.mul(0.45))))
    const sea = smoothstep(0.3, 0.72, broad.mul(0.6).add(lump.mul(0.4)))
      .mul(10)
      .sub(9.5)
    const h = mix(mix(rim, hall, smoothstep(2.6, 8.5, d)), sea, smoothstep(21, 34, far))
    const tower = smoothstep(0.5, 0.78, at(vec3(q.mul(0.0047).add(0.37), 0.8)).a)
    return h.add(smoothstep(48, 95, far).mul(tower).mul(lump.mul(9).add(15)))
  })
  // Below zero there is nothing here, and that much room before anything might be.
  const density = Fn(([spot, away, fine]: [Shade, Shade, Shade]) => {
    const p = vec3(spot).toVar()
    const far = float(away).toVar()
    const rho = float(0).toVar()
    const d = outside(p.xz).toVar()
    // Nothing hangs over the middle of the court.
    If(d.lessThan(-2).and(p.y.greaterThan(-0.5)), () => {
      rho.assign(d.add(1))
    }).Else(() => {
      const under = crest(p.xz, d).sub(p.y).toVar()
      // A tower keeps its shape at a distance, so its lumps grow with it.
      const big = smoothstep(40, 100, far).mul(1.6).add(1).toVar()
      If(under.lessThan(big.mul(-1.7)), () => {
        rho.assign(under.add(big.mul(1.2)))
      }).Else(() => {
        const body = clamp(under.div(big).add(1.1).div(3.6), 0, 1)
        const q = vec3(p.x.sub(blown.x), p.y.mul(1.1).sub(clock.mul(0.05)), p.z.sub(blown.y))
          .div(big)
          .toVar()
        const v = body
          .mul(1.5)
          .add(at(q.mul(0.068)).r.sub(0.74).mul(2.1))
          .toVar()
        If(v.greaterThan(0), () => {
          If(fine, () => {
            const m = at(q.mul(0.27).add(vec3(0, clock.mul(0.004), 0))).toVar()
            const eat = m.g.mul(0.55).add(m.b.mul(0.45)).oneMinus().toVar()
            // Up close the same noise again, smaller, frays the edges.
            If(far.lessThan(34), () => {
              const fray = smoothstep(20, 34, far).oneMinus().mul(0.34)
              eat.assign(mix(eat, at(q.mul(0.83).add(0.4)).g.oneMinus(), fray))
            })
            v.subAssign(eat.mul(0.92).mul(smoothstep(0.15, 1.2, v).oneMinus()))
          })
          // The court itself stays clear. Only wisps cross its edge.
          rho.assign(
            smoothstep(0, 0.55, clamp(v, 0, 1)).mul(
              smoothstep(-0.9, 0.5, d.add(max(0, p.y.negate()).mul(2))),
            ),
          )
        })
      })
    })
    return rho
  })
  return { outside, crest, density }
}
type Cloud = ReturnType<typeof cloud>

// Metres of the floor under the map of shafts.
const SPAN = 90
const SHAFT = vec3(1, 0.5, 0.2).mul(2.6)
const RIM = vec3(1, 0.56, 0.2).mul(2.1)
const SUNLIT = vec3(1, 0.62, 0.3).mul(4.2)
const DEEPLIT = vec3(1, 0.34, 0.24).mul(1.05)
const HIGHSKY = vec3(0.085, 0.12, 0.33)
const LOWSKY = vec3(0.045, 0.03, 0.13)
const HAZE = vec3(0.3, 0.16, 0.2)
const SUNHAZE = vec3(0.95, 0.42, 0.15)

// How much of the sun gets past the clouds, by the spot on the floor each ray
// would reach. It throws the shafts of light that hang in the air.
const shadeOn = (sun: Shade, { density }: Cloud) =>
  Fn(() => {
    const p = vec3(page.x.sub(0.5).mul(SPAN), 0, page.y.sub(0.5).mul(SPAN)).toVar()
    const od = float(0).toVar()
    Loop(14, ({ i }: { i: Shade }) => {
      const s = float(i).add(0.5).mul(2.1).toVar()
      od.addAssign(max(0, density(p.add(sun.mul(s)), s, bool(false))).mul(2.1))
    })
    return vec4(exp(od.mul(-0.55)))
  })()

const LOW = 5.6
const TOP = 27
const FLOOR = -15
const REACH = 170

const henyey = (c: Shade, g: number): Shade => {
  const k = c
    .mul(-2 * g)
    .add(1 + g * g)
    .toVar()
  return float(1 - g * g).div(k.mul(12.566).mul(sqrt(k)))
}
const grain = (p: Shade): Shade => fract(fract(dot(p, vec2(0.06711056, 0.00583715))).mul(52.9829189))

type March = {
  shade: Shade
  solid: Shade
  unproject: Shade
  eye: Shade
  sun: Shade
  texel: Shade
  tick: Shade
  phase: Shade
  steps: Shade
  rays: Shade
  coarse: Shade
  reach: Shade
}
function marched(u: March, { outside, crest, density }: Cloud) {
  const { solid, eye, sun, texel } = u
  const nearSheet = property('vec4', 'nearSheet')
  const where = property('vec4', 'whereabouts')
  // How far off the thing is that stands here at this depth.
  const reached = (st: Shade, depth: Shade, past: number): Shade => {
    const q = u.unproject.mul(vec4(st, depth, 1)).toVar()
    return select(depth.lessThan(1), length(q.xyz.div(q.w)).add(past), REACH).toVar()
  }
  const behindAt = (p: Shade): Shade => solid.sample(p).level(0).r
  const whole = Fn(() => {
    // Every other texel, like the squares of a chessboard. The next frame has the
    // rest. Rows are counted from the bottom.
    const cell = ivec2(onScreen).toVar()
    cell.x.assign(cell.x.mul(2).add(cell.y.add(u.phase).bitAnd(1)))
    const st = vec2(float(cell.x).add(0.5), screenCoordinate.y).mul(texel).toVar()
    const dir = normalize(u.unproject.mul(vec4(st, 1, 1)).xyz).toVar()
    // The solids behind this texel and its neighbors.
    const close = behindAt(st).toVar()
    const behind = close.toVar()
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++) {
        const step = vec2(x, y).mul(texel)
        // Reach wider for what is behind, so that no gap shows round a solid edge
        // where the small picture is stretched.
        behind.assign(max(behind, max(behindAt(st.add(step)), behindAt(st.add(step.mul(3))))))
      }
    const stop = reached(st, close, 0)
    const end = reached(st, behind, 0.5)
    const t0 = float(0).toVar()
    // Heaps near the hall stay below LOW. Only the towers beyond it pass that.
    If(dir.y.lessThan(-0.02), () => {
      const over = float(44)
        .sub(length(eye.xz))
        .div(max(0.05, length(dir.xz)))
      t0.assign(max(0, min(eye.y.negate().add(LOW).div(dir.y), over)))
    })
    const t1 = min(
      end,
      select(
        dir.y.lessThan(0),
        eye.y.negate().add(FLOOR).div(dir.y),
        eye.y.negate().add(TOP).div(max(dir.y, 1e-3)),
      ),
    ).toVar()
    const all = vec4(0, 0, 0, 1).toVar()
    const front = all.toVar()
    const passed = bool(false).toVar()
    const mass = float(0).toVar()
    const at = float(0).toVar()
    const add = (glow: Shade, pass: Shade) => all.rgb.addAssign(all.a.mul(pass.oneMinus()).mul(moonlit(glow)))
    If(t1.greaterThan(t0), () => {
      const c = dot(dir, sun).toVar()
      const jitter = fract(grainOr(cell, grain(vec2(cell))).add(u.tick.mul(0.61803))).toVar()
      const t = t0.add(jitter.mul(0.4)).toVar()
      // The light comes in a little higher than the sun hangs, so it reaches the tops.
      const to = normalize(sun.add(vec3(0, 0.2, 0))).toVar()
      // Light that has bounced around inside spreads out and goes deeper.
      const bounces = [0, 1, 2, 3].map((k) => {
        const g = 0.5 ** k
        const spread = mix(henyey(c, 0.8 * g), henyey(c, -0.25 * g), 0.4)
        const lit = mix(SUNLIT, DEEPLIT, Math.min(1, k * 0.4))
          .mul(spread)
          .mul(0.6 ** k)
        return { lit: lit.toVar(), dims: -2.3 * 0.3 ** k }
      })
      const facing = smoothstep(-0.4, 0.7, c).mul(0.65).add(0.35).toVar()
      const air = mix(HAZE, SUNHAZE, pow(max(0, c), 4)).toVar()
      const beam = SHAFT.mul(pow(max(0, c), 3).mul(2.2).add(0.55)).toVar()
      Loop({ start: int(0), end: u.steps, type: 'int', condition: '<', name: 'i' }, () => {
        If(t.greaterThanEqual(t1).or(all.a.lessThan(0.012)), () => {
          Break()
        })
        If(passed.not().and(t.greaterThanEqual(stop)), () => {
          front.assign(all)
          passed.assign(true)
        })
        const p = eye.add(dir.mul(t)).toVar()
        const rho = density(p, t, t.lessThan(90)).toVar()
        // Long strides through open air, and longer ones the farther away.
        const ds = t.mul(0.011).add(0.3).mul(u.coarse).mul(jitter.mul(0.6).add(1)).toVar()
        If(rho.lessThan(0), () => {
          ds.assign(max(ds, rho.mul(-0.7)))
        })
        If(rho.greaterThan(0.004), () => {
          // How much cloud lies between here and the sun.
          const od = float(0).toVar()
          const s = t.mul(0.003).add(0.22).toVar()
          Loop(
            { start: int(0), end: u.rays, type: 'int', condition: '<', name: 'j' },
            ({ j }: { j: Shade }) => {
              od.addAssign(max(0, density(p.add(to.mul(s)), t, j.lessThan(1))).mul(s))
              s.mulAssign(u.reach)
            },
          )
          const lit = bounces
            .map(({ lit, dims }): Shade => lit.mul(exp(od.mul(dims))))
            .reduce((sum, one) => sum.add(one))
          const powder = exp(od.add(rho.mul(0.5)).mul(-2.6))
            .mul(-0.7)
            .add(1)
          const open = clamp(
            p.y
              .sub(crest(p.xz, outside(p.xz)))
              .add(4)
              .div(4.2),
            0,
            1,
          ).toVar()
          const ambient = mix(LOWSKY, HIGHSKY, open).mul(open.mul(0.75).add(0.25))
          // Where little cloud is in the way the sun comes right through and the
          // edge burns gold.
          const thin = exp(od.mul(-3.2)).mul(smoothstep(0.1, 0.9, rho).mul(-0.75).add(1))
          const glow = lit.mul(powder).mul(5.4).add(ambient).add(RIM.mul(thin).mul(facing))
          // Air between the eye and the cloud takes on the color of the sky.
          const veiled = mix(glow, air, exp(t.mul(t).mul(-0.00005)).oneMinus())
          const pass = exp(rho.mul(-2.1).mul(ds)).toVar()
          const share = all.a.mul(pass.oneMinus()).toVar()
          add(veiled, pass)
          mass.addAssign(share)
          at.addAssign(share.mul(t))
          all.a.mulAssign(pass)
        })
        If(t.lessThan(62).and(p.y.lessThan(9)), () => {
          // Thin air that shows where the light comes through.
          const ray = p.xz.sub(sun.xz.div(sun.y).mul(p.y)).div(SPAN).add(0.5)
          const through = u.shade.sample(ray).level(0).r.toVar()
          const thick = exp(max(0, p.y).mul(-0.2))
            .mul(0.0017)
            .mul(smoothstep(5, 9, p.y).oneMinus())
            .mul(min(ds, t.negate().add(62)))
          const pass = exp(thick.negate()).toVar()
          add(beam.mul(through).mul(through).mul(through).add(HAZE.mul(0.12)), pass)
          all.a.mulAssign(pass)
        })
        t.addAssign(ds)
      })
    })
    If(passed.not(), () => {
      front.assign(all)
    })
    nearSheet.assign(vec4(front.rgb, front.a.oneMinus()))
    where.assign(vec4(select(mass.greaterThan(0.01), at.div(mass), end), 0, 0, 1))
    return vec4(all.rgb, all.a.oneMinus())
  })()
  return outputStruct(whole, nearSheet, where)
}

type Settle = {
  whole: Shade
  front: Shade
  where: Shade
  oldWhole: Shade
  oldFront: Shade
  unproject: Shade
  before: Shade
  eye: Shade
  phase: Shade
  keep: Shade
}
// Fill in the texels this frame left out and settle the grain, by finding
// where each bit of cloud was in the frame before.
function settled(u: Settle) {
  const nearSheet = property('vec4', 'nearSheet')
  const whole = Fn(() => {
    const c = ivec2(screenCoordinate.xy).toVar()
    const size = ivec2(textureSize(u.whole, 0)).toVar()
    const fresh = (t: Shade, at: Shade): Shade =>
      t.load(ivec2(clamp(at.x.shiftRight(1), 0, size.x.sub(1)), clamp(at.y, 0, size.y.sub(1))))
    // The march counts its rows from the bottom.
    const own = c.x.add(c.y).add(size.y).add(u.phase).bitAnd(1).equal(1).toVar()
    const seen = [u.whole, u.front].map((t) => ({
      t,
      now: vec4(0).toVar(),
      sum: vec4(0).toVar(),
      low: vec4(1e9).toVar(),
      high: vec4(-1e9).toVar(),
    }))
    const far = float(0).toVar()
    const least = float(1e9).toVar()
    const most = float(0).toVar()
    // The marched texels round this one: itself and the corners, or the four sides.
    for (let i = 0; i < 4; i++) {
      const corner = ivec2((i & 1) * 2 - 1, (i >> 1) * 2 - 1)
      const side = ivec2(i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5)
      const at = c.add(select(own, corner, side)).toVar()
      for (const s of seen) {
        const a = fresh(s.t, at).toVar()
        s.sum.addAssign(a)
        s.low.assign(min(s.low, a))
        s.high.assign(max(s.high, a))
      }
      const d = fresh(u.where, at).r.toVar()
      far.addAssign(d.mul(0.25))
      least.assign(min(least, d))
      most.assign(max(most, d))
    }
    If(own, () => {
      for (const s of seen) {
        s.now.assign(fresh(s.t, c))
        s.low.assign(min(s.low, s.now))
        s.high.assign(max(s.high, s.now))
      }
      far.assign(fresh(u.where, c).r)
    }).Else(() => {
      for (const s of seen) s.now.assign(s.sum.mul(0.25))
    })
    const way = normalize(u.unproject.mul(vec4(page, 1, 1)).xyz)
    const at = u.eye.add(way.mul(far))
    const q = u.before.mul(vec4(at, 1)).toVar()
    const old = q.xy.div(q.w).toVar()
    const hold = u.keep.toVar()
    const gone = q.w.lessThanEqual(0).or(min(old.x, old.y).lessThan(0)).or(max(old.x, old.y).greaterThan(1))
    If(gone, () => {
      hold.assign(0)
    })
    // Forget sooner where stone cuts across the cloud and while the view moves,
    // or the edge it had a moment ago stays behind as an outline.
    hold.mulAssign(
      smoothstep(0.1, 0.4, most.sub(least).div(max(least, 1)))
        .mul(-0.35)
        .add(1),
    )
    hold.mulAssign(
      smoothstep(0.3, 2.5, length(old.sub(page).mul(vec2(size))))
        .mul(-0.3)
        .add(1),
    )
    const k = hold.mul(select(own, 0.92, 0.97)).toVar()
    const [all, near] = seen.map(({ now, low, high }, i) => {
      const slack = high.sub(low).mul(0.12).add(0.006).toVar()
      const then = [u.oldWhole, u.oldFront][i].sample(old).level(0)
      return mix(now, clamp(then, low.sub(slack), high.add(slack)), k).toVar()
    })
    nearSheet.assign(near)
    return all
  })()
  return outputStruct(whole, nearSheet)
}

const laid = (sheet: Shade, texel: Shade) =>
  Fn(() => {
    // Four taps hide the grid of the small picture and the grain of the march.
    const taps = [vec2(0.5, -0.17), vec2(-0.17, -0.5), vec2(-0.5, 0.17), vec2(0.17, 0.5)]
    const c = taps
      .map((tap): Shade => sheet.sample(page.add(texel.mul(tap))))
      .reduce((sum, one) => sum.add(one))
      .mul(0.25)
      .toVar()
    Discard(c.a.lessThan(0.003))
    const x = c.rgb.div(max(c.a, 1e-3)).toVar()
    // Film response, then display values.
    const film = x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14))
    return vec4(pow(clamp(film, 0, 1), vec3(1 / 2.2)).mul(c.a), c.a)
  })()

const target = (count: number) =>
  new T.RenderTarget(1, 1, { count, type: T.HalfFloatType, depthBuffer: false, generateMipmaps: false })
const flat = { depthTest: false, depthWrite: false, vertexNode: sheetVertex }

export class Cloudscape {
  // Both sheets. They go in the scene with everything else.
  readonly root = new T.Group()
  private readonly quad = new T.Mesh(new T.PlaneGeometry(2, 2))
  private readonly noise = new T.RenderTarget3D(NOISE, NOISE, NOISE, {
    depthBuffer: false,
    generateMipmaps: false,
  })
  private built = false
  private asked = false
  ready = false
  private readonly bytes = new Uint8Array(EDGE * EDGE)
  private readonly edge = new T.DataTexture(this.bytes, EDGE, EDGE, T.RedFormat)
  private readonly depth = new T.RenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1) })
  private readonly stand = new MeshBasicNodeMaterial({ colorWrite: false })
  private readonly stands = [this.stand]
  private readonly small = target(3)
  private readonly shade = new T.RenderTarget(160, 160, { depthBuffer: false, generateMipmaps: false })
  // The settled sheets of this frame and of the one before.
  private sheets = [target(2), target(2)]
  private frame = 0
  private seen = -1
  // From the page and the depth kept there to a place as seen from the eye, and
  // from the world to where it was on the page a frame ago. Leaving the eye out
  // of the first keeps every ray true: far away, little is left to divide by.
  private readonly unproject = uniform(new T.Matrix4())
  private readonly before = uniform(new T.Matrix4())
  private readonly texel = uniform(new T.Vector2())
  private readonly eye = uniform(new T.Vector3())
  private readonly phase = uniform(0, 'int')
  private readonly march
  private readonly settle
  private readonly bake
  private readonly shafts

  constructor() {
    const n = this.noise.texture as T.Data3DTexture
    n.wrapS = n.wrapT = n.wrapR = T.RepeatWrapping
    n.minFilter = n.magFilter = T.LinearFilter
    this.edge.minFilter = this.edge.magFilter = T.LinearFilter
    const slice = uniform(0)
    this.bake = new Drawn({ slice }, { ...flat, fragmentNode: noiseAt(vec3(page, slice)) })
    const { unproject, before, texel, eye, phase } = this
    const clock = uniform(0)
    const sun = uniform(LOW_SUN)
    const shape = cloud(texture3D(n), texture(this.edge), clock, carried)
    this.shafts = new Drawn({ sun, clock }, { ...flat, fragmentNode: shadeOn(sun, shape) })
    const walk = {
      shade: texture(this.shade.texture),
      solid: texture(this.depth.depthTexture),
      unproject,
      eye,
      sun,
      texel,
      clock,
      tick: uniform(0),
      phase,
      steps: uniform(80, 'int'),
      rays: uniform(4, 'int'),
      coarse: uniform(1),
      reach: uniform(2.3),
    }
    this.march = new Drawn(walk, { ...flat, fragmentNode: marched(walk, shape) })
    const [whole, front, where] = this.small.textures.map((t) => texture(t))
    const [oldWhole, oldFront] = this.sheets[1].textures.map((t) => texture(t))
    const keep = uniform(0)
    const memory = { whole, front, where, oldWhole, oldFront, unproject, before, eye, phase, keep }
    this.settle = new Drawn(memory, { ...flat, fragmentNode: settled(memory) })
    this.quad.frustumCulled = false
    for (const [i, depthFunc] of [T.LessEqualDepth, T.GreaterDepth].entries()) {
      const drawn = { sheet: texture(this.sheets[0].textures[i]), texel }
      const sheet = new T.Mesh(
        this.quad.geometry,
        new Drawn(drawn, {
          vertexNode: sheetVertex,
          fragmentNode: laid(drawn.sheet, texel),
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
          depthFunc,
        }),
      )
      sheet.frustumCulled = false
      // Over the solids, under the mist and every spell.
      sheet.renderOrder = -1
      this.root.add(sheet)
    }
    this.root.visible = false
  }

  // Where the stone ends. `stone` says whether a tile stands at a spot.
  outline(stone: (x: number, z: number) => boolean) {
    const n = FIELD / 2 + 1
    const on = new Uint8Array(n * n)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) on[i * n + j] = stone((i - (n >> 1)) * 2, (j - (n >> 1)) * 2) ? 1 : 0
    const reach = SPREAD / 2 + 1
    for (let row = 0; row < EDGE; row++)
      for (let col = 0; col < EDGE; col++) {
        const x = ((col + 0.5) / EDGE - 0.5) * FIELD,
          z = ((row + 0.5) / EDGE - 0.5) * FIELD
        const ci = Math.round(x / 2) + (n >> 1),
          cj = Math.round(z / 2) + (n >> 1)
        const here = ci >= 0 && cj >= 0 && ci < n && cj < n ? on[ci * n + cj] : 0
        let best = SPREAD * SPREAD
        for (let i = Math.max(0, ci - reach); i <= Math.min(n - 1, ci + reach); i++)
          for (let j = Math.max(0, cj - reach); j <= Math.min(n - 1, cj + reach); j++) {
            if (on[i * n + j] === here) continue
            const dx = Math.max(0, Math.abs(x - (i - (n >> 1)) * 2) - 1),
              dz = Math.max(0, Math.abs(z - (j - (n >> 1)) * 2) - 1)
            best = Math.min(best, dx * dx + dz * dz)
          }
        const d = Math.sqrt(best) * (here ? -1 : 1)
        this.bytes[row * EDGE + col] = Math.round((d / (2 * SPREAD) + 0.5) * 255)
      }
    this.edge.needsUpdate = true
  }

  private draw(renderer: Renderer, material: T.Material, to: T.RenderTarget, layer = 0) {
    this.quad.material = material
    renderer.setRenderTarget(to, layer)
    renderer.render(this.quad, lens)
  }

  // The noise is worked out once, on the graphics card.
  build(renderer: Renderer) {
    if (this.built) return
    this.built = true
    aside(renderer, true, () => {
      for (let i = 0; i < NOISE; i++) {
        this.bake.uniforms.slice.value = (i + 0.5) / NOISE
        this.draw(renderer, this.bake, this.noise, i)
      }
    })
  }

  // Compile everything away from the frame that first needs it. Until that is
  // done `ready` is false and the plain cloud stands in.
  prepare(renderer: Renderer, scene: T.Scene, camera: T.Camera) {
    if (this.asked) return
    this.asked = true
    const done = () => (this.ready = true)
    void this.warm(renderer, scene, camera).then(done, done)
  }

  private async warm(renderer: Renderer, scene: T.Scene, camera: T.Camera) {
    const ready = (
      to: T.RenderTarget | null,
      object: T.Object3D,
      from = lens as T.Camera,
      among?: T.Scene,
    ) => {
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(to)
      const turn = compiled(renderer, object, from, among)
      renderer.setRenderTarget(previous)
      return turn
    }
    const passes: [T.Material, T.RenderTarget][] = [
      [this.bake, this.noise],
      [this.march, this.small],
      [this.shafts, this.shade],
      [this.settle, this.sheets[0]],
    ]
    for (const [material, to] of passes) {
      this.quad.material = material
      await ready(to, this.quad)
    }
    // Everything solid is drawn in one plain material, which needs a program for
    // each way of placing a mesh. Try it on one mesh of each kind. A mesh that
    // moves its own corners keeps doing so, which makes a kind of its own.
    const kinds = new Set<string>()
    const solid = new T.Layers()
    solid.set(SOLID)
    const tried: T.Mesh[] = []
    const moved = (mesh: T.Mesh) => (mesh.material as Partial<NodeMaterial>).positionNode ?? null
    scene.traverse((o) => {
      const mesh = o as T.InstancedMesh & T.SkinnedMesh
      if (!mesh.isMesh || !mesh.layers.test(solid)) return
      const kind = [
        mesh.isSkinnedMesh,
        mesh.isInstancedMesh,
        !!mesh.instanceColor,
        mesh.receiveShadow,
        moved(mesh)?.uuid,
      ].join()
      if (kinds.has(kind)) return
      kinds.add(kind)
      tried.push(mesh)
    })
    for (const mesh of tried) {
      // The transparency is what Three gives a material that it puts on for a
      // whole scene. With any other it would build the program again.
      const stand = Object.assign(this.stand.clone(), {
        positionNode: moved(mesh),
        transparent: undefined,
      })
      this.stands.push(stand)
      // The mesh itself is on show meanwhile, so a double wears the material.
      const double: T.Mesh = Object.create(mesh, { material: { value: stand }, children: { value: [] } })
      await ready(this.depth, double, camera, scene)
    }
    await ready(null, this.root, camera, scene)
  }

  render(renderer: Renderer, scene: T.Scene, camera: T.PerspectiveCamera, clock: number, high: boolean) {
    if (!this.root.visible) return
    this.build(renderer)
    const { width, height } = renderer.domElement
    const scale = high ? 3 : 5
    const w = Math.ceil(width / scale),
      h = Math.ceil(height / scale)
    const resized = this.sheets[0].width !== w || this.sheets[0].height !== h
    this.small.setSize(Math.ceil(w / 2), h)
    for (const s of this.sheets) s.setSize(w, h)
    this.depth.setSize(w, h)
    this.texel.value.set(1 / w, 1 / h)
    const background = scene.background
    const layers = camera.layers.mask
    try {
      aside(renderer, true, () => {
        scene.background = null
        scene.overrideMaterial = this.stand
        camera.layers.set(SOLID)
        renderer.setRenderTarget(this.depth)
        renderer.render(scene, camera)
        scene.overrideMaterial = null
        const u = this.march.uniforms
        u.clock.value = clock
        // Weak devices take fewer, longer steps through a smaller picture.
        u.steps.value = high ? 80 : 44
        u.rays.value = high ? 4 : 2
        u.coarse.value = high ? 1 : 1.7
        u.reach.value = high ? 2.3 : 5
        // The two backends keep depth over different spans, and the camera has
        // just been set up for the one in use.
        const k = camera.coordinateSystem === T.WebGPUCoordinateSystem ? 1 : 2
        const page = new T.Matrix4().set(2, 0, 0, -1, 0, -2, 0, 1, 0, 0, k, 1 - k, 0, 0, 0, 1)
        this.unproject.value
          .copy(camera.matrixWorld)
          .setPosition(0, 0, 0)
          .multiply(camera.projectionMatrixInverse)
          .multiply(page)
        this.eye.value.setFromMatrixPosition(camera.matrixWorld)
        u.tick.value = this.frame % 8
        this.phase.value = this.frame & 1
        if (this.frame % 4 === 0) this.draw(renderer, this.shafts, this.shade)
        this.draw(renderer, this.march, this.small)
        const [now, old] = this.sheets
        const v = this.settle.uniforms
        v.oldWhole.value = old.textures[0]
        v.oldFront.value = old.textures[1]
        // Nothing to go by on the first frame, or after a pause in the drawing.
        v.keep.value = resized || Math.abs(clock - this.seen) > 0.5 ? 0 : 1
        this.draw(renderer, this.settle, now)
        this.root.children.forEach((sheet, i) => {
          const { uniforms } = (sheet as T.Mesh).material as Drawn<{ sheet: Shade }>
          uniforms.sheet.value = now.textures[i]
        })
        this.sheets = [old, now]
        this.before.value
          .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
          .premultiply(page.invert())
        this.seen = clock
        this.frame++
      })
    } finally {
      scene.overrideMaterial = null
      camera.layers.mask = layers
      scene.background = background
    }
  }

  dispose() {
    this.noise.dispose()
    this.edge.dispose()
    this.depth.depthTexture?.dispose()
    this.depth.dispose()
    for (const t of [this.small, this.shade, ...this.sheets]) t.dispose()
    this.march.dispose()
    this.settle.dispose()
    this.shafts.dispose()
    this.bake.dispose()
    for (const stand of this.stands) stand.dispose()
    this.quad.geometry.dispose()
    for (const m of this.root.children) ((m as T.Mesh).material as T.Material).dispose()
  }
}
