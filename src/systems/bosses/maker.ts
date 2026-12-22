// The Maker stands off the page. Four hands reach over the rim, each gloved
// in an element. A slam leaves a hand flat for a moment, and only the
// element that beats its glove pins it there. Pin all four and the Maker
// leans in to look, which is the one time it can be hurt.
import { radius } from '../../collision.ts'
import { reagent } from '../../alchemy.ts'
import { crack, emit } from '../../combat.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { affinity, type EnemyKind } from '../../enemies.ts'
import type { Game, Spell } from '../../model.ts'
import { clampTarget } from '../../terrain.ts'
import { BEATS, rand } from '../rules.ts'
import { nearest } from '../swarm.ts'
import {
  asked,
  attach,
  batter,
  paced,
  propsOf,
  spare,
  spawnProp,
  type Boss,
  type BossModule,
  type BotPlan,
  type PropKind,
} from './kit.ts'

export const AWAY = 0,
  HOVER = 1,
  DOWN = 2,
  PINNED = 3,
  REACH = 4,
  DRAG = 5
export const MAKER = {
  // Where it waits, where it leans in, and the height of its waiting hands.
  away: { z: -22, y: -6 },
  lean: { z: -11.5, y: -1.2 },
  hover: 6.5,
  // The mark follows its prey for the first part of the hover.
  aim: 1.7,
  hold: 0.75,
  slam: { r: 2.9, damage: 20 },
  // Seconds a hand lies flat after a slam, and after a drag.
  flat: 4,
  // A drag crosses the whole court along one row.
  reach: 1.45,
  drag: { seconds: 0.95, half: 12.5, width: 1.5, damage: 17 },
  every: 2.6,
  leanFor: 9,
}
export const HANDS: readonly PropKind[] = ['tidehand', 'emberhand', 'sparkhand', 'roothand']
const GLOVE: Record<string, Spell> = { tidehand: 'x', emberhand: 'b', sparkhand: 'y', roothand: 'a' }
export const gloveSpell = (kind: string) => GLOVE[kind]
// Direct hits of the right element it takes to pin one hand.
export const pinHits = (players: number) => 2 + Math.floor(players / 2)

type S = 's0' | 's1' | 's2' | 's3'
type T = 't0' | 't1' | 't2' | 't3'
export const stateOf = (boss: Boss<'maker'>, i: number) => boss.maker[('s' + i) as S]
export const clockOf = (boss: Boss<'maker'>, i: number) => boss.maker[('t' + i) as T]
const put = (boss: Boss<'maker'>, i: number, state: number, clock: number) => {
  boss.maker[('s' + i) as S] = state
  boss.maker[('t' + i) as T] = clock
}
export const isFlat = (state: number) => state === DOWN || state === PINNED
export const handIndex = (kind: string) => HANDS.indexOf(kind as PropKind)
const home = (i: number) => ({ x: (i - 1.5) * 5.6, z: -17.5 })

// Ease a hand toward a point in the air.
function glide(h: PropRow, x: number, y: number, z: number, rate: number, dt: number) {
  const k = 1 - Math.exp(-rate * dt)
  h.x += (x - h.x) * k
  h.y += (y - h.y) * k
  h.z += (z - h.z) * k
}

function strike(game: Game, boss: Boss<'maker'>, h: PropRow, r: number, damage: number) {
  for (const p of ecs(game).team) {
    const dx = p.x - h.x,
      dz = p.z - h.z
    if (Math.hypot(dx, dz) <= r + radius(p)) batter(game, boss, p, damage, GLOVE[h.kind], dx, dz, 10)
  }
}

// The next hand that is free, in a shuffled turn so nobody camps one mark.
function choose(game: Game, boss: Boss<'maker'>) {
  const free: number[] = []
  for (let i = 0; i < HANDS.length; i++)
    if (stateOf(boss, i) === AWAY && boss.maker.last !== i + 1) free.push(i)
  if (!free.length) for (let i = 0; i < HANDS.length; i++) if (stateOf(boss, i) === AWAY) free.push(i)
  return free.length ? free[Math.floor(rand(game) * free.length)] : -1
}

function release(game: Game, boss: Boss<'maker'>) {
  const m = boss.maker
  m.pins = 0
  m.lean = 0
  boss.stun = boss.exposed = 0
  for (const h of propsOf(game, boss)) {
    h.prop.fill = 0
    put(boss, handIndex(h.kind), AWAY, 0)
  }
  m.next = game.time + asked(game, 1.8)
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const maker: BossModule<'maker'> = {
  equip(game, boss) {
    const m = attach(game, boss, 'maker')
    Object.assign(boss, { x: 0, z: MAKER.away.z, y: MAKER.away.y, dx: 0, dz: 1 })
    spare(boss)
    for (let i = 0; i < HANDS.length; i++) {
      const h = spawnProp(game, boss, HANDS[i], { x: 0, z: 0 })
      Object.assign(h, home(i), { y: MAKER.hover, dx: 0, dz: 1 })
      spare(h)
    }
    m.next = game.time + 1.2
  },
  tick(game, boss, dt) {
    const m = boss.maker
    const hands = propsOf(game, boss)
    boss.vx = boss.vz = 0
    const goal = m.lean > 0 ? MAKER.lean : MAKER.away
    const k = 1 - Math.exp(-3.4 * dt)
    boss.z += (goal.z - boss.z) * k
    boss.y += (goal.y - boss.y) * k
    if (m.lean > 0) {
      m.lean = Math.max(0, m.lean - dt)
      boss.stun = boss.exposed = m.lean
      if (!m.lean) release(game, boss)
    } else {
      spare(boss)
      boss.stun = boss.exposed = 0
    }
    for (const h of hands) {
      const i = handIndex(h.kind)
      const state = stateOf(boss, i)
      let clock = Math.max(0, clockOf(boss, i) - dt)
      // A hand never dies. Being pinned is the only thing that stops it.
      h.hp = h.maxHp
      if (!isFlat(state)) spare(h)
      if (state === AWAY) glide(h, home(i).x, MAKER.hover, home(i).z, 3, dt)
      else if (state === HOVER) {
        if (clock > paced(game, MAKER.hold)) {
          const prey = ecs(game).team.filter((p) => p.hp > 0)
          const p = prey.length ? clampTarget(game, prey[i % prey.length]) : h
          glide(h, p.x, MAKER.hover, p.z, 6, dt)
        } else {
          // It draws up a little, then drops in the last instant.
          const drop = paced(game, 0.16)
          h.y = clock > drop ? h.y + (MAKER.hover + 1.4 - h.y) * 6 * dt : (h.y * clock) / drop
        }
        if (!clock) {
          h.y = 0
          h.invuln = 0
          strike(game, boss, h, MAKER.slam.r, MAKER.slam.damage)
          emit(game, 'slam', boss.id, h, GLOVE[h.kind], { target: h.id, r: MAKER.slam.r, y: 0, heavy: true })
          put(boss, i, DOWN, paced(game, MAKER.flat))
          continue
        }
      } else if (state === REACH) {
        // Resting on one side of the row it is about to clear.
        const side = m.turn & (1 << i) ? 1 : -1
        glide(h, side * MAKER.drag.half, 0.9, h.z, 7, dt)
        if (!clock) {
          put(boss, i, DRAG, MAKER.drag.seconds)
          continue
        }
      } else if (state === DRAG) {
        const side = m.turn & (1 << i) ? 1 : -1
        const f = 1 - clock / MAKER.drag.seconds
        h.x = side * MAKER.drag.half * (1 - 2 * f)
        h.y = 0.2
        for (const p of ecs(game).team)
          if (Math.abs(p.z - h.z) <= MAKER.drag.width + radius(p) && Math.abs(p.x - h.x) <= 1.3 + radius(p))
            batter(game, boss, p, MAKER.drag.damage, GLOVE[h.kind], -side, 0, 15)
        if (!clock) {
          // It ends spread on the page near the far edge.
          const rest = clampTarget(game, { x: -side * 9, z: h.z })
          Object.assign(h, rest, { y: 0, invuln: 0 })
          emit(game, 'slam', boss.id, h, GLOVE[h.kind], { target: h.id, r: 1.6, y: 0 })
          put(boss, i, DOWN, paced(game, MAKER.flat))
          continue
        }
      } else if (state === DOWN && !clock) {
        put(boss, i, AWAY, 0)
        continue
      }
      put(boss, i, state, clock)
    }
    // Every hand is pinned.
    if (!m.lean && m.pins >= HANDS.length) {
      m.lean = paced(game, MAKER.leanFor)
      boss.invuln = 0
      crack(game, boss.lastHit || boss.id, boss, 'ink', 0, 0)
      boss.stun = boss.exposed = m.lean
      return
    }
    if (m.lean || game.time < m.next) return
    const target = nearest(ecs(game).team, { ...boss, z: 0 })
    if (!target) return
    // Fewer free hands work faster, and Phase II sends them in pairs.
    m.next = game.time + asked(game, MAKER.every) * (1 - 0.1 * m.pins)
    for (let n = 0; n < (m.fury ? 2 : 1); n++) {
      const i = choose(game, boss)
      if (i < 0) break
      m.last = i + 1
      const h = hands.find((x) => handIndex(x.kind) === i)!
      if (rand(game) < 0.34) {
        const right = rand(game) < 0.5
        m.turn = right ? m.turn | (1 << i) : m.turn & ~(1 << i)
        h.z = Math.max(-9, Math.min(9, target.z))
        h.x = (right ? 1 : -1) * (MAKER.drag.half + 4)
        put(boss, i, REACH, paced(game, MAKER.reach))
      } else put(boss, i, HOVER, paced(game, MAKER.aim))
    }
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    if (target === boss) return
    const h = target as PropRow
    const i = handIndex(h.kind)
    const glove = affinity(h.kind as EnemyKind)!
    const right =
      BEATS[reagent(hit.spell)!] === glove ||
      (!!hit.reaction && [...hit.reaction].some((c) => BEATS[reagent(c as Spell)!] === glove))
    hit.power = 0.5
    if (!hit.direct || !right || stateOf(boss, i) !== DOWN) return
    h.prop.fill = Math.min(1, h.prop.fill + 1 / pinHits(ecs(game).team.length))
    if (h.prop.fill < 0.999) return
    h.prop.fill = 1
    put(boss, i, PINNED, 0)
    boss.maker.pins++
    emit(game, 'pin', boss.id, h, hit.spell, { target: h.id, r: 2.4, y: 0.4, value: boss.maker.pins })
  },
  // A mark would invite a detonation, and a hand only answers to its counter.
  sealed: (boss, target) => target !== boss,
  bot(game, boss, a, target) {
    const m = boss.maker
    plan.target = plan.move = plan.rune = undefined
    if (m.lean > 0) {
      plan.target = boss
      // Blades go right up to the rim, everybody else keeps a step back.
      const close = a.role === 'warrior'
      spot.x = Math.max(close ? -1.2 : -5, Math.min(close ? 1.2 : 5, a.x))
      spot.z = close ? boss.z + 2.4 : -6
      if (close || a.z > 0) plan.move = spot
      return plan
    }
    let flat: PropRow | undefined,
      gap = Infinity
    for (const h of propsOf(game, boss)) {
      const i = handIndex(h.kind)
      const state = stateOf(boss, i)
      const d = Math.hypot(h.x - a.x, h.z - a.z)
      if (state === HOVER && d < MAKER.slam.r + 1.5) {
        spot.x = h.x + ((a.x - h.x || 0.1) / (d || 1)) * 6
        spot.z = h.z + ((a.z - h.z) / (d || 1)) * 6
        plan.move = spot
      } else if ((state === REACH || state === DRAG) && Math.abs(a.z - h.z) < 2.8) {
        spot.x = a.x
        spot.z = h.z + (h.z > 0 ? -4.5 : 4.5)
        plan.move = spot
      }
      if (state === DOWN && d < gap) {
        gap = d
        flat = h
      }
    }
    if (flat) plan.target = flat
    else if (target) plan.target = target
    return plan.target || plan.move ? plan : undefined
  },
}
