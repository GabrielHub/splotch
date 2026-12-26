// Mana in the Counting House. It barely comes back by itself there. Whatever
// the team hits pays out coins, and a coin is mana to whoever picks it up.
//
// A coin is a hazard that threatens nobody, so it already has a place, an
// owner and a clock on every client. It never moves once it is thrown: `dx`,
// `dz` and `charge` say where it was thrown from, and its age says how far
// along it is. `heavy` marks one the boss sneezed out red-hot. That one hurts
// where it lands and can't be picked up until it cools.
import { OVER } from './bosses/piggy.ts'
import { distance, hasContactMeta, radius } from '../collision.ts'
import { emit, hurt } from '../combat.ts'
import { ecs } from '../ecs/world.ts'
import { horde } from '../enemies.ts'
import type { Actor, Combatant, Game, Hazard, Point } from '../model.ts'
import { activeIn, clampTarget, layout } from '../terrain.ts'
import { climateOf } from './climate.ts'
import { MANA, rand } from './rules.ts'
import { might } from './tower.ts'

export const COIN = {
  // Seconds in the air, and seconds in all before it is gone.
  flight: 0.6,
  life: 15,
  // It blinks for this long at the end.
  fade: 3,
  mana: 8,
  // How close a full fighter must come, and how much farther an empty one reaches.
  // So coins find whoever on the team is short of them.
  reach: 1.1,
  pull: 1.5,
  // Damage that knocks one loose, and how many more a fall is worth.
  per: 34,
  // Rivals have far less health than a pack, so each hit on one pays more.
  duel: 24,
  // They fall out of somebody's pocket there, and that somebody is this many
  // seconds slower to pick them up than anyone else.
  grudge: 2,
  // How many lie in the middle when rivals arrive.
  ante: 5,
  fall: 1,
  limit: 44,
  hot: { flight: 1.05, cool: 1.5, r: 1, damage: 11 },
}
export const LEAN = {
  // What everyone has when they arrive, when the boss does, and when a rival walks back in.
  start: 20,
  // The trickle stops at the price of one heavy cast, so nobody is ever stuck.
  floor: MANA.heavy,
  perSecond: 5,
}
export const lean = (game: Game) => climateOf(game) === 'lean'

const REACH = 16
const age = (h: Hazard) => h.duration - h.life
export const isCoin = (h: Pick<Hazard, 'kind'>) => h.kind === 'coin'
export const flightOf = (h: Hazard) => (h.heavy ? COIN.hot.flight : COIN.flight)
export const isHot = (h: Hazard) => h.heavy && age(h) < COIN.hot.flight + COIN.hot.cool
export const isLoose = (h: Hazard) =>
  isCoin(h) && h.life > 0 && age(h) >= flightOf(h) + (h.heavy ? COIN.hot.cool : 0)
// Whether this one was just knocked out of `p`.
export const barred = (h: Hazard, p: Partial<Combatant>) =>
  p.kind === 'player' && h.owner === p.id && age(h) < flightOf(h) + COIN.grudge
// Where it was thrown from.
export const thrown = (h: Hazard) => ({ x: h.x - h.dx * h.charge * REACH, z: h.z - h.dz * h.charge * REACH })

function open(game: Game, p: Point) {
  const { structMeta, blocks } = layout(game)
  for (const m of structMeta) {
    const b = m.block
    if ((game.damage[b.id] ?? 0) >= b.hp || (b.gate !== undefined && !activeIn(game, blocks, b))) continue
    if (hasContactMeta(p, 0.45, m)) return false
  }
  return true
}

// Throw one from `from` along a bearing. It turns aside from cover.
export function toss(game: Game, from: Point, turn: number, far: number, owner = '', hot = false) {
  let p: Point = from
  for (let i = 0; i < 7; i++) {
    const a = turn + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.55
    const want = { x: from.x + Math.sin(a) * far, z: from.z + Math.cos(a) * far }
    p = clampTarget(game, want)
    // Well in from the rim, so none hangs over the drop.
    if (Math.abs(p.x - want.x) + Math.abs(p.z - want.z) > 0.01)
      p = clampTarget(game, { x: p.x * 0.9, z: p.z * 0.9 })
    if (open(game, p)) break
  }
  const dx = p.x - from.x,
    dz = p.z - from.z
  const d = Math.hypot(dx, dz)
  let count = 0,
    oldest: Hazard | undefined
  for (const h of game.hazards)
    if (isCoin(h) && h.life > 0) {
      count++
      if (!oldest && !isHot(h)) oldest = h
    }
  if (count >= COIN.limit && oldest) oldest.life = 0
  ecs(game).spawnMark({
    x: p.x,
    z: p.z,
    id: ++game.seq,
    owner,
    spell: 'ink',
    kind: 'coin',
    color: '#3b2b5c',
    dx: d ? dx / d : 0,
    dz: d ? dz / d : 1,
    heavy: hot,
    charge: Math.min(1, d / REACH),
    duration: COIN.life,
    life: COIN.life,
    r: COIN.hot.r,
    power: hot ? COIN.hot.damage * might(game.wave) * horde[game.difficulty].damage : 0,
  })
}

// Coins land all round, or behind a boss with a slot in its back.
export function scatter(game: Game, from: Combatant, count: number, near = 1.3, far = 2.6) {
  // On its side the slot faces the near edge, so that is where they go.
  const bank = from.kind === 'piggy' ? (from as Actor).piggy : undefined
  const down = bank?.state === OVER
  const at = down ? { x: from.x, z: from.z + 0.62 * from.scale } : from
  if (down) {
    near = 1
    far = 4.4
  }
  const back = bank ? (down ? 0 : Math.atan2(-from.dx, -from.dz)) : undefined
  for (let i = 0; i < count; i++) {
    const turn = back === undefined ? rand(game) * Math.PI * 2 : back + (rand(game) - 0.5) * 1.5
    toss(game, at, turn, near + rand(game) * (far - near), bank || from.kind === 'player' ? from.id : '')
  }
  if (count) emit(game, 'mint', from.id, from, 'ink', { value: count, y: from.y + from.scale, r: from.scale })
}

// Every blow the team lands here is worth its damage.
export function pay(game: Game, target: Combatant, dealt: number, rate = 1) {
  if (!lean(game)) return
  target.purse = (target.purse ?? 0) + (dealt * rate) / (game.mode === 'pvp' ? COIN.duel : COIN.per)
  let count = Math.floor(target.purse)
  target.purse -= count
  const fell = target.hp <= 0
  // A magpie gives back what it took.
  if (fell) count += COIN.fall + (target.kind === 'magpie' ? 1 + ((target as Actor).range ?? 0) : 0)
  // The last fall of the bank empties it. Most of that is for show.
  if (fell && target.kind === 'piggy')
    emit(game, 'jackpot', target.id, target, 'ink', {
      target: target.id,
      heavy: true,
      r: target.scale * 1.8,
      y: 0.6,
    })
  // Knocked over, it lets them out of the slot one at a time. See `pour`.
  const bank = target.kind === 'piggy' ? (target as Actor).piggy : undefined
  if (bank && !fell && bank.state === OVER && game.time < bank.bite) bank.again += count
  else if (bank) scatter(game, target, count, 2.6, 5.4)
  // A rival's fly wide, or only whoever stood close enough to hit them would see any.
  else if (target.kind === 'player') scatter(game, target, count, 2, 5)
  else scatter(game, target, count)
}

export function collect(game: Game, h: Hazard, a: Actor) {
  h.life = 0
  if (a.kind === 'player') a.mana = Math.min(MANA.max, a.mana + COIN.mana)
  emit(game, 'coin', a.id, h, 'ink', { target: a.id, y: 0.4, r: 0.4 })
}

export function tickCoin(game: Game, h: Hazard, dt: number) {
  const before = age(h)
  h.life = Math.max(0, h.life - dt)
  if (!h.life) return
  const { team } = ecs(game)
  if (h.heavy && before < COIN.hot.flight && age(h) >= COIN.hot.flight) {
    for (const p of team) {
      if (p.hp <= 0 || p.dash > 0 || p.invuln > 0 || distance(p, h) > h.r + radius(p) * 0.5) continue
      hurt(game, h.owner, p, h.power, 'b', h.dx, h.dz)
      p.invuln = Math.max(p.invuln, 0.3)
    }
    return
  }
  if (!isLoose(h)) return
  let best: Actor | undefined,
    near = 1
  for (const p of team) {
    if (p.hp <= 0 || p.mana > MANA.max - 1 || barred(h, p)) continue
    const share = distance(p, h) / (COIN.reach + COIN.pull * (1 - p.mana / MANA.max))
    if (share >= near) continue
    near = share
    best = p
  }
  if (best) collect(game, h, best)
}

export const loose = (game: Game) => game.hazards.filter(isLoose)
export function nearestCoin(game: Game, p: Point & Partial<Combatant>, within: number) {
  let best: Hazard | undefined
  for (const h of game.hazards) {
    if (!isLoose(h) || barred(h, p)) continue
    const d = distance(p, h)
    if (d >= within) continue
    within = d
    best = h
  }
  return best
}

// The wave is over. What still lies about goes to whoever has least.
export function settleUp(game: Game) {
  if (!lean(game)) return
  for (const h of game.hazards) {
    if (!isCoin(h) || h.life <= 0) continue
    let poorest: Actor | undefined
    for (const a of ecs(game).team) if (a.hp > 0 && (!poorest || a.mana < poorest.mana)) poorest = a
    if (!poorest || poorest.mana >= MANA.max) return
    collect(game, h, poorest)
  }
}
