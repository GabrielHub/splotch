import * as T from 'three'
import { CRATER } from './collision'
import { family, type Footprint } from './footprint'
import { contourShader, FAMILIES, fireShader } from './inkShaders'
import { floorPages, pagesShader } from './floorPages.ts'
import { FIELD } from './sunlight.ts'
import { penWeight } from './resolution'
import { LOCAL_INK } from './layers'
import { type Backdrop, waterLight, waterShader } from './water'

// A small, tileable volume shared by all plumes. Packing octaves here keeps
// the cost of sampling smoke independent of the number of noise layers.
function densityMap() {
  const size = 64,
    cells = size ** 3
  const data = new Uint8Array(cells * 4)
  let seed = 4729
  const lArr = new Int32Array(size),
    rArr = new Int32Array(size),
    uArr = new Float32Array(size)
  for (let layer = 0; layer < 4; layer++) {
    const n = 4 << layer,
      mask = n - 1,
      stride = n / size
    const points = new Float32Array(n * n * n)
    for (let k = 0; k < points.length; k++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      points[k] = seed * (255 / 4294967296)
    }
    for (let x = 0; x < size; x++) {
      const fx = x * stride,
        left = fx | 0,
        t = fx - left
      lArr[x] = left
      rArr[x] = (left + 1) & mask
      uArr[x] = t * t * (3 - 2 * t)
    }
    for (let z = 0; z < size; z++) {
      const fz = z * stride,
        i = fz | 0,
        tz = fz - i,
        w = tz * tz * (3 - 2 * tz)
      const z0 = i * n,
        z1 = ((i + 1) & mask) * n,
        zOut = z * size
      for (let y = 0; y < size; y++) {
        const fy = y * stride,
          j = fy | 0,
          ty = fy - j,
          v = ty * ty * (3 - 2 * ty)
        const a = (z0 + j) * n,
          b = (z0 + ((j + 1) & mask)) * n,
          c = (z1 + j) * n,
          d = (z1 + ((j + 1) & mask)) * n
        let out = (zOut + y) * size * 4 + layer
        for (let x = 0; x < size; x++) {
          const left = lArr[x],
            right = rArr[x],
            u = uArr[x]
          const pa = points[a + left],
            va = pa + (points[a + right] - pa) * u
          const pb = points[b + left],
            vb = pb + (points[b + right] - pb) * u
          const pc = points[c + left],
            vc = pc + (points[c + right] - pc) * u
          const pd = points[d + left],
            vd = pd + (points[d + right] - pd) * u
          const ab = va + (vb - va) * v
          const cd = vc + (vd - vc) * v
          data[out] = (ab + (cd - ab) * w + 0.5) | 0
          out += 4
        }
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
${fireShader}
uniform sampler3D volume;
uniform float pen;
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
  // Cooling explosions cross zero. Steam and sustained fires are separate
  // modes outside the temperature range of a cooling blast.
  float mist=step(heat,-1.5);
  bool fire=heat>1.5;
  int steps=mist>.5 ? 11 : 9;
  float span=sqrt(h);
  float stride=2.*span/float(steps);
  // A stable sub-step offset breaks up banding along grazing rays.
  // Printed plates need clean edges, so only steam is dithered.
  float jitter=mix(.5,.28+.44*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.0058388)))),mist);
  vec3 p=mid-ray*(span-jitter*stride);
  vec3 advection=vec3(seed*.171,seed*.057-age*(fire?.82:.52),seed*.093);
  vec3 scaleQ=fire?vec3(.62,.38,.62):vec3(.615+age*.14);
  vec3 shift=vec3(0.,-age*.14,age*.08);
  vec3 sun=vec3(-.42,.84,.34);
  float ext=stride*mix(4.1,1.78,mist);
  vec4 result=vec4(0.);
  float burning=0.,relief=0.,lit=.65;
  bool shadowStep=true;
  for(int i=0;i<11;i++){
    if(i>=steps)break;
    float dist=length(p);
    vec3 q=p*scaleQ+advection;
    vec4 warp=texture(volume,q);
    vec3 warped=q*1.34+warp.rgb*.147+shift;
    vec4 gas=texture(volume,warped);
    float n=dot(gas,vec4(.38,.30,.205,.115))-.5;
    float edge=.77-dist+.86*n+.29*(warp.r-.5);
    float density=smoothstep(-.11,.14,edge);
    if(density>.001){
      // Estimate self-shadow toward the sun every other dense step.
      if(shadowStep){
        vec4 upstream=texture(volume,warped+sun*.14);
        float cover=dot(upstream-gas,vec4(.38,.30,.205,.115));
        lit=exp(-max(0.,.39+cover*2.3-dot(p,sun)*.71)*2.5);
      }
      shadowStep=!shadowStep;
      vec3 vapour=mix(vec3(.41,.48,.61),vec3(1.08,1.08,1.08),lit);
      float k=heat+1.17*n+.41*(gas.a-.5)-.57*dist-.27*p.y;
      if(fire){
        // Rising fuel thins into curling filaments, then soot. Warp the
        // column in 3D before taking the distance to the flame axis.
        float rise=p.y*.5+.5;
        vec2 axis=p.xz+(warp.rg-.5)*(.48+rise*.73);
        k=1.51-1.63*rise-1.08*length(axis)+1.46*n+.53*(gas.b-.5);
        density*=mix(.24,1.,smoothstep(-.08,.19,k));
      }
      vec3 c=vapour+dye*(.05+.18*lit);
      float opacity=1.-exp(-ext*density);
      opacity*=1.-result.a;
      result+=vec4(c,1.)*opacity;
      burning+=k*opacity;
      relief+=lit*opacity;
      if(result.a>.976)break;
    }
    p+=ray*stride;
  }
  if(mist<.5){
    // Flatten the fireball into ink. Soot takes two tones of shadow, and the
    // key line falls where the gas thins out or burns through the soot.
    float heat=burning/max(.001,result.a);
    relief/=max(.001,result.a);
    // Tear holes in the smoke as it thins so it never hides a fight for long.
    float thin=1.-smoothstep(fire ? .04 : .14,fire ? .5 : .62,phase.z);
    vec4 gap=texture(volume,mid*.62+advection);
    float cover=result.a-.36-thin*(.62+2.3*(dot(gap,vec4(.34,.33,.2,.13))-.36));
    if(cover<-.1)discard;
    float dots=halftone(gl_FragCoord.xy/(7.*pen));
    float w=clamp(fwidth(relief),.01,.1);
    vec3 soot=mix(KEY,vec3(.2,.16,.235),smoothstep(-w,w,relief-.3+.06*dots));
    soot=mix(soot,vec3(.47,.42,.46),smoothstep(-w,w,relief-.62+.06*dots));
    float flame=(fire ? .24 : .34)+heat*.95;
    float edge=clamp(fwidth(flame),.01,.1);
    vec3 c=mix(soot,plates(flame,dots),smoothstep(-edge,edge,flame-.03));
    float rim=clamp(fwidth(cover)*.7,.01,.12);
    c=mix(KEY,c,smoothstep(-rim,rim,cover-.13));
    result=vec4(c,1.)*smoothstep(-rim,rim,cover);
    gl_FragColor=result*smoothstep(.0,.25,phase.z);
    return;
  }
  gl_FragColor=result*phase.z;
}`

// One annular grid, bent in the vertex shader into a breaking wave or a
// fast-moving pressure front. Heights follow the same map as the floor.
const sheetVertex = /* glsl */ `
${contourShader}
${pagesShader}
attribute vec4 state;
attribute vec4 cut;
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
  radius*=contour(cut,angle);
  vec3 local=vec3(sin(angle)*radius,height,cos(angle)*radius);
  world=(instanceMatrix*vec4(local,1.)).xyz;
  world.y-=texture2D(elevation,board(world.xz).xy/float(${FIELD})+.5).r*float(${CRATER});
  coord=uv;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`

const sheetFragment = /* glsl */ `
${waterShader}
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
    vec2 slope; vec3 unused;
    swell(vec2(world.x+world.z*.4,world.y*1.6-age*5.),0.,age*4.,slope,unused);
    slope*=1.8;
    if(dot(n,view)<0.) n=-n;
    n=normalize(n+vec3(slope.x,slope.y*.6,-slope.x*.51));
    // Solid at the foot, then sheets with holes, then nothing but spray.
    float white=clamp(foam*(.18+.7*v)+.62*crest*holes+.12*rim,0.,1.);
    float shine;
    vec4 water=airborne(n,view,dye,.95-.62*v,white,shine);
    c=water.rgb;
    alpha=water.a*smoothstep(.0,.1,v)*mix(1.,holes,smoothstep(.3,.75,v));
    alpha*=1.-smoothstep(.57,.99,v)*(1.-holes);
    alpha*=1.-smoothstep(.93,1.,v);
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
      // A wave or a column of flame can rise in front of a whole fighter.
      // Keep the local silhouette, with sparks, smoke and light still on it.
      stencilWrite: true,
      stencilFunc: T.NotEqualStencilFunc,
      stencilRef: LOCAL_INK,
      side: sheet ? T.DoubleSide : T.FrontSide,
      forceSinglePass: true,
    }),
    size,
  )
  const data = new T.InstancedBufferAttribute(new Float32Array(4 * size), 4).setUsage(T.DynamicDrawUsage)
  const cuts = sheet
    ? new T.InstancedBufferAttribute(new Float32Array(4 * size), 4).setUsage(T.DynamicDrawUsage)
    : undefined
  geometry.setAttribute('state', data)
  if (cuts) geometry.setAttribute('cut', cuts)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.renderOrder = sheet ? 8 : 9
  const transform = new T.Matrix4(),
    colors = new Map<string, T.Color>()
  mesh.setColorAt(0, new T.Color())
  mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
  mesh.count = 0
  mesh.visible = false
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
      shape?: Footprint,
    ) {
      if (fade < 0.008 || r < 0.03 || h < 0.01 || mesh.count === size) return
      const i = mesh.count++
      let c = colors.get(dye)
      if (!c) colors.set(dye, (c = new T.Color(dye)))
      mesh.setMatrixAt(i, transform.makeScale(r, h, r).setPosition(x, y, z))
      mesh.setColorAt(i, c)
      data.setXYZW(i, age, heat, Math.min(1, fade), seed % 431)
      if (shape && cuts)
        cuts.setXYZW(i, shape.x, shape.z, FAMILIES.indexOf(family(shape.spell)), shape.turn ?? 0)
    },
    flush() {
      const n = mesh.count
      mesh.visible = n > 0
      if (n) {
        mesh.instanceMatrix.clearUpdateRanges()
        mesh.instanceMatrix.addUpdateRange(0, n * 16)
        mesh.instanceColor!.clearUpdateRanges()
        mesh.instanceColor!.addUpdateRange(0, n * 3)
        data.clearUpdateRanges()
        data.addUpdateRange(0, n * 4)
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = data.needsUpdate = true
        if (cuts) {
          cuts.clearUpdateRanges()
          cuts.addUpdateRange(0, n * 4)
          cuts.needsUpdate = true
        }
      }
    },
  }
}
export class SpellSurfaces {
  private elevation = { value: null as T.Texture | null }
  readonly fronts
  readonly clouds = batch(
    new T.IcosahedronGeometry(1.072, 1),
    volumeVertex,
    volumeFragment,
    { volume: { value: densityMap() }, pen: penWeight },
    24,
  )
  constructor(root: T.Group, flow: T.Texture, backdrop: Backdrop) {
    this.fronts = batch(
      new T.PlaneGeometry(1, 1, 64, 8),
      sheetVertex,
      sheetFragment,
      {
        flow: { value: flow },
        elevation: this.elevation,
        ...floorPages,
        ...backdrop.uniforms,
        ...waterLight,
      },
      48,
      true,
    )
    this.fronts.mesh.onBeforeRender = backdrop.before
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
    shape: Footprint,
    scale: number,
    h: number,
    c: string,
    age: number,
    water: boolean,
    fade: number,
    seed: number,
  ) {
    const { x, z, r } = shape
    this.fronts.emit(x, 0.095, z, r * scale, h, c, age, water ? 1 : 0, fade, seed, shape)
  }
  end() {
    this.fronts.flush()
    this.clouds.flush()
  }
}
