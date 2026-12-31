import { Color, CustomBlending, DoubleSide, OneFactor, ZeroFactor } from 'three'
import {
  abs,
  attribute,
  clamp,
  cos,
  dot,
  float,
  Fn,
  fract,
  fwidth,
  If,
  length,
  max,
  min,
  mix,
  normalize,
  normalView,
  normalWorld,
  positionWorld,
  pow,
  reflect,
  select,
  sin,
  smoothstep,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { fighterArt } from './fighterArt.ts'
import { look } from './looks.ts'
import { wornNumbers, wornValue, type Shade, toEye } from './shade.ts'
import { ShineLight, shone } from './shine.ts'
import { underSky } from './skyLight.ts'
import { spellFill } from './spellMap.ts'
import { PlainLambert } from './stock.ts'
import { gloomed, sunlight, sunlightAt, sunwardInView } from './sunlight.ts'

const weave = varying(vec4(uv(), attribute('fabric', 'vec2')), 'clothUV') as Shade
// The threads, the grain of a burn, and how far this point is from a torn hem.
// The coordinates stay attached to the original weave even when the hem folds
// over itself, and the shadow is cut with the same line.
const singe = Fn(() => {
  const st = weave.xy
  const charred = weave.w
  const thread = sin(st.x.mul(38).add(st.y.mul(5)))
    .mul(0.38)
    .add(sin(st.x.mul(13).sub(st.y.mul(4))).mul(0.58))
    .toVar()
  const grain = sin(st.x.mul(98).add(cos(st.y.mul(51))))
    .mul(sin(st.y.mul(81)))
    .mul(0.21)
    .toVar()
  const burnt = charred.greaterThan(0)
  const tear = st.y
    .oneMinus()
    .sub(burnt.select(charred.mul(thread.mul(0.155).add(0.095).add(grain.mul(0.065))), 0))
  const loose = weave.z.greaterThan(0).or(burnt)
  return vec3(loose.select(thread, 0), burnt.select(grain, 0), tear)
})
// A burn is cut by its share of each pixel, not by the middle of it, so a singed
// hem has the same clean edge as the rest of the drawing.
export const smoothHems = look('smoothHems', {
  title: 'Burnt cloth cut with a smooth edge, by alpha to coverage',
  on: true,
  free: true,
  ms: 0,
})
// Half a pixel to either side of the cut.
const nib = max(fwidth(singe().z), 0.0001).mul(0.5)
const kept = singe().z.greaterThanEqual(nib.mul(smoothHems.value).negate()).or(weave.w.lessThanEqual(0))
const share = select(
  weave.w.greaterThan(0).and(smoothHems.value.greaterThan(0)),
  clamp(singe().z.div(nib).mul(0.5).add(0.5), 0, 1),
  1,
)

const dye = wornValue('dye', new Color())
const trim = wornValue('trim', new Color())
const [heat, shock, hitFlash, cut] = wornNumbers('heat', 'shock', 'hitFlash', 'cut')
const INK = vec3(0.012, 0.008, 0.02)

const dressed = Fn(([outgoing]: [Shade]) => {
  const st = weave.xy.toVar()
  const damp = weave.z
  const charred = weave.w
  const burn = singe().toVar()
  const thread = burn.x
  const grain = burn.y
  const tear = burn.z
  const edge = min(st.x, st.x.oneMinus()).toVar()
  const border = min(edge, tear.mul(1.5)).toVar()
  const aa = clamp(fwidth(border).mul(0.55), 0.002, 0.05).toVar()
  const print = st.mul(vec2(26, 48)).toVar()
  const detail = smoothstep(0.28, 0.74, max(fwidth(print.x), fwidth(print.y))).oneMinus()
  const fold = dot(normalView, sunwardInView).toVar()
  const bands = smoothstep(-0.18, -0.11, fold)
    .mul(0.31)
    .add(smoothstep(0.44, 0.49, fold).mul(0.26))
    .add(0.49)
    .toVar()
  const col = vec3(dye).toVar()
  const piping = float(0.027).toVar()
  If(cut.lessThan(2.5), () => {
    const chevron = st.y.sub(abs(st.x.mul(2).sub(1)).mul(0.1)).toVar()
    const stripe = min(abs(edge.sub(0.078)), abs(st.y.sub(0.84))).toVar()
    If(cut.greaterThan(0.5), () => {
      piping.assign(0.055)
      stripe.assign(min(abs(st.y.sub(0.69)), abs(st.y.sub(0.82))))
    })
    If(cut.greaterThan(1.5), () => {
      col.assign(mix(dye, INK, 0.77))
      stripe.assign(min(abs(chevron.sub(0.57)), abs(chevron.sub(0.73))))
    })
    col.assign(mix(col, trim, smoothstep(aa.negate().add(0.033), aa.add(0.033), stripe).oneMinus()))
  })
    .ElseIf(cut.lessThan(3.5), () => {
      // Two raked strokes with a shared diagonal cut at the elbow.
      const x = st.x.oneMinus()
      const elbow = st.y.add(x.mul(0.21)).sub(0.56).toVar()
      const stroke = x.add(st.y.mul(0.84)).toVar()
      const bolt = min(
        max(abs(stroke.sub(0.78)).sub(0.158), elbow),
        max(abs(stroke.sub(0.97)).sub(0.158), elbow.negate()),
      )
      col.assign(mix(trim, dye, smoothstep(aa.negate(), aa, bolt)))
      col.assign(mix(col, INK, smoothstep(aa.negate().add(0.88), aa.add(0.88), st.y)))
    })
    .Else(() => {
      const angle = st.y.sub(st.x.mul(0.22))
      col.assign(mix(trim, INK, smoothstep(aa.negate().add(0.54), aa.add(0.54), angle)))
      col.assign(mix(col, dye, smoothstep(aa.negate().add(0.85), aa.add(0.85), st.y)))
    })
  const printed = vec3(col).toVar()
  const dots = smoothstep(0.16, 0.27, length(fract(print).sub(0.5))).oneMinus()
  col.mulAssign(
    dots
      .mul(detail)
      .mul(smoothstep(-0.3, 0.48, fold).oneMinus())
      .mul(0.68)
      .oneMinus(),
  )
  const light = clamp(
    outgoing.add(spellFill(positionWorld, normalWorld)).mul(sunlightAt(positionWorld)),
    0.12,
    1.35,
  ).toVar()
  col.mulAssign(bands.mul(light.mul(0.56).add(0.48)))
  const eye = toEye
  // A soft fibre sheen picks up the colour of nearby magic on folds.
  // Apply it before the singe and piping so the black hem stays crisp.
  const grazing = clamp(dot(normalView, eye), 0, 1).oneMinus().toVar()
  col.addAssign(light.mul(0.12).add(0.025).mul(grazing).mul(grazing))
  // A spell behind it shows through the weave, in the color of the dye.
  const { behind } = shone
  const glow = behind.div(max(behind.r, max(behind.g, behind.b)).mul(0.65).add(1))
  col.addAssign(printed.mul(glow).mul(charred.oneMinus()))
  const wet = smoothstep(0.08, 0.58, damp.add(thread.mul(0.09))).toVar()
  If(wet.greaterThan(0), () => {
    const shine = pow(max(0, dot(reflect(eye.negate(), normalView), normalize(vec3(-0.4, 0.7, 0.65)))), 17)
    const soaked = col.mul(vec3(0.37, 0.53, 0.62)).add(vec3(0.09, 0.32, 0.42).mul(shine.mul(1.6).add(0.12)))
    col.assign(mix(col, soaked, wet))
  })
  const ash = charred.mul(st.y.mul(0.58).add(0.62).add(thread.mul(0.3)).add(grain))
  col.assign(mix(col, vec3(0.022, 0.012, 0.02).mul(bands), smoothstep(0.18, 0.8, ash)))
  col.assign(mix(vec3(0.005, 0.002, 0.011), col, smoothstep(piping.sub(aa), piping.add(aa), border)))
  const ember = smoothstep(0.015, 0.08, abs(tear.sub(0.026)).add(abs(thread).mul(0.035))).oneMinus()
  col.addAssign(
    vec3(1.85, 0.27, 0.015)
      .mul(heat)
      .mul(wet.oneMinus())
      .mul(smoothstep(0.01, 0.24, charred))
      .mul(ember),
  )
  col.assign(underSky(col))
  If(sunlight.gloom.greaterThan(0), () => {
    col.mulAssign(gloomed(positionWorld))
  })
  return mix(mix(col, vec3(1), hitFlash.mul(0.65)), vec3(0.03, 0.012, 0.1), shock)
})

class ClothMaterial extends PlainLambert {
  readonly effects: Record<string, { value: unknown }>
  constructor(effects: Record<string, { value: unknown }>) {
    super({ side: DoubleSide })
    this.effects = effects
    this.maskNode = kept
    // The card turns alpha into a share of the samples of a pixel. What it keeps
    // is solid, so none of that alpha may reach the page.
    this.alphaToCoverage = true
    this.blending = CustomBlending
    this.blendSrc = this.blendSrcAlpha = this.blendDstAlpha = OneFactor
    this.blendDst = ZeroFactor
  }
  override setupLightingModel() {
    return new ShineLight({ soft: () => float(0.8) })
  }
  protected override shade(out: Shade): Shade {
    return vec4(dressed(out.rgb), share)
  }
}

export function clothMaterial(outfit: string, effects: ReturnType<typeof fighterArt>['effects']) {
  // Ask for the colors when it is drawn. The closet takes them away from what
  // isn't unlocked yet.
  const worn = (slot: number) => ({
    get value() {
      return effects.palette.value[slot]
    },
  })
  return new ClothMaterial({
    dye: worn(2),
    trim: worn(1),
    heat: effects.heat,
    shock: effects.shock,
    hitFlash: effects.hitFlash,
    cut: { value: ['Jacket', 'Scarf', 'Flightsuit', 'BoltCape', 'SplitCape'].indexOf(outfit) },
  })
}
