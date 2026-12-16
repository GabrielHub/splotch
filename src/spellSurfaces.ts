import * as T from 'three'
import { CRATER } from './collision'
import { FIELD } from './pigment'

// A small, tileable volume shared by all plumes. Packing octaves here keeps
// the cost of sampling smoke independent of the number of noise layers.
function densityMap() {
  const size = 64,
    cells = size ** 3
  const data = new Uint8Array(cells * 4)
  let seed = 4729
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const ease = (x: number) => x * x * (3 - 2 * x)
  for (let layer = 0; layer < 4; layer++) {
    const n = 4 << layer,
      mask = n - 1,
      stride = n / size
    const points = Float32Array.from({ length: n ** 3 }, rand)
    for (let z = 0; z < size; z++)
      for (let y = 0; y < size; y++) {
        const i = (z * stride) | 0,
          j = (y * stride) | 0
        const a = (i * n + j) * n,
          b = (i * n + ((j + 1) & mask)) * n,
          c = (((i + 1) & mask) * n + j) * n,
          d = (((i + 1) & mask) * n + ((j + 1) & mask)) * n
        const v = ease(y * stride - j),
          w = ease(z * stride - i)
        for (let x = 0; x < size; x++) {
          const left = (x * stride) | 0,
            right = (left + 1) & mask,
            u = ease(x * stride - left)
          const ab = lerp(
            lerp(points[a + left], points[a + right], u),
            lerp(points[b + left], points[b + right], u),
            v,
          )
          const cd = lerp(
            lerp(points[c + left], points[c + right], u),
            lerp(points[d + left], points[d + right], u),
            v,
          )
          data[((z * size + y) * size + x) * 4 + layer] = Math.round(lerp(ab, cd, w) * 255)
        }
      }
  }
  const tex = new T.Data3DTexture(data, size, size, size)
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

const volumeVertex = /* glsl */ `
attribute vec4 state;
varying vec3 eye, vertex, dye;
varying vec4 phase;
void main(){
  vec3 center=instanceMatrix[3].xyz;
  vec3 size=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
  vertex=position;
  eye=(cameraPosition-center)/size;
  dye=sqrt(instanceColor);
  phase=state;
  gl_Position=projectionMatrix*viewMatrix*vec4(center+size*vertex,1.);
}`
const volumeFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler3D volume;
varying vec3 eye,vertex,dye;
varying vec4 phase;

void main(){
  vec3 ray=normalize(vertex-eye);
  float b=dot(ray,eye);
  vec3 mid=eye-ray*b;
  float h=1.-dot(mid,mid);
  if(h<=0.)discard;
  float age=phase.x;
  float heat=phase.y;
  float seed=phase.w;
  float mist=step(heat,-.5);
  float span=sqrt(h);
  float stride=2.*span/15.;
  // A stable sub-step offset breaks up banding along grazing rays.
  float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.0058388))));
  vec3 p=mid-ray*(span-jitter*stride);
  vec3 advection=vec3(seed*.171,seed*.057-age*.52,seed*.093);
  vec4 result=vec4(0.);
  for(int i=0;i<15;i++){
    float dist=length(p);
    vec3 q=p*(.615+age*.14)+advection;
    vec4 warp=texture(volume,q);
    vec4 gas=texture(volume,q*1.34+warp.rgb*.147+vec3(0.,-age*.14,age*.08));
    float n=dot(gas,vec4(.38,.30,.205,.115))-.5;
    float edge=.72-dist+.66*n+.24*(warp.r-.5);
    float density=smoothstep(-.085,.135,edge);
    if(density>.001){
      // Thick pockets quench first, leaving a lacy, hot outer front.
      float k=clamp(heat+.84*n+.47*(gas.a-.5)-.67*dist-.22*p.y,0.,1.);
      float lit=clamp(.44+.26*p.y-.14*p.x+.58*(warp.b-.5)-.72*n,.0,1.);
      vec3 cold=mix(vec3(.055,.04,.063),vec3(.36,.32,.35),lit);
      vec3 vapour=mix(vec3(.39,.38,.55),vec3(1.02,1.02,1.02),lit);
      vec3 c=mix(cold,vapour,mist);
      c+=dye*(.05+.18*lit)*mist;
      c=mix(c,vec3(1.,.21,.044),smoothstep(.03,.48,k));
      c=mix(c,vec3(1.37,.78,.24),smoothstep(.43,.77,k));
      c=mix(c,vec3(1.67,1.45,1.1),smoothstep(.76,1.,k));
      float opacity=1.-exp(-stride*density*mix(4.1,1.78,mist));
      result+=vec4(c,1.)*opacity*(1.-result.a);
      if(result.a>.976)break;
    }
    p+=ray*stride;
  }
  // Retain the volume's soft silhouette and snap the hottest pockets to
  // a warm highlight. Keep the tint premultiplied even in thin mist.
  float density=result.a;
  vec3 shade=result.rgb/max(.001,density);
  float luma=dot(shade,vec3(.26,.62,.12));
  vec3 band=mix(vec3(.13,.052,.16),vec3(.97,.075,.19),smoothstep(.23,.31,luma));
  band=mix(band,vec3(1.2,.53,.06),smoothstep(.54,.64,luma));
  band=mix(band,vec3(1.28,1.14,.77),smoothstep(.87,.99,luma));
  result.rgb=mix(result.rgb,band*density,.39*(1.-mist)*smoothstep(.0,.23,heat));
  float contour=smoothstep(.14,.21,density)*(1.-smoothstep(.22,.32,density));
  result.rgb=mix(result.rgb,vec3(.08,.04,.15)*density,contour*.63);
  gl_FragColor=result*phase.z;
}`

// One annular grid, bent in the vertex shader into a breaking wave or a
// fast-moving pressure front. Heights follow the same map as the floor.
const sheetVertex = /* glsl */ `
attribute vec4 state;
uniform sampler2D elevation;
varying vec3 world, dye;
varying vec4 phase;
varying vec2 coord;
void main(){
  phase=state;
  dye=sqrt(instanceColor);
  float age=state.x;
  float seed=state.w;
  float theta=uv.x*6.2831853;
  float v=uv.y;
  float a=theta+seed;
  float peaks=sin(5.*a+age*1.5)*.12+cos(13.*a-age)*.09+sin(27.*a+v*2.)*.05;
  float spume=pow(.5+.5*sin(11.*a+2.1*sin(4.*a)+age*2.),3.);
  float rim=.66+peaks+spume*.39;
  float tip=v*v;
  float radius=.66+.115*v+.18*tip+peaks*.32+sin(a*3.)*.044;
  float height=sin(v*2.16)*rim;
  float angle=a+age*.48-.14*v-.087*tip;
  if(state.y<.5){
    radius=.64+.39*v+.06*peaks;
    height=sin(v*3.14159)*(.7+peaks);
  }
  vec3 local=vec3(sin(angle)*radius,height,cos(angle)*radius);
  world=(instanceMatrix*vec4(local,1.)).xyz;
  world.y-=texture2D(elevation,world.xz/float(${FIELD})+.5).r*float(${CRATER});
  coord=uv;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`

const sheetFragment = /* glsl */ `
uniform sampler2D flow;
varying vec3 world,dye;
varying vec4 phase;
varying vec2 coord;
void main(){
  float age=phase.x;
  float v=coord.y;
  vec2 uv=vec2(8.*coord.x+phase.w,v*.82-age*.85);
  float bend=texture2D(flow,uv*.5).r-.5;
  vec4 sampleA=texture2D(flow,uv+vec2(bend*.36,age*.33));
  vec4 sampleB=texture2D(flow,uv*vec2(2.,1.37)+bend*.64);
  float foam=pow(sampleA.g,2.)*.7+sampleB.g*sampleB.g*.3;
  vec3 n=normalize(cross(dFdx(world),dFdy(world)));
  vec3 view=normalize(cameraPosition-world);
  float rim=pow(1.-abs(dot(view,n)),2.);
  float crest=smoothstep(.45,.94,v+.55*(sampleA.r-.5));
  float holes=smoothstep(.25,.69,sampleB.r+.5*(sampleA.r-.5));
  vec3 c;
  float alpha;
  if(phase.y>.5){
    float white=clamp(.08+foam*(.37+v)+.72*crest+.46*rim,0.,1.);
    float band=.5*white+.5*smoothstep(.42,.54,white);
    c=mix(dye*vec3(.3,.48,.76),vec3(.87,1.,1.),band);
    float outline=smoothstep(.89,.94,v)*(1.-smoothstep(.95,.99,v));
    c=mix(c,vec3(.054,.072,.2),outline*.84);
    float sun=pow(max(0.,dot(n,normalize(vec3(-.62,.73,.21)))),12.);
    c+=vec3(.33,.41,.49)*(sun+foam*crest);
    alpha=smoothstep(.0,.14,v)*mix(.22,.95,white)*mix(.74,1.,holes);
    alpha*=1.-smoothstep(.57,.99,v)*(1.-holes);
  }else{
    float lip=pow(max(0.,1.-abs(v-.8)),18.);
    c=mix(dye,vec3(1.),.28+lip*.53);
    alpha=(.34+sampleA.r*.7)*(.22*rim+lip*.84+.21*foam)*sin(v*3.14159);
  }
  gl_FragColor=vec4(c*alpha,alpha)*phase.z;
}`

function batch(
  geometry: T.BufferGeometry,
  vertexShader: string,
  fragmentShader: string,
  uniforms: Record<string, T.IUniform>,
  size: number,
  sheet = false,
) {
  const mesh = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      depthWrite: false,
      transparent: true,
      premultipliedAlpha: true,
      side: sheet ? T.DoubleSide : T.FrontSide,
      forceSinglePass: true,
    }),
    size,
  )
  const data = new T.InstancedBufferAttribute(new Float32Array(4 * size), 4).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('state', data)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.renderOrder = sheet ? 8 : 9
  const transform = new T.Matrix4(),
    color = new T.Color()
  mesh.setColorAt(0, color)
  mesh.count = 0
  return {
    mesh,
    emit(
      x: number,
      y: number,
      z: number,
      r: number,
      h: number,
      dye: string,
      age: number,
      heat: number,
      fade: number,
      seed: number,
    ) {
      if (fade < 0.008 || r < 0.03 || h < 0.01 || mesh.count === size) return
      const i = mesh.count++
      mesh.setMatrixAt(i, transform.makeScale(r, h, r).setPosition(x, y, z))
      mesh.setColorAt(i, color.set(dye))
      data.setXYZW(i, age, heat, Math.min(1, fade), seed % 431)
    },
    flush() {
      mesh.visible = mesh.count > 0
      if (mesh.visible)
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = data.needsUpdate = true
    },
  }
}
export class SpellSurfaces {
  private elevation = { value: null as T.Texture | null }
  private fronts
  private clouds = batch(
    new T.BoxGeometry(2, 2, 2),
    volumeVertex,
    volumeFragment,
    { volume: { value: densityMap() } },
    24,
  )
  constructor(root: T.Group, flow: T.Texture) {
    this.fronts = batch(
      new T.PlaneGeometry(1, 1, 112, 12),
      sheetVertex,
      sheetFragment,
      { flow: { value: flow }, elevation: this.elevation },
      48,
      true,
    )
    root.add(this.fronts.mesh, this.clouds.mesh)
  }
  begin(elevation: T.Texture) {
    this.elevation.value = elevation
    this.fronts.mesh.count = this.clouds.mesh.count = 0
  }
  plume(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    c: string,
    age: number,
    heat: number,
    fade: number,
    seed: number,
  ) {
    this.clouds.emit(x, y, z, r, h, c, age, heat, fade, seed)
  }
  sheet(
    x: number,
    z: number,
    r: number,
    h: number,
    c: string,
    age: number,
    water: boolean,
    fade: number,
    seed: number,
  ) {
    this.fronts.emit(x, 0.095, z, r, h, c, age, water ? 1 : 0, fade, seed)
  }
  end() {
    this.fronts.flush()
    this.clouds.flush()
  }
}
