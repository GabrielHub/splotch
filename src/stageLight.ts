import {
  Color,
  LinearFilter,
  NoBlending,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type DirectionalLight,
  type Fog,
  type HemisphereLight,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { CASTERS, LampLight, POOLS } from './lampLight.ts'
import { FIELD, sunlight as uniforms } from './sunlight.ts'

// The light each place has. `sun` points at the lamp or the sky it comes from.
// `key` colors what it reaches and `ink` what it misses. `haze` hangs in the
// air and over everything far away. `pattern` is what stands between the sun
// and the court, and falls on the stone as light and shade.
//
// Keep the sun above 0.7 so level stone stays fully lit, and keep `key` close
// to white. A spell has to stay the strongest color in the picture.
export type Daylight = {
  sun: readonly [number, number, number]
  key: string
  ink: string
  haze: string
  pattern: number
  // How much of the sun the pattern takes where it is darkest. Go lighter where
  // the weather already draws on the stone.
  shade: number
  // No sun: only what burns in the match gives light. See lampLight.ts.
  gloom?: true
}
const COURT: Daylight = {
  sun: [-0.42, 0.84, 0.34],
  key: '#fff9f0',
  ink: '#e6e9ff',
  haze: '#8f939e',
  pattern: 0,
  shade: 0.2,
}
// The first morning after the last floor.
export const DAWN: Daylight = {
  sun: [-0.55, 0.76, 0.34],
  key: '#fff0d2',
  ink: '#ffe0ee',
  haze: '#ffd3a8',
  pattern: 0,
  shade: 0.1,
}
// Looked up by the name on the stage's card, like its colors.
export const DAYLIGHT: Readonly<Record<string, Daylight>> = {
  Floodgate: {
    sun: [0.4, 0.85, 0.34],
    key: '#effbff',
    ink: '#c9ecff',
    haze: '#7f9ca6',
    pattern: 1,
    shade: 0.13,
  },
  Spillway: {
    sun: [-0.62, 0.74, 0.26],
    key: '#fff1e4',
    ink: '#cfd2ff',
    haze: '#9a9dbd',
    pattern: 2,
    shade: 0.2,
  },
  Glasshouse: {
    sun: [0.28, 0.9, 0.33],
    key: '#fffce2',
    ink: '#cdeedd',
    haze: '#8ea386',
    pattern: 3,
    shade: 0.14,
  },
  'Type Foundry': {
    sun: [-0.5, 0.78, 0.38],
    key: '#ffeedb',
    ink: '#e9d3f2',
    haze: '#9b7c74',
    pattern: 4,
    shade: 0.16,
  },
  'Drowned Quarter': {
    sun: [-0.24, 0.92, -0.18],
    key: '#f0fffb',
    ink: '#acdbe0',
    haze: '#3f8396',
    pattern: 8,
    shade: 0.36,
  },
  'Skittle Alley': {
    sun: [-0.2, 0.93, 0.3],
    key: '#fff2da',
    ink: '#e8d5ff',
    haze: '#97838c',
    pattern: 6,
    shade: 0.2,
  },
  'High Court': {
    sun: [0.64, 0.72, 0.26],
    key: '#fff0da',
    ink: '#dcc9ff',
    haze: '#c98f97',
    pattern: 10,
    shade: 0.2,
  },
  Bindery: {
    sun: [-0.36, 0.86, 0.36],
    key: '#fff4e0',
    ink: '#d9dcf5',
    haze: '#8d8078',
    pattern: 12,
    shade: 0.15,
  },
  'Choir Loft': {
    sun: [0.52, 0.76, 0.39],
    key: '#fff6e6',
    ink: '#d3d6ff',
    haze: '#7b7da2',
    pattern: 7,
    shade: 0.16,
  },
  'Counting House': {
    sun: [-0.5, 0.78, 0.38],
    key: '#fff1cf',
    ink: '#c9dccf',
    haze: '#6f7d72',
    pattern: 13,
    shade: 0.17,
  },
  'Color Kitchen': {
    sun: [0.34, 0.88, 0.36],
    key: '#fbfff2',
    ink: '#dcd6ff',
    haze: '#7f9a96',
    pattern: 11,
    shade: 0.13,
  },
  'Crown Press': {
    sun: [0.6, 0.75, 0.28],
    key: '#fff5e2',
    ink: '#cdcfff',
    haze: '#83839f',
    pattern: 5,
    shade: 0.2,
  },
  // The page stands up, so this comes from over the top of it.
  'Loose Leaf': {
    sun: [-0.34, 0.8, -0.46],
    key: '#fff3e6',
    ink: '#dcdcff',
    haze: '#a08f9c',
    pattern: 0,
    shade: 0.12,
  },
  'High Water': {
    sun: [0.5, 0.78, 0.36],
    key: '#f2fbff',
    ink: '#c4e2f5',
    haze: '#7c99a8',
    pattern: 0,
    shade: 0.18,
  },
  'Clean Sheet': {
    sun: [-0.3, 0.92, 0.25],
    key: '#ffffff',
    ink: '#f1f1ff',
    haze: '#d9d9e2',
    pattern: 0,
    shade: 0,
  },
  'Final Proof': {
    sun: [0.3, 0.86, 0.4],
    key: '#fff4da',
    ink: '#d6cbf2',
    haze: '#8d86a6',
    pattern: 5,
    shade: 0.14,
  },
  'Lamp House': {
    sun: [0.24, 0.93, 0.27],
    key: '#ffeac6',
    ink: '#8f9fe0',
    haze: '#0b0d18',
    pattern: 9,
    shade: 0.994,
    gloom: true,
  },
}
export const daylight = (stage?: string) => (stage && DAYLIGHT[stage]) || COURT

const SIZE = 512

const pattern = /* glsl */ `
varying vec2 vUv;
uniform vec2 toSun;
uniform float time, shape, dawn;
uniform vec4 pools[${POOLS}], casters[${CASTERS}];
uniform vec3 hues[${POOLS}];
uniform int lamps, count, blockers;
// Light from one lamp, less what the bodies around it keep off the floor.
float lampAt(vec2 p,vec4 lamp){
  vec2 ray=p-lamp.xy;
  float d=length(ray);
  if(d>=lamp.z) return 0.;
  float f=d/lamp.z;
  float light=lamp.w*(1.-smoothstep(.34,1.,f));
  ray/=max(d,.001);
  for(int i=0;i<blockers;i++){
    vec2 to=casters[i].xy-lamp.xy;
    float along=dot(to,ray), r=casters[i].z;
    if(along<.5 || d<along+r*.5) continue;
    float off=abs(to.x*ray.y-to.y*ray.x);
    float soft=.05+.035*(d-along);
    light*=1.-.9*(1.-smoothstep(r-soft,r+soft,off))*(1.-smoothstep(2.4,6.,d-along));
  }
  return light;
}
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
float banks(vec2 p){
  return noise(p)*.62+noise(p*2.13+7.)*.27+noise(p*4.4+3.)*.11;
}
void main(){
  vec2 p=(vUv-.5)*float(${FIELD});
  // Along the light, and across it.
  float u=dot(p,toSun), v=dot(p,vec2(-toSun.y,toSun.x));
  float lit=1.;
  vec3 hue=vec3(1.);
  if(shape<.5){
    // Versus: slow clouds over an open court.
    lit=smoothstep(.36,.5,banks(p*.09+time*vec2(.036,.014)));
  } else if(shape<1.5){
    // Floodgate: sun through moving water, combed by the bars of the gate.
    float sway=.8*sin(u*.31+time*.42)+.45*sin(u*.77-time*.61+v*.3);
    float web=abs(sin(v*.52+sway))*.62+abs(sin((u+.6*v)*.41-sway*.8+time*.23))*.38;
    float bars=smoothstep(.0,.05,abs(fract(v*.21+.03*sway)-.5)-.09);
    lit=mix(.35,1.,smoothstep(.12,.42,web))*bars;
  } else if(shape<2.5){
    // Spillway: long banks of cold cloud with sharp breaks.
    lit=smoothstep(.4,.49,banks(vec2(u*.045-time*.021,v*.135+time*.012)));
  } else if(shape<3.5){
    // Glasshouse: the frame of the roof, and leaves stirring under it.
    float frame=min(abs(fract(v*.17+.5)-.5)*5.9,abs(fract(u*.105)-.5)*9.5);
    vec2 stir=.22*vec2(sin(time*.9+p.y*.5),cos(time*.7+p.x*.4));
    float leaf=noise((p+stir)*.82)*.6+noise((p-stir)*1.9+9.)*.4;
    float canopy=smoothstep(.38,.7,noise(p*.13+4.));
    lit=smoothstep(.13,.34,frame)*mix(1.,smoothstep(.37,.54,leaf),canopy);
  } else if(shape<4.5){
    // Type Foundry: a great extractor fan turning in the roof.
    vec2 q=p-vec2(-7.,-6.);
    float blade=sin(atan(q.y,q.x)*5.+time*.55+length(q)*.045);
    float r=length(q);
    lit=smoothstep(-.62,-.62+min(1.2,4.2/max(r,1.)),blade)*smoothstep(1.2,2.6,r);
  } else if(shape<5.5){
    // Crown Press: storm cloud tearing past the top of the tower.
    vec2 q=vec2(u*.062-time*.17,v*.1+time*.03);
    lit=smoothstep(.38,.54,banks(q+.7*noise(q*1.7)));
  } else if(shape<6.5){
    // Skittle Alley: shades hung in rows over the lanes.
    vec2 cell=vec2(p.x/8.5,p.y/9.5);
    cell.x+=.5*mod(floor(cell.y+.5),2.);
    vec2 d=(fract(cell+.5)-.5)*vec2(8.5,9.5);
    d+=.16*vec2(sin(time*.6+floor(cell.y+.5)*2.),0.);
    lit=1.-smoothstep(3.4,4.9,length(d));
  } else if(shape>12.5 && shape<13.5){
    // Counting House: high windows behind a clerk's brass grille.
    float bay=mod(v+3.,11.)-5.5;
    float pane=min(4.1-abs(bay),6.4-abs(mod(u+4.*mod(floor((v+3.)/11.),2.),17.)-8.5));
    float bars=min(abs(mod(bay+.7,1.4)-.7)-.09,abs(mod(u,4.2)-2.1)-.11);
    lit=smoothstep(0.,.34,pane)*smoothstep(0.,.15,bars);
  } else if(shape>11.5 && shape<12.5){
    // Bindery: sheets hung to dry on lines overhead, turning a little.
    float line=v/6.2, row=floor(line);
    float sway=.22*sin(time*.7+row*2.1);
    float sheet=u/4.6+row*.37+sway*(fract(line)-.2);
    vec2 d=vec2((abs(fract(sheet)-.5)-.36)*4.6,(abs(fract(line)-.5)-.27)*6.2);
    lit=smoothstep(-.05,.3,max(d.x,d.y))*smoothstep(.02,.07,abs(fract(line)-.77)*6.2);
  } else if(shape>7.5 && shape<8.5) {
    // Drowned Quarter: a net of light from the surface, and now and then the
    // shadow of something very large going over.
    vec2 q=p*.4+.35*vec2(sin(p.y*.31+time*.5),cos(p.x*.27-time*.43));
    float near=9., next=9.;
    for(int y=-1;y<2;y++) for(int x=-1;x<2;x++){
      vec2 o=vec2(float(x),float(y)), c=floor(q)+o;
      float h=hash(c), k=hash(c+37.);
      vec2 d=o+.5+.42*vec2(sin(time*(.5+.4*h)+h*40.),cos(time*(.45+.4*k)+k*40.))-fract(q);
      float r=length(d);
      next=min(next,max(near,r));
      near=min(near,r);
    }
    float swell=noise(p*.13+time*.06);
    lit=.18+.3*smoothstep(.3,.75,near)+(.45+.6*swell)*(1.-smoothstep(.015,.15+.12*swell,next-near));
    // Wings, a body and a long tail, on a straight course over the court.
    float leg=mod(time,47.)*5.-70.;
    vec2 ray=vec2(p.x*.8+p.y*.6-leg,abs(p.y*.8-p.x*.6+3.));
    float wing=1.+.12*sin(time*1.5);
    float over=min(ray.x+ray.y*.55-2.9, 0.)*-1.;
    float manta=min(over,ray.x+3.4-ray.y*.35-1.1*smoothstep(0.,2.5,ray.y));
    manta=min(manta,(5.4*wing-ray.y)*.8);
    manta=max(manta,.16-ray.y-step(3.,ray.x)-step(ray.x,-9.));
    lit*=1.-.85*smoothstep(0.,.35,manta);
    lit=min(1.,lit);
  } else if(shape>9.5 && shape<10.5){
    // High Court: the long shadows of a colonnade, and small clouds crossing.
    float bay=abs(fract(v/6.2)-.5)*6.2;
    float columns=smoothstep(.62,.95,bay)+smoothstep(5.,9.,abs(mod(u+6.,34.)-17.));
    lit=min(1.,columns)*smoothstep(.3,.42,banks(vec2(u*.11-time*.12,v*.13)));
  } else if(shape>10.5 && shape<11.5){
    // Color Kitchen: ladles and jars on a rack, turning on their hooks.
    float row=floor(v/7.+.5);
    vec2 q=vec2(mod(u+row*3.1,6.2)-3.1+.25*sin(time*.5+row*2.),(fract(v/7.+.5)-.5)*7.);
    float bowl=length(q-vec2(1.3,0.))-1.25-.3*sin(row*5.);
    float stem=max(abs(q.y)-.14,abs(q.x+1.)-1.4);
    float rail=abs(q.x+2.6)-.12;
    lit=smoothstep(0.,.35,min(bowl,min(stem,rail)));
  } else if(shape<7.5){
    // Choir Loft: tall windows laid across the floor.
    float bay=v/5.4;
    float side=(fract(bay)-.5)*5.4;
    float row=mod(floor(bay),2.);
    float along=mod(u+row*7.+3.,17.)-8.5;
    float arch=2.3*sqrt(max(0.,1.-smoothstep(3.,7.6,along)));
    float pane=arch-abs(side);
    float bars=min(abs(side)-.1,abs(mod(along+1.2,3.1)-1.55)-.08);
    lit=smoothstep(0.,.3,min(pane,along+8.2))*smoothstep(0.,.17,bars);
  } else {
    // Lamp House: whatever is burning, and the shadows round the brightest.
    // Each light brings its own color, so two spells mix where they meet.
    float dark=1.;
    vec3 sum=vec3(1e-4);
    for(int i=0;i<count;i++){
      vec4 pool=pools[i];
      float light=i<lamps ? min(1.,lampAt(p,pool)) : pool.w*(1.-smoothstep(.12,1.,length(p-pool.xy)/pool.z));
      dark*=1.-light;
      sum+=light*hues[i];
    }
    lit=mix(1.-dark,1.,.8*dawn);
    // It burns pale at the heart.
    sum=mix(sum/max(sum.r,max(sum.g,sum.b)),vec3(1.),.45*smoothstep(.75,1.,1.-dark));
    hue=mix(sum,vec3(1.,.92,.78),.8*dawn);
  }
  gl_FragColor=vec4(lit,hue);
}`

const scratch = new Color()
// Shaders that write display colors straight out need them already encoded.
const display = (target: Color, linear: Color, lift: number) =>
  target.copy(linear).convertLinearToSRGB().multiplyScalar(lift)

export class StageLight {
  private readonly sun = new Vector3()
  private readonly other = new Vector3()
  private readonly key = new Color()
  private readonly ink = new Color()
  private readonly haze = new Color()
  readonly lamps = new LampLight()
  private readonly own = {
    toSun: { value: new Vector2(1, 0) },
    time: { value: 0 },
    shape: { value: 0 },
    pools: { value: this.lamps.pools },
    hues: { value: this.lamps.hues },
    casters: { value: this.lamps.casters },
    lamps: this.lamps.lamps,
    count: this.lamps.count,
    blockers: this.lamps.blockers,
    dawn: this.lamps.dawn,
  }
  private age = Infinity
  private readonly lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly quad = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: this.own,
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: pattern,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      // The alpha channel holds blue. See `hue` above.
      blending: NoBlending,
    }),
  )
  private readonly target = new WebGLRenderTarget(SIZE, SIZE, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })

  constructor() {
    this.quad.frustumCulled = false
    this.set(COURT, COURT, 0)
  }

  get toSun() {
    return this.own.toSun.value
  }

  // Cross from one place's light to the next while the tower moves past.
  set(from: Daylight, to: Daylight, k: number) {
    this.sun
      .set(...from.sun)
      .normalize()
      .lerp(this.other.set(...to.sun).normalize(), k)
      .normalize()
    this.key.set(from.key).lerp(scratch.set(to.key), k)
    this.ink.set(from.ink).lerp(scratch.set(to.ink), k)
    this.haze.set(from.haze).lerp(scratch.set(to.haze), k)
    const { toSun, shape } = this.own
    toSun.value.set(this.sun.x, this.sun.z).normalize()
    const near = k < 0.5 ? from : to
    shape.value = near.pattern
    // One pattern goes before the other comes. The walls of the shaft are
    // solid, so nothing falls through them halfway.
    uniforms.veil.value = near.shade * Math.min(1, Math.abs(2 * k - 1) * 1.6)
    uniforms.gloom.value = (from.gloom ? 1 - k : 0) + (to.gloom ? k : 0)
    uniforms.slant.value.set(-this.sun.x, -this.sun.z).divideScalar(this.sun.y)
    uniforms.keyTint.value.copy(this.key)
    uniforms.inkTint.value.copy(this.ink)
    display(uniforms.mist.value, this.haze, 1.5)
    display(uniforms.abyss.value, this.haze, 0.62)
    display(uniforms.shaft.value, this.key, 0.29)
  }

  // Whatever is lit from here on stands in this place's light. `ground` is the
  // color the stone sends back up.
  shine(scene: Scene, sun: DirectionalLight, sky: HemisphereLight, ground: Color) {
    sun.position.copy(this.sun).multiplyScalar(45)
    sun.color.copy(this.key)
    sky.color.setScalar(1).lerp(this.ink, 0.6)
    sky.groundColor.set(0xe8dbe6).lerp(ground, 0.7)
    ;(scene.fog as Fog).color.copy(this.haze).multiplyScalar(0.72)
    if (scene.background instanceof Color) scene.background.copy(this.haze).multiplyScalar(0.18)
  }

  private draw(renderer: WebGLRenderer) {
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.quad, this.lens)
    renderer.setRenderTarget(previous)
    uniforms.gobo.value = this.target.texture
  }

  render(renderer: WebGLRenderer, dt: number, calm: boolean) {
    if (!calm) this.own.time.value += dt
    // The patterns move slowly. Thirty pictures a second is plenty.
    this.age += dt
    if (this.age < 0.03 && uniforms.gobo.value) return
    this.age = 0
    this.draw(renderer)
  }

  compile(renderer: WebGLRenderer) {
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    const ready = renderer.compileAsync(this.quad, this.lens)
    renderer.setRenderTarget(previous)
    return ready
  }

  warm(renderer: WebGLRenderer) {
    this.draw(renderer)
  }

  // Nothing hangs over the menu.
  leave() {
    uniforms.veil.value = uniforms.gloom.value = 0
  }
}
