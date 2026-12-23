// The Gutter lives in the fold between two pages. It climbs up through the
// middle, takes hold of all four and drags them apart and past each other. Its
// hide is thick while it holds on, but every heavy round of blows tears one of
// its hands loose. Lose the last and the pages snap shut on it. Leave it be
// and it lets go in its own time, unhurt.
import { distance, ground } from '../../collision.ts'
import { crack, emit } from '../../combat.ts'
import { ecs } from '../../ecs/world.ts'
import { RECIPES, type Game } from '../../model.ts'
import { LOOSE, PART, PULL, REST, SLIDES, pageOver, placed } from '../../pages.ts'
import { layout } from '../../terrain.ts'
import { might } from '../tower.ts'
import { horde } from '../../enemies.ts'
import { blocked, footing, hasten, send } from '../drift.ts'
import { look } from '../motion.ts'
import { rand } from '../rules.ts'
import { nearest } from '../swarm.ts'
import { asked, attach, paced, spare, type Boss, type BossModule, type BotPlan } from './kit.ts'

export const UNDER = 0,
  RISE = 1,
  HOLD = 2,
  CAUGHT = 3,
  SINK = 4
export const GUTTER = {
  hands: 4,
  // Seconds the floor is whole while it is underneath.
  under: 3.6,
  // Loosening, then parting with its hands on the edges.
  rise: 3.7,
  hold: 19,
  caught: 6.5,
  sink: 1.3,
  depth: 8.6,
  // Share of a blow that gets through while it holds, and while it is caught.
  hide: 0.45,
  // Damage that tears one hand off, before the hide, as a share of its health.
  grip: 0.045,
  // What the pages do to it.
  toll: 0.08,
  snap: { every: 2.7, fury: 1.9, warn: 1.15, r: 2.1, power: 20 },
  // It drags the pages this often.
  drag: { every: 4.6, fury: 3.5 },
}

function enter(game: Game, boss: Boss<'gutter'>, state: number, seconds: number) {
  const g = boss.gutter
  g.state = state
  g.clock = seconds
  if (state === HOLD) {
    g.snap = asked(game, 1.4)
    g.drag = 1.2
  }
}

// Its fists come down on two pages at once, so there is always somewhere to be.
function snap(game: Game, boss: Boss<'gutter'>) {
  const { warn, r, power } = GUTTER.snap
  const team = ecs(game).team.filter((p) => p.hp > 0)
  const count = Math.min(team.length, boss.gutter.fury ? 3 : 2)
  const seconds = paced(game, warn)
  for (let i = 0; i < count; i++) {
    const p = team[(boss.gutter.beat + i) % team.length]
    if (pageOver(layout(game).pages!, p.x, p.z) < 0) continue
    const d = distance(p, boss) || 1
    ecs(game).spawnMark({
      x: p.x,
      z: p.z,
      id: ++game.seq,
      owner: boss.id,
      kind: 'quake',
      spell: 'ink',
      color: RECIPES.ink.color,
      r,
      life: seconds,
      duration: seconds,
      dx: (p.x - boss.x) / d,
      dz: (p.z - boss.z) / d,
      power: power * might(game.wave) * horde[game.difficulty].damage,
      heavy: true,
      charge: 0.3,
    })
  }
  boss.gutter.beat = (boss.gutter.beat + count) % 200
}

const plan: BotPlan = {}
export const gutter: BossModule<'gutter'> = {
  equip(game, boss) {
    const g = attach(game, boss, 'gutter')
    g.hands = GUTTER.hands
    const { pages } = layout(game)
    boss.x = pages?.x ?? 0
    boss.z = pages?.z ?? 0
    // It comes up holding on. Nobody stands where the fold will open.
    enter(game, boss as Boss<'gutter'>, HOLD, GUTTER.hold)
    look(boss, 0, 1)
    const crowd = [0, 0, 0, 0]
    for (const p of ecs(game).team) {
      const dx = p.x - boss.x,
        dz = p.z - boss.z
      if (Math.max(Math.abs(dx), Math.abs(dz)) > 4.4) continue
      // Friends who stood together end up side by side, not in one spot.
      const n = crowd[(dx < 0 ? 0 : 1) + (dz < 0 ? 0 : 2)]++
      p.x = boss.x + Math.sign(dx || 1) * (Math.max(3.4, Math.abs(dx)) + 1.6 * (n % 2))
      p.z = boss.z + Math.sign(dz || 1) * (Math.max(3.4, Math.abs(dz)) + 1.6 * (n >> 1))
      if (blocked(game, p, p)) Object.assign(p, footing(game, p, ecs(game).team))
    }
  },
  tick(game, boss, dt) {
    const g = boss.gutter
    const { pages } = layout(game)
    if (!pages || !game.shift) return
    boss.x = pages.x
    boss.z = pages.z
    boss.vx = boss.vz = boss.vy = 0
    g.clock = Math.max(0, g.clock - dt)
    const deep = -GUTTER.depth
    const prey = nearest(ecs(game).team, boss)
    // It is open to the front like any book, so it only turns so far.
    // In the fold, and caught in it, it faces along it.
    if (g.state !== HOLD) look(boss, 0, 1)
    else if (prey) look(boss, prey.x - boss.x, Math.max(Math.abs(prey.x - boss.x) * 2 + 0.5, prey.z - boss.z))
    if (g.state === UNDER) {
      boss.y = deep
      spare(boss)
      if (g.clock) return
      g.hands = GUTTER.hands
      g.strain = 0
      send(game, LOOSE)
      enter(game, boss, RISE, GUTTER.rise)
    } else if (g.state === RISE) {
      if (game.shift.to === LOOSE && placed(game.shift)) send(game, PART)
      const f = Math.min(1, Math.max(0, 1 - g.clock / 1.25))
      boss.y = deep * (1 - f * f * (3 - 2 * f))
      if (boss.y < -1) spare(boss)
      if (!g.clock) enter(game, boss, HOLD, GUTTER.hold)
    } else if (g.state === HOLD) {
      boss.y = 0
      g.snap -= dt
      if (g.snap <= 0) {
        snap(game, boss)
        const { every, fury } = GUTTER.snap
        g.snap = asked(game, g.fury ? fury : every)
      }
      if (placed(game.shift)) {
        g.drag -= dt
        if (g.drag <= 0) {
          const out = game.shift.to !== PART
          send(game, out ? PART : SLIDES[Math.floor(rand(game) * SLIDES.length)])
          const { every, fury } = GUTTER.drag
          // The middle is only somewhere it passes through.
          g.drag = out ? 0.4 : (g.fury ? fury : every) * 0.5
        }
      }
      // A slide under way is finished first.
      if (!g.clock) {
        if (placed(game.shift)) {
          send(game, REST)
          enter(game, boss, SINK, GUTTER.sink)
        } else hasten(game, dt)
      }
    } else if (g.state === CAUGHT) {
      boss.y = 0.35
      if (g.shut && !placed(game.shift)) {
        if (game.shift.to !== PULL) hasten(game, dt)
      } else if (g.shut && game.shift.to !== PULL) send(game, PULL)
      else if (g.shut) {
        g.shut = 0
        const owner = boss.lastHit || boss.id
        crack(game, owner, boss, 'ink', 0, 0)
        boss.stun = boss.exposed = g.clock
        boss.hp = Math.max(1, boss.hp - boss.maxHp * GUTTER.toll)
        emit(game, 'clamp', owner, boss, 'ink', { r: 4.2, y: 0.6, target: boss.id, heavy: true })
      }
      if (!g.clock) {
        boss.stun = boss.exposed = 0
        enter(game, boss, SINK, GUTTER.sink)
      }
    } else {
      const f = 1 - g.clock / GUTTER.sink
      boss.y = deep * f * f
      if (boss.y < -1) spare(boss)
      if (!g.clock) enter(game, boss, UNDER, asked(game, GUTTER.under))
    }
  },
  busy: () => true,
  ward(game, boss, _target, hit) {
    const g = boss.gutter
    if (g.state === CAUGHT) return
    if (g.state === HOLD && hit.direct) {
      g.strain += hit.power / (boss.maxHp * GUTTER.grip)
      while (g.strain >= 1 && g.hands > 0) {
        g.strain = Math.min(0.9, g.strain - 1)
        g.hands--
        emit(game, 'snap', hit.owner, boss, 'ink', { y: 1.2, r: 1.6, value: g.hands, target: boss.id })
      }
      if (!g.hands) {
        g.shut = 1
        g.strain = 0
        enter(game, boss, CAUGHT, paced(game, GUTTER.caught))
      }
    }
    hit.power *= GUTTER.hide
  },
  sealed: (boss) => boss.gutter.state !== CAUGHT,
  bot(game, boss, a, target) {
    plan.target = plan.move = undefined
    const { state } = boss.gutter
    if (state !== HOLD && state !== CAUGHT) return
    plan.target = boss
    // Stay clear of the edges unless it takes a blade to reach.
    if (state === HOLD && a.role !== 'warrior') {
      const { pages } = layout(game)
      const d = distance(a, boss)
      if (pages && d < 4.2 && ground(game, a) - a.y < 0.5) {
        const k = pageOver(pages, a.x, a.z)
        if (k >= 0) plan.move = { x: a.x + (k & 1 ? 4 : -4), z: a.z + (k & 2 ? 4 : -4) }
      }
    }
    plan.target ??= target
    return plan
  },
}
