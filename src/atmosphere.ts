import * as T from 'three'
import type { Game } from './model'
import { FIELD } from './pigment'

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
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  function octave(grid: number, amount: number, channel: number) {
    const field = Uint8Array.from({ length: grid ** 3 }, random)
    const sample = (x: number, y: number, z: number) =>
      field[(x % grid) + grid * ((y % grid) + grid * (z % grid))]
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = (x * grid) / n,
            j = (y * grid) / n,
            k = (z * grid) / n
          const a = i | 0,
            b = j | 0,
            c = k | 0
          const u = smooth(i - a),
            v = smooth(j - b),
            w = smooth(k - c)
          const row = (b: number, c: number) => lerp(sample(a, b, c), sample(a + 1, b, c), u)
          const value = lerp(lerp(row(b, c), row(b + 1, c), v), lerp(row(b, c + 1), row(b + 1, c + 1), v), w)
          voxels[2 * (x + n * (y + n * z)) + channel] += amount * value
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

// Integrate back to front in horizontal slices. From this steep camera the
// ray always crosses slices in the same order. Depth testing stops the
// integral on every solid surface, including animated limbs and debris.
const vertex = `
uniform float layers;
varying vec3 world;
flat varying float thickness;
void main(){
 float k=(float(gl_InstanceID)+.5)/layers;
 // Dense sampling near the fight, wider intervals down in the abyss.
 float h=k<.34 ? -24.+k*64. : (k-.34)*12.-2.24;
 thickness=(k<.34?64.:12.)/layers;
 world=vec3(position.x,h,position.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
const fragment = `
precision highp sampler3D;
uniform sampler3D mist;
uniform sampler2D contact;
uniform vec4 sources[3];
uniform vec3 radiance[3];
uniform vec4 steam[6];
uniform int plumes;
uniform float elapsed;
varying vec3 world;
flat varying float thickness;
void main(){
 vec3 eye=normalize(cameraPosition-world);
 float path=thickness/max(.25,eye.y);
 vec3 drift=vec3(-.49,.085,.32)*elapsed;
 vec3 p=world;
 vec2 a=texture(mist,(p+drift)*vec3(.038,.076,.038)).rg;
 vec2 b=texture(mist,(p-drift*.45)*.089+a.y*.157).rg;
 float n=dot(vec4(a,b),vec4(.48,.18,.22,.12));
 float under=1.-smoothstep(-9.,-.3,p.y);
 float floorLayer=exp(-max(0.,p.y-.15)*.94);
 float cloudiness=smoothstep(.31,.74,n);
 float density=(.003+.073*floorLayer)*cloudiness+(.032+.11*cloudiness)*under;
 vec2 sunUV=(p.xz+vec2(.48,-.4)*max(p.y,0.))/float(${FIELD})+.5;
 float ao=texture2D(contact,sunUV).r;
 float beam=smoothstep(.53,.69,texture(mist,vec3(sunUV*1.14,elapsed*.013)).g);
 density+=beam*.015;
 float vapor=0.;
 for(int i=0;i<6;i++){
   if(i>=plumes)break;
   vec3 delta=p-steam[i].xyz;
   delta.y*=1.27;
   float inside=1.-smoothstep(.19,1.08,length(delta)/steam[i].w+.41*(a.y-.5));
   vapor+=inside*(.14+.44*cloudiness);
 }
 density+=min(vapor,.54);
 vec3 shade=mix(vec3(.63,.64,.72),vec3(.27,.25,.35),under);
 shade+=vec3(.28,.25,.19)*beam;
 shade=mix(shade,vec3(.96,.94,1.),min(1.,vapor*3.));
 shade*=.59+.41*ao;
 vec3 light=vec3(0.);
 for(int i=0;i<3;i++){
   vec3 ray=sources[i].xyz-p;
   float d=dot(ray,ray);
   float gain=sources[i].w*max(0.,1.-d*.018)/(1.18+d);
   light+=radiance[i]*gain*(.17+.2*max(0.,-dot(eye,normalize(ray))));
 }
 float transmit=exp(-density*path);
 gl_FragColor=vec4(shade+min(light,vec3(3.)),1.-transmit);
}`
export class Atmosphere {
  private uniforms = {
    mist: { value: volume() },
    contact: { value: null as T.Texture | null },
    elapsed: { value: 0 },
    layers: { value: 18 },
    sources: { value: Array.from({ length: 3 }, () => new T.Vector4()) },
    radiance: { value: Array.from({ length: 3 }, () => new T.Color()) },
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
    18,
  )
  constructor() {
    this.root.frustumCulled = false
    this.root.renderOrder = 5
  }
  update(dt: number, game: Game, lights: readonly T.PointLight[], contact: T.Texture, high: boolean) {
    const u = this.uniforms
    this.root.count = u.layers.value = high ? 18 : 9
    u.elapsed.value += dt
    u.contact.value = contact
    for (let i = 0; i < 3; i++) {
      const light = lights[i]
      if (!light) {
        u.sources.value[i].w = 0
        continue
      }
      const { x, y, z } = light.position
      u.sources.value[i].set(x, y, z, light.intensity)
      u.radiance.value[i].copy(light.color).convertLinearToSRGB()
    }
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
  }
}
