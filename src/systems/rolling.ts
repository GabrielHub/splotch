// Bodies that roll and knock into each other. Bosses and scenery share this:
// it owns momentum, bounces off cover and the rim, and says how hard two
// bodies met. What a knock means belongs to the caller. It runs only on the
// authority, so every client in a room sees the same roll.
import { confine, contactMeta, ground, nearbyIn, radius } from '../collision.ts'
import { fracture } from '../combat.ts'
import { broken, type Combatant, type Game } from '../model.ts'
import { activeIn, layout } from '../terrain.ts'

export type Roll = {
  // Share of speed lost each second, then a steady brake in m/s².
  drag: number
  brake: number
  // Fastest it can go, and the speed a wall gives back.
  top: number
  bounce: number
  // Damage to cover for each m/s of a square hit above `gentle`.
  smash: number
  gentle: number
  // A round cushion this far out, for bodies that must not leave the court
  // once its walls are down.
  pen?: number
}
const GRAVITY = 26

function rebound(a: Combatant, nx: number, nz: number, bounce: number) {
  const into = -(a.vx * nx + a.vz * nz)
  if (into <= 0) return 0
  a.vx += nx * into * (1 + bounce)
  a.vz += nz * into * (1 + bounce)
  return into
}

// Move one body for a tick. Returns the hardest bounce it took, in m/s.
export function roll(game: Game, a: Combatant, dt: number, r: Roll, owner = '') {
  let speed = Math.hypot(a.vx, a.vz)
  if (speed > 0) {
    const next = Math.max(0, Math.min(r.top, speed) * Math.exp(-r.drag * dt) - r.brake * dt)
    a.vx *= next / speed
    a.vz *= next / speed
    speed = next
  }
  const map = layout(game)
  const size = radius(a)
  let knock = 0
  // Never cross more than half its own width between checks.
  const steps = Math.max(1, Math.ceil((speed * dt) / (size * 0.5)))
  const h = dt / steps
  for (let i = 0; i < steps; i++) {
    a.x += a.vx * h
    a.z += a.vz * h
    for (const b of nearbyIn(map, a.x, a.z)) {
      if (a.y >= b.h || broken(game, b)) continue
      if (b.gate !== undefined && !activeIn(game, map.blocks, b)) continue
      const n = contactMeta(a, size, map.metaById[b.id]!)
      if (!n) continue
      const into = -(a.vx * n.x + a.vz * n.z)
      if (b.kind === 'cover' && into > r.gentle)
        fracture(game, b, owner, 'ink', (into - r.gentle) * r.smash, -n.x, -n.z)
      // Cover that gives way takes some of the pace and lets the body through.
      if (broken(game, b)) {
        a.vx *= 0.8
        a.vz *= 0.8
        continue
      }
      a.x += n.x * n.depth
      a.z += n.z * n.depth
      knock = Math.max(knock, rebound(a, n.x, n.z, r.bounce))
    }
    // The rim puts a body back inside and stops it. Turn that into a cushion.
    const { x, z, vx, vz } = a
    confine(game, a, map)
    const ox = a.x - x,
      oz = a.z - z
    const out = Math.hypot(ox, oz)
    if (out > 1e-6) {
      a.vx = vx
      a.vz = vz
      knock = Math.max(knock, rebound(a, ox / out, oz / out, r.bounce))
    }
    const far = Math.hypot(a.x, a.z)
    if (r.pen && far > r.pen) {
      const nx = -a.x / far,
        nz = -a.z / far
      a.x += nx * (far - r.pen)
      a.z += nz * (far - r.pen)
      knock = Math.max(knock, rebound(a, nx, nz, r.bounce))
    }
  }
  a.vy -= GRAVITY * dt
  a.y += a.vy * dt
  const floor = ground(game, a)
  if (a.y < floor) {
    a.y = floor
    a.vy = 0
  }
  return knock
}

// Two bodies meet. They part, trade momentum by mass and lose what `bounce`
// doesn't return. Returns the closing speed, or 0 if they aren't closing.
export const meeting = { x: 0, z: 0 }
export function knock(a: Combatant, b: Combatant, ma: number, mb: number, bounce: number, fixed = false) {
  const dx = b.x - a.x,
    dz = b.z - a.z
  const reach = radius(a) + radius(b)
  const d2 = dx * dx + dz * dz
  if (d2 >= reach * reach || Math.abs(a.y - b.y) > reach) return 0
  const d = Math.sqrt(d2)
  const nx = d > 1e-6 ? dx / d : 1,
    nz = d > 1e-6 ? dz / d : 0
  meeting.x = nx
  meeting.z = nz
  // `fixed` b never gives ground, whatever its mass.
  const share = fixed ? 1 : mb / (ma + mb)
  const gap = reach - d
  a.x -= nx * gap * share
  a.z -= nz * gap * share
  b.x += nx * gap * (1 - share)
  b.z += nz * gap * (1 - share)
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
  if (closing <= 0) return 0
  const push = closing * (1 + bounce)
  a.vx -= nx * push * share
  a.vz -= nz * push * share
  b.vx += nx * push * (1 - share)
  b.vz += nz * push * (1 - share)
  return closing
}
