import * as T from 'three'
import type { Field } from './model'
import { FIELD } from './pigment.ts'

// Rasterize live footprints independently of the permanent pigment. A maximum
// across hits keeps the shoreline and brightness continuous through a fan.
const size = 384
const tiles = 8
const unit = size / FIELD
const tileWidth = FIELD / tiles

function opacity(p: Field, age: number) {
  if (p.kind === 'steam') return 0
  return Math.round(255 * Math.min(1, (p.life - age) * 3.1))
}

export class GroundFields {
  private bytes = new Uint8Array(size * size * 4)
  readonly texture = new T.DataTexture(this.bytes, size, size)
  private foliage = new Uint8Array(size * size * 4)
  readonly garden = new T.DataTexture(this.foliage, size, size)
  private occupied = new Uint8Array(tiles * tiles)
  private previous = ''

  constructor() {
    for (const map of [this.texture, this.garden]) {
      map.minFilter = map.magFilter = T.LinearFilter
      map.needsUpdate = true
    }
  }

  update(fields: Field[], age: number, draw: (x: number, z: number, radius: number) => void) {
    // Most frames only the shader clock changes. Quantize the final fade to
    // the texture's precision, including between network snapshots.
    let key = ''
    for (const p of fields) {
      const fade = opacity(p, age)
      if (fade > 0) key += `${p.kind},${p.x},${p.z},${p.r},${fade};`
    }
    if (key !== this.previous) {
      this.previous = key
      this.occupied.fill(0)
      this.bytes.fill(0)
      this.foliage.fill(0)
      for (const p of fields) {
        const fade = opacity(p, age)
        if (fade > 0) this.paint(p, fade)
      }
      this.texture.needsUpdate = this.garden.needsUpdate = true
    }
    for (let i = 0; i < this.occupied.length; i++) {
      if (this.occupied[i])
        draw(
          ((i % tiles) + 0.5) * tileWidth - FIELD / 2,
          (Math.floor(i / tiles) + 0.5) * tileWidth - FIELD / 2,
          tileWidth / 2,
        )
    }
  }

  private paint(p: Field, fade: number) {
    const cx = size / 2 + p.x * unit - 0.5,
      cz = size / 2 + p.z * unit - 0.5
    const radius = p.r * unit,
      extent = radius + 3
    const data = p.kind === 'heal' || p.kind === 'growth' ? this.foliage : this.bytes
    const channel = p.kind === 'fire' || p.kind === 'heal' ? 2 : 0
    const left = Math.max(0, Math.floor(cx - extent)),
      right = Math.min(size - 1, Math.ceil(cx + extent))
    const top = Math.max(0, Math.floor(cz - extent)),
      bottom = Math.min(size - 1, Math.ceil(cz + extent))
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const depth = radius - Math.sqrt((x - cx) ** 2 + (y - cz) ** 2)
        if (depth <= -2) continue
        const i = (y * size + x) * 4 + channel
        // Each pair stores distance into the patch and remaining opacity.
        data[i] = Math.max(data[i], Math.min(255, (depth + 2) * 23))
        data[i + 1] = Math.max(data[i + 1], fade * Math.min(1, (depth + 2) * 0.5))
      }
    }
    for (let y = Math.floor((top * tiles) / size); y <= Math.floor((bottom * tiles) / size); y++)
      for (let x = Math.floor((left * tiles) / size); x <= Math.floor((right * tiles) / size); x++)
        this.occupied[y * tiles + x] = 1
  }
}

export const fieldShader = /* glsl */ `
uniform sampler2D footprints, garden;
varying vec3 world;

// Anchor the print to the paving like the arena material. Fade dots before
// they become smaller than a pixel as the multiplayer camera pulls back.
float screenInk(vec2 p,float shade){
  vec2 grid=mat2(.92,.39,-.39,.92)*p*6.4;
  float width=max(.025,.5*max(fwidth(grid.x),fwidth(grid.y)));
  float radius=.29*clamp(shade,0.,1.);
  float dotMask=1.-smoothstep(radius-width,radius+width,length(fract(grid)-.5));
  return dotMask*(1.-smoothstep(.12,.34,width))*smoothstep(.0,.12,radius);
}

// A broken inner highlight and a single dark keyline surround the union.
// Both follow the same fade as the field, including during its final frames.
vec4 printEdge(vec3 surfaceColor,vec3 accent,vec2 mask,float opacity,float grain){
  float edge=mask.x-.18+.095*(grain-.5);
  float aa=clamp(fwidth(edge)*.55,.012,.06);
  float stroke=1.-smoothstep(.021-aa,.021+aa,abs(edge));
  float lip=(1.-smoothstep(.023-aa,.023+aa,abs(edge-.053)))*smoothstep(.29,.58,grain);
  vec3 color=mix(surfaceColor,accent,.88*lip);
  color=mix(color,vec3(.055,.034,.105),stroke);
  float coverage=max(opacity,mask.y*max(stroke*.93,lip*.84));
  return vec4(color,1.)*coverage;
}

// The two moving slope fields have different directions and wavelengths.
// Their reflections stay registered to the arena as the camera moves.
vec4 pool(vec2 p, vec2 mask){
  vec2 t=clock*vec2(.032,-.021);
  vec4 a=texture2D(flow,p*.091+t);
  vec4 b=texture2D(flow,p*.167-t.yx+a.ba*.025);
  vec2 slope=(a.ba-.5)*.82+(b.ba-.5)*.53;
  // Small secondary impacts send a pair of rings through the reflected light.
  vec2 cell=p*.61;
  vec2 jitter=texture2D(flow,(floor(cell)+.5)/32.).ba-.5;
  vec2 drop=fract(cell)-.5+jitter*.25;
  float age=fract(clock*.78+jitter.x*3.7);
  float radius=length(drop);
  float wave=radius-.34*age;
  slope+=drop/max(radius,.001)*sin(104.*wave)*exp(-abs(wave)*33.)*.37*sin(age*3.14159);
  float shore=mask.x-.18+(a.r+b.r-1.)*.17;
  float swell=sin(shore*24.-clock*4.+a.r*4.);
  slope.y+=.105*swell*exp(-abs(shore)*4.);
  vec3 n=normalize(vec3(slope.x,1.,slope.y));
  vec3 eye=normalize(cameraPosition-world);
  vec3 sky=reflect(-eye,n);
  float glint=max(0.,dot(sky,normalize(vec3(-.36,.73,-.58))));
  float sun=pow(glint,100.)+.24*pow(glint,13.);
  float fresnel=pow(1.-clamp(dot(eye,n),0.,1.),3.);
  float focus=pow(min(a.g,b.g),2.)+.32*pow(a.g,3.);
  float foam=exp(-abs(shore-.042)*18.)*(.35+b.g*.56+.29*swell);
  float lip=exp(-abs(shore)*49.);
  float facet=.52*shore+.35*a.r-.44*slope.y;
  float deep=.43*smoothstep(.1,.85,facet)+.57*smoothstep(.45,.57,facet);
  vec3 water=mix(vec3(.015,.69,.91),vec3(.045,.27,.66),deep);
  water*=1.-.32*screenInk(p,deep);
  water+=vec3(.06,.21,.21)*(a.r+focus);
  water=mix(water,vec3(.76,.91,1.),clamp(fresnel+foam,0.,1.));
  water+=vec3(.88,.98,1.)*(sun*.34+.31*smoothstep(.53,.62,sun)+lip*(.13+.64*b.r));
  float opacity=mask.y*smoothstep(-.075,.013,shore)*min(.82,.47+sun+foam+.16*mask.x);
  return printEdge(water,vec3(.84,1.,1.),mask,opacity,b.r);
}

vec4 coals(vec2 p,vec2 mask){
  vec4 base=texture2D(flow,p*.126);
  vec4 grain=texture2D(flow,p*.33+base.ba*.068);
  vec4 grit=texture2D(flow,p*1.14+grain.ba*.08);
  float draft=texture2D(flow,p*.15+clock*vec2(.067,.036)).r;
  float shore=mask.x-.18+(base.r+grain.r-1.)*.19;
  float heat=base.r*.62+grain.r*.38+.34*(draft-.5);
  float fissure=pow(grain.g,2.)*smoothstep(.35,.63,heat)*grit.r;
  float ember=smoothstep(.47,.82,heat+.32*fissure+.42*(grit.r-.5));
  vec3 ash=mix(vec3(.16,.055,.18),vec3(.62,.038,.19),smoothstep(.39,.47,heat));
  ash*=1.-.48*screenInk(p,1.-ember);
  vec3 lava=mix(ash,vec3(1.,.19,.045),.42*ember+.58*smoothstep(.33,.46,ember));
  lava+=vec3(.49,.41,.055)*(.7*smoothstep(.69,.83,ember)+fissure+.35*ember*grit.g);
  lava+=vec3(.88,.24,.035)*exp(-abs(shore-.01)*19.)*(.39+draft);
  float opacity=mask.y*smoothstep(-.09,.09,shore)*(.47+.17*ember+.14*exp(-abs(shore)*13.));
  return printEdge(lava,vec3(1.,.74,.12),mask,opacity,base.r);
}

vec4 grove(vec2 p,vec2 mask,float healing){
  vec4 soil=texture2D(flow,p*.085);
  vec4 moss=texture2D(flow,p*.43+soil.ba*.1);
  float edge=mask.x-.18+(moss.r-.5)*.19;
  float pulse=.5+.5*sin(soil.r*13.+clock*2.4+mask.x*3.);
  float vein=pow(soil.g,3.)*smoothstep(.28,.66,moss.r);
  float leaves=smoothstep(.22,.72,moss.r+.25*(soil.r-.5));
  vec3 shade=mix(vec3(.035,.19,.15),vec3(.012,.32,.29),healing);
  vec3 lit=mix(vec3(.39,.76,.08),vec3(.34,1.,.79),healing);
  float canopy=.67*leaves+.33*smoothstep(.4,.65,leaves);
  vec3 color=mix(shade,lit,canopy*(.57+.35*pulse));
  color*=1.-.4*screenInk(p,1.-canopy);
  color+=lit*(.19*vein+.79*exp(-abs(edge)*23.));
  color+=vec3(.62,.88,.52)*pow(moss.g,4.)*pulse*leaves*.43;
  float opacity=mask.y*smoothstep(-.08,.04,edge)*(.43+.21*leaves);
  return printEdge(color,mix(vec3(.86,1.,.21),vec3(.84,1.,.93),healing),mask,opacity,soil.r);
}

vec4 surface(){
  vec2 uv=world.xz/float(${FIELD})+.5;
  vec4 mask=texture2D(footprints,uv);
  vec4 plants=texture2D(garden,uv);
  if(mask.y+mask.w+plants.y+plants.w==0.)discard;
  vec4 wet=vec4(0.),hot=vec4(0.);
  if(mask.y>0.)wet=pool(world.xz,mask.xy);
  if(mask.w>0.)hot=coals(world.xz,mask.zw);
  vec4 result=wet;
  if(plants.y>0.){
    vec4 growth=grove(world.xz,plants.xy,0.);
    result=growth+result*(1.-growth.a);
  }
  if(plants.w>0.){
    vec4 heal=grove(world.xz,plants.zw,1.);
    result=heal+result*(1.-heal.a);
  }
  return hot+result*(1.-hot.a);
}
`
