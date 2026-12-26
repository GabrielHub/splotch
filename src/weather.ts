import { DataTexture, InstancedMesh, Matrix4, PlaneGeometry, Vector2, Vector3 } from 'three'
import {
  atan,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  instanceIndex,
  ivec2,
  length,
  max,
  min,
  mix,
  mod,
  normalize,
  positionGeometry,
  pow,
  reflect,
  select,
  sin,
  smoothstep,
  step,
  textureLoad,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { Game } from './model.ts'
import { whereabouts } from './ascent.ts'
import { blown } from './gusts.ts'
import { mirroredAt, puddleMirror } from './puddleMirror.ts'
import { Drawn, type Shade } from './shade.ts'
import { mods } from './systems/cards.ts'
import { CLIMATES, gale, type Climate } from './systems/climate.ts'

// Climates that leave the stone and the air alone, because the floor itself is
// what to look at: pages on a thread, or the Maker's own sheet.
export const PLAIN = ['loose', 'calm'] as const satisfies readonly Climate[]
// Shaders know a climate by its number in this list. 0 is none. Every climate
// here needs a look of its own in the paving and in the air.
export const FORECAST = [...new Set(Object.values(CLIMATES))].filter(
  (c) => !(PLAIN as readonly Climate[]).includes(c),
)

// The stage's weather as the shaders read it: 0 for none, then one more than
// its index in FORECAST. The paving, the live water and the air share it, so
// a cold stage can't snow over wet pools.
export const weather = uniform(0)
// How far the wind has carried the air since the page opened. It is added up
// rather than worked out from a clock, so a turn of the wind never jumps.
export const carried = uniform(new Vector2())
// 1 while water sets as ice, on a cold stage or wherever a card brings it.
export const glazed = uniform(0)
export const isIcy = () => glazed.value > 0
export const FROST = '#9be9ff'
// Lets a shader ask for a climate by name, as in `is('storm')`.
const is = (climate: Climate): Shade =>
  weather
    .sub(FORECAST.indexOf(climate) + 1)
    .abs()
    .lessThan(0.5)
// Draws the one part that belongs to the weather outside. All pixels share the
// answer, so a part may measure its own edges. Every climate that isn't plain
// has to be named, or this doesn't compile: one without a look of its own used
// to borrow the foundry's heat.
type Part = () => void
type Weathered = Exclude<Climate, (typeof PLAIN)[number]>
const each = <C extends Weathered>(climates: C[], part: Part) =>
  Object.fromEntries(climates.map((c) => [c, part])) as Record<C, Part>
function byClimate(looks: Record<Weathered, Part>) {
  const climates = Object.keys(looks) as Weathered[]
  const asked = [...new Set(Object.values(looks))].map((part) => {
    const here = climates.filter((c) => looks[c] === part).map(is)
    return [here.reduce((a, b) => a.or(b)), part] as const
  })
  asked.slice(1).reduce((chain, [here, part]) => chain.ElseIf(here, part), If(...asked[0]))
}

const COUNT = 260
// Everything in the air wraps through this box around the camera's focus.
const BOX = vec3(44, 13, 38)

const hash = (n: Shade): Shade => fract(sin(n.mul(12.9898)).mul(43758.5453))
// Where a corner of one scrap hangs in the world, and in w how much of the
// scrap shows. `pick` is its own roll of the dice, which its ink shares.
export const scrap = Fn(([id, corner, pick, clock, focus]: Shade[]) => {
  const drift = vec3(0).toVar()
  const size = vec2(0).toVar()
  const sway = float(0).toVar(),
    share = float(0).toVar()
  const flies = (way: Shade, span: Shade, swing: number, part: number | Shade) => () => {
    drift.assign(way)
    size.assign(span)
    sway.assign(swing)
    share.assign(part)
  }
  const grown = (least: number, more: Shade): Shade => vec2(more.add(least))
  byClimate({
    ...each(
      ['wind'],
      flies(vec3(0, -0.25, 0), vec2(pick.mul(0.05).add(0.05), pick.mul(0.03).add(0.03)), 0.7, 0.34),
    ),
    ...each(['storm'], flies(vec3(-5.5, -21, 2), vec2(0.044, 0.7), 0, 1)),
    ...each(['lean'], flies(vec3(0.05, -0.09, 0.04), grown(0.024, pick.mul(0.022)), 0.2, 0.3)),
    ...each(
      ['echo', 'lane'],
      flies(vec3(0.07, -0.05, 0.05), grown(0.028, pick.mul(0.022)), 0.16, select(is('echo'), 0.7, 0.2)),
    ),
    ...each(
      ['float'],
      flies(
        vec3(0.12, pick.mul(pick).mul(1.5).add(0.7), -0.08),
        grown(0.035, pick.mul(pick).mul(pick).mul(0.14)),
        0.3,
        0.5,
      ),
    ),
    ...each(
      ['dark'],
      flies(vec3(0.12, pick.mul(-0.3).sub(0.4), 0.08), grown(0.05, pick.mul(0.05)), 0.5, 0.35),
    ),
    ...each(['furnace'], flies(vec3(0.5, pick.add(1.5), -0.3), grown(0.13, pick.mul(0.07)), 0.45, 0.55)),
    ...each(
      ['overgrowth'],
      flies(
        vec3(0.7, pick.mul(-0.3).sub(0.34), 0.36),
        vec2(pick.mul(0.035).add(0.05), pick.mul(0.05).add(0.09)),
        0.8,
        0.42,
      ),
    ),
    ...each(
      ['vivid'],
      flies(vec3(0.12, pick.mul(0.5).add(0.5), 0.08), grown(0.05, pick.mul(pick).mul(0.07)), 0.3, 0.34),
    ),
    ...each(
      ['freeze'],
      flies(vec3(-1.3, pick.negate().sub(1.25), 0.5), grown(0.075, pick.mul(0.075)), 0.5, 1),
    ),
    ...each(['flood'], flies(vec3(0.2, -1, 0.1).mul(9), vec2(0.044, 0.4), 0, 0.5)),
  })
  const seed = vec3(hash(id.add(1)), hash(id.add(41)), hash(id.add(97)))
  const p = seed.mul(BOX).add(drift.mul(clock)).toVar()
  If(is('wind'), () => {
    p.xz.addAssign(carried.mul(pick.mul(1.6).add(3.4)))
  })
  p.x.addAssign(sway.mul(sin(clock.mul(1.3).add(id))))
  p.z.addAssign(sway.mul(cos(clock.mul(1.1).add(id.mul(1.7)))))
  const least = focus.sub(vec3(BOX.x.mul(0.5), 0.5, BOX.z.mul(0.5))).toVar()
  p.assign(least.add(mod(p.sub(least), BOX)))
  // A blast scatters what drifts and only nudges what falls hard.
  p.addAssign(
    blown(p.xz)
      .mul(exp(p.y.mul(-0.1)))
      .mul(is('storm').or(is('flood')).select(0.3, 1)),
  )
  // Ease in and out at the walls of the box, so nothing pops.
  const wall = min(p.sub(least), least.add(BOX).sub(p)).toVar()
  const fade = smoothstep(0, 2, min(wall.x, wall.z)).mul(smoothstep(0, 1.2, wall.y))
  const gone = hash(id.add(13)).greaterThan(share).or(weather.lessThan(0.5))
  const shows = gone.select(0, fade).toVar()
  const [side, up, back] = [0, 1, 2].map((i) => cameraViewMatrix.element(i))
  const right = vec3(side.x, up.x, back.x),
    top = vec3(side.y, up.y, back.y)
  If(is('flood').or(is('storm')), () => {
    // A streak pointing down would show its back.
    p.addAssign(right.mul(corner.x.mul(size.x)).sub(normalize(drift).mul(corner.y.mul(size.y))))
  }).Else(() => {
    const a = is('float')
      .select(0, clock.mul(pick.sub(0.5)).mul(3).add(id))
      .toVar()
    const q = corner.mul(size).toVar()
    p.addAssign(right.mul(q.x.mul(cos(a)).sub(q.y.mul(sin(a)))))
    p.addAssign(top.mul(q.x.mul(sin(a)).add(q.y.mul(cos(a)))))
  })
  return vec4(p, shows)
})

// The ink of a scrap, `at` being the place on it from -1 to 1.
export const scrapInk = Fn(([at, pick]: Shade[]) => {
  const r = length(at).toVar()
  const ink = vec4(0).toVar()
  const falls = (edge: [number, number], x: Shade): Shade => smoothstep(edge[0], edge[1], x).oneMinus()
  const inked = (draw: () => [color: Shade, alpha: Shade]) => () => {
    const [color, alpha] = draw()
    ink.assign(vec4(color, alpha))
  }
  const streak = at.x.abs().oneMinus().mul(at.y.mul(at.y).oneMinus())
  byClimate({
    ...each(
      ['wind'],
      inked(() => {
        // Torn flakes of gold leaf, and down.
        const gold = step(0.55, pick)
        const torn = max(at.x.abs(), at.y.abs().add(sin(at.x.mul(5).add(pick.mul(9))).mul(0.2)))
        return [mix(vec3(1, 0.97, 0.93), vec3(0.93, 0.68, 0.26), gold), falls([0.7, 0.9], torn).mul(0.85)]
      }),
    ),
    ...each(
      ['storm'],
      inked(() => [vec3(0.2, 0.24, 0.46), streak.mul(0.8)]),
    ),
    ...each(
      ['lean'],
      inked(() => [
        mix(vec3(0.62, 0.5, 0.26), vec3(0.96, 0.84, 0.5), step(0.55, pick)),
        falls([0.5, 1], r).mul(0.75),
      ]),
    ),
    ...each(
      ['echo', 'lane'],
      inked(() => [
        mix(vec3(0.5, 0.5, 0.6), vec3(0.93, 0.92, 0.96), step(0.4, pick)),
        falls([0.55, 1], r).mul(0.7),
      ]),
    ),
    ...each(
      ['float'],
      inked(() => {
        // A bubble is a bright rim, a glint and almost nothing between.
        const rim = smoothstep(0.62, 0.84, r)
          .mul(falls([0.9, 1], r))
          .toVar()
        const glint = falls([0.12, 0.24], length(at.sub(vec2(-0.36, 0.4)))).toVar()
        const under = falls([0.1, 0.2], r.sub(0.62).abs()).mul(smoothstep(0.2, 0.8, dot(at, vec2(0.6, -0.7))))
        return [
          mix(vec3(0.55, 0.86, 0.92), vec3(0.97, 1, 1), max(glint, rim.mul(0.6))),
          max(max(rim.mul(0.85), glint), max(under.mul(0.4), step(1, r).oneMinus().mul(0.1))),
        ]
      }),
    ),
    ...each(
      ['dark'],
      inked(() => [vec3(0.3, 0.29, 0.37), falls([0.5, 0.9], r).mul(0.6)]),
    ),
    ...each(
      ['furnace'],
      inked(() => {
        // A hot heart in a soft glow, and a few dead flakes of soot.
        const dead = step(0.78, pick)
        const heart = falls([0.2, 0.42], r).toVar()
        return [
          mix(mix(vec3(1, 0.38, 0.1), vec3(1, 0.9, 0.55), heart), vec3(0.2, 0.13, 0.16), dead),
          mix(max(heart, pow(max(0, r.oneMinus()), 1.5).mul(0.5)), falls([0.4, 0.5], r).mul(0.8), dead),
        ]
      }),
    ),
    ...each(
      ['overgrowth'],
      inked(() => {
        const d = length(vec2(at.x.mul(at.y.mul(0.7).add(1.5)), at.y))
        const leaf = mix(vec3(0.66, 0.72, 0.4), vec3(0.88, 0.86, 0.66), step(0.6, pick))
        const vein = falls([0.05, 0.14], at.x.abs()).mul(0.45).oneMinus()
        return [leaf.mul(vein), falls([0.82, 0.96], d).mul(0.8)]
      }),
    ),
    ...each(
      ['vivid'],
      inked(() => {
        // Beads of paint, each with a window of light on it.
        const hue = fract(pick.mul(7)).toVar()
        const paint = hue
          .lessThan(0.25)
          .select(
            vec3(0.42, 0.62, 0.72),
            hue
              .lessThan(0.5)
              .select(
                vec3(0.78, 0.5, 0.44),
                hue.lessThan(0.75).select(vec3(0.82, 0.76, 0.48), vec3(0.5, 0.68, 0.46)),
              ),
          )
        const round = paint.mul(smoothstep(0.5, 0.92, r).mul(0.45).oneMinus())
        return [
          mix(round, vec3(0.98), falls([0.16, 0.26], length(at.sub(vec2(-0.3, 0.36))))),
          falls([0.86, 0.98], r).mul(0.8),
        ]
      }),
    ),
    ...each(
      ['freeze'],
      inked(() => {
        const a = mod(atan(at.y, at.x).add(0.5236), 1.0472).sub(0.5236)
        const arm = r.mul(sin(a)).abs()
        const flake = max(falls([0.09, 0.17], arm), falls([0.2, 0.3], r))
        return [
          mix(vec3(0.42, 0.55, 0.74), vec3(0.97, 0.99, 1), smoothstep(0.55, 0.8, r).mul(0.8).oneMinus()),
          falls([0.85, 0.98], r)
            .mul(0.92)
            .mul(mix(1, flake, step(0.45, pick))),
        ]
      }),
    ),
    ...each(
      ['flood'],
      inked(() => [vec3(0.18, 0.4, 0.6), streak.mul(0.75)]),
    ),
  })
  return ink
})

// Flat scraps of ink on the wind: drips, flakes, seeds, cinders and rain. All
// of it moves on the graphics card. None of it glows, because only magic does.
function scraps<U extends { clock: Shade; focus: Shade }>(uniforms: U) {
  const picked = varyingProperty('float', 'scrapPick'),
    shown = varyingProperty('float', 'scrapFade')
  const at = positionGeometry.xy
  return new Drawn(uniforms, {
    transparent: true,
    depthWrite: false,
    vertexNode: Fn(() => {
      const id = float(instanceIndex).toVar()
      const pick = hash(id.add(7)).toVar()
      const spot = scrap(id, at, pick, uniforms.clock, uniforms.focus).toVar()
      picked.assign(pick)
      shown.assign(spot.w)
      const seen = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(spot.xyz, 1))
      return spot.w.greaterThan(0).select(seen, vec4(2, 2, 2, 1))
    })(),
    fragmentNode: Fn(() => {
      const ink = scrapInk(at, picked).toVar()
      return vec4(ink.rgb, ink.a.mul(shown))
    })(),
  })
}

export class Air {
  private uniforms = { weather, carried, clock: uniform(0), focus: uniform(new Vector3()) }
  readonly mesh = new InstancedMesh(new PlaneGeometry(2, 2), scraps(this.uniforms), COUNT)

  private readonly wind = new Vector2()

  constructor() {
    const still = new Matrix4()
    for (let i = 0; i < COUNT; i++) this.mesh.setMatrixAt(i, still)
    this.mesh.frustumCulled = false
    // Under the warnings and the seat marks, which must stay clean.
    this.mesh.renderOrder = 5.5
  }

  update(dt: number, game: Game, focus: Vector3, high: boolean, calm: boolean) {
    // The air changes with the skyline, halfway up the ride.
    const place = whereabouts(game)
    const climate = place && CLIMATES[place]
    weather.value = climate ? FORECAST.indexOf(climate) + 1 : 0
    glazed.value = climate === 'freeze' || mods(game).ice ? 1 : 0
    this.mesh.visible = weather.value > 0
    this.mesh.count = high && !calm ? COUNT : COUNT >> 2
    this.uniforms.clock.value += dt * (calm ? 0.25 : 1)
    this.uniforms.focus.value.copy(focus)
    if (climate !== 'wind') return
    const { x, z } = gale(game)
    const k = 1 - Math.exp(-1.6 * dt)
    this.wind.x += (x - this.wind.x) * k
    this.wind.y += (z - this.wind.y) * k
    carried.value.addScaledVector(this.wind, dt * (calm ? 0.25 : 1))
  }
}

// Drops falling on each square metre of water in a second.
export const rainfall = () =>
  weather.value === FORECAST.indexOf('flood') + 1
    ? 0.5
    : weather.value === FORECAST.indexOf('storm') + 1
      ? 2.2
      : 0

// `grit` at the four corners of every cell, one in each channel, so that a
// patch of noise takes one read instead of four rolls of the dice.
const GRAIN = 512
function grains() {
  const fract = (v: number) => v - Math.floor(v)
  const rolls = new Uint8Array(GRAIN * GRAIN)
  for (let j = 0, i = 0; j < GRAIN; j++)
    for (let k = 0; k < GRAIN; k++, i++) {
      // The upper half of the sheet stands for the cells below zero.
      const x = fract((k < GRAIN / 2 ? k : k - GRAIN) * 0.1031)
      const y = fract((j < GRAIN / 2 ? j : j - GRAIN) * 0.1031)
      const mixed = x * (y + 33.33) + y * (x + 33.33) + x * (x + 33.33)
      rolls[i] = Math.round(255 * fract((x + y + 2 * mixed) * (x + mixed)))
    }
  const corners = new Uint8Array(rolls.length * 4)
  for (let j = 0, i = 0; j < GRAIN; j++) {
    const row = j * GRAIN,
      below = ((j + 1) % GRAIN) * GRAIN
    for (let k = 0; k < GRAIN; k++) {
      const next = (k + 1) % GRAIN
      corners[i++] = rolls[row + k]
      corners[i++] = rolls[row + next]
      corners[i++] = rolls[below + k]
      corners[i++] = rolls[below + next]
    }
  }
  const map = new DataTexture(corners, GRAIN, GRAIN)
  map.needsUpdate = true
  return map
}
// Drawn once, when the first shader asks for it. All of them share it.
let grain: DataTexture | undefined

const grit = Fn(([p]: [Shade]) => {
  const q = fract(p.xyx.mul(0.1031)).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
}).setLayout({ name: 'grit', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
const patches = Fn(([p]: [Shade]) => {
  const i = floor(p).toVar()
  const f = p.sub(i).toVar()
  f.assign(f.mul(f).mul(f.mul(-2).add(3)))
  const c = textureLoad((grain ??= grains()), ivec2(i).bitAnd(ivec2(GRAIN - 1))).toVar()
  return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y)
})

const gray = (c: Shade): Shade => dot(c, vec3(0.3, 0.59, 0.11))
const brightest = (c: Shade): Shade => max(c.r, max(c.g, c.b))

// What a climate has to draw with: the stone, the place, the joint, the time,
// two sizes of noise and the width of a pixel in metres.
type Ground = Record<'stone' | 'p' | 'seam' | 'clock' | 'broad' | 'fine' | 'px', Shade>
// Each gives the color of the ground, and its sheen in w.
type Look = (ground: Ground) => Shade

// How the ground rises and falls, over metres.
const swell = (p: Shade): Shade =>
  patches(p.mul(0.31))
    .mul(0.7)
    .add(patches(p.mul(0.93).add(7)).mul(0.3))
// How far under the brim of a rain puddle a point of the paving lies.
const LOW = { flood: 0.53, storm: 0.6 }
export const inPuddle = (p: Shade): Shade => swell(p).sub(select(is('flood'), LOW.flood, LOW.storm))

// Standing water. It lies in the low places and in the joints, darkens the
// stone around it and holds a picture of the sky and of whoever stands there.
const standing: Look = ({ stone, p, seam, clock, broad, px }) => {
  const either = (flood: number | Shade, storm: number | Shade): Shade => select(is('flood'), flood, storm)
  const level = broad
    .add(smoothstep(0, 0.16, seam).oneMinus().mul(0.1))
    .sub(either(LOW.flood, LOW.storm))
    .toVar()
  // Measured before the branch. WebGPU won't compare neighbors inside one.
  const slope = vec2(dFdx(level), dFdy(level).negate()).div(px).toVar()
  const damp = smoothstep(-0.07, 0, level).toVar()
  const puddle = smoothstep(-0.004, max(0.02, px.mul(0.6)), level).toVar()
  const dry = stone.mul(either(0.96, 0.9)).toVar()
  const ground = vec4(dry, 0).toVar()
  If(damp.greaterThan(0), () => {
    const cell = p.mul(1.3).toVar()
    const id = floor(cell).toVar()
    const beat = fract(clock.mul(either(0.55, 1.25)).add(grit(id).mul(9))).toVar()
    const drop = fract(cell)
      .sub(0.5)
      .add(
        vec2(grit(id.add(3)), grit(id.add(5)))
          .sub(0.5)
          .mul(0.5),
      )
      .toVar()
    const from = length(drop).toVar()
    const wave = from.sub(beat.mul(0.4)).toVar()
    const tilt = drop
      .div(max(from, 0.01))
      .mul(sin(wave.mul(62)))
      .mul(exp(wave.abs().mul(-17)))
      .mul(beat.oneMinus())
      .mul(0.42)
      .toVar()
    tilt.addAssign(
      vec2(patches(p.mul(2.3).add(clock.mul(0.45))), patches(p.mul(2.3).add(vec2(9, 4)).sub(clock.mul(0.4))))
        .sub(0.5)
        .mul(0.13),
    )
    // The brim is rounded, so it catches the light all the way around.
    tilt.addAssign(smoothstep(0, 0.03, level).oneMinus().mul(0.5).mul(slope))
    const eye = normalize(cameraPosition.sub(vec3(p.x, 0, p.y))).toVar()
    const n = normalize(vec3(tilt.x.negate(), 1, tilt.y.negate())).toVar()
    const sky = reflect(eye.negate(), n).toVar()
    const up = sky.xz.div(max(0, sky.y).add(0.3)).mul(2.4).toVar()
    const cloud = smoothstep(
      0.36,
      0.68,
      patches(up)
        .mul(0.65)
        .add(patches(up.mul(2.7).add(3)).mul(0.35)),
    )
    const image = mix(
      either(vec3(0.33, 0.5, 0.66), vec3(0.25, 0.27, 0.38)),
      either(vec3(0.9, 0.94, 0.97), vec3(0.8, 0.8, 0.92)),
      cloud,
    )
    const mirrored = pow(clamp(dot(eye, n), 0, 1).oneMinus(), 3)
      .mul(0.73)
      .add(0.27)
    const glint = pow(max(0, dot(sky, normalize(vec3(-0.25, 0.8, -0.56)))), 260)
    const soaked = stone.mul(either(vec3(0.74, 0.78, 0.82), vec3(0.66, 0.66, 0.73))).toVar()
    // Bodies are darker than the sky, so they need a firmer print to be seen.
    const court = mirroredAt(p, tilt).toVar()
    const water = mix(soaked.mul(0.86), image, mirrored).add(glint.mul(0.5))
    const wet = mix(water, court.rgb, court.a.mul(0.5).mul(puddleMirror.strength))
    ground.assign(vec4(mix(mix(dry, soaked, damp), wet, puddle), puddle.mul(0.5)))
  })
  return ground
}

// Rime grows in from the joints in needles, thicker where the air pools.
const rimed: Look = ({ stone, p, seam, broad, fine }) => {
  const reach = smoothstep(0.4, 0.8, broad).mul(0.46).add(0.08)
  const needle = patches(vec2(p.x.add(p.y).mul(7), p.x.sub(p.y).mul(2.1)))
    .mul(0.55)
    .add(fine.mul(0.45))
    .toVar()
  const grown = smoothstep(-0.07, 0.07, reach.mul(needle.add(0.42)).sub(seam)).toVar()
  // Where the floor has its color back, frost thins and takes that color, so
  // a colored band still reads as one shape across the slabs.
  const high = brightest(stone).toVar()
  const low = min(stone.r, min(stone.g, stone.b))
  const thin = smoothstep(0.05, 0.2, high.sub(low).div(max(0.05, high)))
    .mul(0.7)
    .oneMinus()
    .toVar()
  const rime = grown.mul(thin).toVar()
  const edge = grown.mul(grown.oneMinus()).mul(4).mul(thin)
  const frost = mix(vec3(0.69, 0.8, 0.9), vec3(0.94, 0.97, 1), smoothstep(0.3, 0.62, needle)).mul(
    mix(vec3(1), stone.div(max(0.15, gray(stone))), 0.75),
  )
  const cold = mix(stone.mul(vec3(0.86, 0.92, 1)), frost, rime.mul(0.68))
  return vec4(mix(cold, vec3(0.27, 0.36, 0.52), edge.mul(0.2)), rime.mul(0.22))
}

// Moss keeps to the joints and spreads where it is damp.
const mossy: Look = ({ stone, p, seam, broad, fine }) => {
  const reach = smoothstep(0.5, 0.8, broad).mul(0.62).add(0.02).toVar()
  const edge = reach.mul(fine.mul(1.1).add(0.35)).sub(seam).toVar()
  const moss = smoothstep(-0.015, 0.02, edge)
  // Round tufts, lit from the same side as the stone.
  const tuft = p.mul(4.3).add(vec2(fine, broad).mul(1.4)).toVar()
  const root = floor(tuft).toVar()
  const at = tuft
    .sub(root)
    .sub(0.5)
    .add(
      vec2(grit(root), grit(root.add(9)))
        .sub(0.5)
        .mul(0.4),
    )
    .toVar()
  const crown = smoothstep(0.2, 0.42, length(at)).oneMinus()
  const lit = smoothstep(0, 0.3, crown.mul(0.5).sub(at.x.add(at.y).mul(0.7)))
  const green = mix(vec3(0.3, 0.35, 0.27), vec3(0.55, 0.6, 0.44), lit)
  const rim = smoothstep(0, 0.03, edge.abs()).oneMinus()
  const grown = mix(stone, green, moss.mul(0.8))
  return vec4(mix(grown, vec3(0.1, 0.12, 0.11), rim.mul(0.5).mul(step(0.06, reach))), 0)
}

// Spills of paint with a skin on them that never set. They have rounded
// brims and folds of a second shade, and are nearly drained of color.
const spilled: Look = ({ stone, p, clock, broad, px }) => {
  const level = broad
    .add(sin(p.x.mul(1.9).add(sin(p.y.mul(1.3)))).mul(0.035))
    .sub(0.6)
    .toVar()
  const w = max(0.012, px.mul(0.5)).toVar()
  const spill = smoothstep(w.negate(), w, level).toVar()
  const shadow = smoothstep(0, 0.05, level.negate()).oneMinus()
  const brim = smoothstep(0, 0.045, level).oneMinus().toVar()
  const q = p
    .mul(0.8)
    .add(vec2(sin(p.y.mul(1.1)), cos(p.x.mul(0.9))))
    .toVar()
  const fold = sin(
    q.x
      .mul(2.1)
      .add(sin(q.y.mul(1.7)).mul(1.6))
      .add(sin(clock.mul(0.25)).mul(0.4)),
  )
  const which = patches(p.mul(0.12).add(20))
  const pot = mix(vec3(0.62, 0.72, 0.74), vec3(0.76, 0.68, 0.74), smoothstep(0.42, 0.58, which)).toVar()
  const skin = mix(pot, pot.mul(1.17), smoothstep(-0.12, 0.12, fold))
  const tilt = vec2(dFdx(level), dFdy(level).negate()).div(px)
  const lit = clamp(dot(normalize(vec3(tilt.mul(-2), 1)), normalize(vec3(-0.45, 0.5, 0.75))), 0, 1).toVar()
  const round = skin
    .mul(mix(1, lit.mul(0.5).add(0.72), brim))
    .add(brim.mul(0.3).mul(smoothstep(0.86, 0.97, lit)))
  return vec4(mix(stone.mul(mix(1, 0.74, shadow.mul(0.8))), round, spill.mul(0.9)), spill.mul(0.4))
}

// Long boards under wax. Broken streaks of light lie along them, and the
// odd scuff shows which way things slide.
const waxed: Look = ({ stone, p, broad, px }) => {
  const board = p.x.mul(1.9).toVar()
  const plank = floor(board).toVar()
  const across = board.sub(plank).toVar()
  const run = p.y
    .mul(0.21)
    .add(grit(vec2(plank, 3)).mul(7))
    .toVar()
  const along = fract(run).toVar()
  const gap = min(min(across, across.oneMinus()).div(1.9), min(along, along.oneMinus()).div(0.21))
  const streaks = patches(vec2(p.x.mul(17), p.y.mul(0.9).add(plank.mul(5))))
    .mul(0.6)
    .add(patches(vec2(p.x.mul(41), p.y.mul(2.1))).mul(0.4))
  const wood = stone
    .mul(mix(vec3(0.8, 0.76, 0.71), vec3(0.99, 0.95, 0.9), grit(vec2(plank, floor(run)))))
    .mul(streaks.mul(0.16).add(0.9))
  const gloss = smoothstep(
    0.5,
    0.72,
    patches(vec2(p.x.mul(0.9).add(p.y.mul(0.12)), p.y.mul(0.13).add(2))),
  ).toVar()
  const scuff = smoothstep(0.74, 0.8, patches(vec2(p.x.mul(6), p.y.mul(0.35).add(9)))).mul(step(0.5, broad))
  const shine = mix(wood, vec3(1, 0.98, 0.94), gloss.mul(0.3).add(scuff.mul(0.16)))
  const joint = smoothstep(0.012, px.mul(0.6).add(0.03), gap).oneMinus()
  return vec4(mix(shine, vec3(0.2, 0.16, 0.16), joint.mul(0.6)), gloss.mul(0.4).add(0.28))
}

// Dry as blotting paper. Faint feint lines run across every slab, and old
// sums have soaked in and been rubbed out.
const blotted: Look = ({ stone, p, seam, broad, fine }) => {
  const width = max(length(fwidth(p)), 0.001)
  const line = fract(p.y.div(0.62)).sub(0.5).abs().mul(0.62)
  const feint = smoothstep(0.012, width.add(0.028), float(0.31).sub(line)).oneMinus()
  const blot = smoothstep(0.66, 0.76, broad.add(fine.sub(0.5).mul(0.1)))
  const dry = smoothstep(0.3, 0.7, fine)
  const leaf = mix(
    mix(stone, stone.mul(vec3(1.05, 1.03, 0.95)), dry.mul(0.5)),
    vec3(0.46, 0.6, 0.66),
    feint.mul(0.34).mul(smoothstep(0.02, 0.12, seam)),
  ).toVar()
  return vec4(mix(leaf, leaf.mul(vec3(0.8, 0.8, 0.87)), blot.mul(0.4)), 0)
}

// Sand has come in over the paving. It lies in ripples and fills the joints.
// The net of light over it is the sun's. See stageLight.ts.
const sanded: Look = ({ stone, p, seam, broad, fine, px }) => {
  const drifts = smoothstep(0.44, 0.66, broad.add(smoothstep(0, 0.2, seam).oneMinus().mul(0.08)))
  const comb = p.y
    .mul(4.6)
    .add(sin(p.x.mul(0.8).add(broad.mul(2))).mul(1.3))
    .add(sin(p.x.mul(2.1)).mul(0.6))
  const ripple = sin(comb).mul(0.5).add(0.5)
  const crest = smoothstep(0.62, 0.95, ripple).mul(smoothstep(0.12, 0.5, px).oneMinus())
  // Where the floor has its color back, the sand takes some of it.
  const high = brightest(stone).toVar()
  const sand = mix(vec3(0.72, 0.7, 0.6), vec3(0.93, 0.91, 0.8), crest.mul(0.7).add(fine.mul(0.3))).mul(
    mix(vec3(1), stone.div(max(0.1, high)), 0.5),
  )
  const color = mix(stone.mul(vec3(0.8, 0.93, 0.95)), sand.mul(high.mul(0.38).add(0.62)), drifts.mul(0.8))
  // Everything down here is seen through a few metres of blue.
  return vec4(color.mul(vec3(0.85, 0.96, 0.94)), 0)
}

// White marble with a gold thread in it. Cloud blows across the floor and
// lies thick in the joints, in the same flat tones as the banks outside.
const clouded: Look = ({ stone, p, seam, clock, fine, px }) => {
  const warp = vec2(patches(p.mul(0.5).add(3)), patches(p.mul(0.5).add(11)))
  const vein = patches(p.mul(0.42).add(warp.mul(2.1)))
    .sub(0.5)
    .abs()
    .toVar()
  const thread = smoothstep(0, px.mul(0.25).add(0.012), vein)
    .oneMinus()
    .mul(smoothstep(0.45, 0.6, patches(p.mul(0.7).add(5))))
  const marble = mix(
    mix(vec3(gray(stone)), stone, 0.8).mul(
      mix(1.06, 0.95, smoothstep(0.02, 0.16, vein).mul(0.6).add(fine.mul(0.3))),
    ),
    vec3(0.86, 0.66, 0.33),
    thread.mul(0.7),
  )
  // It goes exactly as fast as the pools do.
  const run = p.sub(carried).toVar()
  const blows = vec2(run.x.mul(0.22), run.y.mul(0.32).add(sin(run.x.mul(0.3)).mul(0.4))).toVar()
  const curl = vec2(clock.mul(0.05), clock.mul(-0.04).add(4)).toVar()
  const wisp = patches(blows.mul(5.1).add(9)).mul(0.12).toVar()
  const bank = (at: Shade): Shade =>
    patches(at)
      .mul(0.6)
      .add(patches(at.mul(2.3).add(curl)).mul(0.28))
      .add(wisp)
  const h = bank(blows)
    .add(smoothstep(0, 0.3, seam).oneMinus().mul(0.16))
    .add(0.01)
    .toVar()
  const up = bank(blows.add(vec2(0.12, -0.07)).toVar())
  const w = max(0.008, fwidth(h)).toVar()
  const above = h.sub(0.6).toVar()
  const body = smoothstep(w.negate(), w, above)
  const lit = smoothstep(-0.02, 0.02, h.sub(up).add(0.012))
  const rim = smoothstep(w, w.mul(2).add(0.012), above.abs()).oneMinus()
  const cloud = mix(
    mix(vec3(0.82, 0.75, 0.93), vec3(1.12, 1.07, 1.02), max(lit, smoothstep(0.02, 0.1, above))),
    vec3(0.66, 0.55, 0.78),
    rim.mul(0.6),
  )
  return vec4(mix(marble, cloud, body.mul(0.92)), 0)
}

// Soot lies in drifts and in the joints. Feet have kept the middle of each
// slab clean, with a few long scuffs.
const sooty: Look = ({ stone, p, seam, broad, fine }) => {
  const drift = smoothstep(0.42, 0.74, broad.add(fine.sub(0.5).mul(0.16)))
  const joint = smoothstep(0.03, fine.mul(0.2).add(0.16), seam).oneMinus()
  const scuff = smoothstep(0.76, 0.82, patches(vec2(p.x.mul(1.1).add(p.y.mul(0.8)), p.y.sub(p.x).mul(6))))
  const soot = max(drift.mul(0.5), joint.mul(0.62)).mul(scuff.mul(0.7).oneMinus())
  return vec4(mix(stone.mul(vec3(1, 0.97, 0.93)), stone.mul(vec3(0.36, 0.34, 0.39)), soot), 0)
}

// Dust that a note once shook into lines, a figure to every few slabs.
// It stays grayer than any warning and never closes into a ring of color.
const dusted: Look = ({ stone, p, seam, broad, fine, px }) => {
  const cell = p.div(5.6).toVar()
  const id = floor(cell).toVar()
  const part = cell.sub(id).toVar()
  const q = part.sub(0.5).mul(3.14159).mul(2).toVar()
  const n = floor(grit(id).mul(2)).add(1).toVar()
  const m = n
    .add(1)
    .add(floor(grit(id.add(5)).mul(2)))
    .toVar()
  const wave = cos(n.mul(q.x))
    .mul(cos(m.mul(q.y)))
    .sub(cos(m.mul(q.x)).mul(cos(n.mul(q.y))))
    .toVar()
  const line = wave.abs().div(max(0.35, length(vec2(dFdx(wave), dFdy(wave))).div(max(px, 0.0001))))
  // Each figure thins out before the next one starts, which has other lines.
  const rim = part.sub(0.5).abs().oneMinus().sub(0.5).toVar()
  const dust = smoothstep(fine.mul(0.05).add(0.02), fine.mul(0.09).add(0.07).add(px), line)
    .oneMinus()
    .mul(smoothstep(0.3, 0.52, broad))
    .mul(smoothstep(0.02, 0.15, min(rim.x, rim.y).add(fine.sub(0.5).mul(0.05))))
  const settled = smoothstep(0, 0.2, seam).oneMinus().mul(fine).mul(0.5)
  const quiet = mix(stone, gray(stone).mul(vec3(0.94, 0.95, 1.03)), 0.6).mul(0.8)
  return vec4(mix(quiet, vec3(0.86, 0.86, 0.9), max(dust.mul(0.85), settled.mul(0.5))), 0)
}

// Heat shows in the joints, and soot settles away from them.
const heated: Look = ({ stone, seam, clock, broad }) => {
  const pulse = sin(clock.mul(1.1).add(broad.mul(11)))
    .mul(0.4)
    .add(0.6)
  const hot = smoothstep(0.36, 0.58, broad).toVar()
  const alight = hot.mul(pulse).toVar()
  const joint = smoothstep(hot.mul(0.09).add(0.03), hot.mul(0.13).add(0.05), seam).oneMinus()
  const heart = smoothstep(0.02, hot.mul(0.07).add(0.06), seam).oneMinus().mul(alight)
  const glow = smoothstep(0.03, 0.34, seam).oneMinus().mul(alight)
  const soot = smoothstep(0.46, 0.72, broad).mul(0.36)
  const color = stone
    .mul(mix(vec3(1), vec3(0.52, 0.47, 0.47), soot))
    .mul(vec3(1, 0.98, 0.95))
    .add(vec3(0.34, 0.1, 0.015).mul(glow))
  return vec4(mix(color, mix(vec3(0.42, 0.08, 0.05), vec3(1.9, 0.95, 0.22), heart), joint.mul(0.9)), 0)
}

// What the weather does to bare paving, as a color with its sheen in w. Quiet
// and grayed, because full color on the ground means live magic. `seam` is 0 at
// the joint between two slabs.
//
// It measures how fast things change from pixel to pixel. Call it outside any
// branch that neighboring pixels could take differently.
export const weathered = Fn(([stone, p, seam, clock]: Shade[]) => {
  const ground = vec4(stone, 0).toVar()
  If(weather.greaterThanEqual(0.5), () => {
    const broad = swell(p).toVar()
    const fine = patches(p.mul(3.7))
      .mul(0.6)
      .add(patches(p.mul(9.1)).mul(0.4))
      .toVar()
    const px = max(0.004, fwidth(p.x).add(fwidth(p.y))).toVar()
    const drawn = (look: Look) => () => {
      ground.assign(look({ stone, p, seam, clock, broad, fine, px }))
    }
    byClimate({
      ...each(['flood', 'storm'], drawn(standing)),
      ...each(['freeze'], drawn(rimed)),
      ...each(['overgrowth'], drawn(mossy)),
      ...each(['vivid'], drawn(spilled)),
      ...each(['lane'], drawn(waxed)),
      ...each(['lean'], drawn(blotted)),
      ...each(['float'], drawn(sanded)),
      ...each(['wind'], drawn(clouded)),
      ...each(['dark'], drawn(sooty)),
      ...each(['echo'], drawn(dusted)),
      ...each(['furnace'], drawn(heated)),
    })
  })
  return ground
})
