import {
  acesFilmicToneMapping,
  agxToneMapping,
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
  log2,
  Loop,
  max,
  mix,
  neutralToneMapping,
  sin,
  sRGBTransferEOTF,
  sRGBTransferOETF,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { SIDE } from './grades.ts'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'

// What a camera would do to the light in the picture. Our paper is close to
// white already, so most of this dims it, and none of it is on.

const gray = 'It dims the white stone, and the paper is meant to stay the brightest thing on the page'

export const curve = look('curve', {
  title: 'Tone curve: 1 ACES, 2 AgX, 3 filmic, 4 neutral',
  on: false,
  gpu: true,
  ms: 0.5,
  amount: 4,
  why: gray,
})
// Daylight on white stone is 15 on this scale, and each step down lets in twice
// the light.
export const exposure = look('exposure', {
  title: 'Exposure, in EV100. 15 is bright sun and changes nothing',
  on: false,
  gpu: true,
  ms: 0.5,
  amount: 14,
  why: 'Every floor is already lit to suit its warnings',
})
export const adaptation = look('adaptation', {
  title: 'Eyes that get used to the light',
  on: false,
  gpu: true,
  ms: 0.6,
  why: 'A warning would change its brightness because of a spell somewhere else',
})
export const localExposure = look('localExposure', {
  title: 'Exposure that differs across the picture',
  on: false,
  gpu: true,
  ms: 0.6,
  amount: 0.5,
  why: gray,
})
export const grade = look('grade', {
  title: 'Color grade: 1 warm, 2 cold, 3 newsprint, 4 to 6 for color blindness',
  on: false,
  gpu: true,
  ms: 0.5,
  why: 'Every floor has a light of its own. 4 to 6 belong to a setting that players choose',
})
export const whiteBalance = look('whiteBalance', {
  title: 'Color of the light, in thousands of kelvin. 6.5 changes nothing',
  on: false,
  gpu: true,
  ms: 0.5,
  amount: 5.2,
  why: 'Every floor has a light of its own',
})
// Whichever is on, the picture has to hold light brighter than paper. That is
// another kind of picture, for which the first frame has some shaders built again,
// so none of these is for switching on in the middle of a fight.
export const LIGHT = [curve, exposure, adaptation, localExposure]
export const COLOR = [grade, whiteBalance]

const SUNNY = 15
// How bright a typical page is, as a power of two. Eyes used to it see it as is.
const PAGE = -1.1

// John Hable's curve, from Uncharted 2, scaled so that light of 11 is white.
const filmic = (light: Shade): Shade => {
  const f = (x: Shade): Shade =>
    x
      .mul(x.mul(0.15).add(0.05))
      .add(0.004)
      .div(x.mul(x.mul(0.15).add(0.5)).add(0.06))
      .sub(0.02 / 0.3)
  return f(light.mul(2)).div(f(float(11.2)))
}

const brightness = (c: Shade): Shade => dot(sRGBTransferEOTF(max(c, 0)), vec3(0.2126, 0.7152, 0.0722))
// The picture shrunk to a few dots, each as bright as its part of the picture.
export const metered = (picture: Shade, at: Shade, cell: Shade): Shade =>
  Fn(() => {
    const sum = float(0).toVar()
    Loop(4, 4, ({ i, j }: { i: Shade; j: Shade }) => {
      const off = vec2(i, j).add(0.5).div(4).sub(0.5)
      const c = picture.sample(at.add(off.mul(cell))).level(0).rgb
      sum.addAssign(log2(max(brightness(c), 0.004)))
    })
    return vec4(sum.div(16), 0, 0, 1)
  })()

export const METER = [48, 27] as const
// One dot that follows the middle of the picture. `share` is how far it goes.
export const adapted = (meter: Shade, before: Shade, share: Shade): Shade =>
  Fn(() => {
    const sum = vec2(0).toVar()
    Loop(METER[0], METER[1], ({ i, j }: { i: Shade; j: Shade }) => {
      const off = vec2(i, j).add(0.5).div(vec2(METER[0], METER[1])).sub(0.5)
      const w = length(off).mul(1.4).oneMinus()
      sum.addAssign(vec2(meter.load(ivec2(i, j)).r, 1).mul(w))
    })
    const now = clamp(sum.x.div(sum.y), -4, 1)
    return vec4(mix(before.load(ivec2(0, 0)).r, now, share), 0, 0, 1)
  })()

// From light to finished color. `meter` and `eye` are the two above.
export const developed = (picture: Shade, meter: Shade, eye: Shade, table: Shade, at: Shade): Shade =>
  Fn(() => {
    const c = vec3(picture.sample(at).level(0).rgb).toVar()
    const lit = LIGHT.map((l) => l.value as Shade).reduce((a, b) => a.add(b))
    If(lit.greaterThan(0), () => {
      const light = sRGBTransferEOTF(max(c, 0)).toVar()
      const stops = float(0).toVar()
      If(exposure.value.greaterThan(0), () => {
        stops.addAssign(float(SUNNY).sub(exposure.strength))
      })
      If(adaptation.value.add(localExposure.value).greaterThan(0), () => {
        const page = float(PAGE).toVar()
        If(adaptation.value.greaterThan(0), () => {
          const used = eye.load(ivec2(0, 0)).r
          stops.addAssign(clamp(page.sub(used), -1.5, 1.5).mul(adaptation.strength))
          page.assign(used)
        })
        If(localExposure.value.greaterThan(0), () => {
          const near = float(0).toVar()
          Loop(3, 3, ({ i, j }: { i: Shade; j: Shade }) => {
            const off = vec2(i, j).sub(1).mul(1.5).div(vec2(METER[0], METER[1]))
            near.addAssign(meter.sample(at.add(off)).level(0).r)
          })
          stops.addAssign(clamp(page.sub(near.div(9)), -2, 2).mul(localExposure.strength))
        })
      })
      light.mulAssign(exp2(stops))
      const pick = int(curve.strength.add(0.5)).mul(int(curve.value)).toVar()
      If(pick.equal(1), () => light.assign(acesFilmicToneMapping(light, float(1))))
        .ElseIf(pick.equal(2), () => light.assign(agxToneMapping(light, float(1))))
        .ElseIf(pick.equal(3), () => light.assign(filmic(light)))
        .ElseIf(pick.equal(4), () => light.assign(neutralToneMapping(light, float(1))))
      c.assign(sRGBTransferOETF(clamp(light, 0, 1)))
    })
    If(grade.value.add(whiteBalance.value).greaterThan(0), () => {
      const spot = clamp(c, 0, 1)
        .mul(SIDE - 1)
        .add(0.5)
        .div(SIDE)
      c.assign(table.sample(spot).level(0).rgb)
    })
    return vec4(c, 1)
  })()

export const grain = look('grain', {
  title: 'Film grain',
  on: false,
  gpu: true,
  ms: 0.2,
  amount: 0.5,
  why: 'Still paper starts to crawl, and movement is what warns a player',
})
// Grain that is drawn anew a few times a second, like a held drawing in a film.
// It shows most on middle grays and hardly at all on white paper or black ink.
export const grained = (c: Shade, at: Shade, beat: Shade): Shade => {
  const p = at.add(vec2(beat.mul(37.7), beat.mul(17.3)))
  const noise = (q: Shade): Shade => fract(sin(dot(q, vec2(12.9898, 78.233))).mul(43758.5453))
  const n = noise(p)
    .add(noise(p.add(0.37)))
    .sub(1)
  const y = dot(c, vec3(0.3, 0.6, 0.1))
  return c.add(n.mul(y.mul(y.oneMinus()).mul(4).add(0.12)).mul(0.16).mul(grain.strength))
}
