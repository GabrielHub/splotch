import {
  Box2,
  CanvasTexture,
  Color,
  CustomBlending,
  DataTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  MaxEquation,
  Mesh,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RenderTarget,
  RGBAFormat,
  RGFormat,
  SRGBColorSpace,
  SrcAlphaFactor,
  Texture,
  Vector2,
  Vector4,
  ZeroFactor,
  type BufferGeometry,
} from 'three'
import {
  attribute,
  clamp,
  Fn,
  length,
  max,
  mix,
  positionGeometry,
  pow,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { compiled, lens, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'
import { RECIPES, type Block, type Paint } from './model.ts'
import { reagent } from './alchemy.ts'
import { outline, REACH } from './footprint.ts'
import { floorCards } from './floorCards'
import { FLOOR_CELLS } from './floorCast.ts'
import type { Place } from './systems/tower'
import { FIELD } from './sunlight.ts'
import { homeX, homeZ } from './terrain.ts'

const TAU = Math.PI * 2
const CENTER = (FLOOR_CELLS - 1) / 2
const MAX_STAMPS_PER_FRAME = 3
const UPLOAD_INTERVAL = 1 / 20
const FIRST_CUT = 512

// Ink on the paving should stay as crisp as the hatching drawn over it.
// Phones and tablets keep the smaller sheets to save memory.
const roomy = () => !matchMedia('(pointer: coarse)').matches

// A sheet that is drawn once can stay in main memory, with `once`. Handing a
// large one back from the graphics chip stops the screen for a third of a second
// on a weak one.
function surface(size: number, mips = false, once = false) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: once })!
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.flipY = false
  if (!mips) {
    map.generateMipmaps = false
    map.minFilter = LinearFilter
  }
  return { ctx, map }
}

function poly(ctx: CanvasRenderingContext2D, points: number[], fill: string) {
  ctx.fillStyle = fill
  ctx.beginPath()
  for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
  ctx.closePath()
  ctx.fill()
}

// Reusable scratch buffers for batched Canvas2D path submission in stamp() / residue().
const corner = new Vector2()
const cleared = new Color()
const bufA: number[] = []
const bufB: number[] = []
const bufC: number[] = []
const bufD: number[] = []
const bufE: number[] = []

function fillPolys(ctx: CanvasRenderingContext2D, verts: number[], stride: number, fill: string) {
  if (!verts.length) return
  ctx.fillStyle = fill
  ctx.beginPath()
  for (let i = 0; i < verts.length; i += stride) {
    ctx.moveTo(verts[i], verts[i + 1])
    for (let j = 2; j < stride; j += 2) ctx.lineTo(verts[i + j], verts[i + j + 1])
    ctx.closePath()
  }
  ctx.fill()
}

function fillDiscs(ctx: CanvasRenderingContext2D, circles: number[], fill: string) {
  if (!circles.length) return
  ctx.fillStyle = fill
  ctx.beginPath()
  for (let i = 0; i < circles.length; i += 3) {
    const x = circles[i],
      y = circles[i + 1],
      r = circles[i + 2]
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, TAU)
  }
  ctx.fill()
}

function pushRotPoly3(
  out: number[],
  cs: number,
  sn: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  out.push(
    x0 * cs - y0 * sn,
    x0 * sn + y0 * cs,
    x1 * cs - y1 * sn,
    x1 * sn + y1 * cs,
    x2 * cs - y2 * sn,
    x2 * sn + y2 * cs,
  )
}

function pushRotPoly4(
  out: number[],
  cs: number,
  sn: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
) {
  out.push(
    x0 * cs - y0 * sn,
    x0 * sn + y0 * cs,
    x1 * cs - y1 * sn,
    x1 * sn + y1 * cs,
    x2 * cs - y2 * sn,
    x2 * sn + y2 * cs,
    x3 * cs - y3 * sn,
    x3 * sn + y3 * cs,
  )
}

// Identical impacts leave identical marks for both players, including on a replay.
export function noise(seed: number) {
  let n = (seed * 2147483647) | 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}

function crest(ctx: CanvasRenderingContext2D, ink: string, paper: string) {
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    poly(ctx, [0.73, 0.17, 1, -0.02, 0.88, 0.2, 0.56, 0.52, 0.72, 0.2], ink)
    poly(ctx, [0.48, 0.71, 0.68, 0.36, 0.91, 0.25, 0.72, 0.56], ink)
    poly(ctx, [0.59, 0.2, 0.63, -0.45, 0.98, -0.87, 0.84, -0.31], ink)
    ctx.restore()
  }
  poly(
    ctx,
    [
      -0.75, -0.32, -0.51, -0.28, -0.23, -0.68, -0.06, -0.48, 0.66, -1.05, 0.52, -0.29, 0.73, -0.44, 0.56,
      0.34, 0.09, 0.8, -0.45, 0.48,
    ],
    ink,
  )
  poly(ctx, [-0.52, -0.19, 0.48, -0.3, 0.4, 0.23, 0.1, 0.51, -0.32, 0.27], paper)
  poly(
    ctx,
    [-0.48, -0.08, -0.18, 0.07, -0.03, -0.07, 0.1, 0.07, 0.4, -0.22, 0.12, 0.32, -0.04, 0.16, -0.19, 0.27],
    ink,
  )
  poly(ctx, [-0.18, -0.4, 0.54, -0.9, 0.13, -0.43], paper)
}

export function insignia() {
  const { ctx, map } = surface(512, true)
  ctx.fillStyle = '#101010'
  ctx.fillRect(0, 0, 512, 512)
  ctx.translate(256, 256)
  ctx.scale(235, 235)
  crest(ctx, 'white', '#101010')
  return map
}

// Read the court print. Two channels hold a grey drawing with one spot color:
// their difference is the coverage of the seal and the rest is the drawing.
export const courtPrint = Fn(([ink, spot]: [Shade, Shade]) => {
  const cover = ink.r.sub(ink.g).toVar()
  const grey = ink.g.div(max(0.01, cover.oneMinus()))
  return mix(vec3(pow(grey, 2.2)), spot, cover)
}).setLayout({
  name: 'courtPrint',
  type: 'vec3',
  inputs: [
    { name: 'ink', type: 'vec2' },
    { name: 'spot', type: 'vec3' },
  ],
})

// Baked silkscreen print on the slab tops. Keep the spawn area low contrast.
export function court(size = roomy() ? 4096 : 2048) {
  const { ctx, map } = surface(size, true, true)
  map.format = RGFormat
  map.colorSpace = NoColorSpace
  const random = noise(0.403)
  const scale = size / FIELD
  const middle = size / 2
  ctx.translate(middle, middle)
  ctx.scale(scale, scale)
  ctx.fillStyle = '#efefef'
  ctx.fillRect(-25, -25, 50, 50)
  const line = (points: number[], width: number, color: string, dashes: number[] = []) => {
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.setLineDash(dashes)
    ctx.beginPath()
    for (let j = 0; j < points.length; j += 2) ctx.lineTo(points[j], points[j + 1])
    ctx.stroke()
  }
  // A stone compass. Long enamel inlays lead the eye to the four lifts.
  for (let i = 0; i < 4; i++) {
    ctx.rotate(TAU / 4)
    for (const sign of [-1, 1]) {
      ctx.save()
      ctx.scale(sign, 1)
      line([0, 5.55, 1.93, 3.93, 4, 3.93, 4, 2.18, 5.55, 0], 0.17, '#383838')
      line([0, 5.55, 1.93, 3.93, 4, 3.93, 4, 2.18, 5.55, 0], 0.092, '#fafafa')
      line([0, 4.55, 1.95, 3.43, 3.43, 3.43, 3.43, 1.95, 4.55, 0], 0.055, '#6c6c6c')
      line([2, 3.7, 3.68, 3.7, 3.68, 2], 0.058, '#777777', [0.07, 0.115])
      line([0.36, 6.05, 1.44, 5.06, 1.44, 9.4, 1.74, 9.7, 1.74, 24], 0.07, '#979797')
      line([0.22, 6, 0.22, 24], 0.046, '#595959')
      poly(ctx, [0, 4.09, 0.34, 3.7, 0, 5.37], '#434343')
      poly(ctx, [0.07, 6.2, 0.83, 5.67, 0.4, 6.21, 0.4, 8.02], '#a2a2a2')
      poly(ctx, [0.07, 6.2, 0.44, 6.03, 0.3, 6.4], '#252525')
      poly(ctx, [0.43, 10.25, 1.13, 9.4, 1.13, 11.3, 0.43, 12.15], '#aeaeae')
      poly(ctx, [0.43, 10.25, 1.13, 9.4, 0.64, 10.34, 0.43, 12.15], '#f2f2f2')
      poly(ctx, [1.93, 3.62, 2.3, 3.27, 3.04, 3.04, 2.28, 3.1], '#f6f6f6')
      for (const n of [8.8, 13.3, 17.8, 22.3]) {
        poly(ctx, [0, n, 0.63, n - 0.42, 0, n + 0.34], '#323232')
        poly(ctx, [0, n + 0.4, 0.78, n - 0.26, 0, n + 0.88], '#858585')
      }
      ctx.restore()
    }
  }
  // Broken pen strokes at the joints. Batch per column by color so Skia keeps tight bounding boxes.
  ctx.setLineDash([])
  for (let x = -25; x < 25; x += 2) {
    const seams = new Path2D()
    const pressFill = new Path2D()
    const pressLine = new Path2D()
    const hatchLight = new Path2D()
    const hatchDark = new Path2D()
    const crackLine = new Path2D()
    const crackChip = new Path2D()
    for (let y = -25; y < 25; y += 2) {
      for (let side = 0; side < 2; side++) {
        const pressure = random() ** 2
        const p5 = 0.029 * pressure
        const p6 = 0.025 + 0.046 * pressure
        if (!side) {
          seams.moveTo(x - 0.055, y + 0.02)
          seams.lineTo(x + 0.42, y - 0.021)
          seams.lineTo(x + 1.16, y)
          seams.lineTo(x + 2.16, y - 0.014)
          seams.lineTo(x + 1.73, y + 0.017)
          seams.lineTo(x + 0.72, y + p5)
          seams.lineTo(x + 0.06, y + p6)
          seams.closePath()
          if (pressure > 0.45) {
            const a = random()
            pressFill.moveTo(x + a, y + 0.015)
            pressFill.lineTo(x + a + 0.12, y + 0.066)
            pressFill.lineTo(x + a + 0.24, y + 0.044)
            pressFill.lineTo(x + a + 0.62, y)
            pressFill.closePath()
            pressLine.moveTo(x + a + 0.09, y + 0.08)
            pressLine.lineTo(x + a + 0.24, y + 0.11)
            pressLine.lineTo(x + a + 0.86, y + 0.048)
          }
        } else {
          seams.moveTo(x + 0.02, y - 0.055)
          seams.lineTo(x - 0.021, y + 0.42)
          seams.lineTo(x, y + 1.16)
          seams.lineTo(x - 0.014, y + 2.16)
          seams.lineTo(x + 0.017, y + 1.73)
          seams.lineTo(x + p5, y + 0.72)
          seams.lineTo(x + p6, y + 0.06)
          seams.closePath()
          if (pressure > 0.45) {
            const a = random()
            pressFill.moveTo(x + 0.015, y + a)
            pressFill.lineTo(x + 0.066, y + a + 0.12)
            pressFill.lineTo(x + 0.044, y + a + 0.24)
            pressFill.lineTo(x, y + a + 0.62)
            pressFill.closePath()
            pressLine.moveTo(x + 0.08, y + a + 0.09)
            pressLine.lineTo(x + 0.11, y + a + 0.24)
            pressLine.lineTo(x + 0.048, y + a + 0.86)
          }
        }
      }
      if (random() < 0.54) {
        const count = 4 + Math.floor(random() * 9)
        for (let j = 0; j < count; j++) {
          const a = 0.065 + j * 0.073
          const length = (0.11 + random() * 0.23) * (1 - j / count)
          const p = j % 3 ? hatchLight : hatchDark
          p.moveTo(x + a, y)
          p.lineTo(x + a - length * 0.73, y + length)
          p.lineTo(x + a + 0.023, y)
          p.closePath()
        }
      }
      if (random() < 0.27) {
        const a = 0.14 + random() * 0.44
        crackLine.moveTo(x, y)
        crackLine.lineTo(x + a, y + 0.16)
        crackLine.lineTo(x + a - 0.04, y + 0.22)
        crackLine.lineTo(x + a + 0.27, y + 0.32)
        crackChip.moveTo(x + a - 0.04, y + 0.22)
        crackChip.lineTo(x + a, y + 0.16)
        crackChip.lineTo(x + a + 0.04, y + 0.17)
        crackChip.lineTo(x + a + 0.19, y + 0.15)
        crackChip.closePath()
      }
    }
    ctx.fillStyle = '#454545'
    ctx.fill(seams)
    ctx.fillStyle = '#4c4c4c'
    ctx.fill(pressFill)
    ctx.strokeStyle = '#646464'
    ctx.lineWidth = 0.018
    ctx.stroke(pressLine)
    ctx.fillStyle = '#797979'
    ctx.fill(hatchLight)
    ctx.fillStyle = '#373737'
    ctx.fill(hatchDark)
    ctx.strokeStyle = '#515151'
    ctx.lineWidth = 0.027
    ctx.stroke(crackLine)
    ctx.fillStyle = '#565656'
    ctx.fill(crackChip)
  }

  // Batch halftone stipple dots into shared paths instead of 25k individual fills.
  ctx.fillStyle = 'rgba(36,36,36,.38)'
  ctx.beginPath()
  let dots = 0
  for (let j = -160; j <= 160; j++) {
    const y = j * 0.154
    const sy = 0.48 * y + Math.sin(0.63 * y)
    const cy = -0.79 * y
    const ox = 0.5 * (j % 2)
    const y2 = y * y
    for (let i = -160; i <= 160; i++) {
      const x = (i + ox) * 0.154
      const strength = Math.sin(0.87 * x + sy) * Math.cos(0.21 * x + cy)
      if (strength > 0.42) {
        const r = (x * x + y2 < 16 ? 0.037 : 0.057) * strength
        ctx.moveTo(x + r, y)
        ctx.arc(x, y, r, 0, TAU)
        if (++dots === 256) {
          ctx.fill()
          ctx.beginPath()
          dots = 0
        }
      }
    }
  }
  if (dots) ctx.fill()

  // Partition 35k grain flecks by color while preserving exact random() sequence, then draw in 2 passes.
  const grain = new Float32Array(35000 * 4)
  let darkEnd = 0
  let lightStart = grain.length
  for (let i = 0; i < 35000; i++) {
    const dark = random() < 0.5
    const s = 0.02 + random() ** 3 * 0.08
    const gx = random() * 50 - 25
    const gy = random() * 50 - 25
    if (dark) {
      grain[darkEnd++] = gx
      grain[darkEnd++] = gy
      grain[darkEnd++] = s
      grain[darkEnd++] = s * 0.57
    } else {
      lightStart -= 4
      grain[lightStart] = gx
      grain[lightStart + 1] = gy
      grain[lightStart + 2] = s
      grain[lightStart + 3] = s * 0.57
    }
  }
  ctx.fillStyle = 'rgba(0,0,0,.22)'
  ctx.beginPath()
  let count = 0
  for (let i = 0; i < darkEnd; i += 4) {
    ctx.rect(grain[i], grain[i + 1], grain[i + 2], grain[i + 3])
    if (++count === 256) {
      ctx.fill()
      ctx.beginPath()
      count = 0
    }
  }
  if (count) ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,.48)'
  ctx.beginPath()
  count = 0
  for (let i = lightStart; i < grain.length; i += 4) {
    ctx.rect(grain[i], grain[i + 1], grain[i + 2], grain[i + 3])
    if (++count === 256) {
      ctx.fill()
      ctx.beginPath()
      count = 0
    }
  }
  if (count) ctx.fill()

  map.anisotropy = 8
  // Only the seal in the middle changes between floors. Sending the whole
  // sheet again would stall the ride, so draw the seal on a patch and copy
  // that over the sheet, with each of its smaller versions. The patch sits on
  // a grid of 64 texels, so the first few halve without touching their
  // neighbors. The rest are too small to be seen from the camera.
  const span = (size * 5) / 32
  const corner = middle - span / 2
  const blank = document.createElement('canvas')
  blank.width = blank.height = span
  blank.getContext('2d')!.drawImage(ctx.canvas, -corner, -corner)
  const { ctx: ink, map: patch } = surface(span, true)
  patch.format = RGFormat
  patch.colorSpace = NoColorSpace
  const levels = Math.log2(size / 64)
  const region = new Box2(new Vector2(), new Vector2())
  const at = new Vector2()
  let last: Place | undefined | null = null
  let fresh = false
  return {
    map,
    spot: new Color(),
    stamp(place?: Place) {
      if (last === place) return
      last = place
      ink.save()
      ink.drawImage(blank, 0, 0)
      ink.translate(span / 2, span / 2)
      if (place) {
        const { seal, color } = floorCards[place]
        this.spot.set(color)
        ink.scale(size / 204.8, size / 204.8)
        ink.rotate(-0.09)
        ink.translate(-12, -12)
        ink.lineJoin = ink.lineCap = 'round'
        ink.lineWidth = 3
        ink.strokeStyle = '#646464'
        ink.stroke(new Path2D(seal))
        ink.translate(-0.2, -0.36)
        ink.lineWidth = 2.2
        // Pure red separates the spot color from the grey plate.
        ink.strokeStyle = '#f00'
        ink.stroke(new Path2D(seal))
      } else {
        ink.scale(3.08 * scale, 3.08 * scale)
        ink.translate(0, 0.1)
        crest(ink, '#989898', '#ffffff')
      }
      ink.restore()
      patch.needsUpdate = fresh = true
    },
    upload(renderer: Renderer) {
      if (!fresh) return
      fresh = false
      renderer.initTexture(map)
      renderer.initTexture(patch)
      // Copying the first level would otherwise halve the whole sheet again.
      map.generateMipmaps = false
      for (let level = 0; level < levels; level++) {
        region.max.setScalar(span >> level)
        renderer.copyTextureToTexture(patch, map, region, at.setScalar(corner >> level), level, level)
      }
      map.generateMipmaps = true
    },
    dispose() {
      map.dispose()
      patch.dispose()
    },
  }
}

// Red holds the pen lines. Green holds how deep the stone is split around them.
export function fractures() {
  const { ctx, map } = surface(512, true, true)
  const { ctx: cut } = surface(512, true, true)
  const random = noise(0.618)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 512, 512)
  cut.fillRect(0, 0, 512, 512)
  cut.globalCompositeOperation = 'lighten'
  ctx.lineJoin = 'round'
  cut.lineCap = 'round'
  function crack(x: number, y: number, a: number, n: number) {
    const line = new Path2D()
    line.moveTo(x, y)
    const way = [[x, y]]
    for (let j = 0; j < n; j++) {
      const dir = a + (random() - 0.5) * 1.52
      const size = 13 + random() * 37
      x += Math.cos(dir) * size
      y += Math.sin(dir) * size
      line.lineTo(x, y)
      way.push([x, y])
      if (j > 0 && n > 5 && random() < 0.33) crack(x, y, dir + random() * 2 - 1, 3)
    }
    ctx.strokeStyle = n > 5 ? '#444' : '#888'
    ctx.lineWidth = n > 5 ? 4 : 2
    ctx.stroke(line)
    // A split is widest and deepest where it starts, and runs out to a hair.
    for (let i = 1; i <= 8; i++)
      way.slice(1).forEach(([ex, ey], j) => {
        const left = (1 - j / way.length) * (n > 5 ? 1 : 0.5)
        const v = Math.round(255 * ((i / 8) * (0.35 + 0.65 * left)) ** (1 / 2.2))
        cut.strokeStyle = `rgb(${v},${v},${v})`
        cut.lineWidth = 23 * left * (1 - (i - 1) / 9)
        cut.beginPath()
        cut.moveTo(way[j][0], way[j][1])
        cut.lineTo(ex, ey)
        cut.stroke()
      })
  }
  for (let i = 0; i < 6; i++) crack(232, 285, (i * TAU) / 6, 12)
  const both = ctx.getImageData(0, 0, 512, 512)
  const deep = cut.getImageData(0, 0, 512, 512).data
  for (let i = 1; i < deep.length; i += 4) both.data[i] = deep[i]
  ctx.putImageData(both, 0, 0)
  return map
}

// These are baked with the original hit, underneath the animated surface.
// Keep the sharp, continuous outer keyline exclusive to live fields.
function residue(ctx: CanvasRenderingContext2D, { spell, death, r }: Paint, random: () => number) {
  const element = reagent(spell)
  const school = RECIPES[spell].school
  if (death) ctx.scale(1.26, 1.26)
  if (element === 'fire') {
    // Print the scorch like the flame above it: a flat charcoal plate with a
    // ragged edge, then a screen of dots that thins out into the dye.
    bufA.length = 0
    for (let i = 0; i < 40; i++) {
      const a = (i * TAU) / 40
      const d = (i % 2 ? 0.31 : 0.43) + random() * 0.09
      bufA.push(Math.cos(a) * d, Math.sin(a) * d)
    }
    fillPolys(ctx, bufA, 80, '#1a121d')
    bufC.length = 0
    // Hold the screen near one size on the stone, whatever the spell.
    const pitch = Math.max(0.05, 0.17 / Math.max(1, r))
    const n = Math.ceil(0.82 / pitch)
    for (let j = -n; j <= n; j++)
      for (let i = -n; i <= n; i++) {
        const x = (i + 0.5 * (j & 1)) * pitch,
          y = j * pitch * 0.87
        const d = Math.hypot(x, y)
        const size = pitch * 0.46 * (1 - (d - 0.3) / 0.34)
        if (d > 0.3 && size > 0.008) bufC.push(x, y, size)
      }
    fillDiscs(ctx, bufC, '#35152a')
    // Bursts of carbon radiate out past the colored edge. Batch all 56 rays into 5 color passes.
    bufA.length = bufB.length = bufC.length = bufD.length = bufE.length = 0
    let ang = 0
    for (let i = 0; i < 56; i++) {
      ang += 2.4
      const cs = Math.cos(ang),
        sn = Math.sin(ang)
      const d = 0.28 + random() ** 3 * 0.79
      const w = 0.013 + random() * 0.086
      const v = (random() - 0.5) * 0.17
      pushRotPoly4(i % 4 ? bufA : bufB, cs, sn, 0.04, 0, 0.24, -w, d, v, 0.4 * d, w * 0.37)
      const f = 0.38 + random() ** 2 * 0.73
      const dr = 0.01 + 0.036 * random() ** 2
      bufC.push(f * cs - v * sn, f * sn + v * cs, dr)
      const a = 0.04 + random() * 0.36
      pushRotPoly3(i % 5 ? bufD : bufE, cs, sn, a, -w, a + 0.05, -w + 0.022, a + 0.14, -w - 0.036)
    }
    fillPolys(ctx, bufA, 8, '#1a121d')
    fillPolys(ctx, bufB, 8, '#5e231f')
    fillDiscs(ctx, bufC, '#1a121d')
    fillPolys(ctx, bufD, 6, '#d5694a90')
    fillPolys(ctx, bufE, 6, '#f6dcc0c0')
  } else if (element === 'spark' || school === 'bolt' || school === 'frost') {
    // Forked channels burned into the stone, with a hairline of exposed
    // paper where the discharge split the ink.
    ctx.lineJoin = 'round'
    const frost = school === 'frost'
    const widePath = new Path2D()
    const thinPath = new Path2D()
    let ang = 0
    for (let i = 0; i < 7; i++) {
      ang += 0.64 + 0.5 * random()
      const cs = Math.cos(ang),
        sn = Math.sin(ang)
      const path = i % 2 ? thinPath : widePath
      path.moveTo(0, 0)
      let x = 0,
        y = 0
      for (let j = 0; j < 6; j++) {
        x += 0.063 + 0.16 * random()
        y += (random() - 0.5) * (frost ? 0.11 : 0.32)
        const wx = x * cs - y * sn,
          wy = x * sn + y * cs
        path.lineTo(wx, wy)
        if (j === 2 || j === 4) {
          const side = random() < 0.5 ? -1 : 1
          const tip = y + side * (0.11 + random() * 0.18)
          const bx = x + 0.06
          const ex = x + 0.2,
            ey = tip + side * 0.06
          path.lineTo(bx * cs - tip * sn, bx * sn + tip * cs)
          path.lineTo(ex * cs - ey * sn, ex * sn + ey * cs)
          path.moveTo(wx, wy)
        }
      }
    }
    ctx.strokeStyle = frost ? '#1769a699' : '#291634ef'
    ctx.lineWidth = 0.059
    ctx.stroke(widePath)
    ctx.lineWidth = 0.038
    ctx.stroke(thinPath)
    widePath.addPath(thinPath)
    ctx.strokeStyle = frost ? '#f1ffff' : '#fff4cbc9'
    ctx.lineWidth = frost ? 0.025 : 0.012
    ctx.stroke(widePath)
  } else if (element === 'water') {
    // Scalloped mineral deposits where the water withdrew.
    bufA.length = 0
    let ang = 0
    for (let i = 0; i < 9; i++) {
      ang += 2.4
      const d = 0.16 + (i % 3) * 0.226 + random() * 0.05
      const arc = 0.45 + random() * 1.55
      bufA.push(ang, d, arc)
    }
    for (let j = 0; j < 2; j++) {
      ctx.strokeStyle = j ? '#edffffbd' : '#003b868a'
      ctx.lineWidth = j ? 0.022 : 0.046
      ctx.beginPath()
      const inset = j * 0.018
      for (let i = 0; i < bufA.length; i += 3) {
        const a = bufA[i],
          d = bufA[i + 1],
          arc = bufA[i + 2]
        const cs = Math.cos(a),
          sn = Math.sin(a)
        const cx = 0.04 * cs,
          cy = 0.04 * sn
        const rx = d - inset,
          ry = d * 0.91 - inset
        ctx.moveTo(cx + rx * cs, cy + rx * sn)
        ctx.ellipse(cx, cy, rx, ry, a, 0, arc)
      }
      ctx.stroke()
    }
  } else if (school === 'vine') {
    bufA.length = bufB.length = bufC.length = 0
    let ang = 0
    for (let i = 0; i < 5; i++) {
      ang += 0.88 + random() * 0.73
      const cs = Math.cos(ang),
        sn = Math.sin(ang)
      const d = 0.34 + random() * 0.48
      pushRotPoly4(bufA, cs, sn, 0, 0, d, 0.08, d + 0.19, 0.19, d, 0.04)
      for (let j = 0; j < 4; j++) {
        const a = d * (0.3 + j * 0.18)
        const v = (j % 2 ? 1 : -1) * (0.14 + 0.11 * random())
        pushRotPoly4(
          bufB,
          cs,
          sn,
          a,
          0.055,
          a + 0.065,
          0.03 + v * 0.71,
          a + 0.24,
          v,
          a + 0.16,
          0.04 + v * 0.42,
        )
        pushRotPoly3(bufC, cs, sn, a, 0.055, a + 0.21, v, a + 0.09, 0.07 + v * 0.34)
      }
    }
    fillPolys(ctx, bufA, 8, '#105138b5')
    fillPolys(ctx, bufB, 8, '#134629a3')
    fillPolys(ctx, bufC, 6, '#dfff81af')
  }
}

// Splatter from hits and knockouts holds for a moment, then dries away.
const DRYING = 3
const WASH_INTERVAL = 0.35
// Older marks than this have already dried by the time they are drawn.
export const DRY = DRYING * 2.8
// The world's own color soaks outward from beneath the splash.
const SOAK = 2.6
const MAX_SOAKS = 96
// Metres of distance held by the restored layer on either side of its edge.
export const SHORE = 2.5
// A tide this far out leaves no color, not even the dots along a shore.
export const EBBED = SHORE + 1.3

// Both layers are read by a place on the court, and a picture is read from the
// top down. These put each corner of a square where that reading finds it.
const placed = (at: Shade) => vec4(at.x.mul(2).sub(1), at.y.mul(-2).add(1), 0, 1)
const across = vec2(uv().x, uv().y.oneMinus())
// `region` is the part of the layer that a sheet covers, first corner to last.
export const covering = (region: Shade, at: Shade) => placed(mix(region.xy, region.zw, at.xy))
// Straight ink from a canvas, ready to lie over what is there.
export const pressed = (ink: Shade) => vec4(ink.rgb.mul(ink.a), ink.a)
// How far from its middle a corner of a soaked spot lies, and then where.
export const soaking = (spot: Shade, at: Shade) => at.xy.mul(spot.z.add(SHORE)).toVec3(spot.z)
export const soakedAt = (spot: Shade, at: Shade) =>
  placed(
    spot.xy
      .add(vec2(at.x, at.y.negate()).mul(spot.z.add(SHORE)))
      .div(FIELD)
      .add(0.5),
  )
export const soaked = (reach: Shade) =>
  vec4(
    clamp(
      reach.z
        .sub(length(reach.xy))
        .div(2 * SHORE)
        .add(0.5),
      0,
      1,
    ),
  )

function layer(size: number, color: boolean) {
  const target = new RenderTarget(size, size, {
    depthBuffer: false,
    generateMipmaps: false,
    colorSpace: color ? SRGBColorSpace : NoColorSpace,
  })
  target.texture.minFilter = target.texture.magFilter = LinearFilter
  return target
}

function pressing() {
  const uniforms = {
    sheet: texture(new Texture()),
    region: uniform(new Vector4(0, 0, 1, 1)),
    scale: uniform(1),
  }
  // The sheet sits in the first corner of a canvas that is rarely filled.
  const from = across.mul(uniforms.region.zw.sub(uniforms.region.xy)).mul(uniforms.scale)
  return new Drawn(uniforms, {
    vertexNode: covering(uniforms.region, across),
    fragmentNode: pressed(uniforms.sheet.sample(from)),
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
  })
}
function washing() {
  const uniforms = { keep: uniform(1) }
  return new Drawn(uniforms, {
    vertexNode: vec4(positionGeometry.xy, 0, 1),
    fragmentNode: vec4(uniforms.keep),
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: SrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
  })
}

export class Pigment {
  // A sheet to draw the latest splashes on, before they are pressed onto the
  // wet layer. It covers the whole court but only a small part is ever sent.
  private readonly sheet = surface(roomy() ? 2048 : 1024)
  // A canvas goes to the graphics chip whole, so cut that part out first. The
  // cuts come in a few sizes, by how often each doubles, and most need the first.
  private readonly cuts: ReturnType<typeof surface>[] = []
  private readonly region = new Box2()
  private sending = false
  private readonly wet = layer(this.sheet.ctx.canvas.width, true)
  private readonly restored = layer(512, false)
  // Splatter, as premultiplied color. Multiply by `wane` for the time since
  // the last wash, so it fades evenly between them.
  readonly splatter = this.wet.texture
  readonly wane = uniform(1)
  // Distance into restored ground, .5 at the edge.
  readonly ground = this.restored.texture
  // Metres the restored ground has drawn back from its shores.
  readonly tide = uniform(0)
  private readonly soaks: { x: number; z: number; r: number; age: number }[] = []
  private readonly plane = new PlaneGeometry(2, 2)
  private readonly press = pressing()
  private readonly wash = washing()
  private readonly spots = new InstancedBufferAttribute(new Float32Array(MAX_SOAKS * 3), 3)
  private readonly soak = new Drawn(
    {},
    {
      vertexNode: soakedAt(attribute('spot', 'vec3'), positionGeometry),
      fragmentNode: soaked(varying(soaking(attribute('spot', 'vec3'), positionGeometry), 'reach')),
      blending: CustomBlending,
      blendEquation: MaxEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      depthTest: false,
      depthWrite: false,
    },
  )
  private readonly quad = new Mesh<BufferGeometry, Drawn>(this.plane, this.press)
  private readonly pools: Mesh<InstancedBufferGeometry, Drawn>
  readonly occlusion = surface(512)
  private readonly samples = new Uint8Array(FLOOR_CELLS * FLOOR_CELLS * 4)
  readonly depth = new DataTexture(this.samples, FLOOR_CELLS, FLOOR_CELLS, RGBAFormat)
  private blank = true
  private nextUpload = 0
  private pending: Paint[] = []
  private pendingHead = 0

  constructor() {
    const geometry = new InstancedBufferGeometry()
    geometry.index = this.plane.index
    geometry.setAttribute('position', this.plane.getAttribute('position'))
    geometry.setAttribute('spot', this.spots)
    this.pools = new Mesh(geometry, this.soak)
    this.quad.frustumCulled = this.pools.frustumCulled = false
  }

  // How far a stone has sunk, or stands above the court when it is less than nothing.
  height(b: Block, value: number) {
    this.sample(b, 0, Math.round(Math.max(0, value) * 255))
    this.sample(b, 2, Math.round(Math.max(0, -value) * 255))
  }

  // Whether there is a stone here to draw on.
  stand(b: Block, here: boolean) {
    this.sample(b, 1, here ? 255 : 0)
  }

  private sample(b: Block, channel: number, value: number) {
    const i = 4 * (homeX(b) / 2 + CENTER + FLOOR_CELLS * (homeZ(b) / 2 + CENTER)) + channel
    if (this.samples[i] === value) return
    this.samples[i] = value
    this.depth.needsUpdate = true
  }

  reset() {
    const { ctx } = this.sheet
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    this.pending.length = this.soaks.length = 0
    this.pendingHead = 0
    this.region.makeEmpty()
    this.sending = false
    this.blank = true
    this.nextUpload = 0
    this.wane.value = 1
    this.samples.fill(0)
    this.depth.minFilter = this.depth.magFilter = LinearFilter
    this.depth.needsUpdate = true
  }

  // Budget stamps across frames so multi-kill clears never hitch, and gather uploads at 20 Hz.
  flush(dt: number) {
    this.wane.value *= Math.exp(-dt / DRYING)
    for (const s of this.soaks) s.age += dt
    let drawn = 0
    while (this.pendingHead < this.pending.length && drawn < MAX_STAMPS_PER_FRAME) {
      this.drawStamp(this.pending[this.pendingHead++])
      drawn++
    }
    if (this.pendingHead >= this.pending.length) {
      this.pending.length = 0
      this.pendingHead = 0
    } else if (this.pendingHead > 64) {
      this.pending.splice(0, this.pendingHead)
      this.pendingHead = 0
    }
    this.nextUpload -= dt
    if (this.nextUpload > 0) return
    this.nextUpload = UPLOAD_INTERVAL
    this.sending = true
  }

  // Everything that draws to the two layers, once the frame has a renderer.
  upload(renderer: Renderer) {
    if (!this.sending && !this.blank) return
    const previous = renderer.getRenderTarget()
    const clear = renderer.autoClear
    renderer.autoClear = false
    if (this.blank) {
      const alpha = renderer.getClearAlpha()
      renderer.getClearColor(cleared)
      renderer.setClearColor(0, 0)
      for (const target of [this.wet, this.restored]) {
        renderer.setRenderTarget(target)
        renderer.clear(true, false, false)
      }
      renderer.setClearColor(cleared, alpha)
      this.blank = false
    }
    this.sending = false
    const fresh = !this.region.isEmpty()
    if (fresh || this.wane.value < Math.exp(-WASH_INTERVAL / DRYING)) {
      // Fresh paint must land at full strength, so settle the old paint first.
      this.wash.uniforms.keep.value = this.wane.value
      this.wane.value = 1
      this.draw(renderer, this.wash, this.wet)
    }
    if (fresh) {
      const { ctx } = this.sheet
      const { min, max } = this.region
      const size = ctx.canvas.width
      const cut = this.cut(Math.max(max.x - min.x, max.y - min.y))
      cut.ctx.drawImage(ctx.canvas, -min.x, -min.y)
      cut.map.needsUpdate = true
      const { sheet, region, scale } = this.press.uniforms
      sheet.value = cut.map
      region.value.set(min.x, min.y, max.x, max.y).divideScalar(size)
      scale.value = size / cut.ctx.canvas.width
      this.draw(renderer, this.press, this.wet)
      ctx.clearRect(min.x, min.y, max.x - min.x, max.y - min.y)
      this.region.makeEmpty()
    }
    if (this.soaks.length) this.spread(renderer)
    renderer.setRenderTarget(previous)
    renderer.autoClear = clear
  }

  // Room for a part of the sheet this many pixels across.
  private cut(span: number) {
    const n = Math.max(0, Math.ceil(Math.log2(span / FIRST_CUT)))
    if (!this.cuts[n]) {
      this.cuts[n] = surface(Math.min(FIRST_CUT << n, this.sheet.ctx.canvas.width))
      // Whatever is drawn takes the place of the last part.
      this.cuts[n].ctx.globalCompositeOperation = 'copy'
    }
    return this.cuts[n]
  }

  private draw(renderer: Renderer, material: Drawn, target: RenderTarget) {
    this.quad.material = material
    renderer.setRenderTarget(target)
    renderer.render(this.quad, lens)
  }

  private spread(renderer: Renderer) {
    const count = Math.min(this.soaks.length, MAX_SOAKS)
    for (let i = 0; i < count; i++) {
      const { x, z, r, age } = this.soaks[i]
      const dry = 1 - Math.min(1, age / SOAK)
      this.spots.setXYZ(i, x, z, r * (1 - 0.6 * dry * dry))
    }
    this.spots.clearUpdateRanges()
    this.spots.addUpdateRange(0, count * 3)
    this.spots.needsUpdate = true
    this.pools.geometry.instanceCount = count
    renderer.setRenderTarget(this.restored)
    renderer.render(this.pools, lens)
    // A soak that has just been drawn at its full reach is finished.
    let kept = 0
    for (let i = 0; i < this.soaks.length; i++)
      if (i >= count || this.soaks[i].age < SOAK) this.soaks[kept++] = this.soaks[i]
    this.soaks.length = kept
  }

  // Link the three small programs before the match instead of on the first hit,
  // each for the kind of layer it draws to.
  async compile(renderer: Renderer) {
    renderer.initTexture(this.cut(FIRST_CUT).map)
    for (const [mesh, material, target] of [
      [this.quad, this.press, this.wet],
      [this.quad, this.wash, this.wet],
      [this.pools, this.soak, this.restored],
    ] as const) {
      const previous = renderer.getRenderTarget()
      mesh.material = material
      renderer.setRenderTarget(target)
      const ready = compiled(renderer, mesh)
      renderer.setRenderTarget(previous)
      // Two of them share a mesh, so the first has to be done before the next.
      await ready
    }
  }

  // Draws, so wait for compile() first.
  warm(renderer: Renderer) {
    this.upload(renderer)
  }

  dispose() {
    for (const o of [this.wet, this.restored, this.occlusion.map, this.depth]) o.dispose()
    for (const cut of this.cuts) cut?.map.dispose()
    for (const o of [this.press, this.wash, this.soak, this.plane, this.pools.geometry]) o.dispose()
  }

  contacts(props: Block[], gone: Set<Block>) {
    const { ctx, map } = this.occlusion
    ctx.save()
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 512, 512)
    ctx.translate(256, 256)
    ctx.scale(512 / FIELD, 512 / FIELD)
    for (const b of props) {
      if (b.kind === 'floor' || gone.has(b)) continue
      ctx.save()
      ctx.translate(homeX(b), homeZ(b))
      ctx.rotate(-b.yaw)
      for (let i = 0; i < 2; i++) {
        ctx.fillStyle = i === 0 ? '#333' : '#111'
        ctx.shadowColor = i === 0 ? 'rgba(0,0,0,.58)' : 'rgba(0,0,0,.7)'
        ctx.shadowBlur = i === 0 ? 12 : 3.5
        ctx.fillRect(-b.w / 2, -b.d / 2, b.w, b.d)
      }
      ctx.restore()
    }
    ctx.restore()
    map.needsUpdate = true
  }

  // Paint that `settled` before this player arrived has already dried. Bring
  // back the color beneath it without replaying the splash.
  stamp(p: Paint, settled = false) {
    if (p.r <= 0) return
    this.soaks.push({ x: p.x, z: p.z, r: p.r * (p.death ? 1.3 : 1.15), age: settled ? SOAK : 0 })
    if (!settled) this.pending.push(p)
  }

  private drawStamp(p: Paint) {
    const { x, z, r, color, death } = p
    const ctx = this.sheet.ctx
    const random = noise(x * 0.91241 + z * 0.67831 + r)
    const unit = ctx.canvas.width / FIELD
    const pixels = Math.max(3, unit * r)
    ctx.save()
    ctx.translate(ctx.canvas.width * 0.5 + x * unit, ctx.canvas.height * 0.5 + z * unit)
    ctx.scale(pixels, pixels)
    const start = random() * TAU
    let reach: number = REACH.max
    ctx.rotate(start)
    // Pool the pigment at the lip of the splash. Batch body, lobes and discs into one wash fill.
    const wash = ctx.createRadialGradient(-0.17, -0.23, 0.02, 0, 0, 1.08)
    wash.addColorStop(0, color + 'ce')
    wash.addColorStop(0.53, color + 'fd')
    wash.addColorStop(0.91, color + 'ed')
    wash.addColorStop(1, color + 'c8')
    ctx.fillStyle = wash
    ctx.beginPath()
    const bodyScale = death ? 0.7 : 0.6
    for (let i = 0; i < 72; i++) {
      const a = (i * TAU) / 72
      const d = bodyScale * outline(p, TAU / 4 - start - a)
      const bx = Math.cos(a) * d,
        by = Math.sin(a) * d
      if (i === 0) ctx.moveTo(bx, by)
      else ctx.lineTo(bx, by)
    }
    ctx.closePath()
    const lobes = death ? 24 : 15
    const beadCount = death ? 4 : 2
    const discX = death ? 0.63 : 0.5
    bufA.length = bufB.length = bufC.length = bufD.length = 0
    for (let i = 0; i < lobes; i++) {
      const ang = ((i + 1) * TAU) / lobes
      // Every lobe reaches for the same outline as the live field above it.
      const stretch = outline(p, TAU / 4 - start - ang)
      const sc = stretch * Math.cos(ang),
        ss = stretch * Math.sin(ang)
      const l = (death ? 0.86 : 0.66) + random() ** 2 * (death ? 0.78 : 0.62)
      const w = (0.043 + random() * 0.15) * (death ? 0.83 : 1)
      const bend = (random() - 0.5) * 0.24
      const x0 = 0.23,
        y0 = -w * 1.9
      const q1x = l * 0.65,
        q1y = -w * 0.23
      const e1x = l - 0.06,
        e1y = bend - w * 0.31
      const c1x = l + 0.14,
        c1y = bend - w * 0.58
      const c2x = l + 0.057,
        c2y = bend + w * 0.8
      const e2x = l - 0.1,
        e2y = bend + w * 0.36
      const q2x = l * 0.56,
        q2y = w * 0.37
      const x3 = 0.25,
        y3 = w * 1.94
      ctx.moveTo(x0 * sc - y0 * ss, x0 * ss + y0 * sc)
      ctx.quadraticCurveTo(q1x * sc - q1y * ss, q1x * ss + q1y * sc, e1x * sc - e1y * ss, e1x * ss + e1y * sc)
      ctx.bezierCurveTo(
        c1x * sc - c1y * ss,
        c1x * ss + c1y * sc,
        c2x * sc - c2y * ss,
        c2x * ss + c2y * sc,
        e2x * sc - e2y * ss,
        e2x * ss + e2y * sc,
      )
      ctx.quadraticCurveTo(q2x * sc - q2y * ss, q2x * ss + q2y * sc, x3 * sc - y3 * ss, x3 * ss + y3 * sc)
      ctx.closePath()
      const dr = (0.12 + random() * 0.17) * stretch
      const dcx = discX * sc,
        dcy = discX * ss
      ctx.moveTo(dcx + dr, dcy)
      ctx.arc(dcx, dcy, dr, 0, TAU)
      if (i % 3 === 0) {
        const tail = l + 0.23 + random() * 0.34
        reach = Math.max(reach, (tail + 0.2) * stretch)
        pushRotPoly4(bufA, sc, ss, 0.3, -w, 0.73, bend - w * 0.47, tail, bend - 0.13, 0.64, bend + w * 0.72)
        pushRotPoly3(bufB, sc, ss, 0.68, bend - 0.1, tail - 0.14, bend - 0.17, 0.81, bend - 0.1)
      }
      for (let j = 0; j < beadCount; j++) {
        const s = 0.012 + 0.056 * random() ** 2
        const u = l + 0.13 + random() * (death ? 0.57 : 0.39)
        const v = bend + (random() - 0.5) * 0.36
        reach = Math.max(reach, (u + 0.3) * stretch)
        const rx = s * (1 + random() * 1.6) * stretch
        const ry = s * stretch
        const rot = ang + 0.07
        bufC.push(u * sc - v * ss, u * ss + v * sc, rx, ry, rot)
        if (s > 0.048) {
          const hx = u - 0.32 * s,
            hy = v - 0.35 * s
          bufD.push(hx * sc - hy * ss, hx * ss + hy * sc, s * 0.22 * stretch)
        }
      }
    }
    ctx.fill()
    fillPolys(ctx, bufA, 8, color + 'eb')
    fillPolys(ctx, bufB, 6, color + 'd4')
    if (bufC.length) {
      ctx.fillStyle = color + 'fb'
      ctx.beginPath()
      for (let i = 0; i < bufC.length; i += 5) {
        const cx = bufC[i],
          cy = bufC[i + 1],
          rx = bufC[i + 2],
          ry = bufC[i + 3],
          rot = bufC[i + 4]
        ctx.moveTo(cx + rx * Math.cos(rot), cy + rx * Math.sin(rot))
        ctx.ellipse(cx, cy, rx, ry, rot, 0, TAU)
      }
      ctx.fill()
    }
    fillDiscs(ctx, bufD, '#ffffffa6')
    // Uneven pigment and a few white skips inside the wash.
    bufA.length = bufB.length = 0
    let skipAng = 0
    const skipCount = death ? 19 : 9
    for (let i = 0; i < skipCount; i++) {
      skipAng += 2.4
      const cs = Math.cos(skipAng),
        sn = Math.sin(skipAng)
      const d = random() * 0.57
      const tip = d + 0.23 + random() * 0.22
      pushRotPoly4(i % 4 ? bufA : bufB, cs, sn, d, 0, d + 0.1, 0.012, tip, -0.04, d + 0.12, -0.026)
    }
    fillPolys(ctx, bufA, 8, '#14112428')
    fillPolys(ctx, bufB, 8, '#ffffff88')
    residue(ctx, p, random)
    ctx.restore()
    const size = ctx.canvas.width
    const span = Math.ceil(reach * pixels) + 2
    const cx = Math.round(size * 0.5 + x * unit),
      cy = Math.round(size * 0.5 + z * unit)
    corner.set(Math.max(0, cx - span), Math.max(0, cy - span))
    if (corner.x >= size || corner.y >= size) return
    this.region.expandByPoint(corner)
    corner.set(Math.min(size, cx + span), Math.min(size, cy + span))
    this.region.expandByPoint(corner)
  }
}
