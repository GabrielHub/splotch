// Dynamo: shielded while any pylon stands. Pylons beam along the lines
// between neighbours. The last pylon falling overloads it open, then it
// raises a new set somewhere else.
import { crack, emit, hurt } from '../../combat.ts'
import { radius } from '../../collision.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { enemyHp, horde } from '../../enemies.ts'
import type { Actor, Game, Point } from '../../model.ts'
import { offLine } from './lanes.ts'
export { offLine } from './lanes.ts'
import { walk } from '../motion.ts'
import {
  attach,
  paced,
  propSpots,
  propsOf,
  spawnProp,
  type Boss,
  type BossModule,
  type BotPlan,
} from './kit.ts'

export const DYNAMO = {
  // A set is this many pylons for a pair, one fewer alone and one more for four.
  pylons: 3,
  // Seconds stunned and open once the last pylon falls, before the tier.
  overload: 7,
  // The share of a hit that gets through the shield.
  sliver: 0.1,
  // Pylon health grows a little with each extra player.
  hpPerAlly: 0.15,
  // Seconds between beams and of their telegraph, before the tier. Width is
  // the half-width of the line on the floor.
  beam: { every: 6, telegraph: 1.6, width: 0.75, damage: 16, stun: 0.6 },
}
// The arena is cut into this many angular sectors so a new set stands elsewhere.
const SECTORS = 24

export const shielded = (d: Boss<'dynamo'>['dynamo']) => d.pylons > 0 && d.overload <= 0

// Pylons in angular order around the arena centre. Each joins the next, and
// the last the first, so three pylons make three beams and two make one.
// The rule and its telegraph both read this. The result is reused.
const order: PropRow[] = []
const turn = (p: Point) => Math.atan2(p.x, p.z)
export function circuit(pylons: readonly PropRow[]) {
  order.length = 0
  for (const p of pylons) {
    let j = order.length
    order.push(p)
    while (j > 0 && turn(order[j - 1]) > turn(p)) order[j] = order[--j]
    order[j] = p
  }
  return order
}
export const beams = (n: number, spokes = 0) => (spokes ? n : n < 2 ? 0 : n === 2 ? 1 : n)

const sector = (p: Point) => Math.floor(((turn(p) / (2 * Math.PI) + 1) * SECTORS) % SECTORS)
const near = (s: number) => (1 << s) | (1 << ((s + 1) % SECTORS)) | (1 << ((s + SECTORS - 1) % SECTORS))

function raise(game: Game, boss: Boss<'dynamo'>) {
  const d = boss.dynamo
  const players = ecs(game).team.length
  const count = DYNAMO.pylons - 1 + Math.floor(players / 2)
  // Spread candidates, then skip the sectors the last set stood in. They
  // keep well inside the rim, so none stands under the HUD on the shared camera.
  const spots = propSpots(game, count * 3, 4, 7.5)
  const kept: Point[] = []
  for (const p of spots) if (kept.length < count && !(d.used & (1 << sector(p)))) kept.push(p)
  for (const p of spots) if (kept.length < count && !kept.includes(p)) kept.push(p)
  const hp =
    enemyHp('pylon', game.wave, players) * horde[game.difficulty].hp * (1 + DYNAMO.hpPerAlly * (players - 1))
  d.used = 0
  for (const p of kept) {
    spawnProp(game, boss, 'pylon', p, hp)
    d.used |= near(sector(p))
  }
  d.pylons = kept.length
  d.next = game.time + paced(game, DYNAMO.beam.every * 0.4)
  // A fresh shield clears whatever mark the opening left.
  boss.mark = undefined
  boss.markTime = 0
}

function overload(game: Game, boss: Boss<'dynamo'>) {
  const d = boss.dynamo
  const open = paced(game, DYNAMO.overload)
  d.overload = open
  d.beam = 0
  boss.attack = null
  boss.windup = 0
  boss.charge = 0
  boss.queue = []
  crack(game, boss.lastHit || boss.id, boss, 'y', 0, 0)
  boss.stun = boss.exposed = open
  boss.rearm = open
  emit(game, 'overload', boss.id, boss, 'y', { target: boss.id, y: boss.y + boss.scale, r: boss.scale * 2 })
}

// Every player on a line takes one hit and a short stun, however many lines cross them.
const struck = new Set<string>()
function fire(game: Game, boss: Boss<'dynamo'>, pylons: readonly PropRow[]) {
  const { width, damage, stun } = DYNAMO.beam
  const tier = horde[game.difficulty]
  const power = damage * (1 + 0.035 * (game.wave - 1)) * tier.damage
  const team = ecs(game).team
  const ring = circuit(pylons)
  struck.clear()
  for (let i = 0; i < beams(ring.length, boss.dynamo.spokes); i++) {
    const a = ring[i],
      b = boss.dynamo.spokes ? boss : ring[(i + 1) % ring.length]
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
    const ux = (b.x - a.x) / length,
      uz = (b.z - a.z) / length
    let hits = 0
    for (let j = 0; j < team.length; j++) {
      const p = team[j]
      if (p.kind !== 'player' || p.hp <= 0 || struck.has(p.id)) continue
      if (offLine(p, a, b) > width + radius(p)) continue
      struck.add(p.id)
      hits++
      if (p.invuln > 0 || p.dash > 0) continue
      const side = (p.x - a.x) * uz - (p.z - a.z) * ux >= 0 ? 1 : -1
      hurt(game, boss.id, p, power, 'y', uz * side, -ux * side)
      if (p.hp > 0) p.stun = Math.max(p.stun, stun / tier.windup)
    }
    emit(game, 'zap', boss.id, a, 'y', { dx: ux, dz: uz, r: length, target: b.id, y: a.y, value: hits })
  }
}

export const dynamo: BossModule<'dynamo'> = {
  equip(game, boss) {
    attach(game, boss, 'dynamo')
    raise(game, boss as Boss<'dynamo'>)
  },
  tick(game, boss, dt) {
    const d = boss.dynamo
    const pylons = propsOf(game, boss)
    const standing = pylons.length
    if (d.pylons > 0 && standing === 0 && d.overload <= 0) overload(game, boss)
    // A pylon falling mid-telegraph changes the lines, so the warning starts
    // over and only ever fires the lines it showed for its whole length.
    if (d.beam > 0 && standing < d.pylons) d.beam = paced(game, DYNAMO.beam.telegraph)
    d.pylons = standing
    if (d.overload > 0) {
      walk(boss, 0, 0, 0, dt)
      if ((d.overload -= dt) > 0) return
      d.overload = 0
      if (!propsOf(game, boss).length) raise(game, boss)
      return
    }
    if (beams(standing, d.beam ? d.spokes : d.fury) === 0) {
      d.beam = 0
      return
    }
    if (d.beam > 0) {
      if (d.spokes) walk(boss, 0, 0, 0, dt)
      if ((d.beam -= dt) > 0) return
      d.beam = 0
      fire(game, boss, propsOf(game, boss))
      d.next = game.time + paced(game, DYNAMO.beam.every)
    } else if (game.time >= d.next && !(d.fury && (boss.attack || boss.stun > 0))) {
      d.spokes = d.fury
      d.beam = paced(game, DYNAMO.beam.telegraph)
      if (d.spokes) walk(boss, 0, 0, 0, dt)
    }
  },
  busy: (boss) => boss.dynamo.overload > 0 || !!(boss.dynamo.beam && boss.dynamo.spokes),
  ward(_game, boss, target, hit) {
    if (target === boss && shielded(boss.dynamo)) hit.power *= DYNAMO.sliver
  },
  sealed: (boss, target) => target === boss && shielded(boss.dynamo),
  bot(game, boss, a, target) {
    const d = boss.dynamo
    plan.target = plan.move = undefined
    // Open: everyone turns on the boss.
    if (d.overload > 0) {
      plan.target = boss
      return plan
    }
    const ring = circuit(propsOf(game, boss))
    if (!ring.length) return
    // Step off a line once the telegraph has been seen for a moment.
    if (d.beam > 0 && d.beam < paced(game, DYNAMO.beam.telegraph) * 0.65) {
      const clear = DYNAMO.beam.width + radius(a) + 1.1
      for (let i = 0; i < beams(ring.length, boss.dynamo.spokes); i++) {
        const p = ring[i],
          q = boss.dynamo.spokes ? boss : ring[(i + 1) % ring.length]
        if (offLine(a, p, q) > clear - 0.4) continue
        dodge(a, p, q, clear)
        break
      }
    }
    // Escorts close by come first.
    if (target && target !== boss && Math.hypot(target.x - a.x, target.z - a.z) < 7) plan.target = target
    else plan.target = ring[rank(game, a) % ring.length]
    return plan
  },
}

const plan: BotPlan = {}
const away = { x: 0, z: 0 }
function dodge(a: Actor, p: Point, q: Point, clear: number) {
  const ex = q.x - p.x,
    ez = q.z - p.z
  const l = Math.hypot(ex, ez) || 1
  let nx = -ez / l,
    nz = ex / l
  if ((a.x - p.x) * nx + (a.z - p.z) * nz < 0) {
    nx = -nx
    nz = -nz
  }
  const t = Math.max(0, Math.min(1, ((a.x - p.x) * ex + (a.z - p.z) * ez) / (l * l)))
  away.x = p.x + ex * t + nx * clear
  away.z = p.z + ez * t + nz * clear
  plan.move = away
}

// Bots spread over the pylons by their place in the team.
function rank(game: Game, a: Actor) {
  const team = ecs(game).team
  let n = 0
  for (let i = 0; i < team.length && team[i] !== a; i++) if (team[i].bot && team[i].hp > 0) n++
  return n
}
