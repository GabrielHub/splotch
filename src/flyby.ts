// A shot that goes past close enough to feel makes a sound of its own, and the
// pitch drops as it goes by. It is a warning too, so cover never muffles it.
import type { Game, Point, Projectile } from './model.ts'
import { bearing, nearest } from './earshot.ts'
import type { Synth } from './synth.ts'

export const PASS = {
  // Sound is slow here, or a shot at game speeds would hardly bend at all.
  sound: 90,
  // Slower shots are easy to follow by eye. Ones that miss by more are no concern.
  slowest: 9,
  near: 5,
  // At once. A fan of darts reads as one gust.
  most: 3,
  level: 0.26,
}
type Moving = Point & { vx: number; vz: number }

// How a pitch bends for somebody standing at `ear`: above 1 as it comes, below as it goes.
export function bend(p: Moving, ear: Point) {
  const x = p.x - ear.x,
    z = p.z - ear.z
  const leaving = (x * p.vx + z * p.vz) / Math.max(0.3, Math.hypot(x, z))
  return PASS.sound / (PASS.sound + Math.max(-0.45 * PASS.sound, leaving))
}

// When a shot is closest, in seconds from now, and by how much it misses.
export function pass(p: Moving, ear: Point) {
  const x = p.x - ear.x,
    z = p.z - ear.z
  const at = -(x * p.vx + z * p.vz) / Math.max(1e-6, p.vx * p.vx + p.vz * p.vz)
  return { at, by: Math.hypot(x + p.vx * at, z + p.vz * at) }
}

// Whether it is worth a sound. A lob comes down on its marker and never goes by.
export const passes = (p: Projectile, ear: Point) => {
  if (p.lob || p.placed || Math.hypot(p.vx, p.vz) < PASS.slowest) return false
  const { at, by } = pass(p, ear)
  return at > 0.03 && at < p.life && by < PASS.near
}

export const loudness = (d: number) => PASS.level / (1 + (d / 3.6) ** 2)

type Voice = ReturnType<Synth['whistle']> & { x: number; z: number; since: number; ear: string }

export class Flybys {
  private readonly voices = new Map<number, Voice>()

  update(game: Game, locals: ReadonlySet<string>, focusX: number, s: Synth) {
    const now = s.ctx.currentTime
    const { voices } = this
    const flying = new Set<number>()
    for (const p of game.projectiles) {
      let v = voices.get(p.id)
      if (!v) {
        if (voices.size >= PASS.most || locals.has(p.owner)) continue
        const ear = nearest(game, locals, p)
        if (!ear || !passes(p, ear)) continue
        // A big shot is low and a dart is high.
        v = Object.assign(s.whistle(150 / Math.max(0.12, p.r), p.life), {
          x: NaN,
          z: NaN,
          since: now,
          ear: (ear as Point & { id: string }).id,
        })
        voices.set(p.id, v)
      }
      const ear = game.actors.find((a) => a.id === v.ear)
      if (!ear) continue
      flying.add(p.id)
      if (p.x !== v.x || p.z !== v.z) Object.assign(v, { x: p.x, z: p.z, since: now })
      // A room sends a place now and then. Fly on from there, but not through a pause.
      const ahead = now - v.since
      const at = { x: p.x + p.vx * ahead, z: p.z + p.vz * ahead, vx: p.vx, vz: p.vz }
      v.move(
        ahead > 0.1 ? 0 : loudness(Math.hypot(at.x - ear.x, at.z - ear.z)),
        bend(at, ear),
        Math.max(-0.78, Math.min(0.78, (at.x - focusX) / 16)),
        bearing(game, ear, at),
      )
    }
    for (const [id, v] of voices)
      if (!flying.has(id)) {
        v.end()
        voices.delete(id)
      }
  }

  stop() {
    for (const v of this.voices.values()) v.end()
    this.voices.clear()
  }
}
