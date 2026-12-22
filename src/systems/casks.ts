import { distance, radius } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { broken, type Combatant, type Game, type Hazard } from '../model.ts'
import { layout } from '../terrain.ts'
import { roll, type Roll } from './rolling.ts'

// A blow sends a Skittle Alley cask rolling instead of breaking it. It banks
// off bumpers and the rim and bursts on the first body it was sent at. It
// belongs to whoever hit it, so a brute can bowl one at the team.
//
// On the move it is a hazard, which already carries an owner, an element and
// a heading to every client. It gives up its place on the court as it goes.
export const CASK = { life: 2.4, fast: 13, slow: 5, scale: 1.1, power: 34, r: 2.3, least: 4 }
const LANE: Roll = { drag: 0, brake: 0, top: 20, bounce: 1, smash: 0, gentle: 99 }

// Its pace follows from how long it has left, so nothing else has to travel.
export const pace = (h: Pick<Hazard, 'life' | 'duration'>) =>
  CASK.slow + (CASK.fast - CASK.slow) * Math.min(1, h.life / h.duration)

const body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, scale: CASK.scale } as Combatant
// Move one for a tick. Returns true once it has run into something, or run out.
export function tumble(
  game: Game,
  h: Hazard,
  dt: number,
  foe: (a: Combatant) => boolean,
  bump: (cask: number) => void,
) {
  const speed = pace(h)
  h.life = Math.max(0, h.life - dt)
  Object.assign(body, { x: h.x, y: 0, z: h.z, vx: h.dx * speed, vy: 0, vz: h.dz * speed })
  roll(game, body, dt, LANE)
  h.x = body.x
  h.z = body.z
  const v = Math.hypot(body.vx, body.vz)
  if (v > 1e-3) {
    h.dx = body.vx / v
    h.dz = body.vz / v
  }
  const size = radius(body)
  for (const b of layout(game).vessels)
    if (!broken(game, b) && distance(b, h) < size + b.w * 0.5 + 0.12) {
      bump(b.id)
      return true
    }
  for (const a of ecs(game).bodies)
    if (a.hp > 0 && a.y < 1.4 && foe(a) && distance(a, h) < size + radius(a)) return true
  return h.life === 0
}
