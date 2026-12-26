import { Color, Texture, Vector2 } from 'three'
import { cameraViewMatrix, Fn, mix, normalize, texture, uniform, vec3 } from 'three/tsl'
import type { Shade } from './shade.ts'

// Metres of the world that the maps of the court cover.
export const FIELD = 50

// Shaders share these, so one update moves the floor, the air and the cast.
// They live apart from stageLight.ts because the menu's fighters need them.
export const sunlight = {
  // Where the sun gets through to the court, and how much it loses elsewhere.
  gobo: texture(new Texture()),
  veil: uniform(0),
  // 1 where the place has no sun at all, and everything past the court is dark.
  gloom: uniform(0),
  // How far light travels across the court for each metre it falls.
  slant: uniform(new Vector2(0.5, -0.4)),
  keyTint: uniform(new Color(1, 1, 1)),
  inkTint: uniform(new Color(1, 1, 1)),
  // Display colors for the air near the court, below it and in the light.
  mist: uniform(new Color()),
  abyss: uniform(new Color()),
  shaft: uniform(new Color()),
}

const { gobo, veil, gloom, slant } = sunlight
// Where the light that reaches a point crossed the level of the court.
const under = (p: Shade) => p.xz.add(slant.mul(p.y)).div(FIELD).add(0.5)

// The share of the sun that reaches a point. 1 is all of it.
export const sunlightAt = Fn(([p]: [Shade]) =>
  veil.lessThanEqual(0).select(1, veil.mul(gobo.sample(under(p)).r.oneMinus()).oneMinus()),
).setLayout({ name: 'sunlightAt', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] })
// The color of what lights a point where there is no sun to do it.
export const lampHue = Fn(([p]: [Shade]) => gobo.sample(under(p)).gba).setLayout({
  name: 'lampHue',
  type: 'vec3',
  inputs: [{ name: 'p', type: 'vec3' }],
})
// What a body shows of itself there: a black shape until some light finds it.
export const lamplit = Fn(([p]: [Shade]) =>
  vec3(0.022, 0.026, 0.05).add(sunlightAt(p).mul(mix(vec3(1), lampHue(p), 0.7))),
).setLayout({ name: 'lamplit', type: 'vec3', inputs: [{ name: 'p', type: 'vec3' }] })
// Towards the sun, in the world and as the camera sees it.
export const sunward = normalize(vec3(slant.x.negate(), 1, slant.y.negate()))
export const sunwardInView = cameraViewMatrix.mul(vec3(sunward).toVec4(0) as Shade).xyz
// Dims a color to what the lamps show of it at this place in the world.
export const gloomed = (p: Shade) => mix(vec3(1), lamplit(p), gloom)
