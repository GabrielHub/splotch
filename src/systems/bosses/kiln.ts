// Kiln: a walking furnace. Heat climbs, Fire feeds it, Water cools it. A
// Water hit while white-hot quenches it open. At full heat it fires the
// arena, and only a Water pool is safe.
import { reagent } from '../../alchemy.ts'
import { crack, emit, hurt } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import { horde } from '../../enemies.ts'
import { covers } from '../../footprint.ts'
import type { Actor, Combatant, Difficulty, Element, Field, Game } from '../../model.ts'
import { look, walk } from '../motion.ts'
import { nearest } from '../swarm.ts'
import { jet, strikeLanes } from './lanes.ts'
import { asked, attach, paced, type Boss, type BossModule, type BotPlan, type Hit } from './kit.ts'

export const KILN = {
  // Heat at or above this is white-hot. The HUD and the model read it too.
  white: 0.75,
  // Heat at spawn, so the first white-hot comes early in every fight, and
  // per second on its own, before the tier (Easy climbs as Normal does).
  warm: 0.4,
  climb: 0.07,
  // Heat from each direct Fire hit, and per point of Fire damage over time.
  fire: 0.08,
  smoulder: 0.002,
  // Heat a direct Water hit takes away below white-hot.
  water: 0.05,
  // Seconds stunned and open after a quench, before the tier, and how much
  // harder every hit lands while the shocked glaze is open.
  stun: 2.5,
  exposed: 6,
  shatter: 1.5,
  // Seconds of the firing telegraph before the tier, the blast's base damage,
  // the burn it leaves and the heat it falls back to.
  telegraph: 4,
  blast: 34,
  burn: 1.6,
  after: 0.25,
  // The firing covers the whole floor. Drawn at this radius.
  reach: 24,
  // Seconds a sheltering pool is kept past the blast, so it is still there when it lands.
  keep: 0.3,
}

// The firing telegraph's full length on this tier. The authority and every
// replica compute it the same way.
export const firingTime = (difficulty: Difficulty) => KILN.telegraph * horde[difficulty].windup

// A live Water pool shelters whoever stands in it from the firing. Steam,
// spent pools and dried stains do not.
export const shelter = (f: Field, time: number) =>
  f.kind === 'water' && !f.spent && time - f.time < f.duration

function sheltered(game: Game, a: Combatant) {
  const fields = game.fields
  for (let i = 0; i < fields.length; i++)
    if (shelter(fields[i], game.time) && covers(fields[i], a)) return true
  return false
}

// Water in the spell or the reaction it set off cools the furnace. Fire
// without Water feeds it.
const wet = (hit: Hit) => reagent(hit.spell) === 'water' || !!hit.reaction?.includes('x')
const fed = (hit: Hit) => !wet(hit) && (reagent(hit.spell) === 'fire' || !!hit.reaction?.includes('b'))

// Drop whatever ordinary attack was winding up.
function settle(boss: Actor) {
  boss.windup = boss.charge = 0
  boss.attack = null
  boss.queue = []
}

function ignite(game: Game, boss: Boss<'kiln'>) {
  const k = boss.kiln
  k.heat = 1
  k.firing = paced(game, KILN.telegraph)
  settle(boss)
  keep(game, k.firing)
  emit(game, 'firing', boss.id, boss, 'bb', { charge: 0, r: KILN.reach, y: boss.y + boss.scale })
}

// While the furnace fires, a sheltering pool lasts until the blast, so every
// pool the telegraph marks safe still is when it lands. A pool is stretched
// once, the tick it first needs it.
function keep(game: Game, firing: number) {
  const until = game.time + firing + KILN.keep
  const fields = game.fields
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (shelter(f, game.time) && f.time + f.duration < until - 0.05) f.duration = until - f.time
  }
}

// Every player outside a live Water pool is scorched, then the pools boil away.
function fire(game: Game, boss: Boss<'kiln'>) {
  const world = ecs(game)
  const power = KILN.blast * (1 + 0.035 * (game.wave - 1)) * horde[game.difficulty].damage
  const team = world.team
  let scorched = 0
  for (let i = 0; i < team.length; i++) {
    const a = team[i]
    if (a.hp <= 0 || sheltered(game, a)) continue
    const before = a.hp
    const d = Math.hypot(a.x - boss.x, a.z - boss.z) || 1
    hurt(game, boss.id, a, power, 'bb', (a.x - boss.x) / d, (a.z - boss.z) / d)
    if (a.hp >= before) continue
    scorched++
    a.burn = Math.max(a.burn, KILN.burn)
    a.burnBy = boss.id
  }
  const fields = world.fields
  for (let i = 0; i < fields.length; i++) if (fields[i].kind === 'water') world.destroy(fields[i])
  boss.kiln.heat = KILN.after
  boss.kiln.vented = 0
  emit(game, 'firing', boss.id, boss, 'bb', {
    charge: 1,
    r: KILN.reach,
    value: scorched,
    y: boss.y + boss.scale,
  })
}

// Thermal shock: the glaze cracks with or without a reaction, the fire goes
// out and the furnace stands open.
function quench(game: Game, boss: Boss<'kiln'>, hit: Hit) {
  const k = boss.kiln
  k.heat = k.firing = k.vent = k.vented = 0
  k.shock = paced(game, KILN.exposed)
  settle(boss)
  crack(game, hit.owner, boss, hit.spell, hit.dx, hit.dz)
  boss.exposed = k.shock
  boss.stun = Math.max(boss.stun, paced(game, KILN.stun))
  boss.rearm = Math.max(boss.rearm ?? 0, boss.exposed)
  emit(game, 'quench', boss.id, boss, 'x', { target: hit.owner, r: boss.scale, y: boss.y + boss.scale })
}

// A team bot holds Water for the white-hot glaze and feeds the furnace
// until then, pairing Fire with Growth or Spark so the marks set each other
// off. A Water mark it leaves to Spark.
const plan: BotPlan = {}
const FEED: Record<string, Element> = { spark: 'b', growth: 'b', water: 'y', fire: 'a' }
function pool(game: Game, a: Actor, within: number) {
  let best: Field | undefined,
    gap = within
  const fields = game.fields
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (!shelter(f, game.time)) continue
    const d = Math.hypot(f.x - a.x, f.z - a.z)
    if (d < gap) {
      gap = d
      best = f
    }
  }
  return best
}

export const kiln: BossModule<'kiln'> = {
  equip(game, boss) {
    if (game.mode === 'horde') attach(game, boss, 'kiln').heat = KILN.warm
    else attach(game, boss, 'kiln')
  },
  tick(game, boss, dt) {
    if (game.mode !== 'horde') return
    const k = boss.kiln
    if (k.shock > 0) k.shock = Math.max(0, k.shock - dt)
    if (k.firing > 0) {
      walk(boss, 0, 0, 0, dt)
      k.firing = Math.max(0, k.firing - dt)
      if (k.firing === 0) fire(game, boss)
      else keep(game, k.firing)
      return
    }
    // Phase II vents once on the way to full heat. The white-hot window
    // stays open throughout the tell, even if a Fire hit fills the gauge.
    if (k.fury && !k.vented && k.heat >= KILN.white && k.heat < 1 && !boss.attack && boss.stun <= 0) {
      const target = nearest(ecs(game).team, boss)
      if (target) {
        look(boss, target.x - boss.x, target.z - boss.z)
        k.vent = paced(game, jet.windup)
        k.vented = 1
      }
    }
    if (k.vent) {
      walk(boss, 0, 0, 0, dt)
      k.vent = Math.max(0, k.vent - dt)
      if (k.vent === 0) strikeLanes(game, boss)
      return
    }
    k.heat = Math.min(1, k.heat + (KILN.climb / asked(game, 1)) * dt)
    if (k.heat >= 1) ignite(game, boss)
  },
  busy: (boss) => boss.kiln.firing > 0 || boss.kiln.vent > 0,
  ward(game, boss, target, hit) {
    if (target !== boss) return
    const k = boss.kiln
    if (k.shock > 0) hit.power *= KILN.shatter
    if (wet(hit)) {
      // A Water field never hurts, and only a strike can shock the glaze.
      if (!hit.direct) return
      if (k.heat >= KILN.white) quench(game, boss, hit)
      else k.heat = Math.max(0, k.heat - KILN.water)
    } else if (fed(hit)) k.heat = Math.min(1, k.heat + (hit.direct ? KILN.fire : hit.power * KILN.smoulder))
  },
  bot(game, boss, a, target) {
    const k = boss.kiln
    plan.target = plan.rune = plan.move = undefined
    plan.hold = undefined
    // Close to the blast, step into a pool that is near enough to reach.
    if (k.firing > 0 && k.firing < 2) plan.move = pool(game, a, 3 + 4 * k.firing)
    if (k.heat >= KILN.white) {
      plan.target = boss
      plan.rune = 'x'
      return plan
    }
    if (target === boss) {
      const odd = a.id.charCodeAt(a.id.length - 1) & 1
      plan.rune = boss.mark ? FEED[boss.mark] : odd ? 'a' : 'b'
      return plan
    }
    return plan.move ? plan : undefined
  },
}
