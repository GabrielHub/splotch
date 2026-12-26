import { Color, Vector4 } from 'three'
import { ease } from './carved.ts'
import type { Glow } from './effects/draw.ts'
import { broken, type Game } from './model.ts'
import { active, layout } from './terrain.ts'
import { paced } from './systems/bosses/kit.ts'
import { CAUGHT, LAMPBLACK, SMOTHER } from './systems/bosses/lampblack.ts'
import { LAMP } from './systems/courts.ts'
import { fuel } from './systems/lamps.ts'
import { ENTRANCE, TOUCHDOWN } from './systems/tower.ts'

// What lights the Lamp House, and what stands in the way. StageLight draws both
// into the picture it already lays over the court, so a room full of lamps
// costs no light source. Whatever casts shadows comes first in `pools`: the
// lamps, then the brightest of the spells.
export const POOLS = 44
const SHADOWS = 3
export const CASTERS = 40
const WHITE = new Color(1, 1, 1)
const OIL = new Color(1, 0.72, 0.4)
const FLAME = new Color(1, 0.55, 0.24)
const SPARK = new Color(0.62, 0.42, 1)
const MOON = new Color(0.72, 0.8, 1)

// How brightly each lamp burns on screen, from 0 to a little over 1. A lamp
// flares as it catches and gutters before it goes out.
// `room` is what a snuffer held over it leaves the flame to stand in.
const flames = new Map<number, { level: number; flare: number; room: number }>()
export function flame(id: number) {
  const at = flames.get(id)
  return at ? at.level * at.room : 0
}
// How far up the boss still holds its bell, from 1 to 0 as it comes down on a
// lamp: slowly most of the way, then all at once.
export const held = (f: number) =>
  1 - 0.55 * ease((f - 0.12) / 0.78) - 0.45 * Math.min(1, Math.max(0, (f - 0.9) / 0.1)) ** 2

// The boss puts every lamp out as it comes. The match has its two burning all
// along, so only the picture waits: the ones it keeps out go first, one by one,
// then these two, which catch again as it strikes the floor. In seconds of the
// introduction, for the cues in stagecraft/cues.ts.
const goneBy = (n: number) => 0.7 + 0.42 * n
const BLACKOUT = 2
function showing(game: Game, i: number) {
  const { lamps } = layout(game)
  const oil = fuel(game, lamps[i])
  if (game.phase !== 'intro' || !game.actors.some((a) => a.lampblack && a.hp > 0)) return oil
  const t = ENTRANCE - game.timer
  if (oil) return t > BLACKOUT && t < ENTRANCE - TOUCHDOWN ? 0 : oil
  const n = lamps.slice(0, i).filter((b) => !fuel(game, b)).length
  return t < goneBy(n) ? LAMP.full : 0
}

// How much of this light falls on a spot, 0 to 1, as of the last picture.
let shown: LampLight | undefined
const show = (light: LampLight) => (shown = light)
export function brightness(x: number, z: number) {
  if (!shown?.lamps.value && !shown?.count.value) return 1
  let dark = 1
  for (let i = 0; i < shown.count.value; i++) {
    const p = shown.pools[i]
    dark *= 1 - p.w * Math.min(1, Math.max(0, 1.3 * (1 - Math.hypot(p.x - x, p.y - z) / p.z)))
  }
  return 1 - dark
}

// How much of its outline a body standing there keeps.
export const outlined = (x: number, z: number) => Math.min(1, Math.max(0, brightness(x, z) * 1.9 - 0.25))

export class LampLight {
  readonly pools = Array.from({ length: POOLS }, () => new Vector4())
  readonly hues = Array.from({ length: POOLS }, () => new Color())
  readonly casters = Array.from({ length: CASTERS }, () => new Vector4())
  readonly lamps = { value: 0 }
  readonly count = { value: 0 }
  readonly blockers = { value: 0 }
  // How far the whole room has come out of the dark, 0 to 1.
  readonly dawn = { value: 0 }

  private pool(x: number, z: number, r: number, light: number, hue: Color) {
    if (this.count.value >= POOLS || r <= 0.1 || light <= 0.01) return
    this.hues[this.count.value].copy(hue).lerp(WHITE, 0.16)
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

  update(game: Game, dt: number, clock: number, glows: Glow[], calm: boolean) {
    const map = layout(game)
    this.count.value = this.blockers.value = this.lamps.value = 0
    // The house stays lit once nothing is left to put it out.
    const over =
      game.phase === 'draft' || game.phase === 'ascend' || (game.mode === 'pvp' && game.phase === 'over')
    this.dawn.value += (Number(over) - this.dawn.value) * (1 - Math.exp(-1.1 * dt))
    show(this)
    if (!map.lamps.length) return flames.clear()

    const keeper = game.actors.find((a) => a.lampblack && a.hp > 0)
    map.lamps.forEach((b, i) => {
      let at = flames.get(b.id)
      const oil = showing(game, i)
      if (!at) flames.set(b.id, (at = { level: oil ? 1 : 0, flare: 0, room: 1 }))
      if (oil && at.level < 0.15) at.flare = 1
      at.flare *= Math.exp(-3.2 * dt)
      const over = keeper?.lampblack
      if (over?.state === SMOTHER && over.lamp === i + 1) {
        // Gone just before the metal gets there, or it would show through it.
        const f = 1 - over.clock / paced(game, LAMPBLACK.smother.seconds)
        at.room = Math.max(0.01, held(f) * Math.min(1, (0.94 - f) / 0.1))
      } else if (oil || at.level < 0.02) at.room += (1 - at.room) * (1 - Math.exp(-9 * dt))
      // The last of the oil burns low. Between rivals the pool is a rule, so there it keeps its size.
      const want = oil ? (game.mode === 'pvp' ? 1 : 0.72 + 0.28 * Math.min(1, oil / 4)) : 0
      at.level += (want - at.level) * (1 - Math.exp(-(want ? 11 : 7) * dt))
      const waver = calm
        ? 0
        : 0.035 * Math.sin(clock * 7.3 + i * 2) +
          0.025 * Math.sin(clock * 13.1 + i * 5) +
          (oil === 1 ? 0.14 * Math.sin(clock * 21 + i) : 0)
      const glow = at.level * (1 + waver)
      this.pool(b.x, b.z, LAMP.r * 1.32 * glow + 1.7 * at.flare, glow * 1.15, OIL)
    })
    // Any spell throws light while it flies and as it lands.
    glows.sort((a, b) => b.intensity - a.intensity)
    glows.forEach((l, i) => {
      if (i === SHADOWS) this.lamps.value = this.count.value
      if (l.intensity > 0.6)
        this.pool(l.x, l.z, 1.7 + 0.85 * Math.sqrt(l.intensity), l.intensity / 15, l.color)
    })
    if (glows.length <= SHADOWS) this.lamps.value = this.count.value

    for (const f of game.fields) {
      // Fire gutters, and a storm lights the room in flashes.
      const waver = calm
        ? 1
        : 1 + 0.05 * Math.sin(clock * 11 + f.id) + 0.035 * Math.sin(clock * 19 + f.id * 3)
      const left = Math.min(1, f.life * 2) * waver
      if (f.kind === 'fire') this.pool(f.x, f.z, (f.r + 2.6) * left, 0.95, FLAME)
      else if (f.kind === 'storm') this.pool(f.x, f.z, (f.r + 2) * left, 0.8, SPARK)
    }
    for (const a of game.actors) {
      if (a.hp <= 0) continue
      // Everyone on the team can see their own feet, and a loaded flame helps.
      if (a.kind === 'player') {
        // In Versus warm light is the kind that hurts, so a rival's own stays cold.
        const torch = a.queue.reduce((n, e) => n + Number(e === 'b' || e === 'y'), 0)
        const hue = torch && game.mode !== 'pvp' ? FLAME : MOON
        this.pool(a.x, a.z, 2.7 + 0.7 * torch, 0.42 + 0.16 * torch, hue)
      } else if (a.burn > 0) this.pool(a.x, a.z, 2.8, 0.8, FLAME)
      else if (a.kind === 'wick') this.pool(a.x, a.z, 2.3, 0.7, FLAME)
      // Caught, it burns like the lamps it came for.
      if (a.lampblack?.state === CAUGHT)
        this.pool(a.x, a.z, 5 * Math.min(1, a.lampblack.clock * 2), 0.95, FLAME)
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
