import * as T from 'three'
import { FIELD, sunlight } from './sunlight.ts'
import { glintShader } from './waterMirror.ts'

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

const quadVertex = /* glsl */ `
varying vec2 st;
void main(){ st=uv; gl_Position=vec4(position.xy,0.,1.); }`

// The wave equation on the court. Red holds the height, green the height one
// step earlier, blue the foam and alpha whether there was water at all.
const waveShader = /* glsl */ `
uniform sampler2D state, footprints;
varying vec2 st;
void main(){
  float wet=smoothstep(.13,.2,texture2D(footprints,st).r);
  if(wet<=0.){ gl_FragColor=vec4(0.); return; }
  const vec2 e=vec2(1./${GRID}.,0.);
  vec4 c=texture2D(state,st);
  vec4 l=texture2D(state,st-e.xy), r=texture2D(state,st+e.xy);
  vec4 d=texture2D(state,st-e.yx), u=texture2D(state,st+e.yx);
  // A dry neighbor is a bank. It hands the wave back.
  float pull=(l.r-c.r)*step(.5,l.a)+(r.r-c.r)*step(.5,r.a)+(d.r-c.r)*step(.5,d.a)+(u.r-c.r)*step(.5,u.a);
  float moved=(c.r-c.g)*.986+pull*.012;
  float next=(c.r+moved+pull*${(COURANT * COURANT).toFixed(4)})*.9985;
  // Water that has just arrived is still white, and so is a breaking crest.
  float fresh=1.-step(.5,c.a);
  float spread=.25*(l.b+r.b+d.b+u.b);
  float foam=mix(c.b,spread,.12)*.972+fresh*.62+max(0.,abs(moved)-.011)*2.2;
  gl_FragColor=vec4(clamp(next,-.4,.4)*wet,c.r*wet,min(1.,foam),1.);
}`

// What touches the water between two steps, added onto the height field.
const touchVertex = /* glsl */ `
attribute vec4 touch;
attribute vec3 push;
varying vec2 at;
varying float strength;
varying vec3 heading;
void main(){
  at=position.xy*2.2;
  strength=touch.w;
  heading=push;
  vec2 p=(touch.xy+at*touch.z)/float(${FIELD})*2.;
  gl_Position=vec4(p,0.,1.);
}`
const touchShader = /* glsl */ `
varying vec2 at;
varying float strength;
varying vec3 heading;
void main(){
  float q=dot(at,at);
  float bell=exp(-q*1.6);
  // A hollow with a rim holds as much water as the flat it replaced. A moving
  // body piles water up in front and leaves a trough behind.
  float h=strength*(1.6*q-1.)*bell+dot(at,heading.xy)*bell;
  gl_FragColor=vec4(h,h,heading.z*bell,0.);
}`

const field = () =>
  new T.WebGLRenderTarget(GRID, GRID, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: false })

export class WaterWaves {
  readonly uniforms = {
    waves: { value: null as T.Texture | null },
    // How far the picture is from the last step to the next.
    between: { value: 1 },
  }
  // The latest step, and the one to write over next.
  private targets?: [T.WebGLRenderTarget, T.WebGLRenderTarget]
  private readonly calm = new T.DataTexture(new Uint8Array(4), 1, 1)
  private readonly touch = new T.InstancedBufferAttribute(new Float32Array(QUEUE * 4), 4)
  private readonly push = new T.InstancedBufferAttribute(new Float32Array(QUEUE * 3), 3)
  private readonly quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: {
        state: { value: null as T.Texture | null },
        footprints: { value: null as T.Texture | null },
      },
      vertexShader: quadVertex,
      fragmentShader: waveShader,
      depthTest: false,
      depthWrite: false,
    }),
  )
  private readonly drops: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private readonly lens = new T.Camera()
  private readonly clear = new T.Color()
  private count = 0
  private owed = 0
  private live = false

  constructor(footprints: T.Texture) {
    this.calm.needsUpdate = true
    this.uniforms.waves.value = this.calm
    this.quad.material.uniforms.footprints.value = footprints
    const geometry = new T.InstancedBufferGeometry()
    const plane = new T.PlaneGeometry(2, 2)
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.setAttribute('touch', this.touch.setUsage(T.DynamicDrawUsage))
    geometry.setAttribute('push', this.push.setUsage(T.DynamicDrawUsage))
    this.drops = new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        vertexShader: touchVertex,
        fragmentShader: touchShader,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneFactor,
        blendSrcAlpha: T.OneFactor,
        blendDstAlpha: T.OneFactor,
        depthTest: false,
        depthWrite: false,
      }),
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

  warm(renderer: T.WebGLRenderer) {
    this.drop(0, 0, 1, 0)
    this.update(renderer, STEP, true)
    this.reset()
  }

  update(renderer: T.WebGLRenderer, dt: number, wet: boolean) {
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
          renderer.render(this.drops, this.lens)
          this.count = 0
        }
        this.quad.material.uniforms.state.value = targets[0].texture
        renderer.setRenderTarget(targets[1])
        renderer.render(this.quad, this.lens)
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

// The court as it stands before any magic is drawn over it, so water can bend
// what lies behind it. Copied at most once a frame, and only for water.
export class Backdrop {
  readonly uniforms = {
    behind: { value: null as T.Texture | null },
    // 1 while drawing the picture itself with a copy to look through. 0 draws
    // plain tinted water, and -1 only its lights, for the glow.
    clear: { value: 0 },
    screen: { value: new T.Vector2(1, 1) },
    eyeView: { value: new T.Matrix4() },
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

  readonly before = (
    renderer: T.WebGLRenderer,
    _scene: T.Scene,
    camera: T.Camera,
    _geometry: T.BufferGeometry,
    material: T.Material,
  ) => {
    const u = this.uniforms
    const main = renderer.getRenderTarget() === null
    ;(material as T.ShaderMaterial).uniformsNeedUpdate = true
    if (!main || !this.enabled) {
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

export const waterLight = { slant: sunlight.slant, mist: sunlight.mist, keyTint: sunlight.keyTint }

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
const real = (n: number) => n.toFixed(5)
// Written out one after another. A loop would look every number up again for
// each pixel of water.
const swells = trains
  .map(
    ({ k, x, z, speed, slope }, i) => /* glsl */ `
  a=dot(vec2(${real(k * x)},${real(k * z)}),p+slope*.55)+${real(speed)}*t+${real(i * 1.7)};
  amp=${real(slope)}*exp(${real(-0.35 * k * k)}*blur);
  slope+=vec2(${real(x)},${real(z)})*(amp*cos(a));
  curve-=vec3(${real(k * x * x)},${real(k * z * z)},${real(k * x * z)})*(amp*sin(a));`,
  )
  .join('')

export const waterShader = /* glsl */ `
uniform sampler2D behind;
uniform float clear;
uniform vec2 screen, slant;
uniform mat4 eyeView;
uniform vec3 mist, keyTint;
${glintShader}

vec3 toLight(vec3 c){ return pow(max(c,0.),vec3(2.2)); }
// Roll bright light off instead of clipping it, then back to display values.
vec3 toPaper(vec3 c){
  c=mix(c,.7+.3*(1.-exp((.7-c)/.3)),step(.7,c));
  return pow(max(c,0.),vec3(.4545));
}

// Slope and curvature of the standing swell. Waves too small for a pixel fade
// out before they can shimmer.
void swell(vec2 p,float pixel,float t,out vec2 slope,out vec3 curve){
  slope=vec2(0.); curve=vec3(0.);
  float a, amp, blur=pixel*pixel;${swells}
}

// Sunlight bent by a curved surface crowds together below it. The area a small
// beam covers on the bed gives its brightness, including the bright folds.
float caustic(vec3 curve,float reach){
  float area=(1.+reach*curve.x)*(1.+reach*curve.y)-reach*reach*curve.z*curve.z;
  return min(4.5,1./(abs(area)+.17));
}

// A real sky for the water alone: haze at the rim, blue overhead, lit cloud.
vec3 openSky(vec3 dir){
  float up=clamp(dir.y,0.,1.);
  vec3 air=toLight(mix(vec3(.62,.74,.84),mist,.45));
  vec3 c=mix(air*1.15,vec3(.03,.12,.34),smoothstep(.05,.95,up));
  return c*keyTint;
}
// The clouds are read from a coarse level, or their edges sparkle on ripples.
vec3 skyLight(vec3 dir,sampler2D noise){
  vec2 at=dir.xz/(.28+clamp(dir.y,0.,1.));
  float puff=textureLod(noise,at*.115,3.).r*.62+textureLod(noise,at*.31+.4,3.5).r*.38;
  float cloud=smoothstep(.46,.68,puff);
  return mix(openSky(dir),vec3(1.5,1.48,1.45)*(.5+.8*puff)*keyTint,cloud*.9);
}
// The lamp hangs behind the court, where its glitter faces the camera.
vec3 lamp(){ return normalize(vec3(-slant.x*.8,1.25,-.92)); }

// Water in the air: a wave, a jet or a drop. \`n\` faces the camera, \`dye\` is
// the color of the spell and \`thick\` how much water the eye looks through.
vec4 airborne(vec3 n,vec3 eye,vec3 dye,float thick,float white,out float shine){
  vec3 body=toLight(dye);
  vec3 sky=reflect(-eye,n);
  float facing=clamp(dot(n,eye),0.,1.);
  float fresnel=.05+.95*pow(1.-facing,4.);
  float spec=max(0.,dot(sky,lamp()));
  shine=pow(spec,90.)*2.4+pow(spec,14.)*.22;
  vec3 through=body*.8;
  float cover=.74;
  if(clear>.5){
    vec2 lens=(mat3(viewMatrix)*n).xy;
    vec2 at=gl_FragCoord.xy/screen-lens*vec2(screen.y/screen.x,1.)*(.008+.019*thick);
    through=toLight(texture2D(behind,clamp(at,.002,.998)).rgb);
    cover=.95;
  }
  // What the dye lacks is absorbed first. A little of it scatters back, and
  // clear water scatters nothing.
  float strong=max(body.r,max(body.g,body.b))-min(body.r,min(body.g,body.b));
  vec3 stain=exp(-(1.12-body)*thick*1.9);
  vec3 c=through*stain+body*(1.-exp(-thick*.9))*(.2+.3*max(0.,n.y))*strong;
  c=mix(c,openSky(sky),fresnel*.8);
  c=mix(c,vec3(.9,.97,1.)*(.62+.38*max(0.,n.y)),white);
  c+=shine;
  if(clear<-.5) return vec4(vec3(min(1.2,shine)),1.);
  return vec4(toPaper(c),mix(cover,1.,max(white,min(1.,shine))));
}
`
