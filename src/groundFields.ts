import * as T from 'three'
import {
  cameraPosition,
  clamp,
  dFdx,
  dFdy,
  Discard,
  dot,
  exp,
  float,
  Fn,
  fract,
  fwidth,
  If,
  inverseSqrt,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  pow,
  reflect,
  refract,
  screenCoordinate,
  sin,
  smoothstep,
  step,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { SCREEN, type Shade } from './shade.ts'
import type { Field } from './model'
import { outline, REACH } from './footprint.ts'
import { closed, pageAt, type Pages } from './pages.ts'
import { board, strewn } from './floorPages.ts'
import { moving } from './currents.ts'
import { halftone, plates } from './inkShaders.ts'
import { FIELD } from './sunlight.ts'
import { LIGHTS } from './spellLights.ts'
import { type Backdrop, WaterWaves, waterShader } from './water.ts'
import { glintPeak } from './waterMirror.ts'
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

const INK = vec3(0.055, 0.034, 0.105)
// A broken inner highlight and a single dark keyline surround the union.
// Both follow the same fade as the field, including during its final frames.
const printEdge = Fn(([surfaceColor, accent, mask, opacity, grain]: [Shade, Shade, Shade, Shade, Shade]) => {
  const edge = mask.x.sub(0.18).add(grain.sub(0.5).mul(0.095)).toVar()
  const aa = clamp(fwidth(edge).mul(0.55), 0.012, 0.06).toVar()
  const band = (at: Shade, half: number): Shade =>
    smoothstep(aa.negate().add(half), aa.add(half), at.abs()).oneMinus()
  const stroke = band(edge, 0.021).toVar()
  const lip = band(edge.sub(0.053), 0.023)
    .mul(smoothstep(0.29, 0.58, grain))
    .toVar()
  const color = mix(lip.mul(0.88).mix(surfaceColor, accent), INK, stroke)
  const coverage = opacity.max(mask.y.sqrt().mul(max(stroke.mul(0.93), lip.mul(0.84))))
  return vec4(color, 1).mul(coverage)
}).setLayout({
  name: 'printEdge',
  type: 'vec4',
  inputs: [
    { name: 'surfaceColor', type: 'vec3' },
    { name: 'accent', type: 'vec3' },
    { name: 'mask', type: 'vec2' },
    { name: 'opacity', type: 'float' },
    { name: 'grain', type: 'float' },
  ],
})

// The reflection fades at the sides of its picture, or it would end in a line.
const within = (at: Shade): Shade => {
  const rim = min(at.xy, at.xy.oneMinus()).toVar()
  return smoothstep(0, 0.014, min(rim.x, rim.y))
}

type Pools = Record<
  | 'footprints'
  | 'elevation'
  | 'garden'
  | 'reflection'
  | 'paving'
  | 'reflectedView'
  | 'glazed'
  | 'sources'
  | 'radiance'
  | 'waves'
  | 'between'
  | 'flow'
  | 'clock'
  | keyof Backdrop['uniforms'],
  Shade
>

// Everything that lies on the court in a pool. `surface` takes the point of
// the world being drawn.
export function fieldShader(uniforms: Pools) {
  const { footprints, garden, reflection, paving, reflectedView, glazed, sources, radiance } = uniforms
  const { waves, between, flow, clock, behind, clear, screen, eyeView, elevation } = uniforms
  const { toLight, toPaper, swell, caustic, skyLight, lamp } = waterShader(uniforms)

  // Reflect the source in the moving normal. Widen and dim the sharp lobe
  // when a single pixel spans several slopes, to avoid sparkling at a distance.
  const spellReflection = Fn(([world, sky, n]: [Shade, Shade, Shade]) => {
    const energy = vec3(0).toVar()
    const dx = dFdx(n).toVar()
    const dy = dFdy(n).toVar()
    const rough = min(0.048, dot(dx, dx).add(dot(dy, dy)).mul(0.46))
      .add(0.009)
      .toVar()
    Loop(LIGHTS, ({ i }: { i: Shade }) => {
      const source = sources.element(i).toVar()
      const ray = source.xyz.sub(world).toVar()
      const d2 = dot(ray, ray).toVar()
      If(source.w.greaterThan(0.01).and(ray.y.greaterThan(0)).and(d2.lessThanEqual(64)), () => {
        const dir = ray.mul(inverseSqrt(max(d2, 0.0001))).toVar()
        const miss = clamp(sky.dot(dir), 0, 1).oneMinus().toVar()
        const lobe = rough.div(rough.add(miss)).toVar()
        const falloff = source.w.mul(smoothstep(16, 64, d2).oneMinus()).div(d2.add(1.6))
        energy.addAssign(
          radiance
            .element(i)
            .mul(falloff)
            .mul(
              max(0, dir.dot(n))
                .mul(0.027)
                .add(lobe.mul(lobe).mul(0.012).div(rough))
                .add(exp(miss.mul(-8)).mul(0.12)),
            ),
        )
      })
    })
    return energy.div(max(energy.r, max(energy.g, energy.b)).add(1))
  })

  // Where a point of the court falls in one of our own pictures, which are read
  // from the top down.
  const seenAt = (view: Shade, w: Shade): Shade => view.xy.div(w).mul(vec2(0.5, -0.5)).add(0.5)

  // Real water, set down on the drawing. The court shows through it bent by the
  // surface, the tower stands in it upside down and the light gathers below.
  const pool = Fn(([world, p, mask, pixel]: [Shade, Shade, Shade, Shade]) => {
    const at = p.div(FIELD).add(0.5).toVar()
    // Metres in from the drawn edge, and the way there.
    const shore = mask.x
      .sub(shoreline / 255)
      .mul(255 / depthScale / unit)
      .toVar()
    const e = 1.2 / size
    const depthAt = (x: number, y: number): Shade => footprints.sample(at.add(vec2(x, y))).level(0).r
    const inland = vec2(depthAt(e, 0).sub(depthAt(-e, 0)), depthAt(0, e).sub(depthAt(0, -e))).toVar()
    inland.mulAssign(inverseSqrt(dot(inland, inland).add(0.0009)))
    const inside = shore.max(0).toVar()
    const depth = exp(inside.mul(-1.5)).oneMinus().mul(0.7).add(0.04).mul(mask.y).toVar()

    const c = waves.sample(at).level(0).toVar()
    const k = vec2(between, between.oneMinus()).toVar()
    const heightAt = (x: number, y: number): Shade =>
      waves
        .sample(at.add(vec2(x / 512, y / 512)))
        .level(0)
        .rg.dot(k)
        .toVar()
    const h = c.rg.dot(k).toVar()
    const [hl, hr, hd, hu] = [heightAt(-1, 0), heightAt(1, 0), heightAt(0, -1), heightAt(0, 1)]
    const cell = FIELD / 512
    const ripple = vec2(hr.sub(hl), hu.sub(hd)).div(2 * cell)
    const bend = vec2(hr.add(hl).sub(h.mul(2)), hu.add(hd).sub(h.mul(2))).div(cell * cell)

    const { slope: swelling, curve } = swell(p, pixel, clock)
    const slope = swelling
      .mul(smoothstep(0, 0.5, inside).mul(0.65).add(0.35))
      .add(ripple)
      .toVar()
    // What laps at the edge and what the current carries. See currents.ts.
    const more = moving(flow, elevation, clock)(p, inside, inland).toVar()
    slope.addAssign(more.xy)
    // Surface tension rounds the water over where it meets dry stone.
    const brim = exp(inside.mul(-13))
    const tilt = slope.add(inland.mul(brim).mul(0.95)).toVar()
    const n = normalize(vec3(tilt.x.negate(), 1, tilt.y.negate())).toVar()
    const eye = normalize(cameraPosition.sub(world)).toVar()

    // Follow the bent line of sight down to the stone.
    const ray = refract(eye.negate(), n, 0.75).toVar()
    const level = refract(eye.negate(), vec3(0, 1, 0), 0.75).toVar()
    const lead = ray.xz
      .div(max(0.3, ray.y.negate()))
      .sub(level.xz.div(max(0.3, level.y.negate())))
      .mul(depth)
      .toVar()
    const bed = p.add(lead)
    const stone = vec3(0).toVar()
    If(clear.greaterThan(0.5), () => {
      const view = eyeView.mul(vec4(world.x.add(lead.x), world.y, world.z.add(lead.y), 1)).toVar()
      const through = seenAt(view, view.w).toVar()
      // Red bends a little less than blue.
      const split = through.sub(screenCoordinate.xy.div(screen)).mul(0.09).toVar()
      const court = (uv: Shade): Shade => behind.sample(uv).level(0)
      stone.assign(vec3(court(through.sub(split)).r, court(through).g, court(through.add(split)).b))
    }).Else(() => {
      stone.assign(vec3(paving.sample(bed.div(FIELD).add(0.5)).r.mul(0.7).add(0.3)))
    })

    // The bed lies a hand below, where the swell is all but the same.
    const net = caustic(curve.add(vec3(bend, 0).mul(0.6)), depth.mul(2.1).add(0.3)).toVar()
    const sunny = mix(1, net.mul(0.62).add(0.34), smoothstep(0.02, 0.35, depth))
    // Red goes first, then green. What is left scatters back turquoise.
    const path = depth.mul(max(0.4, ray.y.negate()).reciprocal().add(1)).toVar()
    const kept = exp(vec3(-2.7, -0.66, -0.3).mul(path))
    const color = toLight(stone).mul(kept).mul(sunny).mul(0.94).toVar()
    color.addAssign(
      vec3(0, 0.055, 0.13)
        .mul(exp(path.mul(-1.5)).oneMinus())
        .mul(net.mul(0.3).add(0.8)),
    )

    const sky = reflect(eye.negate(), n).toVar()
    const fresnel = pow(clamp(eye.dot(n), 0, 1).oneMinus(), 4)
      .mul(0.955)
      .add(0.045)
    const clip = reflectedView.mul(vec4(world, 1)).toVar()
    const mirrored = seenAt(clip, max(0.001, clip.w))
      .add(clamp(tilt, -0.8, 0.8).mul(vec2(-0.055, -0.09)))
      .toVar()
    const mirror = reflection.sample(mirrored).level(0).toVar()
    const solid = mirror.a.mul(within(mirrored)).toVar()
    const image = mix(skyLight(sky, flow), mirror.rgb, solid)
    const gloss = clamp(fresnel.mul(1.9).add(0.1).add(solid.mul(0.42)), 0, 1).toVar()
    // Dark walls and banners only shade the pool. A full reflection of them
    // from a low camera reads as a hole in the court.
    const gloom = solid.mul(smoothstep(0.02, 0.3, mirror.rgb.dot(vec3(0.21, 0.72, 0.07))).oneMinus())
    color.assign(mix(color, image, mix(gloss, min(gloss, 0.3), gloom)))

    const facing = max(0, sky.dot(lamp())).toVar()
    const sun = glintPeak(tilt, facing, float(620)).mul(3.4).add(pow(facing, 26).mul(0.16)).toVar()
    const spark = spellReflection(world, sky, n).mul(0.9).toVar()
    color.addAssign(vec3(1, 0.97, 0.9).mul(sun).add(spark.mul(spark)))

    // Bubbles pack into rafts and thin out as they burst.
    const froth = clamp(c.b.add(more.z), 0, 1).toVar()
    If(froth.greaterThan(0.01), () => {
      const drift = p.sub(slope.mul(0.3)).toVar()
      const raft = flow.sample(drift.mul(0.42)).r.toVar()
      const fizz = flow.sample(drift.mul(1.35).add(raft.mul(0.02))).toVar()
      const lace = raft.mul(0.46).add(fizz.r.mul(0.34)).add(fizz.g.mul(0.2))
      const cover = smoothstep(froth.mul(-0.5).add(0.74), froth.mul(-0.42).add(0.9), lace)
      const bubbles = vec3(0.8, 0.87, 0.9).mul(fizz.r.mul(0.4).add(0.72))
      color.assign(mix(color, bubbles, cover.mul(0.86)))
    })

    const aa = pixel.mul(0.7).max(0.012).toVar()
    const edge = smoothstep(aa.negate(), aa, shore).toVar()
    // The brim turns the light away and the stone beside it is damp. Together
    // they mark the exact edge without a drawn line.
    color.mulAssign(smoothstep(0, pixel.add(0.07), inside).oneMinus().mul(0.7).oneMinus())
    const damp = mask.y.mul(0.5).mul(smoothstep(-0.09, 0, shore))
    const cover = edge
      .mul(smoothstep(0, 0.3, mask.y))
      .mul(clear.greaterThan(0.5).select(1, 0.9))
      .toVar()
    return clear.lessThan(-0.5).select(
      vec4(min(vec3(1.2), vec3(sun.mul(0.7)).add(spark)), 1)
        .mul(edge)
        .mul(mask.y),
      vec4(toPaper(color).mul(cover), cover.add(damp.mul(cover.oneMinus()))),
    )
  })

  // Water that set where it fell. Hard facets hold still under the light, white
  // fractures run between them and the drawn tower shows faintly in the glaze.
  const ice = Fn(([world, p, mask]: [Shade, Shade, Shade]) => {
    const broad = flow.sample(p.mul(0.071)).toVar()
    const cells = flow.sample(p.mul(0.112).add(broad.ba.mul(0.02))).toVar()
    const fine = flow.sample(p.mul(0.37)).toVar()
    const edge = mask.x.sub(0.18).add(cells.r.sub(0.5).mul(0.13)).toVar()
    const crack = smoothstep(0.8, 0.93, cells.g).add(smoothstep(0.86, 0.97, fine.g).mul(0.5))
    const facet = step(0.5, broad.r)
      .mul(0.4)
      .add(step(0.5, cells.r).mul(0.35))
      .add(step(0.55, fine.r).mul(0.25))
    const n = normalize(vec3(cells.b.sub(0.5).mul(0.24), 1, cells.a.sub(0.5).mul(0.24))).toVar()
    const eye = normalize(cameraPosition.sub(world))
    const sky = reflect(eye.negate(), n).toVar()
    const color = mix(vec3(0.18, 0.6, 0.86), vec3(0.66, 0.93, 1), facet).toVar()
    const clip = reflectedView.mul(vec4(world, 1)).toVar()
    const uv = seenAt(clip, max(0.001, clip.w))
      .add(n.xz.mul(vec2(0.05, -0.05)))
      .toVar()
    const mirror = reflection.sample(uv).level(0).toVar()
    color.assign(mix(color, mirror.rgb.sqrt(), mirror.a.mul(within(uv)).mul(0.34)))
    const shine = step(0.965, sky.dot(normalize(vec3(-0.36, 0.73, -0.58))))
    const white = crack
      .mul(0.85)
      .add(shine.mul(0.4))
      .add(exp(edge.abs().mul(-21)).mul(0.8))
    color.assign(mix(color, vec3(1), clamp(white, 0, 1)))
    color.addAssign(spellReflection(world, sky, n).mul(color.mul(0.7).oneMinus()))
    const opacity = mask.y.mul(smoothstep(-0.05, 0.02, edge)).mul(0.93)
    return printEdge(color, vec3(1), mask, opacity, fine.r)
  })

  // Cooling crust with flat, stepped melt showing through the cracks.
  const coals = Fn(([p, mask]: [Shade, Shade]) => {
    const base = flow.sample(p.mul(0.126)).toVar()
    const grain = flow.sample(p.mul(0.33).add(base.ba.mul(0.068))).toVar()
    const grit = flow.sample(p.mul(1.14).add(grain.ba.mul(0.08))).r.toVar()
    const draft = flow.sample(p.mul(0.15).add(clock.mul(vec2(0.067, 0.036)))).r.toVar()
    const shore = mask.x.sub(0.18).add(base.r.add(grain.r).sub(1).mul(0.19)).toVar()
    const heat = base.r.mul(0.62).add(grain.r.mul(0.38)).add(draft.sub(0.5).mul(0.34)).toVar()
    const fissure = grain.g
      .mul(grain.g)
      .mul(smoothstep(0.18, 0.61, heat))
      .mul(grit)
    const glow = exp(shore.sub(0.05).abs().mul(-9)).mul(draft.add(0.39)).mul(0.3)
    const melt = smoothstep(0.3, 0.86, heat.add(fissure.mul(0.42)).add(grit.sub(0.5).mul(0.2)))
      .add(glow)
      .toVar()
    const lava = plates(melt, halftone(p.mul(6.4)))
    const inked = mix(lava, INK, screenInk(p, melt.mul(-1.7).add(0.9)).mul(0.5))
    const opacity = mask.y.mul(smoothstep(-0.09, 0.09, shore)).mul(0.96)
    return printEdge(inked, vec3(1, 0.74, 0.12), mask, opacity, base.r)
  })

  const grove = Fn(([p, mask, healing]: [Shade, Shade, Shade]) => {
    const soil = flow.sample(p.mul(0.085)).toVar()
    const moss = flow.sample(p.mul(0.43).add(soil.ba.mul(0.1))).toVar()
    const edge = mask.x.sub(0.18).add(moss.r.sub(0.5).mul(0.19)).toVar()
    const pulse = sin(soil.r.mul(13).add(clock.mul(2.4)).add(mask.x.mul(3)))
      .mul(0.5)
      .add(0.5)
      .toVar()
    const vein = pow(soil.g, 3).mul(smoothstep(0.28, 0.66, moss.r))
    const leaves = smoothstep(0.22, 0.72, moss.r.add(soil.r.sub(0.5).mul(0.25))).toVar()
    const shade = healing.mix(vec3(0.035, 0.19, 0.15), vec3(0.012, 0.32, 0.29))
    const lit = healing.mix(vec3(0.39, 0.76, 0.08), vec3(0.34, 1, 0.79)).toVar()
    const canopy = leaves
      .mul(0.67)
      .add(smoothstep(0.4, 0.65, leaves).mul(0.33))
      .toVar()
    const color = mix(shade, lit, canopy.mul(pulse.mul(0.35).add(0.57))).toVar()
    color.mulAssign(screenInk(p, canopy.oneMinus()).mul(0.4).oneMinus())
    color.addAssign(lit.mul(vein.mul(0.19).add(exp(edge.abs().mul(-23)).mul(0.79))))
    color.addAssign(vec3(0.62, 0.88, 0.52).mul(pow(moss.g, 4)).mul(pulse).mul(leaves).mul(0.43))
    const opacity = mask.y.mul(smoothstep(-0.08, 0.04, edge)).mul(leaves.mul(0.21).add(0.43))
    const accent = healing.mix(vec3(0.86, 1, 0.21), vec3(0.84, 1, 0.93))
    return printEdge(color, accent, mask, opacity, soil.r)
  })

  const surface = Fn(([world]: [Shade]) => {
    const on = board(world.xz).toVar()
    Discard(on.z.lessThan(0.5))
    const p = on.xy.toVar()
    const uv = p.div(FIELD).add(0.5).toVar()
    const mask = footprints.sample(uv).level(0).toVar()
    const plants = garden.sample(uv).level(0).toVar()
    Discard(mask.y.add(mask.w).add(plants.y).add(plants.w).equal(0))
    const pixel = length(fwidth(p)).toVar()
    const result = vec4(0).toVar()
    const over = (top: Shade) => {
      const next = top.toVar()
      result.assign(next.add(result.mul(next.a.oneMinus())))
    }
    // Each of these takes slopes and mipmaps inside a test that differs from one
    // pixel to the next. Working out all four everywhere would cost far more, and
    // Three switches off the rule of WebGPU against it.
    If(mask.y.greaterThan(0), () => {
      If(glazed.greaterThan(0.5), () => {
        result.assign(ice(world, p, mask.xy))
      }).Else(() => {
        result.assign(pool(world, p, mask.xy, pixel))
      })
    })
    If(plants.y.greaterThan(0), () => over(grove(p, plants.xy, float(0))))
    If(plants.w.greaterThan(0), () => over(grove(p, plants.zw, float(1))))
    If(mask.w.greaterThan(0), () => over(coals(p, mask.zw)))
    return result
  })
  return { surface }
}
