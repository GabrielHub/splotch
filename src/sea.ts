import { Mesh, PlaneGeometry } from 'three'
import {
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  exp,
  float,
  Fn,
  If,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  positionGeometry,
  pow,
  reflect,
  sin,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look, shown } from './looks.ts'
import { Ocean, PATCH } from './ocean.ts'
import type { Renderer } from './passes.ts'
import { canTrace } from './rays.ts'
import { Drawn, type Shade } from './shade.ts'
import { sunlight } from './sunlight.ts'
import { waterShader } from './water.ts'
import { glintPeak } from './waterMirror.ts'

// The sea that has come up round High Water. It stands at the eaves of the
// houses and keeps well below the court, so it never hides a fight.
export const highSea = look('highSea', {
  title: 'A sea with real crests round the houses of High Water',
  on: true,
  ms: 0.2,
})

export const fourierSea = look('fourierSea', {
  title: 'The small waves of that sea, by fast Fourier transform',
  on: true,
  gpu: true,
  ms: 0.1,
})
const chopping = fourierSea.value

const LEVEL = -4.1
const WIDE = 132
const CELLS = 190
// Where the wind blows, and how far each train strays from it.
const WIND = 0.62
// Length, height and how far it leans out of the wind. Points of the water go
// round in circles, which draws them together at the top. That is what makes a
// crest sharp and a trough wide.
const TRAINS = [
  [17, 0.46, 0],
  [11.3, 0.33, 0.42],
  [7.1, 0.2, -0.36],
  [4.7, 0.125, 0.78],
  [3.1, 0.075, -0.7],
  [2.05, 0.04, 0.2],
].map(([long, high, lean]) => {
  const k = (Math.PI * 2) / long
  return { k, high, x: Math.sin(WIND + lean), z: Math.cos(WIND + lean), speed: Math.sqrt(9.8 * k) * 0.8 }
})
// How close the crests come to breaking, from 0 to 1.
const SHARP = 0.86
const total = TRAINS.reduce((sum, { k, high }) => sum + k * high, 0)
// The transform brings waves up to this train. The rest are its own.
const SWELL = 2

// Where a point of still water is now, then the two slopes of the surface there.
const rolled = (p: Shade, time: Shade, blur: Shade, waves: Shade) => {
  const off = vec3(0).toVar()
  const along = vec3(1, 0, 0).toVar()
  const over = vec3(0, 0, 1).toVar()
  const foam = float(0).toVar()
  const train = ({ k, high, x, z, speed }: (typeof TRAINS)[number]) => {
    const a = p.x
      .mul(k * x)
      .add(p.y.mul(k * z))
      .sub(time.mul(speed))
      .toVar()
    // A wave narrower than a pixel only shimmers.
    const h = exp(blur.mul(-0.4 * k * k)).mul(high)
    const [s, c] = [sin(a).mul(h).toVar(), cos(a).mul(h).toVar()]
    const lean = SHARP / total
    off.addAssign(vec3(c.mul(lean * x), s, c.mul(lean * z)))
    const [rise, pull] = [c.mul(k).toVar(), s.mul(lean * k).toVar()]
    along.addAssign(vec3(pull.mul(-x * x), rise.mul(x), pull.mul(-x * z)))
    over.addAssign(vec3(pull.mul(-x * z), rise.mul(z), pull.mul(-z * z)))
  }
  TRAINS.slice(0, SWELL).forEach(train)
  If(chopping.greaterThan(0), () => {
    const read = (x: number, z: number): Shade =>
      waves
        .sample(p.div(PATCH).add(vec2(x / 128, z / 128)))
        .level(0)
        .toVar()
    const here = read(0, 0)
    const [l, r, d, u] = [read(-1, 0), read(1, 0), read(0, -1), read(0, 1)]
    const span = (2 * PATCH) / 128
    const clear = exp(blur.mul(-3)).toVar()
    off.addAssign(here.xyz)
    along.addAssign(r.sub(l).xyz.div(span).mul(clear))
    over.addAssign(u.sub(d).xyz.div(span).mul(clear))
    foam.assign(here.w)
  }).Else(() => TRAINS.slice(SWELL).forEach(train))
  return { off, along, over, foam }
}

function surface(flow: Shade, time: Shade, waves: Shade) {
  const { openSky, skyLight, toPaper, lamp } = waterShader({
    behind: flow,
    clear: float(0),
    screen: vec2(1),
  })
  const still = varying(positionGeometry.xz)
  const lifted = Fn(() => rolled(positionGeometry.xz, time, float(0), waves).off)()
  const world = varying(modelWorldMatrix.mul(vec4(positionGeometry.add(lifted), 1)).xyz)
  const color = Fn(() => {
    const p = still.toVar()
    const eye = cameraPosition.sub(world).toVar()
    const far = length(eye).toVar()
    eye.divAssign(far)
    const pixel = far.mul(0.0009).div(max(0.25, eye.y)).toVar()
    const { along, over, foam } = rolled(p, time, pixel.mul(pixel), waves)
    // The water closes up at a crest. Where it would fold over, it breaks.
    const room = along.x.mul(over.z).sub(along.z.mul(over.x)).toVar()
    const chop = flow
      .sample(p.mul(0.11).add(time.mul(vec2(0.02, 0.031))))
      .ba.add(flow.sample(p.mul(0.29).sub(time.mul(vec2(0.045, 0.02)))).ba)
      .sub(1)
      .mul(smoothstep(20, 90, far).oneMinus())
      .toVar()
    const n = normalize(cross(over, along).add(vec3(chop.x, 0, chop.y).mul(0.32))).toVar()
    const facing = clamp(eye.dot(n), 0, 1).toVar()
    const sky = reflect(eye.negate(), n).toVar()
    const fresnel = pow(facing.oneMinus(), 4).mul(0.9).add(0.05)
    // Green light comes through where a crest is thin.
    const thin = smoothstep(0.1, 0.85, room.oneMinus()).mul(max(0, n.dot(eye).oneMinus()).add(0.25))
    const body = mix(vec3(0.006, 0.05, 0.085), vec3(0.02, 0.24, 0.27), thin).mul(n.y.mul(0.5).add(0.6))
    const c = mix(body, mix(skyLight(sky, flow), openSky(sky), 0.4), fresnel).toVar()
    const toward = max(0, sky.dot(lamp())).toVar()
    c.addAssign(vec3(1, 0.97, 0.9).mul(glintPeak(n.xz, toward, float(260)).mul(1.6)))
    // Foam rides the crests and trails down their backs in lace.
    const lace = flow
      .sample(p.mul(0.17).add(n.xz.mul(0.06)))
      .r.mul(0.6)
      .add(flow.sample(p.mul(0.62)).g.mul(0.4))
      .toVar()
    const froth = smoothstep(0.62, 0.12, room)
      .mul(0.75)
      .add(smoothstep(0.95, 0.4, room).mul(0.16))
      .add(foam.mul(0.5))
    const white = smoothstep(froth.oneMinus().sub(0.08), froth.oneMinus().add(0.1), lace)
    c.assign(mix(c, vec3(0.74, 0.83, 0.86).mul(n.y), white.mul(0.9)))
    // The haze of the place takes the far side of it.
    const air = smoothstep(26, 82, far).mul(0.86)
    return vec4(mix(toPaper(c), sunlight.mist.mul(0.8), air), 1)
  })()
  return { vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1)), fragmentNode: color }
}

export class Sea {
  readonly mesh: Mesh
  private readonly clock = uniform(0)
  private readonly ocean = new Ocean()
  constructor(flow: Shade, seconds: { value: number }) {
    this.clock.onRenderUpdate(() => seconds.value)
    const sheet = new PlaneGeometry(WIDE, WIDE, CELLS, CELLS).rotateX(-Math.PI / 2)
    this.mesh = new Mesh(sheet, new Drawn({}, surface(flow, this.clock as Shade, this.ocean.waves)))
    this.mesh.position.y = LEVEL
    this.mesh.frustumCulled = false
    // After the paving, which hides the middle of it.
    this.mesh.renderOrder = 2.58
    this.mesh.visible = false
  }
  show(here: boolean) {
    this.mesh.visible = here && shown(highSea)
  }
  update(renderer: Renderer, seconds: number) {
    if (this.mesh.visible && shown(fourierSea)) this.ocean.update(renderer, seconds)
  }
  // Once before the first fight.
  warm(renderer: Renderer) {
    if (canTrace(renderer)) this.ocean.update(renderer, 0)
  }
  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as Drawn).dispose()
  }
}
