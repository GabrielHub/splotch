// The Maker stands off the page. Four hands reach over the rim, each gloved
// in an element. A slam leaves a hand flat for a moment, and only the
// element that beats its glove pins it there. Pin enough and the Maker leans
// in to look, which is when it can be hurt.
//
// Each time it has been hurt enough it tries another way to be rid of the ink:
//   0  by hand, with a plate now and then
//   1  the page stood on its edge, so the hands come down through the ledges
//   2  the page wiped blank, where only ink is safe to stand in
//   3  it comes onto the page itself. It has no color of its own, and takes one
//      from the elements it is hit with. It is full once it holds all four.
import { radius } from '../../collision.ts'
import { reagent } from '../../alchemy.ts'
import { crack, emit } from '../../combat.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { affinity, type EnemyKind } from '../../enemies.ts'
import { broken, type Actor, type Game, type GimmickState, type Spell } from '../../model.ts'
import { clampTarget, layout } from '../../terrain.ts'
import {
  BLANKED,
  busy as sent,
  clearPage,
  fold,
  sendPress,
  sendRub,
  sendWash,
  splash,
  wipe,
} from '../crown.ts'
import { FALL, ON_EDGE } from '../upright.ts'
import { respawn } from '../match.ts'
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
  slam: { r: 2.9, damage: 15 },
  // Seconds a hand lies flat after a slam, and after a drag.
  flat: 4,
  // A drag crosses the whole court along one row.
  reach: 1.45,
  drag: { seconds: 0.95, half: 12.5, width: 1.5, damage: 13 },
  every: 2.6,
  leanFor: 9,
  // The share of its health each way of working is good for, and how many
  // hands have to be held before it leans in.
  gates: [0.76, 0.52, 0.28],
  pins: [4, 2, 3],
  // What a new way gives back: health to the standing, and a share to whoever was down.
  breath: 0.5,
  second: 0.7,
  // Seconds from being driven off to the next way.
  shift: 2.2,
  // Where it looks over the top of an upright page, and where it leans in.
  over: { z: -6.4, y: -1 },
  peer: { z: -1.4, y: 0.8 },
  // In person.
  walk: 2.1,
  stamp: { every: 3.7, warn: 1.25, r: 4.4, damage: 24 },
  works: 4.6,
  // How much of a hit goes into filling it.
  thirst: 0.28,
}
export const IN_PERSON = 3
export const TAKES = ['x', 'b', 'y', 'a'] as const
type U = 'u0' | 'u1' | 'u2' | 'u3'
// How much of one element it has taken in, from 0 to 1.
type Filled = Pick<GimmickState<'maker'>, U>
export const taken = (m: Filled, i: number) => m[('u' + i) as U]
export const colored = (m: Filled) => {
  let n = 0
  for (let i = 0; i < 4; i++) if (taken(m, i) >= 0.99) n++
  return n
}
// Where a hand coming down an upright page stops: on the highest ledge in its way.
export function landing(game: Game, x: number) {
  let z = FALL.bottom - 3
  for (const b of layout(game).covers)
    if (!broken(game, b) && Math.abs(b.x - x) < b.w / 2 + 0.3) z = Math.min(z, b.z - b.d / 2 - 0.5)
  return z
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
const home = (i: number, act: number) =>
  act === ON_EDGE ? { x: (i - 1.5) * 6.4, z: -9.5 } : { x: (i - 1.5) * 5.6, z: -17.5 }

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

// On an upright page the arm comes down the whole way, past everyone above.
function column(game: Game, boss: Boss<'maker'>, h: PropRow) {
  for (const p of ecs(game).team)
    if (p.z < h.z && Math.abs(p.x - h.x) < 1.5 + radius(p))
      batter(game, boss, p, MAKER.slam.damage, GLOVE[h.kind], p.x - h.x, 0, 10)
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

// Everybody off their feet as the page moves under them.
function toss(game: Game, up: boolean) {
  for (const a of ecs(game).bodies) {
    if (a.hp <= 0 || (a as Actor).prop || a.kind === 'maker') continue
    a.launch = undefined
    a.vx *= 0.3
    if (up) {
      a.vz = -FALL.jump * 0.9
      a.z = Math.min(8, a.z)
      a.stun = 0
    } else {
      Object.assign(a, clampTarget(game, { x: a.x * 0.9, z: Math.max(-10, Math.min(8, a.z)) }))
      a.vz = 0
      a.vy = 7
    }
    if (a.kind === 'player') a.invuln = Math.max(a.invuln, 1.5)
  }
}

// It lets go, and has another idea.
function shift(game: Game, boss: Boss<'maker'>) {
  release(game, boss)
  const m = boss.maker
  m.shift = MAKER.shift
  clearPage(game)
  emit(game, 'shift', boss.id, boss, 'ink', { y: boss.y, r: boss.scale, value: m.act + 1, heavy: true })
}
function begin(game: Game, boss: Boss<'maker'>) {
  const m = boss.maker
  const was = m.act++
  // Each new way is a fresh start for the team, or a long fight would only wear it down.
  // That goes for the page too, and any fire that would never have gone out.
  ecs(game).clearSpells()
  for (const p of ecs(game).team)
    if (p.hp <= 0) {
      respawn(game, p)
      p.hp = Math.round(p.maxHp * MAKER.second)
    } else p.hp = Math.min(p.maxHp, p.hp + p.maxHp * MAKER.breath)
  m.next = game.time + asked(game, 1.6)
  m.work = game.time + asked(game, m.act === BLANKED ? 2.5 : 4)
  if (m.act === ON_EDGE) {
    // The ledges are printed new, so there is something to land on.
    fold(game, false)
    toss(game, true)
  } else if (was === ON_EDGE) {
    fold(game, true)
    toss(game, false)
  }
  if (m.act === BLANKED) {
    wipe(game, { x: 0, z: 0 }, 20)
    for (const p of ecs(game).team) if (p.hp > 0) splash(game, p, 2.3)
  }
  if (m.act === IN_PERSON) {
    // What it drove off this run comes back to hold its hands down.
    for (const h of propsOf(game, boss)) {
      const i = handIndex(h.kind)
      Object.assign(h, { x: (i - 1.5) * 6, y: 0, z: -12.6, dx: 0, dz: 1 })
      put(boss, i, PINNED, 0)
      h.prop.fill = 1
    }
    m.pins = 4
    m.stamp = 0
    m.next = game.time + 2.4
    crack(game, boss.lastHit || boss.id, boss, 'ink', 0, 0)
    boss.stun = 0
  }
}

// Out on the page among them.
function stride(game: Game, boss: Boss<'maker'>, dt: number) {
  const m = boss.maker
  boss.invuln = 0
  const k = 1 - Math.exp(-3 * dt)
  boss.y += (0 - boss.y) * k
  if (boss.z < -9) boss.z += (-7 - boss.z) * k
  const prey = nearest(ecs(game).team, boss)
  const { stamp } = MAKER
  if (m.stamp > 0) {
    m.stamp = Math.max(0, m.stamp - dt)
    if (m.stamp) return
    for (const p of ecs(game).team) {
      const dx = p.x - boss.x,
        dz = p.z - boss.z
      if (Math.hypot(dx, dz) <= stamp.r + radius(p)) batter(game, boss, p, stamp.damage, 'ink', dx, dz, 13)
    }
    emit(game, 'slam', boss.id, boss, 'ink', { target: boss.id, r: stamp.r, y: 0, heavy: true })
    m.next = game.time + asked(game, stamp.every) * (1 - 0.1 * colored(boss.maker))
    return
  }
  if (!prey) return
  const dx = prey.x - boss.x,
    dz = prey.z - boss.z,
    d = Math.hypot(dx, dz) || 1
  // It turns to whoever it is after, but never its back on the rest of us.
  const near = 1 - Math.exp(-3 * dt)
  boss.dx += (dx / d - boss.dx) * near
  boss.dz += (Math.max(0.45, dz / d) - boss.dz) * near
  if (d > 2.6) {
    const pace = MAKER.walk * (1 + 0.12 * colored(boss.maker)) * dt
    const to = clampTarget(game, {
      x: Math.max(-9, Math.min(9, boss.x + (dx / d) * pace)),
      z: Math.max(-9, Math.min(8, boss.z + (dz / d) * pace)),
    })
    boss.x = to.x
    boss.z = to.z
  }
  // One ring at a time: nobody can stand in the hole of a plate and out of a stamp.
  if (game.time >= m.next && d < stamp.r + 2.5 && !sent(game, 'press')) m.stamp = paced(game, stamp.warn)
  if (m.stamp || game.time < m.work || sent(game, 'press') || sent(game, 'wash') || sent(game, 'rub')) return
  // Everything it knows, in turn.
  m.work = game.time + asked(game, MAKER.works)
  const n = m.last++ % 3
  if (n === 0) sendWash(game)
  else if (n === 1) sendPress(game)
  else sendRub(game, prey)
}

// The elements a hit is made of. A reaction carries two.
const made: number[] = []
function elements(hit: { spell: Spell; reaction: ReadonlyArray<string> | string | undefined }) {
  made.length = 0
  const source = hit.reaction ? [...hit.reaction] : [hit.spell]
  for (const c of source) {
    const i = TAKES.indexOf(RUNES[reagent(c as Spell)!])
    if (i >= 0 && !made.includes(i)) made.push(i)
  }
  return made
}
const RUNES = { water: 'x', fire: 'b', spark: 'y', growth: 'a' } as const
// Set by the last hit that brought it nothing new.
let refused = false

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const maker: BossModule<'maker'> = {
  equip(game, boss) {
    const m = attach(game, boss, 'maker')
    Object.assign(boss, { x: 0, z: MAKER.away.z, y: MAKER.away.y, dx: 0, dz: 1 })
    spare(boss)
    for (let i = 0; i < HANDS.length; i++) {
      const h = spawnProp(game, boss, HANDS[i], { x: 0, z: 0 })
      Object.assign(h, home(i, 0), { y: MAKER.hover, dx: 0, dz: 1 })
      spare(h)
    }
    m.next = game.time + 1.2
    m.work = game.time + 9
  },
  tick(game, boss, dt) {
    const m = boss.maker
    const hands = propsOf(game, boss)
    boss.vx = boss.vz = 0
    const edge = m.act === ON_EDGE
    if (m.act === IN_PERSON) {
      for (const h of hands) {
        h.hp = h.maxHp
        spare(h)
      }
      return stride(game, boss, dt)
    }
    // It never falls below what this way of working is good for.
    const gate = Math.ceil(boss.maxHp * MAKER.gates[m.act])
    if (boss.hp <= gate && !m.shift) {
      boss.hp = gate
      shift(game, boss)
    }
    if (m.shift > 0) {
      m.shift = Math.max(0, m.shift - dt)
      if (!m.shift) return begin(game, boss)
    }
    const goal = edge ? (m.lean > 0 ? MAKER.peer : MAKER.over) : m.lean > 0 ? MAKER.lean : MAKER.away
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
      if (state === AWAY) glide(h, home(i, m.act).x, edge ? 1.6 : MAKER.hover, home(i, m.act).z, 3, dt)
      else if (state === HOVER) {
        if (clock > paced(game, MAKER.hold)) {
          const prey = ecs(game).team.filter((p) => p.hp > 0)
          const p = prey.length ? clampTarget(game, prey[i % prey.length]) : h
          if (edge) glide(h, p.x, 1.6, -8, 6, dt)
          else glide(h, p.x, MAKER.hover, p.z, 6, dt)
        } else if (edge) {
          const drop = paced(game, 0.16)
          h.z =
            clock > drop
              ? h.z + (-9.4 - h.z) * 6 * dt
              : landing(game, h.x) - ((landing(game, h.x) + 9.4) * clock) / drop
        } else {
          // It draws up a little, then drops in the last instant.
          const drop = paced(game, 0.16)
          h.y = clock > drop ? h.y + (MAKER.hover + 1.4 - h.y) * 6 * dt : (h.y * clock) / drop
        }
        if (!clock) {
          h.y = edge ? 0.6 : 0
          h.invuln = 0
          strike(game, boss, h, MAKER.slam.r, MAKER.slam.damage)
          if (edge) column(game, boss, h)
          // A hand leaves a print, and on a blank page that is a place to stand.
          if (m.act === BLANKED) splash(game, h, 2.6, GLOVE[h.kind])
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
          const rest = edge ? { x: -side * 9, z: h.z } : clampTarget(game, { x: -side * 9, z: h.z })
          Object.assign(h, rest, { y: edge ? 0.6 : 0, invuln: 0 })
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
    if (!m.lean && m.pins >= MAKER.pins[m.act]) {
      m.lean = paced(game, MAKER.leanFor)
      boss.invuln = 0
      crack(game, boss.lastHit || boss.id, boss, 'ink', 0, 0)
      boss.stun = boss.exposed = m.lean
      // It drips on the page it is trying to keep clean, right where it leans.
      if (m.act === BLANKED) for (const x of [-3, 0, 3]) splash(game, { x, z: -8.6 }, 3.2)
      return
    }
    if (m.lean || m.shift) return
    if (game.time >= m.work) {
      m.work = game.time + asked(game, m.act === BLANKED ? 6.5 : 13)
      if (m.act === 0) sendPress(game)
      else if (m.act === BLANKED) {
        const prey = nearest(ecs(game).team, boss)
        if (prey) sendRub(game, prey)
      }
    }
    if (game.time < m.next || (m.act === 0 && sent(game, 'press'))) return
    const target = nearest(ecs(game).team, { ...boss, z: 0 })
    if (!target) return
    // Fewer free hands work faster, and Phase II sends them in pairs.
    m.next = game.time + asked(game, MAKER.every) * (1 - 0.1 * m.pins) * (edge ? 1.35 : 1)
    for (let n = 0; n < (m.fury && m.act !== BLANKED ? 2 : 1); n++) {
      const i = choose(game, boss)
      if (i < 0) break
      m.last = i + 1
      const h = hands.find((x) => handIndex(x.kind) === i)!
      if (rand(game) < 0.34) {
        const right = rand(game) < 0.5
        m.turn = right ? m.turn | (1 << i) : m.turn & ~(1 << i)
        h.z = Math.max(edge ? -6 : -9, Math.min(9, target.z))
        h.x = (right ? 1 : -1) * (MAKER.drag.half + 4)
        put(boss, i, REACH, paced(game, MAKER.reach))
      } else put(boss, i, HOVER, paced(game, MAKER.aim))
    }
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    refused = false
    if (target === boss) {
      const m = boss.maker
      // No one blow may carry it past the next thing it has to say.
      if (m.act < IN_PERSON) {
        hit.power = Math.min(hit.power, boss.maxHp * 0.1)
        return
      }
      const share = (boss.maxHp * MAKER.gates[2]) / 4
      const parts = elements(hit)
      let took = 0
      for (const i of parts) {
        const room = (1 - taken(boss.maker, i)) * share
        const part = Math.min(room, (hit.power * MAKER.thirst) / parts.length)
        if (part <= 0) continue
        const now = Math.min(1, taken(boss.maker, i) + part / share)
        const full = now >= 0.999 && taken(boss.maker, i) < 0.999
        boss.maker[('u' + i) as U] = full ? 1 : now
        took += part
        if (full) {
          emit(game, 'tint', boss.id, boss, TAKES[i], {
            y: boss.y + 3,
            r: 5 + colored(boss.maker) * 3,
            value: colored(boss.maker),
            heavy: true,
          })
          splash(game, boss, 3.6, TAKES[i])
        }
      }
      refused = !took
      hit.power = took
      // The last drop is the end of it, whatever the rounding says.
      if (colored(boss.maker) === 4) hit.power = boss.hp + 1
      return
    }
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
  sealed: (boss, target) => target !== boss || (boss.maker.act === IN_PERSON && refused),
  bot(game, boss, a, target) {
    const m = boss.maker
    plan.target = plan.move = plan.rune = undefined
    if (m.act === IN_PERSON) {
      plan.target = boss
      // Bring it whatever it still lacks.
      let least = 1
      for (let i = 0; i < 4; i++) {
        const has = taken(boss.maker, (i + Number(a.id.slice(-1)) || 0) % 4)
        if (has >= least) continue
        least = has
        plan.rune = TAKES[(i + Number(a.id.slice(-1)) || 0) % 4]
      }
      const d = Math.hypot(a.x - boss.x, a.z - boss.z) || 1
      if (m.stamp > 0 && d < MAKER.stamp.r + 1) {
        spot.x = boss.x + ((a.x - boss.x) / d) * 7
        spot.z = boss.z + ((a.z - boss.z) / d) * 7
        plan.move = spot
      }
      return plan
    }
    if (m.shift > 0) return
    if (m.lean > 0 && m.act === ON_EDGE) {
      plan.target = boss
      return plan
    }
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
      if (state === HOVER && m.act === ON_EDGE) {
        if (Math.abs(a.x - h.x) < 3.2) {
          spot.x = a.x + (a.x < h.x === Math.abs(a.x) < 9 ? -4 : 4)
          spot.z = a.z
          plan.move = spot
        }
      } else if (state === HOVER && d < MAKER.slam.r + 1.5) {
        spot.x = h.x + ((a.x - h.x || 0.1) / (d || 1)) * 6
        spot.z = h.z + ((a.z - h.z) / (d || 1)) * 6
        plan.move = spot
      } else if ((state === REACH || state === DRAG) && Math.abs(a.z - h.z) < 2.8) {
        spot.x = a.x
        spot.z = h.z + (h.z > 0 || m.act === ON_EDGE ? -4.5 : 4.5)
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
