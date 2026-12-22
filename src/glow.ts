import * as T from 'three'
import { GLOWING } from './layers.ts'

// Light spills past the edge of a spell the way ink bleeds into wet paper.
// Only the magic itself is drawn into the source, so white stone, paint and
// helmets never bloom however bright they are.
const vertexShader = /* glsl */ `
varying vec2 st;
void main(){
  st=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`

// Five bilinear reads cover a nine-tap Gaussian. The first pass also keeps
// just the hot part of each effect: its core, filaments and caustics.
const blurShader = /* glsl */ `
uniform sampler2D source;
uniform vec2 stride;
uniform float cut;
varying vec2 st;
vec3 hot(vec2 at){
  vec3 c=min(texture2D(source,at).rgb,vec3(1.4));
  float luma=dot(c,vec3(.36,.5,.14));
  return c*mix(1.,smoothstep(.36,.95,luma),cut);
}
void main(){
  vec3 sum=.227027*hot(st);
  sum+=.3162162*(hot(st+1.3846154*stride)+hot(st-1.3846154*stride));
  sum+=.0702703*(hot(st+3.2307692*stride)+hot(st-3.2307692*stride));
  gl_FragColor=vec4(sum,1.);
}`

// Added light vanishes on white paper. Cover a little of the stone as well,
// so the halo tints it, with a ceiling that leaves every warning readable.
// Step aside over the spell itself, whose plates and filaments stay crisp.
const spillShader = /* glsl */ `
uniform sampler2D source, near, far;
varying vec2 st;
void main(){
  vec3 light=.36*texture2D(near,st).rgb+.8*texture2D(far,st).rgb;
  float peak=max(light.r,max(light.g,light.b));
  if(peak<.004) discard;
  float open=1.-.88*smoothstep(.1,.9,texture2D(source,st).a);
  gl_FragColor=vec4(light/(1.+.7*peak),min(.3,.86*peak))*open;
}`

const target = () =>
  new T.WebGLRenderTarget(1, 1, { depthBuffer: false, type: T.UnsignedByteType, generateMipmaps: false })

export class Glow {
  private readonly source = target()
  // A tight halo and a broad one, with a scratch target for each direction.
  private readonly levels = [8, 32].map((scale) => ({ scale, across: target(), down: target() }))
  private readonly blur = new T.ShaderMaterial({
    uniforms: {
      source: { value: null as T.Texture | null },
      stride: { value: new T.Vector2() },
      cut: { value: 0 },
    },
    vertexShader,
    fragmentShader: blurShader,
    depthTest: false,
    depthWrite: false,
  })
  private readonly quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.blur)
  private readonly lens = new T.Camera()
  private readonly black = new T.Color(0)
  private readonly clear = new T.Color()
  // Lies over the spells and beneath the numbers in the main pass, which
  // needs no copy of the frame and keeps its multisampled edges.
  readonly root = new T.Mesh(
    this.quad.geometry,
    new T.ShaderMaterial({
      uniforms: {
        source: { value: this.source.texture },
        near: { value: this.levels[0].down.texture },
        far: { value: this.levels[1].down.texture },
      },
      vertexShader,
      fragmentShader: spillShader,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
    }),
  )

  constructor() {
    this.quad.frustumCulled = this.root.frustumCulled = false
    this.root.renderOrder = 12
    this.root.visible = false
  }

  render(
    renderer: T.WebGLRenderer,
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
    const shadows = renderer.shadowMap.autoUpdate
    const previous = renderer.getRenderTarget()
    const layers = camera.layers.mask
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clear)
    try {
      this.root.visible = false
      scene.background = null
      renderer.shadowMap.autoUpdate = false
      renderer.setClearColor(this.black, 0)
      camera.layers.set(GLOWING)
      renderer.setRenderTarget(this.source)
      renderer.render(scene, camera)
      let from = this.source
      for (const { across, down } of this.levels) {
        this.pass(renderer, from, across, 1, 0, from === this.source)
        this.pass(renderer, across, down, 0, 1, false)
        from = down
      }
    } finally {
      this.root.visible = true
      camera.layers.mask = layers
      renderer.setClearColor(this.clear, alpha)
      renderer.shadowMap.autoUpdate = shadows
      scene.background = background
      renderer.setRenderTarget(previous)
    }
  }

  private pass(
    renderer: T.WebGLRenderer,
    from: T.WebGLRenderTarget,
    to: T.WebGLRenderTarget,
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
    renderer.render(this.quad, this.lens)
  }

  // Offscreen targets are linear, so the emitters need programs of their own.
  // Compile them before the first cast.
  compile(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera, emitters: readonly T.Object3D[]) {
    const previous = renderer.getRenderTarget()
    const layers = camera.layers.mask
    // Programs are keyed by light count, and no light reaches this layer.
    camera.layers.set(GLOWING)
    renderer.setRenderTarget(this.source)
    try {
      return Promise.all([
        ...emitters.map((o) => renderer.compileAsync(o, camera, scene)),
        renderer.compileAsync(this.quad, this.lens),
      ])
    } finally {
      camera.layers.mask = layers
      renderer.setRenderTarget(previous)
    }
  }
}
