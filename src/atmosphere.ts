import * as T from 'three'
import type { Game } from './model'
import { spellLightShader, type SpellLights } from './spellLights'
import { FIELD, sunlight, sunlightUniforms } from './sunlight.ts'

// Periodic, filtered 3D value noise. The two channels move independently
// so the low fog folds in on itself as the wind carries it over the court.
function volume() {
  const n = 64,
    voxels = new Uint8Array(n ** 3 * 2)
  let seed = 0x754cc0de
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed >>> 24
  }
  const smooth = (v: number) => v * v * (3 - 2 * v)
  const a0Arr = new Uint8Array(n),
    a1Arr = new Uint8Array(n),
    uArr = new Float64Array(n)
  function octave(grid: number, amount: number, channel: number) {
    const mask = grid - 1,
      stride = grid / n
    const field = new Uint8Array(grid * grid * grid)
    for (let i = 0; i < field.length; i++) field[i] = random()
    for (let x = 0; x < n; x++) {
      const fx = x * stride,
        a = fx | 0
      a0Arr[x] = a
      a1Arr[x] = (a + 1) & mask
      uArr[x] = smooth(fx - a)
    }
    for (let z = 0; z < n; z++) {
      const fz = z * stride,
        c = fz | 0,
        c1 = (c + 1) & mask,
        w = smooth(fz - c)
      const z0 = c * grid,
        z1 = c1 * grid,
        zOut = z * n
      for (let y = 0; y < n; y++) {
        const fy = y * stride,
          b = fy | 0,
          b1 = (b + 1) & mask,
          v = smooth(fy - b)
        const r00 = (b + z0) * grid,
          r10 = (b1 + z0) * grid,
          r01 = (b + z1) * grid,
          r11 = (b1 + z1) * grid
        let out = 2 * (n * (y + zOut)) + channel
        for (let x = 0; x < n; x++) {
          const a0 = a0Arr[x],
            a1 = a1Arr[x],
            u = uArr[x]
          const s00 = field[r00 + a0],
            v00 = s00 + (field[r00 + a1] - s00) * u
          const s10 = field[r10 + a0],
            v10 = s10 + (field[r10 + a1] - s10) * u
          const s01 = field[r01 + a0],
            v01 = s01 + (field[r01 + a1] - s01) * u
          const s11 = field[r11 + a0],
            v11 = s11 + (field[r11 + a1] - s11) * u
          const top = v00 + (v10 - v00) * v
          const bot = v01 + (v11 - v01) * v
          voxels[out] += amount * (top + (bot - top) * w)
          out += 2
        }
      }
    }
  }
  for (let channel = 0; channel < 2; channel++) {
    octave(4, 0.51, channel)
    octave(8, 0.28, channel)
    octave(16, 0.14, channel)
    octave(32, 0.07, channel)
  }
  const tex = new T.Data3DTexture(voxels, n, n, n)
  tex.format = T.RGFormat
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

// How fast the glow of a spell dies out in the air, by the square of its distance.
const FALLOFF = '.018'

// Integrate back to front in horizontal slices. From this steep camera the
// ray always crosses slices in the same order. Depth testing stops the
// integral on every solid surface, including animated limbs and debris.
const vertex = `
uniform float layers;
uniform float above;
uniform float boost;
uniform vec2 slant;
${spellLightShader}
varying vec3 world;
varying vec2 sunlight;
flat varying vec4 layer;
flat varying float glow;
float elevationAt(float k){
 return k<.34 ? -24.+k*64. : (k-.34)*12.-2.24;
}
void main(){
 float k0=float(gl_InstanceID)/layers+.34*above;
 float k1=float(gl_InstanceID+1)/layers+.34*above;
 float h0=elevationAt(k0);
 float h1=elevationAt(k1);
 // Dense sampling near the fight, wider intervals down in the abyss.
 float h=.5*(h0+h1);
 world=vec3(position.x,h,position.y)*vec3(1.-.79*above,1.,1.-.79*above);
 // Height and density are constant across a slice. Project the same
 // opening in the mist down every layer along the key light.
 float under=(1.-smoothstep(-9.,-.3,h))*(1.-above);
 float floorLayer=exp(-max(0.,h-.15)*.94);
 layer=vec4(h1-h0,under,.002+.025*floorLayer+.03*under,mix(1.,boost,smoothstep(-.3,1.,h)));
 sunlight=world.xz+slant*max(h,0.);
 // Spells light the air for a few metres. Most slices are out of their reach.
 glow=0.;
 for(int i=0;i<LIGHTS;i++){
   float rise=sources[i].y-h;
   if(sources[i].w>0. && rise*rise*${FALLOFF}<1.) glow=1.;
 }
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
const fragment = `
precision highp sampler3D;
uniform sampler3D mist;
uniform sampler2D contact, gobo;
uniform float veil;
uniform vec3 mistTint, abyss, shaft;
${spellLightShader}
uniform vec4 steam[6];
uniform int plumes;
uniform float elapsed;
varying vec3 world;
varying vec2 sunlight;
flat varying vec4 layer;
flat varying float glow;
void main(){
 vec3 eye=normalize(cameraPosition-world);
 float path=layer.x/max(.25,eye.y);
 vec3 drift=vec3(-.49,.085,.32)*elapsed;
 vec3 p=world;
 vec2 a=texture(mist,vec3((sunlight+drift.xz)*.038,elapsed*.005)).rg;
 vec2 b=texture(mist,(p-drift*.45)*.089+a.y*.157).rg;
 float n=dot(vec4(a,b),vec4(.48,.18,.22,.12));
 float cloudiness=smoothstep(.31,.74,n);
 float ao=texture2D(contact,sunlight/float(${FIELD})+.5).r;
 float beam=smoothstep(.54,.7,a.g*.84+b.g*.16)*ao;
 // The same light that falls on the stone hangs in the air above it.
 float open=1.;
 if(veil>0.){
   open=texture2D(gobo,sunlight/float(${FIELD})+.5).r;
   beam=beam*(.35+.65*open)+.5*open*ao*(1.-layer.y);
 }
 float density=(layer.z*cloudiness+.021*layer.y+beam*.009)*layer.w;
 float vapor=0.;
 for(int i=0;i<6;i++){
   if(i>=plumes)break;
   vec3 delta=p-steam[i].xyz;
   delta.y*=1.27;
   float inside=1.-smoothstep(.19,1.08,length(delta)/steam[i].w+.41*(a.y-.5));
   vapor+=inside*(.14+.44*cloudiness);
 }
 density+=min(vapor,.54);
 vec3 shade=mix(mistTint,abyss,layer.y)+shaft*beam;
 shade=mix(shade,vec3(.96,.94,1.),min(1.,vapor*3.));
 shade*=.59+.41*ao;
 float haze=1.-exp(-density*path);
 // Leave early. A plain branch is not enough: some drivers work the lights out anyway.
 if(glow<=0.){
   gl_FragColor=vec4(shade,haze);
   return;
 }
 // All three lights at once, one in each channel.
 vec3 dx=vec3(sources[0].x,sources[1].x,sources[2].x)-p.x;
 vec3 dy=vec3(sources[0].y,sources[1].y,sources[2].y)-p.y;
 vec3 dz=vec3(sources[0].z,sources[1].z,sources[2].z)-p.z;
 vec3 d=dx*dx+dy*dy+dz*dz;
 vec3 gain=vec3(sources[0].w,sources[1].w,sources[2].w)*max(vec3(0.),1.-d*${FALLOFF})/(1.18+d);
 vec3 toward=max(vec3(0.),-(eye.x*dx+eye.y*dy+eye.z*dz)*inversesqrt(max(d,vec3(1e-6))));
 gain*=.17+.2*toward;
 vec3 light=radiance[0]*gain.x+radiance[1]*gain.y+radiance[2]*gain.z;
 // Roll hot flashes into the mist without losing the light's hue.
 float energy=max(light.r,max(light.g,light.b));
 gl_FragColor=vec4(shade+light/(1.+.65*energy),haze);
}`
export class Atmosphere {
  private uniforms = {
    mist: { value: volume() },
    contact: { value: null as T.Texture | null },
    ...sunlightUniforms,
    mistTint: sunlight.mist,
    abyss: sunlight.abyss,
    shaft: sunlight.shaft,
    elapsed: { value: 0 },
    layers: { value: 10 },
    boost: { value: 1 },
    // Over a sea of clouds there is no dark drop to fill, only air above the stone.
    above: { value: 0 },
    steam: { value: Array.from({ length: 6 }, () => new T.Vector4()) },
    plumes: { value: 0 },
  }
  readonly root = new T.InstancedMesh(
    new T.PlaneGeometry(212, 212),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    }),
    10,
  )
  constructor(lighting: SpellLights) {
    Object.assign(this.uniforms, lighting.uniforms)
    this.root.frustumCulled = false
    this.root.renderOrder = 5
  }
  update(dt: number, game: Game, contact: T.Texture, high: boolean, above = false) {
    const u = this.uniforms
    u.elapsed.value += dt
    u.contact.value = contact
    u.plumes.value = 0
    for (let i = game.fields.length - 1; i >= 0 && u.plumes.value < 6; i--) {
      const f = game.fields[i]
      if (f.kind !== 'steam' || f.life <= 0) continue
      const progress = 1 - f.life / f.duration
      u.steam.value[u.plumes.value++].set(
        f.x,
        0.35 + 1.7 * progress,
        f.z,
        Math.max(0.04, f.r * Math.min(1, 0.68 + progress, f.life * 2)),
      )
    }
    const total = high ? 10 : 6
    // Only steam climbs into the top slices. The haze up there is too thin for
    // a spell's light to show in it.
    const clamped = u.plumes.value === 0
    u.layers.value = total
    this.root.count = (clamped ? (high ? 7 : 4) : total) - (above ? (high ? 3 : 2) : 0)
    u.above.value = above ? 1 : 0
    u.boost.value = clamped ? (high ? 1.12 : 1.14) : 1
  }
}
