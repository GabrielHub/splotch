import { hurt, emit } from '../combat.ts'
import { distance, ground, radius } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { horde, isBoss, isFree } from '../enemies.ts'
import { allied } from '../crews.ts'
import type { Actor, Combatant, Game, Point } from '../model.ts'
import {
  FALL_OFF,
  LOOSE,
  PART,
  PULL,
  REST,
  SLIDES,
  pageAt,
  pageOver,
  placed,
  rolled,
  settled,
  type Pages,
  type Raft,
} from '../pages.ts'
import { clampTarget, layout, tileAtXY } from '../terrain.ts'
import { ENTRANCE, fallTime, isBossWave, placeOf, type Run } from './tower.ts'
import { COURTS } from './courts.ts'

// A floor of loose pages. It is cut along two seams into four, which part,
// slide past each other and close again. Where they are follows from
// `game.shift` alone (see pages.ts), so the room, a replica and a late joiner
// agree, and everything standing on a page goes with it.
export const DRIFT = {
  // Seconds the floor is whole before it loosens again, first and later.
  first: 6,
  rest: 8.5,
  // Seconds it holds still once parted, and at the end of a slide.
  beat: 0.7,
  linger: 1.7,
  // A player who falls loses this share of their health and is set back down.
  toll: 0.16,
  // What it costs in Versus, where a shove is a plan.
  duel: 0.24,
  grace: 1.5,
  // The widest gap a monster or a bot will jump.
  leap: 4.4,
  // A boss of the fold: when its floor loosens and parts in its entrance, and
  // when the pages come together on it once it has fallen.
  loosen: 0.7,
  open: 2.45,
  fall: 1.55,
}

export function adrift(game: Run) {
  const place = placeOf(game)
  return !!place && !!COURTS[place].loose
}

// Bots pick from here too, so the order depends on nothing but the match.
function slideFor(game: Game, turn: number) {
  let n = Math.imul(game.layout ^ Math.imul(turn + game.wave * 31, 0x9e3779b9), 0x21f0aaad)
  n ^= n >>> 15
  return SLIDES[(n >>> 0) % SLIDES.length]
}

// The next move once the last one has run its course.
function next(game: Game) {
  const s = game.shift!
  const turn = (s.turn ?? 0) + 1
  if (s.to === LOOSE) return { to: PART, turn, wait: DRIFT.beat }
  if (s.to === REST || s.to === PULL) return { to: LOOSE, turn: 0, wait: 0 }
  // Out, one slide, back to the middle, another slide, back and closed.
  if (s.to !== PART) return { to: PART, turn, wait: 0.15 }
  if (turn > 5) return { to: REST, turn: 0, wait: DRIFT.rest }
  return { to: slideFor(game, turn), turn, wait: DRIFT.linger }
}

// The floor is everywhere, so it is heard from its middle.
function sound(game: Game, to: number) {
  const { pages } = layout(game)
  emit(game, 'rift', '', { x: pages?.x ?? 0, z: pages?.z ?? 0 }, 'ink', { value: to, r: 12 })
}

export function send(game: Game, to: number, wait = 0, turn = 0) {
  game.shift = { from: game.shift!.to, to, t: 0, wait, turn }
  if (to !== REST && to !== PULL) sound(game, to)
}

// Runs the current move out sooner. Pages can't change their mind halfway.
export const hasten = (game: Game, dt: number) => advance(game, dt * 3)

function schedule(game: Game, dt: number) {
  const s = game.shift!
  // They shut on what held them open.
  const fallen = isBossWave(game.wave) ? fallTime(game) : undefined
  if (fallen !== undefined) {
    if (settled(s)) return
    if (!placed(s)) return s.to === PULL ? undefined : hasten(game, dt)
    if (fallen >= DRIFT.fall) send(game, PULL)
    return
  }
  // A floor that is won closes at once and stays shut.
  const live =
    game.phase === 'playing' &&
    (game.mode === 'pvp' || game.remaining > 0 || ecs(game).monsters.some((a) => a.hp > 0))
  if (!placed(s)) return live || settled(s) ? undefined : hasten(game, dt)
  // A boss of loose pages moves them itself.
  if (game.phase === 'playing' && ecs(game).keepers.some((a) => a.gutter && a.hp > 0)) return
  if (!live) {
    if (settled(s)) return
    return send(game, s.to === PART ? REST : PART, DRIFT.first)
  }
  if ((s.wait ?? 0) > 0) return
  const { to, turn, wait } = next(game)
  send(game, to, wait, turn)
}

// `self` stands in for a client's own copy of one fighter.
// Whatever rests on a page is carried by it. Shots fly free of the floor.
export function carry(game: Game, from: Game['shift'], to: Game['shift'], self?: Actor) {
  if (!from || !to) return
  game.shift = from
  const map = layout(game)
  const pages = map.pages
  if (!pages) return
  const before = [...pages.off]
  const riders: { p: Point; page: number }[] = []
  const add = (p: Point, page = pageOver(pages, p.x, p.z)) => page >= 0 && riders.push({ p, page })
  for (const a of game.actors)
    if (a.id !== self?.id && (a.hp > 0 || a.kind === 'player') && !isFree(a.kind) && grounded(game, a)) add(a)
  if (self && grounded(game, self)) add(self)
  for (const a of game.swarm) if (grounded(game, a)) add(a)
  game.shift = to
  layout(game)
  for (const { p, page } of riders) {
    p.x += pages.off[page * 2] - before[page * 2]
    p.z += pages.off[page * 2 + 1] - before[page * 2 + 1]
  }
  for (const list of [game.hazards, game.fields]) for (const o of list) if (o.raft) tow(pages, o, o.raft)
}
function tow(pages: Pages, o: Point, raft: Raft) {
  const x = pages.off[raft.page * 2],
    z = pages.off[raft.page * 2 + 1]
  o.x += x - raft.x
  o.z += z - raft.z
  Object.assign(raft, { x, z, sx: pages.x, sz: pages.z })
}
const grounded = (game: Game, a: Combatant) => {
  const y = a.y - ground(game, a)
  return y < 0.4 && y > -FALL_OFF
}

const board = (pages: Pages, page: number): Raft => ({
  page,
  x: pages.off[page * 2],
  z: pages.off[page * 2 + 1],
  sx: pages.x,
  sz: pages.z,
})
// The page nearest a point that has landed in a gap.
const nearest = (game: Game, pages: Pages, p: Point) => {
  const at = clampTarget(game, p)
  return Math.max(0, pageOver(pages, at.x, at.z))
}
// Whatever lies on the floor belongs to a page once they come loose. A pool
// lying across a seam is torn along it, and each page keeps its own part.
function claim(game: Game) {
  const pages = layout(game).pages!
  const world = ecs(game)
  for (const h of game.hazards) {
    const page = h.raft ? -1 : pageOver(pages, h.x, h.z)
    if (page >= 0) h.raft = board(pages, page)
  }
  const { fields } = world
  for (let i = 0, n = fields.length; i < n; i++) {
    const f = fields[i]
    if (f.raft) continue
    const over = pageOver(pages, f.x, f.z)
    const own = over < 0 ? nearest(game, pages, f) : over
    for (let k = 0; k < 4; k++) {
      if (k === own) continue
      // The nearest point of the other page.
      const sx = pages.x + pages.off[k * 2],
        sz = pages.z + pages.off[k * 2 + 1]
      const x = k & 1 ? Math.max(f.x, sx) : Math.min(f.x, sx)
      const z = k & 2 ? Math.max(f.z, sz) : Math.min(f.z, sz)
      if (Math.hypot(x - f.x, z - f.z) < f.r * 0.9)
        world.spawnField({ ...f, id: ++game.seq, raft: board(pages, k) })
    }
    f.raft = board(pages, own)
  }
}

export function drifts(game: Game, dt: number) {
  if (!adrift(game)) {
    game.shift = undefined
    return
  }
  game.shift ??= { ...rolled(), wait: DRIFT.first, turn: 0 }
  schedule(game, dt)
  advance(game, dt)
  if (!settled(game.shift)) for (const a of ecs(game).actors) if (a.kind !== 'player' || a.bot) leap(game, a)
}

// What lives in the fold opens it on its way up, before the fight starts.
export function overture(game: Game, dt: number) {
  if (!adrift(game) || !ecs(game).keepers.some((a) => a.gutter)) return
  const s = (game.shift ??= { ...rolled(), wait: 0, turn: 0 })
  if (placed(s)) {
    const t = ENTRANCE - game.timer
    if (settled(s) && s.to !== LOOSE) {
      if (t >= DRIFT.loosen) send(game, LOOSE)
    } else if (s.to !== PART && t >= DRIFT.open) send(game, PART)
  }
  advance(game, dt)
}

function advance(game: Game, dt: number) {
  const from = game.shift!
  const to = { ...rolled(from, dt) }
  if (placed(from) && to.wait) to.wait = Math.max(0, to.wait - dt)
  if (!settled(to)) claim(game)
  if (from.t === to.t) game.shift = to
  else carry(game, from, to)
  if (!settled(from) && settled(to) && to.to === REST) sound(game, REST)
}

// Whether a dodge that way ends with floor to spare.
export function lands(game: Game, a: Actor, mx: number, mz: number) {
  const map = layout(game)
  const { pages } = map
  if (!pages || pages.whole) return true
  const d = Math.hypot(mx, mz)
  const dx = d > 0.1 ? mx / d : a.dx,
    dz = d > 0.1 ? mz / d : a.dz
  // Room to stop, and for the page to move under them.
  for (const reach of [2.8, 3.6, 4.4])
    if (!tileAtXY(game, map, a.x + dx * reach, a.z + dz * reach)) return false
  return true
}

const DRAG = 1.65
// Walkers stop at an edge. One whose quarry is across it jumps, if it can land.
function leap(game: Game, a: Actor) {
  if (a.hp <= 0 || a.stun > 0 || a.root > 0 || a.windup > 0 || a.launch || a.dash > 0) return
  if (isFree(a.kind) || isBoss(a.kind) || !grounded(game, a)) return
  const world = ecs(game)
  const map = layout(game)
  const pages = map.pages!
  const own = pageOver(pages, a.x, a.z)
  if (own < 0) return
  let best: Combatant | undefined
  let gap = Infinity
  for (const b of a.kind === 'player' && game.mode !== 'pvp' ? world.monsters : world.team) {
    // Nothing that hangs in a gap is worth jumping at.
    if (b.hp <= 0 || isFree(b.kind) || (b.kind === a.kind && allied(game, a, b))) continue
    const d = distance(a, b)
    if (d < gap) {
      gap = d
      best = b
    }
  }
  if (!best || pageOver(pages, best.x, best.z) === own) return
  // Anyone who fights from range stays put while they have a shot.
  const near = a.kind === 'player' ? (a.role === 'warrior' ? 2.4 : 11) : a.kind === 'gunner' ? 11 : 2.2
  if (gap < near) return
  const dx = (best.x - a.x) / gap,
    dz = (best.z - a.z) / gap
  let crossed = false
  for (let d = 0.3; d <= DRIFT.leap; d += 0.2) {
    const over = pageOver(pages, a.x + dx * d, a.z + dz * d)
    if (over < 0) crossed = true
    if (d > 1.3 && !crossed) return
    if (over < 0 || over === own) continue
    const reach = d + 0.7
    if (!tileAtXY(game, map, a.x + dx * reach, a.z + dz * reach)) return
    const air = 0.5
    // The air takes some of it back. See walk().
    const speed = (reach * DRAG) / (1 - Math.exp(-DRAG * air))
    a.vx = dx * speed
    a.vz = dz * speed
    a.vy = 13 * air + 0.4
    a.launch = { owner: a.id, spell: 'ink', until: game.time + air + 0.1 }
    return
  }
}

// Off the pages and gone. Monsters are lost, and whoever knocked them off gets
// the credit. A player is reprinted on the nearest page, a little thinner.
const DEEP = -7
export function plunges(game: Game) {
  if (!game.shift) return
  for (const a of ecs(game).actors) {
    if (a.hp <= 0 || a.y > DEEP || isFree(a.kind)) continue
    const by = game.time - a.lastHitAt < 4 ? a.lastHit : ''
    emit(game, 'plunge', a.id, a, 'ink', { target: a.id, r: a.scale, y: a.y })
    if (a.kind !== 'player') {
      a.invuln = a.armor = 0
      a.hp = 1
      hurt(game, by || a.id, a, 99, 'ink', 0, 0)
      a.hp = 0
      continue
    }
    a.invuln = 0
    // Whoever knocked a rival off is behind this too. See blame in crews.ts.
    const toll = game.mode === 'pvp' ? DRIFT.duel : DRIFT.toll * horde[game.difficulty].damage
    hurt(game, 'mob-gap', a, a.maxHp * toll, 'ink', 0, 0)
    if (a.hp <= 0) continue
    const p = footing(game, a, game.mode === 'pvp' ? ecs(game).team : undefined)
    Object.assign(a, { ...p, y: 2.6, vx: 0, vy: 0, vz: 0, dash: 0, attack: null, charge: 0 })
    a.launch = a.dashRequest = a.tap = undefined
    a.invuln = DRIFT.grace
  }
}

// Whether something solid stands where this one would.
export const blocked = (game: Game, a: Combatant, at: Point) =>
  layout(game).structures.some(
    (s) => (game.damage[s.id] ?? 0) < s.hp && distance(s, at) < s.w / 2 + radius(a) + 0.4,
  )

// A stone well inside the nearest page, clear of cover.
// `apart` are others it may not share a spot with.
export function footing(game: Game, a: Combatant, apart: readonly Actor[] = []): Point {
  const map = layout(game)
  const pages = map.pages!
  let best = clampTarget(game, a),
    score = Infinity
  for (const b of map.floors) {
    const page = pageAt(pages, b.hx!, b.hz!)
    const inset = Math.min(Math.abs(b.hx! - pages.x), Math.abs(b.hz! - pages.z))
    if (inset < 1.5 || page < 0) continue
    const d = distance(b, a) + (inset < 2.5 ? 0.6 : 0)
    if (d >= score) continue
    if (blocked(game, a, b) || apart.some((o) => o !== a && distance(o, b) < 1.4)) continue
    score = d
    best = { x: b.x, z: b.z }
  }
  return best
}
