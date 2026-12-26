import { fieldShader, GroundFields, screenInk } from './groundFields'
import * as T from 'three'
import {
  atan,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cameraWorldMatrix,
  clamp,
  cos,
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
  max,
  min,
  mix,
  modelViewMatrix,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  sqrt,
  step,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { NodeMaterial } from 'three/webgpu'
import { family, REACH, type Footprint } from './footprint'
import { contour, FAMILIES, halftone, plateEdge, plates } from './inkShaders'
import { SpellSurfaces } from './spellSurfaces'
import { GLOWING } from './layers'
import { floorOn, misses, onPaving } from './floorCast'
import { CUT, flat, FloorMarks, KEY, Stamped, standing, tinted, type Shape } from './floorMarks'
import { floorPages } from './floorPages.ts'
import { SURFACE_HEIGHT, WaterMirror } from './waterMirror'
import type { Shade } from './shade'
import { Breakers } from './breakers'
import { Backdrop, waterShader } from './water'
import { SpellLights } from './spellLights'
import { glazed } from './weather'
import { heat } from './heat.ts'
import { bulk } from './bulk.ts'
import { blaze, simFlames } from './blaze.ts'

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

// The same noise, for water outside the fight.
export const flowNoise = () => (noise ??= flowTexture())
export function warmMagicTextures() {
  noise ??= flowTexture()
  sigil ??= glyphs()
}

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
const DANGER = modes.indexOf('danger'),
  LOCATOR = modes.indexOf('locator')

// Falls from 1 to 0 as x passes from a to b.
const ebb = (a: number | Shade, b: number | Shade, x: Shade): Shade => smoothstep(a, b, x).oneMinus()
const most = (...all: Shade[]): Shade => all.reduce((a, b) => max(a, b))
const PAPER = vec3(1, 0.99, 0.89)
const WHITE = vec3(1)
type Sources = Record<'elevation' | 'flow' | 'seal' | 'clock', Shade>
const project = (p: Shade): Shade => cameraProjectionMatrix.mul(modelViewMatrix).mul(p)

// Every pixel of a mark or a sprite takes the same branch below, picked by its
// mode. So the slopes inside a branch are sound, and so are the texture reads
// that take their level from them. A branch that turns on the pixel itself
// must read a level it names.

// A square of the court that holds some field. Reach a little past the tile.
// Each pixel then finds its own stone.
export const tiled = (elevation: Shade) => {
  const { floorAt } = floorOn(elevation)
  return Fn(([corner, matrix, tile]: [Shade, Shade, Shade]) => {
    const p = matrix.mul(vec4(corner.xy.mul(float(0.35).div(tile.z).add(1)), corner.z, 1)).toVar()
    return vec3(p.x, floorAt(p.xz).add(SURFACE_HEIGHT), p.z)
  })
}

const groundNodes = (pools: Parameters<typeof fieldShader>[0]) => {
  const { settle } = floorOn(pools.elevation)
  const { surface } = fieldShader(pools)
  const middle = vec3(standing.element(3).xz, standing.element(0).x)
  const seen = varying(tiled(pools.elevation)(positionGeometry, standing, middle))
  return {
    vertexNode: project(vec4(seen, 1)),
    fragmentNode: Fn(([tile]: [Shade]) => {
      const world = settle(seen, float(SURFACE_HEIGHT)).toVar()
      const off = world.xz.sub(tile.xy).toVar()
      const { z: reach } = tile
      Discard(
        off.x
          .lessThan(reach.negate())
          .or(off.y.lessThan(reach.negate()))
          .or(off.x.greaterThanEqual(reach))
          .or(off.y.greaterThanEqual(reach)),
      )
      return surface(world)
    })(flat(middle)),
  }
}

// Where a corner of a floor mark goes: on the stone, whatever state it is in.
export const laid = (elevation: Shade) => {
  const { floorAt } = floorOn(elevation)
  return Fn(([corner, matrix, look, cut]: [Shade, Shade, Shade, Shade]) => {
    const size = length(matrix.element(0).xyz).toVar()
    // A lane or a strip is long and thin. Don't ask about the court beside it.
    const narrow = (across: Shade) => across.add(0.12).div(size)
    const across = cut.z
      .equal(CUT.lane)
      .select(
        narrow(cut.y),
        cut.z
          .equal(CUT.strip)
          .select(narrow(max(cut.x, cut.y)), cut.z.equal(CUT.stroke).select(narrow(cut.y.add(cut.w)), 1)),
      )
    // Allow for the slope between two corners of the grid.
    const span = vec2(1, look.x.equal(DANGER).select(across, 1)).add(float(0.35).div(size))
    const p = matrix.mul(vec4(corner.xy.mul(span), corner.z, 1)).toVar()
    return vec3(p.x, floorAt(p.xz).add(SURFACE_HEIGHT), p.z)
  })
}

const segment = (at: Shade, half: Shade): Shade => length(vec2(max(0, at.x.abs().sub(half)), at.y))
// How far along a cycle of noise the gas of a mark or a puff has drifted, and
// how it folds on the way.
const churn = (flow: Shade, p: Shade, r: Shade, seed: Shade, time: Shade) => {
  const drift = vec2(seed, time.mul(-0.55)).toVar()
  const bend = vec2(flow.sample(p.mul(0.73).add(drift)).r, flow.sample(p.mul(0.7).sub(drift.yx)).r)
    .sub(0.5)
    .toVar()
  const q = p.mul(0.55).add(drift).add(bend.mul(0.32)).toVar()
  const n = flow.sample(q).r.toVar()
  const detail = flow.sample(q.mul(3.2).add(time.mul(0.17))).r.toVar()
  const f = n.mul(0.66).add(detail.mul(0.34)).toVar()
  const radius = r.add(f.sub(0.5).mul(0.64)).toVar()
  return { drift, bend, q, n, detail, f, radius }
}

// A mark on the floor. `look` holds its mode, its age, how strong it is and a
// number of its own. `edge` is how it is cut, `place` its middle and the way it
// faces, and `stay` how far a warning is drawn and how far it has gone.
export const decal = ({ elevation, flow, seal, clock }: Sources, past: boolean) => {
  const { settle, paved } = floorOn(elevation)
  return Fn(([seen, look, edge, place, stay, dye]: [Shade, Shade, Shade, Shade, Shade, Shade]) => {
    const { x: mode, y: age, w: seed } = look
    const size = length(place.zw).reciprocal().toVar()
    // Most marks are round. Drop the corners before doing any work on them.
    if (!past)
      Discard(
        mode
          .notEqual(LOCATOR)
          .and(edge.z.notEqual(CUT.strip))
          .and(misses(seen, place.xy, size.add(0.05))),
      )
    // Sight along the stone itself, so the mark bends with every slab.
    const world = settle(seen, float(0.02)).toVar()
    Discard(past ? paved(world.xz) : paved(world.xz).not())
    // The same point in metres from the middle, along the court and along the mark.
    const offset = world.xz.sub(place.xy).toVar()
    const p = vec2(dot(offset, place.zw), dot(offset, vec2(place.w, place.z.negate()))).toVar()
    Discard(max(p.x.abs(), p.y.abs()).greaterThan(1))
    const at = p.mul(size).toVar()
    const c = dye.toVar(),
      alpha = float(1).toVar(),
      light = float(0).toVar(),
      fade = look.z.toVar()
    const going = max(0, stay.y).toVar()
    // Whatever isn't a warning simply fades.
    const clear = () => void fade.mulAssign(going.oneMinus())

    const locator = () => {
      // Key both sides of the seat color against white paving and bright
      // spells. Keep a minimum stroke weight at couch zoom.
      const q = p.mul(age.add(1)).add(vec2(0, age)).toVar()
      const r = length(p).mul(age.add(1)).toVar()
      const pixel = clamp(fwidth(r), 0.006, 0.044).toVar()
      const aa = pixel.mul(0.58).toVar()
      const band = r
        .sub(0.43)
        .abs()
        .sub(max(0.017, pixel.mul(0.78)))
      const arrow = max(q.x.abs().mul(1.22).sub(q.y).sub(0.89), q.y.add(0.74).sub(q.x.abs().mul(0.64)))
      const line = min(band, arrow.mul(0.72)).toVar()
      c.assign(mix(dye, KEY, smoothstep(aa.negate(), aa, line)))
      alpha.assign(ebb(aa.negate(), aa, line.sub(max(0.019, pixel.mul(0.95)))))
      clear()
    }
    // Only the mark under a player's own feet carries on past the rim.
    if (past) locator()
    else
      If(mode.equal(LOCATOR), locator).Else(() => {
        const warns = mode.greaterThan(10.5).and(mode.lessThan(12.5)).toVar()
        const drawn = clamp(stay.x, 0, 1).toVar()
        // Fold every ground mark into the outline of its spell. The seal turns
        // with the caster, so it keeps one outline wherever it is drawn.
        p.mulAssign(REACH.max)
        If(edge.z.greaterThanEqual(0), () => {
          const facing = mode.equal(2).select(p, offset).toVar()
          p.divAssign(contour(edge, atan(facing.x, facing.y)))
        })
        const r = length(p).toVar()

        If(mode.lessThan(2.5), () => {
          const turned = clock.mul(1.65)
          const [cs, sn] = [cos(turned).toVar(), sin(turned).toVar()]
          const wheel = vec2(cs.mul(p.x).sub(sn.mul(p.y)), sn.mul(p.x).add(cs.mul(p.y)))
          const spot = mix(p, wheel, step(0.74, r)).mul(0.5).add(0.5)
          const lines = seal.sample(clamp(spot, 0, 1)).a.toVar()
          const rim = exp(r.sub(0.924).abs().mul(-22)).toVar()
          const pulse = sin(atan(p.y, p.x).mul(6).add(clock.mul(5)))
            .mul(0.5)
            .add(0.5)
          const trim = ebb(0.004, 0.014, r.sub(0.95).abs()).toVar()
          c.assign(mix(dye.add(lines.mul(0.28)), vec3(0.08, 0.045, 0.15), trim.mul(0.87)))
          alpha.assign(lines.add(rim.mul(0.33)).add(trim.mul(0.51)))
          light.assign(lines.mul(pulse.mul(0.32).add(0.19)).add(rim.mul(0.31)))
        })
          .ElseIf(mode.greaterThan(11.5).and(mode.lessThan(12.5)), () => {
            // How close a warning is to landing. One that ran its course flashes
            // as it goes, one that was called off only crumbles.
            const late = smoothstep(0.8, 0.97, age).mul(step(age, 0.9995)).toVar()
            const landed = stay.y
              .greaterThanEqual(0)
              .and(age.greaterThan(0.85))
              .select(ebb(0, 0.45, going), 0)
              .toVar()
            const loud = smoothstep(0.55, 0.85, look.z).toVar()
            const rest = drawn.oneMinus().toVar()
            // A wash clears once its warning goes, unless the blow has landed.
            const held = smoothstep(0, 0.4, going).mul(landed.oneMinus()).oneMinus().toVar()
            If(edge.z.lessThan(-6.5), () => {
              // Clean paper where a note will land, and a ring that closes on the rim.
              const d = length(at).toVar()
              const aa = max(0.012, fwidth(d).mul(0.7)).toVar()
              const ring = (reach: Shade) =>
                ebb(aa.negate(), aa, d.sub(reach.mul(0.945)).abs().sub(reach.mul(0.055)))
              const rim = max(ring(edge.x), edge.y.greaterThan(0.1).select(ring(edge.y), 0)).toVar()
              const body = ebb(aa.negate(), aa, d.sub(edge.x))
              c.assign(mix(PAPER, dye, rim))
              alpha.assign(max(rim, body.mul(0.74)))
            })
              .ElseIf(edge.z.lessThan(-5.5), () => {
                // A brushed cross, thick in the middle, over a dark key.
                const q = vec2(at.x.add(at.y), at.x.sub(at.y)).abs().mul(0.70711).toVar()
                const thick = edge.x.mul(0.15).toVar()
                const taper = thick.mul(smoothstep(vec2(0), vec2(edge.x), q).mul(0.72).oneMinus()).toVar()
                const d = min(
                  max(q.y.sub(taper.x), q.x.sub(edge.x)),
                  max(q.x.sub(taper.y), q.y.sub(edge.x)),
                ).toVar()
                const aa = max(0.012, fwidth(d).mul(0.7)).toVar()
                const shine = ebb(aa.negate(), aa, d.add(thick.mul(0.62))).mul(0.8)
                c.assign(mix(mix(dye, WHITE, shine), KEY, smoothstep(aa.negate(), aa, d)))
                alpha.assign(ebb(aa.negate(), aa, d.sub(0.05)))
              })
              .ElseIf(edge.z.lessThan(-4.5), () => {
                // A plain stroke of the pen, with a paper edge if it asks for one.
                const d = segment(at, edge.x).sub(edge.y).toVar()
                const aa = max(0.01, fwidth(d).mul(0.7)).toVar()
                const ink = ebb(aa.negate(), aa, d).toVar()
                c.assign(mix(PAPER, dye, ink))
                alpha.assign(edge.w.greaterThan(0).select(ebb(aa.negate(), aa, d.sub(edge.w)), ink))
              })
              .ElseIf(edge.z.lessThan(-1.5), () => {
                // Attacks with straight sides: a round-ended lane, a sweep in front of a
                // body and the strip a stream will cover. Measured in metres, so the edge
                // matches the rule that decides who is hit. A wash fills from the start
                // of the blow and reaches the edge as it lands.
                const d = float(0).toVar(),
                  along = float(0).toVar(),
                  front = float(0).toVar(),
                  quiet = float(1).toVar()
                If(edge.z.greaterThan(-2.5), () => {
                  d.assign(segment(at, edge.x).sub(edge.y))
                  along.assign(at.x.add(at.y.abs()))
                  front.assign(at.x.abs().div(edge.x.add(edge.y)))
                })
                  .ElseIf(edge.z.greaterThan(-3.5), () => {
                    // Everything ahead but the last few degrees at either side.
                    const reach = length(at).toVar()
                    d.assign(max(reach.sub(edge.x), at.y.abs().mul(edge.y).sub(at.x.mul(edge.w))))
                    along.assign(reach)
                    front.assign(reach.div(edge.x))
                  })
                  .Else(() => {
                    const u = clamp(at.x.add(edge.w).div(edge.w.mul(2)), 0, 1)
                    d.assign(max(at.x.abs().sub(edge.w), at.y.abs().sub(mix(edge.x, edge.y, u))))
                    along.assign(at.x.add(at.y.abs().mul(0.6)).sub(clock.mul(1.1)))
                    front.assign(2)
                    quiet.assign(0.62)
                  })
                const aa = max(0.02, fwidth(d).mul(0.7)).toVar()
                // The line lands thick and settles, and swells again before the blow.
                const nib = rest.mul(rest).mul(0.1).add(late.mul(0.05)).add(0.045).toVar()
                const edgeInk = ebb(nib, nib.add(0.01).add(aa), d.add(nib).sub(0.015).abs()).toVar()
                const stripe = smoothstep(0.29, 0.34, fract(along.mul(0.85).sub(age.mul(1.5)))).toVar()
                const swept = age.sub(front).toVar()
                const call = loud
                  .mul(ebb(0.03, 0.1, d.add(rest.mul(0.8)).abs()))
                  .mul(step(drawn, 0.99))
                  .toVar()
                const wash = smoothstep(0, 0.07, swept)
                // A pale lip leads the wash, so the time left reads at a glance.
                const lip = ebb(0, 0.05, swept.abs()).mul(step(0.02, age)).mul(step(age, 0.98)).toVar()
                const pale = most(
                  lip.mul(0.8).mul(edgeInk.oneMinus()),
                  call,
                  late.mul(0.6).mul(edgeInk),
                  landed,
                )
                const ink = mix(mix(mix(dye, KEY, stripe.mul(0.23)), dye, edgeInk), PAPER, pale)
                const inside = ebb(0, aa, d)
                const body = quiet.mul(stripe.mul(0.14).add(0.22)).add(wash.mul(0.32))
                const cover = inside
                  .mul(max(max(body, lip.mul(0.75)).mul(drawn).mul(held), call))
                  .add(edgeInk.mul(0.8))
                light.assign(edgeInk.mul(0.15))
                // A key line outside keeps the edge clear on pale stone and rubble.
                const key = ebb(0, aa, d.sub(0.05).abs().sub(0.03)).mul(edgeInk.oneMinus()).toVar()
                c.assign(mix(ink, KEY, key))
                alpha.assign(max(cover, key.mul(0.7)))
              })
              .Else(() => {
                // A brush loaded with the spell's color inside a key line. A screen
                // of dots fills in behind a front that sweeps out to the edge and
                // reaches it precisely on detonation.
                const inside = ebb(0.81, 0.865, r).toVar()
                const aa = clamp(fwidth(r).mul(0.8), 0.002, 0.05).toVar()
                // Weigh the brush in meters, whatever the size of the spell.
                const span = max(0.01, length(offset)).toVar()
                const nib = clamp(r.div(span), 0.05, 1).toVar()
                const turning = offset.div(span)
                // Only the rim is brushed. The middle of a large ring is a flat wash.
                const load = float(0).toVar(),
                  hairs = float(0).toVar()
                If(r.greaterThan(nib.mul(-0.7).add(0.855)), () => {
                  load.assign(flow.sample(turning.mul(0.21).add(seed.mul(0.37))).level(0).r)
                  const run = vec2(load.mul(1.7), r.sub(0.855).div(nib).mul(0.9))
                  hairs.assign(flow.sample(run).level(1).r)
                })
                const swell = rest.mul(rest).mul(0.09).add(late.mul(0.05)).add(0.02)
                const width = nib
                  .mul(smoothstep(0.3, 0.72, load).mul(0.14).add(loud.mul(swell)).add(0.028))
                  .toVar()
                const rim = r.sub(0.855).add(width).abs().toVar()
                const stroke = smoothstep(aa.negate(), aa, width.sub(rim))
                const dry = smoothstep(0.36, 0.47, hairs.add(width.div(nib).mul(0.9)))
                const key = smoothstep(aa.negate(), aa, width.add(nib.mul(0.045)).sub(rim))
                // Circular boss stamps carry an optional safe centre in the cut.
                const ringed = edge.z.lessThan(0).toVar()
                const hole = ringed.select(edge.w.mul(0.855), 0).toVar()
                const front = mix(hole, 0.845, age).toVar()
                const swept = smoothstep(aa.negate(), aa, front.sub(r)).toVar()
                const sweep = smoothstep(
                  aa.negate(),
                  aa,
                  nib.mul(age.mul(0.035).add(0.02)).sub(r.sub(front).abs()),
                ).toVar()
                const dots = screenInk(world.xz.mul(0.62), swept.mul(r.mul(0.65).add(0.35))).toVar()
                const paint = stroke.mul(dry.mul(0.55).add(0.45)).toVar()
                const line = max(key, sweep).toVar()
                // Fill what an enemy is about to hit, deeper where the front has passed.
                const fill = mix(0.07, swept.mul(0.24).add(0.2), loud).mul(drawn).mul(held)
                const called = loud
                  .mul(ebb(0, aa.add(0.016), r.sub(0.855).sub(rest.mul(0.13)).abs()))
                  .mul(step(drawn, 0.99))
                  .toVar()
                c.assign(mix(KEY, mix(dye, WHITE, sweep.mul(0.75)), most(paint, sweep, dots.mul(inside))))
                c.assign(mix(c, dye, loud.mul(inside).mul(max(line, dots).oneMinus())))
                c.assign(mix(c, PAPER, most(called, late.mul(0.6).mul(paint), landed.mul(inside))))
                alpha.assign(most(line, max(dots.mul(0.62).mul(drawn), fill).mul(inside), called))
                light.assign(paint.mul(0.34).add(sweep.mul(0.42)))
                If(hole.greaterThan(0), () => {
                  const lip = ebb(0.012, aa.add(0.012), r.sub(hole).abs()).toVar()
                  alpha.assign(max(lip, alpha.mul(smoothstep(hole.sub(aa), hole.add(aa), r))))
                  c.assign(mix(c, dye, lip))
                  light.assign(light.mul(step(hole, r)).add(lip.mul(0.3)))
                })
                If(ringed.and(r.greaterThanEqual(hole)).and(r.lessThan(0.855)), () => {
                  c.assign(mix(c, dye, 0.56))
                  alpha.assign(max(alpha, age.mul(0.08).add(0.23)))
                })
                const border = ebb(0.9, 1, r).toVar()
                light.mulAssign(border)
                alpha.mulAssign(border)
              })
          })
          .Else(() => {
            const time = clock.mul(0.65).add(seed).toVar()
            const { bend, n, detail, f, radius } = churn(flow, p, r, seed, time)
            If(mode.lessThan(5.5), () => {
              // White water: bubbles in soft rafts, thickest where it lands and torn
              // open at the rim. It is lit, but gives no light of its own.
              const raft = p
                .mul(0.21)
                .add(vec2(seed.mul(0.37), time.mul(-0.12)))
                .toVar()
              const lace = flow
                .sample(raft)
                .r.mul(0.55)
                .add(flow.sample(raft.mul(2.9).add(0.3)).r.mul(0.45))
              const body = ebb(0.35, 0.95, radius).toVar()
              const froth = smoothstep(body.mul(-0.34).add(0.68), body.mul(-0.3).add(0.92), lace).toVar()
              c.assign(mix(dye.mul(0.62), vec3(0.86, 0.95, 0.98), froth.mul(0.65).add(0.35)))
              alpha.assign(ebb(0.62, 0.95, radius).mul(froth.mul(0.72).add(0.22)))
            })
              .ElseIf(mode.lessThan(6.5), () => {
                const rim = r.add(f.sub(0.5).mul(0.23)).sub(0.83).abs().toVar()
                const wake = exp(rim.sub(0.056).abs().mul(-57))
                  .mul(smoothstep(0.3, 0.64, n))
                  .mul(0.33)
                const wave = exp(rim.mul(-39)).add(wake).toVar()
                const stroke = exp(rim.sub(0.035).abs().mul(-85)).toVar()
                c.assign(mix(dye.add(wave.mul(0.45)), vec3(0.075, 0.045, 0.13), stroke.mul(0.76)))
                alpha.assign(wave.mul(0.93).add(stroke.mul(0.45)))
                light.assign(wave.add(exp(rim.mul(-11)).mul(0.29)))
              })
              .ElseIf(mode.lessThan(7.5), () => {
                const veins = flow.sample(p.mul(0.42).add(bend.mul(0.046)).add(seed)).g
                const melt = pow(veins, 6).mul(f.add(0.3)).toVar()
                const body = ebb(0.15, 0.96, radius).toVar()
                c.assign(mix(vec3(0.095, 0.054, 0.085), dye.mul(1.22), melt))
                light.assign(body.mul(melt).mul(age.negate().add(1.1)))
                alpha.assign(body.mul(melt.mul(0.5).add(0.5)))
              })
              .ElseIf(mode.greaterThan(9.5), () => {
                // Transient fields remain legible above the pigment beneath them.
                // The edge marks the gameplay radius, including over deformed tiles.
                const theta = atan(p.y, p.x).toVar()
                If(mode.lessThan(11.5), () => {
                  const rim = exp(r.sub(0.855).abs().mul(-83)).toVar()
                  const inside = ebb(0.81, 0.865, r)
                  const veins = flow.sample(p.mul(0.44).add(bend.mul(0.24)).add(time.mul(0.032))).g
                  const stem = theta.mul(6).add(r.mul(3.6)).add(bend.x.mul(0.82)).sub(time.mul(0.42))
                  const branches = pow(sin(stem).abs().oneMinus(), 4)
                    .mul(smoothstep(0.08, 0.6, r))
                    .add(
                      pow(veins, 4)
                        .mul(smoothstep(0.27, 0.63, n))
                        .mul(0.53),
                    )
                    .toVar()
                  const charge = pow(max(0, sin(r.mul(13).sub(clock.mul(3.6)).add(f.mul(1.1)))), 4)
                  const lit = mix(dye.mul(0.83), vec3(0.8, 1, 0.85), rim.mul(0.85).add(branches.mul(0.65)))
                  const cover = inside
                    .mul(branches.mul(0.18).add(charge.mul(0.22)).add(0.14))
                    .add(rim.mul(0.97))
                    .toVar()
                  const key = exp(r.sub(0.895).abs().mul(-70)).toVar()
                  c.assign(mix(lit, KEY, key))
                  alpha.assign(max(cover, key.mul(0.8)))
                  light.assign(cover.mul(rim.mul(0.85).add(0.23)).mul(key.oneMinus()))
                })
                  .ElseIf(mode.greaterThan(14.5), () => {
                    // Veins bifurcate along a curved radial stem as the roots spread.
                    const branch = theta.mul(7).add(r.mul(2.2)).add(bend.x.mul(1.1)).add(seed).toVar()
                    const stem = sin(branch).abs()
                    const fork = sin(branch.add(sin(r.mul(13)).abs().mul(0.67)))
                      .abs()
                      .toVar()
                    const sap = exp(stem.mul(-11))
                      .add(exp(fork.mul(-17)).mul(0.55))
                      .toVar()
                    const leaf = pow(max(0, fork.sub(0.14).abs().oneMinus()), 12)
                      .mul(smoothstep(0.44, 0.67, f))
                      .toVar()
                    const reach = smoothstep(0.03, 0.3, r)
                      .mul(ebb(0.45, 0.96, radius))
                      .toVar()
                    c.assign(mix(vec3(0.035, 0.094, 0.033), dye, clamp(sap.add(leaf).add(0.19), 0, 1)))
                    alpha.assign(reach.mul(sap.mul(0.53).add(leaf.mul(0.3)).add(0.34)))
                    light.assign(reach.mul(sap.mul(0.41).add(leaf.mul(0.4))))
                  })
                  .ElseIf(mode.greaterThan(13.5), () => {
                    // Six primary ice fractures with fine, angled side growth.
                    const spine = sin(theta.mul(3).add(seed).add(detail.sub(0.5).mul(0.14)))
                      .abs()
                      .mul(r)
                      .toVar()
                    const shards = sin(r.sub(spine.mul(0.55)).mul(39).add(n.mul(2))).abs()
                    const ice = exp(spine.mul(-34))
                      .add(exp(shards.mul(-9).sub(spine.mul(6))).mul(0.71))
                      .toVar()
                    const facets = flow.sample(p.mul(0.49).add(seed)).g.toVar()
                    const body = ebb(0.55, 0.97, r.add(f.sub(0.5).mul(0.31))).toVar()
                    const pale = clamp(ice.add(facets.mul(0.56)).add(0.24), 0, 1)
                    c.assign(mix(dye.mul(0.47), vec3(0.88, 0.98, 1), pale))
                    alpha.assign(body.mul(facets.mul(0.31).add(ice.mul(0.34)).add(0.37)))
                    light.assign(body.mul(ice.mul(0.51).add(pow(facets, 5).mul(0.22))))
                  })
                  .Else(() => {
                    // Conductive blast, fracturing outward along narrow radial seams.
                    const veins = flow.sample(p.mul(0.44).add(bend.mul(0.24)).add(time.mul(0.032))).g
                    const bright = pow(veins, 3)
                    const a = theta.add(n.sub(0.5).mul(0.42)).add(detail.sub(0.5).mul(0.19))
                    const seam = a.mul(2.864789).add(0.5).toVar()
                    const vein = fract(seam).sub(0.5).abs().toVar()
                    const fork = fract(seam.add(sin(r.mul(11).add(seed)).mul(0.38)))
                      .sub(0.5)
                      .abs()
                    const k = exp(vein.mul(-45))
                      .add(exp(vein.mul(-11)).mul(0.39))
                      .add(
                        exp(fork.mul(-61))
                          .mul(0.48)
                          .mul(smoothstep(0.25, 0.51, r)),
                      )
                      .toVar()
                    const shock = ebb(0.56, 0.99, r.add(detail.sub(0.5).mul(0.63))).toVar()
                    c.assign(mix(dye, WHITE, min(1, k.mul(0.74))))
                    alpha.assign(shock.mul(min(1, k.add(bright.mul(0.48)))))
                    light.assign(shock.mul(k).mul(age.mul(0.95).oneMinus()))
                  })
              })
              .Else(() => {
                // An inward spiral with a dark eye.
                const theta = atan(p.y, p.x).add(radius.mul(5)).add(time.mul(4)).toVar()
                const whirl = flow.sample(vec2(cos(theta), sin(theta)).mul(r).add(seed)).r.toVar()
                const spiral = smoothstep(0.28, 0.7, whirl)
                  .mul(smoothstep(0.08, 0.43, r))
                  .toVar()
                const pull = sin(theta.mul(3).add(whirl.mul(4)))
                  .mul(0.5)
                  .add(0.5)
                const stream = pow(pull, 4).mul(spiral).toVar()
                const eye = exp(r.sub(0.205).add(bend.x.mul(0.047)).abs().mul(-44)).toVar()
                c.assign(
                  mix(vec3(0.018, 0.008, 0.045), dye, spiral).add(
                    vec3(0.55, 0.44, 0.71).mul(stream.add(eye)),
                  ),
                )
                alpha.assign(ebb(0.42, 0.98, radius))
                light.assign(alpha.mul(spiral.mul(0.42).add(stream).add(eye.mul(0.72))))
              })
            const border = ebb(0.9, 1, r).toVar()
            light.mulAssign(border)
            alpha.mulAssign(border)
          })
        If(warns, () => {
          // The pen runs round the edge as a warning is drawn. It goes in flakes.
          If(drawn.lessThan(1), () => {
            const round = atan(offset.x, offset.y).abs().mul(0.3).div(3.14159)
            fade.mulAssign(smoothstep(0, 0.25, drawn.mul(1.3).sub(round)))
          })
          If(stay.y.greaterThanEqual(0), () => {
            const grain = flow
              .sample(world.xz.mul(0.31).add(seed.mul(0.07)))
              .level(0)
              .r.toVar()
            fade.mulAssign(ebb(grain.sub(0.12), grain.add(0.03), going.mul(1.15).sub(0.1)))
            fade.mulAssign(ebb(0.75, 1, going))
          })
        }).Else(clear)
      })
    return vec4(c.mul(alpha.add(light)), min(1, alpha)).mul(fade)
  })
}
const decalNodes = (sources: Sources, past: boolean): Partial<NodeMaterial> => {
  const look: Shade = attribute('data', 'vec4'),
    cut: Shade = attribute('cut', 'vec4')
  const across = standing.element(0)
  const place = vec4(standing.element(3).xz, across.xz.div(dot(across.xyz, across.xyz)))
  const seen = varying(laid(sources.elevation)(positionGeometry, standing, look, cut))
  const clip = project(vec4(seen, 1))
  return {
    vertexNode: past ? look.x.equal(LOCATOR).select(clip, vec4(2, 2, 2, 1)) : clip,
    fragmentNode: decal(sources, past)(
      seen,
      flat(look),
      flat(cut),
      flat(place),
      flat(attribute('life', 'vec2')),
      varying(tinted),
    ),
  }
}

// Light, snow, fire and smoke in the air, on squares that face the camera.
// `height` is how far a point hangs above the floor, and `world` where it is.
export const sprite = ({ flow, clock }: Pick<Sources, 'flow' | 'clock'>) =>
  Fn(([st, look, dye, height, world]: [Shade, Shade, Shade, Shade, Shade]) => {
    const { x: mode, y: age, w: seed } = look
    const p = st.mul(2).sub(1).toVar()
    const r = length(p).toVar()
    const c = dye.toVar(),
      alpha = float(1).toVar(),
      light = float(0).toVar(),
      fade = look.z.toVar()
    If(mode.greaterThan(15.5), () => {
      // Fold into one of six arms, then add paired side branches.
      const angle = atan(p.y, p.x).add(0.523599).mod(1.047198).sub(0.523599).toVar()
      const arm = r.mul(vec2(cos(angle), sin(angle).abs())).toVar()
      const fork = arm.y.sub(arm.x.sub(0.43).mul(0.87)).abs()
      const twig = arm.y.sub(arm.x.sub(0.66).mul(0.87)).abs()
      const line = min(arm.y, min(fork.add(max(0, arm.y.sub(0.21))), twig.add(max(0, arm.y.sub(0.14)))))
      const aa = max(0.024, fwidth(r).mul(0.56))
      alpha.assign(ebb(0.024, aa.add(0.04), line).mul(ebb(0.78, 1, r)))
      c.assign(vec3(0.82, 0.97, 1))
      light.assign(alpha.mul(0.15).add(exp(r.mul(r).mul(-4)).mul(0.11)))
    })
      .ElseIf(mode.lessThan(0.5), () => {
        // Light diffraction and a short white core.
        const q = r.mul(r).toVar()
        const f = exp(q.mul(-5)).toVar()
        // A four-point glint inside the soft falloff reads like the HUD sparks.
        const ray = p.abs()
        const star = ebb(0.21, 0.27, ray.x.add(ray.y).add(ray.x.mul(ray.y).mul(10))).toVar()
        light.assign(
          f
            .mul(0.39)
            .add(exp(q.mul(-25)).mul(0.92))
            .add(star.mul(0.62)),
        )
        c.addAssign(exp(q.mul(-18)))
        alpha.assign(f.mul(0.36).add(star.mul(0.34)))
      })
      .ElseIf(mode.lessThan(1.5), () => {
        const ray = p.abs().toVar()
        const f = exp(p.x.mul(p.x).mul(-3.5).sub(ray.y.mul(18))).toVar()
        const spike = exp(ray.x.mul(-135).sub(ray.y.mul(4))).toVar()
        c.addAssign(f.add(spike.mul(0.4)))
        light.assign(
          f
            .mul(2.65)
            .add(spike)
            .mul(ebb(0.78, 1, r)),
        )
        alpha.assign(f.mul(0.35))
      })
      .ElseIf(mode.greaterThan(8.5), () => {
        // A broad foot feeds thinner tongues, curling as buoyancy takes over.
        const u = st.y
        const wind = vec2(seed, clock.mul(-0.91)).toVar()
        const gas = flow.sample(p.mul(vec2(0.71, 0.39)).add(wind)).toVar()
        const curl = gas.r
          .sub(0.5)
          .mul(u.add(0.32))
          .add(
            sin(clock.mul(4).add(seed).add(u.mul(5)))
              .mul(0.12)
              .mul(u),
          )
          .toVar()
        const tongue = flow.sample(vec2(p.x.add(curl), u).mul(vec2(1.26, 0.75)).add(wind.mul(1.38))).r
        const wisps = flow.sample(p.mul(vec2(2.1, 1.02)).add(wind.mul(1.82)).add(gas.ba.mul(0.11))).r
        const fuel = tongue
          .sub(0.5)
          .mul(1.19)
          .add(gas.r.sub(0.5).mul(0.61))
          .add(wisps.sub(0.5).mul(0.73))
          .add(0.93)
          .sub(p.x.add(curl).abs().mul(1.07))
          .sub(u.mul(0.89))
        const base = smoothstep(0.02, 0.17, u).mul(ebb(0.59, 0.99, u))
        const heat = fuel
          .add(0.12)
          .mul(base)
          .mul(ebb(0.78, 0.98, p.x.abs()))
          .toVar()
        // Or a flame that was worked out, which has thinner sides to begin with.
        If(simFlames.value.greaterThan(0), () => {
          heat.assign(
            blaze
              .heat(st, seed)
              .mul(smoothstep(0, 0.07, u))
              .mul(1.2),
          )
        })
        heat.subAssign(fade.oneMinus().mul(0.4))
        c.assign(plates(heat.mul(1.22), halftone(p.mul(vec2(3.1, 5)).add(seed))))
        alpha.assign(plateEdge(heat))
        fade.assign(smoothstep(0, 0.3, fade))
      })
      .Else(() => {
        const time = clock.mul(0.65).add(seed).toVar()
        const { drift, bend, q, n, f, radius } = churn(flow, p, r, seed, time)
        If(mode.lessThan(3.5), () => {
          // A flame front cools plate by plate, then breaks into a key line.
          const wisps = flow.sample(p.mul(vec2(2, 1.1)).add(drift.mul(1.8)).add(bend.mul(0.48))).r
          const turbulence = f.sub(0.5).mul(1.98).add(wisps.sub(0.5).mul(0.57))
          const fuel = clamp(r.negate().add(0.91).mul(1.31).add(turbulence).sub(age.mul(1.39)), 0, 1)
          const heat = fuel
            .mul(ebb(0.72, 0.98, r))
            .sub(fade.oneMinus().mul(0.5))
            .toVar()
          c.assign(plates(heat, halftone(p.mul(5).add(seed))))
          alpha.assign(plateEdge(heat))
          fade.assign(smoothstep(0, 0.3, fade))
        }).Else(() => {
          // Billowing, backlit dust.
          const upstream = flow.sample(q.add(vec2(-0.052, 0.071))).r
          const lit = n.add(0.4).sub(upstream).add(p.y.mul(0.25)).sub(p.x.mul(0.16))
          const scatter = smoothstep(0.1, 0.82, lit)
          const glow = max(0, age.mul(3).oneMinus()).mul(r.oneMinus())
          c.assign(dye.mul(scatter.mul(1.13).add(0.31)).add(vec3(1, 0.53, 0.24).mul(glow)))
          const thick = exp(max(0, radius.negate().add(0.77)).mul(-3.1)).oneMinus()
          const border = ebb(0.9, 1, r)
          alpha.assign(thick.mul(smoothstep(0.18, 0.65, f)).mul(border))
          alpha.mulAssign(bulk.clear(world))
        })
      })
    const rgb = c.mul(alpha.add(light)).toVar()
    const bright = mode.lessThan(1.5).toVar()
    If(bright, () => {
      // Keep a white pin at the source. Compress the surrounding halo
      // before it blends over the paving, even on overlapping casts.
      const peak = most(rgb.r, rgb.g, rgb.b).toVar()
      rgb.divAssign(max(0, peak.sub(0.38)).mul(0.62).add(1))
      alpha.assign(max(alpha, min(0.82, peak.mul(0.48))))
    })
    // Feather the intersection of a camera-facing plume with the ground.
    return vec4(rgb, min(1, alpha))
      .mul(fade)
      .mul(smoothstep(-0.02, bright.select(0.2, 0.36), height))
  })
const spriteNodes = (sources: Sources): Partial<NodeMaterial> => {
  const { floorAt } = floorOn(sources.elevation)
  const p = varying(standing.mul(vec4(positionGeometry, 1)).xyz)
  return {
    vertexNode: project(vec4(p, 1)),
    fragmentNode: sprite(sources)(
      varying(uv()),
      flat(attribute('data', 'vec4')),
      varying(tinted),
      varying(p.y.sub(floorAt(p.xz))),
      p,
    ),
  }
}

// A molten boulder.
export const magma = (flow: Shade) =>
  Fn(([local]: [Shade]) => {
    const out = normalize(local).toVar()
    const d = pow(out.abs(), vec3(5)).toVar()
    const f = flow
      .sample(local.yz.mul(0.23))
      .rgb.mul(d.x)
      .add(flow.sample(local.xz.mul(0.23)).rgb.mul(d.y))
      .add(flow.sample(local.xy.mul(0.23)).rgb.mul(d.z))
      .div(d.x.add(d.y).add(d.z))
      .toVar()
    // Plates of crust split by molten seams, lit hotter underneath.
    const under = dot(out, normalize(vec3(0.31, 0.76, 0.57)))
      .mul(-0.5)
      .add(0.5)
    const melt = smoothstep(0.3, 0.95, f.g).mul(0.75).add(f.r.sub(0.5).mul(0.5)).add(under.mul(0.34)).toVar()
    return vec4(plates(melt, halftone(local.xy.mul(4).add(local.z.mul(2)))), 1)
  })
const magmaNodes = (flow: Shade): Partial<NodeMaterial> => {
  const local = positionGeometry
  const lump = sin(local.y.mul(8).add(local.x.mul(6))).mul(cos(local.z.mul(11)))
  return {
    vertexNode: project(standing.mul(vec4(local.mul(lump.mul(0.1).add(1)), 1))),
    fragmentNode: magma(flow)(varying(local)),
  }
}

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
  level = new T.Quaternion().setFromAxisAngle(east, -Math.PI * 0.5)
const twist = new T.Quaternion(),
  forward = new T.Vector3(0, 0, 1)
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
  private attrs = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  readonly fields = new GroundFields()
  readonly lighting = new SpellLights()
  readonly mirror = new WaterMirror()
  readonly backdrop = new Backdrop()
  private uniforms = {
    elevation: texture(new T.Texture()) as Shade,
    flow: texture((noise ??= flowTexture())) as Shade,
    seal: texture((sigil ??= glyphs())) as Shade,
    clock: uniform(0) as Shade,
    ...floorPages,
  }
  private ground: T.InstancedMesh
  private mesh: T.InstancedMesh
  // Under the spells, and on top of all of them.
  private marks: FloorMarks
  private notes: FloorMarks
  private camera = new T.Quaternion()
  // Whether any smoke was asked for in this frame.
  smoky = false
  // And any flame.
  burning = false
  private ribbons: Ribbons
  readonly breakers: Breakers
  readonly surfaces: SpellSurfaces
  readonly emitters: readonly T.Object3D[]
  private stone: T.InstancedMesh
  constructor(root: T.Group) {
    const { uniforms } = this
    const pools = {
      ...this.mirror.uniforms,
      sources: this.lighting.sources as Shade,
      radiance: this.lighting.radiance as Shade,
      ...this.fields.waves.uniforms,
      ...this.backdrop.uniforms,
      footprints: texture(this.fields.texture) as Shade,
      garden: texture(this.fields.garden) as Shade,
      elevation: uniforms.elevation,
      flow: uniforms.flow,
      clock: uniforms.clock,
      ...floorPages,
      glazed,
    }
    this.ground = new T.InstancedMesh(
      new T.PlaneGeometry(2, 2, 4, 4),
      new Stamped(pools, {
        ...groundNodes(pools),
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        ...onPaving,
      }),
      64,
    )
    this.ground.renderOrder = 6
    this.ground.frustumCulled = false
    this.ground.visible = false
    this.ground.onBeforeRender = this.backdrop.before(() => this.fields.flooded)
    this.mesh = new T.InstancedMesh(
      plane.clone(),
      new Stamped(uniforms, {
        ...spriteNodes(uniforms),
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
      }),
      capacity,
    )
    // Both batches of marks are drawn by one shader, built once.
    const here = decalNodes(uniforms, false),
      beyond = decalNodes(uniforms, true)
    const drawing = { uniforms, nodes: (past: boolean) => (past ? beyond : here) }
    this.marks = new FloorMarks(drawing, 244, 7, true)
    this.notes = new FloorMarks(drawing, 96, 13)
    this.ribbons = new Ribbons(uniforms, this.backdrop)
    this.breakers = new Breakers(uniforms, this.backdrop)
    this.surfaces = new SpellSurfaces(root, uniforms.flow, this.backdrop)
    this.stone = new T.InstancedMesh(
      new T.IcosahedronGeometry(1, 3),
      new Stamped(uniforms, magmaNodes(uniforms.flow)),
      32,
    )
    this.mesh.geometry.setAttribute('data', this.attrs)
    this.mesh.setColorAt(0, color)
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
    heat.begin(t)
    this.smoky = this.burning = false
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
      const orient = rotation ? q.setFromAxisAngle(up, rotation).multiply(level) : level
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
    if (mode === 'smoke') this.smoky = true
    if (mode === 'ember') this.burning = true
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
// A stroke through the air. `coord` runs along it and from one side to the
// other, `col` holds its color and strength, and `style` which brush drew it.
export const ribbon = ({ flow, clock }: Pick<Sources, 'flow' | 'clock'>, backdrop: Backdrop['uniforms']) => {
  const { airborne, swell } = waterShader(backdrop)
  return Fn(([world, col, coord, style]: [Shade, Shade, Shade, Shade]) => {
    const d = coord.y
    const edge = d.abs().toVar()
    const spread = fwidth(d).toVar()
    const out = vec4(0).toVar()
    const is = (brush: Brush): Shade =>
      style.greaterThan(brushes[brush] - 0.5).and(style.lessThan(brushes[brush] + 0.5))
    const core = exp(edge.mul(-22)).toVar()
    // Threads of noise that run along the stroke, and how far a point is from
    // the bent middle of it.
    const spun = () => {
      const st = coord
        .mul(vec2(2.6, 0.33))
        .sub(vec2(clock.mul(1.32), clock.mul(0.26)))
        .toVar()
      const a = flow.sample(st).toVar()
      const b = flow.sample(st.mul(vec2(1.6, 2.2)).add(a.r.mul(0.45))).toVar()
      const turb = a.r.sub(0.5).mul(0.78).add(b.r.sub(0.5).mul(0.43)).toVar()
      const ridge = d.add(turb.mul(0.75)).abs().toVar()
      return { st, a, b, turb, ridge, mask: ebb(0.64, 0.97, edge) }
    }
    If(style.greaterThan(brushes.discharge - 0.5), () => {
      // A white-hot channel, ionized violet sheath and soft scatter.
      // Keep a subpixel filament visible as the camera pulls away.
      const pixel = clamp(spread.mul(0.52), 0.014, 0.46)
      const wire = ebb(0.03, pixel.add(0.048), edge)
      const sheath = exp(edge.mul(-12)).toVar()
      const scatter = exp(edge.mul(-4))
        .mul(ebb(0.72, 1, edge))
        .toVar()
      const arc = mix(vec3(0.14, 0.064, 0.42), col.rgb, 0.24)
        .mul(scatter)
        .add(
          mix(col.rgb, vec3(0.54, 0.46, 1), 0.38)
            .mul(sheath)
            .mul(1.1),
        )
        .add(vec3(1.48, 1.52, 1.67).mul(wire))
      out.assign(vec4(arc, min(1, scatter.mul(1.35).add(sheath))).mul(col.a))
    })
      .ElseIf(is('fire'), () => {
        const { st, b, turb, ridge, mask } = spun()
        const lick = flow
          .sample(st.mul(vec2(0.88, 4)).add(turb))
          .g.sub(0.46)
          .mul(0.29)
        const fuel = clamp(turb.mul(1.15).sub(ridge).add(core.mul(0.29)).add(lick).add(0.74), 0, 1)
        // Burn away at the edges instead of turning transparent.
        const heat = fuel.mul(mask).sub(b.g.mul(0.22).add(0.38).mul(col.a.oneMinus())).toVar()
        const flame = plates(heat, halftone(vec2(coord.x.mul(9), d.mul(2))))
        out.assign(
          vec4(flame, 1)
            .mul(plateEdge(heat))
            .mul(smoothstep(0, 0.3, col.a)),
        )
      })
      .ElseIf(is('wave'), () => {
        // A rope of water, rounded across its width and pulled along it.
        const lean = vec2(dFdx(d), dFdy(d)).toVar()
        const across = lean.mul(inverseSqrt(dot(lean, lean).add(1e-9)))
        const run = coord
          .mul(vec2(0.5, 0.085))
          .sub(vec2(clock.mul(0.9), clock.mul(0.04)))
          .toVar()
        const a = flow.sample(run).toVar()
        const b = flow.sample(run.mul(vec2(2.1, 1.7)).add(a.r.mul(0.02))).toVar()
        const torn = a.r.mul(0.3).add(0.7).toVar()
        const body = edge.div(torn).toVar()
        const cut = max(fwidth(body).mul(0.8), 0.02)
        const cover = ebb(cut.oneMinus(), 1, body).toVar()
        Discard(cover.lessThanEqual(0))
        const bow = clamp(d.div(torn), -0.96, 0.96).toVar()
        const deep = sqrt(bow.mul(bow).oneMinus()).toVar()
        const { slope } = swell(vec2(coord.x.mul(2.4).sub(clock.mul(5)), d.mul(1.5)), float(0), clock.mul(2))
        const facing = normalize(vec3(across.mul(bow).mul(0.9).add(slope.mul(2.2)), deep.add(0.18)))
        const n = cameraWorldMatrix.mul(vec4(facing, 0)).xyz
        const foam = smoothstep(0.6, 0.86, b.r.mul(0.6).add(a.r.mul(0.4)).add(body.mul(0.14))).mul(0.6)
        const pale = smoothstep(0.75, 1, min(col.r, min(col.g, col.b)))
        const white = mix(foam, 1, pale.mul(0.5)).mul(0.85)
        const water = airborne(
          n,
          normalize(cameraPosition.sub(world)),
          col.rgb,
          deep.mul(1.05).add(0.6),
          white,
        ).toVar()
        out.assign(
          vec4(water.rgb, 1)
            .mul(water.a)
            .mul(cover)
            .mul(col.a)
            .mul(smoothstep(0, 0.1, coord.x))
            .mul(ebb(0, 0.13, coord.x.sub(0.76).sub(b.r.mul(0.2)))),
        )
      })
      .Else(() => {
        const glow = pow(max(0, edge.oneMinus()), 3).toVar()
        const halo = exp(edge.mul(-4.5))
        const c = col.rgb
          .mul(glow.add(core.mul(0.46)).add(halo.mul(0.38)))
          .add(core.mul(1.26))
          .toVar()
        const alpha = glow.toVar()
        If(is('beam'), () => {
          const { a, turb, ridge } = spun()
          const thread = exp(d.sub(turb.mul(1.4)).abs().mul(-17))
          const plasma = glow
            .mul(a.r.mul(0.7).add(0.46))
            .add(exp(ridge.mul(-6)).mul(0.39))
            .add(thread.mul(0.44))
            .toVar()
          const ray = exp(edge.mul(-9)).mul(a.g.mul(0.35).add(0.73))
          c.assign(col.rgb.mul(plasma).add(vec3(0.94, 0.79, 1.12).mul(ray.add(core).add(plasma.mul(0.08)))))
          alpha.assign(clamp(plasma, 0, 1))
        }).ElseIf(is('leaf'), () => {
          const { ridge, mask } = spun()
          const blade = max(0, ridge.oneMinus()).toVar()
          const veins = sin(coord.x.mul(39).sub(ridge.mul(6))).abs()
          const sap = exp(ridge.mul(-23)).add(exp(veins.mul(-8)).mul(0.31).mul(blade))
          alpha.assign(smoothstep(0.12, 0.28, blade).mul(mask))
          c.assign(
            mix(vec3(0.028, 0.18, 0.08), col.rgb, blade)
              .add(vec3(0.57, 0.8, 0.32).mul(sap))
              .add(col.rgb.mul(0.39).mul(exp(ridge.sub(0.52).abs().mul(-14))))
              .mul(alpha),
          )
        })
        // Outline the sides of broad strokes, leaving fine electrical arcs intact.
        const accent = ebb(0.06, 0.18, spread).toVar()
        const ink = accent.mul(smoothstep(0.48, 0.8, edge)).mul(ebb(0.84, 0.99, edge))
        const highlight = accent.mul(ebb(0.018, 0.045, d.add(0.32).abs()))
        const inked = mix(c, vec3(0.045, 0.03, 0.09).mul(alpha), ink.mul(0.8))
        const lit = inked.add(vec3(0.95, 0.95, 0.82).mul(highlight).mul(alpha).mul(0.47))
        out.assign(vec4(lit, alpha).mul(col.a))
      })
    return out
  })
}

// A strip shares its two vertices at every joint. Preserve the pen width
// around bends even when a strand travels almost directly into the camera.
class Ribbons {
  eye = new T.Vector3()
  private geometry = new T.BufferGeometry()
  private count = 0
  private indexCount = 0
  private wet = false
  private data = new T.InterleavedBuffer(new Float32Array(24576 * 10), 10)
  private indices = new T.BufferAttribute(new Uint16Array(24576 * 3), 1)
  mesh: T.Mesh
  constructor(uniforms: Sources, backdrop: Backdrop) {
    this.mesh = new T.Mesh(
      this.geometry,
      new Stamped(
        { ...uniforms, ...backdrop.uniforms },
        {
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
          side: T.DoubleSide,
          forceSinglePass: true,
          vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(positionGeometry, 1)),
          fragmentNode: ribbon(uniforms, backdrop.uniforms)(
            varying(positionGeometry),
            varying(attribute('shade', 'vec4')),
            varying(uv()),
            varying(attribute('brush', 'float')),
          ),
        },
      ),
    )
    this.geometry.setIndex(this.indices)
    this.geometry.setAttribute('position', new T.InterleavedBufferAttribute(this.data, 3, 0))
    this.geometry.setAttribute('uv', new T.InterleavedBufferAttribute(this.data, 2, 3))
    this.geometry.setAttribute('shade', new T.InterleavedBufferAttribute(this.data, 4, 5))
    this.geometry.setAttribute('brush', new T.InterleavedBufferAttribute(this.data, 1, 9))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 11
    this.mesh.onBeforeRender = backdrop.before(() => this.wet)
  }
  reset() {
    this.count = this.indexCount = 0
    this.wet = false
    this.mesh.visible = false
  }
  strip(path: T.Vector3[], width: number, c: string, amount: number, taper: Taper, style: Brush) {
    const n = path.length
    if (this.count + 2 * n > this.data.count || amount < 0.01 || width <= 0.001) return
    const col = srgbColor(c)
    const { eye } = this
    const brush = brushes[style]
    if (style === 'wave') this.wet = true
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
