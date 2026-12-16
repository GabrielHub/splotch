import { CanvasTexture, DataTexture, RedFormat, LinearFilter, SRGBColorSpace } from 'three'
import { RECIPES, type Block, type Paint } from './model.ts'
import { reagent } from './alchemy.ts'
import { outline } from './footprint.ts'

const TAU = Math.PI * 2
export const FIELD = 50

function surface(size: number, mips = false) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.flipY = false
  if (!mips) {
    map.generateMipmaps = false
    map.minFilter = LinearFilter
  }
  return { ctx, map }
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
  ctx.fill()
}

function poly(ctx: CanvasRenderingContext2D, points: number[], fill: string) {
  ctx.fillStyle = fill
  ctx.beginPath()
  for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
  ctx.closePath()
  ctx.fill()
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

// Baked silkscreen print on the slab tops. Keep the spawn area low contrast.
export function court() {
  const { ctx, map } = surface(2048, true)
  const random = noise(0.403)
  const scale = 2048 / FIELD
  ctx.translate(1024, 1024)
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
  ctx.save()
  ctx.scale(3.08, 3.08)
  ctx.translate(0, 0.1)
  crest(ctx, '#989898', '#ffffff')
  ctx.restore()
  // Broken pen strokes at the joints. Cluster hatching at a few corners
  // and leave open paper between them for fighters and spell indicators.
  ctx.setLineDash([])
  for (let x = -25; x < 25; x += 2)
    for (let y = -25; y < 25; y += 2) {
      ctx.save()
      ctx.translate(x, y)
      for (let side = 0; side < 2; side++) {
        ctx.save()
        if (side) ctx.transform(0, 1, 1, 0, 0, 0)
        const pressure = random() ** 2
        poly(
          ctx,
          [
            -0.055,
            0.02,
            0.42,
            -0.021,
            1.16,
            0,
            2.16,
            -0.014,
            1.73,
            0.017,
            0.72,
            0.029 * pressure,
            0.06,
            0.025 + 0.046 * pressure,
          ],
          '#454545',
        )
        if (pressure > 0.45) {
          const a = random()
          poly(ctx, [a, 0.015, a + 0.12, 0.066, a + 0.24, 0.044, a + 0.62, 0], '#4c4c4c')
          line([a + 0.09, 0.08, a + 0.24, 0.11, a + 0.86, 0.048], 0.018, '#646464')
        }
        ctx.restore()
      }
      if (random() < 0.54) {
        const count = 4 + Math.floor(random() * 9)
        for (let j = 0; j < count; j++) {
          const a = 0.065 + j * 0.073
          const length = (0.11 + random() * 0.23) * (1 - j / count)
          poly(ctx, [a, 0, a - length * 0.73, length, a + 0.023, 0], j % 3 ? '#797979' : '#373737')
        }
      }
      if (random() < 0.27) {
        const a = 0.14 + random() * 0.44
        line([0, 0, a, 0.16, a - 0.04, 0.22, a + 0.27, 0.32], 0.027, '#515151')
        poly(ctx, [a - 0.04, 0.22, a, 0.16, a + 0.04, 0.17, a + 0.19, 0.15], '#565656')
      }
      ctx.restore()
    }
  ctx.fillStyle = 'rgba(36,36,36,.38)'
  for (let i = -160; i <= 160; i++)
    for (let j = -160; j <= 160; j++) {
      const x = (i + 0.5 * (j % 2)) * 0.154,
        y = j * 0.154
      const strength = Math.sin(0.87 * x + 0.48 * y + Math.sin(0.63 * y)) * Math.cos(0.21 * x - 0.79 * y)
      if (strength > 0.42) disc(ctx, x, y, (Math.hypot(x, y) < 4 ? 0.037 : 0.057) * strength)
    }
  for (let i = 0; i < 35000; i++) {
    ctx.fillStyle = random() < 0.5 ? 'rgba(0,0,0,.22)' : 'rgba(255,255,255,.48)'
    const s = 0.02 + random() ** 3 * 0.08
    ctx.fillRect(random() * 50 - 25, random() * 50 - 25, s, s * 0.57)
  }
  map.anisotropy = 4
  return map
}

export function fractures() {
  const { ctx, map } = surface(512, true)
  const random = noise(0.618)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 512, 512)
  ctx.lineJoin = 'round'
  function crack(x: number, y: number, a: number, n: number) {
    const line = new Path2D()
    line.moveTo(x, y)
    for (let j = 0; j < n; j++) {
      const dir = a + (random() - 0.5) * 1.52
      const size = 13 + random() * 37
      x += Math.cos(dir) * size
      y += Math.sin(dir) * size
      line.lineTo(x, y)
      if (j > 0 && n > 5 && random() < 0.33) crack(x, y, dir + random() * 2 - 1, 3)
    }
    ctx.strokeStyle = n > 5 ? '#444' : '#888'
    ctx.lineWidth = n > 5 ? 4 : 2
    ctx.stroke(line)
  }
  for (let i = 0; i < 6; i++) crack(232, 285, (i * TAU) / 6, 12)
  return map
}

// These are baked with the original hit, underneath the animated surface.
// Keep the sharp, continuous outer keyline exclusive to live fields.
function residue(ctx: CanvasRenderingContext2D, { spell, death }: Paint, random: () => number) {
  const element = reagent(spell)
  const school = RECIPES[spell].school
  if (death) ctx.scale(1.26, 1.26)
  if (element === 'fire') {
    const soot = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 0.76)
    soot.addColorStop(0, '#140f18')
    soot.addColorStop(0.46, '#2b1a21ee')
    soot.addColorStop(0.7, '#65231988')
    soot.addColorStop(1, '#7a271300')
    ctx.fillStyle = soot
    disc(ctx, 0, 0, 0.76)
    // Bursts of carbon radiate out past the colored edge. The short
    // streaks inside the crater break up the ash like a dry brush.
    for (let i = 0; i < 56; i++) {
      ctx.rotate(2.4)
      const d = 0.28 + random() ** 3 * 0.79
      const w = 0.013 + random() * 0.086
      const v = (random() - 0.5) * 0.17
      poly(ctx, [0.04, 0, 0.24, -w, d, v, 0.4 * d, w * 0.37], i % 4 ? '#171320c4' : '#743a2aa0')
      const f = 0.38 + random() ** 2 * 0.73
      ctx.fillStyle = '#231c23bc'
      disc(ctx, f, v, 0.01 + 0.036 * random() ** 2)
      const a = 0.04 + random() * 0.36
      poly(ctx, [a, -w, a + 0.05, -w + 0.022, a + 0.14, -w - 0.036], i % 5 ? '#c8a89c44' : '#ede4d986')
    }
  } else if (element === 'spark' || school === 'bolt' || school === 'frost') {
    // Forked channels burned into the stone, with a hairline of exposed
    // paper where the discharge split the ink.
    ctx.lineJoin = 'round'
    const frost = school === 'frost'
    for (let i = 0; i < 7; i++) {
      ctx.rotate(0.64 + 0.5 * random())
      const path = new Path2D()
      path.moveTo(0, 0)
      let x = 0,
        y = 0
      for (let j = 0; j < 6; j++) {
        x += 0.063 + 0.16 * random()
        y += (random() - 0.5) * (frost ? 0.11 : 0.32)
        path.lineTo(x, y)
        if (j === 2 || j === 4) {
          const side = random() < 0.5 ? -1 : 1
          const tip = y + side * (0.11 + random() * 0.18)
          path.lineTo(x + 0.06, tip)
          path.lineTo(x + 0.2, tip + side * 0.06)
          path.moveTo(x, y)
        }
      }
      ctx.strokeStyle = frost ? '#1769a699' : '#291634ef'
      ctx.lineWidth = i % 2 ? 0.038 : 0.059
      ctx.stroke(path)
      ctx.strokeStyle = frost ? '#f1ffff' : '#fff4cbc9'
      ctx.lineWidth = frost ? 0.025 : 0.012
      ctx.stroke(path)
    }
  } else if (element === 'water') {
    // Scalloped mineral deposits where the water withdrew.
    for (let i = 0; i < 9; i++) {
      ctx.rotate(2.4)
      const d = 0.16 + (i % 3) * 0.226 + random() * 0.05
      const arc = 0.45 + random() * 1.55
      for (let j = 0; j < 2; j++) {
        ctx.strokeStyle = j ? '#edffffbd' : '#003b868a'
        ctx.lineWidth = j ? 0.022 : 0.046
        ctx.beginPath()
        ctx.ellipse(0.04, 0, d - j * 0.018, d * 0.91 - j * 0.018, 0, 0, arc)
        ctx.stroke()
      }
    }
  } else if (school === 'vine') {
    for (let i = 0; i < 5; i++) {
      ctx.rotate(0.88 + random() * 0.73)
      const d = 0.34 + random() * 0.48
      poly(ctx, [0, 0, d, 0.08, d + 0.19, 0.19, d, 0.04], '#105138b5')
      for (let j = 0; j < 4; j++) {
        const a = d * (0.3 + j * 0.18)
        const v = (j % 2 ? 1 : -1) * (0.14 + 0.11 * random())
        poly(ctx, [a, 0.055, a + 0.065, 0.03 + v * 0.71, a + 0.24, v, a + 0.16, 0.04 + v * 0.42], '#134629a3')
        poly(ctx, [a, 0.055, a + 0.21, v, a + 0.09, 0.07 + v * 0.34], '#dfff81af')
      }
    }
  }
}

export class Pigment {
  readonly field = surface(1024)
  readonly occlusion = surface(512)
  private readonly samples = new Uint8Array(25 * 25)
  readonly depth = new DataTexture(this.samples, 25, 25, RedFormat)
  private dirty = false
  private drained = 0

  height(b: Block, value: number) {
    this.samples[b.x / 2 + 12 + 25 * (b.z / 2 + 12)] = Math.round(value * 255)
    this.depth.needsUpdate = true
  }
  private nextUpload = 0

  reset() {
    const { ctx } = this.field
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    this.dirty = true
    this.nextUpload = this.drained = 0
    this.samples.fill(0)
    this.depth.minFilter = this.depth.magFilter = LinearFilter
    this.depth.needsUpdate = true
    this.flush(0)
  }

  // Let the arena drink up old paint between waves. A faint ghost of the
  // last fight stays behind. Wash in a few coats, since each one is rounded
  // to the precision of the canvas.
  ebb(dt: number) {
    this.drained += dt
    if (this.drained < 0.2) return
    this.drained = 0
    const { ctx } = this.field
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = 'rgba(0,0,0,.08)'
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.restore()
    this.dirty = true
  }

  // One canvas upload even when a blast breaks several pieces and paints many hits.
  flush(dt: number) {
    this.nextUpload -= dt
    if (this.dirty && this.nextUpload <= 0) {
      this.field.map.needsUpdate = true
      this.nextUpload = 1 / 40
      this.dirty = false
    }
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
      ctx.translate(b.x, b.z)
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

  stamp(p: Paint) {
    const { x, z, r, color, death } = p
    if (r <= 0) return
    const ctx = this.field.ctx
    const random = noise(x * 0.91241 + z * 0.67831 + r)
    const unit = ctx.canvas.width / FIELD
    const pixels = Math.max(3, unit * r)
    ctx.save()
    ctx.translate(ctx.canvas.width * 0.5 + x * unit, ctx.canvas.height * 0.5 + z * unit)
    ctx.scale(pixels, pixels)
    const start = random() * TAU
    ctx.rotate(start)
    // Pool the pigment at the lip of the splash. The small detached beads
    // and combs of dry brush are part of the same persistent impression.
    const wash = ctx.createRadialGradient(-0.17, -0.23, 0.02, 0, 0, 1.08)
    wash.addColorStop(0, color + 'ce')
    wash.addColorStop(0.53, color + 'fd')
    wash.addColorStop(0.91, color + 'ed')
    wash.addColorStop(1, color + 'c8')
    ctx.fillStyle = wash
    const lobes = death ? 24 : 15
    const body: number[] = []
    for (let i = 0; i < 72; i++) {
      const a = (i * TAU) / 72
      const d = (death ? 0.7 : 0.6) * outline(p, TAU / 4 - start - a)
      body.push(Math.cos(a) * d, Math.sin(a) * d)
    }
    ctx.beginPath()
    for (let i = 0; i < body.length; i += 2) ctx.lineTo(body[i], body[i + 1])
    ctx.fill()
    for (let i = 0; i < lobes; i++) {
      ctx.rotate(TAU / lobes)
      // Every lobe reaches for the same outline as the live field above it.
      const stretch = outline(p, TAU / 4 - start - ((i + 1) * TAU) / lobes)
      ctx.save()
      ctx.scale(stretch, stretch)
      const l = (death ? 0.86 : 0.66) + random() ** 2 * (death ? 0.78 : 0.62)
      const w = (0.043 + random() * 0.15) * (death ? 0.83 : 1)
      const bend = (random() - 0.5) * 0.24
      ctx.fillStyle = wash
      ctx.beginPath()
      ctx.moveTo(0.23, -w * 1.9)
      ctx.quadraticCurveTo(l * 0.65, -w * 0.23, l - 0.06, bend - w * 0.31)
      ctx.bezierCurveTo(l + 0.14, bend - w * 0.58, l + 0.057, bend + w * 0.8, l - 0.1, bend + w * 0.36)
      ctx.quadraticCurveTo(l * 0.56, w * 0.37, 0.25, w * 1.94)
      ctx.fill()
      disc(ctx, death ? 0.63 : 0.5, 0, 0.12 + random() * 0.17)
      if (i % 3 === 0) {
        const tail = l + 0.23 + random() * 0.34
        poly(ctx, [0.3, -w, 0.73, bend - w * 0.47, tail, bend - 0.13, 0.64, bend + w * 0.72], color + 'eb')
        poly(ctx, [0.68, bend - 0.1, tail - 0.14, bend - 0.17, 0.81, bend - 0.1], color + 'd4')
      }
      for (let j = 0; j < (death ? 4 : 2); j++) {
        const s = 0.012 + 0.056 * random() ** 2
        const u = l + 0.13 + random() * (death ? 0.57 : 0.39)
        const v = bend + (random() - 0.5) * 0.36
        ctx.fillStyle = color + 'fb'
        ctx.beginPath()
        ctx.ellipse(u, v, s * (1 + random() * 1.6), s, 0.07, 0, TAU)
        ctx.fill()
        if (s > 0.048) {
          ctx.fillStyle = '#ffffffa6'
          disc(ctx, u - 0.32 * s, v - 0.35 * s, s * 0.22)
        }
      }
      ctx.restore()
    }
    // Uneven pigment and a few white skips inside the wash.
    for (let i = 0; i < (death ? 19 : 9); i++) {
      ctx.rotate(2.4)
      const d = random() * 0.57
      poly(
        ctx,
        [d, 0, d + 0.1, 0.012, d + 0.23 + random() * 0.22, -0.04, d + 0.12, -0.026],
        i % 4 ? '#14112428' : '#ffffff88',
      )
    }
    residue(ctx, p, random)
    ctx.restore()
    this.dirty = true
  }
}

// Tileable layers of drifting cloud far below the stonework. Generate once
// when entering a match so the sky costs one texture lookup per fragment.
export function mist() {
  const raster = surface(512, true),
    ctx = raster.ctx
  const rand = noise(0.7444)
  ctx.fillStyle = '#181818'
  ctx.fillRect(0, 0, 512, 512)
  for (const cells of [4, 8, 16, 32, 64]) {
    const layer = surface(cells + 2)
    const grid = Array.from({ length: cells * cells }, () => Math.floor(rand() * 200))
    for (let j = 0; j < cells + 2; j++)
      for (let i = 0; i < cells + 2; i++) {
        const lum = grid[((i + cells - 1) % cells) + cells * ((j + cells - 1) % cells)]
        layer.ctx.fillStyle = `rgb(${lum},${lum},${lum})`
        layer.ctx.fillRect(i, j, 1, 1)
      }
    ctx.globalAlpha = 1.62 / Math.sqrt(cells)
    ctx.drawImage(layer.ctx.canvas, 1, 1, cells, cells, 0, 0, 512, 512)
    layer.map.dispose()
  }
  return raster.map
}
