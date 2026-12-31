import {
  Color,
  LinearFilter,
  NoBlending,
  Mesh,
  PlaneGeometry,
  RenderTarget,
  Vector2,
  Vector3,
  type DirectionalLight,
  type Fog,
  type HemisphereLight,
  type Scene,
} from 'three'
import {
  atan,
  cos,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  mod,
  positionGeometry,
  sin,
  smoothstep,
  sqrt,
  step,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { hourOf, passHours } from './hours.ts'
import { LampLight } from './lampLight.ts'
import { compiled, lens, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'
import { isNight } from './sky.ts'
import type { Game } from './model.ts'
import { closeSky, gather, openSky } from './skyLight.ts'
import { FIELD, sunlight as uniforms } from './sunlight.ts'

// The light each place has. `sun` points at the lamp or the sky it comes from.
// `key` colors what it reaches and `ink` what it misses. `haze` hangs in the
// air and over everything far away. `pattern` is what stands between the sun
// and the court, and falls on the stone as light and shade.
//
// Keep the sun above 0.7 so level stone stays fully lit, and keep `key` close
// to white. A spell has to stay the strongest color in the picture.
export type Daylight = {
  sun: readonly [number, number, number]
  key: string
  ink: string
  haze: string
  pattern: number
  // How much of the sun the pattern takes where it is darkest. Go lighter where
  // the weather already draws on the stone.
  shade: number
  // The other two lights of the three. `fill` is what comes from everywhere, as a
  // share of the usual. `rim` stands behind and draws an edge round a body.
  fill?: number
  rim?: Rim
  // No sun: only what burns in the match gives light. See lampLight.ts.
  gloom?: true
}
type Rim = { from: readonly [number, number, number]; strength: number }
export const RIM: Rim = { from: [8, 10, -18], strength: 0.6 }
const COURT: Daylight = {
  sun: [-0.42, 0.84, 0.34],
  key: '#fff9f0',
  ink: '#e6e9ff',
  haze: '#8f939e',
  pattern: 0,
  shade: 0.2,
}
// The first morning after the last floor.
export const DAWN: Daylight = {
  sun: [-0.55, 0.76, 0.34],
  key: '#fff0d2',
  ink: '#ffe0ee',
  haze: '#ffd3a8',
  pattern: 0,
  shade: 0.1,
}
// Looked up by the name on the stage's card, like its colors.
export const DAYLIGHT: Readonly<Record<string, Daylight>> = {
  Floodgate: {
    sun: [0.4, 0.85, 0.34],
    key: '#effbff',
    ink: '#c9ecff',
    haze: '#7f9ca6',
    pattern: 1,
    shade: 0.13,
  },
  Spillway: {
    sun: [-0.62, 0.74, 0.26],
    key: '#fff1e4',
    ink: '#cfd2ff',
    haze: '#9a9dbd',
    pattern: 2,
    shade: 0.2,
  },
  Glasshouse: {
    sun: [0.28, 0.9, 0.33],
    key: '#fffce2',
    ink: '#cdeedd',
    haze: '#8ea386',
    pattern: 3,
    shade: 0.14,
  },
  'Type Foundry': {
    sun: [-0.5, 0.78, 0.38],
    key: '#ffeedb',
    ink: '#e9d3f2',
    haze: '#9b7c74',
    pattern: 4,
    shade: 0.16,
  },
  'Drowned Quarter': {
    sun: [-0.24, 0.92, -0.18],
    key: '#f0fffb',
    ink: '#acdbe0',
    haze: '#3f8396',
    pattern: 8,
    shade: 0.36,
  },
  'Skittle Alley': {
    sun: [-0.2, 0.93, 0.3],
    key: '#fff2da',
    ink: '#e8d5ff',
    haze: '#97838c',
    pattern: 6,
    shade: 0.2,
  },
  'High Court': {
    sun: [0.64, 0.72, 0.26],
    key: '#fff0da',
    ink: '#dcc9ff',
    haze: '#c98f97',
    pattern: 10,
    shade: 0.2,
  },
  Bindery: {
    sun: [-0.36, 0.86, 0.36],
    key: '#fff4e0',
    ink: '#d9dcf5',
    haze: '#8d8078',
    pattern: 12,
    shade: 0.15,
  },
  'Choir Loft': {
    sun: [0.52, 0.76, 0.39],
    key: '#fff6e6',
    ink: '#d3d6ff',
    haze: '#7b7da2',
    pattern: 7,
    shade: 0.16,
  },
  'Counting House': {
    sun: [-0.5, 0.78, 0.38],
    key: '#fff1cf',
    ink: '#c9dccf',
    haze: '#6f7d72',
    pattern: 13,
    shade: 0.17,
  },
  'Color Kitchen': {
    sun: [0.34, 0.88, 0.36],
    key: '#fbfff2',
    ink: '#dcd6ff',
    haze: '#7f9a96',
    pattern: 11,
    shade: 0.13,
  },
  'Crown Press': {
    sun: [0.6, 0.75, 0.28],
    key: '#fff5e2',
    ink: '#cdcfff',
    haze: '#83839f',
    pattern: 5,
    shade: 0.2,
  },
  // The page stands up, so this comes from over the top of it.
  'Loose Leaf': {
    sun: [-0.34, 0.8, -0.46],
    key: '#fff3e6',
    ink: '#dcdcff',
    haze: '#a08f9c',
    pattern: 0,
    shade: 0.12,
  },
  'High Water': {
    sun: [0.5, 0.78, 0.36],
    key: '#f2fbff',
    ink: '#c4e2f5',
    haze: '#7c99a8',
    pattern: 0,
    shade: 0.18,
  },
  'Clean Sheet': {
    sun: [-0.3, 0.92, 0.25],
    key: '#ffffff',
    ink: '#f1f1ff',
    haze: '#d9d9e2',
    pattern: 0,
    shade: 0,
  },
  'Final Proof': {
    sun: [0.3, 0.86, 0.4],
    key: '#fff4da',
    ink: '#d6cbf2',
    haze: '#8d86a6',
    pattern: 5,
    shade: 0.14,
  },
  'Lamp House': {
    sun: [0.24, 0.93, 0.27],
    key: '#ffeac6',
    ink: '#8f9fe0',
    haze: '#0b0d18',
    pattern: 9,
    shade: 0.994,
    gloom: true,
  },
}
// The High Court with the moon in place of the sun. The stone stays pale enough
// for a warning to read as it does by day.
const MOONLIGHT: Daylight = {
  sun: [0.64, 0.72, 0.26],
  key: '#cfdcff',
  ink: '#8c9bea',
  haze: '#4a5583',
  pattern: 10,
  shade: 0.24,
}
export const daylight = (stage?: string) =>
  stage === 'High Court' && isNight() ? MOONLIGHT : (stage && DAYLIGHT[stage]) || COURT

const SIZE = 512

const speck = Fn(([p]: [Shade]) => {
  const q = vec3(fract(p.xyx.mul(0.1031))).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
}).setLayout({ name: 'speck', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
const mottle = Fn(([p]: [Shade]) => {
  const i = vec2(floor(p.xy)).toVar()
  const t = vec2(fract(p.xy)).toVar()
  const f = t
    .mul(t)
    .mul(float(3).sub(t.mul(2)))
    .toVar()
  return mix(
    mix(speck(i), speck(i.add(vec2(1, 0))), f.x),
    mix(speck(i.add(vec2(0, 1))), speck(i.add(1)), f.x),
    f.y,
  )
}).setLayout({ name: 'mottle', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
const banks = Fn(([p]: [Shade]) =>
  mottle(p)
    .mul(0.62)
    .add(mottle(p.mul(2.13).add(7)).mul(0.27))
    .add(mottle(p.mul(4.4).add(3)).mul(0.11)),
).setLayout({ name: 'banks', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })

// What the pattern is drawn from. The game sets each by `.value`.
function drawnFrom(light: LampLight) {
  return {
    toSun: uniform(new Vector2(1, 0)),
    time: uniform(0),
    shape: uniform(0),
    pools: { value: light.pools },
    hues: { value: light.hues },
    casters: { value: light.casters },
    lamps: uniform(0, 'int'),
    count: uniform(0, 'int'),
    blockers: uniform(0, 'int'),
    dawn: uniform(0),
  }
}

// The light that lands on a point of the court: how much in x, its color in yzw.
function landing(own: ReturnType<typeof drawnFrom>) {
  const { toSun, time, shape, dawn } = own
  const pools: Shade = uniformArray(own.pools.value, 'vec4')
  const hues: Shade = uniformArray(own.hues.value, 'color')
  const casters: Shade = uniformArray(own.casters.value, 'vec4')
  const between = (low: number, high: number) => shape.greaterThan(low).and(shape.lessThan(high))

  // Light from one lamp, less what the bodies around it keep off the floor.
  const lampAt = Fn(([p, lamp]: [Shade, Shade]) => {
    const light = float(0).toVar()
    const away = p.sub(lamp.xy).toVar()
    const d = length(away).toVar()
    If(d.lessThan(lamp.z), () => {
      light.assign(lamp.w.mul(smoothstep(0.34, 1, d.div(lamp.z)).oneMinus()))
      const ray = away.div(max(d, 0.001)).toVar()
      Loop({ start: int(0), end: own.blockers, type: 'int' }, ({ i }: { i: Shade }) => {
        const body = casters.element(i).toVar()
        const to = body.xy.sub(lamp.xy).toVar()
        const along = dot(to, ray).toVar()
        const r = body.z
        If(along.greaterThanEqual(0.5).and(d.greaterThanEqual(along.add(r.mul(0.5)))), () => {
          const off = to.x.mul(ray.y).sub(to.y.mul(ray.x)).abs()
          const past = d.sub(along).toVar()
          const soft = past.mul(0.035).add(0.05).toVar()
          light.mulAssign(
            smoothstep(r.sub(soft), r.add(soft), off)
              .oneMinus()
              .mul(0.9)
              .mul(smoothstep(2.4, 6, past).oneMinus())
              .oneMinus(),
          )
        })
      })
    })
    return light
  })

  return Fn(([p]: [Shade]) => {
    // Along the light, and across it.
    const u = dot(p.xy, toSun).toVar()
    const v = dot(p.xy, vec2(toSun.y.negate(), toSun.x)).toVar()
    const lit = float(1).toVar()
    const hue = vec3(1).toVar()
    If(shape.lessThan(0.5), () => {
      // Versus: slow clouds over an open court.
      lit.assign(smoothstep(0.36, 0.5, banks(p.mul(0.09).add(vec2(0.036, 0.014).mul(time)))))
    })
      .ElseIf(shape.lessThan(1.5), () => {
        // Floodgate: sun through moving water, combed by the bars of the gate.
        const sway = sin(u.mul(0.31).add(time.mul(0.42)))
          .mul(0.8)
          .add(sin(u.mul(0.77).sub(time.mul(0.61)).add(v.mul(0.3))).mul(0.45))
          .toVar()
        const web = sin(v.mul(0.52).add(sway))
          .abs()
          .mul(0.62)
          .add(
            sin(u.add(v.mul(0.6)).mul(0.41).sub(sway.mul(0.8)).add(time.mul(0.23)))
              .abs()
              .mul(0.38),
          )
        const bars = smoothstep(
          0,
          0.05,
          fract(v.mul(0.21).add(sway.mul(0.03)))
            .sub(0.5)
            .abs()
            .sub(0.09),
        )
        lit.assign(mix(0.35, 1, smoothstep(0.12, 0.42, web)).mul(bars))
      })
      .ElseIf(shape.lessThan(2.5), () => {
        // Spillway: long banks of cold cloud with sharp breaks.
        const q = vec2(u.mul(0.045).sub(time.mul(0.021)), v.mul(0.135).add(time.mul(0.012)))
        lit.assign(smoothstep(0.4, 0.49, banks(q)))
      })
      .ElseIf(shape.lessThan(3.5), () => {
        // Glasshouse: the frame of the roof, and leaves stirring under it.
        const frame = min(
          fract(v.mul(0.17).add(0.5)).sub(0.5).abs().mul(5.9),
          fract(u.mul(0.105)).sub(0.5).abs().mul(9.5),
        )
        const stir = vec2(sin(time.mul(0.9).add(p.y.mul(0.5))), cos(time.mul(0.7).add(p.x.mul(0.4))))
          .mul(0.22)
          .toVar()
        const leaf = mottle(p.add(stir).mul(0.82))
          .mul(0.6)
          .add(mottle(p.sub(stir).mul(1.9).add(9)).mul(0.4))
        const canopy = smoothstep(0.38, 0.7, mottle(p.mul(0.13).add(4)))
        lit.assign(smoothstep(0.13, 0.34, frame).mul(mix(1, smoothstep(0.37, 0.54, leaf), canopy)))
      })
      .ElseIf(shape.lessThan(4.5), () => {
        // Type Foundry: a great extractor fan turning in the roof.
        const q = p.sub(vec2(-7, -6)).toVar()
        const r = length(q).toVar()
        const blade = sin(atan(q.y, q.x).mul(5).add(time.mul(0.55)).add(r.mul(0.045)))
        const tip = min(1.2, float(4.2).div(max(r, 1))).sub(0.62)
        lit.assign(smoothstep(-0.62, tip, blade).mul(smoothstep(1.2, 2.6, r)))
      })
      .ElseIf(shape.lessThan(5.5), () => {
        // Crown Press: storm cloud tearing past the top of the tower.
        const q = vec2(u.mul(0.062).sub(time.mul(0.17)), v.mul(0.1).add(time.mul(0.03))).toVar()
        lit.assign(smoothstep(0.38, 0.54, banks(q.add(mottle(q.mul(1.7)).mul(0.7)))))
      })
      .ElseIf(shape.lessThan(6.5), () => {
        // Skittle Alley: shades hung in rows over the lanes.
        const row = floor(p.y.div(9.5).add(0.5)).toVar()
        const cell = vec2(p.x.div(8.5).add(mod(row, 2).mul(0.5)), p.y.div(9.5))
        const d = fract(cell.add(0.5))
          .sub(0.5)
          .mul(vec2(8.5, 9.5))
          .add(vec2(sin(time.mul(0.6).add(row.mul(2))).mul(0.16), 0))
        lit.assign(smoothstep(3.4, 4.9, length(d)).oneMinus())
      })
      .ElseIf(between(12.5, 13.5), () => {
        // Counting House: high windows behind a clerk's brass grille.
        const bay = mod(v.add(3), 11).sub(5.5).toVar()
        const row = mod(floor(v.add(3).div(11)), 2)
        const pane = min(
          float(4.1).sub(bay.abs()),
          float(6.4).sub(
            mod(u.add(row.mul(4)), 17)
              .sub(8.5)
              .abs(),
          ),
        )
        const bars = min(
          mod(bay.add(0.7), 1.4).sub(0.7).abs().sub(0.09),
          mod(u, 4.2).sub(2.1).abs().sub(0.11),
        )
        lit.assign(smoothstep(0, 0.34, pane).mul(smoothstep(0, 0.15, bars)))
      })
      .ElseIf(between(11.5, 12.5), () => {
        // Bindery: sheets hung to dry on lines overhead, turning a little.
        const line = v.div(6.2).toVar()
        const row = floor(line).toVar()
        const hang = fract(line).toVar()
        const sway = sin(time.mul(0.7).add(row.mul(2.1))).mul(0.22)
        const sheet = u
          .div(4.6)
          .add(row.mul(0.37))
          .add(sway.mul(hang.sub(0.2)))
        const d = vec2(
          fract(sheet).sub(0.5).abs().sub(0.36).mul(4.6),
          hang.sub(0.5).abs().sub(0.27).mul(6.2),
        ).toVar()
        lit.assign(
          smoothstep(-0.05, 0.3, max(d.x, d.y)).mul(smoothstep(0.02, 0.07, hang.sub(0.77).abs().mul(6.2))),
        )
      })
      .ElseIf(between(7.5, 8.5), () => {
        // Drowned Quarter: a net of light from the surface, and now and then the
        // shadow of something very large going over.
        const q = p
          .mul(0.4)
          .add(vec2(sin(p.y.mul(0.31).add(time.mul(0.5))), cos(p.x.mul(0.27).sub(time.mul(0.43)))).mul(0.35))
          .toVar()
        const near = float(9).toVar()
        const next = float(9).toVar()
        const span = { start: int(-1), end: int(2), type: 'int' } as const
        Loop(span, span, ({ i, j }: { i: Shade; j: Shade }) => {
          const o = vec2(j.toFloat(), i.toFloat()).toVar()
          const c = floor(q).add(o).toVar()
          const h = speck(c).toVar()
          const k = speck(c.add(37)).toVar()
          const drift = vec2(
            sin(time.mul(h.mul(0.4).add(0.5)).add(h.mul(40))),
            cos(time.mul(k.mul(0.4).add(0.45)).add(k.mul(40))),
          )
          const r = length(o.add(0.5).add(drift.mul(0.42)).sub(fract(q))).toVar()
          next.assign(min(next, max(near, r)))
          near.assign(min(near, r))
        })
        const swell = mottle(p.mul(0.13).add(time.mul(0.06))).toVar()
        const net = smoothstep(0.015, swell.mul(0.12).add(0.15), next.sub(near)).oneMinus()
        lit.assign(smoothstep(0.3, 0.75, near).mul(0.3).add(0.18).add(swell.mul(0.6).add(0.45).mul(net)))
        // Wings, a body and a long tail, on a straight course over the court.
        const leg = mod(time, 47).mul(5).sub(70)
        const ray = vec2(
          p.x.mul(0.8).add(p.y.mul(0.6)).sub(leg),
          p.y.mul(0.8).sub(p.x.mul(0.6)).add(3).abs(),
        ).toVar()
        const wing = sin(time.mul(1.5)).mul(0.12).add(1)
        const over = min(ray.x.add(ray.y.mul(0.55)).sub(2.9), 0).negate()
        const back = ray.x
          .add(3.4)
          .sub(ray.y.mul(0.35))
          .sub(smoothstep(0, 2.5, ray.y).mul(1.1))
        const flat = min(min(over, back), wing.mul(5.4).sub(ray.y).mul(0.8))
        const tail = float(0.16).sub(ray.y).sub(step(3, ray.x)).sub(step(ray.x, -9))
        lit.mulAssign(smoothstep(0, 0.35, max(flat, tail)).mul(0.85).oneMinus())
        lit.assign(min(1, lit))
      })
      .ElseIf(between(9.5, 10.5), () => {
        // High Court: the long shadows of a colonnade, and small clouds crossing.
        const bay = fract(v.div(6.2)).sub(0.5).abs().mul(6.2)
        const columns = smoothstep(0.62, 0.95, bay).add(smoothstep(5, 9, mod(u.add(6), 34).sub(17).abs()))
        const clouds = banks(vec2(u.mul(0.11).sub(time.mul(0.12)), v.mul(0.13)))
        lit.assign(min(1, columns).mul(smoothstep(0.3, 0.42, clouds)))
      })
      .ElseIf(between(10.5, 11.5), () => {
        // Color Kitchen: ladles and jars on a rack, turning on their hooks.
        const row = floor(v.div(7).add(0.5)).toVar()
        const q = vec2(
          mod(u.add(row.mul(3.1)), 6.2)
            .sub(3.1)
            .add(sin(time.mul(0.5).add(row.mul(2))).mul(0.25)),
          fract(v.div(7).add(0.5)).sub(0.5).mul(7),
        ).toVar()
        const bowl = length(q.sub(vec2(1.3, 0)))
          .sub(1.25)
          .sub(sin(row.mul(5)).mul(0.3))
        const stem = max(q.y.abs().sub(0.14), q.x.add(1).abs().sub(1.4))
        const rail = q.x.add(2.6).abs().sub(0.12)
        lit.assign(smoothstep(0, 0.35, min(bowl, min(stem, rail))))
      })
      .ElseIf(shape.lessThan(7.5), () => {
        // Choir Loft: tall windows laid across the floor.
        const bay = v.div(5.4).toVar()
        const side = fract(bay).sub(0.5).mul(5.4).abs().toVar()
        const row = mod(floor(bay), 2)
        const along = mod(u.add(row.mul(7)).add(3), 17)
          .sub(8.5)
          .toVar()
        const arch = sqrt(max(0, smoothstep(3, 7.6, along).oneMinus())).mul(2.3)
        const pane = arch.sub(side)
        const bars = min(side.sub(0.1), mod(along.add(1.2), 3.1).sub(1.55).abs().sub(0.08))
        lit.assign(smoothstep(0, 0.3, min(pane, along.add(8.2))).mul(smoothstep(0, 0.17, bars)))
      })
      .Else(() => {
        // Lamp House: whatever is burning, and the shadows round the brightest.
        // Each light brings its own color, so two spells mix where they meet.
        const dark = float(1).toVar()
        const sum = vec3(1e-4).toVar()
        Loop({ start: int(0), end: own.count, type: 'int' }, ({ i }: { i: Shade }) => {
          const pool = pools.element(i).toVar()
          const light = float(0).toVar()
          If(i.lessThan(own.lamps), () => {
            light.assign(min(1, lampAt(p, pool)))
          }).Else(() => {
            light.assign(pool.w.mul(smoothstep(0.12, 1, length(p.sub(pool.xy)).div(pool.z)).oneMinus()))
          })
          dark.mulAssign(light.oneMinus())
          sum.addAssign(hues.element(i).mul(light))
        })
        lit.assign(mix(dark.oneMinus(), 1, dawn.mul(0.8)))
        // It burns pale at the heart.
        const pale = smoothstep(0.75, 1, dark.oneMinus()).mul(0.45)
        const mixed = mix(sum.div(max(sum.r, max(sum.g, sum.b))), vec3(1), pale)
        hue.assign(mix(mixed, vec3(1, 0.92, 0.78), dawn.mul(0.8)))
      })
    return vec4(lit, hue)
  })
}

const scratch = new Color()
// Shaders that write display colors straight out need them already encoded.
const display = (target: Color, linear: Color, lift: number) =>
  target.copy(linear).convertLinearToSRGB().multiplyScalar(lift)

export class StageLight {
  private readonly sun = new Vector3()
  private readonly other = new Vector3()
  private readonly key = new Color()
  private readonly ink = new Color()
  private readonly haze = new Color()
  private readonly rim = new Vector3()
  private edge = 0
  private fill = 1
  readonly lamps = new LampLight()
  private readonly own = drawnFrom(this.lamps)
  private readonly landing = landing(this.own)
  private age = Infinity
  private gathered = ''
  private readonly quad = new Mesh(
    new PlaneGeometry(2, 2),
    new Drawn(this.own, {
      // A picture is read from the top down, so turn the sheet over.
      fragmentNode: this.landing(vec2(uv().x, uv().y.oneMinus()).sub(0.5).mul(FIELD)),
      vertexNode: vec4(positionGeometry.xy, 0, 1),
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      // The alpha channel holds blue. See `hue` above.
      blending: NoBlending,
    }),
  )
  private readonly target = new RenderTarget(SIZE, SIZE, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })

  constructor() {
    this.quad.frustumCulled = false
    this.set(COURT, COURT, 0)
  }

  get toSun() {
    return this.own.toSun.value
  }

  private hour = 0.5
  // Let the day go on. A wave ends and the shadows move to where they belong,
  // but a place seen for the first time is already there.
  tell(game: Game, dt: number, atOnce: boolean) {
    const now = hourOf(game)
    this.hour += (now - this.hour) * (atOnce ? 1 : 1 - Math.exp(-0.5 * dt))
    if (Math.abs(now - this.hour) < 1e-4) this.hour = now
  }

  // Cross from one place's light to the next while the tower moves past.
  set(from: Daylight, to: Daylight, k: number) {
    this.sun
      .set(...from.sun)
      .normalize()
      .lerp(this.other.set(...to.sun).normalize(), k)
      .normalize()
    this.key.set(from.key).lerp(scratch.set(to.key), k)
    this.ink.set(from.ink).lerp(scratch.set(to.ink), k)
    this.haze.set(from.haze).lerp(scratch.set(to.haze), k)
    if (!from.gloom && !to.gloom) passHours(this.sun, this.key, this.hour)
    const [behind, next] = [from.rim ?? RIM, to.rim ?? RIM]
    this.rim.set(...behind.from).lerp(this.other.set(...next.from), k)
    this.edge = behind.strength + (next.strength - behind.strength) * k
    this.fill = (from.fill ?? 1) * (1 - k) + (to.fill ?? 1) * k
    const { toSun, shape } = this.own
    toSun.value.set(this.sun.x, this.sun.z).normalize()
    const near = k < 0.5 ? from : to
    shape.value = near.pattern
    // One pattern goes before the other comes. The walls of the shaft are
    // solid, so nothing falls through them halfway.
    uniforms.veil.value = near.shade * Math.min(1, Math.abs(2 * k - 1) * 1.6)
    uniforms.gloom.value = (from.gloom ? 1 - k : 0) + (to.gloom ? k : 0)
    uniforms.slant.value.set(-this.sun.x, -this.sun.z).divideScalar(this.sun.y)
    uniforms.keyTint.value.copy(this.key)
    uniforms.inkTint.value.copy(this.ink)
    display(uniforms.mist.value, this.haze, 1.5)
    display(uniforms.abyss.value, this.haze, 0.62)
    display(uniforms.shaft.value, this.key, 0.29)
  }

  // Whatever is lit from here on stands in this place's light. `ground` is the
  // color the stone sends back up.
  shine(scene: Scene, sun: DirectionalLight, sky: HemisphereLight, rim: DirectionalLight, ground: Color) {
    sun.position.copy(this.sun).multiplyScalar(45)
    sun.color.copy(this.key)
    sky.color.setScalar(1).lerp(this.ink, 0.6)
    sky.intensity *= this.fill
    rim.position.copy(this.rim)
    rim.intensity = this.edge
    sky.groundColor.set(0xe8dbe6).lerp(ground, 0.7)
    ;(scene.fog as Fog).color.copy(this.haze).multiplyScalar(0.72)
    if (scene.background instanceof Color) scene.background.copy(this.haze).multiplyScalar(0.18)
    openSky(uniforms.gloom.value)
    // The sky changes only between floors, and as color comes back to the stone.
    const seen = [this.sun.x, this.sun.z, this.ink.r, this.haze.g, ground.r, ground.g, ground.b].join()
    if (seen === this.gathered) return
    this.gathered = seen
    gather({ sun: this.sun, key: this.key, ink: this.ink, haze: this.haze, ground })
  }

  private draw(renderer: Renderer) {
    for (const key of ['lamps', 'count', 'blockers', 'dawn'] as const)
      this.own[key].value = this.lamps[key].value
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.quad, lens)
    renderer.setRenderTarget(previous)
    uniforms.gobo.value = this.target.texture
  }

  render(renderer: Renderer, dt: number, calm: boolean) {
    if (!calm) this.own.time.value += dt
    // The patterns move slowly. Thirty pictures a second is plenty.
    this.age += dt
    if (this.age < 0.03 && uniforms.gobo.value === this.target.texture) return
    this.age = 0
    this.draw(renderer)
  }

  compile(renderer: Renderer) {
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    const ready = compiled(renderer, this.quad)
    renderer.setRenderTarget(previous)
    return ready
  }

  warm(renderer: Renderer) {
    this.draw(renderer)
  }

  // Nothing hangs over the menu.
  leave() {
    uniforms.veil.value = uniforms.gloom.value = 0
    closeSky()
  }
}
