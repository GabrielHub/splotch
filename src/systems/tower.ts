import type { Game } from '../model.ts'

// Every stage of the tower and where it may stand. Each run climbs its own mix of
// them, so a stage never knows its floor or its neighbours. One row here puts a
// stage in the draw. Every other table about stages is keyed by the same names.
// Stages are grouped by how much they ask of a party, so the tower gets harder:
//   foot    floors one and two, and gentle enough to open a run
//   low     floor two, never the first
//   middle  floors three and four
//   high    floors five and six
//   crown   the last floor of every run, one for each of its waves, in this order
// Versus goes round most of them too. See venues.ts. A room sends a stage as its
// place in this table, so changing it means a new ROOM_PROTOCOL.
const STANDS = {
  Floodgate: 'foot',
  Spillway: 'foot',
  'Drowned Quarter': 'low',
  'Color Kitchen': 'low',
  Glasshouse: 'middle',
  'Skittle Alley': 'middle',
  'High Court': 'middle',
  'Type Foundry': 'high',
  'Choir Loft': 'high',
  'Counting House': 'middle',
  Bindery: 'high',
  'Lamp House': 'high',
  'Crown Press': 'crown',
  'Loose Leaf': 'crown',
  'High Water': 'crown',
  'Clean Sheet': 'crown',
  'Final Proof': 'crown',
} as const satisfies Record<string, 'foot' | 'low' | 'middle' | 'high' | 'crown'>
export type Place = keyof typeof STANDS
export const PLACES = Object.keys(STANDS) as Place[]
const group = (...names: string[]) => PLACES.filter((place) => names.includes(STANDS[place]))
export const FEET = group('foot')
export const CROWN = group('crown')
// A run climbs FLOORS floors. Each floor is FLOOR_WAVES waves and the
// last of them is the boss. Floor and position are derived from game.wave.
// This stays free of the enemy table so the menu can read it at boot.
export const FLOORS = 7
export const FLOOR_WAVES = 5
export const RUN_WAVES = FLOORS * FLOOR_WAVES

export const floorOf = (wave: number) => Math.max(1, Math.ceil(wave / FLOOR_WAVES))
export const waveInFloor = (wave: number) => ((Math.max(1, wave) - 1) % FLOOR_WAVES) + 1
// How far enemies have grown, on the scale of a 25-wave climb. The top of the
// tower is as hard however many floors lead to it.
export const grade = (wave: number) => 1 + ((wave - 1) * 24) / (RUN_WAVES - 1)
// The top floor lays a new page for every wave.
export const isCrown = (wave: number) => floorOf(wave) >= FLOORS
// Whether this wave's court is laid by turning the page, not by riding the lift.
export const turnsTo = (wave: number) => isCrown(wave) && waveInFloor(wave) > 1
// What a hostile blow and an ordinary monster's health are multiplied by. The
// foot of the tower stays as it is, and each floor above asks for more.
export const might = (wave: number) => 1 + 0.05 * (grade(wave) - 1)
export const bulk = (wave: number) => 1 + 0.065 * (grade(wave) - 1)
export const isBossWave = (wave: number) => wave > 0 && wave % FLOOR_WAVES === 0

// A boss has this long to make its entrance, and comes down on the court with
// TOUCHDOWN of it left. See src/stagecraft.
export const ENTRANCE = 5.6
export const TOUCHDOWN = 1.4
export const introSeconds = (wave: number) => (isBossWave(wave) ? ENTRANCE : turnsTo(wave) ? 2.8 : 3.6)
// How long the court stays quiet while a boss goes down, before the chests.
// The last one takes its time.
export const bossFall = (wave: number) => (wave >= RUN_WAVES ? 8.4 : 3.7)
// Seconds since the boss of this wave fell, while it is still going down.
export const fallTime = (game: Pick<Game, 'mode' | 'practiceBoss' | 'wave' | 'phase' | 'timer'>) =>
  game.mode === 'horde' &&
  game.phase === 'playing' &&
  (game.practiceBoss || isBossWave(game.wave)) &&
  game.timer > 0
    ? bossFall(game.wave) - game.timer
    : undefined
// The centre of every court is the head of the lift. It leaves once the team
// has settled on a chest, or on neither. See chests.ts.
export const DECK = 3.8
// The ride opens with a toss that carries stragglers onto the deck.
export const RIDE = 5
export const BOARDING = 0.95
// Turning a page takes less time than a ride, and happens around the same deck.
export const TURN = 3
export const moveSeconds = (wave: number) => (turnsTo(wave + 1) ? TURN : RIDE)
export const onDeck = (p: { x: number; z: number }) => p.x * p.x + p.z * p.z <= DECK * DECK
// Draw terrain independently of combat RNG. Keep the original court at the foot of the tower.
const floorOffset = (floor: number) => Math.imul(floor - 1, 0x9e3779b9)
const floorSeed = (seed: number, floor: number) => (seed + floorOffset(floor)) >>> 0
export const courtSeed = (seed: number, wave: number) =>
  (floorSeed(seed, floorOf(wave)) + (turnsTo(wave) ? Math.imul(waveInFloor(wave), 0x6c8e9cf5) : 0)) >>> 0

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

// The stages of one run, from the foot of the tower up. The top floor is listed
// once, by the page it opens on. Everyone in a room has
// the run's seed, so everyone climbs the same tower.
export function climb(runSeed: number): readonly Place[] {
  if (climbed?.runSeed === runSeed) return climbed.places
  // Stir the seed for each draw, or short lists would all turn over together.
  const deal = (lap: number, from: Place[]) => {
    let s = Math.imul(runSeed ^ (runSeed >>> 16) ^ Math.imul(lap + 1, 0x9e3779b9), 0x21f0aaad)
    s = Math.imul(s ^ (s >>> 15), 0x735a2d97)
    return shuffled(s ^ (s >>> 15), lap, from)
  }
  const [foot] = deal(0, FEET)
  const [second] = deal(
    1,
    group('foot', 'low').filter((place) => place !== foot),
  )
  const places = [
    foot,
    second,
    ...deal(2, group('middle')).slice(0, 2),
    ...deal(3, group('high')).slice(0, 2),
    CROWN[0],
  ]
  climbed = { runSeed, places }
  return places
}
let climbed: { runSeed: number; places: readonly Place[] } | undefined

export type Run = Pick<Game, 'mode' | 'practiceBoss' | 'wave' | 'runSeed' | 'venue'>
// The stage a wave of this run is fought on, or the one rivals agreed to meet
// on. There is none outside the tower.
export const placeFor = (game: Run, wave: number): Place | undefined =>
  game.mode !== 'horde' || game.practiceBoss
    ? game.mode === 'pvp'
      ? game.venue
      : undefined
    : isCrown(wave)
      ? CROWN[waveInFloor(wave) - 1]
      : climb(game.runSeed)[floorOf(wave) - 1]
export const placeOf = (game: Run) => placeFor(game, game.wave)
// The stage the lift or the page is taking the team to.
export const placeAfter = (game: Run) =>
  game.wave < RUN_WAVES
    ? placeFor(game, turnsTo(game.wave + 1) ? game.wave + 1 : floorOf(game.wave) * FLOOR_WAVES + 1)
    : undefined
