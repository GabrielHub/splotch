import type { Game } from '../model.ts'
export const horde = {
  easy: { pack: 0.74, hp: 0.82, speed: 0.79, windup: 1.43, spawn: 1.24, recovery: 0.39 },
  normal: { pack: 0.91, hp: 0.96, speed: 0.94, windup: 1.12, spawn: 1.08, recovery: 0.16 },
  hard: { pack: 1.11, hp: 1.1, speed: 1.1, windup: 0.9, spawn: 0.9, recovery: 0 },
}
export const rivals = {
  easy: {
    pace: 0.74,
    aimTime: 0.08,
    recovery: 0.81,
    opening: 1.4,
    hp: 0.81,
    strafe: 0.46,
    mixes: [0.62, 0.94, 1],
  },
  normal: {
    pace: 0.93,
    aimTime: 0.22,
    recovery: 0.33,
    opening: 0.6,
    hp: 0.95,
    strafe: 0.8,
    mixes: [0.34, 0.77, 0.96],
  },
  hard: { pace: 1, aimTime: 1, recovery: 0, opening: 0, hp: 1, strafe: 1, mixes: [0.21, 0.68, 0.89] },
}
export function rand(game: Game) {
  game.seed = (Math.imul(game.seed, 1664525) + 1013904223) >>> 0
  return game.seed / 4294967296
}
