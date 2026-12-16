import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three'
import { MAP, type Block } from './model.ts'

const TAU = Math.PI * 2
export const FIELD = 36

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
  ctx.fillStyle = '#d0d0d0'
  ctx.fillRect(-18, -18, 36, 36)
  const ring = (r: number, w: number, color: string, dashes: number[] = []) => {
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.setLineDash(dashes)
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, TAU)
    ctx.stroke()
  }
  ring(15.55, 1.4, '#555555')
  ring(15.45, 0.35, '#292929')
  ring(15.5, 0.2, '#bcbcbc', [0.84, 0.68])
  ring(14.7, 0.1, '#fff')
  ring(14.48, 0.025, '#666')
  ring(13.95, 0.035, '#aaa')
  ring(9, 0.055, '#eee')
  ring(8.83, 0.06, '#bebebe', [0.1, 0.21])
  ring(4.02, 0.08, '#b1b1b1')
  ring(3.85, 0.075, '#fff', [2.54, 0.48])
  ring(3.6, 0.15, '#b1b1b1', [0.06, 0.1756])
  ctx.save()
  ctx.scale(3.08, 3.08)
  ctx.translate(0, 0.1)
  crest(ctx, '#acacac', '#ddd')
  ctx.restore()
  for (let i = 0; i < 16; i++) {
    ctx.save()
    ctx.rotate((i * TAU) / 16)
    poly(ctx, [-0.43, 14.63, 0, 14.22, 0.43, 14.63], '#fff')
    if (i % 2 === 0) {
      poly(ctx, [-1.6, 14.44, -0.8, 13.89, 0, 14.12, 0.8, 13.89, 1.6, 14.44, 0, 13.69], '#a3a3a3')
      for (const side of [-1, 1]) {
        ctx.save()
        ctx.scale(side, 1)
        poly(ctx, [1.6, 13.8, 1.11, 13.52, 0.75, 12.94, 1.12, 13.17], '#fff')
        poly(ctx, [1.11, 4.15, 0.25, 4.88, -0.25, 4.88, -1.11, 4.15, 0, 4.49], '#e6e6e6')
        ctx.restore()
      }
    } else {
      for (let j = 0; j < 3; j++)
        poly(
          ctx,
          [-0.6, 13.4 - j * 0.39, 0.6, 13.4 - j * 0.39, 0.4, 13.17 - j * 0.39, -0.4, 13.17 - j * 0.39],
          j === 0 ? '#eee' : '#bcbcbc',
        )
    }
    ctx.restore()
  }
  // Offset dot screen and scattered flecks of aggregate soften the repeating grid.
  ctx.fillStyle = 'rgba(25,25,25,.19)'
  for (let i = -110; i <= 110; i++)
    for (let j = -110; j <= 110; j++) {
      const x = (i + 0.5 * (j % 2)) * 0.144,
        y = j * 0.144
      const r = Math.hypot(x, y)
      const size = Math.max((r - 12) * 0.017, (3.82 - r) * 0.01, 0.017 * Math.sin(x * 0.72 + y * 1.1) - 0.005)
      if (size > 0.012 && r < 15) disc(ctx, x, y, size)
    }
  for (let i = 0; i < 13000; i++) {
    ctx.fillStyle = random() < 0.5 ? 'rgba(0,0,0,.055)' : 'rgba(255,255,255,.3)'
    const x = random() * 34 - 17,
      y = random() * 34 - 17
    const s = 0.014 + random() ** 3 * 0.057
    ctx.fillRect(x, y, s, s * 0.64)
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
  readonly field = surface(1536)
  readonly occlusion = surface(512)
  private dirty = false
  private nextUpload = 0

  reset() {
    const { ctx } = this.field
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    this.dirty = true
    this.nextUpload = 0
    this.contacts(new Set())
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

  contacts(gone: Set<Block>) {
    const { ctx, map } = this.occlusion
    ctx.save()
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 512, 512)
    ctx.translate(256, 256)
    ctx.scale(512 / FIELD, 512 / FIELD)
    for (const b of MAP) {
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

  stamp(x: number, z: number, r: number, color: string) {
    if (r <= 0) return
    const ctx = this.field.ctx
    const random = noise(x * 0.91241 + z * 0.67831 + r)
    const unit = ctx.canvas.width / FIELD
    const pixels = Math.max(3, unit * r)
    ctx.save()
    ctx.translate(ctx.canvas.width * 0.5 + x * unit, ctx.canvas.height * 0.5 + z * unit)
    ctx.scale(pixels, pixels)
    ctx.rotate(random() * TAU)
    const drop = new Path2D()
    const spray = new Path2D()
    // Join uneven lobes to thin fingers that taper into satellite drops.
    const lobes = 10 + Math.floor(random() * 7)
    drop.moveTo(0.86, 0)
    let extent = 0.86
    for (let i = 0; i < lobes; i++) {
      const prev = (i * TAU) / lobes,
        next = ((i + 1) * TAU) / lobes
      const a = prev + (next - prev) * (0.28 + random() * 0.44)
      const c = Math.cos(a),
        s = Math.sin(a)
      const l = 0.89 + random() ** 2 * 0.47
      const w = (0.026 + random() * 0.16) * (1.6 - l)
      const neck = 0.71 + random() * 0.29
      drop.bezierCurveTo(
        Math.cos(prev) * extent,
        Math.sin(prev) * extent,
        c * neck + s * w,
        s * neck - c * w,
        c * l + s * w,
        s * l - c * w,
      )
      drop.quadraticCurveTo(c * (l + w * 2), s * (l + w * 2), c * l - s * w, s * l + c * w)
      extent = i === lobes - 1 ? 0.86 : 0.68 + random() * 0.35
      drop.quadraticCurveTo(
        c * extent - s * w,
        s * extent + c * w,
        Math.cos(next) * extent,
        Math.sin(next) * extent,
      )
      if (random() < 0.64) {
        const d = l + 0.09 + random() * 0.31
        const sr = 0.018 + random() * 0.078
        spray.moveTo(c * d + sr, s * d)
        spray.arc(c * d, s * d, sr, 0, TAU)
      }
    }
    drop.closePath()
    drop.addPath(spray)
    for (let i = 0; i < 32; i++) {
      const a = random() * TAU,
        d = 1 + random() ** 2 * 0.88
      const dx = d * Math.cos(a),
        dz = d * Math.sin(a),
        size = 0.01 + random() * 0.031
      drop.moveTo(dx + size, dz)
      drop.arc(dx, dz, size, 0, TAU)
    }
    ctx.fillStyle = color
    ctx.strokeStyle = 'rgba(20,11,28,.8)'
    ctx.lineWidth = 1.92 / pixels
    ctx.lineJoin = 'round'
    ctx.stroke(drop)
    ctx.fill(drop)
    ctx.save()
    ctx.clip(drop)
    const thick = ctx.createRadialGradient(-0.12, -0.17, 0.04, 0, 0, 1.37)
    thick.addColorStop(0, 'rgba(255,255,255,.088)')
    thick.addColorStop(0.6, 'rgba(255,255,255,0)')
    thick.addColorStop(0.96, 'rgba(26,0,43,.133)')
    ctx.fillStyle = thick
    ctx.fillRect(-1.8, -1.8, 3.6, 3.6)
    ctx.translate(0.019, 0.029)
    ctx.lineWidth = 0.026
    ctx.strokeStyle = 'rgba(255,255,255,.75)'
    ctx.stroke(drop)
    ctx.translate(-0.05, -0.061)
    ctx.strokeStyle = 'rgba(18,0,35,.19)'
    ctx.stroke(drop)
    ctx.restore()
    ctx.fillStyle = 'rgba(255,255,255,.52)'
    for (let i = 0; i < 6; i++) {
      const a = random() * TAU,
        d = 0.4 + random() * 0.29
      disc(ctx, Math.cos(a) * d, Math.sin(a) * d, 0.006 + random() * 0.015)
    }
    ctx.restore()
    this.dirty = true
  }
}
