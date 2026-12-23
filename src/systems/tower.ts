import type { Game } from '../model.ts'

// The stages of a Horde run, from the foot of the tower up. Every table about a
// stage is keyed by its name, so this list alone says where each one stands.
export const CLIMB = [
  'Floodgate',
  'Spillway',
  'Glasshouse',
  'Skittle Alley',
  'Type Foundry',
  'Choir Loft',
  'Crown Press',
] as const
export type Place = (typeof CLIMB)[number]
// A run climbs FLOORS floors. Each floor is FLOOR_WAVES waves and the
// last of them is the boss. Floor and position are derived from game.wave.
// This stays free of the enemy table so the menu can read it at boot.
export const FLOORS = CLIMB.length
export const FLOOR_WAVES = 5
export const RUN_WAVES = FLOORS * FLOOR_WAVES

export const floorOf = (wave: number) => Math.max(1, Math.ceil(wave / FLOOR_WAVES))
// The stage on a floor. There is none outside the tower.
export const placeAt = (floor: number): Place | undefined => CLIMB[floor - 1]
export const waveInFloor = (wave: number) => ((Math.max(1, wave) - 1) % FLOOR_WAVES) + 1
// How far enemies have grown, on the scale of a 25-wave climb. The top of the
// tower is as hard however many floors lead to it.
export const grade = (wave: number) => 1 + ((wave - 1) * 24) / (RUN_WAVES - 1)
export const isBossWave = (wave: number) => wave > 0 && wave % FLOOR_WAVES === 0

// A boss has this long to make its entrance, and comes down on the court with
// TOUCHDOWN of it left. See src/stagecraft.
export const ENTRANCE = 5.6
export const TOUCHDOWN = 1.4
export const introSeconds = (wave: number) => (isBossWave(wave) ? ENTRANCE : 3.6)
// How long the court stays quiet while a boss goes down, before the cards.
// The last one takes its time.
export const bossFall = (wave: number) => (wave >= RUN_WAVES ? 5.6 : 3.7)
// Seconds since the boss of this wave fell, while it is still going down.
export const fallTime = (game: Pick<Game, 'mode' | 'practiceBoss' | 'wave' | 'phase' | 'timer'>) =>
  game.mode === 'horde' &&
  game.phase === 'playing' &&
  (game.practiceBoss || isBossWave(game.wave)) &&
  game.timer > 0
    ? bossFall(game.wave) - game.timer
    : undefined
// The centre of every court is the head of the lift. Once a floor is clear,
// a human who steps onto it starts the countdown. The wait is shorter when
// everyone is aboard, and stepping off again resets it.
export const DECK = 3.8
export const LIFT_WAIT = 6
export const LIFT_READY = 2.4
// The ride opens with a toss that carries stragglers onto the deck.
export const RIDE = 5
export const BOARDING = 0.95
export const onDeck = (p: { x: number; z: number }) => p.x * p.x + p.z * p.z <= DECK * DECK
// Draw terrain independently of combat RNG. Keep the original court at the foot of the tower.
const floorOffset = (floor: number) => Math.imul(floor - 1, 0x9e3779b9)
export const floorSeed = (seed: number, floor: number) => (seed + floorOffset(floor)) >>> 0

// Where a match is played: a stage of the tower, or the court outside it.
export const placeOf = (game: Pick<Game, 'mode' | 'practiceBoss' | 'wave'>): Place | undefined =>
  game.mode === 'horde' && !game.practiceBoss ? placeAt(floorOf(game.wave)) : undefined

// The recap and the score follow a whole match, even if a client rejoins
// upstairs. The replica has the current layout and wave in every snapshot.
export const openingLayout = (game: Game) =>
  game.mode === 'horde' ? (game.layout - floorOffset(floorOf(game.wave))) >>> 0 : game.layout

export function shuffled<T>(seed: number, lap: number, roster: readonly T[]) {
  let s = (Math.imul(seed ^ 0x5bd1e995, 0x9e3779b1) + Math.imul(lap + 1, 0x85ebca6b)) >>> 0
  const order = [...roster]
  for (let i = order.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const j = Math.floor((s / 4294967296) * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}
