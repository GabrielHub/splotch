import type { Game } from '../model.ts'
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
