import { PhongLightingModel, type NodeBuilder } from 'three/webgpu'
import {
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  Fn,
  If,
  max,
  mix,
  normalize,
  normalView,
  positionView,
  pow,
  property,
  sin,
  smoothstep,
  sqrt,
  vec3,
} from 'three/tsl'
import { look } from './looks.ts'
import { type Shade, toEye } from './shade.ts'

export const metal = look('metal', {
  title: 'Blades, armor and steel shine like metal',
  on: true,
  ms: 0,
})
export const film = look('film', {
  title: 'Rainbows in the skin of a bubble',
  on: true,
  ms: 0,
  free: true,
})
export const through = look('through', {
  title: 'Spells shine through slimes, leaves and capes',
  on: true,
  ms: 0,
})

// Light that comes back from both sides of a thin skin. The two halves meet a
// little out of step, by how thick it is and how steeply they went through, and
// so each color is loud or quiet on its own. Give the cosine of the angle it is
// seen at, and its thickness in nanometres.
export const rainbow = Fn(([facing, thick]: Shade[]) => {
  const inside = sqrt(
    facing
      .mul(facing)
      .oneMinus()
      .div(1.33 * 1.33)
      .oneMinus(),
  )
  const late = thick.mul(inside).mul(2 * 1.33 * Math.PI * 2)
  return cos(late.div(vec3(645, 530, 450)))
    .mul(-0.5)
    .add(0.5)
})

// What the light has to say to a surface, gathered light by light: the glint it
// throws off metal, and what comes through from behind.
const glint = property('vec3', 'glint') as Shade
const behind = property('vec3', 'behind') as Shade
export const shone = { glint, behind }

// Which way along the face a value grows. Metal is brushed along the blade.
const grain = (along: Shade): Shade => {
  const [px, py] = [dFdx(positionView), dFdy(positionView)]
  const way = cross(py, normalView)
    .mul(dFdx(along))
    .add(cross(normalView, px).mul(dFdy(along)))
  return normalize(way.add(vec3(1e-6, 0, 0)))
}

type Lit = { lightDirection: Shade; lightColor: Shade; lightNode: { light: { isPointLight?: boolean } } }
// `steel` is how much of a surface is metal, and `soft` how much light it lets
// through. Leave one out and its half of the work is never written.
export class ShineLight extends PhongLightingModel {
  private readonly parts: { steel?: () => Shade; along?: Shade; soft?: () => Shade }
  private steel?: Shade
  private soft?: Shade
  private brushed?: Shade
  constructor(parts: { steel?: () => Shade; along?: Shade; soft?: () => Shade }) {
    super(false)
    this.parts = parts
  }
  override start(builder: NodeBuilder) {
    const { steel, along, soft } = this.parts
    glint.assign(vec3(0))
    behind.assign(vec3(0))
    this.steel = steel?.().mul(metal.value).toVar()
    this.soft = soft?.().mul(through.value).toVar()
    this.brushed = along && grain(along).toVar()
    super.start(builder)
  }
  override direct(lit: never, builder: NodeBuilder) {
    ;(super.direct as (lit: never, builder: NodeBuilder) => void)(lit, builder)
    const { lightDirection, lightColor, lightNode } = lit as Lit
    const { steel, soft, brushed } = this
    if (steel && brushed)
      If(steel.greaterThan(0), () => {
        glint.addAssign(lightColor.mul(brushedLobe(lightDirection, brushed)))
      })
    // Only spells. The sun has a say of its own in each of these.
    if (soft && lightNode.light.isPointLight)
      If(soft.greaterThan(0), () => {
        // It scatters on the way, so it leaves the far side in a wide soft cone.
        const out = normalize(lightDirection.add(normalView.mul(0.45))).negate()
        const seen = pow(clamp(dot(toEye, out), 0, 1), 2.5)
        const wrap = clamp(dot(normalView, lightDirection).negate().mul(0.6).add(0.4), 0, 1)
        behind.addAssign(lightColor.mul(seen.mul(1.2).add(wrap.mul(0.7))))
      })
  }
}

// How much light tiny brushed scratches throw at the eye: GGX, stretched across
// the way they run, with the shadows the scratches cast on each other. How rough
// it is along them and across them.
const ALONG = 0.16,
  ACROSS = 0.46
const brushedLobe = (light: Shade, way: Shade) =>
  Fn(() => {
    const n = normalView
    const facing = clamp(dot(n, light), 0, 1).toVar()
    const seen = clamp(dot(n, toEye), 0.05, 1).toVar()
    const half = normalize(light.add(toEye)).toVar()
    const side = cross(n, way).toVar()
    const [h, t, b] = [dot(n, half), dot(way, half).div(ACROSS), dot(side, half).div(ALONG)]
    const spread = h.mul(h).add(t.mul(t)).add(b.mul(b)).toVar()
    const facets = float(1 / (Math.PI * ALONG * ACROSS)).div(spread.mul(spread))
    const rough = float(Math.sqrt(ALONG * ACROSS))
    const veil = (x: Shade): Shade => x.mul(rough.oneMinus()).add(rough)
    return facets.mul(facing).div(max(0.05, veil(facing).mul(veil(seen)).mul(4)))
  })()

// A drawing of polished metal: the room it mirrors is a few flat plates, with the
// black line of the horizon between floor and sky. `up` is how far up the
// mirrored ray looks, and `sharp` the width of a pixel there.
export const forged = Fn(([color, up, sharp, scratches, light]: Shade[]) => {
  const y = up.add(scratches.mul(0.012)).toVar()
  const w = max(sharp, 0.012).toVar()
  const from = (edge: number): Shade => smoothstep(w.negate().add(edge), w.add(edge), y)
  const room = vec3(color.mul(0.8)).toVar()
  room.assign(mix(room, color.mul(0.22), from(-0.09)))
  room.assign(mix(room, color.mul(1.25), from(-0.05)))
  // It pales where it faces the light, whatever its own color is.
  room.assign(mix(room, color.mul(1.1).add(0.55), from(0.14)))
  room.assign(mix(room, color.mul(1.6), from(0.27)))
  return room.mul(light).mul(scratches.mul(0.13).add(1))
})

// The scratches of a brush, from -1 to 1 across the way it went. They blur into
// a plain gray before they are finer than a pixel.
export const scratched = (across: Shade, pixel: Shade): Shade =>
  sin(across.mul(410))
    .add(sin(across.mul(973).add(sin(across.mul(131)).mul(3))))
    .mul(0.5)
    .mul(smoothstep(0.0012, 0.006, pixel).oneMinus())
