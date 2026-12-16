import { broken, type Actor, type Input, type Combatant, type Block, type Game } from '../model.ts'
import { fracture, hurt } from '../combat.ts'
import { confine, contact, ground, radius, nearby } from '../collision.ts'
import { active } from '../terrain.ts'
import { ecs } from '../ecs/world.ts'
import { tickDash, tickConditions, tickCooldowns } from './status.ts'

export function look(a: Combatant, dx: number, dz: number) {
  const d = Math.hypot(dx, dz)
  if (d > 0.001) {
    a.dx = dx / d
    a.dz = dz / d
  }
}
export function launched(a: Combatant) {
  return !!a.launch && (Math.abs(a.vy) > 0.01 || a.stun > 0)
}
export function walk(a: Combatant, mx: number, mz: number, speed: number, dt: number) {
  if (a.dash > 0) return
  // Airborne knockback is ballistic. Opposing the hit with the stick must
  // not let a fighter steer out of a wall slam before touching down.
  if (launched(a)) {
    const air = Math.exp(-1.65 * dt)
    a.vx *= air
    a.vz *= air
    return
  }
  if (a.stun > 0 || a.root > 0) speed = 0
  if (a.slow > 0) speed *= 0.6
  speed *= 1 + Math.min(0, a.y) * 0.25
  const factor = speed / Math.max(1, Math.hypot(mx, mz))
  const braking = a.vx * mx + a.vz * mz <= 0
  const drag = a.launch ? 7 : a.stun > 0 ? 4 : braking ? 22 : 16
  const gain = 1 - Math.exp(-drag * dt)
  a.vx += (mx * factor - a.vx) * gain
  a.vz += (mz * factor - a.vz) * gain
}

const SPEED = { mage: 6.8, ranger: 7.7, warrior: 7.4 }
export function movePlayer(
  time: number,
  a: Actor,
  input: Input,
  dt: number,
  first: boolean,
  attacking: boolean,
) {
  const { mx, mz } = input
  if (first && input.dash) a.dashRequest = { until: time + 0.15, mx, mz }
  if (a.dashRequest && time > a.dashRequest.until) a.dashRequest = undefined
  if (a.dashRequest && !a.dashCd && !a.stun && !a.root && !launched(a)) {
    const { mx, mz } = a.dashRequest
    a.dashRequest = undefined
    const d = Math.hypot(mx, mz)
    const dx = d > 0.1 ? mx / d : a.dx,
      dz = d > 0.1 ? mz / d : a.dz
    a.dash = 0.145
    a.launch = undefined
    a.dashCd = 1.4
    a.invuln = Math.max(0.2, a.invuln)
    const speed = a.role === 'warrior' ? 22 : 20
    a.vx = dx * speed
    a.vz = dz * speed
    return { dx, dz }
  }
  const mobility = a.role === 'warrior' ? 0.92 : 0.82
  walk(a, mx, mz, SPEED[a.role] * (attacking ? mobility : 1), dt)
}

function collide(game: Game, a: Combatant, block: Block, nx: number, nz: number, depth: number) {
  const impulse = -(a.vx * nx + a.vz * nz)
  if (a.launch && a.dash <= 0 && impulse > 7.6) {
    const { owner, spell } = a.launch
    fracture(game, block, owner, spell, impulse * 3, -nx, -nz)
    hurt(game, owner, a, (impulse - 7) * 1.3, spell, -nx, -nz)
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
function physics(game: Game, a: Combatant, dt: number) {
  const r = radius(a)
  if (a.launch && game.time >= a.launch.until) a.launch = undefined
  a.x += a.vx * dt
  a.z += a.vz * dt
  a.vy -= 26 * dt
  a.y += a.vy * dt
  for (const b of nearby(game, a)) {
    if (!active(game, b) || broken(game, b) || a.y >= b.h) continue
    const n = contact(a, r, b)
    if (n) collide(game, a, b, n.x, n.z, n.depth)
  }
  confine(game, a)
  const floor = ground(game, a)
  if (a.y < floor) {
    a.y = floor
    a.vy = 0
  }
}

// The largest body (Monolith) is under a metre in radius. Two-metre
// buckets ensure each possible contact is in this cell or one neighbor.
// Insert as we go so each pair is resolved at most once.
const grids = new WeakMap<Game, Map<number, Combatant[]>>()
function separate(game: Game, bodies: readonly Combatant[]) {
  let grid = grids.get(game)
  if (!grid) grids.set(game, (grid = new Map()))
  for (const cell of grid.values()) cell.length = 0
  for (const b of bodies) {
    if (b.hp <= 0 || b.dash > 0) continue
    const key = Math.floor(b.x / 2) * 64 + Math.floor(b.z / 2)
    for (let x = -64; x <= 64; x += 64)
      for (let z = -1; z <= 1; z++) {
        const group = grid.get(key + x + z)
        if (!group) continue
        for (const a of group) {
          if (Math.abs(a.y - b.y) > 1.6) continue
          const dx = a.x - b.x,
            dz = a.z - b.z,
            r = radius(a) + radius(b)
          const d2 = dx * dx + dz * dz
          if (d2 >= r * r) continue
          const d = Math.sqrt(d2)
          const gap = r - d
          const nx = d > 0 ? (a.x - b.x) / d : 1,
            nz = d > 0 ? (a.z - b.z) / d : 0
          const share = b.scale / (a.scale + b.scale)
          a.x += nx * gap * share
          a.z += nz * gap * share
          b.x -= nx * gap * (1 - share)
          b.z -= nz * gap * (1 - share)
        }
      }
    let cell = grid.get(key)
    if (!cell) grid.set(key, (cell = []))
    cell.push(b)
  }
}

export function movement(game: Game, dt: number) {
  const bodies = ecs(game).bodies
  separate(game, ecs(game).solid)
  for (const a of bodies) if (a.hp > 0) physics(game, a, dt)
}

// The client advances a private actor copy only. Launches can fracture
// scenery and deal damage on impact, so leave those to the room.
export function predictMotion(game: Game, a: Actor, input: Input, seconds: number, time: number) {
  if (a.hp <= 0 || a.launch || game.phase === 'over') return
  const n = Math.ceil(seconds * 60)
  for (let i = 0; i < n; i++) {
    const dt = seconds / n
    tickDash(a, dt)
    tickConditions(a, dt)
    tickCooldowns(a, dt)
    time += dt
    movePlayer(time, a, input, dt, i === 0, !!(a.attack || input.light || input.heavy))
    physics(game, a, dt)
  }
}
