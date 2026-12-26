import { HalfFloatType, LinearFilter, Mesh, PlaneGeometry, RenderTarget } from 'three'
import {
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  pow,
  select,
  sin,
  smoothstep,
  sqrt,
  step,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look, shown } from './looks.ts'
import { compiled, lens, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'

export const realSky = look('realSky', {
  title: 'The sky over the High Court worked out from the air itself',
  on: false,
  free: true,
  ms: 0.02,
  why: 'Real air is plain blue with the sun this high. The painted dusk suits the gold and violet clouds.',
})
export const nightSky = look('nightSky', {
  title: 'The High Court by night, under a moon and stars',
  on: false,
  free: true,
  ms: 0.1,
  why: 'It changes the hour of a whole floor, which is for the owner to choose.',
})
// 1 while it is night up there. The clouds and the stone ask as well.
export const night = nightSky.value as Shade
export const isNight = () => shown(nightSky)
// What moonlight leaves of a color.
export const moonlit = (c: Shade): Shade =>
  mix(
    c,
    vec3(0.3, 0.42, 0.8)
      .mul(dot(c, vec3(0.34, 0.45, 0.21)))
      .mul(0.62),
    night,
  )

// Kilometres, and what a kilometre of air at sea level takes from the light. Thin
// air scatters blue the most and equally fore and aft (Rayleigh). Dust and mist
// scatter every color, nearly straight on (Mie). Ozone only swallows.
const EARTH = 6360
const EDGE = 6460
const HERE = EARTH + 1.6
const THIN = vec3(5.802, 13.558, 33.1).mul(1e-3)
const DUST = 5.2e-3
const DUST_LOST = 5.8e-3
const OZONE = vec3(0.65, 1.881, 0.085).mul(1e-3)
const WIDE = 128
const TALL = 64

// How much of each there is at a height.
const airAt = (h: Shade): Shade =>
  vec3(exp(h.div(-8)), exp(h.div(-1.2)), max(0, h.sub(25).abs().div(15).oneMinus()))
const lost = (depth: Shade): Shade =>
  exp(THIN.mul(depth.x).add(vec3(DUST_LOST).mul(depth.y)).add(OZONE.mul(depth.z)).negate())
// How far a ray goes before it leaves the air.
const out = (p: Shade, dir: Shade): Shade => {
  const b = dot(p, dir).toVar()
  return b.negate().add(
    sqrt(
      max(
        0,
        b
          .mul(b)
          .sub(dot(p, p))
          .add(EDGE * EDGE),
      ),
    ),
  )
}
const along = (p: Shade, dir: Shade, steps: number): Shade =>
  Fn(() => {
    const ds = out(p, dir).div(steps).toVar()
    const sum = vec3(0).toVar()
    Loop(steps, ({ i }: { i: Shade }) => {
      const q = p.add(dir.mul(float(i).add(0.5).mul(ds)))
      sum.addAssign(airAt(length(q).sub(EARTH)).mul(ds))
    })
    return sum
  })()

// The whole sky for one place of the sun, before the way each part of the air
// turns the light. Across it goes away from the sun, and up it the ray climbs.
// The lower half holds what thin air scatters, the upper half what dust does.
const baked = (sun: Shade) =>
  Fn(() => {
    const st = vec2(uv().x, uv().y.oneMinus()).toVar()
    const dusty = st.y.greaterThan(0.5).toVar()
    const climb = pow(fract(st.y.mul(2)), 2).toVar()
    const round = st.x.mul(Math.PI)
    const flat = sqrt(max(0, climb.mul(climb).oneMinus()))
    const dir = vec3(round.cos().mul(flat), climb, round.sin().mul(flat)).toVar()
    const high = sun.y
    const toSun = vec3(sqrt(high.mul(high).oneMinus()), high, 0).toVar()
    const from = vec3(0, HERE, 0).toVar()
    const steps = 32
    const ds = out(from, dir).div(steps).toVar()
    const depth = vec3(0).toVar()
    const thin = vec3(0).toVar()
    const dust = vec3(0).toVar()
    Loop(steps, ({ i }: { i: Shade }) => {
      const p = from.add(dir.mul(float(i).add(0.5).mul(ds))).toVar()
      const here = airAt(length(p).sub(EARTH)).mul(ds).toVar()
      depth.addAssign(here)
      const lit = lost(depth.add(along(p, toSun, 8))).toVar()
      thin.addAssign(lit.mul(here.x))
      dust.addAssign(lit.mul(here.y))
    })
    return vec4(select(dusty, dust.mul(DUST), thin.mul(THIN)), 1)
  })()

const roll = Fn(([p]: [Shade]) => {
  const q = fract(vec3(p.xyz).mul(vec3(0.1031, 0.103, 0.0973))).toVar()
  q.addAssign(dot(q, q.yxz.add(33.33)))
  return fract(vec3(q.x.add(q.y).mul(q.z), q.x.add(q.z).mul(q.y), q.y.add(q.z).mul(q.x)))
}).setLayout({ name: 'starRoll', type: 'vec3', inputs: [{ name: 'p', type: 'vec3' }] })

// Stars are the dots of the drawing here: hard, flat and few, with a glint on
// the brightest.
const stars = Fn(([d, time]: [Shade, Shade]) => {
  const light = vec3(0).toVar()
  for (const [size, share, strength] of [
    [26, 0.1, 1],
    [58, 0.16, 0.5],
  ]) {
    const p = d.mul(size).toVar()
    const cell = floor(p).toVar()
    const dice = roll(cell.add(size)).toVar()
    const at = cell.add(dice.mul(0.6).add(0.2))
    // Only the cells the dome passes through hold a star, set down on the dome.
    const off = p.sub(normalize(at).mul(size)).toVar()
    const r = length(off).toVar()
    const kind = fract(dice.x.mul(57.3)).toVar()
    const big = smoothstep(0.75, 1, fract(dice.y.mul(91.7))).toVar()
    const beat = sin(time.mul(dice.z.mul(2.4).add(1)).add(dice.x.mul(40)))
      .mul(0.22)
      .add(0.78)
    const dot_ = smoothstep(big.mul(0.05).add(0.05), big.mul(0.05).add(0.025), r)
    const cross = max(0, off.x.abs().mul(off.y.abs()).mul(900).add(r.mul(3.4)).oneMinus()).mul(big)
    const hue = mix(vec3(0.72, 0.82, 1), vec3(1, 0.86, 0.68), smoothstep(0.55, 1, dice.z))
    light.addAssign(
      hue
        .mul(dot_.add(cross.mul(0.8)))
        .mul(step(kind, share))
        .mul(beat)
        .mul(strength),
    )
  }
  return light
})

export class Air {
  private readonly target = new RenderTarget(WIDE, TALL, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
  })
  private readonly sun: Shade
  private readonly quad: Mesh
  private done = false

  constructor(sun: Shade) {
    this.sun = sun
    this.quad = new Mesh(
      new PlaneGeometry(2, 2),
      new Drawn(
        { sun },
        {
          vertexNode: vec4(positionGeometry.xy, 0, 1),
          fragmentNode: baked(sun),
          depthTest: false,
          depthWrite: false,
        },
      ),
    )
    this.quad.frustumCulled = false
  }

  // Light from a direction, not yet turned into paint.
  readonly toward = Fn(([d, time]: [Shade, Shade]) => {
    const { sun } = this
    const map = texture(this.target.texture) as Shade
    const up = clamp(d.y, 0, 1).toVar()
    const round = dot(normalize(d.xz), normalize(sun.xz)).clamp(-1, 1).acos().div(Math.PI)
    // Keep off the seam between the halves.
    const v = clamp(sqrt(up), 0.5 / (TALL / 2), 1 - 0.5 / (TALL / 2))
      .mul(0.5)
      .toVar()
    const across = clamp(round, 0.5 / WIDE, 1 - 0.5 / WIDE)
    const thin = map.sample(vec2(across, v)).level(0).rgb
    const dust = map
      .sample(vec2(across, v.add(0.5)))
      .level(0)
      .rgb.toVar()
    const c = dot(d, sun).toVar()
    const g = 0.78
    const evenly = c
      .mul(c)
      .add(1)
      .mul(3 / (16 * Math.PI))
    const onward = float((3 * (1 - g * g)) / (8 * Math.PI * (2 + g * g)))
      .mul(c.mul(c).add(1))
      .div(pow(max(0.0001, c.mul(-2 * g).add(1 + g * g)), 1.5))
    const light = thin
      .mul(evenly.add(0.035))
      .add(dust.mul(min(onward, 4).add(0.02)))
      .mul(17)
      .toVar()
    // The disc itself, reddened by all the air in front of it.
    const seen = max(vec3(0), dust).div(max(0.0001, max(dust.r, max(dust.g, dust.b))))
    const disc = smoothstep(0.99955, 0.9998, c).toVar()
    If(night.greaterThan(0), () => {
      // The same air under a light some hundred thousand times weaker, which the
      // eye sees as blue.
      light.assign(
        moonlit(light)
          .mul(0.12)
          .add(vec3(0.006, 0.01, 0.03)),
      )
      const clear = smoothstep(0.02, 0.3, up).mul(smoothstep(0.93, 0.8, c))
      light.addAssign(stars(d, time).mul(clear).mul(1.5))
      // A moon with seas on it, in two flat tones, and a ring where the ice is.
      const face = d.sub(sun).toVar()
      const side = normalize(vec3(sun.z.negate(), 0, sun.x))
      const at = vec2(dot(face, side), face.y.div(sqrt(max(0.01, sun.y.mul(sun.y).oneMinus()))))
        .div(0.046)
        .toVar()
      const r = length(at).toVar()
      const seas = sin(at.x.mul(4.3).add(sin(at.y.mul(5.1)).mul(1.1)))
        .add(sin(at.y.mul(3.7).sub(at.x.mul(2.2)).add(1.3)))
        .toVar()
      const moon = mix(vec3(2.4, 2.45, 2.3), vec3(1.05, 1.15, 1.3), smoothstep(0.42, 0.5, seas))
      light.assign(mix(light, moon, smoothstep(1.02, 0.97, r)))
      light.addAssign(
        vec3(0.16, 0.24, 0.42)
          .mul(exp(max(0, r.sub(1)).mul(-0.75)))
          .mul(step(1, r)),
      )
      light.addAssign(vec3(0.03, 0.045, 0.08).mul(smoothstep(1.2, 0, r.sub(8.5).abs())))
    }).Else(() => {
      light.addAssign(vec3(1, 0.93, 0.82).mul(seen).mul(disc).mul(9))
    })
    return light
  })

  compile(renderer: Renderer) {
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    const ready = compiled(renderer, this.quad)
    renderer.setRenderTarget(before)
    return ready
  }
  // Once is enough. The sun hangs still.
  bake(renderer: Renderer) {
    if (this.done) return
    this.done = true
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.quad, lens)
    renderer.setRenderTarget(before)
  }
  dispose() {
    this.target.dispose()
    this.quad.geometry.dispose()
    ;(this.quad.material as Drawn).dispose()
  }
}
