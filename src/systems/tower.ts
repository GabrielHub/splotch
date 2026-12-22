import type { Game } from '../model.ts'

// A Horde run climbs FLOORS floors. Each floor is FLOOR_WAVES waves and the
// last of them is the boss. Floor and position are derived from game.wave.
// This stays free of the enemy table so the menu can read it at boot.
export const FLOORS = 6
export const FLOOR_WAVES = 5
export const RUN_WAVES = FLOORS * FLOOR_WAVES

export const floorOf = (wave: number) => Math.max(1, Math.ceil(wave / FLOOR_WAVES))
export const waveInFloor = (wave: number) => ((Math.max(1, wave) - 1) % FLOOR_WAVES) + 1
// How far enemies have grown, on the scale of a 25-wave climb. The top of the
// tower is as hard however many floors lead to it.
export const grade = (wave: number) => 1 + ((wave - 1) * 24) / (RUN_WAVES - 1)
export const isBossWave = (wave: number) => wave > 0 && wave % FLOOR_WAVES === 0

export const VAULT = 2.8
export const TOUCHDOWN = 0.48
export const introSeconds = (wave: number) => (isBossWave(wave) ? 3.2 + VAULT : 3.6)
// Draw terrain independently of combat RNG. Keep the original court at the foot of the tower.
const floorOffset = (floor: number) => Math.imul(floor - 1, 0x9e3779b9)
export const floorSeed = (seed: number, floor: number) => (seed + floorOffset(floor)) >>> 0

// The recap and the score follow a whole match, even if a client rejoins
// upstairs. The replica has the current layout and wave in every snapshot.
export const openingLayout = (game: Game) =>
  game.mode === 'horde' ? (game.layout - floorOffset(floorOf(game.wave))) >>> 0 : game.layout
