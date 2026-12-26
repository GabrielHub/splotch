import {
  LightingModel,
  MeshPhongNodeMaterial,
  type Color,
  type NodeBuilder,
  type Texture,
} from 'three/webgpu'
import {
  attribute,
  cameraViewMatrix,
  cameraWorldMatrix,
  clamp,
  cos,
  dFdx,
  dFdy,
  dot,
  exp2,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  int,
  inverseSqrt,
  length,
  mat2,
  max,
  min,
  mix,
  mod,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  normalView,
  PCFShadowFilter,
  positionGeometry,
  positionLocal,
  pow,
  referenceAttribute,
  sign,
  sin,
  smoothstep,
  step,
  texture,
  textureSize,
  uniform,
  uniformArray,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { courtPrint, SHORE, type Pigment } from './pigment.ts'
import { CRATER } from './collision.ts'
import { sunk } from './floorCast.ts'
import { hachures, hilly } from './hachure.ts'
import { carriedAt } from './floorPages.ts'
import { softShade, overhead } from './rayFloor.ts'
import { penWeight as pen } from './resolution.ts'
import { bent, grain, grained, pried } from './relief.ts'
import { heaped, settled } from './settle.ts'
import { SCREEN, display, type Shade, toEye } from './shade.ts'
import { softAt, spreadOver } from './softShadow.ts'
import { spelled, spellsLit } from './spellMap.ts'
import { FIELD, lampHue, sunlight, sunlightAt } from './sunlight.ts'
import { heat } from './heat.ts'
import { swirled } from './swirl.ts'
import { trimmed } from './trims.ts'
import { carved, chipped, chipping, depth, frame, toward } from './wear.ts'
import { weathered } from './weather.ts'
import type { worldColor } from './worldColor.ts'

// The stock filter trades its banding for noise. A pen shadow needs a
// steady edge, so weigh a 5 x 5 tent with nine bilinear comparisons.
type Lookup = {
  depthTexture: Texture
  shadowCoord: Shade
  shadow: { mapSize: { x: number; y: number }; camera: { left: number; right: number } }
}
const penShadow = ({ depthTexture, shadowCoord, shadow }: Lookup) =>
  Fn(() => {
    const size = vec2(shadow.mapSize.x, shadow.mapSize.y)
    const grid = shadowCoord.xy.mul(size).add(0.5).toVar()
    const whole = floor(grid).toVar()
    const f = grid.sub(whole).toVar()
    const base = whole.sub(0.5).div(size).toVar()
    const weights = (t: Shade) => [t.mul(-3).add(4), float(7), t.mul(3).add(1)].map((w) => w.toVar())
    const places = (t: Shade, w: Shade[], span: Shade) =>
      [t.mul(-2).add(3).div(w[0]).sub(2), t.add(3).div(7), t.div(w[2]).add(2)].map((o) => o.div(span).toVar())
    const wx = weights(f.x)
    const wy = weights(f.y)
    const ox = places(f.x, wx, size.x)
    const oy = places(f.y, wy, size.y)
    const look = (i: number, j: number): Shade =>
      wx[i].mul(wy[j]).mul(texture(depthTexture, base.add(vec2(ox[i], oy[j]))).compare(shadowCoord.z))
    // Most of the court is wholly lit or wholly shaded. Its corners say so.
    const sum = look(0, 0).add(look(2, 0)).add(look(0, 2)).add(look(2, 2)).toVar()
    const share = sum.greaterThan(24.999).select(1, 0).toVar()
    If(sum.greaterThanEqual(0.001).and(sum.lessThanEqual(24.999)), () => {
      share.assign(
        sum.add(look(1, 0)).add(look(0, 1)).add(look(2, 1)).add(look(1, 2)).add(look(1, 1)).div(144),
      )
    })
    // Only level stone knows how wide its shadows are.
    const wide = softOn().toVar()
    If(wide.greaterThan(SHARP), () => {
      const { left, right } = shadow.camera
      const spot = (off: Shade, deeper: Shade): Shade =>
        texture(depthTexture, shadowCoord.xy.add(off.div(right - left)))
          .compare(shadowCoord.z.add(deeper))
          .level(0)
      share.assign(mix(share, spreadOver(spot, wide), smoothstep(SHARP, 0.12, wide)))
    })
    return share
  })()
// Half a hand. Anything narrower is a pen stroke already.
const SHARP = 0.05
const softOn = () =>
  faceInfo.z
    .greaterThan(0.6)
    .and(worldP.y.abs().lessThan(0.3))
    .select(softAt(worldP.xz.add(adrift)), 0) as Shade
// The paving takes the pen's edge and everything else the soft one.
export const shadowEdge = (lookup: Lookup): Shade =>
  Fn((_: Shade[], builder: NodeBuilder) =>
    (builder as unknown as { material: { penned?: boolean } }).material.penned
      ? penShadow(lookup)
      : PCFShadowFilter(lookup),
  )(int(0))

const finish = attribute('finish', 'vec4') as Shade
const wear = attribute('wear', 'vec4') as Shade
const chipKind = attribute('kind', 'float') as Shade
const brinkAt = attribute('brink', 'vec4') as Shade
const flat = (node: Shade, name: string) => (varying(node, name) as Shade).setInterpolation('flat') as Shade
const worldP = varyingProperty('vec3', 'stoneWorld') as Shade
const adrift = varyingProperty('vec2', 'stoneAdrift') as Shade
const hot = varyingProperty('float', 'stoneHeat') as Shade
const localP = varying(positionGeometry, 'stoneLocal') as Shade
const faceUV = varying(uv(), 'stoneFace') as Shade
// See brinks.ts.
const brink = varying(brinkAt, 'stoneBrink') as Shade
const lip = varying(finish.w, 'stoneLip') as Shade
// The same two under names of their own, for whoever bends them.
const [stoneP, chipP] = [worldP, localP]
const faceInfo = flat(vec3(normalGeometry.x.abs(), finish.z, normalGeometry.y), 'stoneInfo')
const surface = flat(vec3(finish.xy, chipKind), 'stoneSurface')
const state = flat(wear, 'stoneState')

const hatch = Fn(([s]: [Shade]) => {
  const w = max(0.01, fwidth(s).mul(0.58)).toVar()
  const line = smoothstep(w.negate().add(0.115), w.add(0.115), fract(s).sub(0.5).abs()).oneMinus()
  return line.mul(smoothstep(0.23, 0.52, w).oneMinus())
})
export const stoneDots = Fn(([p, amount]: [Shade, Shade]) => {
  const grid = SCREEN.mul(p).mul(16).toVar()
  const d = length(fract(grid).sub(0.5))
  const width = fwidth(grid).toVar()
  const px = max(0.012, max(width.x, width.y).mul(0.52)).toVar()
  const ink = smoothstep(amount.sub(px), amount.add(px), d).oneMinus()
  return mix(ink, amount.mul(amount).mul(3.14), smoothstep(0.22, 0.68, px)).mul(smoothstep(0, 0.14, amount))
})
// The three stacked bands form a single angular thunderbolt. The
// horizontal notch and arrow span the gaps between the pieces.
const flash = Fn(([p]: [Shade]) => {
  const { x, y } = p
  const upper = x.sub(y.mul(1.27)).add(2.4).toVar()
  const lower = x.sub(y.mul(1.22)).add(1.96).toVar()
  const top = max(max(y.negate().add(1.322), upper.negate()), upper.sub(0.57))
  const bridge = max(y.sub(1.428).abs().sub(0.106), max(upper.negate(), lower.sub(0.48)))
  const tail = max(max(y.negate().add(0.91), y.sub(1.53)), lower.sub(0.24).abs().sub(0.24))
  const arrow = max(x.add(0.68).abs().sub(y.sub(0.59).mul(1.4)), y.sub(1))
  const w = max(0.001, fwidth(x).mul(0.64)).toVar()
  return smoothstep(w.negate(), w, min(min(top, bridge), min(tail, arrow)))
})

type Court = { map: Texture; spot: Color }
type Clock = { value: number }
type Maps = ReturnType<typeof readings>
const readings = (
  paint: Pigment,
  court: Court,
  world: ReturnType<typeof worldColor>,
  seal: Texture,
  cracks: Texture,
  time: Clock,
  drained: Clock,
) => ({
  level: texture(paint.depth) as Shade,
  art: texture(court.map) as Shade,
  spot: uniform(court.spot) as Shade,
  seal: texture(seal) as Shade,
  cracks: texture(cracks) as Shade,
  wet: texture(paint.splatter) as Shade,
  restored: texture(paint.ground) as Shade,
  contact: texture(paint.occlusion.map) as Shade,
  wane: paint.wane as unknown as Shade,
  tide: paint.tide as unknown as Shade,
  world,
  tones: uniformArray(world.tones.value as Color[], 'color') as unknown as Shade,
  bare: world.bare as unknown as Shade,
  flood: world.flood as unknown as Shade,
  seconds: uniform(0).onRenderUpdate(() => time.value) as Shade,
  drained: uniform(0).onRenderUpdate(() => drained.value) as Shade,
})

// What the color stage leaves for the light.
type Print = { albedo: Shade; soaked: Shade; hard: Shade; contactShade: Shade; paintSlope: Shade }
type Kinds = { under: (n: number) => Shade | boolean; kind: Shade }
// Skip what this chip can never be when the shader is built, or ask as it runs.
function when(test: Shade | boolean, yes: () => void, no?: () => void) {
  if (test === true) return yes()
  if (test === false) return no?.()
  const branch = If(test, yes)
  if (no) branch.Else(no)
}

function colorStage(m: Maps, { under, kind }: Kinds): Print {
  const { wet, wane } = m
  // The way this face looks, in the world.
  const facing = normalize(cameraWorldMatrix.mul(vec4(normalView, 0)).xyz).toVar()
  // The drawing on the stone, as hot air throws it. See heat.ts.
  const thrown = heat.thrown(stoneP, hot).toVar()
  const worldP = stoneP.add(thrown).toVar()
  const localP = chipP.add(thrown).toVar()
  // Splatter at this moment, as plain color and coverage.
  const thin = (c: Shade): Shade => vec4(c.rgb.div(max(c.a, 0.004)), c.a.mul(wane))
  const field = worldP.xz.div(FIELD).add(0.5).toVar()
  const shade = surface.x
  const style = surface.y
  const is = (n: number): Shade => style.sub(n).abs().lessThan(0.01)
  const tint = vec4(0).toVar()
  const wash = vec4(0).toVar()
  const alive = float(0).toVar()
  // The live paint layer has a few texels per hand's width. Find the
  // direction of the strongest edge, read the flat color on either side
  // and cut between them at the weight of a screen pixel. Its colors stay
  // premultiplied until the cut is made.
  const cutPaint = (at: Shade, soft: Shade) =>
    Fn(() => {
      const texel = vec2(1)
        .div(vec2(textureSize(wet, int(0))))
        .toVar()
      const read = (p: Shade): Shade => wet.sample(p).level(0)
      const dx = read(at.add(vec2(texel.x, 0)))
        .sub(read(at.sub(vec2(texel.x, 0))))
        .toVar()
      const dy = read(at.add(vec2(0, texel.y)))
        .sub(read(at.sub(vec2(0, texel.y))))
        .toVar()
      const xx = dot(dx, dx).toVar()
      const yy = dot(dy, dy).toVar()
      const w = clamp(
        max(length(dFdx(at)), length(dFdy(at)))
          .mul(0.2)
          .div(texel.x),
        0.05,
        0.5,
      ).toVar()
      const out = vec4(soft).toVar()
      If(xx.add(yy).greaterThanEqual(0.012), () => {
        const angle = dot(dx, dy).mul(2).atan(xx.sub(yy).add(1e-6)).mul(0.5).toVar()
        const across = texel
          .mul(1.3)
          .mul(vec2(cos(angle), sin(angle)))
          .toVar()
        const a = read(at.sub(across)).toVar()
        const b = read(at.add(across)).toVar()
        const span = b.sub(a).toVar()
        const t = dot(soft.sub(a), span).div(max(1e-4, dot(span, span)))
        const cut = mix(a, b, smoothstep(w.negate().add(0.5), w.add(0.5), t))
        out.assign(mix(soft, cut, smoothstep(0.012, 0.07, xx.add(yy))))
      })
      return out
    })()
  // How far the world's own color has come back. It arrives as a broken,
  // inked shore with a screen of dots running ahead of it.
  const revived = (p: Shade) =>
    Fn(() => {
      const { flood } = m
      const run = flood.z
        .sub(length(p.sub(flood.xy)))
        .add(sin(p.x.mul(1.7).add(sin(p.y.mul(2.1)))).mul(0.5))
        .add(sin(p.y.mul(3.3)).mul(0.3))
      const d = m.restored
        .sample(p.div(FIELD).add(0.5))
        .r.sub(0.5)
        .mul(2 * SHORE)
        .sub(m.tide)
        .toVar()
      const dry = d.lessThan(-1.2).toVar()
      d.addAssign(sin(p.x.mul(1.9).add(sin(p.y.mul(1.1)).mul(1.3))).mul(0.2))
      d.addAssign(sin(p.y.mul(2.7).add(sin(p.x.mul(1.6)).mul(1.7))).mul(0.16))
      const w = max(0.02, fwidth(d)).toVar()
      const shore = max(
        smoothstep(w.negate(), w, d),
        stoneDots(p.mul(0.34), smoothstep(-0.8, 0.05, d).mul(0.62)),
      )
      return flood.z.greaterThan(0).and(run.greaterThan(0)).select(1, dry.select(0, shore))
    })()
  when(under(3.5), () => {
    wash.assign(wet.sample(field))
    tint.assign(thin(wash))
    alive.assign(revived(worldP.xz))
  })
  const soaked = float(0).toVar()
  const hard = float(0).toVar()
  const contactShade = float(0).toVar()
  const paintSlope = vec2(0).toVar()
  const dye = state.rgb
  const dyed = dye.r.greaterThanEqual(0)
  const albedo = vec3(shade).toVar()
  const crackUV = vec2(faceUV).toVar()

  const paving = () => {
    const inks = m.art.sample(field).rg.toVar()
    const printColor = courtPrint(inks, m.spot).toVar()
    const ao = m.contact.sample(field).r.toVar()
    const tile = fract(dot(floor(worldP.xz.mul(0.5).add(0.5)), vec2(3.43, 4.67))).toVar()
    const relief = printColor.r.mul(0.85).add(0.16)
    If(is(1), () => {
      albedo.mulAssign(printColor)
    })
    const rim4 = localP.x.abs().add(localP.z.abs()).toVar()
    const rimWidth = fwidth(rim4).toVar()
    If(dyed, () => {
      albedo.assign(mix(albedo, albedo.mul(dye.mul(1.7).add(0.23)), 0.25))
      If(is(1), () => {
        const seam = rim4.sub(0.97).abs()
        const lines = smoothstep(0.01, rimWidth.mul(0.57).add(0.032), seam).oneMinus()
        const pin = smoothstep(0.115, 0.18, rim4).oneMinus()
        albedo.assign(mix(albedo, dye.mul(0.81), lines.add(pin).mul(0.43)))
      })
    })
    If(alive.greaterThan(0).and(is(1)), () => {
      // Sunken stone is broken and dark. Press its color harder so it
      // stays part of the picture instead of turning to mud.
      const worn = smoothstep(0.04, 0.5, worldP.y.negate()).toVar()
      const tone = m.world.at(worldP.xz).toVar()
      const grey = vec3(dot(tone, vec3(0.3, 0.59, 0.11)))
      tone.assign(max(vec3(0), mix(grey, tone, worn.mul(0.4).add(1))).mul(worn.mul(0.3).add(1)))
      albedo.mulAssign(mix(vec3(1), tone, alive.mul(inks.r.oneMinus().add(inks.g))))
    })
    albedo.mulAssign(smoothstep(0.03, 1.2, worldP.y.negate()).mul(0.37).oneMinus())
    If(hilly, () => {
      albedo.mulAssign(hachures(m.level, worldP.xz).oneMinus())
    })
    const sheen = float(0).toVar()
    const reach = max(localP.x.abs(), localP.z.abs()).toVar()
    If(is(1), () => {
      const aged = weathered(albedo, worldP.xz, reach.oneMinus(), m.seconds).toVar()
      albedo.assign(aged.rgb)
      sheen.assign(aged.a)
    })
    If(m.bare.greaterThan(0.1), () => {
      // Wiped clean, down to paper and the faintest line between sheets.
      const r = length(worldP.xz)
        .add(sin(worldP.x.mul(1.3).add(sin(worldP.z.mul(1.7)))).mul(0.7))
        .add(sin(worldP.z.mul(2.9)).mul(0.4))
      const paper = vec3(1.5, 1.49, 1.46)
        .mul(smoothstep(0.93, 0.985, reach).mul(0.12).oneMinus())
        .mul(smoothstep(0.1, 1.4, worldP.y.negate()).mul(0.4).oneMinus())
      albedo.assign(mix(albedo, paper, smoothstep(m.bare.sub(0.3), m.bare, r).oneMinus()))
    })
    const pool = float(0).toVar()
    If(tint.a.greaterThan(0.02), () => {
      const cut = thin(cutPaint(field, wash)).toVar()
      pool.assign(smoothstep(0.06, 0.82, cut.a))
      const lip = smoothstep(0.05, 0.34, tint.a.sub(0.42).abs()).oneMinus().toVar()
      // Reuse the two samples across the lip as a height gradient.
      // Rotate from the nib's axes back to the paving's XZ axes.
      const along = vec2(0.00084, 0.0012)
      const across = vec2(-0.0012, 0.00084)
      const near = vec2(wet.sample(field.sub(along)).a, wet.sample(field.sub(across)).a)
      const slope = vec2(tint.a).sub(near.mul(wane)).toVar()
      paintSlope.assign(mat2(normalize(along), normalize(across)).mul(slope))
      const bead = max(0, slope.x)
      // Pigment only gathers at an edge, not across a stain that has faded.
      lip.mulAssign(smoothstep(0.05, 0.22, slope.x.abs().add(slope.y.abs())))
      const paint = cut.rgb
        .mul(relief)
        .mul(mix(0.35, 1.05, shade))
        .toVar()
      paint.addAssign(vec3(0.68).mul(smoothstep(0.22, 0.79, bead)))
      // Splatter stays a step duller than the live spells above it.
      paint.assign(mix(vec3(dot(paint, vec3(0.3, 0.59, 0.11))), paint, 0.86))
      albedo.assign(mix(albedo, paint, pool.mul(0.84)))
      albedo.mulAssign(
        lip
          .mul(smoothstep(0.1, 0.6, pool))
          .mul(0.68)
          .oneMinus(),
      )
    })
    // Loose ink in the air over the stone. See swirl.ts.
    albedo.assign(swirled(albedo, worldP.xz))
    albedo.mulAssign(mix(0.948, 1.03, tile))
    contactShade.assign(ao.oneMinus())
    albedo.mulAssign(smoothstep(1.35, 4.4, worldP.y.negate()).mul(0.62).oneMinus())
    soaked.assign(max(pool, sheen).mul(ao))
    If(state.a.greaterThan(0.025), () => {
      const angle = tile.mul(6.28).toVar()
      const c = cos(angle)
      const s = sin(angle)
      const p = localP.xz
      const turned = vec2(c.mul(p.x).sub(s.mul(p.y)), s.mul(p.x).add(c.mul(p.y)))
      crackUV.assign(turned.mul(tile.mul(0.18).add(0.38)).add(0.5))
    })
  }

  const cover = () => {
    const p = localP
    const endcap = faceInfo.x.greaterThan(0.55).toVar()
    const face = vec2(endcap.select(p.z.add(p.x.mul(0.44)), p.x.mul(sign(p.z))), p.y).toVar()
    const y = mod(p.y.add(0.01), 0.53).div(0.53).toVar()
    crackUV.assign(vec2(p.x.mul(0.28).add(0.5), p.y.mul(0.41)))
    const bolt = flash(face).toVar()
    const amount = face.x.sub(1.05).mul(0.78).add(y.oneMinus().mul(0.32)).sub(0.07).toVar()
    amount.assign(endcap.select(y.mul(-0.18).add(0.31), amount))
    const high = p.y.greaterThan(2.4).toVar()
    amount.assign(high.select(p.x.add(p.z).sub(1.22).mul(0.64), amount))
    const ink = stoneDots(high.select(p.xz, face), clamp(amount, 0, 0.41)).toVar()
    If(is(2).or(is(3)).or(is(4)), () => {
      If(is(4).not(), () => {
        If(dyed, () => {
          albedo.assign(dye.mul(min(1.22, shade.mul(1.52))))
        })
        // Ink caught on the steps runs down in narrow, uneven drips.
        const run = pow(
          cos(face.x.mul(17).add(sin(face.x.mul(6)).mul(1.4)))
            .mul(0.5)
            .add(0.5),
          6,
        )
        const coverage = smoothstep(
          0.04,
          0.15,
          tint.a.sub(0.24).add(run.mul(0.28)).sub(y.oneMinus().mul(0.27)),
        )
        albedo.assign(mix(albedo, tint.rgb.mul(min(1.27, shade.mul(1.75))), coverage))
      })
      const step1 = smoothstep(0.814, 0.83, y).mul(smoothstep(0.9, 0.95, y).oneMinus())
      const step4 = smoothstep(2.34, 2.35, p.y).mul(smoothstep(2.385, 2.41, p.y).oneMinus())
      const gloss = is(4).select(step4, step1)
      albedo.addAssign(gloss.mul(smoothstep(-0.33, 1.55, face.x.negate()).mul(0.19).add(0.02)))
      If(is(2).and(endcap.not()), () => {
        albedo.assign(mix(vec3(0.006), albedo, bolt))
      })
      albedo.mulAssign(ink.mul(0.95).oneMinus())
      hard.assign(dyed.and(is(4).not()).select(0.71, 0.28))
      If(is(4).and(high).and(faceInfo.z.greaterThan(0.9)), () => {
        const slash = p.x.sub(p.z.mul(0.79)).toVar()
        const shine = smoothstep(0.08, 0.1, slash.add(0.84).abs())
          .oneMinus()
          .add(smoothstep(0.012, 0.039, slash.add(0.65).abs()).oneMinus())
        albedo.addAssign(vec3(0.16).mul(shine).mul(p.z.negate().add(0.6)))
        albedo.assign(mix(albedo, tint.rgb, smoothstep(0.11, 0.9, tint.a)))
        soaked.assign(tint.a)
      })
    })
  }

  const rest = () => {
    const grain = stoneDots(localP.xz, clamp(localP.x.abs().mul(0.94).sub(1.2), 0, 1).mul(0.41)).toVar()
    const emblem = m.seal.sample(faceUV).r.toVar()
    // The crest stands out from a sunken plate.
    const cast = frame(worldP, faceUV, facing, 512)
    const relief = float(1).toVar()
    If(depth.value.greaterThan(0).and(is(6)), () => {
      const plate = (uv: Shade, lod: Shade): Shade => m.seal.sample(uv).level(lod).r.oneMinus()
      const seen = carved(plate, faceUV, 0.085, cast).toVar()
      emblem.assign(m.seal.sample(seen.xy).level(cast.lod).r)
      const side = smoothstep(0.08, 0.3, seen.z).mul(smoothstep(0.7, 0.92, seen.z).oneMinus())
      relief.assign(seen.w.mul(0.6).add(0.4).mul(side.mul(0.45).oneMinus()))
    })
    If(is(11), () => {
      albedo.assign(mix(vec3(0.039), dyed.select(dye, vec3(0.79)), step(0.22, localP.z.abs())))
      albedo.mulAssign(grain.mul(0.68).oneMinus())
    })
      .ElseIf(is(6), () => {
        albedo.assign(mix(vec3(0.016), dyed.select(dye, vec3(0.89)), emblem).mul(relief))
      })
      .ElseIf(dyed.and(is(5)), () => {
        albedo.assign(mix(albedo, dye.mul(1.65).mul(shade), 0.93))
        hard.assign(0.41)
      })
    // Props (2.75) keep their own color. It says what is inside.
    when(
      under(3.5),
      () => {
        If(is(6).not().and(kind.sub(2.75).abs().greaterThan(0.1)), () => {
          albedo.assign(mix(albedo, tint.rgb.mul(max(shade.mul(1.34), 0.18)), tint.a.mul(0.56)))
          albedo.mulAssign(smoothstep(0, 1.2, localP.y).mul(0.26).add(0.74))
        })
      },
      () => {
        const fog = smoothstep(0, 19, worldP.y.negate()).toVar()
        albedo.assign(mix(albedo.mul(0.81), vec3(0.065), fog.mul(0.44).add(0.04)))
        If(is(10), () => {
          albedo.mulAssign(0.72)
          If(dyed, () => {
            const r = length(localP.xz).toVar()
            const track = smoothstep(0.06, 0.14, r.sub(5.75).abs()).oneMinus()
            const collar = step(2.26, r).oneMinus()
            const charge = sin(m.seconds.mul(2.5).add(localP.x.mul(0.57)).add(localP.z.mul(0.44)))
              .mul(0.26)
              .add(0.56)
            albedo.addAssign(dye.mul(track.mul(charge).mul(0.37).add(0.032).add(collar.mul(0.17))))
            hard.assign(0.23)
          })
        })
        If(style.greaterThan(11.5), () => {
          // Long broken strokes slide along a sheet of moving liquid.
          const side = vec2(dot(worldP.xz, vec2(0.8, 0.6)), worldP.y)
          const run = faceInfo.z.greaterThan(0.6).select(worldP.xz, side).toVar()
          const speck = fract(sin(floor(run.x.mul(2.6)).mul(12.9898)).mul(43758.5453)).toVar()
          const pull = style.greaterThan(12.5).select(-1, 1).mul(m.seconds).mul(speck.mul(0.3).add(0.34))
          const stroke = fract(run.y.mul(0.085).add(pull).add(speck.mul(7)))
            .sub(0.5)
            .abs()
            .mul(2)
          const nib = fract(run.x.mul(2.6)).sub(0.5).abs().mul(2)
          const line = smoothstep(0.42, 0.5, stroke.sub(nib.mul(0.45)))
          const body = dyed.select(dye, vec3(0.5)).mul(shade).toVar()
          albedo.assign(
            mix(body.mul(0.42), body.mul(1.35).add(shade.mul(0.12)), line).mul(fog.mul(0.5).oneMinus()),
          )
          hard.assign(0.34)
        })
        If(is(8), () => {
          hard.assign(0.73)
          If(dyed, () => {
            albedo.addAssign(dye.mul(shade).mul(1.54))
          })
        })
      },
    )
    crackUV.assign(vec2(localP.x.mul(0.27).add(0.5), localP.y.mul(0.285)))
  }
  when(under(0.5), paving, () => when(under(1.5), cover, rest))

  const inside = min(crackUV.x, crackUV.y).greaterThan(0).and(max(crackUV.x, crackUV.y).lessThan(1))
  const hole = frame(worldP, crackUV, facing, 512)
  If(state.a.greaterThan(0.025).and(inside), () => {
    const extent = state.a.mul(0.82).add(0.02).toVar()
    const strength = (uv: Shade): Shade =>
      smoothstep(extent.sub(0.13), extent, length(uv.sub(0.5)))
        .oneMinus()
        .mul(0.89)
    const ink = float(m.cracks.sample(crackUV).r).toVar()
    const reach = strength(crackUV).toVar()
    If(depth.value.greaterThan(0).and(reach.greaterThan(0)), () => {
      const split = (uv: Shade, lod: Shade): Shade => m.cracks.sample(uv).level(lod).g.mul(reach)
      const seen = carved(split, crackUV, 0.07, hole).toVar()
      ink.assign(m.cracks.sample(seen.xy).level(hole.lod).r)
      // One wall faces the sun and the other lies in the shade of the lip.
      const slope = split(seen.xy.add(toward(hole).mul(0.008)), hole.lod).sub(seen.z)
      const wall = smoothstep(0.03, 0.1, slope.abs())
      albedo.mulAssign(mix(1, slope.greaterThan(0).select(0.42, 1.2), wall))
      albedo.mulAssign(
        seen.w
          .mul(0.6)
          .add(0.4)
          .mul(smoothstep(0.1, 0.75, seen.z).mul(0.8).oneMinus()),
      )
    })
    albedo.mulAssign(mix(1, ink, reach))
  })
  // A pixel-weight nib around the cut faces. Don't trace the internal
  // triangles of the stone tops, the seal, or the bevels of the paving.
  const paved = under(0.5)
  when(typeof paved === 'boolean' ? !paved : (kind.greaterThan(0.5) as Shade), () => {
    const pixel = max(fwidth(faceUV).mul(pen), vec2(0.0001)).toVar()
    // Bands, the rims of gates and the rail round the court.
    const banded = is(3)
      .or(is(11))
      .or(kind.sub(3).abs().lessThan(0.1).and(faceInfo.z.greaterThan(0.6)))
    // Dark on pale stone, and in the color of the stage on a black one.
    const inlaid = dyed.select(dye.mul(0.7).add(0.04), vec3(0.3))
    const mark = mix(inlaid, albedo.mul(0.36), smoothstep(0.05, 0.12, dot(albedo, vec3(0.3, 0.59, 0.11))))
    albedo.assign(mix(albedo, mark, trimmed(brink).mul(banded.select(0.9, 0))))
    If(faceInfo.y.greaterThan(0.5), () => {
      const border = min(faceUV, faceUV.oneMinus()).div(pixel).toVar()
      const edge = min(border.x, border.y)
      const pressure = sin(localP.y.mul(13).add(localP.x.mul(21)).add(localP.z.mul(3)))
        .mul(0.27)
        .add(0.86)
      const keyline = smoothstep(0.1, pressure.mul(1.23), edge).oneMinus()
      albedo.assign(mix(albedo, vec3(0.003), keyline.mul(0.94)))
    })
    // Blows break the ink line along with the edge it follows. Lamps, seals and
    // the scenery past the court are never struck.
    If(
      chipping.value
        .greaterThan(0)
        .and(kind.lessThan(3.5))
        .and(style.lessThan(5.5).or(is(11))),
      () => {
        const lean = toward(frame(worldP, localP, facing, 1))
        // A prop keeps most of its paint. It says what is inside.
        const hurt = state.a.mul(kind.sub(2.75).abs().lessThan(0.1).select(0.4, 1))
        albedo.assign(chipped(albedo, localP, brink, hurt, lean))
      },
    )
    // What the weather leaves lies over the ink. Seals, lamps and whatever moves
    // stay clean, and a prop keeps most of the color that says what is in it.
    const still = style.lessThan(5.5).or(is(11))
    const prop = kind.sub(2.75).abs().lessThan(0.1)
    const keeps = still
      .select(prop.select(0.32, 1), 0)
      .mul(state.a.mul(0.7).oneMinus())
      .mul(kind.lessThan(3.5).select(tint.a.oneMinus(), 1))
    // Cover, props and gates are cut with their foot at 0. The ground under them may be raised.
    const foot = kind.greaterThan(0.5).and(kind.lessThan(2.9)).select(localP.y, worldP.y)
    const coated = settled(albedo, worldP, faceInfo.z, lip, foot, keeps, m.seconds).toVar()
    albedo.assign(coated.rgb)
    soaked.assign(max(soaked, coated.a))
  })
  // Hush takes the color of a place along with its sound.
  albedo.assign(mix(albedo, vec3(dot(albedo, vec3(0.3, 0.59, 0.11))).mul(vec3(0.8, 0.81, 0.92)), m.drained))
  return { albedo, soaked, hard, contactShade, paintSlope }
}

type LightNode = Shade & {
  light: { isDirectionalLight?: boolean; isPointLight?: boolean; castShadow: boolean }
}
type LightData = { lightDirection: Shade; lightColor: Shade; lightNode: LightNode }
// Two printing passes. Separate the neutral key light from the
// colored point lights so a moving fire still has continuous falloff.
class StoneLight extends LightingModel {
  private sun?: LightData
  private readonly points: LightData[] = []
  private readonly m: Maps
  private readonly kinds: Kinds
  constructor(m: Maps, kinds: Kinds) {
    super()
    this.m = m
    this.kinds = kinds
  }
  override start(builder: NodeBuilder) {
    super.start(builder as never)
    this.print(builder)
  }
  override direct(data: unknown) {
    const lit = data as LightData
    if (lit.lightNode.light.isPointLight) this.points.push(lit)
    // The rim light is for the cast. The stone has its own bounce.
    else if (lit.lightNode.light.castShadow) this.sun = lit
  }

  private print(builder: NodeBuilder) {
    const { m, kinds } = this
    const { under, kind } = kinds
    const { reflectedLight } = (builder as unknown as { context: { reflectedLight: Record<string, Shade> } })
      .context
    const { albedo, soaked, hard, contactShade, paintSlope } = colorStage(m, kinds)
    const { gloom, veil, keyTint, inkTint } = sunlight as unknown as Record<string, Shade>
    const style = surface.y
    const { lightDirection, lightNode } = this.sun!
    const receives = (builder as unknown as { object: { receiveShadow: boolean } }).object.receiveShadow
    const visibility = float(receives && lightNode.shadowNode ? lightNode.shadowNode : 1).toVar()
    const beam = (lightNode.baseColorNode ?? lightNode.colorNode) as Shade
    const key = dot(normalView, lightDirection).toVar()
    const shadeBand = smoothstep(0.04, 0.11, key)
      .mul(0.46)
      .add(smoothstep(0.58, 0.67, key).mul(0.54))
      .toVar()
    const thrown = smoothstep(0.21, 0.76, visibility).oneMinus().toVar()
    // A soft shadow thins out in dots, as everything here does that fades.
    const soft = smoothstep(SHARP, 0.12, softOn()).toVar()
    If(soft.greaterThan(0).and(thrown.greaterThan(0)), () => {
      const dots = stoneDots(worldP.xz.mul(0.4), thrown.mul(0.74))
      thrown.assign(mix(thrown, dots.mul(thrown.mul(0.5).add(0.5)), soft.mul(0.85)))
    })
    const shadow = max(thrown, smoothstep(0.25, 0.64, contactShade)).toVar()
    const darkness = max(shadeBand.oneMinus(), shadow).toVar()
    const exposure = clamp(max(beam.r, max(beam.g, beam.b)).div(1.512), 0.48, 1)
    const light = mix(0.24, 1, shadeBand)
      .mul(mix(1, 0.4, shadow))
      .toVar()
    const level = faceInfo.z.greaterThan(0.6).toVar()
    If(darkness.greaterThan(0.001), () => {
      const upright = vec2(faceInfo.x.greaterThan(0.55).select(localP.z, localP.x), localP.y)
      const paper = level.select(worldP.xz, upright).toVar()
      const nib = hatch(dot(paper, vec2(7.4, 5.3)).add(sin(paper.x.mul(14)).mul(0.051)))
      const screen = stoneDots(paper.mul(0.37), darkness.mul(0.37))
      const strokes = shadow.greaterThan(0.001).select(hatch(dot(paper, vec2(-8.6, 3.7))), 0)
      const seal = style.sub(6).abs().lessThan(0.01)
      const brush = seal.select(0.08, kind.greaterThan(0.5).select(0.68, 1)).toVar()
      light.mulAssign(darkness.mul(nib).mul(brush).mul(0.84).oneMinus())
      light.mulAssign(screen.mul(0.49).add(strokes.mul(shadow).mul(0.28)).mul(brush).oneMinus())
    })
    light.mulAssign(contactShade.mul(0.73).oneMinus())
    // A hairline at the terminator makes even a cast shadow read as ink.
    // A soft one has no such line.
    const hairline = smoothstep(0.03, 0.245, visibility.sub(0.47).abs()).oneMinus()
    light.mulAssign(hairline.mul(soft.oneMinus()).mul(0.69).oneMinus())
    // What hangs over the court shades it in a flat wash with a dotted edge
    // and no pen strokes. Hatching stays the mark of something solid.
    const here = worldP.add(vec3(adrift.x, 0, adrift.y)).toVar()
    const filtered = float(0).toVar()
    when(
      under(3.5),
      () => {
        filtered.assign(sunlightAt(here).oneMinus().mul(darkness.mul(0.8).mul(gloom.oneMinus()).oneMinus()))
      },
      () => {
        // With no sun the scenery is only a shape, but for the lamps in it.
        const lamp = style.sub(8).abs().lessThan(0.01)
        const shape = gloom.mul(min(sunlightAt(here).oneMinus(), 0.98))
        filtered.assign(gloom.greaterThan(0).select(lamp.select(0, shape), 0))
      },
    )
    // Whoever stands on the stone keeps the sky off it and lends it some color.
    const above = vec4(0, 0, 0, 1).toVar()
    when(under(0.5), () => {
      above.assign(overhead(here.xz))
      const open = mix(1, above.a, softShade.strength.mul(0.55))
      filtered.assign(filtered.oneMinus().mul(open).oneMinus())
    })
    If(filtered.greaterThan(0.001), () => {
      const soft = min(1, filtered.div(veil)).toVar()
      const sheet = level.select(worldP.xz, vec2(worldP.x.add(worldP.z), worldP.y))
      const edge = stoneDots(sheet.mul(0.32), soft.mul(0.72))
      filtered.assign(mix(filtered, veil.mul(edge), soft.mul(2.4).mul(soft.oneMinus())))
      light.mulAssign(filtered.oneMinus())
    })
    // Print in the color of the light and mix the shadows from its ink.
    const fill = mix(keyTint, inkTint.mul(vec3(0.86, 0.86, 1.16)), max(darkness, filtered.mul(1.9))).toVar()
    // Their color stains the paper. It never makes it brighter.
    when(under(0.5), () => {
      const most = max(above.r, max(above.g, above.b)).toVar()
      const stain = min(most.mul(softShade.strength).mul(2.6), 0.6)
      fill.mulAssign(mix(vec3(1), above.rgb.div(max(most, 0.004)), stain))
    })
    // Light deepens in color as it thins, then the cold of the room takes over.
    If(gloom.greaterThan(0), () => {
      const hue = lampHue(worldP).toVar()
      const thinned = hue.mul(mix(vec3(1), hue, smoothstep(0.08, 0.7, filtered)))
      fill.assign(mix(fill, mix(thinned, inkTint, smoothstep(0.9, 0.99, filtered)), gloom))
    })
    // The stone throws its own color back at whatever stands on it.
    if (under(0.5) !== true && under(3.5) !== false) {
      const standing = kind.greaterThan(0.5).and(kind.lessThan(3.5)).and(faceInfo.z.lessThan(0.6))
      If(standing, () => {
        const near = smoothstep(0, 2.6, localP.y).oneMinus().mul(0.5)
        fill.mulAssign(mix(vec3(1), m.tones.element(int(0)).mul(1.12), near))
      })
      // Pick up pigment from the paving just outside a gate or bumper.
      // Tint the fill low on the face, leaving its black linework intact.
      const low = kind.lessThan(2.5).and(faceInfo.z.lessThan(0.5)).and(localP.y.lessThan(1.6))
      If(kind.greaterThan(0.5).and(low), () => {
        const outward = cameraWorldMatrix.mul(vec4(normalView, 0)).xz
        const at = worldP.xz
          .div(FIELD)
          .add(0.5)
          .add(outward.mul(0.53 / FIELD))
        const c = m.wet.sample(at).level(0).toVar()
        const stain = c.rgb.div(max(c.a, 0.004))
        const bleed = c.a.mul(m.wane).mul(smoothstep(0.05, 1.6, localP.y).oneMinus())
        fill.mulAssign(mix(vec3(1), stain.mul(0.38).add(0.84), bleed))
      })
    }
    const printed = albedo.mul(light).mul(exposure).mul(fill).toVar()
    const glow = albedo.mul(soaked.mul(0.09).add(hard.mul(0.14))).toVar()
    const bounce = vec3(0).toVar()
    const lit = float(0).toVar()
    // Only the local lights pick up the relief of a stain. Keep
    // the broad sunlit bands continuous across the illustration.
    const dented = normalize(
      normalView.sub(cameraViewMatrix.mul(vec4(paintSlope.x, 0, paintSlope.y, 0)).xyz.mul(0.32)),
    )
    const flatStone = style.sub(1).abs().lessThan(0.01).toVar()
    const normal = flatStone.and(soaked.greaterThan(0.01)).select(dented, normalView).toVar()
    const strength = soaked.mul(0.64).add(0.025).add(hard).toVar()
    const field = worldP.xz.div(FIELD).add(0.5).toVar()
    // Only what stands near a spell shows its grain. See relief.ts.
    const open = float(1).toVar()
    const peak = float(SHININESS).toVar()
    const close = this.points
      .map(({ lightNode: lamp }) => {
        const delta = lamp.getLightVector(builder) as Shade
        const far = lamp.cutoffDistanceNode as Shade
        const bright = dot(lamp.colorNode as Shade, vec3(1)).greaterThan(0.001)
        return bright.and(dot(delta, delta).lessThan(far.mul(far)))
      })
      .reduce((a, b) => a.or(b))
    If(grained.value.greaterThan(0).and(close), () => {
      const endOn = faceInfo.x.greaterThan(0.55)
      const spot = level.select(worldP.xz, vec2(endOn.select(localP.z, localP.x), localP.y))
      const cut = grain(spot).toVar()
      const seen = (way: Shade): Shade => cameraViewMatrix.mul(vec4(way, 0)).xyz
      const out = cameraWorldMatrix.mul(vec4(normalView, 0)).xyz.toVar()
      const along = normalize(vec3(out.z, 0, out.x.negate()).add(vec3(1e-5, 0, 0)))
      const side = seen(level.select(vec3(1, 0, 0), along))
      const up = seen(level.select(vec3(0, 0, 1), vec3(0, 1, 0)))
      // A film of water or wet paint fills the cuts.
      const dry = soaked.oneMinus()
      normal.assign(normalize(bent(normal, side, up, cut.xy.mul(dry))))
      open.assign(mix(1, cut.w, dry))
      peak.assign(mix(SHININESS * 2.2, SHININESS * 0.4, cut.z))
      strength.addAssign(cut.z.oneMinus().mul(dry).mul(0.22))
    })
    for (const { lightNode: lamp, lightColor, lightDirection: toward } of this.points) {
      const color = lamp.colorNode as Shade
      const delta = lamp.getLightVector(builder) as Shade
      const cutoff = lamp.cutoffDistanceNode as Shade
      const d2 = dot(delta, delta)
      const reaches = cutoff.lessThanEqual(0).or(d2.lessThan(cutoff.mul(cutoff)))
      If(dot(color, vec3(1)).greaterThan(0.001).and(reaches), () => {
        lit.assign(1)
        const facing = dot(normal, toward).toVar()
        If(facing.greaterThan(0), () => {
          const arriving = vec3(lightColor)
            .mul(open.lessThan(1).select(pried(facing, open), 1))
            .toVar()
          If(flatStone, () => {
            // Look up to two metres towards the light in the existing
            // contact map. A prop foot occludes a passing spark or flame.
            const ray = cameraWorldMatrix
              .mul(vec4(delta, 0))
              .xz.mul(inverseSqrt(d2.add(9)))
              .div(FIELD)
              .toVar()
            const read = (k: number): Shade => m.contact.sample(field.add(ray.mul(k))).level(0).r
            arriving.mulAssign(
              smoothstep(0.01, 0.42, min(read(1), read(2)))
                .mul(0.82)
                .add(0.18),
            )
          })
          const irradiance = min(facing, 1).mul(arriving).toVar()
          bounce.addAssign(irradiance.mul(albedo).div(Math.PI))
          const half = normalize(toward.add(toEye)).toVar()
          const dotVH = clamp(dot(toEye, half), 0, 1).toVar()
          const fresnel = exp2(dotVH.mul(-5.55473).sub(6.98316).mul(dotVH))
          const f0 = this.specular
          const lobe = pow(clamp(dot(normal, half), 0, 1), peak).mul(peak.mul(0.5).add(1).div(Math.PI))
          const gloss = f0.mul(fresnel.oneMinus()).add(fresnel).mul(0.25).mul(lobe)
          bounce.addAssign(irradiance.mul(gloss).mul(strength))
        })
      })
    }
    // The spells that no lamp follows. Upright stone takes the light that falls
    // just in front of it, and the top of a cover stands above all of it.
    if (under(3.5) !== false)
      If(spellsLit, () => {
        const outward = cameraWorldMatrix.mul(vec4(normalView, 0)).xz
        const at = here.xz.add(level.select(vec2(0), outward.mul(0.6)))
        const share = level.select(
          smoothstep(0.3, 1.1, worldP.y).oneMinus(),
          // Nothing under the rim of the court faces a spell on top of it.
          smoothstep(0.4, 3.4, worldP.y)
            .oneMinus()
            .mul(smoothstep(-0.7, -0.1, worldP.y)),
        )
        const landed = spelled(at).mul(share).toVar()
        If(landed.r.add(landed.g).add(landed.b).greaterThan(0.004), () => {
          lit.assign(1)
          bounce.addAssign(landed.mul(albedo).div(Math.PI))
        })
      })
    // Share headroom across the three channels. Overlapping lights
    // approach their combined hue without bleaching the paint white.
    const gain = max(bounce.r, max(bounce.g, bounce.b)).add(1).reciprocal()
    const share = lit.greaterThan(0).select(gain, 1)
    reflectedLight.indirectDiffuse.assign(printed.add(glow).add(bounce).mul(share))
  }
  private readonly specular = vec3(0.0528606)
}
const SHININESS = 32

class StoneMaterial extends MeshPhongNodeMaterial {
  readonly penned = true
  // Three only sends a still thing's numbers again if its material holds a node.
  // Without one the rain, the light and every other clock here would stand still.
  readonly clock: Maps['seconds']
  private readonly m: Maps
  private readonly fixed?: number
  constructor(m: Maps, fixed?: number) {
    super()
    this.m = m
    this.clock = m.seconds
    this.fixed = fixed
    this.flatShading = true
  }
  private get kinds(): Kinds {
    const { fixed } = this
    const kind = (fixed === undefined ? surface.z : float(fixed)) as Shade
    // The paving has a shader of its own, so whatever shares this one stands on it.
    if (fixed === undefined) return { kind, under: (n) => (n > 0.5 ? (kind.lessThan(n) as Shade) : false) }
    return { kind, under: (n) => fixed < n }
  }
  override customProgramCacheKey() {
    return super.customProgramCacheKey() + '|stone' + (this.fixed ?? '')
  }
  // Blocks turn, bob and sink before they are put in their places.
  override setupPosition(builder: NodeBuilder) {
    const { seconds, level } = this.m
    const placed = (referenceAttribute('instanceMatrix', 'mat4') as Shade).toVar()
    const at = positionGeometry.toVar()
    const spot = placed.element(int(3)).toVar()
    const phase = dot(spot.xz, vec2(0.59, 0.32)).toVar()
    const spun = (p: Shade, a: Shade): Shade =>
      vec2(cos(a).mul(p.x).sub(sin(a).mul(p.y)), sin(a).mul(p.x).add(cos(a).mul(p.y)))
    const moves = finish.y
    If(moves.equal(7), () => {
      at.xy.assign(spun(at.xy, seconds.mul(0.33).add(phase)))
    })
      .ElseIf(moves.equal(8).or(moves.equal(9)), () => {
        at.y.addAssign(sin(seconds.mul(1.27).add(phase)).mul(0.18))
      })
      .ElseIf(moves.equal(10), () => {
        at.xz.assign(spun(at.xz, seconds.mul(0.115).mul(sign(spot.x)).add(phase)))
      })
    const world = modelWorldMatrix.mul(placed).toVar()
    const seen = world.mul(vec4(at, 1)).xyz.toVar()
    const away = vec2(0).toVar()
    If(chipKind.lessThan(3.5), () => {
      // A parapet stands on the edge of its stone, so ask just inside it.
      away.assign(carriedAt(world.mul(vec4(0, 0, -0.3, 1)).xz))
      seen.x.subAssign(away.x)
      seen.z.subAssign(away.y)
    })
    If(chipKind.lessThan(0.5).or(chipKind.equal(3)), () => {
      const drop = sunk(level.sample(seen.xz.div(FIELD).add(0.5)).level(0).toVar())
        .mul(CRATER)
        .toVar()
      at.y.subAssign(drop)
      seen.y.subAssign(drop)
    })
    // Snow lies in mounds on what was cut for it.
    if (this.fixed === undefined)
      If(chipKind.greaterThan(0.5).and(chipKind.lessThan(2.9)).and(normalGeometry.y.greaterThan(0.8)), () => {
        // As much of it as its color shows. See `keeps` above.
        const keeps = chipKind.sub(2.75).abs().lessThan(0.1).select(0.32, 1).mul(wear.w.mul(0.7).oneMinus())
        at.y.addAssign(heaped(brinkAt, finish.w, seen.xz, keeps))
      })
    adrift.assign(away)
    worldP.assign(seen)
    // A page carries its fires with it, so ask where the stone really is.
    hot.assign(heat.above(seen.add(vec3(away.x, 0, away.y))))
    positionLocal.assign(at)
    return super.setupPosition(builder as never)
  }
  override setupLightingModel() {
    return new StoneLight(this.m, this.kinds) as never
  }
  override setupOutput(builder: NodeBuilder, out: Shade) {
    return super.setupOutput(builder as never, vec4(display(out.rgb), out.a) as never)
  }
}

// Static screen print and wet paint share the same world projection. Chips,
// heaved paving and fragments keep their registration when a slab breaks. On a
// moving floor `worldP` is the place on the closed floor, and `adrift` is how
// far that page has gone.
//
// Name the `kind` when everything the material covers is of one kind. The chip
// then gets a shader with nothing in it for the others. A branch isn't enough:
// many chips work out both sides.
const shared = new WeakMap<Pigment, Maps>()
export function printMaterial(
  paint: Pigment,
  court: Court,
  world: ReturnType<typeof worldColor>,
  seal: Texture,
  cracks: Texture,
  time: Clock,
  drained: Clock,
  kind?: number,
) {
  let maps = shared.get(paint)
  if (!maps) shared.set(paint, (maps = readings(paint, court, world, seal, cracks, time, drained)))
  // Derive each face normal from its final position, including heaved slabs
  // and rotating machinery. The cuts in stands.ts are already faceted.
  return new StoneMaterial(maps, kind)
}
