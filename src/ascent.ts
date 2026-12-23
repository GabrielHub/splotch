import type { Game } from './model.ts'
import { RIDE, floorOf, introSeconds, placeAt, waveInFloor } from './systems/tower.ts'

// The ride between floors, read from the replicated phase and timer alone.
// A late join, a pause and a slow lab run all land on the same frame. The
// deck and everyone on it stay at the origin. The tower moves past them.
export const CLIMB = 96
// Where the shaft starts and ends, in metres climbed.
export const SHAFT = { from: 16, to: 78 }

const clamp = (x: number) => Math.min(1, Math.max(0, x))
export const ease = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}

// Seconds since the lift left, running on through the next floor's
// introduction while the court is laid around the deck.
export function rideTime(game: Game) {
  // The wire rounds the last tick down to nothing. The old floor is still
  // up then, so the ride may not read as over until the phase turns.
  if (game.phase === 'ascend') return RIDE - Math.max(0.001, game.timer)
  if (game.mode !== 'horde' || game.practiceBoss || game.phase !== 'intro') return
  if (floorOf(game.wave) > 1 && waveInFloor(game.wave) === 1)
    return RIDE + introSeconds(game.wave) - game.timer
}

// The name of the stage whose walls stand around the party. The next stage
// takes over halfway up the ride.
export function whereabouts(game: Game) {
  const ride = game.phase === 'ascend' ? (rideTime(game) ?? 0) : 0
  return placeAt(game, floorOf(game.wave) + (ride > RIDE / 2 ? 1 : 0))
}

// The lift jolts free, runs fast through the shaft and settles just after
// the new court starts to arrive.
export function climbed(t: number) {
  const k = clamp((t - 0.55) / (RIDE + 0.55 - 0.55))
  return CLIMB * k * k * k * (k * (6 * k - 15) + 10)
}

// The outer stones go first and the break runs in towards the deck.
export function falling(t: number, r: number, jitter: number) {
  const s = Math.max(0, t - 0.12 - 0.95 * clamp(1 - (r - 4) / 20) - 0.22 * jitter)
  return -15 * s * s
}

// The new court is laid from the deck outwards. Each stone overshoots a
// little and drops into its place.
export const LAID = 2.5
export function laying(t: number, r: number, jitter: number) {
  const k = clamp((t - RIDE - 0.05 - 1.4 * clamp((r - 4) / 20) - 0.2 * jitter) / 0.75)
  const u = k - 1
  return 30 * u * u * (2.1 * u + 1.1) * (k < 1 ? 1 : 0)
}

// 0 in play, 1 while the camera looks across the shaft.
export const lean = (t: number) => ease((t - 0.35) / 1.1) * (1 - ease((t - RIDE + 0.35) / 1.9))
// How fast the walls go by, from 0 to 1, for shake and lamps.
export const rush = (t: number) => clamp((climbed(t + 0.05) - climbed(t - 0.05)) / 3.9)

// The chests and then the lever drop onto the court in turn. Each meets the
// floor partway through its fall, and spends the rest of it on one bounce.
export const DROP = 0.62
export const BOUNCE = 1.36
export const DROPS = [0, 1, 2].map((i) => {
  const from = 0.25 + i * 0.16
  return { from, lands: from + DROP / BOUNCE }
})
