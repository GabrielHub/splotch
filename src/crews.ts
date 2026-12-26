import { PVP_KILLS, type Actor, type Combatant, type Game } from './model.ts'

// In Versus everyone wears one of four colors, and the same color is a team.
// Four different colors are a free-for-all, so there is no other mode to pick.
export const CREWS = 4
export const CREW_NAMES = ['Yellow', 'Blue', 'Pink', 'Green']
// The side a caster is on: its color in Versus, nobody's once it has left the
// match, and `NONE` in every other mode, where players simply face monsters.
export const NONE = -1
const GONE = CREWS
export const sideOf = (game: Game, source: Partial<Actor> | undefined) =>
  game.mode === 'pvp' ? (source?.crew ?? GONE) : NONE

// Whether a body is on its attacker's side. It sits on the hot path of every hit.
export const friend = (side: number, ownerAllied: boolean, target: Combatant) =>
  side === NONE ? ownerAllied === (target.kind === 'player') : (target as Partial<Actor>).crew === side

export const allied = (game: Game, a: Actor, b: Actor) =>
  a.kind === b.kind && (game.mode !== 'pvp' || a.crew === b.crew)

// Who is behind what the stage does to a rival: whoever hit them last, for as
// long as that could still be why they were standing there.
const BLAMED = 4
export function blame(game: Game, a: Actor) {
  if (game.mode !== 'pvp' || game.time - a.lastHitAt >= BLAMED) return
  return game.actors.find((b) => b.id === a.lastHit && b !== a && b.kind === 'player')
}

// The colors left as they are, with a free one for anybody whose choice is missing.
export function assign<P extends { crew?: number }>(players: readonly P[]): number[] {
  const taken = new Set(players.map((p) => p.crew))
  const free = Array.from({ length: CREWS }, (_, i) => i).filter((i) => !taken.has(i))
  return players.map((p) => p.crew ?? free.shift() ?? 0)
}
// A match needs somebody to fight.
export const contested = (players: readonly { crew?: number }[]) => new Set(assign(players)).size > 1

// What the colors on show add up to: '2 v 2', 'Free for all' or nobody to fight.
export function matchup(crews: readonly number[]) {
  const sizes = Array.from({ length: CREWS }, (_, c) => crews.filter((k) => k === c).length)
    .filter(Boolean)
    .sort((a, b) => b - a)
  if (crews.length > 1 && sizes.length === 1) return 'Somebody pick another color'
  return sizes[0] === 1 && sizes.length > 2 ? 'Free for all' : sizes.join(' v ')
}

export type Crew = { crew: number; members: Actor[]; kills: number; deaths: number; damage: number }
export function crewsOf(game: Pick<Game, 'actors'>): Crew[] {
  const all: Crew[] = []
  for (const a of game.actors) {
    if (a.kind !== 'player') continue
    const crew = a.crew ?? GONE + all.length
    let c = all.find((other) => other.crew === crew)
    if (!c) all.push((c = { crew, members: [], kills: 0, deaths: 0, damage: 0 }))
    c.members.push(a)
    c.kills += a.kills
    c.deaths += a.deaths
    c.damage += a.damage
  }
  return all
}
export const rankCrews = (a: Crew, b: Crew) => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage
export const teamed = (game: Pick<Game, 'actors' | 'mode'>) =>
  game.mode === 'pvp' && crewsOf(game).some((c) => c.members.length > 1)
// Knockouts to win. A team scores together, so a match with one goes further.
export const goal = (game: Pick<Game, 'actors' | 'mode'>) => (teamed(game) ? PVP_KILLS + 3 : PVP_KILLS)
// The winner is a single fighter on the wire, and everyone in their color won too.
export function victor(game: Game, id: string) {
  if (!game.winner) return false
  if (game.mode !== 'pvp' || game.winner === id) return true
  const crew = game.actors.find((a) => a.id === id)?.crew
  return crew !== undefined && game.actors.find((a) => a.id === game.winner)?.crew === crew
}
