import { broken, type Actor, type Input, type Combatant, type Block, type Game, type Prop } from '../model.ts'
import { fracture, hurt } from '../combat.ts'
import {
  confine,
  contactMeta,
  groundFromGrid,
  nearbyIn,
  radius,
  syncSubsidence,
  type SubsidenceCache,
} from '../collision.ts'
import { GRID_CELLS, GRID_HALF, GRID_SIZE, activeIn, layout, type Layout } from '../terrain.ts'
import { ecs } from '../ecs/world.ts'
import { FALL_OFF, pageOver, rolled } from '../pages.ts'
import { isFree, isRolling } from '../enemies.ts'
import { lean } from './coins.ts'
import { DUEL, floats, footing, skids, slope, swims, WEATHER } from './climate.ts'
import { tickDash, tickConditions, tickCooldowns } from './status.ts'
import { DECK, onDeck } from './tower.ts'
import { DASH_COOLDOWN } from './rules.ts'
import { carry } from './drift.ts'
import { mods } from './cards.ts'
import { drop, falls, GRACE, scramble, upright } from './upright.ts'
import { canRevive, crawl } from './revive.ts'
import { shoo } from './chests.ts'

export function look(a: Combatant, dx: number, dz: number) {
  const d2 = dx * dx + dz * dz
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2)
    a.dx = dx / d
    a.dz = dz / d
  }
}
export function launched(a: Combatant) {
  return !!a.launch && (Math.abs(a.vy) > 0.01 || a.stun > 0)
}

// How far a body falls in the moment of grace after an edge.
const SLIP = -13 * GRACE * GRACE

let lastDt = -1
let airExp = 0,
  gain4 = 0,
  gain7 = 0,
  gain16 = 0,
  gain22 = 0

function syncWalkDt(dt: number) {
  lastDt = dt
  airExp = Math.exp(-1.65 * dt)
  gain4 = 1 - Math.exp(-4 * dt)
  gain7 = 1 - Math.exp(-7 * dt)
  gain16 = 1 - Math.exp(-16 * dt)
  gain22 = 1 - Math.exp(-22 * dt)
}

export function walk(game: Game, a: Combatant, mx: number, mz: number, speed: number, dt: number) {
  if (a.dash > 0) return
  if (upright(game) && falls(a)) return scramble(game, a, mx, mz, speed, dt)
  if (dt !== lastDt) syncWalkDt(dt)
  // Shoved across a waxed lane, a monster can't find its feet. A fighter
  // finds a little of them, below.
  const waxed = !!a.launch && skids(game, a)
  if (waxed && a.kind !== 'player') {
    const keep = Math.exp(-WEATHER.lane.drag * dt)
    a.vx *= keep
    a.vz *= keep
    return
  }
  // Airborne knockback is ballistic. Opposing the hit with the stick must
  // not let a fighter steer out of a wall slam before touching down.
  const swimming = swims(game, a)
  if (launched(a) && !swimming) {
    a.vx *= airExp
    a.vz *= airExp
    return
  }
  if (swimming) speed *= DUEL.float.pace
  if (a.stun > 0 || a.root > 0) speed = 0
  if (a.slow > 0) speed *= 0.6
  if (a.y < 0) speed *= 1 + a.y * 0.25
  const { grip, pace } = footing(game, a)
  speed *= pace
  const m2 = mx * mx + mz * mz
  const factor = m2 > 1 ? speed / Math.sqrt(m2) : speed
  const braking = a.vx * mx + a.vz * mz <= 0
  const hold = waxed ? DUEL.lane.grip : grip
  const gain = hold * (a.launch ? gain7 : a.stun > 0 ? gain4 : braking ? gain22 : gain16)
  a.vx += (mx * factor - a.vx) * gain
  a.vz += (mz * factor - a.vz) * gain
}

const SPEED = { mage: 6.8, ranger: 7.7, warrior: 7.4 }
export function movePlayer(
  game: Game,
  time: number,
  a: Actor,
  input: Input,
  dt: number,
  first: boolean,
  attacking: boolean,
  dashCooldown = DASH_COOLDOWN,
) {
  const { mx, mz } = input
  if (first && input.dash) a.dashRequest = { until: time + 0.15, mx, mz }
  if (a.dashRequest && time > a.dashRequest.until) a.dashRequest = undefined
  if (a.dashRequest && !a.dashCd && !a.stun && !a.root && (!launched(a) || swims(game, a))) {
    const { mx, mz } = a.dashRequest
    a.dashRequest = undefined
    const d = Math.sqrt(mx * mx + mz * mz)
    const dx = d > 0.1 ? mx / d : a.dx,
      dz = d > 0.1 ? mz / d : a.dz
    a.dash = 0.145
    a.launch = undefined
    a.dashCd = dashCooldown
    a.invuln = Math.max(0.2, a.invuln)
    const speed = a.role === 'warrior' ? 22 : 20
    a.vx = dx * speed
    a.vz = dz * speed
    return { dx, dz }
  }
  const mobility = a.role === 'warrior' ? 0.92 : 0.82
  // A giant is a slow one.
  const pace = a.scale > 1 ? 0.88 : 1
  walk(game, a, mx, mz, SPEED[a.role] * pace * (attacking ? mobility : 1), dt)
}

function collide(game: Game, a: Combatant, block: Block, nx: number, nz: number, depth: number) {
  const impulse = -(a.vx * nx + a.vz * nz)
  if (a.launch && a.dash <= 0 && impulse > 7.6) {
    const { owner, spell, reaction } = a.launch
    fracture(game, block, owner, spell, impulse * 3, -nx, -nz)
    hurt(game, owner, a, (impulse - 7) * 1.3, spell, -nx, -nz, reaction && { reaction })
    if (broken(game, block)) return
  }
  a.x += nx * depth
  a.z += nz * depth
  if (impulse > 0) {
    const rebound = impulse > 8 && a.dash <= 0 ? 1.38 : 1
    a.vx += nx * impulse * rebound
    a.vz += nz * impulse * rebound
  }
}
function physics(game: Game, a: Combatant, dt: number, map: Layout, sub: SubsidenceCache, tilt: number) {
  if (a.launch && game.time >= a.launch.until) a.launch = undefined
  if (upright(game)) return drop(game, a, dt, map)
  const { pages } = map
  const loose = !!pages && !pages.whole
  const riding = game.phase === 'ascend' && onDeck(a)
  // On a tipped court everyone slides downhill unless they dash, jump or hold on.
  if (tilt && a.dash <= 0 && a.root <= 0 && a.y < 0.4) a.x += tilt * WEATHER.wind.slide * dt
  const ax = (a.x += a.vx * dt)
  const az = (a.z += a.vz * dt)
  // A dodge carries its height over a gap, even one that began just past the edge.
  // On a worn floor the edge itself lies low, so there the speed of the fall tells.
  if (loose && a.dash > 0 && (a.y > SLIP || a.vy > -26 * GRACE)) a.vy = 0
  else a.vy -= (a.launch && floats(game, a) ? WEATHER.float.gravity : 26) * dt
  a.y += a.vy * dt
  const ix = Math.round(ax * 0.5) + GRID_HALF
  const iz = Math.round(az * 0.5) + GRID_HALF
  const blocks =
    !loose && ix >= 0 && ix < GRID_SIZE && iz >= 0 && iz < GRID_SIZE
      ? (map.nearGrid[ix * GRID_SIZE + iz] ?? nearbyIn(map, ax, az))
      : nearbyIn(map, ax, az)
  const sunk = loose && a.y < groundFromGrid(sub, a.x, a.z) - FALL_OFF
  if (sunk) return
  if (blocks.length) {
    const r = radius(a)
    const damage = game.damage
    const allBlocks = map.blocks
    const metaById = map.metaById
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]
      if (a.y >= b.h || (damage[b.id] ?? 0) >= b.hp) continue
      if (b.gate !== undefined && !activeIn(game, allBlocks, b)) continue
      const n = contactMeta(a, r, metaById[b.id]!)
      if (n) collide(game, a, b, n.x, n.z, n.depth)
    }
  }
  if (game.draft) shoo(game, a)
  if (loose) {
    // A person can walk off. Everyone else has to be thrown.
    const careful = a.kind !== 'player' || !!(a as Actor).bot
    const thrown = a.launch && (a.vy !== 0 || a.stun > 0 || a.vx * a.vx + a.vz * a.vz > 64)
    confine(game, a, map, careful && a.dash <= 0 && !thrown)
    if (pageOver(pages, a.x, a.z) < 0) return
  } else if (Math.abs(a.x) >= 7 || Math.abs(a.z) >= 7) confine(game, a, map)
  // The rest of the floor has gone. Hold riders at the rim of the deck.
  if (riding && !onDeck(a)) {
    const d = Math.hypot(a.x, a.z)
    const nx = a.x / d,
      nz = a.z / d
    a.x = nx * DECK * 0.999
    a.z = nz * DECK * 0.999
    const out = a.vx * nx + a.vz * nz
    if (out > 0) {
      a.vx -= nx * out
      a.vz -= nz * out
    }
  }
  const floor = sub.uneven ? groundFromGrid(sub, a.x, a.z) : 0
  if (a.y < floor) {
    a.y = floor
    a.vy = 0
  }
}

// For ordinary fighters, two-metre buckets cover every neighbouring pair.
// A guardian's wider stance needs the full pair pass. Swarms aren't solid.
// Insert as we go so each pair is resolved at most once.
const sepBuckets: Combatant[][] = Array.from({ length: GRID_CELLS }, () => [])
const fixed = (a: Combatant & Partial<Prop>) => a.prop !== undefined || isFree(a.kind)
// How much of an overlap `a` takes. A boss's prop stands its ground.
function yields(a: Combatant & Partial<Prop>, b: Combatant & Partial<Prop>) {
  const pa = fixed(a),
    pb = fixed(b)
  return pa === pb ? b.scale / (a.scale + b.scale) : pb ? 1 : 0
}
const sepUsed: number[] = []
// On a page stood on its edge z is up. Whoever lands on somebody slides off to one
// side, or the push would send the one below through the ledge they stand on.
function separate(bodies: readonly Combatant[], edge: boolean) {
  const len = bodies.length
  if (len < 2) return
  if (len <= 6 || bodies.some((a) => radius(a) > 1)) {
    for (let i = 1; i < len; i++) {
      const b = bodies[i]
      if (b.hp <= 0 || b.dash > 0) continue
      const rb = radius(b)
      for (let j = 0; j < i; j++) {
        const a = bodies[j]
        if (a.hp <= 0 || a.dash > 0 || Math.abs(a.y - b.y) > 1.6) continue
        const ex = a.x - b.x,
          ez = a.z - b.z,
          r = radius(a) + rb
        const d2 = ex * ex + ez * ez
        if (d2 >= r * r || (fixed(a) && fixed(b))) continue
        const d = Math.sqrt(d2)
        const gap = r - d
        const nx = edge ? (ex < 0 ? -1 : 1) : d > 0 ? ex / d : 1,
          nz = edge || !d ? 0 : ez / d
        const share = yields(a, b)
        a.x += nx * gap * share
        a.z += nz * gap * share
        b.x -= nx * gap * (1 - share)
        b.z -= nz * gap * (1 - share)
      }
    }
    return
  }
  for (let i = 0; i < len; i++) {
    const b = bodies[i]
    if (b.hp <= 0 || b.dash > 0) continue
    const rawX = Math.floor(b.x * 0.5) + GRID_HALF
    const rawZ = Math.floor(b.z * 0.5) + GRID_HALF
    const gx = rawX < 1 ? 1 : rawX > GRID_SIZE - 2 ? GRID_SIZE - 2 : rawX
    const gz = rawZ < 1 ? 1 : rawZ > GRID_SIZE - 2 ? GRID_SIZE - 2 : rawZ
    const rb = radius(b)
    const base = gx * GRID_SIZE + gz
    for (let dx = -GRID_SIZE; dx <= GRID_SIZE; dx += GRID_SIZE) {
      const row = base + dx
      for (let dz = -1; dz <= 1; dz++) {
        const group = sepBuckets[row + dz]
        const glen = group.length
        if (!glen) continue
        for (let j = 0; j < glen; j++) {
          const a = group[j]
          if (Math.abs(a.y - b.y) > 1.6) continue
          const ex = a.x - b.x,
            ez = a.z - b.z,
            r = radius(a) + rb
          const d2 = ex * ex + ez * ez
          if (d2 >= r * r || (fixed(a) && fixed(b))) continue
          const d = Math.sqrt(d2)
          const gap = r - d
          const nx = edge ? (ex < 0 ? -1 : 1) : d > 0 ? ex / d : 1,
            nz = edge || !d ? 0 : ez / d
          const share = yields(a, b)
          a.x += nx * gap * share
          a.z += nz * gap * share
          b.x -= nx * gap * (1 - share)
          b.z -= nz * gap * (1 - share)
        }
      }
    }
    const bucket = sepBuckets[base]
    if (!bucket.length) sepUsed.push(base)
    bucket.push(b)
  }
  for (let i = 0; i < sepUsed.length; i++) sepBuckets[sepUsed[i]].length = 0
  sepUsed.length = 0
}

export function movement(game: Game, dt: number) {
  const world = ecs(game)
  const map = layout(game)
  const sub = syncSubsidence(game, map)
  separate(world.solid, upright(game))
  // Props are rooted, except the ones that roll. Pulls and shoves never carry the rest off.
  const props = world.props
  for (let i = 0; i < props.length; i++) if (!isRolling(props[i].kind)) props[i].vx = props[i].vz = 0
  const bodies = world.bodies
  const tilt = slope(game)
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]
    if (a.hp > 0 && !isFree(a.kind)) physics(game, a, dt, map, sub, tilt)
  }
}

// A splotch, or a fall being steered. Getting up is left to the room.
function predictCrawl(game: Game, a: Actor, input: Input, seconds: number) {
  if ((game.phase !== 'playing' && game.phase !== 'break') || !canRevive(game, a)) return
  const n = Math.ceil(seconds * 60)
  for (let i = 0; i < n; i++) {
    crawl(game, a, input.mx, input.mz, seconds / n)
    if (game.shift) ride(game, a, seconds / n)
  }
}

// The client advances a private actor copy only. Launches can fracture
// scenery and deal damage on impact, so leave those to the room.
export function predictMotion(game: Game, a: Actor, input: Input, seconds: number, time: number) {
  if (game.hitStop) return
  if (a.hp <= 0 && canRevive(game, a)) return predictCrawl(game, a, input, seconds)
  if (a.hp <= 0 || a.launch || game.phase === 'over' || game.phase === 'intro') {
    if (game.shift) ride(game, a, seconds)
    return
  }
  if (game.phase === 'ascend' && !onDeck(a)) return
  const map = layout(game)
  const sub = syncSubsidence(game, map)
  const n = Math.ceil(seconds * 60)
  const tilt = slope(game)
  const poor = lean(game)
  for (let i = 0; i < n; i++) {
    const dt = seconds / n
    tickDash(a, dt)
    tickConditions(a, dt)
    tickCooldowns(a, dt, poor)
    time += dt
    movePlayer(
      game,
      time,
      a,
      input,
      dt,
      i === 0,
      game.phase !== 'draft' && game.phase !== 'ascend' && !!(a.attack || input.light || input.heavy),
      mods(game).dash,
    )
    physics(game, a, dt, map, sub, tilt)
    // The page underfoot moves too.
    if (game.shift) ride(game, a, dt)
  }
}

// The floor runs on under the client's own time, and takes everyone with it.
function ride(game: Game, a: Actor, dt: number) {
  const from = game.shift!
  const to = rolled(from, dt)
  if (to.t === from.t) return
  carry(game, from, to, a)
}
