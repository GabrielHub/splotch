import * as T from 'three'
import {
  attribute,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  exp,
  float,
  Fn,
  If,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  pow,
  reflect,
  screenCoordinate,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { compiled, lens, rehearsing, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'
import { FIELD, sunlight } from './sunlight.ts'

// The one thing in the picture that is not drawn. Pools, waves and drops share
// this module: a height field that carries real waves, a copy of the finished
// court for them to bend, and the light they reflect.

const GRID = 512
const STEP = 1 / 60
const MAX_STEPS = 3
const QUEUE = 96
// How fast a ripple crosses a pool, in metres per second.
const SPEED = 2.7
const COURANT = (SPEED * STEP * GRID) / FIELD

// The wave equation on the court. Red holds the height, green the height one
// step earlier, blue the foam and alpha whether there was water at all.
const ripples = Fn(([state, footprints]: [Shade, Shade]) => {
  // The first row of a target is the top of what was drawn, and also the row
  // read back at v = 0. So the waves and the footprints both start at the far
  // wall, and the pools look up either one the same way.
  const st = vec2(uv().x, uv().y.oneMinus()).toVar()
  const wet = smoothstep(0.13, 0.2, footprints.sample(st).level(0).r).toVar()
  const next = vec4(0).toVar()
  If(wet.greaterThan(0), () => {
    const at = (x: number, y: number): Shade =>
      state
        .sample(st.add(vec2(x / GRID, y / GRID)))
        .level(0)
        .toVar()
    const c = at(0, 0)
    const sides = [at(-1, 0), at(1, 0), at(0, -1), at(0, 1)]
    // A dry neighbor is a bank. It hands the wave back.
    const pull = sides
      .map((side): Shade => side.r.sub(c.r).mul(step(0.5, side.a)))
      .reduce((a, b) => a.add(b))
      .toVar()
    const moved = c.r.sub(c.g).mul(0.986).add(pull.mul(0.012)).toVar()
    const height = c.r
      .add(moved)
      .add(pull.mul(COURANT * COURANT))
      .mul(0.9985)
    // Water that has just arrived is still white, and so is a breaking crest.
    const fresh = step(0.5, c.a).oneMinus()
    const spread = sides
      .map((side): Shade => side.b)
      .reduce((a, b) => a.add(b))
      .mul(0.25)
    const foam = mix(c.b, spread, 0.12)
      .mul(0.972)
      .add(fresh.mul(0.62))
      .add(max(0, moved.abs().sub(0.011)).mul(2.2))
    next.assign(vec4(clamp(height, -0.4, 0.4).mul(wet), c.r.mul(wet), min(1, foam), 1))
  })
  return next
})

// What touches the water between two steps, added onto the height field.
const touched = () => {
  const touch = attribute('touch', 'vec4')
  const heading = attribute('push', 'vec3')
  // Turned over with the target, so that `at` still points down the court.
  const at = positionGeometry.xy.mul(vec2(2.2, -2.2))
  const p = touch.xy.add(at.mul(touch.z)).div(FIELD).mul(2)
  const press = Fn(() => {
    const q = dot(at, at).toVar()
    const bell = exp(q.mul(-1.6)).toVar()
    // A hollow with a rim holds as much water as the flat it replaced. A moving
    // body piles water up in front and leaves a trough behind.
    const h = touch.w.mul(q.mul(1.6).sub(1)).mul(bell).add(dot(at, heading.xy).mul(bell)).toVar()
    return vec4(h, h, heading.z.mul(bell), 0)
  })
  return { vertexNode: vec4(p.x, p.y.negate(), 0, 1), fragmentNode: press() }
}

const field = () =>
  new T.RenderTarget(GRID, GRID, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: false })

// Flat water, held the way the waves are so that swapping one for the other
// asks nothing new of the pool's shader.
const still = () => {
  const flat = new T.DataTexture(new Uint16Array(4), 1, 1, T.RGBAFormat, T.HalfFloatType)
  flat.minFilter = flat.magFilter = T.LinearFilter
  flat.needsUpdate = true
  return flat
}

export class WaterWaves {
  readonly uniforms = {
    waves: texture(still()),
    // How far the picture is from the last step to the next.
    between: uniform(1),
  }
  // The latest step, and the one to write over next.
  private targets?: [T.RenderTarget, T.RenderTarget]
  private readonly calm = this.uniforms.waves.value
  private readonly touch = new T.InstancedBufferAttribute(new Float32Array(QUEUE * 4), 4)
  private readonly push = new T.InstancedBufferAttribute(new Float32Array(QUEUE * 3), 3)
  private readonly quad: T.Mesh<T.PlaneGeometry, Drawn<{ state: Shade; footprints: Shade }>>
  private readonly drops: T.Mesh<T.InstancedBufferGeometry, Drawn>
  private readonly clear = new T.Color()
  private count = 0
  private owed = 0
  private live = false

  constructor(footprints: T.Texture) {
    const step = { state: texture(new T.Texture()), footprints: texture(footprints) }
    this.quad = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new Drawn(step, {
        vertexNode: vec4(positionGeometry.xy, 0, 1),
        fragmentNode: ripples(step.state, step.footprints),
        depthTest: false,
        depthWrite: false,
      }),
    )
    const geometry = new T.InstancedBufferGeometry()
    const plane = new T.PlaneGeometry(2, 2)
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.setAttribute('touch', this.touch)
    geometry.setAttribute('push', this.push)
    this.drops = new T.Mesh(
      geometry,
      new Drawn(
        {},
        {
          ...touched(),
          blending: T.CustomBlending,
          blendSrc: T.OneFactor,
          blendDst: T.OneFactor,
          blendSrcAlpha: T.OneFactor,
          blendDstAlpha: T.OneFactor,
          depthTest: false,
          depthWrite: false,
        },
      ),
    )
    this.quad.frustumCulled = this.drops.frustumCulled = false
  }

  get pending() {
    return this.count
  }

  // Something struck the water, `r` metres wide.
  drop(x: number, z: number, r: number, strength: number, foam = 0) {
    this.queue(x, z, r, strength, 0, 0, foam)
  }
  // Something is moving through it.
  wade(x: number, z: number, r: number, vx: number, vz: number, dt: number) {
    const speed = Math.hypot(vx, vz)
    if (speed < 0.4) return
    const k = 2.6 * dt * Math.min(1, 7 / speed)
    this.queue(x, z, r, 0.05 * dt * speed, vx * k, vz * k, Math.min(0.12, 0.014 * speed) * dt * 10)
  }
  private queue(x: number, z: number, r: number, strength: number, px: number, pz: number, foam: number) {
    if (this.count >= QUEUE) return
    this.touch.setXYZW(this.count, x, z, r, strength)
    this.push.setXYZ(this.count++, px, pz, foam)
  }

  reset() {
    this.count = this.owed = 0
    this.live = false
    this.uniforms.waves.value = this.calm
  }

  // Make both shaders ready. The fallback takes most of a second over them, and
  // the picture would stand still for all of it.
  compile(renderer: Renderer) {
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget((this.targets ??= [field(), field()])[0])
    try {
      return Promise.all([this.quad, this.drops].map((mesh) => compiled(renderer, mesh)))
    } finally {
      renderer.setRenderTarget(before)
    }
  }

  warm(renderer: Renderer) {
    this.drop(0, 0, 1, 0)
    this.update(renderer, STEP, true)
    this.reset()
  }

  update(renderer: Renderer, dt: number, wet: boolean) {
    if (!wet) {
      if (this.live) this.reset()
      this.count = 0
      return
    }
    const previous = renderer.getRenderTarget()
    const auto = renderer.autoClear
    renderer.autoClear = false
    try {
      const targets = (this.targets ??= [field(), field()])
      if (!this.live) {
        // Whatever stood here before has drained away.
        renderer.getClearColor(this.clear)
        const alpha = renderer.getClearAlpha()
        renderer.setClearColor(0, 0)
        for (const t of targets) {
          renderer.setRenderTarget(t)
          renderer.clear(true, false, false)
        }
        renderer.setClearColor(this.clear, alpha)
        this.live = true
        this.owed = STEP
      }
      this.owed = Math.min(this.owed + dt, MAX_STEPS * STEP)
      while (this.owed >= STEP) {
        this.owed -= STEP
        if (this.count) {
          this.touch.needsUpdate = this.push.needsUpdate = true
          this.drops.geometry.instanceCount = this.count
          renderer.setRenderTarget(targets[0])
          renderer.render(this.drops, lens)
          this.count = 0
        }
        this.quad.material.uniforms.state.value = targets[0].texture
        renderer.setRenderTarget(targets[1])
        renderer.render(this.quad, lens)
        targets.reverse()
      }
      this.uniforms.waves.value = targets[0].texture
      this.uniforms.between.value = this.owed / STEP
    } finally {
      renderer.autoClear = auto
      renderer.setRenderTarget(previous)
    }
  }
}

// What is asked of whatever draws the court.
type Copier = Pick<Renderer, 'getRenderTarget' | 'getDrawingBufferSize' | 'copyFramebufferToTexture'>

// The court as it stands before any magic is drawn over it, so water can bend
// what lies behind it. Copied at most once a frame, and only for water.
export class Backdrop {
  readonly uniforms = {
    behind: texture(new T.Texture()),
    // 1 while drawing the picture itself with a copy to look through. 0 draws
    // plain tinted water, and -1 only its lights, for the glow.
    clear: uniform(0),
    screen: uniform(new T.Vector2(1, 1)),
    eyeView: uniform(new T.Matrix4()),
  }
  // Set each frame. Weak devices look at a flat drawing of the floor instead.
  enabled = false
  private fresh = false
  private copy?: T.FramebufferTexture
  private readonly size = new T.Vector2()

  begin(enabled: boolean) {
    this.enabled = enabled
    this.fresh = false
  }

  // Whatever draws water calls this first. The same meshes draw fire, lightning
  // and leaves too, so `wet` says whether there is any water in it now. Without
  // some, the picture is spared a copy of all its pixels.
  readonly before =
    (wet: () => boolean = () => true) =>
    (renderer: Copier, _scene: T.Scene, camera: T.Camera) =>
      // Compiling asks for this as well, when there is no picture to copy yet.
      rehearsing() || this.look(renderer, camera, wet())

  private look(renderer: Copier, camera: T.Camera, wet: boolean) {
    const u = this.uniforms
    const main = renderer.getRenderTarget() === null
    if (!main || !this.enabled || !wet) {
      u.clear.value = main ? 0 : -1
      return
    }
    u.clear.value = 1
    if (this.fresh) return
    this.fresh = true
    renderer.getDrawingBufferSize(this.size)
    const { x, y } = this.size
    if (!this.copy || this.copy.image.width !== x || this.copy.image.height !== y) {
      this.copy?.dispose()
      this.copy = new T.FramebufferTexture(x, y)
      this.copy.minFilter = this.copy.magFilter = T.LinearFilter
    }
    renderer.copyFramebufferToTexture(this.copy)
    u.behind.value = this.copy
    u.screen.value.set(x, y)
    u.eyeView.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  }
}

// Ten trains of waves, long to short. Each turns away from the last by an
// angle that never lines up again, so the surface has no visible repeat.
const trains = Array.from({ length: 10 }, (_, i) => {
  const length = 2.7 * 0.78 ** i,
    k = (Math.PI * 2) / length,
    turn = 0.7 + i * 2.399
  // Deep water: short waves travel slower than long ones.
  return {
    k,
    x: Math.cos(turn),
    z: Math.sin(turn),
    speed: 0.62 * Math.sqrt(9.8 * k),
    slope: 0.054 * 0.88 ** i,
  }
})

const toLight = Fn(([c]: [Shade]) => pow(c.max(0), vec3(2.2))).setLayout({
  name: 'toLight',
  type: 'vec3',
  inputs: [{ name: 'c', type: 'vec3' }],
})
// Roll bright light off instead of clipping it, then back to display values.
const toPaper = Fn(([c]: [Shade]) => {
  const rolled = exp(c.sub(0.7).div(-0.3)).oneMinus().mul(0.3).add(0.7)
  return pow(max(mix(c, rolled, step(0.7, c)), 0), vec3(0.4545))
}).setLayout({ name: 'toPaper', type: 'vec3', inputs: [{ name: 'c', type: 'vec3' }] })

// Slope and curvature of the standing swell. Waves too small for a pixel fade
// out before they can shimmer. Written out one after another. A loop would look
// every number up again for each pixel of water. Call it from inside a `Fn`.
function swell(p: Shade, pixel: Shade, t: Shade) {
  const slope = vec2(0).toVar()
  const curve = vec3(0).toVar()
  const blur = pixel.mul(pixel).toVar()
  trains.forEach(({ k, x, z, speed, slope: steep }, i) => {
    const a = dot(vec2(k * x, k * z), p.add(slope.mul(0.55)))
      .add(t.mul(speed))
      .add(i * 1.7)
      .toVar()
    const amp = exp(blur.mul(-0.35 * k * k))
      .mul(steep)
      .toVar()
    slope.addAssign(vec2(x, z).mul(amp.mul(cos(a))))
    curve.subAssign(vec3(k * x * x, k * z * z, k * x * z).mul(amp.mul(sin(a))))
  })
  return { slope, curve }
}

// Sunlight bent by a curved surface crowds together below it. The area a small
// beam covers on the bed gives its brightness, including the bright folds.
const caustic = Fn(([curve, reach]: [Shade, Shade]) => {
  const area = reach
    .mul(curve.x)
    .add(1)
    .mul(reach.mul(curve.y).add(1))
    .sub(reach.mul(reach).mul(curve.z).mul(curve.z))
  return min(4.5, area.abs().add(0.17).reciprocal())
}).setLayout({
  name: 'caustic',
  type: 'float',
  inputs: [
    { name: 'curve', type: 'vec3' },
    { name: 'reach', type: 'float' },
  ],
})

const { slant, mist, keyTint } = sunlight
// A real sky for the water alone: haze at the rim, blue overhead, lit cloud.
const openSky = Fn(([dir]: [Shade]) => {
  const up = clamp(dir.y, 0, 1)
  const air = toLight(mix(vec3(0.62, 0.74, 0.84), mist, 0.45))
  return mix(air.mul(1.15), vec3(0.03, 0.12, 0.34), smoothstep(0.05, 0.95, up)).mul(keyTint)
})
// The clouds are read from a coarse level, or their edges sparkle on ripples.
const skyLight = Fn(([dir, noise]: [Shade, Shade]) => {
  const at = dir.xz.div(clamp(dir.y, 0, 1).add(0.28)).toVar()
  const puff = noise
    .sample(at.mul(0.115))
    .level(3)
    .r.mul(0.62)
    .add(noise.sample(at.mul(0.31).add(0.4)).level(3.5).r.mul(0.38))
    .toVar()
  const cloud = smoothstep(0.46, 0.68, puff)
  const lit = vec3(1.5, 1.48, 1.45).mul(puff.mul(0.8).add(0.5)).mul(keyTint)
  return mix(openSky(dir), lit, cloud.mul(0.9))
})
// The lamp hangs behind the court, where its glitter faces the camera.
const lamp = Fn(() => normalize(vec3(slant.x.mul(-0.8), 1.25, -0.92)))

// What a surface of water is drawn with. It looks through the copy that
// `Backdrop` made, so give it those uniforms.
export function waterShader({ behind, clear, screen }: Record<'behind' | 'clear' | 'screen', Shade>) {
  // Water in the air: a wave, a jet or a drop. `n` faces the camera, `dye` is
  // the color of the spell and `thick` how much water the eye looks through.
  const airborne = Fn(([n, eye, dye, thick, white]: [Shade, Shade, Shade, Shade, Shade]) => {
    const body = toLight(dye).toVar()
    const sky = reflect(eye.negate(), n).toVar()
    const facing = clamp(n.dot(eye), 0, 1)
    const fresnel = pow(facing.oneMinus(), 4).mul(0.95).add(0.05)
    const spec = max(0, dot(sky, lamp())).toVar()
    const shine = pow(spec, 90).mul(2.4).add(pow(spec, 14).mul(0.22)).toVar()
    const through = body.mul(0.8).toVar()
    const cover = float(0.74).toVar()
    If(clear.greaterThan(0.5), () => {
      const lean = cameraViewMatrix.mul(vec4(n, 0)).xy
      // The picture is read from the top down, so upward is negative here.
      const pull = thick
        .mul(0.019)
        .add(0.008)
        .mul(vec2(screen.y.div(screen.x), -1))
      const at = screenCoordinate.xy.div(screen).sub(pull.mul(lean))
      through.assign(toLight(behind.sample(clamp(at, 0.002, 0.998)).level(0).rgb))
      cover.assign(0.95)
    })
    // What the dye lacks is absorbed first. A little of it scatters back, and
    // clear water scatters nothing.
    const strong = max(body.r, max(body.g, body.b)).sub(min(body.r, min(body.g, body.b)))
    const stain = exp(thick.mul(1.9).mul(body.sub(1.12)))
    const lit = max(0, n.y).toVar()
    const c = through
      .mul(stain)
      .add(
        body
          .mul(exp(thick.mul(-0.9)).oneMinus())
          .mul(lit.mul(0.3).add(0.2))
          .mul(strong),
      )
      .toVar()
    c.assign(mix(c, openSky(sky), fresnel.mul(0.8)))
    c.assign(white.mix(c, vec3(0.9, 0.97, 1).mul(lit.mul(0.38).add(0.62))))
    c.addAssign(shine)
    return clear
      .lessThan(-0.5)
      .select(vec4(vec3(min(1.2, shine)), 1), vec4(toPaper(c), mix(cover, 1, white.max(min(1, shine)))))
  })
  return { toLight, toPaper, swell, caustic, openSky, skyLight, lamp, airborne }
}
