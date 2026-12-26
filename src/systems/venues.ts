import { PLACES, shuffled, type Place } from './tower.ts'

// Where Versus is fought: every stage of the tower that does something to a
// fight between rivals. A new stage joins by itself. These two pages of the top
// floor stay out: one wears a party down, and the other needs the Maker there.
const PAGES: readonly Place[] = ['Clean Sheet', 'Final Proof']
export const VENUES: readonly Place[] = PLACES.filter((place) => !PAGES.includes(place))

// Players leave it to the shuffle, or settle on a stage, or on the plain court
// outside, which has no trick of its own.
export type Choice = 'shuffle' | 'court' | Place
export const CHOICES: readonly Choice[] = ['shuffle', 'court', ...VENUES]
// Rooms ask this about whatever a client sent them.
export const isChoice = (pick: unknown): pick is Choice => CHOICES.includes(pick as Choice)
export const stepChoice = (pick: Choice, step: number) =>
  CHOICES[(CHOICES.indexOf(pick) + step + CHOICES.length) % CHOICES.length]
export const nameOfStage = (stage: Place | undefined) => stage ?? 'Plain court'

// A series goes round the whole tower before it sees a stage again.
export function venueOf(series: number, round: number): Place {
  const lap = Math.floor(round / VENUES.length)
  const order = shuffled(series, lap, VENUES)
  // The end of one lap never opens the next. Its own end stays where it is.
  if (lap && order[0] === shuffled(series, lap - 1, VENUES).at(-1)) order.splice(0, 2, order[1], order[0])
  return order[round % VENUES.length]
}

// The way a group of rivals goes round the tower. The couch, a player with
// bots and a room each keep one. The next stage is known while the last round
// is still being talked about, so everyone can plan for it and get it ready.
export class Tour {
  pick: Choice = 'shuffle'
  private readonly series: number
  private dealt = 0
  // Where the last round was fought.
  private last: Place | undefined
  constructor(series: number) {
    this.series = series
  }
  // Where the next round is fought. Nothing is the plain court.
  get stage(): Place | undefined {
    if (this.pick === 'shuffle') return venueOf(this.series, this.dealt)
    return this.pick === 'court' ? undefined : this.pick
  }
  // That round has been fought. A pick stays until somebody changes it.
  move() {
    this.last = this.stage
    if (this.pick === 'shuffle') this.dealt++
  }
  // Looking through the list uses nothing up, and the shuffle never opens on
  // the stage they have just left.
  choose(pick: Choice) {
    this.pick = pick
    if (pick === 'shuffle' && this.stage === this.last) this.dealt++
  }
}
