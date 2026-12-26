// The quiet after a boss. Two chests stand open on the cleared floor, each with
// a card for the rest of the run, and a lever behind them leaves both shut. The
// team votes with its feet: whoever stands by a station votes for it. Nothing
// here is drawn. The places and the votes travel, so every screen agrees.
import { noteSubsidence } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { broken, type Actor, type Combatant, type Game, type Point } from '../model.ts'
import { clampTarget, layout, tileAtXY, type Layout } from '../terrain.ts'
import { offerFor, type CardId } from './cards.ts'
import { rand } from './rules.ts'
import { DECK, floorOf } from './tower.ts'

// A station is a chest, 0 or 1 like its card, or the lever that leaves both.
export const LEVER = 2
export type Station = 0 | 1 | 2
export type Draft = {
  offer: readonly [CardId, CardId]
  spots: readonly [Point, Point, Point]
  votes: Record<string, Station>
  // What the team settled on, while its chest opens.
  won?: Station
}

// Seconds. `patience` is the longest a team can leave one of its own waiting,
// and does not run until somebody votes. `agreed` and `tied` hold once everyone
// stands somewhere, long enough to walk over and change it.
export const VOTE = { patience: 20, tied: 5, agreed: 2.2 }
// How long the settled station has the stage before the climb begins.
export const REVEAL: readonly [number, number, number] = [2.8, 2.8, 1]
// The ring to stand in, and the solid body in the middle of it.
export const RINGS: readonly [number, number, number] = [2, 2, 1.6]
const BODY: readonly [number, number, number] = [0.85, 0.85, 0.4]

// The chests face the camera to either side and the lever stands behind.
const PLACES: readonly Point[] = [
  { x: -5.4, z: -2.4 },
  { x: 5.4, z: -2.4 },
  { x: 0, z: -6.6 },
]
// Chests stand a sign's width apart where the court has room for it.
const CLEAR = { wide: 8, gap: 4.4, cover: 2, rim: 1.2, far: 10.5 }

// Whether a station fits here: whole, level ground all round it, off the lift, out of
// the cover, apart from the others, and not on top of somebody.
function fits(
  game: Game,
  map: Layout,
  p: Point,
  taken: readonly Point[],
  team: readonly Point[],
  gap: number,
) {
  const d = Math.hypot(p.x, p.z)
  if (d < DECK + 1.3 || d > CLEAR.far) return false
  for (const o of taken) if (Math.hypot(p.x - o.x, p.z - o.z) < gap) return false
  for (const a of team) if (Math.hypot(p.x - a.x, p.z - a.z) < RINGS[0] + 0.3) return false
  for (let x = -1; x <= 1; x++)
    for (let z = -1; z <= 1; z++) {
      const tile = tileAtXY(game, map, p.x + x * CLEAR.rim, p.z + z * CLEAR.rim)
      if (!tile || tile.gate !== undefined || tile.rise) return false
    }
  return !map.structMeta.some(({ block: b }) => {
    if (broken(game, b)) return false
    const reach = CLEAR.cover + Math.hypot(b.w, b.d) / 2
    return Math.hypot(p.x - b.x, p.z - b.z) < reach
  })
}

function place(game: Game): Draft['spots'] {
  const map = layout(game)
  const team = ecs(game).team
  const spots: Point[] = []
  for (const ideal of PLACES) {
    let best: Point | undefined,
      least = Infinity
    const lone = spots.length === 1 ? CLEAR.wide : CLEAR.gap
    // First clear of everyone, then clear of the scenery alone.
    for (const [crowd, gap] of [
      [team, lone],
      [[], lone],
      [[], CLEAR.gap],
    ] as const) {
      if (best) break
      for (let x = -10; x <= 10; x += 0.5)
        for (let z = -10; z <= 10; z += 0.5) {
          const d = Math.hypot(x - ideal.x, z - ideal.z)
          if (d >= least || !fits(game, map, { x, z }, spots, crowd, gap)) continue
          least = d
          best = { x, z }
        }
    }
    spots.push(best ?? clampTarget(game, ideal))
  }
  return spots as unknown as Draft['spots']
}

export function openDraft(game: Game) {
  const spots = place(game)
  // The fight may have dug this ground up. A chest stands level.
  for (const tile of layout(game).floors)
    if (game.damage[tile.id] && spots.some((p) => Math.hypot(tile.x - p.x, tile.z - p.z) < 3)) {
      game.damage[tile.id] = 0
      noteSubsidence(game, tile)
    }
  game.phase = 'draft'
  game.timer = VOTE.patience
  game.draft = { offer: offerFor(game.runSeed, floorOf(game.wave)), spots, votes: {} }
}

// The station whose ring holds this body.
// A sign opens for somebody this far outside the ring.
export const EARSHOT = 0.5
export function stationAt({ spots }: Draft, p: Point, reach = 0): Station | undefined {
  for (let i = 0; i < spots.length; i++)
    if (Math.hypot(p.x - spots[i].x, p.z - spots[i].z) <= RINGS[i] + reach) return i as Station
}

// Every station the most voters stand by. More than one is a tie.
export function leading(votes: Draft['votes'], voters: readonly { id: string }[]): Station[] {
  const count = [0, 0, 0]
  for (const a of voters) if (votes[a.id] !== undefined) count[votes[a.id]]++
  const most = Math.max(...count)
  return most ? ([0, 1, 2] as const).filter((i) => count[i] === most) : []
}

export type Standing = 'nobody' | 'some' | 'tied' | 'agreed'
export function standing(votes: Draft['votes'], voters: readonly { id: string }[]): Standing {
  const cast = voters.filter((a) => votes[a.id] !== undefined).length
  if (!cast) return 'nobody'
  if (cast < voters.length) return 'some'
  return leading(votes, voters).length > 1 ? 'tied' : 'agreed'
}

// Only people vote. A team of bots has nobody else to ask.
export const votersOf = (humans: readonly Actor[], bots: readonly Actor[]) => (humans.length ? humans : bots)

// Where a bot walks: to whatever the people lead with, or with nobody to
// follow, to a chest of its own choosing.
export function followed(game: Game): Station | undefined {
  const { draft } = game
  const { humans } = ecs(game)
  if (!draft) return
  if (draft.won !== undefined) return draft.won
  return humans.length ? leading(draft.votes, humans)[0] : ((floorOf(game.wave) % 2) as Station)
}

const LIMIT: Record<Standing, number> = {
  nobody: VOTE.patience,
  some: VOTE.patience,
  tied: VOTE.tied,
  agreed: VOTE.agreed,
}

// One tick of the vote. Returns the station once the team has settled on it.
export function vote(
  game: Game,
  humans: readonly Actor[],
  bots: readonly Actor[],
  dt: number,
): Station | undefined {
  const draft = game.draft!
  const voters = votersOf(humans, bots)
  const before = standing(draft.votes, voters)
  const led = leading(draft.votes, voters)[0]
  const votes: Draft['votes'] = {}
  for (const a of voters) {
    const at = a.hp > 0 ? stationAt(draft, a) : undefined
    if (at !== undefined) votes[a.id] = at
  }
  draft.votes = votes
  const now = standing(votes, voters)
  const leaders = leading(votes, voters)
  // Agreeing hurries the clock. Changing sides or walking off winds it back.
  const eager = before === 'nobody' || before === 'some' || (before === 'tied' && now === 'agreed')
  if (now === 'nobody' || (now === before ? now === 'agreed' && leaders[0] !== led : !eager))
    game.timer = LIMIT[now]
  if (now === 'nobody') return
  game.timer = Math.max(0, Math.min(game.timer, LIMIT[now]) - dt)
  if (game.timer > 0) return
  return leaders[leaders.length > 1 ? Math.floor(rand(game) * leaders.length) : 0]
}

// Chests and the lever are solid. Movement and its prediction both call this.
export function shoo(game: Game, a: Combatant) {
  if (!game.draft) return
  const { spots } = game.draft
  for (let i = 0; i < spots.length; i++) {
    const dx = a.x - spots[i].x,
      dz = a.z - spots[i].z
    const d = Math.hypot(dx, dz),
      least = BODY[i] + 0.53 * Math.min(1.2, a.scale)
    if (d >= least) continue
    const nx = d > 0.001 ? dx / d : 0,
      nz = d > 0.001 ? dz / d : 1
    a.x = spots[i].x + nx * least
    a.z = spots[i].z + nz * least
    const into = Math.min(0, a.vx * nx + a.vz * nz)
    a.vx -= nx * into
    a.vz -= nz * into
  }
}
