import type { Difficulty, Game, Mode, Player, Role } from '../model.ts'
import { createGame, standoff } from '../sim.ts'
import type { Place } from '../systems/tower.ts'
import { Tour, VENUES } from '../systems/venues.ts'
import { asBoss, bossWave, jump } from './sim.ts'

export type Scenario = {
  mode: Mode
  // Horde only. `boss` starts the wave it guards, whatever `wave` says.
  wave?: number
  boss?: string
  // Versus only. The stage it is fought on, or the plain court without one.
  stage?: Place
  difficulty: Difficulty
  // Horde team size. Seats after the first are bot allies.
  players: number
  // Bot allies in Horde, CPU rivals in Versus.
  bots: number
  role?: Role
  seed: number
  god: boolean
  speed: number
}

const MODES: readonly Mode[] = ['horde', 'pvp', 'training']
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard']
const ROLES: readonly Role[] = ['mage', 'ranger', 'warrior']
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export const randomSeed = () => Math.floor(Math.random() * 0xffffffff)

// A scenario from the page's query string, or undefined when it names none.
// `lab`, `wave` or `boss` starts one. Versus also accepts `mode=versus`.
export function fromQuery(params: URLSearchParams, fallback: Difficulty): Scenario | undefined {
  if (!params.has('lab') && !params.has('wave') && !params.has('boss')) return
  return scenario(Object.fromEntries(params), fallback)
}

export function scenario(raw: Partial<Record<keyof Scenario, unknown>>, fallback: Difficulty): Scenario {
  const text = (k: keyof Scenario) => (raw[k] === undefined || raw[k] === '' ? undefined : String(raw[k]))
  const num = (k: keyof Scenario) => {
    const n = Number(text(k))
    return text(k) === undefined || !Number.isFinite(n) ? undefined : n
  }
  const mode = text('mode') === 'versus' ? 'pvp' : (text('mode') as Mode | undefined)
  const s: Scenario = {
    mode: mode && MODES.includes(mode) ? mode : 'horde',
    difficulty: DIFFICULTIES.find((d) => d === text('difficulty')) ?? fallback,
    players: clamp(Math.round(num('players') ?? 1), 1, 4),
    bots: clamp(Math.round(num('bots') ?? 0), 0, 3),
    role: ROLES.find((r) => r === text('role')),
    seed: (num('seed') ?? randomSeed()) >>> 0,
    god: ['1', 'true', 'on'].includes(text('god') ?? ''),
    speed: SPEEDS.find((x) => x === num('speed')) ?? 1,
  }
  const wave = num('wave')
  if (wave !== undefined) s.wave = Math.max(1, Math.round(wave))
  if (text('boss')) s.boss = text('boss')
  const stage = slug(text('stage') ?? '')
  if (s.mode === 'pvp' && stage)
    s.stage = stage === 'shuffle' ? new Tour(s.seed).stage : VENUES.find((place) => slug(place) === stage)
  return s
}

// A stage reads the same in a link and in the form: 'skittle-alley' or 'Skittle Alley'.
const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '')

const RIVALS = ['Drip', 'Blitz', 'Slash']

export function roster(s: Scenario, me: Player): Player[] {
  const first = { ...me, id: 'p1', ...(s.role && { role: s.role }) }
  const roles = ROLES.filter((r) => r !== first.role)
  if (s.mode === 'pvp')
    return [
      first,
      ...Array.from({ length: Math.max(1, s.bots || 3) }, (_, i) => ({
        name: RIVALS[i],
        id: 'cpu' + i,
        bot: true,
        avatar: i,
        face: (i + 1) % 4,
        gear: [1, 2, 0][i],
        accessory: [3, 1, 2][i],
        skin: (me.skin + i + 1) % 6,
        role: ROLES[i],
      })),
    ]
  if (s.mode === 'training') return [first]
  const team = Math.min(4, Math.max(s.players, 1 + s.bots))
  return [
    first,
    ...Array.from({ length: team - 1 }, (_, i) => ({
      id: 'p' + (i + 2),
      name: 'Bot ' + (i + 2),
      bot: true,
      role: roles[i % roles.length],
      skin: (me.skin + i + 1) % 6,
      avatar: (i + 1) % 4,
      gear: i % 3,
      accessory: i + 1,
    })),
  ]
}

// The match a scenario describes. A Horde start past wave 1 leaves the
// opening as a break that is already over, so the first tick starts the
// chosen wave through the real wave start.
export function build(s: Scenario, me: Player): Game {
  const game = createGame(s.mode, roster(s, me), s.seed, s.difficulty, s.stage)
  // A stage opens the way it does in a match. The plain court starts at once.
  if (s.stage) return standoff(game)
  if (s.mode !== 'horde' || (!s.wave && !s.boss)) return game
  const wave = s.boss ? bossWave(game, asBoss(s.boss)) : s.wave!
  if (wave === 1 && !s.boss) return game
  jump(game, wave)
  game.events = []
  return game
}
