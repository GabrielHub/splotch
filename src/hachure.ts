import {
  atan,
  cos,
  dot,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  length,
  max,
  normalize,
  sin,
  smoothstep,
  vec2,
} from 'three/tsl'
import { CRATER } from './collision.ts'
import { crest } from './floorCast.ts'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'
import { FIELD, sunlight } from './sunlight.ts'

// How a map drawn in ink shows a hill: short strokes that run down its sides,
// heavy where the sun doesn't reach and fine where it does. The slopes are gentle,
// so without them raised ground would only show where something stands on it.
const hills = look('hachures', {
  title: 'Pen strokes down the sides of raised ground',
  on: true,
  free: true,
  ms: 0.18,
})
// Whether this court has anything to draw them on.
export const hilly = crest.greaterThan(0).and((hills.value as Shade).greaterThan(0)) as Shade
const EIGHTH = Math.PI / 4
const STROKES = 2.9
// How dark raised ground is printed at a point of the closed floor.
export const hachures = Fn(([elevation, p]: [Shade, Shade]) => {
  const height = (x: number, z: number): Shade =>
    elevation
      .sample(p.add(vec2(x, z)).div(FIELD).add(0.5))
      .level(0)
      .b.mul(CRATER)
  const ink = float(0).toVar()
  const climb = vec2(height(0.8, 0).sub(height(-0.8, 0)), height(0, 0.8).sub(height(0, -0.8)))
    .div(1.6)
    .toVar()
  const steep = smoothstep(0.03, 0.09, length(climb)).toVar()
  If(steep.greaterThan(0), () => {
    // Eight flat sides, or the strokes would bend round the hill like a ring.
    const way = floor(atan(climb.y, climb.x).div(EIGHTH).add(0.5)).mul(EIGHTH).toVar()
    const up = vec2(cos(way), sin(way)).toVar()
    const s = dot(p, vec2(up.y.negate(), up.x)).mul(STROKES).toVar()
    const which = fract(sin(floor(s).add(way.mul(3.1)).mul(12.9898)).mul(43758.5453)).toVar()
    // From the foot of the slope, 0, to the top of the highest hill, 1.
    const at = height(0, 0).div(max(crest, 0.01)).toVar()
    const away = dot(up, normalize((sunlight.slant as Shade).negate()))
      .mul(0.5)
      .add(0.5)
      .toVar()
    const length_ = smoothstep(which.mul(0.2), which.mul(0.2).add(0.12), at).mul(
      smoothstep(which.mul(0.12).add(0.84), which.mul(0.12).add(0.94), at).oneMinus(),
    )
    const wide = away.mul(0.2).add(0.05).mul(at.mul(0.8).add(0.35)).toVar()
    const px = max(0.02, fwidth(s)).toVar()
    const stroke = smoothstep(wide.sub(px), wide.add(px), fract(s).sub(0.5).abs()).oneMinus()
    ink.assign(stroke.mul(length_).mul(steep).mul(0.8).max(away.mul(steep).mul(0.24)))
  })
  return ink
})
