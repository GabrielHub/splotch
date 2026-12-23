import { GroundFields, fieldShader, screenInkShader } from './groundFields'
import * as T from 'three'
import { family, REACH, type Footprint } from './footprint'
import { contourShader, FAMILIES, fireShader } from './inkShaders'
import { SpellSurfaces } from './spellSurfaces'
import { GLOWING } from './layers'
import { floorShader, onPaving, settleShader } from './floorCast'
import { CUT, FloorMarks, type Shape } from './floorMarks'
import { floorPages } from './floorPages.ts'
import { SURFACE_HEIGHT, WaterMirror } from './waterMirror'
import { Breakers } from './breakers'
import { Backdrop, waterLight, waterShader } from './water'
import { SpellLights } from './spellLights'
import { glazed } from './weather'

// Seamless turbulence in R, cell edges in G. The same coordinates advect
// flames, mist and the web of foam on a wave. Generated lazily on first use.
function flowTexture() {
  const n = 256,
    texels = new Uint8Array(n * n * 4),
    grey = new Float32Array(n * n)
  const rand = (x: number, z: number, s: number) => {
    const a = Math.sin(x * 23.15 + z * 46.1 + s * 58.93) * 49987.11
    return a - Math.floor(a)
  }
  const curve = (x: number) => x * x * (3 - 2 * x)
  const aIdx = new Uint8Array(n),
    aNext = new Uint8Array(n),
    px = new Float32Array(n)
  for (let k = 4; k <= 128; k *= 2) {
    const mask = k - 1,
      weight = 2 / k,
      step = k / n
    const grid = new Float32Array(k * k)
    for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) grid[b * k + a] = rand(a, b, k) * weight
    for (let x = 0; x < n; x++) {
      const fx = x * step,
        a = fx | 0
      aIdx[x] = a
      aNext[x] = (a + 1) & mask
      px[x] = curve(fx - a)
    }
    for (let y = 0; y < n; y++) {
      const fy = y * step,
        b = fy | 0,
        q = curve(fy - b)
      const row0 = b * k,
        row1 = ((b + 1) & mask) * k,
        out = y * n
      for (let x = 0; x < n; x++) {
        const a0 = aIdx[x],
          a1 = aNext[x],
          p = px[x]
        const top = grid[row0 + a0] + (grid[row0 + a1] - grid[row0 + a0]) * p
        const bot = grid[row1 + a0] + (grid[row1 + a1] - grid[row1 + a0]) * p
        grey[out + x] += top + (bot - top) * q
      }
    }
  }
  const pxGrid = new Float64Array(196),
    pzGrid = new Float64Array(196)
  for (let b = -1; b <= 12; b++) {
    const q = b < 0 ? 11 : b >= 12 ? 0 : b
    for (let a = -1; a <= 12; a++) {
      const p = a < 0 ? 11 : a >= 12 ? 0 : a
      const idx = (b + 1) * 14 + (a + 1)
      pxGrid[idx] = a + rand(p, q, 8)
      pzGrid[idx] = b + rand(p, q, 9)
    }
  }
  const cellScale = 12 / n
  for (let y = 0; y < n; y++) {
    const z = y * cellScale,
      bz0 = z | 0
    const r0 = bz0 * 14,
      r1 = (bz0 + 1) * 14,
      r2 = (bz0 + 2) * 14
    const rowOut = y * n
    for (let x = 0; x < n; x++) {
      const fx = x * cellScale,
        ax0 = fx | 0
      let d1 = 10,
        d2 = 10
      for (let k = 0; k < 3; k++) {
        const c = ax0 + k
        let dx = pxGrid[r0 + c] - fx,
          dz = pzGrid[r0 + c] - z,
          d = dx * dx + dz * dz
        if (d < d1) {
          d2 = d1
          d1 = d
        } else if (d < d2) d2 = d
        dx = pxGrid[r1 + c] - fx
        dz = pzGrid[r1 + c] - z
        d = dx * dx + dz * dz
        if (d < d1) {
          d2 = d1
          d1 = d
        } else if (d < d2) d2 = d
        dx = pxGrid[r2 + c] - fx
        dz = pzGrid[r2 + c] - z
        d = dx * dx + dz * dz
        if (d < d1) {
          d2 = d1
          d1 = d
        } else if (d < d2) d2 = d
      }
      const i = rowOut + x
      const o = i * 4
      texels[o] = grey[i] * 255
      const edge = 1 - (Math.sqrt(d2) - Math.sqrt(d1)) * 3
      texels[o + 1] = edge > 0 ? edge * 255 : 0
    }
  }
  // Pack seamless slopes into BA for moving water and broken reflections.
  for (let y = 0; y < n; y++) {
    const row = y * n,
      upRow = ((y + 2) & 255) * n,
      dnRow = ((y - 2) & 255) * n
    for (let x = 0; x < n; x++) {
      const i = 4 * (row + x)
      const sx = 128 + 3 * (texels[4 * (row + ((x + 2) & 255))] - texels[4 * (row + ((x - 2) & 255))])
      const sy = 128 + 3 * (texels[4 * (upRow + x)] - texels[4 * (dnRow + x)])
      texels[i + 2] = sx < 0 ? 0 : sx > 255 ? 255 : sx
      texels[i + 3] = sy < 0 ? 0 : sy > 255 ? 255 : sy
    }
  }
  const map = new T.DataTexture(texels, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}
function glyphs() {
  const c = document.createElement('canvas')
  c.width = c.height = 768
  const g = c.getContext('2d')!
  g.translate(384, 384)
  g.strokeStyle = g.fillStyle = 'white'
  g.lineJoin = 'round'
  const arc = (r: number, w: number, start = 0, end = Math.PI * 2) => {
    g.lineWidth = w
    g.beginPath()
    g.arc(0, 0, r, start, end)
    g.stroke()
  }
  for (const r of [172, 185, 265, 308, 330, 360]) arc(r, r === 308 ? 5 : 2.5)
  for (let j = 0; j < 12; j++) {
    g.rotate(Math.PI / 6)
    arc(342, 7, 0.06, 0.25)
    arc(320, 3, 0.08, 0.47)
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 48)
      g.fillRect(349, 0, i % 2 ? 6 : 12, 2.5)
    }
    g.rotate(-Math.PI / 6)
    g.lineWidth = 4
    g.beginPath()
    g.moveTo(245, -21)
    g.lineTo(289, 0)
    g.lineTo(245, 21)
    g.lineTo(257, 0)
    g.closePath()
    g.stroke()
    if (j % 2 === 0) {
      g.beginPath()
      g.moveTo(234, 0)
      g.lineTo(0, 234)
      g.lineTo(-234, 0)
      g.stroke()
      g.beginPath()
      g.moveTo(318, 0)
      g.lineTo(360, -8)
      g.lineTo(383, 0)
      g.lineTo(360, 8)
      g.fill()
    }
  }
  return new T.CanvasTexture(c)
}

let noise: T.DataTexture | undefined
let sigil: T.CanvasTexture | undefined

export function warmMagicTextures() {
  noise ??= flowTexture()
  sigil ??= glyphs()
}

const surfaceVertex = `
${floorShader}
varying vec3 seen;
flat varying vec3 tile;
void main(){
  // Reach a little past the tile. Each pixel then finds its own stone.
  tile=vec3(instanceMatrix[3].xz,instanceMatrix[0].x);
  vec4 p=instanceMatrix*vec4(position.xy*(1.+.35/tile.z),position.z,1.);
  p.y=${SURFACE_HEIGHT}+floorAt(p.xz);
  seen=p.xyz;
  gl_Position=projectionMatrix*modelViewMatrix*p;
}`
const surfaceFragment = `
uniform sampler2D flow;
uniform float clock;
${fireShader}
varying vec3 seen;
flat varying vec3 tile;
${settleShader}
vec3 world;
${fieldShader}
void main(){
  world=settle(seen,${SURFACE_HEIGHT});
  vec2 off=world.xz-tile.xy;
  if(any(lessThan(off,vec2(-tile.z))) || any(greaterThanEqual(off,vec2(tile.z)))) discard;
  gl_FragColor=surface();
}`

const vertex = `
attribute vec4 data;
attribute vec4 cut;
attribute vec2 life;
flat varying vec2 stay;
${floorShader}
uniform bool past;
flat varying vec4 parameters;
flat varying vec4 edge;
flat varying vec4 place;
varying vec3 dye;
varying vec2 st;
varying float height;
varying vec3 seen;
void main(){
  parameters=data;
  dye=sqrt(instanceColor);
  st=uv;
  height=1.;
#ifdef FLOOR
  const bool lies=true;
#else
  const bool lies=false;
#endif
  float size=length(instanceMatrix[0].xyz);
  place=vec4(instanceMatrix[3].xz,instanceMatrix[0].xz/(size*size));
  // Allow for the slope between two corners of the grid.
  vec2 span=vec2(1.);
  // A lane or a strip is long and thin. Don't ask about the court beside it.
  if(data.x==12. && cut.z<0.){
    if(cut.z==${CUT.lane}.) span.y=(cut.y+.12)/size;
    else if(cut.z==${CUT.strip}.) span.y=(max(cut.x,cut.y)+.12)/size;
    else if(cut.z==${CUT.stroke}.) span.y=(cut.y+cut.w+.12)/size;
  }
  vec4 p=instanceMatrix*vec4(position.xy*(lies ? span+.35/size : span),position.z,1.);
  if(lies){
    p.y=${SURFACE_HEIGHT}+floorAt(p.xz);
  }else{
    // Feather the intersection of a camera-facing plume with the ground.
    height=p.y-floorAt(p.xz);
  }
  seen=p.xyz;
  stay=life;
  edge=cut;
  gl_Position=projectionMatrix*modelViewMatrix*p;
  // Only the mark under a player's own feet carries on past the rim.
  if(past && data.x!=17.) gl_Position=vec4(2.,2.,2.,1.);
}`
const fragment = `
uniform sampler2D flow;
uniform sampler2D seal;
uniform float clock;
flat varying vec4 parameters;
flat varying vec4 edge;
flat varying vec4 place;
flat varying vec2 stay;
uniform bool past;
varying vec3 dye;
varying vec2 st;
varying float height;
varying vec3 seen;
${contourShader}
${fireShader}
${screenInkShader}
${settleShader}
const vec3 PAPER=vec3(1.,.99,.89);
// One program draws every kind of mark, and a pixel should pay only for its own.
// A branch that measures how a value changes between pixels can't be skipped, and
// a plain texture2D does that too. So measure up front and read from a set level.
float level;
vec4 ripple(vec2 at,float size){ return textureLod(flow,at,level+log2(size)); }
float segment(vec2 at,float half_){ return length(vec2(max(0.,abs(at.x)-half_),at.y)); }
// Marks on the floor and sprites in the air share this drawing, but each
// compiles only its own half.
#ifdef FLOOR
const bool lies=true, stands=false;
#else
const bool lies=false, stands=true;
#endif
void main(){
  vec2 p=st*2.-1.;
  float mode=parameters.x;
  // The same point in metres from the middle, along the court and along the mark.
  vec2 offset=vec2(0.), at=vec2(0.);
  vec3 world=seen;
  if(lies){
    // Most marks are round. Drop the corners before doing any work on them.
    float size=1./length(place.zw);
    if(mode!=17. && edge.z!=${CUT.strip}. && misses(seen,place.xy,size+.05)) discard;
    // Sight along the stone itself, so the mark bends with every slab.
    world=settle(seen,.02);
    if(paved(world.xz)==past) discard;
    offset=world.xz-place.xy;
    p=vec2(dot(offset,place.zw),dot(offset,vec2(place.w,-place.z)));
    if(max(abs(p.x),abs(p.y))>1.) discard;
    at=p*size;
  }
  // How far a warning is drawn, what is left of it, and how close it is to
  // landing. One that ran its course flashes as it goes, one that was called
  // off only crumbles.
  bool warns=lies && mode>10.5 && mode<12.5;
  float drawn=clamp(stay.x,0.,1.), going=max(0.,stay.y);
  float late=warns ? smoothstep(.8,.97,parameters.y)*step(parameters.y,.9995) : 0.;
  float landed=stay.y>=0. && parameters.y>.85 ? 1.-smoothstep(0.,.45,going) : 0.;
  float loud=smoothstep(.55,.85,parameters.z);
  if(lies && mode!=17.){
    // Fold every ground mark into the outline of its spell. The seal turns
    // with the caster, so it keeps one outline wherever it is drawn.
    p*=${REACH.max.toFixed(2)};
    if(edge.z>=0.) p/=mode==2. ? contour(edge,atan(p.x,p.y)) : contour(edge,atan(offset.x,offset.y));
  }
  float r=length(p);
  float change=fwidth(r);
  float reads=max(length(dFdx(p)),length(dFdy(p)));
  level=log2(256.*reads+1e-6);
  // Straight attacks are cut by their distance to the edge, in metres.
  bool cuts=warns && mode>11.5 && edge.z< -1.5;
  float d=0., run=0., front=2.;
  if(cuts){
    if(edge.z< -6.5) d=length(at);
    else if(edge.z< -5.5){
      // A brushed cross, thick in the middle.
      vec2 q=abs(vec2(at.x+at.y,at.x-at.y))*.70711;
      vec2 taper=edge.x*.15*(1.-.72*smoothstep(0.,edge.x,q));
      d=min(max(q.y-taper.x,q.x-edge.x),max(q.x-taper.y,q.y-edge.x));
    }else if(edge.z< -4.5) d=segment(at,edge.x)-edge.y;
    else if(edge.z> -2.5){
      d=segment(at,edge.x)-edge.y;
      run=at.x+abs(at.y);
      front=abs(at.x)/(edge.x+edge.y);
    }else if(edge.z> -3.5){
      // Everything ahead but the last few degrees at either side.
      run=length(at);
      d=max(run-edge.x,abs(at.y)*edge.y-at.x*edge.w);
      front=run/edge.x;
    }else{
      float u=clamp((at.x+edge.w)/(2.*edge.w),0.,1.);
      d=max(abs(at.x)-edge.w,abs(at.y)-mix(edge.x,edge.y,u));
      run=at.x+.6*abs(at.y)-clock*1.1;
    }
  }
  float slope=fwidth(d);
  vec2 grid=lies ? inkGrid(world.xz*.62) : vec2(0.);
  vec2 gridChange=fwidth(grid);
  // Flames only work out their heat below. They are printed after it.
  bool burns=false;
  float heat=0.;
  vec2 cell=vec2(0.);
  float age=parameters.y;
  float fade=parameters.z;
  float seed=parameters.w;
  float time=clock*.65+seed;
  vec3 c=dye;
  float alpha=1.,light=0.;
  if(lies && mode==17.){
    // Key both sides of the seat color against white paving and bright
    // spells. Keep a minimum stroke weight at couch zoom.
    float reach=parameters.y;
    r*=1.+reach;
    p*=1.+reach;
    p.y+=reach;
    float pixel=clamp(change*(1.+parameters.y),.006,.044);
    float aa=.58*pixel;
    float band=abs(r-.43)-max(.017,pixel*.78);
    float arrow=max(-p.y-.89+1.22*abs(p.x),p.y+.74-.64*abs(p.x));
    float line=min(band,arrow*.72);
    c=mix(dye,KEY,smoothstep(-aa,aa,line));
    alpha=1.-smoothstep(-aa,aa,line-max(.019,pixel*.95));
  }else if(stands && mode>15.5){
    // Fold into one of six arms, then add paired side branches.
    float angle=mod(atan(p.y,p.x)+.523599,1.047198)-.523599;
    vec2 arm=r*vec2(cos(angle),abs(sin(angle)));
    float fork=abs(arm.y-.87*(arm.x-.43));
    float twig=abs(arm.y-.87*(arm.x-.66));
    float line=min(arm.y,min(fork+max(0.,arm.y-.21),twig+max(0.,arm.y-.14)));
    float aa=max(.024,change*.56);
    alpha=(1.-smoothstep(.024,.04+aa,line))*(1.-smoothstep(.78,1.,r));
    c=vec3(.82,.97,1.);
    light=alpha*.15+.11*exp(-r*r*4.);
  }else if(stands && mode<.5){
    // Light diffraction and a short white core.
    float f=exp(-5.*r*r);
    // A four-point glint inside the soft falloff reads like the HUD sparks.
    vec2 ray=abs(p);
    float star=1.-smoothstep(.21,.27,ray.x+ray.y+10.*ray.x*ray.y);
    light=f*.39+.92*exp(-25.*r*r)+star*.62;
    c+=vec3(exp(-18.*r*r));
    alpha=f*.36+star*.34;
  }else if(stands && mode<1.5){
    vec2 axis=abs(p);
    float f=exp(-p.x*p.x*3.5-axis.y*18.);
    float spike=exp(-axis.x*135.-axis.y*4.);
    c+=vec3(f+.4*spike);
    light=(2.65*f+spike)*(1.-smoothstep(.78,1.,r));
    alpha=.35*f;
  }else if(lies && mode<2.5){
    float a=atan(p.y,p.x);
    float rotation=clock*1.65;
    mat2 t=mat2(cos(rotation),sin(rotation),-sin(rotation),cos(rotation));
    float lines=textureLod(seal,clamp(.5+.5*mix(p,t*p,step(.74,r)),0.,1.),log2(384.*reads+1e-6)).a;
    float rim=exp(-abs(r-.924)*22.);
    float pulse=.5+.5*sin(a*6.+clock*5.);
    c+=vec3(lines*.28);
    float trim=1.-smoothstep(.004,.014,abs(r-.95));
    c=mix(c,vec3(.08,.045,.15),trim*.87);
    alpha=lines+rim*.33+trim*.51;
    light=lines*(.19+.32*pulse)+rim*.31;
  }else if(stands && mode>8.5 && mode<9.5){
    // A broad foot feeds thinner tongues, curling as buoyancy takes over.
    float u=st.y;
    vec2 wind=vec2(seed,-clock*.91);
    vec4 gas=ripple(p*vec2(.71,.39)+wind,.71);
    float curl=(gas.r-.5)*(.32+u)+.12*sin(clock*4.+seed+u*5.)*u;
    float tongue=ripple(vec2(p.x+curl,u)*vec2(1.26,.75)+wind*1.38,1.26).r;
    float width=abs(p.x+curl);
    float wisps=ripple(p*vec2(2.1,1.02)+wind*1.82+gas.ba*.11,2.1).r;
    heat=.93-width*1.07-u*.89+(tongue-.5)*1.19+(gas.r-.5)*.61+(wisps-.5)*.73;
    float base=smoothstep(.02,.17,u)*(1.-smoothstep(.59,.99,u));
    heat=(heat+.12)*base*(1.-smoothstep(.78,.98,abs(p.x)))-.4*(1.-fade);
    cell=p*vec2(3.1,5.)+seed;
    burns=true;
  }else if(warns && mode>11.5 && edge.z< -6.5){
    // Clean paper where a note will land, and a ring that closes on the rim.
    float aa=max(.012,slope*.7);
    float rim=1.-smoothstep(-aa,aa,abs(d-edge.x*.945)-edge.x*.055);
    float inner=edge.y>.1 ? 1.-smoothstep(-aa,aa,abs(d-edge.y*.945)-edge.y*.055) : 0.;
    rim=max(rim,inner);
    float body=1.-smoothstep(-aa,aa,d-edge.x);
    c=mix(PAPER,dye,rim);
    alpha=max(rim,.74*body);
  }else if(warns && mode>11.5 && edge.z< -5.5){
    // The cross lies over a dark key.
    float aa=max(.012,slope*.7);
    c=mix(mix(dye,vec3(1.),.8*(1.-smoothstep(-aa,aa,d+edge.x*.093))),KEY,smoothstep(-aa,aa,d));
    alpha=1.-smoothstep(-aa,aa,d-.05);
  }else if(warns && mode>11.5 && edge.z< -4.5){
    // A plain stroke of the pen, with a paper edge if it asks for one.
    float aa=max(.01,slope*.7);
    float ink=1.-smoothstep(-aa,aa,d);
    c=mix(PAPER,dye,ink);
    alpha=edge.w>0. ? 1.-smoothstep(-aa,aa,d-edge.w) : ink;
  }else if(warns && mode>11.5 && edge.z< -1.5){
    // Attacks with straight sides: a round-ended lane, a sweep in front of a
    // body and the strip a stream will cover. Measured in metres, so the edge
    // matches the rule that decides who is hit. A wash fills from the start
    // of the blow and reaches the edge as it lands.
    float quiet=edge.z> -3.5 ? 1. : .62;
    float aa=max(.02,slope*.7);
    // The line lands thick and settles, and swells again before the blow.
    float nib=.045+.1*(1.-drawn)*(1.-drawn)+.05*late;
    float edgeInk=1.-smoothstep(nib,nib+.01+aa,abs(d+nib-.015));
    float stripe=smoothstep(.29,.34,fract(run*.85-age*1.5));
    float swept=age-front;
    float call=loud*(1.-smoothstep(.03,.1,abs(d+.8*(1.-drawn))))*step(drawn,.99);
    float wash=smoothstep(0.,.07,swept);
    // A pale lip leads the wash, so the time left reads at a glance.
    float lip=(1.-smoothstep(.0,.05,abs(swept)))*step(.02,age)*step(age,.98);
    c=mix(mix(dye,KEY,.23*stripe),dye,edgeInk);
    c=mix(c,PAPER,max(.8*lip*(1.-edgeInk),max(call,max(.6*late*edgeInk,landed))));
    float inside=1.-smoothstep(0.,aa,d);
    alpha=inside*max(max(quiet*(.22+.14*stripe)+.32*wash,.75*lip)*drawn*(1.-smoothstep(0.,.4,going)*(1.-landed)),call)+.8*edgeInk;
    light=.15*edgeInk;
    // A key line outside keeps the edge clear on pale stone and rubble.
    float key=(1.-smoothstep(.0,aa,abs(d-.05)-.03))*(1.-edgeInk);
    c=mix(c,KEY,key);
    alpha=max(alpha,.7*key);
  }else if(warns && mode>11.5){
    // A brush loaded with the spell's color inside a key line. A screen
    // of dots fills in behind a front that sweeps out to the edge and
    // reaches it precisely on detonation.
    float inside=1.-smoothstep(.81,.865,r);
    float aa=clamp(change*.8,.002,.05);
    // Weigh the brush in meters, whatever the size of the spell.
    float span=max(.01,length(offset));
    float nib=clamp(r/span,.05,1.);
    vec2 turning=offset/span;
    // Only the rim is brushed. The middle of a large ring is a flat wash.
    bool brushed=r>.855-nib*.7;
    float load=brushed ? textureLod(flow,turning*.21+seed*.37,0.).r : 0.;
    float width=nib*(.028+.14*smoothstep(.3,.72,load)+loud*(.02+.09*(1.-drawn)*(1.-drawn)+.05*late));
    float stroke=smoothstep(-aa,aa,width-abs(r-.855+width));
    float dry=smoothstep(.36,.47,(brushed ? textureLod(flow,vec2(load*1.7,(r-.855)/nib*.9),1.).r : 0.)+width/nib*.9);
    float key=smoothstep(-aa,aa,width+nib*.045-abs(r-.855+width));
    // Circular boss stamps carry an optional safe centre in the cut.
    float hole=edge.z<0.?edge.w*.855:0.;
    float wave=mix(hole,.845,age);
    float swept=smoothstep(-aa,aa,wave-r);
    float sweep=smoothstep(-aa,aa,nib*(.02+.035*age)-abs(r-wave));
    float dots=screenInk(grid,gridChange,swept*(.35+.65*r));
    float paint=stroke*(.45+.55*dry);
    c=mix(KEY,mix(dye,vec3(1.),.75*sweep),max(max(paint,sweep),dots*inside));
    // Fill what an enemy is about to hit, deeper where the front has passed.
    float fill=mix(.07,.2+.24*swept,loud)*drawn*(1.-smoothstep(0.,.4,going)*(1.-landed));
    float called=loud*(1.-smoothstep(.0,.016+aa,abs(r-.855-.13*(1.-drawn))))*step(drawn,.99);
    c=mix(c,dye,loud*inside*(1.-max(max(key,sweep),dots)));
    c=mix(c,PAPER,max(called,max(.6*late*paint,landed*inside)));
    alpha=max(max(key,sweep),max(max(dots*.62*drawn,fill)*inside,called));
    light=.34*paint+.42*sweep;
    if(hole>0.){
      float rim=1.-smoothstep(.012,.012+aa,abs(r-hole));
      alpha=max(rim,alpha*smoothstep(hole-aa,hole+aa,r));
      c=mix(c,dye,rim);
      light=light*step(hole,r)+.3*rim;
    }
    if(edge.z<0. && r>=hole && r<.855){
      c=mix(c,dye,.56);
      alpha=max(alpha,.23+.08*age);
    }
    float border=1.-smoothstep(.9,1.,r);
    light*=border;
    alpha*=border;
  }else{
    vec2 drift=vec2(seed,-time*.55);
    vec2 bend=vec2(ripple(p*.73+drift,.73).r,ripple(p*.7-drift.yx,.7).r)-.5;
    vec2 q=p*.55+drift+bend*.32;
    float n=ripple(q,.55).r;
    float detail=ripple(q*3.2+time*.17,1.76).r;
    float f=n*.66+detail*.34;
    float radius=r+(f-.5)*.64;
    if(stands && mode<3.5){
      // A flame front cools plate by plate, then breaks into a key line.
      float wisps=ripple(p*vec2(2.,1.1)+drift*1.8+bend*.48,2.).r;
      float turbulence=(f-.5)*1.98+(wisps-.5)*.57;
      heat=clamp((.91-r)*1.31+turbulence-age*1.39,0.,1.);
      heat=heat*(1.-smoothstep(.72,.98,r))-.5*(1.-fade);
      cell=p*5.+seed;
      burns=true;
    }else if(stands && mode<4.5){
      // Billowing, backlit dust.
      float upstream=ripple(q+vec2(-.052,.071),.55).r;
      float scatter=smoothstep(.1,.82,.4+n-upstream+.25*p.y-.16*p.x);
      c=dye*(.31+1.13*scatter)+vec3(1.,.53,.24)*max(0.,1.-age*3.)*(1.-r);
      alpha=(1.-exp(-3.1*max(.0,.77-radius)))*smoothstep(.18,.65,f);
    }else if(lies && mode<5.5){
      // White water: bubbles in soft rafts, thickest where it lands and torn
      // open at the rim. It is lit, but gives no light of its own.
      vec2 raft=p*.21+vec2(seed*.37,-time*.12);
      float lace=ripple(raft,.21).r*.55+ripple(raft*2.9+.3,.61).r*.45;
      float body=1.-smoothstep(.35,.95,radius);
      float froth=smoothstep(.68-.34*body,.92-.3*body,lace);
      c=mix(dye*.62,vec3(.86,.95,.98),.35+.65*froth);
      alpha=(1.-smoothstep(.62,.95,radius))*(.22+.72*froth);
    }else if(lies && mode<6.5){
      float edge=abs(r+(f-.5)*.23-.83);
      float wave=exp(-edge*39.)+.33*exp(-abs(edge-.056)*57.)*smoothstep(.3,.64,n);
      c+=vec3(wave*.45);
      float stroke=exp(-abs(edge-.035)*85.);
      c=mix(c,vec3(.075,.045,.13),.76*stroke);
      alpha=wave*.93+stroke*.45;
      light=wave+.29*exp(-edge*11.);
    }else if(lies && mode<7.5){
      float veins=ripple(p*.42+bend*.046+seed,.42).g;
      float m=pow(veins,6.)*(.3+f);
      alpha=(1.-smoothstep(.15,.96,radius));
      c=mix(vec3(.095,.054,.085),dye*1.22,m);
      light=alpha*m*(1.1-age);
      alpha*=.5+.5*m;
    }else if(lies && mode>9.5){
      // Transient fields remain legible above the pigment beneath them.
      // The edge marks the gameplay radius, including over deformed tiles.
      float theta=atan(p.y,p.x);
      if(mode<11.5){
        float ring=abs(r-.855);
        float rim=exp(-ring*83.);
        float inside=1.-smoothstep(.81,.865,r);
        float veins=ripple(p*.44+bend*.24+time*.032,.44).g;
        float stem=theta*6.+r*3.6+bend.x*.82-time*.42;
        float branches=pow(1.-abs(sin(stem)),4.)*smoothstep(.08,.6,r);
        branches+=.53*pow(veins,4.)*smoothstep(.27,.63,n);
        float charge=pow(max(.0,sin(r*13.-clock*3.6+f*1.1)),4.);
        c=mix(dye*.83,vec3(.80,1.,.85),rim*.85+branches*.65);
        alpha=inside*(.14+.18*branches+.22*charge)+rim*.97;
        light=alpha*(.23+.85*rim);
        float key=exp(-abs(r-.895)*70.);
        c=mix(c,KEY,key);
        alpha=max(alpha,key*.8);
        light*=1.-key;
      }else if(mode>14.5){
        // Veins bifurcate along a curved radial stem as the roots spread.
        float branch=theta*7.+r*2.2+1.1*bend.x+seed;
        float stem=abs(sin(branch));
        float fork=abs(sin(branch+abs(sin(r*13.))*.67));
        float sap=exp(-stem*11.)+.55*exp(-fork*17.);
        float leaf=pow(max(0.,1.-abs(fork-.14)),12.)*smoothstep(.44,.67,f);
        float reach=smoothstep(.03,.3,r)*(1.-smoothstep(.45,.96,radius));
        c=mix(vec3(.035,.094,.033),dye,clamp(sap+leaf+.19,0.,1.));
        alpha=reach*(.34+sap*.53+.3*leaf);
        light=reach*(.41*sap+.4*leaf);
      }else if(mode>13.5){
        // Six primary ice fractures with fine, angled side growth.
        float spine=abs(sin(theta*3.+seed+(detail-.5)*.14))*r;
        float shards=abs(sin((r-spine*.55)*39.+n*2.));
        float ice=exp(-spine*34.)+.71*exp(-shards*9.-spine*6.);
        float facets=ripple(p*.49+seed,.49).g;
        float edge=1.-smoothstep(.55,.97,r+(f-.5)*.31);
        c=mix(dye*.47,vec3(.88,.98,1.),clamp(.24+ice+.56*facets,0.,1.));
        alpha=edge*(.37+.31*facets+.34*ice);
        light=edge*(.51*ice+.22*pow(facets,5.));
      }else{
        // Conductive blast, fracturing outward along narrow radial seams.
        float veins=ripple(p*.44+bend*.24+time*.032,.44).g;
        float caustic=pow(veins,3.);
        float a=theta+(n-.5)*.42+(detail-.5)*.19;
        float vein=abs(fract(a*2.864789+.5)-.5);
        float fork=abs(fract(a*2.864789+.5+.38*sin(r*11.+seed))-.5);
        float k=exp(-vein*45.)+.39*exp(-vein*11.)+.48*exp(-fork*61.)*smoothstep(.25,.51,r);
        float shock=1.-smoothstep(.56,.99,r+(detail-.5)*.63);
        c=mix(dye,vec3(1.),min(1.,k*.74));
        alpha=shock*min(1.,k+.48*caustic);
        light=shock*k*(1.-age*.95);
      }
    }else{
      // An inward spiral with a dark eye.
      float theta=atan(p.y,p.x)+radius*5.+time*4.;
      float whirl=ripple(vec2(cos(theta),sin(theta))*r+seed,sqrt(1.+25.*r*r)).r;
      float spiral=smoothstep(.28,.7,whirl)*smoothstep(.08,.43,r);
      float stream=pow(.5+.5*sin(theta*3.+whirl*4.),4.)*spiral;
      float eye=exp(-abs(r-.205+.047*bend.x)*44.);
      c=mix(vec3(.018,.008,.045),dye,spiral);
      c+=vec3(.55,.44,.71)*(stream+eye);
      alpha=1.-smoothstep(.42,.98,radius);
      light=alpha*(spiral*.42+stream+.72*eye);
    }
    float border=mode==3. ? 1. : 1.-smoothstep(.9,1.,r);
    light*=border;
    alpha*=border;
  }
  if(stands){
    float hotter=mode>8.5 ? 1.22 : 1.;
    float heatChange=fwidth(heat);
    float dots=halftone(cell);
    if(burns){
      c=plates(heat*hotter,dots,heatChange*hotter);
      alpha=plateEdge(heat,heatChange);
      fade=smoothstep(0.,.3,fade);
    }
  }
  if(warns){
    // The pen runs round the edge as a warning is drawn. It goes in flakes.
    if(drawn<1.) fade*=smoothstep(0.,.25,drawn*1.3-.3*abs(atan(offset.x,offset.y))/3.14159);
    if(stay.y>=0.){
      float grain=textureLod(flow,world.xz*.31+seed*.07,0.).r;
      fade*=(1.-smoothstep(grain-.12,grain+.03,going*1.15-.1))*(1.-smoothstep(.75,1.,going));
    }
  }else if(stay.y>=0.) fade*=1.-going;
  vec3 rgb=c*(alpha+light);
  if(stands && mode<1.5){
    // Keep a white pin at the source. Compress the surrounding halo
    // before it blends over the paving, even on overlapping casts.
    float peak=max(rgb.r,max(rgb.g,rgb.b));
    rgb/=1.+.62*max(0.,peak-.38);
    alpha=max(alpha,min(.82,peak*.48));
  }
  gl_FragColor=vec4(rgb,min(1.,alpha))*fade*(stands ? smoothstep(-.02,mode<1.5?.20:.36,height) : 1.);
}`
const plane = new T.PlaneGeometry(2, 2)
const m = new T.Matrix4(),
  q = new T.Quaternion(),
  position = new T.Vector3(),
  scale = new T.Vector3(),
  color = new T.Color()
const linearColors = new Map<string, T.Color>(),
  srgbColors = new Map<string, T.Color>()
function linearColor(c: string) {
  let v = linearColors.get(c)
  if (!v) linearColors.set(c, (v = new T.Color(c)))
  return v
}
function srgbColor(c: string) {
  let v = srgbColors.get(c)
  if (!v) srgbColors.set(c, (v = new T.Color(c).convertLinearToSRGB()))
  return v
}
const up = new T.Vector3(0, 1, 0),
  east = new T.Vector3(1, 0, 0),
  flat = new T.Quaternion().setFromAxisAngle(east, -Math.PI * 0.5)
const twist = new T.Quaternion(),
  forward = new T.Vector3(0, 0, 1)
const modes = [
  'glow',
  'flash',
  'glyph',
  'flame',
  'smoke',
  'foam',
  'wave',
  'crack',
  'spiral',
  'ember',
  'surface',
  'sanctuary',
  'danger',
  'seams',
  'rime',
  'roots',
  'snow',
  'locator',
] as const
type Mode = (typeof modes)[number]
const DANGER = modes.indexOf('danger')
type Mark =
  | 'glyph'
  | 'foam'
  | 'wave'
  | 'crack'
  | 'spiral'
  | 'sanctuary'
  | 'danger'
  | 'seams'
  | 'rime'
  | 'roots'
const capacity = 960
export class Magic {
  private attrs = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
    T.DynamicDrawUsage,
  )
  readonly fields = new GroundFields()
  readonly lighting = new SpellLights()
  readonly mirror = new WaterMirror()
  readonly backdrop = new Backdrop()
  private uniforms: {
    elevation: { value: T.Texture | null }
    flow: { value: T.DataTexture }
    seal: { value: T.CanvasTexture }
    clock: { value: number }
  }
  private still = new T.InstancedBufferAttribute(new Float32Array(capacity * 2).fill(-1), 2)
  private ground: T.InstancedMesh
  private mesh: T.InstancedMesh
  // Under the spells, and on top of all of them.
  private marks: FloorMarks
  private notes: FloorMarks
  private camera = new T.Quaternion()
  private ribbons: Ribbons
  readonly breakers: Breakers
  readonly surfaces: SpellSurfaces
  readonly emitters: readonly T.Object3D[]
  private stone: T.InstancedMesh
  constructor(root: T.Group) {
    const flow = (noise ??= flowTexture())
    const seal = (sigil ??= glyphs())
    this.uniforms = {
      elevation: { value: null as T.Texture | null },
      flow: { value: flow },
      seal: { value: seal },
      clock: { value: 0 },
      ...floorPages,
    }
    const surfaceUniforms = {
      ...this.mirror.uniforms,
      ...this.lighting.uniforms,
      ...this.fields.waves.uniforms,
      ...this.backdrop.uniforms,
      ...waterLight,
      footprints: { value: this.fields.texture },
      garden: { value: this.fields.garden },
      elevation: this.uniforms.elevation,
      flow: this.uniforms.flow,
      clock: this.uniforms.clock,
      ...floorPages,
      glazed,
    }
    this.ground = new T.InstancedMesh(
      new T.PlaneGeometry(2, 2, 4, 4),
      new T.ShaderMaterial({
        vertexShader: surfaceVertex,
        fragmentShader: surfaceFragment,
        uniforms: surfaceUniforms,
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        ...onPaving,
      }),
      64,
    )
    this.ground.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.ground.renderOrder = 6
    this.ground.frustumCulled = false
    this.ground.visible = false
    this.ground.onBeforeRender = this.backdrop.before
    const shader = { vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms }
    const decalMaterial = new T.ShaderMaterial({
      ...shader,
      uniforms: { ...this.uniforms, past: { value: false } },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
    })
    this.mesh = new T.InstancedMesh(plane.clone(), decalMaterial, capacity)
    this.marks = new FloorMarks(shader, 244, 7, true)
    this.notes = new FloorMarks(shader, 96, 13)
    this.ribbons = new Ribbons({ ...this.uniforms, ...this.backdrop.uniforms, ...waterLight }, this.backdrop)
    this.breakers = new Breakers(this.uniforms, this.backdrop)
    this.surfaces = new SpellSurfaces(root, flow, this.backdrop)
    this.stone = new T.InstancedMesh(
      new T.IcosahedronGeometry(1, 3),
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `varying vec3 local;
      void main(){
        local=position;
        vec3 rock=position*(1.+.1*sin(position.y*8.+position.x*6.)*cos(position.z*11.));
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(rock,1.);
      }`,
        fragmentShader: `uniform sampler2D flow;
      varying vec3 local;
      ${fireShader}
      void main(){
        vec3 d=pow(abs(normalize(local)),vec3(5.));
        vec3 f=(d.x*texture2D(flow,local.yz*.23).rgb+d.y*texture2D(flow,local.xz*.23).rgb+d.z*texture2D(flow,local.xy*.23).rgb)/(d.x+d.y+d.z);
        // Plates of crust split by molten seams, lit hotter underneath.
        float under=.5-.5*dot(normalize(local),normalize(vec3(.31,.76,.57)));
        float melt=smoothstep(.3,.95,f.g)*.75+.5*(f.r-.5)+.34*under;
        gl_FragColor=vec4(plates(melt,halftone(local.xy*4.+local.z*2.)),1.);
      }`,
      }),
      32,
    )
    this.mesh.geometry.setAttribute('data', this.attrs)
    // Billboards share the decal material but never read an outline.
    this.mesh.geometry.setAttribute('cut', this.attrs)
    this.mesh.geometry.setAttribute('life', this.still)
    this.mesh.setColorAt(0, color)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
    this.stone.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.renderOrder = 10
    this.mesh.frustumCulled = this.stone.frustumCulled = false
    root.add(
      this.ground,
      this.mesh,
      ...this.marks.meshes,
      ...this.notes.meshes,
      this.ribbons.mesh,
      this.stone,
      this.breakers.mesh,
    )
    const { fronts, clouds } = this.surfaces
    // Warnings and seat marks stay flat ink. Everything else here gives light.
    this.emitters = [
      this.ground,
      this.mesh,
      this.ribbons.mesh,
      this.stone,
      fronts.mesh,
      clouds.mesh,
      this.breakers.mesh,
    ]
    for (const mesh of this.emitters) mesh.layers.enable(GLOWING)
    this.reset()
  }
  reset() {
    this.marks.reset()
    this.notes.reset()
    this.empty()
  }
  private empty() {
    this.ground.count = this.mesh.count = this.stone.count = 0
    this.ground.visible = this.mesh.visible = this.stone.visible = false
    this.ribbons.reset()
    this.breakers.reset()
  }
  begin(t: number, camera: T.Camera, elevation: T.Texture) {
    this.uniforms.elevation.value = elevation
    this.surfaces.begin(elevation)
    this.empty()
    this.marks.begin(t)
    this.notes.begin(t)
    this.uniforms.clock.value = t
    this.camera.copy(camera.quaternion)
    this.ribbons.eye.copy(camera.position)
  }
  rock(x: number, y: number, z: number, size: number, t: number) {
    if (this.stone.count >= 32) return
    q.setFromAxisAngle(up, t * 2).multiply(twist.setFromAxisAngle(east, t * 3))
    m.compose(position.set(x, y, z), q, scale.setScalar(size))
    this.stone.setMatrixAt(this.stone.count++, m)
  }
  // Whose warnings come next. See FloorMarks.
  cue(owner?: string, leash?: number) {
    this.marks.cue(owner, leash)
    this.notes.cue(owner, leash)
  }
  // Draw on the ground inside the outline of a spell. The rim of a warning
  // lies exactly on the footprint and other marks fade out around it.
  mark(
    mode: Mark,
    shape: Footprint,
    size: number,
    tint: string,
    opacity = 1,
    age = 0,
    seed = 0,
    rotation = 0,
  ) {
    const rim = mode === 'danger' || mode === 'sanctuary' ? 0.855 : 1
    const { x, z, r, spell, turn = 0 } = shape
    const still = mode === 'glyph'
    this.marks.put(
      modes.indexOf(mode),
      x,
      z,
      (r * size * REACH.max) / rim,
      linearColor(tint),
      opacity,
      age,
      seed,
      rotation,
      still ? 0 : x,
      still ? 0 : z,
      FAMILIES.indexOf(family(spell)),
      still ? 0 : turn,
    )
  }
  private cut(
    marks: FloorMarks,
    shape: Shape,
    x: number,
    z: number,
    size: number,
    tint: string,
    opacity: number,
    age: number,
    rotation: number,
    a = 0,
    b = 0,
    d = 0,
  ) {
    marks.put(DANGER, x, z, size + 0.12, linearColor(tint), opacity, age, 0, rotation, a, b, shape, d)
  }
  lane(ax: number, az: number, bx: number, bz: number, width: number, tint: string, age: number) {
    const half = Math.hypot(bx - ax, bz - az) * 0.5
    const turn = Math.atan2(az - bz, bx - ax)
    this.cut(
      this.marks,
      CUT.lane,
      (ax + bx) / 2,
      (az + bz) / 2,
      half + width,
      tint,
      1,
      age,
      turn,
      half,
      width,
    )
  }
  // Everything in reach ahead of a body, but for `spare` radians at each side.
  fan(
    x: number,
    z: number,
    r: number,
    dx: number,
    dz: number,
    half: number,
    tint: string,
    opacity: number,
    age: number,
  ) {
    const turn = Math.atan2(-dz, dx)
    this.cut(this.marks, CUT.fan, x, z, r, tint, opacity, age, turn, r, Math.cos(half), Math.sin(half))
  }
  // A strip that widens from `near` to `far` metres ahead.
  runway(
    x: number,
    z: number,
    dx: number,
    dz: number,
    near: number,
    far: number,
    w0: number,
    w1: number,
    tint: string,
    opacity: number,
  ) {
    const mid = (near + far) / 2,
      half = (far - near) / 2
    const size = Math.max(half, w0, w1)
    const turn = Math.atan2(-dz, dx)
    this.cut(this.marks, CUT.strip, x + dx * mid, z + dz * mid, size, tint, opacity, 0, turn, w0, w1, half)
  }
  // A plain line drawn on the stone. With `paper` it is ruled over every spell.
  stroke(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    width: number,
    tint: string,
    opacity = 1,
    paper = 0,
  ) {
    const half = Math.hypot(bx - ax, bz - az) / 2,
      w = width / 2
    const turn = Math.atan2(az - bz, bx - ax)
    const x = (ax + bx) / 2,
      z = (az + bz) / 2
    const marks = paper ? this.notes : this.marks
    this.cut(marks, CUT.stroke, x, z, half + w + paper, tint, opacity, 0, turn, half, w, paper)
  }
  cross(x: number, z: number, size: number, tint: string, opacity: number) {
    this.cut(this.notes, CUT.cross, x, z, size, tint, opacity, 0, 0, size)
  }
  target(x: number, z: number, r: number, inner: number, tint: string) {
    this.cut(this.notes, CUT.target, x, z, r, tint, 1, 0, 0, r, inner)
  }
  circle(x: number, z: number, inner: number, outer: number, tint: string, opacity: number, age: number) {
    const size = (outer * REACH.max) / 0.855
    this.marks.put(DANGER, x, z, size, linearColor(tint), opacity, age, 0, 0, x, z, CUT.ring, inner / outer)
  }
  stamp(
    mode: Mode,
    x: number,
    y: number,
    z: number,
    size: number,
    tint: string,
    opacity = 1,
    age = 0,
    seed = 0,
    rotation = 0,
  ) {
    if ((mode === 'glow' || mode === 'flash') && opacity < 0.004) return
    if (mode === 'surface') {
      const i = this.ground.count
      if (i >= 64 || opacity <= 0 || size < 0.01) return
      const orient = rotation ? q.setFromAxisAngle(up, rotation).multiply(flat) : flat
      m.compose(position.set(x, y, z), orient, scale.set(size, size, 1))
      this.ground.setMatrixAt(i, m)
      this.ground.count++
      return
    }
    const layer = modes.indexOf(mode)
    if (layer === 2 || (layer >= 5 && layer <= 8) || (layer > 9 && mode !== 'snow')) {
      this.marks.put(layer, x, z, size, linearColor(tint), opacity, age, seed, rotation)
      return
    }
    const batch = this.mesh,
      attr = this.attrs
    const i = batch.count
    if (i >= attr.count || opacity <= 0 || size < 0.01) return
    q.copy(this.camera)
    if (rotation) q.multiply(twist.setFromAxisAngle(forward, rotation))
    m.compose(
      position.set(x, y, z),
      q,
      scale.set(mode === 'ember' ? size * 0.62 : size, mode === 'flash' ? size * 0.18 : size, 1),
    )
    batch.setMatrixAt(i, m)
    batch.setColorAt(i, linearColor(tint))
    attr.setXYZW(i, layer, age, opacity, seed % 431)
    batch.count++
  }
  strip(path: T.Vector3[], width: number, c: string, amount = 1, taper: Taper = true, style: Brush = 'arc') {
    this.ribbons.strip(path, width, c, amount, taper, style)
  }
  end() {
    const g = this.ground.count
    this.ground.visible = g > 0
    if (g) {
      this.ground.instanceMatrix.clearUpdateRanges()
      this.ground.instanceMatrix.addUpdateRange(0, g * 16)
      this.ground.instanceMatrix.needsUpdate = true
    }
    const n = this.mesh.count
    this.mesh.visible = n > 0
    if (n) {
      this.attrs.clearUpdateRanges()
      this.attrs.addUpdateRange(0, n * 4)
      this.mesh.instanceMatrix.clearUpdateRanges()
      this.mesh.instanceMatrix.addUpdateRange(0, n * 16)
      this.mesh.instanceColor!.clearUpdateRanges()
      this.mesh.instanceColor!.addUpdateRange(0, n * 3)
      this.attrs.needsUpdate =
        this.mesh.instanceMatrix.needsUpdate =
        this.mesh.instanceColor!.needsUpdate =
          true
    }
    this.marks.end()
    this.notes.end()
    const s = this.stone.count
    this.stone.visible = s > 0
    if (s) {
      this.stone.instanceMatrix.clearUpdateRanges()
      this.stone.instanceMatrix.addUpdateRange(0, s * 16)
      this.stone.instanceMatrix.needsUpdate = true
    }
    this.ribbons.end()
    this.breakers.end()
    this.surfaces.end()
  }
}

const brushes = { arc: 0, fire: 1, wave: 2, beam: 3, leaf: 4, discharge: 5 }
type Brush = keyof typeof brushes
type Taper = boolean | 'jet' | 'beam' | 'slash'
// A strip shares its two vertices at every joint. Preserve the pen width
// around bends even when a strand travels almost directly into the camera.
class Ribbons {
  eye = new T.Vector3()
  private geometry = new T.BufferGeometry()
  private count = 0
  private indexCount = 0
  private data = new T.InterleavedBuffer(new Float32Array(24576 * 10), 10).setUsage(T.DynamicDrawUsage)
  private indices = new T.BufferAttribute(new Uint16Array(24576 * 3), 1).setUsage(T.DynamicDrawUsage)
  mesh: T.Mesh
  constructor(uniforms: Record<string, T.IUniform>, backdrop: Backdrop) {
    this.mesh = new T.Mesh(
      this.geometry,
      new T.ShaderMaterial({
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        uniforms,
        vertexShader: /* glsl */ `
      attribute vec4 shade; attribute float brush;
      varying vec4 col; varying vec2 coord; varying float style; varying vec3 world;
      void main(){
        world=position;
        col=shade;
        coord=uv;
        style=brush;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
        fragmentShader: /* glsl */ `
      uniform sampler2D flow;
      uniform float clock;
      varying vec4 col;varying vec2 coord;varying float style;varying vec3 world;
      ${fireShader}
      ${waterShader}
      void main(){
        float d=coord.y;
        float edge=abs(d);
        if(style>4.5){
          // A white-hot channel, ionized violet sheath and soft scatter.
          // Keep a subpixel filament visible as the camera pulls away.
          float pixel=clamp(fwidth(d)*.52,.014,.46);
          float wire=1.-smoothstep(.03,.048+pixel,edge);
          float sheath=exp(-edge*12.);
          float scatter=exp(-edge*4.)*(1.-smoothstep(.72,1.,edge));
          vec3 arc=mix(vec3(.14,.064,.42),col.rgb,.24)*scatter;
          arc+=mix(col.rgb,vec3(.54,.46,1.),.38)*sheath*1.1+vec3(1.48,1.52,1.67)*wire;
          float coverage=min(1.,scatter*1.35+sheath);
          gl_FragColor=vec4(arc,coverage)*col.a;
          return;
        }
        float glow=pow(max(0.,1.-edge),3.);
        float core=exp(-edge*22.);
        float halo=exp(-edge*4.5);
        vec3 c=col.rgb*(glow+.46*core+.38*halo)+vec3(core*1.26);
        float alpha=glow;
        if(style>.5){
          vec2 st=coord*vec2(2.6,.33)-vec2(clock*1.32,.26*clock);
          vec4 a=texture2D(flow,st);
          vec4 b=texture2D(flow,st*vec2(1.6,2.2)+a.r*.45);
          float turb=.78*(a.r-.5)+.43*(b.r-.5);
          float ridge=abs(d+turb*.75);
          float filament=exp(-ridge*6.);
          float mask=1.-smoothstep(.64,.97,edge);
          if(style<1.5){
            float lick=.29*(texture2D(flow,st*vec2(.88,4.)+turb).g-.46);
            float heat=clamp(.74-ridge+1.15*turb+.29*core+lick,0.,1.);
            // Burn away at the edges instead of turning transparent.
            heat=heat*mask-(.38+.22*b.g)*(1.-col.a);
            float cover=plateEdge(heat);
            vec3 flame=plates(heat,halftone(vec2(coord.x*9.,d*2.)));
            gl_FragColor=vec4(flame,1.)*cover*smoothstep(0.,.3,col.a);
            return;
          }else if(style<2.5){
            // A rope of water, rounded across its width and pulled along it.
            vec2 across=vec2(dFdx(d),dFdy(d));
            across*=inversesqrt(dot(across,across)+1e-9);
            vec2 run=coord*vec2(.5,.085)-vec2(clock*.9,.04*clock);
            a=texture2D(flow,run);
            b=texture2D(flow,run*vec2(2.1,1.7)+.02*a.r);
            float torn=.7+.3*a.r;
            float body=edge/torn;
            float cut=max(fwidth(body)*.8,.02);
            float cover=1.-smoothstep(1.-cut,1.,body);
            if(cover<=0.) discard;
            float round_=clamp(d/torn,-.96,.96);
            vec2 chop; vec3 unused;
            swell(vec2(coord.x*2.4-clock*5.,d*1.5),0.,clock*2.,chop,unused);
            chop*=2.2;
            vec3 n=normalize(vec3(across*round_*.9+chop,sqrt(1.-round_*round_)+.18))*mat3(viewMatrix);
            float white=smoothstep(.6,.86,b.r*.6+a.r*.4+.14*body)*.6;
            white=mix(white,1.,smoothstep(.75,1.,min(col.r,min(col.g,col.b)))*.5);
            float shine;
            vec4 water=airborne(n,normalize(cameraPosition-world),col.rgb,.6+1.05*sqrt(1.-round_*round_),white*.85,shine);
            gl_FragColor=vec4(water.rgb,1.)*water.a*cover*col.a*smoothstep(0.,.1,coord.x)*(1.-smoothstep(.0,.13,coord.x-.76-.2*b.r));
            return;
          }else if(style<3.5){
            float filament2=exp(-abs(d-turb*1.4)*17.);
            float plasma=glow*(.46+a.r*.7)+filament*.39+filament2*.44;
            float ray=exp(-edge*9.)*(.73+.35*a.g);
            c=col.rgb*plasma+vec3(.94,.79,1.12)*(ray+core+.08*plasma);
            alpha=clamp(plasma,0.,1.);
          }else{
            float blade=max(0.,1.-ridge);
            c=mix(vec3(.028,.18,.08),col.rgb,blade);
            float veins=abs(sin(coord.x*39.-ridge*6.));
            c+=vec3(.57,.8,.32)*(exp(-ridge*23.)+.31*exp(-veins*8.)*blade);
            c+=col.rgb*.39*exp(-abs(ridge-.52)*14.);
            alpha=smoothstep(.12,.28,blade)*mask;
            c*=alpha;
          }
        }
        // Outline the sides of broad strokes, leaving fine electrical arcs intact.
        float dx=fwidth(d);
        float accent=1.-smoothstep(.06,.18,dx);
        float ink=accent*smoothstep(.48,.8,edge)*(1.-smoothstep(.84,.99,edge));
        float highlight=accent*(1.-smoothstep(.018,.045,abs(d+.32)));
        c=mix(c,vec3(.045,.03,.09)*alpha,ink*.8);
        c+=vec3(.95,.95,.82)*highlight*alpha*.47;
        gl_FragColor=vec4(c,alpha)*col.a;
      }`,
      }),
    )
    this.geometry.setIndex(this.indices)
    this.geometry.setAttribute('position', new T.InterleavedBufferAttribute(this.data, 3, 0))
    this.geometry.setAttribute('uv', new T.InterleavedBufferAttribute(this.data, 2, 3))
    this.geometry.setAttribute('shade', new T.InterleavedBufferAttribute(this.data, 4, 5))
    this.geometry.setAttribute('brush', new T.InterleavedBufferAttribute(this.data, 1, 9))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 11
    this.mesh.onBeforeRender = backdrop.before
  }
  reset() {
    this.count = this.indexCount = 0
    this.mesh.visible = false
  }
  strip(path: T.Vector3[], width: number, c: string, amount: number, taper: Taper, style: Brush) {
    const n = path.length
    if (this.count + 2 * n > this.data.count || amount < 0.01 || width <= 0.001) return
    const col = srgbColor(c)
    const { eye } = this
    const brush = brushes[style]
    const v = this.data.array,
      tri = this.indices.array
    for (let i = 0; i < n; i++) {
      const p = path[i],
        from = path[i ? i - 1 : 0],
        to = path[i < n - 1 ? i + 1 : i],
        u = i / (n - 1)
      const tx = to.x - from.x,
        ty = to.y - from.y,
        tz = to.z - from.z
      const ex = eye.x - p.x,
        ey = eye.y - p.y,
        ez = eye.z - p.z
      let sx = ey * tz - ez * ty,
        sy = ez * tx - ex * tz,
        sz = ex * ty - ey * tx
      // The grip end of a cast must fit the fist, even seen side-on.
      // Let a jet fan out as it travels. A lance reaches full bore immediately.
      let radius = 1,
        alpha = amount
      if (taper === 'jet' || taper === 'beam') {
        const span = taper === 'jet' ? 0.55 : 0.1
        const mouth = Math.min(1, u / span)
        const tip = Math.min(1, (1 - u) / (taper === 'jet' ? 0.38 : span))
        radius = (0.05 + 0.95 * mouth * (1.5 - 0.5 * mouth)) * Math.sqrt(tip)
        alpha *= Math.min(1, u * 25, (1 - u) * 5)
      } else if (taper === 'slash') {
        // Close the cutting edge to a point and trail a thin crescent behind it.
        radius = Math.min(1, u * 6) * (1 - u)
        alpha *= 1 - u * u
      } else if (taper) {
        radius = 1 - u * 0.89
        alpha *= 1 - u * u
      }
      const reach = (width * radius) / (Math.sqrt(sx * sx + sy * sy + sz * sz) || 1)
      sx *= reach
      sy *= reach
      sz *= reach
      const t = this.count
      for (let b = -1; b <= 1; b += 2) {
        const k = this.count++ * 10
        v[k] = p.x + sx * b
        v[k + 1] = p.y + sy * b
        v[k + 2] = p.z + sz * b
        v[k + 3] = u
        v[k + 4] = b
        v[k + 5] = col.r
        v[k + 6] = col.g
        v[k + 7] = col.b
        v[k + 8] = alpha
        v[k + 9] = brush
      }
      if (i) {
        tri[this.indexCount++] = t - 2
        tri[this.indexCount++] = t - 1
        tri[this.indexCount++] = t
        tri[this.indexCount++] = t - 1
        tri[this.indexCount++] = t
        tri[this.indexCount++] = t + 1
      }
    }
  }
  end() {
    this.geometry.setDrawRange(0, this.indexCount)
    this.mesh.visible = this.count > 0
    if (!this.count) return
    this.data.clearUpdateRanges()
    this.data.addUpdateRange(0, this.count * 10)
    this.indices.clearUpdateRanges()
    this.indices.addUpdateRange(0, this.indexCount)
    this.indices.needsUpdate = this.data.needsUpdate = true
  }
}
