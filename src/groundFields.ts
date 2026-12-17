import * as T from 'three'
import type { Field } from './model'
import { outline, REACH } from './footprint.ts'
import { FIELD } from './pigment.ts'

// Rasterize live footprints independently of the permanent pigment. A maximum
// across hits keeps the shoreline and brightness continuous through a fan.
const size = 384
const tiles = 8
const unit = size / FIELD
const tileWidth = FIELD / tiles

type Rect = { left: number; right: number; top: number; bottom: number }

function emptyRect(): Rect {
  return { left: size, right: -1, top: size, bottom: -1 }
}

function clearRect(data: Uint8Array, rect: Rect) {
  if (rect.left > rect.right || rect.top > rect.bottom) return
  const start = rect.left * 4
  const end = (rect.right + 1) * 4
  for (let y = rect.top; y <= rect.bottom; y++) {
    const row = y * size * 4
    data.fill(0, row + start, row + end)
  }
}

function traceKey(p: Field) {
  return `${p.x},${p.z},${p.r},${p.spell},${p.turn}`
}

function opacity(p: Field, age: number) {
  if (p.kind === 'steam') return 0
  // Let the stain show through during the last beat of a long-lived pool.
  const fade = p.kind === 'water' || p.kind === 'fire' ? 0.75 : 0.32
  const raw = 255 * Math.min(1, Math.max(0, (p.life - age) / fade))
  if (raw <= 0) return 0
  return Math.min(255, Math.round(raw / 4) << 2)
}

// A splash runs out to its edge as it lands and draws back as it dries.
function shore(p: Field, age: number, fade: number) {
  const landed = Math.min(1, Math.max(0, (p.duration - p.life + age) / 0.26))
  return Math.round(100 * ((1 - landed) ** 3 + 0.14 * (1 - fade / 255))) / 100
}

// Distance in from the drawn edge at every texel under a field. The outline
// is traced once and then reused while the field spreads, burns and dries.
function trace(p: Field) {
  const cx = size / 2 + p.x * unit - 0.5,
    cz = size / 2 + p.z * unit - 0.5
  const radius = p.r * unit,
    extent = radius * REACH.max + 3
  const left = Math.max(0, Math.floor(cx - extent)),
    right = Math.min(size - 1, Math.ceil(cx + extent)),
    top = Math.max(0, Math.floor(cz - extent)),
    bottom = Math.min(size - 1, Math.ceil(cz + extent))
  const steps = 256,
    mask = steps - 1,
    turn = (2 * Math.PI) / steps,
    invTurn = 1 / turn,
    minD = radius * 0.5
  const edge = Float32Array.from({ length: steps }, (_, i) => radius * outline(p, i * turn))
  const width = Math.max(0, right - left + 1)
  const depth = new Float32Array(width * Math.max(0, bottom - top + 1))
  let i = 0
  for (let y = top; y <= bottom; y++) {
    const dz = y - cz,
      dz2 = dz * dz
    for (let x = left; x <= right; x++) {
      const dx = x - cx
      let angle = Math.atan2(dx, dz) * invTurn
      if (angle < 0) angle += steps
      const idx = angle | 0
      const from = edge[idx & mask],
        to = edge[(idx + 1) & mask]
      const reach = from + (to - from) * (angle - idx)
      const d = Math.sqrt(dx * dx + dz2)
      // Keep the keyline the same weight along the sides of a tongue.
      const slope = ((to - from) * invTurn) / (d > minD ? d : minD)
      depth[i++] = (reach - d) / Math.sqrt(1 + slope * slope)
    }
  }
  return { left, right, top, bottom, depth }
}

export class GroundFields {
  private traces = new Map<string, ReturnType<typeof trace>>()
  private bytes = new Uint8Array(size * size * 4)
  readonly texture = new T.DataTexture(this.bytes, size, size)
  private foliage = new Uint8Array(size * size * 4)
  readonly garden = new T.DataTexture(this.foliage, size, size)
  private occupiedMain = new Uint8Array(tiles * tiles)
  private occupiedGarden = new Uint8Array(tiles * tiles)
  private dirtyMain = emptyRect()
  private dirtyGarden = emptyRect()
  private previousMain = ''
  private previousGarden = ''

  constructor() {
    for (const map of [this.texture, this.garden]) {
      map.minFilter = map.magFilter = T.LinearFilter
      map.needsUpdate = true
    }
  }

  update(fields: readonly Field[], age: number, draw: (x: number, z: number, radius: number) => void) {
    // Most frames only the shader clock changes. Quantize the final fade to
    // the texture's precision, including between network snapshots.
    let mainKey = '',
      gardenKey = ''
    for (const p of fields) {
      const fade = opacity(p, age)
      if (fade <= 0) continue
      const entry = `${p.kind},${p.x},${p.z},${p.r},${p.spell},${p.turn},${fade},${shore(p, age, fade)};`
      if (p.kind === 'heal' || p.kind === 'growth') gardenKey += entry
      else mainKey += entry
    }
    const mainDirty = mainKey !== this.previousMain
    const gardenDirty = gardenKey !== this.previousGarden
    if (mainDirty) {
      this.previousMain = mainKey
      clearRect(this.bytes, this.dirtyMain)
      this.dirtyMain = emptyRect()
      this.occupiedMain.fill(0)
      for (const p of fields) {
        if (p.kind === 'heal' || p.kind === 'growth') continue
        const fade = opacity(p, age)
        if (fade > 0) this.paint(p, fade, shore(p, age, fade), this.bytes, this.occupiedMain, this.dirtyMain)
      }
      this.texture.needsUpdate = true
    }
    if (gardenDirty) {
      this.previousGarden = gardenKey
      clearRect(this.foliage, this.dirtyGarden)
      this.dirtyGarden = emptyRect()
      this.occupiedGarden.fill(0)
      for (const p of fields) {
        if (p.kind !== 'heal' && p.kind !== 'growth') continue
        const fade = opacity(p, age)
        if (fade > 0)
          this.paint(p, fade, shore(p, age, fade), this.foliage, this.occupiedGarden, this.dirtyGarden)
      }
      this.garden.needsUpdate = true
    }
    if ((mainDirty || gardenDirty) && this.traces.size > 2 * fields.length + 24) {
      const live = new Set<string>()
      for (const p of fields) if (p.kind !== 'steam') live.add(traceKey(p))
      for (const k of this.traces.keys()) if (!live.has(k)) this.traces.delete(k)
    }
    for (let i = 0; i < this.occupiedMain.length; i++) {
      if (this.occupiedMain[i] | this.occupiedGarden[i])
        draw(
          ((i % tiles) + 0.5) * tileWidth - FIELD / 2,
          (Math.floor(i / tiles) + 0.5) * tileWidth - FIELD / 2,
          tileWidth / 2,
        )
    }
  }

  private paint(p: Field, fade: number, recede: number, data: Uint8Array, occupied: Uint8Array, dirty: Rect) {
    const key = traceKey(p)
    let area = this.traces.get(key)
    if (!area) this.traces.set(key, (area = trace(p)))
    const { left, right, top, bottom } = area
    if (left > right || top > bottom) return
    if (left < dirty.left) dirty.left = left
    if (right > dirty.right) dirty.right = right
    if (top < dirty.top) dirty.top = top
    if (bottom > dirty.bottom) dirty.bottom = bottom
    const retreat = recede * p.r * unit
    const channel = p.kind === 'fire' || p.kind === 'heal' ? 2 : 0
    let texel = 0
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const depth = area.depth[texel++] - retreat
        if (depth <= -2) continue
        const i = (y * size + x) * 4 + channel
        // Each pair stores distance into the patch and remaining opacity.
        data[i] = Math.max(data[i], Math.min(255, (depth + 2) * 23))
        data[i + 1] = Math.max(data[i + 1], fade * Math.min(1, (depth + 2) * 0.5))
      }
    }
    for (let y = Math.floor((top * tiles) / size); y <= Math.floor((bottom * tiles) / size); y++)
      for (let x = Math.floor((left * tiles) / size); x <= Math.floor((right * tiles) / size); x++)
        occupied[y * tiles + x] = 1
  }
}

// Anchor the print to the paving like the arena material. Fade dots before
// they become smaller than a pixel as the multiplayer camera pulls back.
export const screenInkShader = /* glsl */ `
float screenInk(vec2 p,float shade){
  vec2 grid=mat2(.92,.39,-.39,.92)*p*6.4;
  float width=max(.025,.5*max(fwidth(grid.x),fwidth(grid.y)));
  float radius=.29*clamp(shade,0.,1.);
  float dotMask=1.-smoothstep(radius-width,radius+width,length(fract(grid)-.5));
  return dotMask*(1.-smoothstep(.12,.34,width))*smoothstep(.0,.12,radius);
}
`

export const fieldShader = /* glsl */ `
uniform sampler2D footprints, garden;
uniform sampler2D reflection, paving;
uniform mat4 reflectedView;
varying vec3 world;
${screenInkShader}

// A broken inner highlight and a single dark keyline surround the union.
// Both follow the same fade as the field, including during its final frames.
vec4 printEdge(vec3 surfaceColor,vec3 accent,vec2 mask,float opacity,float grain){
  float edge=mask.x-.18+.095*(grain-.5);
  float aa=clamp(fwidth(edge)*.55,.012,.06);
  float stroke=1.-smoothstep(.021-aa,.021+aa,abs(edge));
  float lip=(1.-smoothstep(.023-aa,.023+aa,abs(edge-.053)))*smoothstep(.29,.58,grain);
  vec3 color=mix(surfaceColor,accent,.88*lip);
  color=mix(color,vec3(.055,.034,.105),stroke);
  float coverage=max(opacity,sqrt(mask.y)*max(stroke*.93,lip*.84));
  return vec4(color,1.)*coverage;
}

// The two moving slope fields have different directions and wavelengths.
// Their reflections stay registered to the arena as the camera moves.
vec4 pool(vec2 p, vec2 mask){
  vec2 t=clock*vec2(.032,-.021);
  vec4 a=texture2D(flow,p*.091+t);
  vec4 b=texture2D(flow,p*.167-t.yx+a.ba*.025);
  vec2 slope=(a.ba-.5)*.57+(b.ba-.5)*.31;
  // Small secondary impacts send a pair of rings through the reflected light.
  vec2 cell=p*.61;
  vec2 jitter=texture2D(flow,(floor(cell)+.5)/32.).ba-.5;
  vec2 drop=fract(cell)-.5+jitter*.25;
  float age=fract(clock*.78+jitter.x*3.7);
  float radius=length(drop);
  float wave=radius-.34*age;
  slope+=drop/max(radius,.001)*sin(89.*wave)*exp(-abs(wave)*24.)*.23*sin(age*3.14159);
  float shore=mask.x-.18+(a.r+b.r-1.)*.17;
  float swell=sin(shore*24.-clock*4.+a.r*4.);
  slope.y+=.105*swell*exp(-abs(shore)*4.);
  vec3 n=normalize(vec3(slope.x,1.,slope.y));
  vec3 eye=normalize(cameraPosition-world);
  vec3 sky=reflect(-eye,n);
  float glint=max(0.,dot(sky,normalize(vec3(-.36,.73,-.58))));
  float sun=1.35*pow(glint,380.)+.27*pow(glint,39.);
  float fresnel=.02+.98*pow(1.-clamp(dot(eye,n),0.,1.),5.);
  float focus=pow(a.g*b.g,1.2)+.46*pow(b.g,4.);
  float foam=exp(-abs(shore-.042)*15.)*(.16+b.g*.71+.16*swell);
  float lip=exp(-abs(shore)*49.);
  // The rippled normal bends both the view into the court and the reflected
  // silhouette above it. Light is absorbed more strongly at the deep center.
  float depth=smoothstep(-.08,.85,shore);
  vec2 bed=p+refract(-eye,n,.751).xz*(.18+.65*depth)+slope*.16;
  float paper=texture2D(paving,bed/float(${FIELD})+.5).r;
  vec3 transmission=exp(-vec3(4.6,1.32,.74)*(.25+depth));
  vec3 water=vec3(.014,.22,.39)+transmission*(.24+.57*paper+.45*focus);
  water+=vec3(.05,.41,.48)*focus*(.45+depth);
  vec4 clip=reflectedView*vec4(world,1.);
  vec2 uv=clip.xy/max(.001,clip.w)*.5+.5;
  vec2 reflectedUV=uv+slope*vec2(.064,-.082);
  vec4 mirror=texture2D(reflection,reflectedUV);
  vec2 edges=min(reflectedUV,1.-reflectedUV);
  mirror.a*=smoothstep(0.,.014,min(edges.x,edges.y));
  float horizon=smoothstep(.25,.88,sky.y-.22*sky.x);
  vec3 skylight=mix(vec3(.035,.105,.21),vec3(.75,.95,1.),horizon);
  vec3 reflected=mix(skylight,sqrt(mirror.rgb),mirror.a);
  water=mix(water,reflected,clamp(.14+fresnel+.52*mirror.a+.22*(1.-horizon),0.,1.));
  water+=vec3(.92,.99,1.)*(sun+lip*(.13+.64*b.r));
  water=mix(water,vec3(.89,.99,1.),clamp(foam,0.,1.));
  float opacity=mask.y*smoothstep(-.075,.013,shore)*min(.99,.86+sun+foam+.08*depth);
  return printEdge(water,vec3(.84,1.,1.),mask,opacity,b.r);
}

// Cooling crust with flat, stepped melt showing through the cracks.
vec4 coals(vec2 p,vec2 mask){
  vec4 base=texture2D(flow,p*.126);
  vec4 grain=texture2D(flow,p*.33+base.ba*.068);
  vec4 grit=texture2D(flow,p*1.14+grain.ba*.08);
  float draft=texture2D(flow,p*.15+clock*vec2(.067,.036)).r;
  float shore=mask.x-.18+(base.r+grain.r-1.)*.19;
  float heat=base.r*.62+grain.r*.38+.34*(draft-.5);
  float fissure=pow(grain.g,2.)*smoothstep(.18,.61,heat)*grit.r;
  float melt=smoothstep(.3,.86,heat+.42*fissure+.2*(grit.r-.5));
  melt+=.3*exp(-abs(shore-.05)*9.)*(.39+draft);
  vec3 lava=plates(melt,halftone(p*6.4));
  lava=mix(lava,KEY,.5*screenInk(p,.9-melt*1.7));
  float opacity=mask.y*smoothstep(-.09,.09,shore)*.96;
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
