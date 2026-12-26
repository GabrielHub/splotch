import * as T from 'three'
import {
  Discard,
  dot,
  float,
  Fn,
  max,
  min,
  mix,
  positionGeometry,
  smoothstep,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { flared, ghosts, streak } from './flare.ts'
import { GLOWING } from './layers.ts'
import { shown } from './looks.ts'
import { aside, compiled, lens, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'

// Light spills past the edge of a spell the way ink bleeds into wet paper.
// Only the magic itself is drawn into the source, so white stone, paint and
// helmets never bloom however bright they are.
const vertexNode = vec4(positionGeometry.xy, 0, 1)
// A picture is read from the top down.
const st: Shade = varying(vec2(uv().x, uv().y.oneMinus()), 'st')

// Five bilinear reads cover a nine-tap Gaussian. The first pass also keeps
// just the hot part of each effect: its core, filaments and caustics.
export function blurred(source: Shade, at: Shade, stride: Shade, cut: Shade) {
  const hot = (p: Shade) => {
    const c = min(source.sample(p).rgb, vec3(1.4)).toVar()
    const luma = dot(c, vec3(0.36, 0.5, 0.14))
    return c.mul(mix(1, smoothstep(0.36, 0.95, luma), cut))
  }
  const pair = (reach: number) => hot(at.add(stride.mul(reach))).add(hot(at.sub(stride.mul(reach))))
  return Fn(() =>
    vec4(hot(at).mul(0.227027).add(pair(1.3846154).mul(0.3162162)).add(pair(3.2307692).mul(0.0702703)), 1),
  )()
}

// Added light vanishes on white paper. Cover a little of the stone as well,
// so the halo tints it, with a ceiling that leaves every warning readable.
// Step aside over the spell itself, whose plates and filaments stay crisp.
export const spilled = Fn(([over, near, far, flare]: [Shade, Shade, Shade, Shade]) => {
  const light = near.rgb.mul(0.36).add(far.rgb.mul(0.8)).add(flare.rgb).toVar()
  const peak = max(light.r, max(light.g, light.b)).toVar()
  Discard(peak.lessThan(0.004))
  const open = smoothstep(0.1, 0.9, over.a).mul(0.88).oneMinus()
  return vec4(light.div(peak.mul(0.7).add(1)), min(0.3, peak.mul(0.86))).mul(open)
})

const target = () =>
  new T.RenderTarget(1, 1, { depthBuffer: false, type: T.UnsignedByteType, generateMipmaps: false })

function blurring() {
  const uniforms = { source: texture(new T.Texture()), stride: uniform(new T.Vector2()), cut: uniform(0) }
  const fragmentNode = blurred(uniforms.source, st, uniforms.stride, uniforms.cut)
  return new Drawn(uniforms, { vertexNode, fragmentNode, depthTest: false, depthWrite: false })
}

export class Glow {
  private readonly source = target()
  // A tight halo and a broad one, with a scratch target for each direction.
  private readonly levels = [8, 32].map((scale) => ({ scale, across: target(), down: target() }))
  private readonly lens = target()
  private readonly flare: T.Mesh
  private readonly blur = blurring()
  private readonly quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.blur)
  private readonly black = new T.Color(0)
  private readonly clear = new T.Color()
  // Lies over the spells and beneath the numbers in the main pass, which
  // needs no copy of the frame and keeps its multisampled edges.
  private readonly wide = uniform(1)
  readonly root = new T.Mesh(
    this.quad.geometry,
    new Drawn(
      {},
      {
        vertexNode,
        fragmentNode: spilled(
          texture(this.source.texture, st),
          texture(this.levels[0].down.texture, st),
          texture(this.levels[1].down.texture, st),
          texture(this.lens.texture, st).mul(max(streak.value, ghosts.value)),
        ),
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
      },
    ),
  )

  private get flaring() {
    return shown(streak) || shown(ghosts)
  }

  constructor() {
    this.flare = new T.Mesh(
      this.quad.geometry,
      new Drawn(
        {},
        {
          vertexNode,
          fragmentNode: flared(texture(this.levels[0].down.texture), st, vec2(this.wide, 1)),
          depthTest: false,
          depthWrite: false,
        },
      ),
    )
    this.quad.frustumCulled = this.root.frustumCulled = this.flare.frustumCulled = false
    this.root.renderOrder = 12
    this.root.visible = false
  }

  render(
    renderer: Renderer,
    scene: T.Scene,
    camera: T.Camera,
    emitters: readonly T.Object3D[],
    high: boolean,
  ) {
    this.root.visible = high && emitters.some((o) => o.visible)
    if (!this.root.visible) return
    const { width, height } = renderer.domElement
    this.source.setSize(Math.ceil(width / 4), Math.ceil(height / 4))
    for (const { scale, across, down } of this.levels)
      for (const t of [across, down]) t.setSize(Math.ceil(width / scale), Math.ceil(height / scale))
    const background = scene.background
    const layers = camera.layers.mask
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clear)
    try {
      this.root.visible = false
      scene.background = null
      renderer.setClearColor(this.black, 0)
      camera.layers.set(GLOWING)
      aside(renderer, false, () => {
        renderer.setRenderTarget(this.source)
        renderer.render(scene, camera)
        let from = this.source
        for (const { across, down } of this.levels) {
          this.pass(renderer, from, across, 1, 0, from === this.source)
          this.pass(renderer, across, down, 0, 1, false)
          from = down
        }
        if (!this.flaring) return
        this.wide.value = width / height
        this.lens.setSize(Math.ceil(width / 8), Math.ceil(height / 8))
        renderer.setRenderTarget(this.lens)
        renderer.render(this.flare, lens)
      })
    } finally {
      this.root.visible = true
      camera.layers.mask = layers
      renderer.setClearColor(this.clear, alpha)
      scene.background = background
    }
  }

  private pass(
    renderer: Renderer,
    from: T.RenderTarget,
    to: T.RenderTarget,
    x: number,
    y: number,
    cut: boolean,
  ) {
    const u = this.blur.uniforms
    u.source.value = from.texture
    // Step in output texels so a reduction still weighs everything it skips.
    u.stride.value.set(x / to.width, y / to.height)
    u.cut.value = Number(cut)
    renderer.setRenderTarget(to)
    renderer.render(this.quad, lens)
  }

  // Offscreen targets are of another kind than the screen, so the emitters need
  // programs of their own. Compile them before the first cast.
  compile(renderer: Renderer, scene: T.Scene, camera: T.Camera, emitters: readonly T.Object3D[]) {
    const previous = renderer.getRenderTarget()
    const layers = camera.layers.mask
    camera.layers.set(GLOWING)
    renderer.setRenderTarget(this.source)
    try {
      return Promise.all([
        ...emitters.map((o) => compiled(renderer, o, camera, scene)),
        compiled(renderer, this.quad),
        ...(this.flaring ? [compiled(renderer, this.flare)] : []),
      ])
    } finally {
      camera.layers.mask = layers
      renderer.setRenderTarget(previous)
    }
  }
}
