import * as T from 'three'
import { LOW_SUN } from './clouds.ts'
import { SOLID } from './layers.ts'
import { FIELD } from './sunlight.ts'
import { carried } from './weather.ts'

// Real clouds for the court that stands in the sky. Like the water, they are
// a deliberate exception to the drawn style: a volume, marched through a ray
// at a time, lit by a low sun that shines into it and out of the other side.
//
// They are drawn small, then laid under the frame in two sheets. The far sheet
// holds everything along a ray and shows only where no solid stands. The near
// sheet holds what floats in front of a solid and shows only on solids. The
// depth buffer decides which, so every edge keeps its multisampling.
const NOISE = 64
// Texels of the map of the court's edge, over FIELD metres.
const EDGE = 100
// The edge map holds distances of up to this many metres, inside and out.
const SPREAD = 12

const quadVertex = /* glsl */ `
varying vec2 st;
void main(){
  st=uv;
  gl_Position=vec4(position.xy,1.,1.);
}`

const hashes = /* glsl */ `
vec3 hash3(ivec3 p){
  uvec3 v=uvec3(p)*1664525u+1013904223u;
  v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y;
  v^=v>>16u;
  v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y;
  return vec3(v&0xffffu)/65535.;
}`

// One slice of the noise. r: rounded heads folded over soft lumps. g and b:
// finer heads that eat into the edges. a: broad, slow lumps. All of it tiles.
const noiseFragment = /* glsl */ `
precision highp float;
precision highp int;
uniform float slice;
varying vec2 st;
${hashes}
float cells(vec3 p,int n){
  p*=float(n);
  ivec3 i=ivec3(floor(p));
  vec3 f=fract(p);
  float d=1.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
    ivec3 o=ivec3(x,y,z);
    vec3 r=vec3(o)+hash3((i+o+n)%n)-f;
    d=min(d,dot(r,r));
  }
  return 1.-sqrt(d);
}
float grad(ivec3 i,vec3 f,int n){
  return dot(hash3((i+n)%n)*2.-1.,f);
}
float lumps(vec3 p,int n){
  p*=float(n);
  ivec3 i=ivec3(floor(p));
  vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
  float r=mix(
    mix(mix(grad(i,f,n),grad(i+ivec3(1,0,0),f-vec3(1.,0.,0.),n),u.x),
        mix(grad(i+ivec3(0,1,0),f-vec3(0.,1.,0.),n),grad(i+ivec3(1,1,0),f-vec3(1.,1.,0.),n),u.x),u.y),
    mix(mix(grad(i+ivec3(0,0,1),f-vec3(0.,0.,1.),n),grad(i+ivec3(1,0,1),f-vec3(1.,0.,1.),n),u.x),
        mix(grad(i+ivec3(0,1,1),f-vec3(0.,1.,1.),n),grad(i+ivec3(1,1,1),f-1.,n),u.x),u.y),u.z);
  return .5+.62*r;
}
void main(){
  vec3 p=vec3(st,slice);
  float soft=lumps(p,4)*.6+lumps(p+.31,8)*.28+lumps(p+.17,16)*.12;
  float heads=cells(p,4)*.625+cells(p,8)*.25+cells(p,16)*.125;
  float fine=cells(p+.13,8)*.625+cells(p+.13,16)*.375;
  float finest=cells(p+.41,16)*.6+cells(p+.41,28)*.4;
  gl_FragColor=vec4(clamp(mix(heads,heads+soft*.7-.25,.6),0.,1.),fine,finest,lumps(p+.57,3)*.65+lumps(p+.7,6)*.35);
}`

// The shape of the clouds, for whoever has the noise, the edge map and a clock.
const cloud = /* glsl */ `
// Metres outside the edge of the court. Negative is on it.
float outside(vec2 p){
  vec2 inner=clamp(p,-${(FIELD / 2 - 0.5).toFixed(1)},${(FIELD / 2 - 0.5).toFixed(1)});
  float d=(textureLod(edge,inner/${FIELD}.+.5,0.).r-.5)*${(2 * SPREAD).toFixed(1)};
  return d+length(p-inner);
}
// How high the cloud stands at a spot. It laps at the stone, heaps up around
// the hall and falls away to a sea with towers far out.
float crest(vec2 p,float d){
  vec2 q=p-blown;
  float broad=textureLod(noise,vec3(q*.0135,.21+clock*.0016),0.).a;
  float lump=textureLod(noise,vec3(q*.047,.63+clock*.003),0.).a;
  float far=length(p);
  // The near side stays low, where a heap would stand over a fighter.
  float side=1.-.62*smoothstep(3.,11.,p.y);
  float rim=mix(-1.5,(-.35+2.3*smoothstep(.2,.8,lump))*side,smoothstep(-.7,1.5,d));
  float hall=mix(-7.5,3.6*side,smoothstep(.36,.68,broad*.55+lump*.45));
  float h=mix(rim,hall,smoothstep(2.6,8.5,d));
  float sea=-9.5+10.*smoothstep(.3,.72,broad*.6+lump*.4);
  h=mix(h,sea,smoothstep(21.,34.,far));
  float tower=smoothstep(.5,.78,textureLod(noise,vec3(q*.0047+.37,.8),0.).a);
  return h+smoothstep(48.,95.,far)*tower*(15.+9.*lump);
}
// Below zero there is nothing here, and that much room before anything might be.
float density(vec3 p,float far,bool fine){
  float d=outside(p.xz);
  // Nothing hangs over the middle of the court.
  if(d<-2.&&p.y>-.5) return d+1.;
  float h=crest(p.xz,d);
  float under=h-p.y;
  // A tower keeps its shape at a distance, so its lumps grow with it.
  float big=1.+smoothstep(40.,100.,far)*1.6;
  if(under<-1.7*big) return under+1.2*big;
  float body=clamp((under/big+1.1)/3.6,0.,1.);
  vec3 q=vec3(p.x-blown.x,p.y*1.1-clock*.05,p.z-blown.y)/big;
  vec4 n=textureLod(noise,q*.068,0.);
  float v=body*1.5+(n.r-.74)*2.1;
  if(v<=0.) return 0.;
  if(fine){
    vec4 m=textureLod(noise,q*.27+vec3(0.,clock*.004,0.),0.);
    float eat=1.-(m.g*.55+m.b*.45);
    // Up close the same noise again, smaller, frays the edges.
    if(far<34.) eat=mix(eat,1.-textureLod(noise,q*.83+.4,0.).g,.34*(1.-smoothstep(20.,34.,far)));
    v-=eat*.92*(1.-smoothstep(.15,1.2,v));
  }
  v=clamp(v,0.,1.);
  // The court itself stays clear. Only wisps cross its edge.
  return smoothstep(0.,.55,v)*smoothstep(-.9,.5,d+max(0.,-p.y)*2.);
}
`

// How much of the sun gets past the clouds, by the spot on the floor each ray
// would reach. It throws the shafts of light that hang in the air.
const shadeFragment = /* glsl */ `
precision highp float;
precision highp sampler3D;
uniform sampler3D noise;
uniform sampler2D edge;
uniform vec3 sun;
uniform float clock;
uniform vec2 blown;
varying vec2 st;
${cloud}
void main(){
  vec3 p=vec3((st.x-.5)*SPAN,0.,(st.y-.5)*SPAN);
  float od=0.;
  for(int i=0;i<14;i++){
    float s=(float(i)+.5)*2.1;
    od+=max(0.,density(p+sun*s,s,false))*2.1;
  }
  gl_FragColor=vec4(exp(-.55*od));
}`

const marchFragment = /* glsl */ `
precision highp float;
precision highp sampler3D;
uniform sampler3D noise;
uniform sampler2D edge, solid, shade;
uniform mat4 unproject;
uniform vec3 eye, sun;
uniform vec2 texel;
uniform float clock, tick;
uniform int phase, steps, rays;
uniform float coarse, reach;
uniform vec2 blown;
layout(location=1) out vec4 nearSheet;
layout(location=2) out vec4 where;

const float LOW=5.6;
const float TOP=27.;
const float FLOOR=-15.;
const float REACH=170.;

vec3 world(vec2 uv,float depth){
  vec4 p=unproject*vec4(vec3(uv,depth)*2.-1.,1.);
  return p.xyz/p.w;
}
${cloud}
float henyey(float c,float g){
  float k=1.+g*g-2.*g*c;
  return (1.-g*g)/(12.566*k*sqrt(k));
}
float body(float rho){ return smoothstep(.1,.9,rho); }
float grain(vec2 p){
  return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
}
void main(){
  // Every other texel, like the squares of a chessboard. The next frame has the rest.
  ivec2 cell=ivec2(gl_FragCoord.xy);
  cell.x=2*cell.x+((cell.y+phase)&1);
  vec2 st=(vec2(cell)+.5)*texel;
  vec3 dir=normalize(world(st,1.)-eye);
  // The solids behind this texel and its neighbors.
  float close=textureLod(solid,st,0.).r,behind=close;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
    float z=textureLod(solid,st+vec2(x,y)*texel,0.).r;
    // Reach wider for what is behind, so that no gap shows round a solid edge
    // where the small picture is stretched.
    behind=max(behind,max(z,textureLod(solid,st+vec2(x,y)*3.*texel,0.).r));
  }
  float stop=close<1. ? distance(world(st,close),eye) : REACH;
  float end=behind<1. ? distance(world(st,behind),eye)+.5 : REACH;
  float t0=0.,t1=end;
  // Heaps near the hall stay below LOW. Only the towers beyond it pass that.
  if(dir.y<-.02) t0=max(0.,min((LOW-eye.y)/dir.y,(44.-length(eye.xz))/max(.05,length(dir.xz))));
  t1=min(t1,dir.y<0. ? (FLOOR-eye.y)/dir.y : (TOP-eye.y)/max(dir.y,1e-3));
  vec4 whole=vec4(0.,0.,0.,1.),front=whole;
  bool passed=false;
  float mass=0.,at=0.;
  if(t1>t0){
    float c=dot(dir,sun);
    float jitter=fract(grain(vec2(cell))+tick*.61803);
    float t=t0;
    t+=.4*jitter;
    for(int i=0;i<steps;i++){
      if(t>=t1||whole.a<.012) break;
      if(!passed&&t>=stop){ front=whole; passed=true; }
      vec3 p=eye+dir*t;
      float rho=density(p,t,t<90.);
      // Long strides through open air, and longer ones the farther away.
      float ds=(.3+t*.011)*coarse*(1.+.6*jitter);
      if(rho<0.) ds=max(ds,-rho*.7);
      if(rho>.004){
        // How much cloud lies between here and the sun. The light comes in a
        // little higher than the sun hangs, so it reaches the tops.
        vec3 to=normalize(sun+vec3(0.,.2,0.));
        float od=0.,s=.22+t*.003;
        for(int j=0;j<rays;j++){
          od+=max(0.,density(p+to*s,t,j<1))*s;
          s*=reach;
        }
        float sigma=2.1*rho;
        // Light that has bounced around inside spreads out and goes deeper.
        vec3 lit=vec3(0.);
        float a=1.,b=1.,g=1.;
        for(int k=0;k<4;k++){
          float phase=mix(henyey(c,.8*g),henyey(c,-.25*g),.4);
          lit+=a*exp(-2.3*od*b)*phase*mix(SUNLIT,DEEPLIT,min(1.,float(k)*.4));
          a*=.6; b*=.3; g*=.5;
        }
        float powder=1.-.7*exp(-2.6*(od+rho*.5));
        float open=clamp((p.y-crest(p.xz,outside(p.xz))+4.)/4.2,0.,1.);
        vec3 ambient=mix(LOWSKY,HIGHSKY,open)*(.25+.75*open);
        // Where little cloud is in the way the sun comes right through and the
        // edge burns gold.
        float thin=exp(-3.2*od)*(1.-.75*body(rho));
        vec3 glow=lit*powder*5.4+ambient+RIM*thin*(.35+.65*smoothstep(-.4,.7,c));
        // Air between the eye and the cloud takes on the color of the sky.
        glow=mix(glow,mix(HAZE,SUNHAZE,pow(max(0.,c),4.)),1.-exp(-t*t*.00005));
        float pass=exp(-sigma*ds);
        whole.rgb+=whole.a*(1.-pass)*glow;
        mass+=whole.a*(1.-pass);
        at+=whole.a*(1.-pass)*t;
        whole.a*=pass;
      }
      if(t<62.&&p.y<9.){
        // Thin air that shows where the light comes through.
        vec2 ray=(p.xz-sun.xz/sun.y*p.y)/SPAN+.5;
        float through=texture2D(shade,ray).r;
        float thick=.0017*exp(-max(0.,p.y)*.2)*smoothstep(9.,5.,p.y)*min(ds,62.-t);
        float pass=exp(-thick);
        whole.rgb+=whole.a*(1.-pass)*(SHAFT*through*through*through*(.55+2.2*pow(max(0.,c),3.))+HAZE*.12);
        whole.a*=pass;
      }
      t+=ds;
    }
  }
  if(!passed) front=whole;
  gl_FragColor=vec4(whole.rgb,1.-whole.a);
  nearSheet=vec4(front.rgb,1.-front.a);
  where=vec4(mass>.01?at/mass:end,0.,0.,1.);
}`

// Fill in the texels this frame left out and settle the grain, by finding
// where each bit of cloud was in the frame before.
const settleFragment = /* glsl */ `
precision highp float;
uniform sampler2D whole, front, where, oldWhole, oldFront;
uniform mat4 unproject, before;
uniform vec3 eye;
uniform vec2 texel;
uniform int phase;
uniform float keep;
varying vec2 st;
layout(location=1) out vec4 nearSheet;
vec4 fresh(sampler2D t,ivec2 c,ivec2 size){
  c.y=clamp(c.y,0,size.y-1);
  return texelFetch(t,ivec2(clamp(c.x>>1,0,size.x-1),c.y),0);
}
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy),size=textureSize(whole,0);
  bool own=((c.x-c.y-phase)&1)==0;
  vec4 w,f,lo=vec4(1e9),hi=vec4(-1e9),flo=lo,fhi=hi;
  vec4 sum=vec4(0.),fsum=vec4(0.);
  float far=0.,least=1e9,most=0.;
  // The marched texels round this one: itself and the corners, or the four sides.
  for(int i=0;i<4;i++){
    ivec2 o=own ? ivec2((i&1)*2-1,(i>>1)*2-1) : ivec2(i<2 ? i*2-1 : 0,i<2 ? 0 : i*2-5);
    vec4 a=fresh(whole,c+o,size),b=fresh(front,c+o,size);
    sum+=a; fsum+=b;
    lo=min(lo,a); hi=max(hi,a); flo=min(flo,b); fhi=max(fhi,b);
    float d=fresh(where,c+o,size).r;
    far+=d*.25; least=min(least,d); most=max(most,d);
  }
  if(own){
    w=fresh(whole,c,size); f=fresh(front,c,size);
    lo=min(lo,w); hi=max(hi,w); flo=min(flo,f); fhi=max(fhi,f);
    far=fresh(where,c,size).r;
  }else{ w=sum*.25; f=fsum*.25; }
  vec4 p=unproject*vec4(st*2.-1.,1.,1.);
  vec3 at=eye+normalize(p.xyz/p.w-eye)*far;
  vec4 q=before*vec4(at,1.);
  vec2 old=q.xy/q.w*.5+.5;
  float hold=keep;
  if(q.w<=0.||old.x<0.||old.y<0.||old.x>1.||old.y>1.) hold=0.;
  // Forget sooner where stone cuts across the cloud and while the view moves,
  // or the edge it had a moment ago stays behind as an outline.
  hold*=1.-.35*smoothstep(.1,.4,(most-least)/max(least,1.));
  hold*=1.-.3*smoothstep(.3,2.5,length((old-st)*vec2(size)));
  vec4 slack=(hi-lo)*.12+.006,fslack=(fhi-flo)*.12+.006;
  vec4 ow=clamp(texture2D(oldWhole,old),lo-slack,hi+slack),of=clamp(texture2D(oldFront,old),flo-fslack,fhi+fslack);
  float k=own ? hold*.92 : hold*.97;
  gl_FragColor=mix(w,ow,k);
  nearSheet=mix(f,of,k);
}`

const sheetFragment = /* glsl */ `
uniform sampler2D sheet;
uniform vec2 texel;
varying vec2 st;
void main(){
  // Four taps hide the grid of the small picture and the grain of the march.
  vec4 c=.25*(texture2D(sheet,st+texel*vec2(.5,.17))+texture2D(sheet,st+texel*vec2(-.17,.5))
    +texture2D(sheet,st+texel*vec2(-.5,-.17))+texture2D(sheet,st+texel*vec2(.17,-.5)));
  if(c.a<.003) discard;
  vec3 x=c.rgb/max(c.a,1e-3);
  // Film response, then display values.
  x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);
  x=pow(clamp(x,0.,1.),vec3(1./2.2));
  gl_FragColor=vec4(x*c.a,c.a);
}`

const target = (count: number) => {
  const t = new T.WebGLRenderTarget(1, 1, {
    count,
    type: T.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: false,
  })
  return t
}

export class Cloudscape {
  // Both sheets. They go in the scene with everything else.
  readonly root = new T.Group()
  private readonly lens = new T.Camera()
  private readonly quad = new T.Mesh(new T.PlaneGeometry(2, 2))
  private readonly noise = new T.WebGL3DRenderTarget(NOISE, NOISE, NOISE, {
    depthBuffer: false,
    generateMipmaps: false,
  })
  private built = false
  private asked = false
  ready = false
  private readonly bytes = new Uint8Array(EDGE * EDGE)
  private readonly edge = new T.DataTexture(this.bytes, EDGE, EDGE, T.RedFormat)
  private readonly depth = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1) })
  private readonly stand = new T.MeshBasicMaterial({ colorWrite: false })
  private readonly small = target(3)
  private readonly shade = new T.WebGLRenderTarget(160, 160, { depthBuffer: false, generateMipmaps: false })
  // The settled sheets of this frame and of the one before.
  private sheets = [target(2), target(2)]
  private readonly before = new T.Matrix4()
  private frame = 0
  private seen = -1
  private readonly texel = new T.Vector2()
  private readonly unproject = new T.Matrix4()
  private readonly march: T.ShaderMaterial
  private readonly settle: T.ShaderMaterial
  private readonly bake = new T.ShaderMaterial({
    uniforms: { slice: { value: 0 } },
    vertexShader: quadVertex,
    fragmentShader: noiseFragment,
    depthTest: false,
    depthWrite: false,
  })
  private readonly shafts: T.ShaderMaterial

  constructor() {
    const n = this.noise.texture
    n.wrapS = n.wrapT = n.wrapR = T.RepeatWrapping
    n.minFilter = n.magFilter = T.LinearFilter
    this.edge.minFilter = this.edge.magFilter = T.LinearFilter
    this.march = new T.ShaderMaterial({
      uniforms: {
        noise: { value: n },
        edge: { value: this.edge },
        shade: { value: this.shade.texture },
        solid: { value: this.depth.depthTexture },
        unproject: { value: this.unproject },
        eye: { value: new T.Vector3() },
        sun: { value: LOW_SUN },
        texel: { value: this.texel },
        clock: { value: 0 },
        tick: { value: 0 },
        phase: { value: 0 },
        steps: { value: 80 },
        rays: { value: 4 },
        coarse: { value: 1 },
        reach: { value: 2.3 },
        blown: carried,
      },
      defines: {
        SPAN: '90.',
        SHAFT: 'vec3(1.,.5,.2)*2.6',
        RIM: 'vec3(1.,.56,.2)*2.1',
        SUNLIT: 'vec3(1.,.62,.3)*4.2',
        DEEPLIT: 'vec3(1.,.34,.24)*1.05',
        HIGHSKY: 'vec3(.085,.12,.33)',
        LOWSKY: 'vec3(.045,.03,.13)',
        HAZE: 'vec3(.3,.16,.2)',
        SUNHAZE: 'vec3(.95,.42,.15)',
      },
      vertexShader: quadVertex,
      fragmentShader: marchFragment,
      depthTest: false,
      depthWrite: false,
    })
    this.shafts = new T.ShaderMaterial({
      uniforms: this.march.uniforms,
      defines: this.march.defines,
      vertexShader: quadVertex,
      fragmentShader: shadeFragment,
      depthTest: false,
      depthWrite: false,
    })
    this.settle = new T.ShaderMaterial({
      uniforms: {
        whole: { value: this.small.textures[0] },
        front: { value: this.small.textures[1] },
        where: { value: this.small.textures[2] },
        oldWhole: { value: null },
        oldFront: { value: null },
        unproject: { value: this.unproject },
        before: { value: this.before },
        eye: this.march.uniforms.eye,
        texel: { value: this.texel },
        phase: this.march.uniforms.phase,
        keep: { value: 0 },
      },
      vertexShader: quadVertex,
      fragmentShader: settleFragment,
      depthTest: false,
      depthWrite: false,
    })
    this.quad.frustumCulled = false
    for (const depthFunc of [T.LessEqualDepth, T.GreaterDepth]) {
      const sheet = new T.Mesh(
        this.quad.geometry,
        new T.ShaderMaterial({
          uniforms: { sheet: { value: null }, texel: { value: this.texel } },
          vertexShader: quadVertex,
          fragmentShader: sheetFragment,
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
          depthFunc,
        }),
      )
      sheet.frustumCulled = false
      // Over the solids, under the mist and every spell.
      sheet.renderOrder = -1
      this.root.add(sheet)
    }
    this.root.visible = false
  }

  // Where the stone ends. `stone` says whether a tile stands at a spot.
  outline(stone: (x: number, z: number) => boolean) {
    const n = FIELD / 2 + 1
    const on = new Uint8Array(n * n)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) on[i * n + j] = stone((i - (n >> 1)) * 2, (j - (n >> 1)) * 2) ? 1 : 0
    const reach = SPREAD / 2 + 1
    for (let row = 0; row < EDGE; row++)
      for (let col = 0; col < EDGE; col++) {
        const x = ((col + 0.5) / EDGE - 0.5) * FIELD,
          z = ((row + 0.5) / EDGE - 0.5) * FIELD
        const ci = Math.round(x / 2) + (n >> 1),
          cj = Math.round(z / 2) + (n >> 1)
        const here = ci >= 0 && cj >= 0 && ci < n && cj < n ? on[ci * n + cj] : 0
        let best = SPREAD * SPREAD
        for (let i = Math.max(0, ci - reach); i <= Math.min(n - 1, ci + reach); i++)
          for (let j = Math.max(0, cj - reach); j <= Math.min(n - 1, cj + reach); j++) {
            if (on[i * n + j] === here) continue
            const dx = Math.max(0, Math.abs(x - (i - (n >> 1)) * 2) - 1),
              dz = Math.max(0, Math.abs(z - (j - (n >> 1)) * 2) - 1)
            best = Math.min(best, dx * dx + dz * dz)
          }
        const d = Math.sqrt(best) * (here ? -1 : 1)
        this.bytes[row * EDGE + col] = Math.round((d / (2 * SPREAD) + 0.5) * 255)
      }
    this.edge.needsUpdate = true
  }

  private draw(renderer: T.WebGLRenderer, material: T.Material, to: T.WebGLRenderTarget, layer = 0) {
    this.quad.material = material
    renderer.setRenderTarget(to, layer)
    renderer.render(this.quad, this.lens)
  }

  // The noise is worked out once, on the graphics card.
  build(renderer: T.WebGLRenderer) {
    if (this.built) return
    this.built = true
    const material = this.bake
    const previous = renderer.getRenderTarget()
    for (let i = 0; i < NOISE; i++) {
      material.uniforms.slice.value = (i + 0.5) / NOISE
      this.draw(renderer, material, this.noise, i)
    }
    renderer.setRenderTarget(previous)
  }

  // Compile everything away from the frame that first needs it. Until that is
  // done `ready` is false and the plain cloud stands in.
  prepare(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
    if (this.asked) return
    this.asked = true
    const previous = renderer.getRenderTarget()
    const compile = (material: T.Material, to: T.WebGLRenderTarget) => {
      this.quad.material = material
      renderer.setRenderTarget(to)
      return renderer.compileAsync(this.quad, this.lens)
    }
    const pending = [
      compile(this.bake, this.noise),
      compile(this.march, this.small),
      compile(this.shafts, this.shade),
      compile(this.settle, this.sheets[0]),
    ]
    // Everything solid is drawn in one plain material, which needs a program for
    // each way of placing a mesh. Lend it to one mesh of each kind.
    renderer.setRenderTarget(this.depth)
    const kinds = new Set<string>()
    const solid = new T.Layers()
    solid.set(SOLID)
    const lent: T.Mesh[] = []
    scene.traverse((o) => {
      const mesh = o as T.InstancedMesh & T.SkinnedMesh
      if (!mesh.isMesh || !mesh.layers.test(solid)) return
      const kind = [mesh.isSkinnedMesh, mesh.isInstancedMesh, !!mesh.instanceColor, mesh.receiveShadow].join()
      if (kinds.has(kind)) return
      kinds.add(kind)
      lent.push(mesh)
    })
    for (const mesh of lent) {
      const own = mesh.material
      mesh.material = this.stand
      pending.push(renderer.compileAsync(mesh, camera, scene))
      mesh.material = own
    }
    renderer.setRenderTarget(previous)
    pending.push(renderer.compileAsync(this.root, camera, scene))
    const done = () => (this.ready = true)
    void Promise.all(pending).then(done, done)
  }

  render(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    clock: number,
    high: boolean,
  ) {
    if (!this.root.visible) return
    this.build(renderer)
    const { width, height } = renderer.domElement
    const scale = high ? 3 : 5
    const w = Math.ceil(width / scale),
      h = Math.ceil(height / scale)
    const resized = this.sheets[0].width !== w || this.sheets[0].height !== h
    this.small.setSize(Math.ceil(w / 2), h)
    for (const s of this.sheets) s.setSize(w, h)
    this.depth.setSize(w, h)
    this.texel.set(1 / w, 1 / h)
    const background = scene.background
    const shadows = renderer.shadowMap.autoUpdate
    const previous = renderer.getRenderTarget()
    const layers = camera.layers.mask
    try {
      scene.background = null
      scene.overrideMaterial = this.stand
      renderer.shadowMap.autoUpdate = false
      camera.layers.set(SOLID)
      renderer.setRenderTarget(this.depth)
      renderer.render(scene, camera)
      scene.overrideMaterial = null
      const u = this.march.uniforms
      u.clock.value = clock
      // Weak devices take fewer, longer steps through a smaller picture.
      u.steps.value = high ? 80 : 44
      u.rays.value = high ? 4 : 2
      u.coarse.value = high ? 1 : 1.7
      u.reach.value = high ? 2.3 : 5
      this.unproject.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
      u.eye.value.setFromMatrixPosition(camera.matrixWorld)
      u.tick.value = this.frame % 8
      u.phase.value = this.frame & 1
      // The map can't be read while it is being drawn.
      u.shade.value = null
      if (this.frame % 4 === 0) this.draw(renderer, this.shafts, this.shade)
      u.shade.value = this.shade.texture
      this.draw(renderer, this.march, this.small)
      const [now, old] = this.sheets
      const v = this.settle.uniforms
      v.oldWhole.value = old.textures[0]
      v.oldFront.value = old.textures[1]
      // Nothing to go by on the first frame, or after a pause in the drawing.
      v.keep.value = resized || Math.abs(clock - this.seen) > 0.5 ? 0 : 1
      this.draw(renderer, this.settle, now)
      this.root.children.forEach((sheet, i) => {
        ;((sheet as T.Mesh).material as T.ShaderMaterial).uniforms.sheet.value = now.textures[i]
      })
      this.sheets = [old, now]
      this.before.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      this.seen = clock
      this.frame++
    } finally {
      scene.overrideMaterial = null
      camera.layers.mask = layers
      renderer.shadowMap.autoUpdate = shadows
      scene.background = background
      renderer.setRenderTarget(previous)
    }
  }

  dispose() {
    this.noise.dispose()
    this.edge.dispose()
    this.depth.depthTexture?.dispose()
    this.depth.dispose()
    for (const t of [this.small, this.shade, ...this.sheets]) t.dispose()
    this.march.dispose()
    this.settle.dispose()
    this.shafts.dispose()
    this.bake.dispose()
    this.stand.dispose()
    this.quad.geometry.dispose()
    for (const m of this.root.children) ((m as T.Mesh).material as T.Material).dispose()
  }
}
