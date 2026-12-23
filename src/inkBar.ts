// Health and mana held as ink in a tube. The level is always the true value:
// a loss shows at once and only the ink that left it is still in the air. The
// canvas is redrawn while something moves and left alone when the ink is still.
import { BEAT } from './heartbeat'
import { calm } from './motion'

const POINTS = 7
const FRESH = '#7cffb4'
const PALE = '#fff4e6'
const KEY = '#18131b'
// Room beside the bar, in bar heights.
const SIDE = 6
const HOLD = 0.11
const MOST = 26

// Torn ink on its way out. A slab has a width, a drop is round.
type Piece = {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  r: number
  turn: number
  spin: number
  wait: number
  age: number
  life: number
  shape: number[]
}
type Film = { from: number; to: number; age: number }

const random = (a: number, b: number) => a + Math.random() * (b - a)

export class InkBar {
  private canvas = document.createElement('canvas')
  // Drawn in main memory. It is a tiny picture, and starting the graphics card
  // on it could hold up a fight.
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!
  private w = 0
  private h = 0
  private scale = 1
  private color = ''
  private value = -1
  private level = 0
  // The front of the ink, as a chain of springs from top to bottom.
  private at = new Float32Array(POINTS)
  private speed = new Float32Array(POINTS)
  private slosh = 0
  private clock = 0
  private pieces: Piece[] = []
  private films: Film[] = []
  private fresh = { from: 1, left: 0 }
  private stream = 0
  private bubble = 0
  private dripped = 0
  private lowest = 1
  private glint = -1
  private beat = 0
  private opening = false
  private low = false
  private dirty = true

  private kind: 'life' | 'mana'

  constructor(host: HTMLElement, kind: 'life' | 'mana') {
    this.kind = kind
    this.canvas.ariaHidden = 'true'
    host.append(this.canvas)
    const watch = new ResizeObserver(() => {
      if (!host.isConnected) return watch.disconnect()
      this.fit(host)
    })
    watch.observe(host)
  }

  private get over() {
    return this.kind === 'life' ? 3.4 : 0.7
  }
  private fit(host: HTMLElement) {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    this.w = w
    this.h = h
    this.scale = Math.min(2, devicePixelRatio || 1)
    const wide = w + 2 * SIDE * h,
      tall = h * (1 + 2 * this.over)
    this.canvas.width = Math.ceil(wide * this.scale)
    this.canvas.height = Math.ceil(tall * this.scale)
    this.canvas.style.cssText = `width:${wide}px;height:${tall}px;left:${-SIDE * h}px;top:${-this.over * h}px`
    this.color = ''
    this.dirty = true
  }

  // Fills from empty, as the panel comes in at the start of a fight.
  open() {
    if (calm.matches) return
    this.level = 0
    this.opening = this.dirty = true
  }

  set(value: number, low = false) {
    if (this.low !== low) {
      this.low = low
      this.color = ''
      this.beat = 0
      this.dirty = true
    }
    const before = this.value
    if (value === before) return
    this.value = value
    this.dirty = true
    if (before < 0 || calm.matches) {
      if (!this.opening) this.level = value
      return
    }
    if (value < before) {
      const top = Math.min(this.level, before)
      this.level = Math.min(this.level, value)
      if (top > value) this.lose(value, top)
    } else if (this.kind === 'life') this.gain(before, value)
    if (this.kind === 'mana') {
      this.lowest = Math.min(this.lowest, value)
      if (value >= 1) {
        if (this.lowest < 0.5) this.glint = 0
        if (this.lowest < 0.9) this.kick(0.9)
        this.lowest = 1
      }
    }
  }

  // Throws the front along the bar. Force is in bar heights.
  private kick(force: number) {
    const push = force * this.h * 21
    const lean = Math.random() < 0.5 ? 1 : -1
    for (let i = 0; i < POINTS; i++) {
      const y = (i / (POINTS - 1)) * 2 - 1
      this.speed[i] += push * (0.45 + 0.55 * y * lean + random(-0.2, 0.2))
    }
    this.slosh = Math.min(1, this.slosh + Math.abs(force) * 0.8)
  }

  private lose(value: number, top: number) {
    const lost = top - value,
      { w, h } = this
    if (this.kind === 'mana') {
      if (lost < 0.025) return
      this.films.push({ from: value, to: top, age: 0 })
      if (this.films.length > 4) this.films.shift()
      this.kick(-0.35 - lost * 1.6)
      for (let i = 0; i < 2; i++)
        this.drop(top * w, random(0.25, 0.75) * h, random(3, 9), random(-3, 1), random(0.09, 0.17), 0.24)
      return
    }
    if (lost < 0.015) {
      // Burning wears it down a drip at a time.
      this.dripped += lost
      if (this.dripped < 0.02) return
      this.dripped = 0
      this.kick(-0.25)
      this.drop(value * w, h * 0.8, random(-1, 2), random(-3, 0), random(0.14, 0.22), 0.5)
      return
    }
    const force = Math.min(1, lost * 2.6)
    this.kick(-0.7 - force * 1.1)
    // The part that was knocked off flashes where it was, then breaks up.
    const count = Math.max(1, Math.min(6, Math.round((lost * w) / (h * 2))))
    const wide = (lost * w) / count
    for (let i = 0; i < count; i++)
      this.add({
        x: value * w + wide * (i + 0.5),
        y: h / 2,
        vx: random(-3, 5) * h + force * i * h,
        vy: -random(7, 11 + force * 6) * h,
        w: wide,
        r: h / 2,
        turn: 0,
        spin: random(-9, 9),
        wait: HOLD + i * 0.012,
        age: 0,
        life: 0.46,
      })
    for (let i = 0; i < 3 + force * 8; i++)
      this.drop(
        (value + lost * Math.random()) * w,
        random(0.1, 0.7) * h,
        random(-6, 10),
        -random(5, 15),
        random(0.1, 0.34),
        random(0.34, 0.55),
        HOLD,
      )
  }

  private gain(before: number, value: number) {
    const got = value - before
    if (this.fresh.left <= 0) this.fresh.from = this.level
    this.fresh.left = 0.5
    if (got < 0.02) return
    this.stream = Math.min(0.42, 0.2 + got * 0.5)
  }

  private add(part: Omit<Piece, 'shape'>) {
    // Each scrap has its own torn outline.
    const shape = Array.from({ length: 9 }, (_, i) =>
      part.w ? (i % 2 ? random(0.5, 0.85) : random(0.95, 1.4)) : 1,
    )
    const piece = { ...part, shape }
    if (this.pieces.length >= MOST) this.pieces.shift()
    this.pieces.push(piece)
  }
  private drop(x: number, y: number, vx: number, vy: number, r: number, life: number, wait = 0) {
    const { h } = this
    this.add({ x, y, vx: vx * h, vy: vy * h, w: 0, r: r * h, turn: 0, spin: 0, wait, age: 0, life })
  }

  tick(dt: number) {
    if (!this.w || this.value < 0) return
    let moving = false
    if (dt > 0 && !calm.matches) moving = this.move(Math.min(dt, 0.05))
    else if (calm.matches) this.rest()
    if (!moving && !this.dirty) return
    // One more picture after the last move, with everything at rest.
    this.dirty = moving
    this.draw()
  }

  private rest() {
    this.level = this.value
    this.at.fill(0)
    this.speed.fill(0)
    this.pieces.length = this.films.length = 0
    this.slosh = this.stream = this.fresh.left = 0
    this.glint = -1
    this.opening = false
  }

  private move(dt: number) {
    const { h, at, speed } = this
    this.clock += dt
    let moving = false
    if (this.low && this.value > 0) {
      this.beat -= dt
      if (this.beat <= 0) {
        this.beat += BEAT
        this.kick(0.55)
      }
      moving = true
    }
    const gap = this.value - this.level
    if (gap > 0) {
      if (this.kind === 'mana' && !this.opening) this.level = this.value
      else {
        this.level += Math.max(gap * (1 - Math.exp(-dt * (this.opening ? 6 : 13))), dt * 0.12)
        if (this.level >= this.value - 0.002) {
          this.level = this.value
          if (this.opening || this.fresh.left > 0) this.kick(0.7)
          this.opening = false
        }
      }
      moving = true
    }
    if (this.stream > 0) {
      this.stream -= dt
      this.slosh = Math.max(this.slosh, 0.7)
      this.bubble -= dt
      if (this.bubble <= 0) {
        this.bubble = 0.035
        this.kick(0.16)
        this.drop(this.level * this.w, 0.1 * h, random(-5, 5), -random(4, 9), random(0.08, 0.16), 0.34)
      }
      moving = true
    }
    if (this.fresh.left > 0) {
      this.fresh.left -= dt
      moving = true
    }
    const steps = Math.ceil(dt / 0.009),
      t = dt / steps
    let most = 0
    for (let s = 0; s < steps; s++)
      for (let i = 0; i < POINTS; i++) {
        const near = (at[Math.max(0, i - 1)] + at[Math.min(POINTS - 1, i + 1)]) / 2 - at[i]
        speed[i] += (near * 900 - at[i] * 420 - speed[i] * 9) * t
        at[i] = Math.max(-h * 0.55, Math.min(h * 0.55, at[i] + speed[i] * t))
      }
    for (let i = 0; i < POINTS; i++) most = Math.max(most, Math.abs(at[i]), Math.abs(speed[i]) * 0.05)
    if (most > 0.12) moving = true
    else {
      at.fill(0)
      speed.fill(0)
    }
    this.slosh *= Math.exp(-dt * 4.5)
    if (this.slosh < 0.03) this.slosh = 0
    else moving = true
    for (const p of this.pieces) {
      if (p.wait > 0) {
        p.wait -= dt
        continue
      }
      p.age += dt
      p.vy += h * 58 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.turn += p.spin * dt
    }
    for (const f of this.films) f.age += dt
    if (this.pieces.length || this.films.length) moving = true
    this.pieces = this.pieces.filter((p) => p.age < p.life)
    this.films = this.films.filter((f) => f.age < 0.26)
    if (this.glint >= 0) {
      this.glint += dt / 0.3
      if (this.glint > 1) this.glint = -1
      moving = true
    }
    return moving
  }

  private draw() {
    const { ctx, w, h, at, kind } = this
    // Only a new tone or size asks the page for its color.
    this.color ||= getComputedStyle(this.canvas).color
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    ctx.setTransform(this.scale, 0, 0, this.scale, SIDE * h * this.scale, this.over * h * this.scale)
    const edge = this.level * w

    if (this.value > this.level && !this.opening && kind === 'life') {
      ctx.globalAlpha = 0.5
      ctx.fillStyle = FRESH
      ctx.fillRect(edge, 0, (this.value - this.level) * w, h)
      ctx.globalAlpha = 1
    }
    // A part that was just knocked off sits where it was for a moment, tucked
    // under the front so nothing shows between them.
    ctx.fillStyle = PALE
    for (const p of this.pieces) {
      if (p.wait <= 0 || !p.w) continue
      const from = Math.max(0, p.x - p.w / 2 - h * 0.6)
      ctx.fillRect(from, 0, p.x + p.w / 2 - from, h)
    }
    // Spent mana is drawn back into the tube as a thinning film.
    ctx.fillStyle = this.color
    for (const f of this.films) {
      const t = f.age / 0.26,
        far = (f.to + (f.from - f.to) * t * t) * w,
        thick = h * 0.5 * (1 - t * t)
      if (far <= edge) continue
      ctx.beginPath()
      ctx.moveTo(edge - 1, h / 2 - thick)
      ctx.quadraticCurveTo((edge + far) / 2, h / 2 - thick * 0.25, far, h / 2)
      ctx.quadraticCurveTo((edge + far) / 2, h / 2 + thick * 0.25, edge - 1, h / 2 + thick)
      ctx.fill()
    }
    if (this.level > 0) {
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(0, 0)
      const x = (i: number) => Math.max(0, Math.min(w, edge + at[i]))
      ctx.lineTo(x(0), 0)
      for (let i = 1; i < POINTS; i++) {
        const y = (i / (POINTS - 1)) * h,
          up = ((i - 1) / (POINTS - 1)) * h
        ctx.quadraticCurveTo(x(i - 1), up, (x(i - 1) + x(i)) / 2, (up + y) / 2)
      }
      ctx.lineTo(x(POINTS - 1), h)
      ctx.lineTo(0, h)
      ctx.closePath()
      ctx.fill()
      ctx.clip()
      if (this.fresh.left > 0) {
        ctx.globalAlpha = Math.min(1, this.fresh.left / 0.4)
        ctx.fillStyle = FRESH
        ctx.fillRect(this.fresh.from * w, 0, w, h)
      }
      // Light along the top and a darker foot. A blow sends a swell down both.
      this.band(edge, 0, 0.24, 0.42, '#ffffff')
      this.band(edge, h, -0.2, 0.17, '#000000')
      // A pale front, so the level can be read against any color.
      ctx.strokeStyle = PALE
      ctx.lineWidth = h * 0.26
      ctx.beginPath()
      for (let i = 0; i < POINTS; i++) ctx.lineTo(x(i), (i / (POINTS - 1)) * h)
      ctx.stroke()
      if (this.glint >= 0) {
        const g = this.glint * (w + 3 * h) - 2 * h
        ctx.globalAlpha = 0.85
        ctx.fillStyle = 'white'
        ctx.fillRect(g, 0, h * 1.3, h)
      }
      ctx.restore()
    }
    if (this.stream > 0) {
      // Healing falls in at the front of the ink.
      const thick = h * 0.2 * Math.min(1, this.stream / 0.12)
      ctx.fillStyle = FRESH
      ctx.beginPath()
      ctx.moveTo(edge - thick * 0.6, -this.over * h)
      ctx.lineTo(edge + thick * 0.6, -this.over * h)
      ctx.quadraticCurveTo(
        edge + thick * (1 + Math.sin(this.clock * 40) * 0.4),
        -h,
        edge + thick * 1.8,
        h * 0.5,
      )
      ctx.quadraticCurveTo(edge, h * 1.1, edge - thick * 1.8, h * 0.5)
      ctx.quadraticCurveTo(
        edge - thick * (1 - Math.sin(this.clock * 40) * 0.4),
        -h,
        edge - thick * 0.6,
        -this.over * h,
      )
      ctx.fill()
    }
    const inks = this.stream > 0 ? FRESH : this.color
    ctx.strokeStyle = KEY
    for (const p of this.pieces) {
      if (p.wait > 0) continue
      const t = p.age / p.life,
        shrink = 1 - t ** 3
      ctx.fillStyle = p.w && t < 0.18 ? PALE : inks
      if (p.w) {
        // A slab balls up into a blot as it goes.
        const ball = Math.min(1, t * 2.4)
        const long = (p.w / 2 + (p.r * 1.5 - p.w / 2) * ball) * shrink
        this.blot(p, long, p.r * (1 + 0.35 * ball) * shrink, p.turn)
      } else {
        const fast = Math.min(1.4, Math.hypot(p.vx, p.vy) / (h * 12))
        this.blot(p, p.r * shrink * (1 + fast), p.r * shrink, Math.atan2(p.vy, p.vx))
      }
      // The key line thins with the drop, so a small one isn't left as a ring.
      ctx.lineWidth = Math.min(Math.max(1, h * 0.12), p.r * shrink * 0.8)
      if (kind === 'life') ctx.stroke()
      ctx.fill()
    }
  }

  private blot({ x, y, shape }: Piece, long: number, tall: number, turn: number) {
    const { ctx } = this
    const n = shape.length,
      c = Math.cos(turn),
      d = Math.sin(turn)
    const px = (i: number) => Math.cos((i / n) * 6.2832) * shape[i % n] * long
    const py = (i: number) => Math.sin((i / n) * 6.2832) * shape[i % n] * tall
    ctx.beginPath()
    for (let i = 0; i <= n; i++) {
      const ax = px(i),
        ay = py(i),
        mx = (ax + px(i + 1)) / 2,
        my = (ay + py(i + 1)) / 2
      if (!i) ctx.moveTo(x + mx * c - my * d, y + mx * d + my * c)
      else
        ctx.quadraticCurveTo(
          x + ax * c - ay * d,
          y + ax * d + ay * c,
          x + mx * c - my * d,
          y + mx * d + my * c,
        )
    }
  }

  private band(edge: number, y: number, thick: number, alpha: number, color: string) {
    const { ctx, h } = this
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, y)
    if (this.slosh)
      for (let x = 0; x <= edge + h; x += h * 0.4)
        ctx.lineTo(x, y + thick * h * (1 + this.slosh * Math.sin(x / (h * 0.75) - this.clock * 17)))
    else {
      ctx.lineTo(0, y + thick * h)
      ctx.lineTo(edge + h, y + thick * h)
    }
    ctx.lineTo(edge + h, y)
    ctx.fill()
    ctx.globalAlpha = 1
  }
}
