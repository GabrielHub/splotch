// What a finished match has to say for itself. This reads the game without
// advancing it, so local and online matches share the same account.
import { type Actor, type Game, type GameEvent, type Player, type Spell } from './model.ts'
import { crewsOf, goal, victor } from './crews.ts'
import { FLOOR_WAVES, floorOf, waveInFloor } from './systems/tower.ts'

export type Ending = 'ko' | 'time' | 'forfeit' | 'wipe' | 'clear'
export function ending(game: Game): Ending {
  if (game.mode !== 'pvp') return game.winner ? 'clear' : 'wipe'
  if (crewsOf(game).some((c) => c.kills >= goal(game))) return 'ko'
  return game.timer <= 0 ? 'time' : 'forfeit'
}

// How far up the tower a Horde run got.
export const reached = (wave: number) =>
  'Floor ' + floorOf(wave) + ' · Wave ' + waveInFloor(wave) + '/' + FLOOR_WAVES

export function standings(game: Game) {
  // A boss's swarm would hand the lead to whoever stood nearest, so a Horde
  // team ranks by the damage it did.
  const rank = (a: Actor, b: Actor) =>
    (game.mode === 'horde' ? b.damage - a.damage : 0) ||
    b.kills - a.kills ||
    a.deaths - b.deaths ||
    b.damage - a.damage
  return game.actors
    .filter((a) => a.kind === 'player')
    .sort(
      (a, b) =>
        Number(victor(game, b.id)) - Number(victor(game, a.id)) ||
        Number(b.id === game.winner) - Number(a.id === game.winner) ||
        rank(a, b),
    )
}

// Rematches between the same fighters count as rounds of one series.
export class Series {
  round = 0
  private wins = new Map<string, number>()
  private key = ''
  private match?: number
  private settled = false
  // A reconnect resumes the match in progress. It doesn't start a round.
  begin(game: Game) {
    const match = game.runSeed
    if (this.match === match && !this.settled) return false
    const players = game.actors.filter((a) => a.kind === 'player')
    const key = [game.mode, ...players.map((a) => a.id).sort()].join('/')
    if (key !== this.key) {
      this.key = key
      this.round = 0
      this.wins.clear()
    }
    this.match = match
    this.settled = false
    this.round++
    return true
  }
  // Everyone in the winner's color takes the round.
  finish(winner: string | null, side: readonly { id: string }[] = winner ? [{ id: winner }] : []) {
    if (this.settled) return
    this.settled = true
    for (const { id } of side) this.wins.set(id, this.won(id) + 1)
  }
  won(id: string) {
    return this.wins.get(id) ?? 0
  }
}

export type Blow = { owner: string; target: string; spell: Spell; value: number }
export class Recap {
  best?: Blow
  private lastKnockout?: Blow
  private lastFall?: Blow
  readonly roster: Player[]
  constructor(game: Game) {
    this.roster = game.actors.filter((a) => a.kind === 'player').map((a) => ({ ...a }))
  }
  private fighter(id?: string) {
    return this.roster.find((p) => p.id === id)
  }
  private sided(a: string, b: string) {
    const crew = this.fighter(b)?.crew
    return a === b || (crew !== undefined && this.fighter(a)?.crew === crew)
  }
  record(events: GameEvent[], winner: string | null = null) {
    for (const e of events) {
      if (e.small) continue
      if (!e.target || e.friendly || e.owner === e.target) {
        if (e.kind === 'death' && this.fighter(e.target)) this.lastFall = this.blow(e)
        continue
      }
      if (e.kind === 'hit' && this.fighter(e.owner) && (e.value ?? 0) > (this.best?.value ?? 0))
        this.best = this.blow(e)
      if (e.kind === 'death') {
        if (this.fighter(e.target)) this.lastFall = this.blow(e)
        // Two fighters can fall on the last tick. Credit the one who won. A
        // monster's fall belongs to whichever teammate landed it.
        if (this.fighter(e.owner) && (!winner || this.sided(e.owner, winner) || !this.fighter(e.target)))
          this.lastKnockout = this.blow(e)
      }
    }
  }
  private blow(e: GameEvent): Blow {
    return { owner: e.owner, target: e.target!, spell: e.spell, value: Math.round(e.value ?? 0) }
  }
  finisher(game: Game) {
    const how = ending(game)
    if (how === 'ko')
      return this.lastKnockout && victor(game, this.lastKnockout.owner) ? this.lastKnockout : undefined
    if (how === 'clear') return this.lastKnockout
    return how === 'wipe' ? this.lastFall : undefined
  }
}

// Progress between the previous reward and the next one.
export function progress(xp: number, rewards: number[]) {
  const steps = [...new Set([0, ...rewards])].sort((a, b) => a - b)
  const next = steps.find((n) => n > xp)
  const from = steps.filter((n) => n <= xp).at(-1) ?? 0
  return { next, fill: next === undefined ? 1 : (xp - from) / (next - from) }
}
