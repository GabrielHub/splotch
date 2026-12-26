import { Color, Vector4 } from 'three'
import {
  attribute,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  modelWorldMatrixInverse,
  normalGeometry,
  normalize,
  normalView,
  normalWorld,
  positionGeometry,
  positionWorld,
  pow,
  reflect,
  sign,
  sin,
  smoothstep,
  sqrt,
  step,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { joints } from './rig.ts'
import { turn, wornList, wornNumbers, wornValue, type Shade, toEye } from './shade.ts'
import { forged, metal, rainbow, scratched, ShineLight, shone } from './shine.ts'
import { underRim, underSky } from './skyLight.ts'
import { spellFill } from './spellMap.ts'
import { PlainLambert } from './stock.ts'
import { gloomed, sunlight, sunlightAt, sunwardInView } from './sunlight.ts'
import { visorLight } from './visor.ts'
import { FINISHES } from './wardrobe.ts'

const CORES = 6
const SLOTS = 13
const palette = wornList(
  'palette',
  Array.from({ length: SLOTS }, () => new Color()),
  'color',
)
const cores = wornList(
  'cores',
  Array.from({ length: CORES }, () => new Vector4()),
  'vec4',
)
const dyes = wornList(
  'dyes',
  Array.from({ length: CORES }, () => new Color()),
  'color',
)
const [
  finish,
  brim,
  hitFlash,
  shock,
  scorch,
  heat,
  wet,
  dampCloth,
  burntCloth,
  power,
  jelly,
  dotsToUnit,
  eyes,
] = wornNumbers(
  'finish',
  'brim',
  'hitFlash',
  'shock',
  'scorch',
  'heat',
  'wet',
  'dampCloth',
  'burntCloth',
  'power',
  'jelly',
  'grain',
  'eyes',
)
const pigment = wornValue('pigment', new Color())

// Worked out at each corner of the mesh.
const art = attribute('art', 'vec3') as Shade
const code = int(art.x.add(0.5))
const slotAt = code.mod(16)
const paint = varying(palette.element(slotAt), 'paint') as Shade
const printData = varying(vec3(float(slotAt), art.yz), 'printData') as Shade
const rest = varying(positionGeometry, 'rest') as Shade
const lens = varying(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz, 'lens') as Shade
const bone = float((attribute('skinIndex', 'uvec4') as Shade).y)
const fitted = varying(
  step(joints.indexOf('coat') - 0.5, bone).mul(step(bone, joints.indexOf('sleeveR') + 0.5)),
  'fitted',
) as Shade
// Per-facet planar projection in bind space keeps the dots registered
// to the surface as the fighter moves or changes screen size.
const printCoord = varying(
  Fn(() => {
    const n = normalGeometry.abs().toVar()
    const facing = code.div(16).toVar()
    const steepest = n.x
      .greaterThan(n.z)
      .and(n.x.greaterThan(n.y))
      .select(int(1), n.y.greaterThan(n.z).select(int(2), int(3)))
    facing.assign(facing.equal(0).select(steepest, facing))
    const p = positionGeometry
    const plane = facing.equal(1).select(p.zy, facing.equal(2).select(p.xz, p.xy))
    return turn(0.866, 0.5, -0.5, 0.866).mul(plane).mul(dotsToUnit)
  })(),
  'printCoord',
) as Shade

const PEARL = FINISHES.indexOf('Pearl'),
  FOIL = FINISHES.indexOf('Foil')
// How far along the weapon a point is, and across it. See `fromGlove` in arsenal.ts.
const reach = dot(rest, vec3(-0.6, -0.8, 0))
const width = dot(rest, vec3(0.8, -0.6, 0.35))
const STEEL = 9,
  // Steel on a creature, and the glass of a visor.
  DARK = 6
const steely = (slot: Shade): Shade => slot.equal(STEEL).or(slot.equal(DARK))

const speck = (n: Shade) => fract(sin(n.mul(91.7)).mul(437.58))
// The color of a dyed part under its finish, and how much of it is gilt.
const weaponFinish = Fn(([slot]: [Shade]) => {
  const own = palette.element(slot).toVar()
  const other = palette.element(int(21).sub(slot)).toVar()
  const kind = int(finish.add(0.5)).toVar()
  const out = vec4(own, 0).toVar()
  const spread = fwidth(printCoord.x).toVar()
  const flat = turn(0.866, -0.5, 0.5, 0.866)
    .mul(printCoord)
    .mul(6.25 / 46)
    .toVar()
  const flatWidth = fwidth(flat).add(0.001).toVar()
  If(kind.equal(1), () => {
    // Back into the glove, where +Y is up. Each column runs its own length.
    const p = rest
      .mul(375)
      .sub(vec3(-162, 357, 8))
      .toVar()
    const across = p.x
      .mul(0.8)
      .sub(p.y.mul(0.6))
      .sub(p.x.mul(0.6).add(p.y.mul(0.8)).mul(0.8))
      .div(21)
      .toVar()
    const f = fract(across).mul(2).sub(1).toVar()
    const run = speck(floor(across))
      .mul(92)
      .mul(sqrt(max(0, f.mul(f).mul(0.82).oneMinus())))
      .add(14)
    out.assign(vec4(mix(own, other, smoothstep(-1.2, 1.2, p.z.sub(brim).add(run))), 0))
  })
    .ElseIf(kind.equal(2), () => {
      const climb = rest.z.mul(375).sub(8).sub(brim)
      const cell = fract(printCoord.mul(0.3)).sub(0.5)
      const r = smoothstep(-190, 150, climb).mul(0.74).toVar()
      const w = spread.mul(0.3).add(0.02).toVar()
      out.assign(vec4(mix(other, own, smoothstep(r.sub(w), r.add(w), length(cell))), 0))
    })
    .ElseIf(kind.equal(3), () => {
      const off = fract(flat).sub(0.5).toVar()
      const s = smoothstep(vec2(0), flatWidth, off.abs()).mul(sign(off)).toVar()
      out.assign(vec4(mix(own, other, s.x.mul(s.y).mul(0.5).add(0.5)), 0))
    })
    .ElseIf(kind.equal(4), () => {
      const p = rest.mul(7.5).toVar()
      const a = dot(sin(p.mul(1.3).add(cos(p.yzx.mul(1.7)).mul(2.1))), vec3(0.41, 0.33, 0.37))
      const b = dot(sin(p.zxy.mul(2.3).add(cos(p.mul(2.9)).mul(1.6))), vec3(0.37, 0.4, 0.31))
      const vein = smoothstep(0.022, 0.05, min(a.abs(), b.abs().add(0.03)))
        .oneMinus()
        .toVar()
      out.assign(vec4(mix(own, vec3(1, 0.56, 0.08), vein), vein))
    })
    .ElseIf(kind.equal(PEARL), () => {
      // Layers of shell under a clear coat. The color slides as it turns.
      const facing = clamp(dot(toEye, normalView), 0, 1)
      const p = rest.mul(9)
      const layers = sin(p.x.add(sin(p.y.mul(1.7).add(p.z)).mul(1.3))).mul(70)
      const shell = mix(own, vec3(1, 0.95, 0.9), 0.6)
      const sheen = rainbow(facing, layers.add(420)).sub(0.42)
      out.assign(vec4(shell.add(sheen.mul(0.34)), 0))
    })
    .ElseIf(kind.equal(FOIL), () => {
      // Every crease lies its own way and splits the light into its own color.
      const fold = crease(printCoord).toVar()
      const facing = clamp(dot(toEye, normalView).add(fold.mul(0.2)), 0, 1)
      const split = rainbow(facing, fold.mul(170).add(620)).toVar()
      out.assign(vec4(mix(own, split.mul(1.1).add(0.05), 0.72), 0))
    })
  return out
})
// Which way a crease of foil leans, from -1 to 1. Each square is folded once
// from corner to corner.
const crease = Fn(([at]: [Shade]) => {
  const p = at.mul(0.13).toVar()
  const cell = floor(p).toVar()
  const f = p.sub(cell)
  const half = step(f.x, f.y)
  return speck(cell.x.add(cell.y.mul(7.3)).add(half.mul(3.1)))
    .mul(2)
    .sub(1)
})

const inked = Fn(([outgoing]: [Shade]) => {
  const slot = int(printData.x.add(0.5)).toVar()
  const coat = vec3(paint).toVar()
  const gilt = float(0).toVar()
  // How much of it shines like metal, and which way its surface is bent.
  const forge = float(steely(slot)).mul(metal.value).toVar()
  const bend = float(0).toVar()
  const lacquer = float(0).toVar()
  If(slot.equal(12), () => {
    slot.assign(8)
  }).ElseIf(slot.greaterThanEqual(10), () => {
    const dressed = weaponFinish(slot).toVar()
    coat.assign(dressed.rgb)
    gilt.assign(dressed.a)
    slot.assign(slot.sub(9))
    const kind = int(finish.add(0.5)).toVar()
    lacquer.assign(kind.equal(PEARL).select(1, 0))
    If(kind.equal(FOIL), () => {
      forge.assign(1)
      bend.assign(crease(printCoord).mul(0.45))
    })
  })
  const eye = toEye
  const normal = normalView
  const rim = pow(clamp(dot(eye, normal), 0, 1).oneMinus(), 4).toVar()
  // Shade each cut from the sun that throws the shadows.
  const facet = dot(normal, sunwardInView).toVar()
  const illumination = clamp(outgoing.mul(sunlightAt(positionWorld)), 0.05, 1.8).toVar()
  const occlusion = dot(normal, eye).mul(0.09).add(0.91)
  const base = coat
    .mul(printData.y)
    .mul(illumination.mul(0.68).add(0.34).add(facet.mul(0.26)))
    .mul(occlusion)
    .toVar()
  const ink = pigment.mul(power.mul(0.55)).mul(rim.add(0.15)).toVar()
  const mirrored = reflect(eye.negate(), normal).toVar()
  // A softened edge sweeps past the band within a pixel or two. Spread it
  // out there, or it breaks into dashes.
  const sweep = fwidth(mirrored.y).toVar()
  const footprint = max(fwidth(printCoord.x), fwidth(printCoord.y)).toVar()
  const fine = length(fwidth(rest)).toVar()
  If(slot.equal(1).or(slot.equal(2)).or(slot.equal(3)), () => {
    const gloss = slot.equal(1).select(1, slot.equal(2).select(0.21, 0.62))
    const glint = pow(max(0, dot(mirrored, normalize(vec3(-0.3, 0.73, 0.61)))), 27)
      .div(sweep.mul(6).add(1))
      .toVar()
    const strip = smoothstep(sweep.negate().add(0.72), sweep.add(0.75), mirrored.y)
      .mul(smoothstep(sweep.negate().add(0.77), sweep.add(0.79), mirrored.y).oneMinus())
      .div(sweep.mul(24).add(1))
      .toVar()
    base.addAssign(
      vec3(0.98, 0.94, 0.91)
        .mul(glint.mul(0.31).add(rim.mul(0.085)).add(strip.mul(0.18)))
        .mul(gloss),
    )
    // Light wraps the edge that faces the sun and leaves the other in ink.
    base.addAssign(
      sunlight.keyTint
        .mul(0.2)
        .mul(rim)
        .mul(smoothstep(0.1, 0.7, facet))
        .mul(gloss),
    )
    base.addAssign(ink)
    base.addAssign(gilt.mul(vec3(1, 0.77, 0.34)).mul(glint.mul(0.9).add(0.12).add(strip.mul(0.5))))
    If(slot.equal(1), () => {
      base.mulAssign(mix(vec3(1, 0.82, 0.67), vec3(1), smoothstep(0.31, 0.78, illumination.r)))
    })
  })
    .ElseIf(slot.equal(5), () => {
      const gleam = smoothstep(0.44, 0.85, mirrored.y.sub(mirrored.x.mul(0.21)))
      base.assign(
        paint.mul(facet.mul(0.35).add(0.75)).add(rim.mul(0.035)).add(ink.mul(0.3)).add(gleam.mul(0.046)),
      )
      If(eyes.mul(visorLight.value).greaterThan(0), () => {
        // A pool of dots round each eye, in the eye's own color, that thins
        // out towards the frame.
        const at = rest.xy.mul(375).sub(vec2(0, 591)).toVar()
        const off = length(vec2(at.x.abs().sub(44).mul(0.021), at.y.mul(0.027)))
        const size = smoothstep(0.45, 1.5, off).oneMinus().mul(eyes).mul(0.5).toVar()
        const soft = max(0.03, footprint.mul(0.6)).toVar()
        const spots = smoothstep(size.sub(soft), size.add(soft), length(fract(printCoord.mul(0.8)).sub(0.5)))
        const shine = spots
          .oneMinus()
          .mul(smoothstep(0, 0.1, size))
          .mul(0.42)
        base.assign(mix(base, mix(palette.element(int(8)), pigment, power), shine))
      })
    })
    .ElseIf(slot.equal(9), () => {
      base.addAssign(pow(max(0, dot(mirrored, normalize(vec3(0.15, 0.6, 0.79)))), 24).mul(0.53))
    })
    .ElseIf(slot.equal(8), () => {
      base.assign(mix(paint.mul(1.13).mul(printData.y), pigment, power))
    })
    .ElseIf(slot.equal(0), () => {
      base.assign(paint)
    })
  // Spells throw a glint off metal, and it keeps to what they lit.
  const thrown = (light: Shade): Shade => light.div(max(light.r, max(light.g, light.b)).mul(0.5).add(1))
  const fineness = fwidth(width).toVar()
  If(forge.greaterThan(0), () => {
    const scratches = scratched(width, fineness).mul(bend.equal(0).select(1, 0)).toVar()
    const light = illumination.mul(0.5).add(0.6)
    // No blade is quite flat, so the room lies across it at a slant.
    const lap = fract(reach.mul(1.7).add(width.mul(2.6)))
      .sub(0.5)
      .abs()
      .mul(1.6)
      .sub(0.36)
    const up = mirrored.y.mul(0.8).add(bend.equal(0).select(lap, bend))
    const plate = forged(coat.mul(printData.y), up, sweep, scratches, light).toVar()
    plate.addAssign(coat.mul(0.55).add(0.45).mul(thrown(shone.glint)).mul(scratches.mul(0.35).add(0.9)))
    base.assign(mix(base, plate.add(ink), forge))
  })
  base.addAssign(
    gilt
      .mul(metal.value)
      .mul(vec3(1, 0.77, 0.34))
      .mul(thrown(shone.glint)),
  )
  // A clear coat over the pearl: a second, sharper glint above the first.
  If(lacquer.greaterThan(0), () => {
    const pane = smoothstep(sweep.negate().add(0.56), sweep.add(0.58), mirrored.y).mul(
      smoothstep(sweep.negate().add(0.7), sweep.add(0.72), mirrored.y).oneMinus(),
    )
    base.addAssign(vec3(1, 0.99, 0.97).mul(pane.mul(0.34).add(rim.mul(0.4))))
  })
  const print = float(1).toVar()
  If(jelly.greaterThan(0).and(slot.equal(1)), () => {
    // Look on through the skin. It is darker the deeper it goes, and
    // light gathers along the edge furthest from the sun.
    print.assign(0)
    const ray = normalize(rest.sub(lens)).toVar()
    const face = clamp(dot(eye, normal), 0, 1).toVar()
    const deep = palette.element(int(2))
    base.assign(
      mix(coat.mul(1.04), mix(deep, coat, 0.32), smoothstep(0.3, 0.95, face).mul(0.72)).mul(
        illumination.mul(0.4).add(0.62),
      ),
    )
    // It is cut like glass, so each face catches the sun its own way.
    base.mulAssign(printData.y.mul(smoothstep(-0.5, 0.9, facet).mul(0.3).add(0.84)))
    base.addAssign(
      coat
        .mul(0.5)
        .mul(face.oneMinus().mul(face.oneMinus()))
        .mul(smoothstep(-0.6, 0.5, facet).oneMinus()),
    )
    // A spell behind it shows through, but not through the cores.
    base.addAssign(coat.mul(0.8).add(0.12).mul(thrown(shone.behind)))
    const near = float(1e3).toVar()
    Loop(CORES, ({ i }: { i: Shade }) => {
      const core = cores.element(i).toVar()
      const dye = dyes.element(i).toVar()
      const to = core.xyz.sub(rest).toVar()
      const along = dot(to, ray).toVar()
      const h = core.w.mul(core.w).sub(dot(to, to)).add(along.mul(along)).toVar()
      If(core.w.greaterThanEqual(0.01).and(along.greaterThan(0)), () => {
        // A soft halo of its color, then the core with a hard edge.
        const miss = sqrt(max(0, dot(to, to).sub(along.mul(along))))
          .div(core.w)
          .toVar()
        const murk = exp(max(0, along).mul(-0.55)).toVar()
        base.assign(mix(base, dye, murk.mul(0.38).mul(smoothstep(1, 1.9, miss).oneMinus())))
        If(h.greaterThan(0).and(along.lessThanEqual(near)), () => {
          near.assign(along)
          const at = normalize(ray.mul(along.sub(sqrt(h))).sub(to)).toVar()
          const lit = dot(at, ray.negate()).mul(0.5).add(0.5)
          const spot = smoothstep(0.93, 0.97, dot(at, normalize(vec3(-0.4, 0.75, 0.5).sub(ray.mul(0.4)))))
          const orb = dye.mul(lit.mul(0.6).add(0.62)).add(spot.mul(0.75))
          const brink = max(0.02, fine.div(core.w))
          const shell = mix(orb, vec3(0.02, 0.012, 0.018), smoothstep(0.87, 0.92, miss))
          base.assign(
            mix(
              base,
              shell,
              murk
                .mul(0.45)
                .add(0.55)
                .mul(smoothstep(brink.oneMinus(), 1, miss).oneMinus()),
            ),
          )
        })
      })
    })
    const pane = smoothstep(0.955, 0.97, dot(mirrored, normalize(vec3(-0.6, 0.79, 0.12))))
    const shine = pane.mul(0.72).add(
      smoothstep(0.55, 0.95, face.oneMinus())
        .mul(0.22)
        .mul(smoothstep(-0.1, 0.7, facet)),
    )
    base.addAssign(vec3(1, 0.98, 0.95).mul(shine))
    base.addAssign(ink)
  })
  const radius = clamp(printData.z, 0, 1).mul(0.398).mul(print).toVar()
  const edge = max(0.025, footprint.mul(0.5))
  const dots = smoothstep(radius.sub(edge), radius.add(edge), length(fract(printCoord).sub(0.5))).oneMinus()
  base.mulAssign(
    dots
      .mul(0.988)
      .mul(smoothstep(0.25, 0.87, footprint).oneMinus())
      .mul(smoothstep(0, 0.15, radius))
      .oneMinus(),
  )
  const moisture = max(wet, fitted.mul(dampCloth)).toVar()
  If(moisture.greaterThan(0).and(slot.notEqual(0)), () => {
    const stripe = smoothstep(0.64, 0.69, mirrored.y.add(mirrored.x.mul(0.16)))
    const glint = pow(max(0, dot(mirrored, normalize(vec3(-0.42, 0.54, 0.74)))), 46)
    const soaked = base
      .mul(vec3(0.34, 0.69, 0.84))
      .add(vec3(0.05, 0.56, 1).mul(rim.add(0.12).add(stripe.mul(0.24))))
      .add(glint.mul(1.7))
    base.assign(mix(base, soaked, moisture))
  })
  const soot = max(scorch, fitted.mul(burntCloth)).toVar()
  If(soot.greaterThan(0).and(slot.notEqual(0)), () => {
    // Burn through the original print in bind space. Hot contours
    // quench with the status, leaving just the cooling charcoal.
    const p = rest.mul(17).toVar()
    const ash = dot(sin(p.add(cos(p.zxy.mul(1.63)))), vec3(0.34, 0.29, 0.37)).toVar()
    const coverage = smoothstep(-0.52, -0.2, ash.add(0.11)).mul(soot)
    const seam = smoothstep(0.018, 0.12, ash.add(0.25).abs()).oneMinus()
    const coal = vec3(0.014, 0.009, 0.018).mul(facet.add(0.81)).add(base.mul(0.055))
    base.assign(mix(base, coal, coverage))
    base.addAssign(
      vec3(1, 0.15, 0.012)
        .mul(heat)
        .mul(seam.mul(1.45).add(rim.mul(0.61)).add(0.045)),
    )
    If(slot.equal(8), () => {
      base.addAssign(heat.mul(vec3(1, 0.53, 0.08)))
    })
  })
  // The ink line and whatever glows by itself take no light.
  If(slot.notEqual(0).and(slot.notEqual(8)), () => {
    base.assign(underRim(underSky(base)))
    If(sunlight.gloom.greaterThan(0), () => {
      base.mulAssign(gloomed(positionWorld))
    })
  })
  const flash = slot.equal(0).select(0.18, jelly.greaterThan(0).select(0.34, 0.88))
  base.assign(mix(base, vec3(1, 0.94, 0.91), hitFlash.mul(flash)))
  return mix(base, vec3(0.009, 0.003, 0.028).add(vec3(0.36, 0.23, 1).mul(rim)), shock)
})

// Every fighter, monster and boss is drawn with this one shader. What makes one
// different from the next is in its `effects`.
export class InkMaterial extends PlainLambert {
  readonly effects: Record<string, { value: unknown }>
  constructor(effects: Record<string, { value: unknown }>) {
    super()
    this.effects = effects
  }
  override setupLightingModel() {
    const slot = int(printData.x.add(0.5))
    const gold = slot.greaterThanEqual(10).and(finish.greaterThan(3.5)).and(slot.lessThan(12))
    return new ShineLight({
      steel: () => steely(slot).or(gold).select(1, 0),
      along: reach,
      soft: () => jelly,
    })
  }
  protected override shade(out: Shade): Shade {
    return vec4(inked(out.rgb.add(spellFill(positionWorld, normalWorld))), out.a)
  }
}
