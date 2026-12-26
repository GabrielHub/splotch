import type { Game, Actor, Input } from './model.ts'
import { predictMotion } from './sim.ts'

// Keep remote motion on the render clock across slightly early or late
// packets. Only advance by time the new snapshot hasn't already covered,
// and never extrapolate more than one room update.
export function snapshotAge(age: number, dt: number, elapsed: number) {
  return elapsed < 0 ? 0 : Math.min(0.05, Math.max(0, age + dt - elapsed))
}

// Keep a short timeline of render samples, including frames between sends.
// The server echoes the applied sample and how many ticks it was held.
export class Prediction {
  private history: { seq: number; input: Input; dt: number }[] = []
  private actor?: Actor
  private seq = 0
  private time = 0
  private ahead = 0
  sample(game: Game, self: string, input: Input, dt: number) {
    const seq = ++this.seq
    if (game.phase === 'intro' || game.hitStop) return seq
    this.history.push({ seq, input, dt })
    this.time += dt
    while (this.time > 0.3) this.time -= this.history.shift()!.dt
    if (this.actor) {
      this.advance(game, this.actor, input, dt)
      const a = game.actors.find((p) => p.id === self)
      if (a) {
        const { x, y, z, vx, vy, vz } = this.actor
        Object.assign(a, { x, y, z, vx, vy, vz })
      }
    }
    return seq
  }
  private advance(game: Game, actor: Actor, input: Input, dt: number) {
    const seconds = Math.min(dt, 0.3 - this.ahead)
    if (seconds <= 0) return
    predictMotion(game, actor, input, seconds, game.time + this.ahead)
    this.ahead += seconds
  }
  reconcile(game: Game, self: string, ack: { seq: number; held: number }) {
    const a = game.actors.find((p) => p.id === self)
    if (!a) return
    this.actor = { ...a }
    this.ahead = 0
    // Keep sending controls, but no motion from a frozen frame should be
    // replayed against the first snapshot after the stop.
    if (game.phase === 'intro' || game.hitStop) {
      this.history.length = 0
      this.time = 0
      return
    }
    let skip = 0
    for (const h of this.history) {
      if (h.seq < ack.seq) continue
      if (h.seq === ack.seq) {
        skip = ack.held / 60
        continue
      }
      // The server may have held the preceding input while the dash was
      // in flight. A held tick cannot have consumed that new edge.
      if (h.input.dash) skip = 0
      const dt = Math.max(0, h.dt - skip)
      skip = Math.max(0, skip - h.dt)
      if (dt) this.advance(game, this.actor, h.input, dt)
    }
  }
}
