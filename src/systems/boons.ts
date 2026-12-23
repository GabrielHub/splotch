// What a run's cards do over time. The cards that change a blow as it lands
// live in combat.ts. These act on their own clock: a heavy cast that fires
// again, paint behind a dash, Growth that bites, and a cast that loads itself.
import { cast, emit, hurt, paint } from '../combat.ts'
import { electrify, placeField } from '../alchemy.ts'
import { obstacle, radius } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { MAX_MIX, RECIPES, type Actor, type Combatant, type Field, type Game, type Spell } from '../model.ts'
import { tileAtXY, layout } from '../terrain.ts'
import { bossSealed } from './bosses/index.ts'
import { mods } from './cards.ts'
import { MANA, rand } from './rules.ts'

const ours = (f: Pick<Field, 'owner'>) => !f.owner.startsWith('mob-')

// Everburning: the team's fire outlives the wave that lit it.
export const lasting = (game: Game, f: Field) => mods(game).everburn && f.kind === 'fire' && ours(f)

// Second Printing: from wherever the caster stands by then, along the first aim.
function again(game: Game, a: Actor) {
  const next = a.again
  if (!next || game.time < next.at) return
  a.again = undefined
  if (a.hp <= 0 || a.stun > 0) return
  const { queue, attack, charge, cooldown, aimHold, mana, range, casts, dx, dz } = a
  a.queue = next.queue
  a.charge = next.charge
  a.range = next.range
  a.dx = next.dx
  a.dz = next.dz
  a.attack = 'heavy'
  a.mana = MANA.max
  cast(game, a, 'heavy', true)
  Object.assign(a, { queue, attack, charge, aimHold, mana, range, casts, dx, dz })
  a.cooldown = Math.max(cooldown, 0.12)
}

// Paint Trail: pools of the last color loaded, a stride apart.
const TRAIL = { pools: 3, stride: 1.5, r: 1.15 }
export function streak(a: Actor) {
  const spell = a.queue[a.queue.length - 1]
  if (spell) a.trail = { spell, left: TRAIL.pools, x: a.x, z: a.z }
}
function lay(game: Game, a: Actor) {
  const t = a.trail
  if (!t) return
  const first = t.left === TRAIL.pools
  if (!first && Math.hypot(a.x - t.x, a.z - t.z) < TRAIL.stride) {
    // It came to rest against something. The rest of the paint is lost.
    if (a.dash <= 0 && Math.hypot(a.vx, a.vz) < 4) a.trail = undefined
    return
  }
  t.x = a.x
  t.z = a.z
  if (--t.left <= 0) a.trail = undefined
  if (!tileAtXY(game, layout(game), a.x, a.z)) return
  const stain = paint(game, a.id, a, t.spell, TRAIL.r, Math.atan2(a.dx, a.dz))
  if (t.spell === 'y') electrify(game, stain)
  else placeField(game, stain)
}

// Man-Eaters: every patch of the team's Growth snaps at the nearest body on
// it or beside it, and leaves the bitten one primed.
const NOBODY = 'mob-'
export const BITE = { every: 0.9, reach: 0.7, power: 13, pull: 5 }
function bites(game: Game, dt: number) {
  const world = ecs(game)
  const map = layout(game)
  for (const f of world.fields) {
    if (f.kind !== 'growth' || !ours(f)) continue
    const age = game.time - f.time
    const beat = Math.floor(age / BITE.every)
    if (beat < 1 || age >= f.duration || Math.floor((age - dt) / BITE.every) === beat) continue
    let prey: Combatant | undefined,
      least = f.r + BITE.reach
    for (const b of world.bodies) {
      if (b.hp <= 0 || b.invuln > 0 || b.dash > 0 || b.y > 1.2) continue
      const d = Math.hypot(b.x - f.x, b.z - f.z) - radius(b)
      if (d >= least || obstacle(game, f, b, map)) continue
      least = d
      prey = b
    }
    if (!prey) continue
    const d = Math.hypot(f.x - prey.x, f.z - prey.z) || 1
    const dx = (f.x - prey.x) / d,
      dz = (f.z - prey.z) / d
    emit(game, 'bite', f.owner, f, 'a', { target: prey.id, dx: -dx, dz: -dz, r: d })
    prey.vx += dx * BITE.pull
    prey.vz += dz * BITE.pull
    if (prey.kind === 'player') {
      // A plant has no side, so this is a hazard and not friendly fire.
      hurt(game, NOBODY, prey, BITE.power * 0.5, 'a', dx, dz)
      continue
    }
    hurt(game, f.owner, prey, BITE.power, 'a', dx, dz)
    if (prey.kind !== 'roach' && prey.hp > 0 && !prey.mark && !bossSealed(game, prey)) {
      prey.mark = 'growth'
      prey.markTime = mods(game).mark
    }
  }
}

// Wild Card: the turn follows from the casts already made, so nothing extra is
// kept. The mix is one that works, whatever it turns out to be.
export const WILD = 4
const WILD_MIXES = (Object.keys(RECIPES) as Spell[]).filter((s) => s.length === MAX_MIX && !RECIPES[s].dud)
export const wildTurn = (game: Game, a: Actor) => mods(game).wild && a.casts % WILD === WILD - 1
export function deal(game: Game, a: Actor) {
  if (a.queue.length === MAX_MIX) return
  a.queue = [...WILD_MIXES[Math.floor(rand(game) * WILD_MIXES.length)]] as Actor['queue']
}

export function boons(game: Game, dt: number) {
  if (!game.cards.length || game.phase !== 'playing') return
  const { bite, trail, encore } = mods(game)
  const { team } = ecs(game)
  if (encore) for (const a of team) again(game, a)
  if (trail) for (const a of team) lay(game, a)
  if (bite && game.fields.length) bites(game, dt)
}
