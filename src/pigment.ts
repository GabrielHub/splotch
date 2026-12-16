import { CanvasTexture, DataTexture, RedFormat, LinearFilter, SRGBColorSpace } from 'three'
import { type Block } from './model.ts'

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
  ctx.fillStyle = '#adadad'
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
      line([0, 5.55, 1.93, 3.93, 4, 3.93, 4, 2.18, 5.55, 0], 0.19, '#767676')
      line([0, 5.55, 1.93, 3.93, 4, 3.93, 4, 2.18, 5.55, 0], 0.065, '#cccccc')
      line([0, 4.55, 1.95, 3.43, 3.43, 3.43, 3.43, 1.95, 4.55, 0], 0.065, '#777777')
      line([2, 3.7, 3.68, 3.7, 3.68, 2], 0.058, '#777777', [0.07, 0.115])
      line([0.36, 6.05, 1.44, 5.06, 1.44, 9.4, 1.74, 9.7, 1.74, 24], 0.07, '#979797')
      line([0.22, 6, 0.22, 24], 0.062, '#eeeeee')
      poly(ctx, [0, 4.09, 0.34, 3.7, 0, 5.37], '#fff')
      poly(ctx, [0.07, 6.2, 0.83, 5.67, 0.4, 6.21, 0.4, 8.02], '#a2a2a2')
      poly(ctx, [0.07, 6.2, 0.44, 6.03, 0.3, 6.4], '#fff')
      poly(ctx, [0.43, 10.25, 1.13, 9.4, 1.13, 11.3, 0.43, 12.15], '#aeaeae')
      poly(ctx, [0.43, 10.25, 1.13, 9.4, 0.64, 10.34, 0.43, 12.15], '#f2f2f2')
      poly(ctx, [1.93, 3.62, 2.3, 3.27, 3.04, 3.04, 2.28, 3.1], '#f6f6f6')
      for (const n of [8.8, 13.3, 17.8, 22.3]) {
        poly(ctx, [0, n, 0.63, n - 0.42, 0, n + 0.34], '#e8e8e8')
        poly(ctx, [0, n + 0.4, 0.78, n - 0.26, 0, n + 0.88], '#858585')
      }
      ctx.restore()
    }
  }
  ctx.save()
  ctx.scale(3.08, 3.08)
  ctx.translate(0, 0.1)
  crest(ctx, '#7f7f7f', '#cccccc')
  ctx.restore()
  ctx.fillStyle = 'rgba(70,70,70,.15)'
  for (let i = -160; i <= 160; i++)
    for (let j = -160; j <= 160; j++) {
      const x = (i + 0.5 * (j % 2)) * 0.154,
        y = j * 0.154
      const strength = Math.sin(0.93 * x + 0.48 * y) * Math.cos(0.21 * x - 0.79 * y)
      if (strength > 0.33) disc(ctx, x, y, 0.044 * strength)
    }
  for (let i = 0; i < 35000; i++) {
    ctx.fillStyle = random() < 0.5 ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.32)'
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

export class Pigment {
  readonly field = surface(1024)
  readonly occlusion = surface(512)
  private readonly samples = new Uint8Array(25 * 25)
  readonly depth = new DataTexture(this.samples, 25, 25, RedFormat)
  private dirty = false

  height(b: Block, value: number) {
    this.samples[b.x / 2 + 12 + 25 * (b.z / 2 + 12)] = Math.round(value * 255)
    this.depth.needsUpdate = true
  }
  private nextUpload = 0

  reset() {
    const { ctx } = this.field
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    this.dirty = true
    this.nextUpload = 0
    this.samples.fill(0)
    this.depth.minFilter = this.depth.magFilter = LinearFilter
    this.depth.needsUpdate = true
    this.flush(0)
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

  stamp(x: number, z: number, r: number, color: string, death = false) {
    if (r <= 0) return
    const ctx = this.field.ctx
    const random = noise(x * 0.91241 + z * 0.67831 + r)
    const unit = ctx.canvas.width / FIELD
    const pixels = Math.max(3, unit * r)
    ctx.save()
    ctx.translate(ctx.canvas.width * 0.5 + x * unit, ctx.canvas.height * 0.5 + z * unit)
    ctx.scale(pixels, pixels)
    ctx.rotate(random() * TAU)
    // Stained mineral fibres radiate from the impact. Keep the grout and
    // engraving legible instead of painting an opaque decal over the scene.
    const wash = ctx.createRadialGradient(0, 0, 0.15, 0, 0, 1.16)
    wash.addColorStop(0, color + 'ed')
    wash.addColorStop(0.48, color + 'c9')
    wash.addColorStop(0.83, color + '6e')
    wash.addColorStop(1, color + '00')
    ctx.fillStyle = wash
    ctx.fillRect(-1.2, -1.2, 2.4, 2.4)
    for (let i = 0; i < 44; i++) {
      ctx.rotate(random() * TAU)
      const length = 0.71 + random() ** 2 * 0.77
      const w = 0.012 + random() ** 3 * 0.08
      poly(ctx, [0.3, -w, 0.7, 0.04, length, 0, 0.62, w + 0.047], color + (i % 3 ? '75' : 'af'))
    }
    if (death) {
      // A KO leaves a scalloped pool with spatters and long, tapering fingers.
      ctx.fillStyle = color + 'f8'
      disc(ctx, 0, 0, 0.55)
      for (let i = 0; i < 24; i++) {
        ctx.rotate(TAU / 24 + random() * 0.087)
        const l = 0.6 + 0.8 * random() ** 2,
          w = 0.05 + 0.145 * random()
        ctx.beginPath()
        ctx.moveTo(0.22, -w * 1.55)
        ctx.bezierCurveTo(0.74, -w, l - 0.13, -w * 0.06, l, 0.02)
        ctx.bezierCurveTo(l + 0.067, w * 0.7, l - 0.07, w * 0.83, l - 0.125, w * 0.45)
        ctx.quadraticCurveTo(0.65, w * 0.5, 0.3, w * 1.72)
        ctx.fill()
        disc(ctx, 0.48, 0.08, 0.12 + random() * 0.24)
        for (let j = 0; j < 4; j++) {
          const s = 0.013 + 0.07 * random() ** 3
          ctx.beginPath()
          ctx.ellipse(
            l + 0.1 + random() * 0.55,
            random() * 0.28 - 0.14,
            s * (1 + random()),
            s,
            random() * 0.4 - 0.2,
            0,
            TAU,
          )
          ctx.fill()
        }
      }
    }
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
  ctx.fillStyle = '#18181c'
  ctx.fillRect(0, 0, 512, 512)
  for (const cells of [4, 8, 16, 32, 64]) {
    const layer = surface(cells + 2)
    const grid = Array.from({ length: cells * cells }, () => Math.floor(rand() * 200))
    for (let j = 0; j < cells + 2; j++)
      for (let i = 0; i < cells + 2; i++) {
        const lum = grid[((i + cells - 1) % cells) + cells * ((j + cells - 1) % cells)]
        layer.ctx.fillStyle = 'rgb(' + lum + ',' + lum + ',' + Math.floor(lum * 1.07) + ')'
        layer.ctx.fillRect(i, j, 1, 1)
      }
    ctx.globalAlpha = 1.62 / Math.sqrt(cells)
    ctx.drawImage(layer.ctx.canvas, 1, 1, cells, cells, 0, 0, 512, 512)
    layer.map.dispose()
  }
  return raster.map
}
