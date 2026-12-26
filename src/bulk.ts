import { DataTexture, LinearFilter, RedFormat } from 'three'
import { cameraPosition, float, Fn, If, max, min, normalize, smoothstep, texture, uniform } from 'three/tsl'
import { look, shown } from './looks.ts'
import { broken, type Game } from './model.ts'
import type { Shade } from './shade.ts'
import { FIELD } from './sunlight.ts'
import { layout } from './terrain.ts'

// How high whatever stands on the court reaches, seen from above. Smoke asks it
// how near a wall or a fighter is behind it, and thins out there instead of
// ending in a straight cut. The picture's own depth would answer that too, but
// reading it back in the middle of a frame costs 2.5 ms at 4K.
export const softSmoke = look('softSmoke', {
  title: 'Smoke that thins out where it meets a wall or a fighter',
  on: true,
  ms: 0.1,
})

const CELLS = 256
const CELL = FIELD / CELLS
// The tallest thing it can hold, in metres.
const TOP = 6
// How far off smoke begins to thin.
const NEAR = 0.55

class Bulk {
  private readonly still = new Uint8Array(CELLS * CELLS)
  private readonly bytes = new Uint8Array(CELLS * CELLS)
  private readonly map = new DataTexture(this.bytes, CELLS, CELLS, RedFormat)
  private readonly heights = texture(this.map) as Shade
  // 1 while the map is kept up to date.
  private readonly live = uniform(0) as Shade
  private standing = ''

  constructor() {
    this.map.minFilter = this.map.magFilter = LinearFilter
    this.map.needsUpdate = true
  }

  // Lay a shape on the map, higher than what is there. `height` answers in the
  // shape's own metres from its middle.
  private lay(to: Uint8Array, x: number, z: number, far: number, height: (dx: number, dz: number) => number) {
    const first = (v: number) => Math.max(0, Math.floor((v - far) / CELL + CELLS / 2))
    const last = (v: number) => Math.min(CELLS - 1, Math.ceil((v + far) / CELL + CELLS / 2))
    for (let j = first(z); j <= last(z); j++)
      for (let i = first(x); i <= last(x); i++) {
        const h = height((i + 0.5 - CELLS / 2) * CELL - x, (j + 0.5 - CELLS / 2) * CELL - z)
        const at = j * CELLS + i
        if (h > 0) to[at] = Math.max(to[at], Math.min(255, (h / TOP) * 255))
      }
  }

  // Call it on a frame that draws smoke.
  update(game: Game) {
    this.live.value = Number(shown(softSmoke))
    if (!shown(softSmoke)) return
    const up = layout(game).covers.filter((b) => !broken(game, b))
    const key = game.layout + up.map((b) => `${b.id}@${b.x.toFixed(1)},${b.z.toFixed(1)}`).join()
    if (key !== this.standing) {
      this.standing = key
      this.still.fill(0)
      for (const b of up) {
        const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)]
        this.lay(this.still, b.x, b.z, Math.hypot(b.w, b.d) / 2, (dx, dz) =>
          Math.abs(dx * c - dz * s) < b.w / 2 && Math.abs(dx * s + dz * c) < b.d / 2 ? b.h : 0,
        )
      }
    }
    this.bytes.set(this.still)
    for (const a of game.actors) {
      if (a.hp <= 0) continue
      const r = 0.62 * a.scale
      this.lay(this.bytes, a.x, a.z, r, (dx, dz) => {
        const q = (dx * dx + dz * dz) / (r * r)
        return q < 1 ? a.y + 2.1 * a.scale * Math.sqrt(1 - q) : 0
      })
    }
    this.map.needsUpdate = true
  }
  rest() {
    this.live.value = 0
  }

  // How far a point is under the top of whatever stands there. Above 0 is inside.
  private readonly under = (p: Shade): Shade =>
    this.heights.sample(p.xz.div(FIELD).add(0.5)).level(0).r.mul(TOP).sub(p.y)

  // For a flat puff: 1 in the open, 0 where it touches something behind it.
  readonly clear = Fn(([p]: [Shade]) => {
    const open = float(1).toVar()
    If(this.live.greaterThan(0), () => {
      const away = normalize(p.sub(cameraPosition)).toVar()
      for (const step of [0, 0.35, 0.7, 1]) {
        const met = smoothstep(-0.12, 0.12, this.under(p.add(away.mul(step * NEAR))))
        open.assign(min(open, max(step, met.oneMinus())))
      }
    })
    return open
  })
  // For smoke with a body: how much of it there is room for at a point.
  readonly room = Fn(([p]: [Shade]) => {
    const open = float(1).toVar()
    If(this.live.greaterThan(0), () => {
      open.assign(smoothstep(-0.3, 0.1, this.under(p)).oneMinus())
    })
    return open
  })
}
export const bulk = new Bulk()
