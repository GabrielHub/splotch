import * as T from 'three'
import { clamp, Fn, fract, fwidth, length, max, smoothstep } from 'three/tsl'
import { SCREEN, type Shade } from './shade.ts'
import type { Field } from './model'
import { outline, REACH } from './footprint.ts'
import { closed, pageAt, type Pages } from './pages.ts'
import { strewn } from './floorPages.ts'
import { FIELD } from './sunlight.ts'
import { spellLightShader } from './spellLights.ts'
import { WaterWaves, waterShader } from './water.ts'
import { isIcy } from './weather.ts'

// Rasterize live footprints independently of the permanent pigment. A maximum
// across hits keeps the shoreline and brightness continuous through a fan.
const size = 384
const tiles = 8
const unit = size / FIELD
const tileWidth = FIELD / tiles
// The mask encodes two texels outside the edge so the shader can antialias it.
const depthScale = 23
const shoreline = 2 * depthScale
// Subtracting a moving offset leaves a crumb that would repaint every frame.
const near = (n: number) => Math.round(n * 1000) / 1000
const square = (n: number) => Math.min(tiles - 1, Math.max(0, Math.floor((n + FIELD / 2) / tileWidth)))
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

// A pool on the wind moves every frame. Redraw it only once it has gone far
// enough to see, about a third of a texel.
const STEP = 24
const snap = (v: number) => Math.round(v * STEP) / STEP

function traceKey(p: Field) {
  return `${snap(p.x)},${snap(p.z)},${p.r},${p.spell},${p.turn}`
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
  const cx = size / 2 + snap(p.x) * unit - 0.5,
    cz = size / 2 + snap(p.z) * unit - 0.5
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

type Skip<T extends unknown[]> = T extends [unknown, unknown, ...infer Rest] ? Rest : never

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
  private wet = false
  private previousMain = ''
  private previousGarden = ''
  private pages?: Pages
  private readonly awash = new Uint8Array(tiles * tiles)
  readonly waves = new WaterWaves(this.texture)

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
    if (this.pages && !this.pages.whole) ({ x, z } = closed(this.pages, { x, z }))
    const col = Math.floor(x * unit + size / 2)
    const row = Math.floor(z * unit + size / 2)
    return col < 0 || col >= size || row < 0 || row >= size ? -1 : (row * size + col) * 4
  }

  private alight(i: number) {
    return this.bytes[i + 2] >= shoreline && this.bytes[i + 3] >= 64
  }

  // Boots, bodies and blasts push on the water. The waves are worked out on
  // the graphics card, so none of this redraws a pool.
  disturb(x: number, z: number, strength: number) {
    this.drop(x, z, 0.24 + 0.13 * strength, 0.05 * strength, 0.1 * strength)
  }

  // The waves run on the closed floor, like the pools.
  drop(x: number, z: number, ...push: Skip<Parameters<WaterWaves['drop']>>) {
    const at = this.pages ? closed(this.pages, { x, z }) : { x, z }
    this.waves.drop(at.x, at.z, ...push)
  }
  wade(x: number, z: number, ...push: Skip<Parameters<WaterWaves['wade']>>) {
    const at = this.pages ? closed(this.pages, { x, z }) : { x, z }
    this.waves.wade(at.x, at.z, ...push)
  }

  // Whether any water shows, for the passes that only serve it.
  get flooded() {
    return this.wet
  }

  update(
    pools: readonly Field[],
    age: number,
    draw: (x: number, z: number, radius: number) => void,
    pages?: Pages,
  ) {
    this.pages = pages
    // A pool on a page is painted where it would lie on the closed floor, so
    // nothing is painted again as the page carries it.
    const fields = pages
      ? pools.map((p) => (p.raft ? { ...p, x: near(p.x - p.raft.x), z: near(p.z - p.raft.z) } : p))
      : pools
    // Most frames only the shader clock changes. Quantize the final fade to
    // the texture's precision, including between network snapshots.
    let mainKey = '',
      gardenKey = ''
    this.wet = false
    for (const p of fields) {
      const fade = opacity(p, age)
      if (fade <= 0) continue
      this.wet ||= p.kind === 'water' || p.kind === 'storm'
      const entry = `${p.kind},${snap(p.x)},${snap(p.z)},${p.r},${p.spell},${p.turn},${p.raft?.page},${fade},${shore(p, age, fade)};`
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
    let seen = this.occupiedMain,
      also = this.occupiedGarden
    if (pages && !pages.whole) {
      // Mark every part of the world that a painted square has moved over.
      const { awash } = this
      awash.fill(0)
      for (let i = 0; i < awash.length; i++) {
        if (!(this.occupiedMain[i] | this.occupiedGarden[i])) continue
        const left = (i % tiles) * tileWidth - FIELD / 2,
          top = Math.floor(i / tiles) * tileWidth - FIELD / 2
        strewn(pages, left, top, tileWidth, (x0, z0, x1, z1) => {
          for (let z = square(z0); z <= square(z1 - 0.001); z++)
            for (let x = square(x0); x <= square(x1 - 0.001); x++) awash[z * tiles + x] = 1
        })
      }
      seen = also = awash
    }
    for (let i = 0; i < seen.length; i++) {
      if (seen[i] | also[i])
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
    const page = this.pages && p.raft ? p.raft.page : -1
    let texel = 0
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const depth = area.depth[texel++] - retreat
        if (depth <= -2) continue
        if (
          page >= 0 &&
          pageAt(this.pages!, (x + 0.5) / unit - FIELD / 2, (y + 0.5) / unit - FIELD / 2) !== page
        )
          continue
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
export const screenInk = Fn(([p, shade]: [Shade, Shade]) => {
  const grid = SCREEN.mul(p).mul(6.4).toVar()
  const width = max(0.025, max(fwidth(grid.x), fwidth(grid.y)).mul(0.5)).toVar()
  const radius = clamp(shade, 0, 1).mul(0.29).toVar()
  const dots = smoothstep(radius.sub(width), radius.add(width), length(fract(grid).sub(0.5))).oneMinus()
  return dots.mul(smoothstep(0.12, 0.34, width).oneMinus()).mul(smoothstep(0, 0.12, radius))
})

// Expects a `vec3 world`, the point of the surface being drawn.
export const fieldShader = /* glsl */ `
uniform sampler2D footprints, garden;
uniform sampler2D reflection, paving;
uniform mat4 reflectedView;
uniform float glazed;
${screenInkShader}
${spellLightShader}
uniform sampler2D waves;
uniform float between;
${waterShader}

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

// Real water, set down on the drawing. The court shows through it bent by the
// surface, the tower stands in it upside down and the light gathers below.
vec4 pool(vec2 p,vec2 mask){
  vec2 at=p/float(${FIELD})+.5;
  float metres=${(255 / depthScale / unit).toFixed(4)};
  // Metres in from the drawn edge, and the way there.
  float shore=(mask.x-${(shoreline / 255).toFixed(4)})*metres;
  const vec2 texel=vec2(1.2/${size}.,0.);
  vec2 inland=vec2(
    texture2D(footprints,at+texel.xy).r-texture2D(footprints,at-texel.xy).r,
    texture2D(footprints,at+texel.yx).r-texture2D(footprints,at-texel.yx).r);
  inland*=inversesqrt(dot(inland,inland)+.0009);
  float inside=max(shore,0.);
  float depth=(.04+.7*(1.-exp(-inside*1.5)))*mask.y;

  float pixel=length(fwidth(p));
  const vec2 e=vec2(1./512.,0.);
  vec4 c=texture2D(waves,at);
  vec4 l=texture2D(waves,at-e.xy), r=texture2D(waves,at+e.xy);
  vec4 d=texture2D(waves,at-e.yx), u=texture2D(waves,at+e.yx);
  vec2 k=vec2(between,1.-between);
  float h=dot(c.rg,k), hl=dot(l.rg,k), hr=dot(r.rg,k), hd=dot(d.rg,k), hu=dot(u.rg,k);
  const float cell=float(${FIELD})/512.;
  vec2 ripple=vec2(hr-hl,hu-hd)/(2.*cell);
  vec2 bend=vec2(hr+hl-2.*h,hu+hd-2.*h)/(cell*cell);

  vec2 slope; vec3 curve;
  swell(p,pixel,clock,slope,curve);
  slope=slope*(.35+.65*smoothstep(0.,.5,inside))+ripple;
  // Surface tension rounds the water over where it meets dry stone.
  float brim=exp(-inside*13.);
  vec2 tilt=slope+inland*brim*.95;
  vec3 n=normalize(vec3(-tilt.x,1.,-tilt.y));
  vec3 eye=normalize(cameraPosition-world);

  // Follow the bent line of sight down to the stone.
  vec3 ray=refract(-eye,n,.75), flat_=refract(-eye,vec3(0.,1.,0.),.75);
  vec2 lead=(ray.xz/max(.3,-ray.y)-flat_.xz/max(.3,-flat_.y))*depth;
  vec2 bed=p+lead;
  vec3 stone;
  if(clear>.5){
    vec4 view=eyeView*vec4(world.x+lead.x,world.y,world.z+lead.y,1.);
    vec2 through=view.xy/view.w*.5+.5;
    // Red bends a little less than blue.
    vec2 split=(through-gl_FragCoord.xy/screen)*.09;
    stone=vec3(texture2D(behind,through-split).r,texture2D(behind,through).g,texture2D(behind,through+split).b);
  }else{
    stone=vec3(.3+.7*texture2D(paving,bed/float(${FIELD})+.5).r);
  }
  stone=toLight(stone);

  // The bed lies a hand below, where the swell is all but the same.
  float net=caustic(curve+vec3(bend,0.)*.6,.3+2.1*depth);
  float sunny=mix(1.,.34+.62*net,smoothstep(.02,.35,depth));
  // Red goes first, then green. What is left scatters back turquoise.
  float path=depth*(1./max(.4,-ray.y)+1.);
  vec3 kept=exp(-vec3(2.7,.66,.3)*path);
  vec3 color=stone*kept*sunny*.94;
  color+=vec3(.0,.055,.13)*(1.-exp(-path*1.5))*(.8+.3*net);

  vec3 sky=reflect(-eye,n);
  float fresnel=.045+.955*pow(1.-clamp(dot(eye,n),0.,1.),4.);
  vec4 clip=reflectedView*vec4(world,1.);
  vec2 mirrored=clip.xy/max(.001,clip.w)*.5+.5+clamp(tilt,-.8,.8)*vec2(-.055,.09);
  vec4 mirror=texture2D(reflection,mirrored);
  vec2 rim=min(mirrored,1.-mirrored);
  float solid=mirror.a*smoothstep(0.,.014,min(rim.x,rim.y));
  vec3 image=mix(skyLight(sky,flow),mirror.rgb,solid);
  float gloss=clamp(fresnel*1.9+.1+.42*solid,0.,1.);
  // Dark walls and banners only shade the pool. A full reflection of them
  // from a low camera reads as a hole in the court.
  float gloom=solid*(1.-smoothstep(.02,.3,dot(mirror.rgb,vec3(.21,.72,.07))));
  color=mix(color,image,mix(gloss,min(gloss,.3),gloom));

  float facing=max(0.,dot(sky,lamp()));
  float sun=3.4*glintPeak(tilt,facing,620.)+.16*pow(facing,26.);
  vec3 spark=spellReflection(sky,n)*.9;
  color+=vec3(1.,.97,.9)*sun+spark*spark;

  // Bubbles pack into rafts and thin out as they burst.
  float froth=clamp(c.b,0.,1.);
  if(froth>.01){
    vec2 drift=p-slope*.3;
    vec4 raft=texture2D(flow,drift*.42), fizz=texture2D(flow,drift*1.35+.02*raft.r);
    float lace=.46*raft.r+.34*fizz.r+.2*fizz.g;
    float cover=smoothstep(.74-.5*froth,.9-.42*froth,lace);
    color=mix(color,vec3(.8,.87,.9)*(.72+.4*fizz.r),cover*.86);
  }

  float aa=max(.012,pixel*.7);
  float edge=smoothstep(-aa,aa,shore);
  // The brim turns the light away and the stone beside it is damp. Together
  // they mark the exact edge without a drawn line.
  color*=1.-.7*(1.-smoothstep(0.,.07+pixel,inside));
  float damp=.5*mask.y*smoothstep(-.09,0.,shore);
  if(clear<-.5) return vec4(min(vec3(1.2),vec3(sun)*.7+spark),1.)*edge*mask.y;
  float cover=edge*smoothstep(0.,.3,mask.y)*(clear>.5?1.:.9);
  return vec4(toPaper(color)*cover,cover+damp*(1.-cover));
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
  vec3 on=board(world.xz);
  if(on.z<.5)discard;
  vec2 uv=on.xy/float(${FIELD})+.5;
  vec4 mask=texture2D(footprints,uv);
  vec4 plants=texture2D(garden,uv);
  if(mask.y+mask.w+plants.y+plants.w==0.)discard;
  vec4 wet=vec4(0.),hot=vec4(0.);
  if(mask.y>0.)wet=glazed>.5 ? ice(on.xy,mask.xy) : pool(on.xy,mask.xy);
  if(mask.w>0.)hot=coals(on.xy,mask.zw);
  vec4 result=wet;
  if(plants.y>0.){
    vec4 growth=grove(on.xy,plants.xy,0.);
    result=growth+result*(1.-growth.a);
  }
  if(plants.w>0.){
    vec4 heal=grove(on.xy,plants.zw,1.);
    result=heal+result*(1.-heal.a);
  }
  return hot+result*(1.-hot.a);
}
`
