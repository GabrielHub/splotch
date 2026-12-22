import * as T from 'three'
import type { Field } from './model'
import { outline, REACH } from './footprint.ts'
import { FIELD } from './sunlight.ts'
import { spellLightShader } from './spellLights.ts'
import { glintShader } from './waterMirror.ts'
import { isIcy } from './weather.ts'

// Rasterize live footprints independently of the permanent pigment. A maximum
// across hits keeps the shoreline and brightness continuous through a fan.
const size = 384
const tiles = 8
const unit = size / FIELD
const tileWidth = FIELD / tiles
const maxRipples = 8
// The mask encodes two texels outside the edge so the shader can antialias it.
const depthScale = 23
const shoreline = 2 * depthScale
export type Surface = 'stone' | 'water' | 'growth'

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
  readonly ripples = {
    wakes: { value: Array.from({ length: maxRipples }, () => new T.Vector4()) },
    wakeCount: { value: 0 },
  }

  constructor() {
    for (const map of [this.texture, this.garden]) {
      map.minFilter = map.magFilter = T.LinearFilter
      map.needsUpdate = true
    }
  }

  // Read the top visible layer at the sole, including the spreading edge and
  // final fade. Old pigment and clouds have no place in the contact mask.
  surfaceAt(x: number, z: number): Surface {
    const i = this.texel(x, z)
    if (i < 0 || this.alight(i)) return 'stone'
    if (
      (this.foliage[i] >= shoreline && this.foliage[i + 1] >= 64) ||
      (this.foliage[i + 2] >= shoreline && this.foliage[i + 3] >= 64)
    )
      return 'growth'
    return this.bytes[i] >= shoreline && this.bytes[i + 1] >= 64 && !isIcy() ? 'water' : 'stone'
  }

  burning(x: number, z: number) {
    const i = this.texel(x, z)
    return i >= 0 && this.alight(i)
  }

  private texel(x: number, z: number) {
    const col = Math.floor(x * unit + size / 2)
    const row = Math.floor(z * unit + size / 2)
    return col < 0 || col >= size || row < 0 || row >= size ? -1 : (row * size + col) * 4
  }

  private alight(i: number) {
    return this.bytes[i + 2] >= shoreline && this.bytes[i + 3] >= 64
  }

  // Keep the most recent boot prints in uniforms. Movement never requires
  // re-rasterizing a pool or uploading a displacement texture.
  disturb(x: number, z: number, strength: number) {
    const { wakes, wakeCount } = this.ripples
    const n = Math.min(maxRipples - 1, wakeCount.value)
    for (let i = n; i > 0; i--) wakes.value[i].copy(wakes.value[i - 1])
    wakes.value[0].set(x, z, 0, strength)
    wakeCount.value = n + 1
  }

  advanceRipples(dt: number) {
    const { wakes, wakeCount } = this.ripples
    let n = 0
    for (let i = 0; i < wakeCount.value; i++) {
      const wave = wakes.value[i]
      wave.z += dt / 0.62
      if (wave.z < 1 && this.surfaceAt(wave.x, wave.y) === 'water') wakes.value[n++].copy(wave)
    }
    wakeCount.value = n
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
        const inside = depth + 2
        const distance = inside * depthScale
        if (distance > data[i]) data[i] = distance > 255 ? 255 : distance
        const cover = inside >= 2 ? fade : fade * inside * 0.5
        if (cover > data[i + 1]) data[i + 1] = cover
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
uniform float weather;
varying vec3 world;
${screenInkShader}
${spellLightShader}
uniform int wakeCount;
uniform vec4 wakes[${maxRipples}];

// Reflect the source in the moving normal. Widen and dim the sharp lobe
// when a single pixel spans several slopes, to avoid sparkling at a distance.
vec3 spellReflection(vec3 sky,vec3 n){
  vec3 energy=vec3(0.);
  vec3 dx=dFdx(n),dy=dFdy(n);
  float rough=.009+min(.048,.46*(dot(dx,dx)+dot(dy,dy)));
  for(int i=0;i<LIGHTS;i++){
    if(sources[i].w<=.01) continue;
    vec3 ray=sources[i].xyz-world;
    float d2=dot(ray,ray);
    if(ray.y<=0. || d2>64.) continue;
    vec3 dir=ray*inversesqrt(max(d2,.0001));
    float miss=1.-clamp(dot(sky,dir),0.,1.);
    float lobe=rough/(rough+miss);
    float falloff=sources[i].w*(1.-smoothstep(16.,64.,d2))/(1.6+d2);
    energy+=radiance[i]*falloff*(.027*max(0.,dot(dir,n))+.012*lobe*lobe/rough+.12*exp(-miss*8.));
  }
  return energy/(1.+max(energy.r,max(energy.g,energy.b)));
}
${glintShader}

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
  float froth=0.;
  for(int i=0;i<${maxRipples};i++){
    if(i>=wakeCount) break;
    vec2 delta=p-wakes[i].xy;
    float age=wakes[i].z;
    float radius=length(delta);
    float wave=radius-(.12+age*(2.35-.48*age));
    if(abs(wave)>.47) continue;
    float swell=wakes[i].w*(1.-age)*(1.-age)*exp(-abs(wave)*7.);
    slope+=delta/max(radius,.001)*sin(wave*31.)*.61*swell;
    froth+=swell*(.24+.7*b.r)*exp(-abs(wave)*9.);
  }
  float shore=mask.x-.18+(a.r+b.r-1.)*.17;
  float swell=sin(shore*24.-clock*4.+a.r*4.);
  // Follow the merged shoreline. With the fixed camera yaw, screen up
  // points toward -Z. A flat interior contributes no extra tilt.
  vec2 inland=vec2(dFdx(mask.x),-dFdy(mask.x));
  vec2 tilt=slope+inland*inversesqrt(dot(inland,inland)+.00001)*.105*swell*exp(-abs(shore)*4.);
  vec3 n=normalize(vec3(tilt.x,1.,tilt.y));
  vec3 eye=normalize(cameraPosition-world);
  vec3 sky=reflect(-eye,n);
  float glint=max(0.,dot(sky,normalize(vec3(-.36,.73,-.58))));
  float sun=1.35*glintPeak(slope,glint,380.)+.27*pow(glint,39.);
  float fresnel=.02+.98*pow(1.-clamp(dot(eye,n),0.,1.),5.);
  float focus=pow(a.g*b.g,1.2)+(.08+.29*a.r)*pow(b.g,4.);
  float foam=exp(-abs(shore-.042)*15.)*(.16+b.g*.71+.16*swell)+froth;
  float lip=exp(-abs(shore)*49.);
  // The rippled normal bends both the view into the court and the reflected
  // silhouette above it. Light is absorbed more strongly at the deep center.
  float depth=smoothstep(-.08,.85,shore);
  vec2 bed=p+refract(-eye,n,.751).xz*(.18+.65*depth)+tilt*.16;
  float paper=pow(texture2D(paving,bed/float(${FIELD})+.5).r,2.2);
  vec3 transmission=exp(-vec3(4.6,1.32,.74)*(.25+depth));
  vec3 water=vec3(.014,.22,.39)+transmission*(.24+.57*paper+.45*focus);
  water+=vec3(.05,.41,.48)*focus*(.45+depth);
  vec4 clip=reflectedView*vec4(world,1.);
  vec2 uv=clip.xy/max(.001,clip.w)*.5+.5;
  vec2 reflectedUV=uv+clamp(tilt,-1.,1.)*vec2(.064,-.082);
  vec4 mirror=texture2D(reflection,reflectedUV);
  vec2 edges=min(reflectedUV,1.-reflectedUV);
  mirror.a*=smoothstep(0.,.014,min(edges.x,edges.y));
  float horizon=smoothstep(.25,.88,sky.y-.22*sky.x);
  vec3 skylight=mix(vec3(.035,.105,.21),vec3(.75,.95,1.),horizon);
  vec3 reflected=mix(skylight,sqrt(mirror.rgb),mirror.a);
  water=mix(water,reflected,clamp(.14+fresnel+.52*mirror.a+.22*(1.-horizon),0.,1.));
  water+=spellReflection(sky,n)*(1.-.68*water);
  water+=vec3(.92,.99,1.)*(sun+lip*(.13+.64*b.r));
  water=mix(water,vec3(.89,.99,1.),clamp(foam,0.,1.));
  float opacity=mask.y*smoothstep(-.075,.013,shore)*min(.99,.86+sun+foam+.08*depth);
  return printEdge(water,vec3(.84,1.,1.),mask,opacity,b.r);
}

// Water that set where it fell. Hard facets hold still under the light, white
// fractures run between them and the drawn tower shows faintly in the glaze.
vec4 ice(vec2 p,vec2 mask){
  vec4 broad=texture2D(flow,p*.071);
  vec4 cells=texture2D(flow,p*.112+broad.ba*.02);
  vec4 fine=texture2D(flow,p*.37);
  float edge=mask.x-.18+(cells.r-.5)*.13;
  float crack=smoothstep(.8,.93,cells.g)+.5*smoothstep(.86,.97,fine.g);
  float facet=step(.5,broad.r)*.4+step(.5,cells.r)*.35+step(.55,fine.r)*.25;
  vec3 n=normalize(vec3((cells.b-.5)*.24,1.,(cells.a-.5)*.24));
  vec3 eye=normalize(cameraPosition-world);
  vec3 sky=reflect(-eye,n);
  vec3 color=mix(vec3(.18,.6,.86),vec3(.66,.93,1.),facet);
  vec4 clip=reflectedView*vec4(world,1.);
  vec2 uv=clip.xy/max(.001,clip.w)*.5+.5+n.xz*.05;
  vec4 mirror=texture2D(reflection,uv);
  vec2 rim=min(uv,1.-uv);
  mirror.a*=smoothstep(0.,.014,min(rim.x,rim.y));
  color=mix(color,sqrt(mirror.rgb),.34*mirror.a);
  float shine=step(.965,dot(sky,normalize(vec3(-.36,.73,-.58))));
  color=mix(color,vec3(1.),clamp(crack*.85+.4*shine+.8*exp(-abs(edge)*21.),0.,1.));
  color+=spellReflection(sky,n)*(1.-.7*color);
  float opacity=mask.y*smoothstep(-.05,.02,edge)*.93;
  return printEdge(color,vec3(1.),mask,opacity,fine.r);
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
  if(mask.y>0.)wet=weather==2. ? ice(world.xz,mask.xy) : pool(world.xz,mask.xy);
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
