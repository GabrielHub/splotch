import { Color, SphericalHarmonics3, Vector3 } from 'three'
import {
  clamp,
  dot,
  Fn,
  getShIrradianceAt,
  If,
  length,
  max,
  mix,
  normalize,
  normalView,
  normalWorld,
  positionWorld,
  smoothstep,
  sqrt,
  uniform,
  uniformArray,
  vec2,
  vec3,
} from 'three/tsl'
import { nearest } from './courtField.ts'
import { look, shown } from './looks.ts'
import { toEye, type Shade } from './shade.ts'

// What lights a body besides the sun and the spells: the whole sky of the floor
// it is on. Cold from the shaded side, warm from the bright one, and the color
// of the stone from below.
export const skyLight = look('skyLight', {
  title: 'Each floor lights a body from all round, and walls keep some of it off',
  on: true,
  free: true,
  ms: 0.5,
})
export const sunRim = look('sunRim', {
  title: 'A hard bright edge on the side away from each floor’s sun',
  on: true,
  free: true,
  ms: 0.1,
})

const harmonics = new SphericalHarmonics3()
const sky = uniformArray(harmonics.coefficients, 'vec3')
const rim = { toward: uniform(new Vector3(0, 0, -1)), color: uniform(new Color()) }
// Both wait for a match. The menu keeps the light of its white page.
const open = uniform(0)
const edged = uniform(0)
export const skyLevels = [open, edged]

const around: Vector3[] = Array.from({ length: 96 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 96
  const r = Math.sqrt(1 - y * y)
  return new Vector3(r * Math.cos(i * 2.39996), y, r * Math.sin(i * 2.39996))
})
const basis: number[] = Array.from({ length: 9 }, () => 0)
const tone = new Color()
const luma = (v: { x: number; y: number; z: number }) => 0.3 * v.x + 0.59 * v.y + 0.11 * v.z
const above = new Vector3()
export const LIFT = 1.1

export type Sky = { sun: Vector3; key: Color; ink: Color; haze: Color; ground: Color }
// Take the light that comes from every side and keep nine colors of it, which is
// all that a body with flat sides can tell apart.
export function gather({ sun, key, ink, haze, ground }: Sky) {
  const { coefficients } = harmonics
  for (const c of coefficients) c.set(0, 0, 0)
  for (const way of around) {
    const toSun = Math.max(0, way.dot(sun))
    if (way.y < 0) tone.copy(ground).multiplyScalar(0.62)
    else {
      tone.copy(haze).lerp(key, 0.35 + 0.65 * toSun)
      tone.lerp(ink, 0.75 * Math.sqrt(way.y) * (1 - toSun))
      // Deepen it. The tints themselves are kept close to white.
      tone.setRGB(tone.r ** 2.2, tone.g ** 2.2, tone.b ** 2.2).multiplyScalar(1 + 1.2 * toSun ** 6)
    }
    SphericalHarmonics3.getBasisAt(way, basis)
    const share = (4 * Math.PI) / around.length
    coefficients.forEach((c, i) => {
      c.x += tone.r * basis[i] * share
      c.y += tone.g * basis[i] * share
      c.z += tone.b * basis[i] * share
    })
  }
  // The top of a body keeps the brightness it had, and a little for its sides.
  harmonics.getIrradianceAt(above.set(0, 1, 0), above)
  harmonics.scale(LIFT / Math.max(0.01, luma(above)))
  // The edge comes from behind, across from the sun. When the sun itself is
  // behind, the edge is the sun's own.
  // As it goes round behind, one turns into the other.
  const behind = Math.min(1, Math.max(0, 0.5 - sun.z * 5))
  rim.toward.value.set((2 * behind - 1) * sun.x * 0.86, 0.45, -0.81).normalize()
  rim.color.value.copy(ink).lerp(key, behind).lerp(key, 0.25)
}
export function openSky(gloom: number) {
  // With no sun there is no sky either.
  open.value = shown(skyLight) ? 1 - gloom : 0
  edged.value = shown(sunRim) ? 1 - gloom : 0
}
export const closeSky = () => void (open.value = edged.value = 0)

// How much of the sky a wall leaves, and in xy which way is clear of it.
const cleared = Fn(([p]: [Shade]) => {
  const out = vec3(0, 0, 0).toVar()
  const wall = nearest(p.xz).toVar()
  const rise = max(wall.w.sub(p.y), 0).toVar()
  const d = max(wall.z, 0.05).toVar()
  If(rise.greaterThan(0).and(d.lessThan(3.5)), () => {
    const off = (x: number, z: number): Shade => nearest(p.xz.add(vec2(x, z))).z
    const away = vec2(off(0.4, 0).sub(off(-0.4, 0)), off(0, 0.4).sub(off(0, -0.4)))
    const taken = d
      .div(sqrt(d.mul(d).add(rise.mul(rise))))
      .oneMinus()
      .mul(0.5)
    out.assign(vec3(away.div(max(length(away), 0.05)), taken.mul(smoothstep(3.5, 2, d))))
  })
  return out
})

// The color a body has once the sky has fallen on it.
export const underSky = Fn(([base]: [Shade]) => {
  const out = vec3(base).toVar()
  If(open.greaterThan(0), () => {
    const wall = cleared(positionWorld).toVar()
    // Bend the way it faces towards the open side: that is where its light is.
    const facing = normalize(normalWorld.add(vec3(wall.x, 0.3, wall.y).mul(wall.z.mul(1.6))))
    const light = getShIrradianceAt(facing, sky)
    const shut = dot(normalWorld.xz, wall.xy).mul(-0.8).add(1).mul(wall.z)
    out.mulAssign(mix(vec3(1), light, skyLight.strength.mul(0.9)).mul(shut.oneMinus()))
  })
  return out
})
// One flat strip of light along the edge, cut as hard as the ink beside it.
export const underRim = Fn(([base]: [Shade]) => {
  const out = vec3(base).toVar()
  If(edged.greaterThan(0), () => {
    const turned = clamp(dot(toEye, normalView), 0, 1).oneMinus()
    const strip = smoothstep(0.42, 0.47, turned).mul(smoothstep(0.1, 0.18, dot(normalWorld, rim.toward)))
    out.addAssign(rim.color.mul(strip).mul(sunRim.strength.mul(0.42)))
  })
  return out
})
// The light that a surface facing this way gets, for the tests.
export const skyFrom = (facing: Vector3) => harmonics.getIrradianceAt(facing, new Vector3())
