import { Vector4, type PointLight } from 'three'
import { broken, type Game } from './model.ts'
import { active, layout } from './terrain.ts'
import { LAMP } from './systems/courts.ts'
import { fuel } from './systems/lamps.ts'

// What lights the Lamp House, and what stands in the way. StageLight draws both
// into the picture it already lays over the court, so a room full of lamps
// costs no light source. Lamps come first in `pools`. Only they cast shadows.
export const POOLS = 24
export const CASTERS = 40

// How brightly each lamp burns on screen, from 0 to a little over 1. A lamp
// flares as it catches and gutters before it goes out.
const flames = new Map<number, { level: number; flare: number }>()
export const flame = (id: number) => flames.get(id)?.level ?? 0

// The boss puts all but two out as it walks in. Its rows already say so, so
// the match only holds the picture back. Seconds left of the introduction at
// which each one goes.
export const goneBy = (i: number) => 4.1 - i * 0.62
export function showing(game: Game, i: number) {
  const { lamps } = layout(game)
  if (game.phase === 'intro' && game.actors.some((a) => a.lampblack && a.hp > 0) && game.timer > goneBy(i))
    return LAMP.full
  return fuel(game, lamps[i])
}

// How much of this light falls on a spot, 0 to 1, as of the last picture.
let shown: LampLight | undefined
export function brightness(x: number, z: number) {
  if (!shown?.lamps.value && !shown?.count.value) return 1
  let dark = 1
  for (let i = 0; i < shown.count.value; i++) {
    const p = shown.pools[i]
    dark *= 1 - p.w * Math.min(1, Math.max(0, 1.3 * (1 - Math.hypot(p.x - x, p.y - z) / p.z)))
  }
  return 1 - dark
}

export class LampLight {
  readonly pools = Array.from({ length: POOLS }, () => new Vector4())
  readonly casters = Array.from({ length: CASTERS }, () => new Vector4())
  readonly lamps = { value: 0 }
  readonly count = { value: 0 }
  readonly blockers = { value: 0 }
  // How far the whole room has come out of the dark, 0 to 1.
  readonly dawn = { value: 0 }

  private pool(x: number, z: number, r: number, light: number) {
    if (this.count.value < POOLS && r > 0.1 && light > 0.01)
      this.pools[this.count.value++].set(x, z, r, Math.min(1, light))
  }
  private caster(x: number, z: number, r: number) {
    if (this.blockers.value >= CASTERS) return
    for (let i = 0; i < this.lamps.value; i++) {
      const p = this.pools[i]
      if ((p.x - x) ** 2 + (p.y - z) ** 2 > (p.z + r) ** 2) continue
      this.casters[this.blockers.value++].set(x, z, r, 0)
      return
    }
  }

  update(game: Game, dt: number, clock: number, lights: readonly PointLight[], calm: boolean) {
    const map = layout(game)
    this.count.value = this.blockers.value = this.lamps.value = 0
    // The house stays lit once nothing is left to put it out.
    const over = game.phase === 'draft' || game.phase === 'exit' || game.phase === 'ascend'
    this.dawn.value += (Number(over) - this.dawn.value) * (1 - Math.exp(-1.1 * dt))
    shown = this
    if (!map.lamps.length) return flames.clear()

    map.lamps.forEach((b, i) => {
      let at = flames.get(b.id)
      const oil = showing(game, i)
      if (!at) flames.set(b.id, (at = { level: oil ? 1 : 0, flare: 0 }))
      if (oil && at.level < 0.15) at.flare = 1
      at.flare *= Math.exp(-3.2 * dt)
      // The last of the oil burns low.
      const want = oil ? 0.72 + 0.28 * Math.min(1, oil / 4) : 0
      at.level += (want - at.level) * (1 - Math.exp(-(want ? 11 : 7) * dt))
      const waver = calm
        ? 0
        : 0.035 * Math.sin(clock * 7.3 + i * 2) +
          0.025 * Math.sin(clock * 13.1 + i * 5) +
          (oil === 1 ? 0.14 * Math.sin(clock * 21 + i) : 0)
      const glow = at.level * (1 + waver)
      this.pool(b.x, b.z, LAMP.r * 1.32 * glow + 1.7 * at.flare, glow * 1.15)
    })
    this.lamps.value = this.count.value

    for (const f of game.fields) {
      const left = Math.min(1, f.life * 2)
      if (f.kind === 'fire') this.pool(f.x, f.z, (f.r + 2.6) * left, 0.95)
      else if (f.kind === 'storm') this.pool(f.x, f.z, (f.r + 2) * left, 0.8)
    }
    // Any spell throws light while it flies and as it lands.
    for (const l of lights)
      if (l.intensity > 1)
        this.pool(l.position.x, l.position.z, 1.6 + 0.75 * Math.sqrt(l.intensity), l.intensity / 16)
    for (const a of game.actors) {
      if (a.hp <= 0) continue
      // Everyone on the team can see their own feet, and a loaded flame helps.
      if (a.kind === 'player') {
        const torch = a.queue.reduce((n, e) => n + Number(e === 'b' || e === 'y'), 0)
        this.pool(a.x, a.z, 2.7 + 0.6 * torch, 0.42 + 0.12 * torch)
      } else if (a.burn > 0) this.pool(a.x, a.z, 2.6, 0.75)
      else if (a.kind === 'wick') this.pool(a.x, a.z, 2.3, 0.7)
      if (a.kind !== 'inkball' && a.y < 2) this.caster(a.x, a.z, 0.4 * a.scale)
    }
    for (const b of map.covers) {
      if (b.lamp || !active(game, b) || broken(game, b)) continue
      // A long piece is a row of posts.
      const n = Math.max(1, Math.round(b.w / b.d))
      for (let i = 0; i < n; i++) {
        const along = ((i + 0.5) / n - 0.5) * b.w
        this.caster(b.x + Math.cos(b.yaw) * along, b.z - Math.sin(b.yaw) * along, (b.d / 2) * 1.05)
      }
    }
  }

  reset() {
    flames.clear()
    this.count.value = this.lamps.value = this.blockers.value = 0
    this.dawn.value = 0
  }
}
