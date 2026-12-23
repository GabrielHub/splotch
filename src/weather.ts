import {
  DataTexture,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type IUniform,
} from 'three'
import type { Game } from './model.ts'
import { whereabouts } from './ascent.ts'
import { gusts, gustShader } from './gusts.ts'
import { mods } from './systems/cards.ts'
import { CLIMATES, gale } from './systems/climate.ts'

// Shaders know a climate by its number in this list. 0 is none.
export const FORECAST = [...new Set(Object.values(CLIMATES))]

// The stage's weather as the shaders read it: 0 for none, then one more than
// its index in FORECAST. The paving, the live water and the air share it, so
// a cold stage can't snow over wet pools.
export const weather: IUniform<number> = { value: 0 }
// How far the wind has carried the air since the page opened. It is added up
// rather than worked out from a clock, so a turn of the wind never jumps.
export const carried = { value: new Vector2() }
// 1 while water sets as ice, on a cold stage or wherever a card brings it.
export const glazed = { value: 0 }
export const isIcy = () => glazed.value > 0
export const FROST = '#9be9ff'
// Lets a shader ask for a climate by name, as in `if(IS_STORM)`.
const names = FORECAST.map((c, i) => `#define IS_${c.toUpperCase()} (abs(weather-${i + 1}.)<.5)`).join('\n')

const COUNT = 260
// Everything in the air wraps through this box around the camera's focus.
const BOX = new Vector3(44, 13, 38)

// Flat scraps of ink on the wind: drips, flakes, seeds, cinders and rain. All
// of it moves on the graphics card. None of it glows, because only magic does.
export class Air {
  private uniforms = {
    weather,
    carried,
    gusts,
    clock: { value: 0 },
    focus: { value: new Vector3() },
    box: { value: BOX },
  }
  readonly mesh = new InstancedMesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
      uniform float weather, clock;
      ${names}
      uniform vec3 focus, box;
      uniform vec2 carried;
      ${gustShader}
      varying vec2 at;
      varying float fade, pick;
      float hash(float n){ return fract(sin(n*12.9898)*43758.5453); }
      void main(){
        float id=float(gl_InstanceID);
        vec3 seed=vec3(hash(id+1.),hash(id+41.),hash(id+97.));
        pick=hash(id+7.);
        at=position.xy;
        vec3 drift=vec3(.2,-1.,.1)*9.;
        vec2 size=vec2(.044,.4);
        float sway=0., share=.5;
        if(IS_WIND){ drift=vec3(0.,-.25,0.); size=vec2(.05+.05*pick,.03+.03*pick); sway=.7; share=.34; }
        else if(IS_STORM){ drift=vec3(-5.5,-21.,2.); size=vec2(.044,.7); share=1.; }
        else if(IS_LEAN){ drift=vec3(.05,-.09,.04); size=vec2(.024+.022*pick); sway=.2; share=.3; }
        else if(IS_ECHO || IS_LANE){ drift=vec3(.07,-.05,.05); size=vec2(.028+.022*pick); sway=.16; share=IS_ECHO?.7:.2; }
        else if(IS_FLOAT){ drift=vec3(.12,.7+1.5*pick*pick,-.08); size=vec2(.035+.14*pick*pick*pick); sway=.3; share=.5; }
        else if(IS_DARK){ drift=vec3(.12,-.4-.3*pick,.08); size=vec2(.05+.05*pick); sway=.5; share=.35; }
        else if(IS_FURNACE){ drift=vec3(.5,1.5+pick,-.3); size=vec2(.13+.07*pick); sway=.45; share=.55; }
        else if(IS_OVERGROWTH){ drift=vec3(.7,-.34-.3*pick,.36); size=vec2(.05+.035*pick,.09+.05*pick); sway=.8; share=.42; }
        else if(IS_VIVID){ drift=vec3(.12,.5+.5*pick,.08); size=vec2(.05+.07*pick*pick); sway=.3; share=.34; }
        else if(IS_FREEZE){ drift=vec3(-1.3,-1.25-pick,.5); size=vec2(.075+.075*pick); sway=.5; share=1.; }
        vec3 p=seed*box+drift*clock;
        if(IS_WIND) p.xz+=carried*(3.4+1.6*pick);
        p.x+=sway*sin(clock*1.3+id);
        p.z+=sway*cos(clock*1.1+id*1.7);
        vec3 corner=focus-vec3(.5*box.x,.5,.5*box.z);
        p=corner+mod(p-corner,box);
        // A blast scatters what drifts and only nudges what falls hard.
        p+=blown(p.xz)*exp(-.1*p.y)*(IS_STORM || IS_FLOOD ? .3 : 1.);
        // Ease in and out at the walls of the box, so nothing pops.
        vec3 wall=min(p-corner,corner+box-p);
        fade=smoothstep(0.,2.,min(wall.x,wall.z))*smoothstep(0.,1.2,wall.y);
        if(hash(id+13.)>share || weather<.5) fade=0.;
        vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
        vec3 top=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        vec2 q=position.xy;
        if(!IS_FLOOD && !IS_STORM){
          float a=IS_FLOAT ? 0. : clock*(pick-.5)*3.+id;
          q=mat2(cos(a),sin(a),-sin(a),cos(a))*(q*size);
          p+=right*q.x+top*q.y;
        }else p+=right*q.x*size.x-normalize(drift)*q.y*size.y; // A streak pointing down would show its back.
        gl_Position=fade>0. ? projectionMatrix*viewMatrix*vec4(p,1.) : vec4(2.,2.,2.,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform float weather;
      ${names}
      varying vec2 at;
      varying float fade, pick;
      void main(){
        float r=length(at), alpha;
        vec3 c;
        if(IS_WIND){
          // Torn flakes of gold leaf, and down.
          float gold=step(.55,pick);
          c=mix(vec3(1.,.97,.93),vec3(.93,.68,.26),gold);
          alpha=.85*(1.-smoothstep(.7,.9,max(abs(at.x),abs(at.y)+.2*sin(at.x*5.+pick*9.))));
        }
        else if(IS_STORM){ c=vec3(.2,.24,.46); alpha=.8*(1.-abs(at.x))*(1.-at.y*at.y); }
        else if(IS_LEAN){ c=mix(vec3(.62,.5,.26),vec3(.96,.84,.5),step(.55,pick)); alpha=.75*(1.-smoothstep(.5,1.,r)); }
        else if(IS_ECHO || IS_LANE){ c=mix(vec3(.5,.5,.6),vec3(.93,.92,.96),step(.4,pick)); alpha=.7*(1.-smoothstep(.55,1.,r)); }
        else if(IS_FLOAT){
          // A bubble is a bright rim, a glint and almost nothing between.
          float rim=smoothstep(.62,.84,r)*(1.-smoothstep(.9,1.,r));
          float glint=1.-smoothstep(.12,.24,length(at-vec2(-.36,.4)));
          float under=(1.-smoothstep(.1,.2,abs(r-.62)))*smoothstep(.2,.8,dot(at,vec2(.6,-.7)));
          c=mix(vec3(.55,.86,.92),vec3(.97,1.,1.),max(glint,rim*.6));
          alpha=max(max(rim*.85,glint),max(under*.4,.1*(1.-step(1.,r))));
        }
        else if(IS_DARK){ c=vec3(.3,.29,.37); alpha=.6*(1.-smoothstep(.5,.9,r)); }
        else if(IS_FURNACE){
          // A hot heart in a soft glow, and a few dead flakes of soot.
          float dead=step(.78,pick);
          float heart=1.-smoothstep(.2,.42,r);
          c=mix(mix(vec3(1.,.38,.1),vec3(1.,.9,.55),heart),vec3(.2,.13,.16),dead);
          alpha=mix(max(heart,.5*pow(max(0.,1.-r),1.5)),.8*(1.-smoothstep(.4,.5,r)),dead);
        }else if(IS_OVERGROWTH){
          float d=length(vec2(at.x*(1.5+at.y*.7),at.y));
          c=mix(vec3(.66,.72,.4),vec3(.88,.86,.66),step(.6,pick));
          c*=1.-.45*(1.-smoothstep(.05,.14,abs(at.x)));
          alpha=.8*(1.-smoothstep(.82,.96,d));
        }else if(IS_VIVID){
          // Beads of paint, each with a window of light on it.
          float hue=fract(pick*7.);
          c=hue<.25?vec3(.42,.62,.72):hue<.5?vec3(.78,.5,.44):hue<.75?vec3(.82,.76,.48):vec3(.5,.68,.46);
          c*=1.-.45*smoothstep(.5,.92,r);
          c=mix(c,vec3(.98),1.-smoothstep(.16,.26,length(at-vec2(-.3,.36))));
          alpha=.8*(1.-smoothstep(.86,.98,r));
        }else if(IS_FREEZE){
          float a=mod(atan(at.y,at.x)+.5236,1.0472)-.5236;
          float arm=abs(r*sin(a));
          float flake=max(1.-smoothstep(.09,.17,arm),1.-smoothstep(.2,.3,r));
          c=mix(vec3(.42,.55,.74),vec3(.97,.99,1.),1.-smoothstep(.55,.8,r)*.8);
          alpha=.92*(1.-smoothstep(.85,.98,r))*mix(1.,flake,step(.45,pick));
        }else{ c=vec3(.18,.4,.6); alpha=.75*(1.-abs(at.x))*(1.-at.y*at.y); }
        gl_FragColor=vec4(c,alpha*fade);
      }`,
    }),
    COUNT,
  )

  private readonly wind = new Vector2()

  constructor() {
    const still = new Matrix4()
    for (let i = 0; i < COUNT; i++) this.mesh.setMatrixAt(i, still)
    this.mesh.frustumCulled = false
    // Under the warnings and the seat marks, which must stay clean.
    this.mesh.renderOrder = 5.5
  }

  update(dt: number, game: Game, focus: Vector3, high: boolean, calm: boolean) {
    // The air changes with the skyline, halfway up the ride.
    const place = whereabouts(game)
    const climate = place && CLIMATES[place]
    weather.value = climate ? FORECAST.indexOf(climate) + 1 : 0
    glazed.value = climate === 'freeze' || mods(game).ice ? 1 : 0
    this.mesh.visible = weather.value > 0
    this.mesh.count = high && !calm ? COUNT : COUNT >> 2
    this.uniforms.clock.value += dt * (calm ? 0.25 : 1)
    this.uniforms.focus.value.copy(focus)
    if (climate !== 'wind') return
    const { x, z } = gale(game)
    const k = 1 - Math.exp(-1.6 * dt)
    this.wind.x += (x - this.wind.x) * k
    this.wind.y += (z - this.wind.y) * k
    carried.value.addScaledVector(this.wind, dt * (calm ? 0.25 : 1))
  }
}

// Drops falling on each square metre of water in a second.
export const rainfall = () =>
  weather.value === FORECAST.indexOf('flood') + 1
    ? 0.5
    : weather.value === FORECAST.indexOf('storm') + 1
      ? 2.2
      : 0

// `grit` at the four corners of every cell, one in each channel, so that a
// patch of noise takes one read instead of four rolls of the dice.
const GRAIN = 512
function grains() {
  const fract = (v: number) => v - Math.floor(v)
  const rolls = new Uint8Array(GRAIN * GRAIN)
  for (let j = 0, i = 0; j < GRAIN; j++)
    for (let k = 0; k < GRAIN; k++, i++) {
      // The upper half of the sheet stands for the cells below zero.
      const x = fract((k < GRAIN / 2 ? k : k - GRAIN) * 0.1031)
      const y = fract((j < GRAIN / 2 ? j : j - GRAIN) * 0.1031)
      const mixed = x * (y + 33.33) + y * (x + 33.33) + x * (x + 33.33)
      rolls[i] = Math.round(255 * fract((x + y + 2 * mixed) * (x + mixed)))
    }
  const corners = new Uint8Array(rolls.length * 4)
  for (let j = 0, i = 0; j < GRAIN; j++) {
    const row = j * GRAIN,
      below = ((j + 1) % GRAIN) * GRAIN
    for (let k = 0; k < GRAIN; k++) {
      const next = (k + 1) % GRAIN
      corners[i++] = rolls[row + k]
      corners[i++] = rolls[row + next]
      corners[i++] = rolls[below + k]
      corners[i++] = rolls[below + next]
    }
  }
  const map = new DataTexture(corners, GRAIN, GRAIN)
  map.needsUpdate = true
  return map
}
// Drawn once. Every variant of a shader asks for it.
let grain: IUniform<DataTexture> | undefined
export const weatheredUniforms = () => ({ weather, grain: (grain ??= { value: grains() }) })

// What the weather does to bare paving. Quiet and grayed, because full color
// on the ground means live magic. `seam` is 0 at the joint between two slabs.
export const weatheredShader = /* glsl */ `
uniform float weather;
uniform sampler2D grain;
uniform vec2 carried;
${names}
float grit(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float patches(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  vec4 c=texelFetch(grain,ivec2(i)&${GRAIN - 1},0);
  return mix(mix(c.x,c.y,f.x),mix(c.z,c.w,f.x),f.y);
}
// Noise, and the one height each kind of weather needs the slope of. Call it
// outside any branch. See the note in printMaterial.ts.
struct Ground { float broad, fine, px, level; vec2 slope; };
Ground survey(vec2 p,float seam,float clock){
  Ground g=Ground(0.,0.,0.,0.,vec2(0.));
  if(weather<.5) return g;
  g.broad=patches(p*.31)*.7+patches(p*.93+7.)*.3;
  g.fine=patches(p*3.7)*.6+patches(p*9.1)*.4;
  vec2 change=fwidth(p);
  g.px=max(.004,change.x+change.y);
  if(IS_FLOOD || IS_STORM) g.level=g.broad+.1*(1.-smoothstep(0.,.16,seam))-(IS_FLOOD?.53:.6);
  if(IS_VIVID) g.level=g.broad+.035*sin(p.x*1.9+sin(p.y*1.3))-.6;
  if(IS_WIND){
    // It goes exactly as fast as the pools do.
    vec2 run=p-carried;
    vec2 blown=vec2(run.x*.22,run.y*.32+.4*sin(run.x*.3));
    vec2 curl=vec2(clock*.05,4.-clock*.04);
    g.level=patches(blown)*.6+patches(blown*2.3+curl)*.28+patches(blown*5.1+9.)*.12;
    g.level+=.16*(1.-smoothstep(0.,.3,seam))+.01;
  }
  if(IS_ECHO){
    vec2 cell=p/5.6, id=floor(cell), q=(fract(cell)-.5)*3.14159*2.;
    float n=1.+floor(grit(id)*2.), m=n+1.+floor(grit(id+5.)*2.);
    g.level=cos(n*q.x)*cos(m*q.y)-cos(m*q.x)*cos(n*q.y);
  }
  g.slope=vec2(dFdx(g.level),dFdy(g.level));
  if(IS_LEAN) g.px=max(length(change),.001);
  return g;
}
vec3 weathered(vec3 stone,vec2 p,float seam,float clock,Ground ground,inout float sheen){
  if(weather<.5) return stone;
  float broad=ground.broad, fine=ground.fine, px=ground.px, level=ground.level;
  if(IS_FLOOD || IS_STORM){
    // Standing water. It lies in the low places and in the joints, darkens the
    // stone around it and holds a picture of the sky.
    float damp=smoothstep(-.07,.0,level);
    float puddle=smoothstep(-.004,max(.02,px*.6),level);
    if(damp<=0.) return stone*(IS_FLOOD?.96:.9);
    vec2 cell=p*1.3, id=floor(cell);
    float beat=fract(clock*(IS_FLOOD?.55:1.25)+grit(id)*9.);
    vec2 drop=fract(cell)-.5+.5*(vec2(grit(id+3.),grit(id+5.))-.5);
    float from=length(drop), wave=from-.4*beat;
    vec2 tilt=drop/max(from,.01)*sin(wave*62.)*exp(-abs(wave)*17.)*(1.-beat)*.42;
    tilt+=.13*(vec2(patches(p*2.3+clock*.45),patches(p*2.3+vec2(9.,4.)-clock*.4))-.5);
    // The brim is rounded, so it catches the light all the way around.
    tilt+=.5*(1.-smoothstep(0.,.03,level))*vec2(ground.slope.x,-ground.slope.y)/px;
    vec3 eye=normalize(cameraPosition-vec3(p.x,0.,p.y));
    vec3 n=normalize(vec3(-tilt.x,1.,-tilt.y)), sky=reflect(-eye,n);
    vec2 up=sky.xz/(.3+max(0.,sky.y))*2.4;
    float cloud=smoothstep(.36,.68,patches(up)*.65+patches(up*2.7+3.)*.35);
    vec3 image=IS_FLOOD?mix(vec3(.33,.5,.66),vec3(.9,.94,.97),cloud):mix(vec3(.25,.27,.38),vec3(.8,.8,.92),cloud);
    float mirrored=.27+.73*pow(1.-clamp(dot(eye,n),0.,1.),3.);
    float glint=pow(max(0.,dot(sky,normalize(vec3(-.25,.8,-.56)))),260.);
    vec3 soaked=stone*(IS_FLOOD?vec3(.74,.78,.82):vec3(.66,.66,.73));
    vec3 wet=mix(soaked*.86,image,mirrored)+glint*.5;
    sheen=max(sheen,puddle*.5);
    return mix(mix(stone*(IS_FLOOD?.96:.9),soaked,damp),wet,puddle);
  }
  if(IS_FREEZE){
    // Rime grows in from the joints in needles, thicker where the air pools.
    float reach=.08+.46*smoothstep(.4,.8,broad);
    float needle=patches(vec2((p.x+p.y)*7.,(p.x-p.y)*2.1))*.55+fine*.45;
    float rime=smoothstep(-.07,.07,reach*(.42+needle)-seam);
    float edge=rime*(1.-rime)*4.;
    vec3 frost=mix(vec3(.69,.8,.9),vec3(.94,.97,1.),smoothstep(.3,.62,needle));
    // Where the floor has its color back, frost thins and takes that color, so
    // a colored band still reads as one shape across the slabs.
    float high=max(stone.r,max(stone.g,stone.b)), low=min(stone.r,min(stone.g,stone.b));
    float hue=smoothstep(.05,.2,(high-low)/max(.05,high));
    frost*=mix(vec3(1.),stone/max(.15,dot(stone,vec3(.3,.59,.11))),.75);
    rime*=1.-.7*hue;
    edge*=1.-.7*hue;
    sheen=max(sheen,.22*rime);
    return mix(mix(stone*vec3(.86,.92,1.),frost,rime*.68),vec3(.27,.36,.52),edge*.2);
  }
  if(IS_OVERGROWTH){
    // Moss keeps to the joints and spreads where it is damp.
    float reach=.02+.62*smoothstep(.5,.8,broad);
    float edge=reach*(.35+1.1*fine)-seam;
    if(edge<-.03) return stone;
    float moss=smoothstep(-.015,.02,edge);
    // Round tufts, lit from the same side as the stone.
    vec2 tuft=p*4.3+vec2(fine,broad)*1.4;
    vec2 at=fract(tuft)-.5+.4*(vec2(grit(floor(tuft)),grit(floor(tuft)+9.))-.5);
    float crown=1.-smoothstep(.2,.42,length(at));
    float lit=smoothstep(.0,.3,crown*.5-.7*(at.x+at.y));
    vec3 green=mix(vec3(.3,.35,.27),vec3(.55,.6,.44),lit);
    float rim=1.-smoothstep(.0,.03,abs(edge));
    return mix(mix(stone,green,moss*.8),vec3(.1,.12,.11),rim*.5*step(.06,reach));
  }
  if(IS_VIVID){
    // Spills of paint with a skin on them that never set. They have rounded
    // brims and folds of a second shade, and are nearly drained of color.
    if(level<-.05) return stone;
    float w=max(.012,px*.5);
    float spill=smoothstep(-w,w,level);
    float shadow=1.-smoothstep(0.,.05,-level);
    float brim=1.-smoothstep(0.,.045,level);
    vec2 q=p*.8+vec2(sin(p.y*1.1),cos(p.x*.9));
    float fold=sin(q.x*2.1+1.6*sin(q.y*1.7)+.4*sin(clock*.25));
    float which=patches(p*.12+20.);
    vec3 pot=mix(vec3(.62,.72,.74),vec3(.76,.68,.74),smoothstep(.42,.58,which));
    vec3 skin=mix(pot,pot*1.17,smoothstep(-.12,.12,fold));
    vec2 tilt=vec2(ground.slope.x,-ground.slope.y)/px;
    float lit=clamp(dot(normalize(vec3(-tilt*2.,1.)),normalize(vec3(-.45,.5,.75))),0.,1.);
    skin*=mix(1.,.72+.5*lit,brim);
    skin+=brim*.3*smoothstep(.86,.97,lit);
    sheen=max(sheen,spill*.4);
    return mix(stone*mix(1.,.74,shadow*.8),skin,spill*.9);
  }
  if(IS_LANE){
    // Long boards under wax. Broken streaks of light lie along them, and the
    // odd scuff shows which way things slide.
    float board=p.x*1.9, plank=floor(board), across=fract(board);
    float length_=p.y*.21+grit(vec2(plank,3.))*7.;
    float gap=min(min(across,1.-across)/1.9,min(fract(length_),1.-fract(length_))/.21);
    float grain=patches(vec2(p.x*17.,p.y*.9+plank*5.))*.6+patches(vec2(p.x*41.,p.y*2.1))*.4;
    vec3 wood=stone*mix(vec3(.8,.76,.71),vec3(.99,.95,.9),grit(vec2(plank,floor(length_))));
    wood*=.9+.16*grain;
    float gloss=smoothstep(.5,.72,patches(vec2(p.x*.9+p.y*.12,p.y*.13+2.)));
    float scuff=smoothstep(.74,.8,patches(vec2(p.x*6.,p.y*.35+9.)))*step(.5,broad);
    sheen=max(sheen,.28+.4*gloss);
    wood=mix(wood,vec3(1.,.98,.94),gloss*.3+scuff*.16);
    return mix(wood,vec3(.2,.16,.16),(1.-smoothstep(.012,.03+px*.6,gap))*.6);
  }
  if(IS_LEAN){
    // Dry as blotting paper. Faint feint lines run across every slab, and old
    // sums have soaked in and been rubbed out.
    float line=abs(fract(p.y/.62)-.5)*.62;
    float feint=1.-smoothstep(.012,.028+px,.31-line);
    float blot=smoothstep(.66,.76,broad+.1*(fine-.5));
    float dry=smoothstep(.3,.7,fine);
    vec3 leaf=mix(stone,stone*vec3(1.05,1.03,.95),.5*dry);
    leaf=mix(leaf,vec3(.46,.6,.66),feint*.34*smoothstep(.02,.12,seam));
    return mix(leaf,leaf*vec3(.8,.8,.87),blot*.4);
  }
  if(IS_FLOAT){
    // Sand has come in over the paving. It lies in ripples and fills the joints.
    // The net of light over it is the sun's. See stageLight.ts.
    float drifts=smoothstep(.44,.66,broad+.08*(1.-smoothstep(0.,.2,seam)));
    float comb=p.y*4.6+1.3*sin(p.x*.8+2.*broad)+.6*sin(p.x*2.1);
    float ripple=.5+.5*sin(comb);
    float crest=smoothstep(.62,.95,ripple)*(1.-smoothstep(.12,.5,px));
    vec3 sand=mix(vec3(.72,.7,.6),vec3(.93,.91,.8),crest*.7+.3*fine);
    // Where the floor has its color back, the sand takes some of it.
    float high=max(stone.r,max(stone.g,stone.b));
    sand*=mix(vec3(1.),stone/max(.1,high),.5);
    vec3 color=mix(stone*vec3(.8,.93,.95),sand*(.62+.38*high),drifts*.8);
    // Everything down here is seen through a few metres of blue.
    return color*vec3(.85,.96,.94);
  }
  if(IS_WIND){
    // White marble with a gold thread in it. Cloud blows across the floor and
    // lies thick in the joints, in the same flat tones as the banks outside.
    vec2 warp=vec2(patches(p*.5+3.),patches(p*.5+11.));
    float vein=abs(patches(p*.42+warp*2.1)-.5);
    float thread=(1.-smoothstep(.0,.012+px*.25,vein))*smoothstep(.45,.6,patches(p*.7+5.));
    vec3 marble=mix(vec3(dot(stone,vec3(.3,.59,.11))),stone,.8)*mix(1.06,.95,smoothstep(.02,.16,vein)*.6+fine*.3);
    marble=mix(marble,vec3(.86,.66,.33),thread*.7);
    float h=level;
    float w=max(.008,abs(ground.slope.x)+abs(ground.slope.y));
    if(h-.6<=-w) return marble;
    vec2 run=p-carried;
    vec2 blown=vec2(run.x*.22,run.y*.32+.4*sin(run.x*.3));
    vec2 curl=vec2(clock*.05,4.-clock*.04);
    float up=patches(blown+vec2(.12,-.07))*.6+patches((blown+vec2(.12,-.07))*2.3+curl)*.28+patches(blown*5.1+9.)*.12;
    float body=smoothstep(-w,w,h-.6);
    float lit=smoothstep(-.02,.02,h-up+.012);
    vec3 cloud=mix(vec3(.82,.75,.93),vec3(1.12,1.07,1.02),max(lit,smoothstep(.02,.1,h-.6)));
    float rim=1.-smoothstep(w,2.*w+.012,abs(h-.6));
    cloud=mix(cloud,vec3(.66,.55,.78),rim*.6);
    return mix(marble,cloud,body*.92);
  }
  if(IS_DARK){
    // Soot lies in drifts and in the joints. Feet have kept the middle of each
    // slab clean, with a few long scuffs.
    float drift=smoothstep(.42,.74,broad+.16*(fine-.5));
    float joint=1.-smoothstep(.03,.16+.2*fine,seam);
    float scuff=smoothstep(.76,.82,patches(vec2(p.x*1.1+p.y*.8,(p.y-p.x)*6.)));
    float soot=max(drift*.5,joint*.62)*(1.-.7*scuff);
    return mix(stone*vec3(1.,.97,.93),stone*vec3(.36,.34,.39),soot);
  }
  if(IS_ECHO){
    // Dust that a note once shook into lines, a figure to every few slabs.
    // It stays grayer than any warning and never closes into a ring of color.
    vec2 cell=p/5.6;
    float line=abs(level)/max(.35,length(ground.slope)/max(px,.0001));
    float dust=1.-smoothstep(.02+.05*fine,.07+.09*fine+px,line);
    // Each figure thins out before the next one starts, which has other lines.
    vec2 rim=.5-abs(fract(cell)-.5);
    dust*=smoothstep(.3,.52,broad)*smoothstep(.02,.15,min(rim.x,rim.y)+.05*(fine-.5));
    float settled=(1.-smoothstep(0.,.2,seam))*fine*.5;
    vec3 quiet=mix(stone,vec3(dot(stone,vec3(.3,.59,.11)))*vec3(.94,.95,1.03),.6)*.8;
    return mix(quiet,vec3(.86,.86,.9),max(dust*.85,settled*.5));
  }
  // Heat shows in the joints, and soot settles away from them.
  float pulse=.6+.4*sin(clock*1.1+broad*11.);
  float hot=smoothstep(.36,.58,broad);
  float joint=1.-smoothstep(.03+.09*hot,.05+.13*hot,seam);
  float heart=(1.-smoothstep(.02,.06+.07*hot,seam))*hot*pulse;
  float glow=(1.-smoothstep(.03,.34,seam))*hot*pulse;
  float soot=smoothstep(.46,.72,broad)*.36;
  vec3 color=stone*mix(vec3(1.),vec3(.52,.47,.47),soot)*vec3(1.,.98,.95);
  color+=vec3(.34,.1,.015)*glow;
  return mix(color,mix(vec3(.42,.08,.05),vec3(1.9,.95,.22),heart),joint*.9);
}
`
