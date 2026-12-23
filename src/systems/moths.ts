// Moths make for a flame and smother it, one lamp to a moth where they can.
// With every lamp dark they turn on the team.
import { distance, route } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { enemies, horde } from '../enemies.ts'
import type { Actor, Block, Combatant, Game } from '../model.ts'
import { layout } from '../terrain.ts'
import { lit, snuff } from './lamps.ts'
import { look, walk } from './motion.ts'

const claim = (b: Block) => 'lamp:' + b.id
function pick(game: Game, a: Actor) {
  let best: Block | undefined,
    cost = Infinity
  for (const b of layout(game).lamps) {
    if (!lit(game, b)) continue
    const taken = ecs(game).monsters.some((o) => o !== a && o.hp > 0 && o.lock === claim(b))
    const d = distance(a, b) + (taken ? 12 : 0) - (a.lock === claim(b) ? 2 : 0)
    if (d >= cost) continue
    cost = d
    best = b
  }
  return best
}

// Whether this moth spent the tick on a lamp. Its winding up is `heavy`, so
// that every screen can tell it from a bite.
export function flutter(game: Game, a: Actor, speed: number, dt: number) {
  const { flame } = enemies.moth
  const seconds = flame.seconds * horde[game.difficulty].windup
  if (a.windup > 0 && a.attack === 'light') return false
  const lamp = pick(game, a)
  if (!lamp) {
    if (a.windup > 0) {
      a.windup = a.charge = 0
      a.attack = null
    }
    return false
  }
  const d = distance(a, lamp)
  a.lock = claim(lamp)
  a.range = d
  if (a.windup > 0) {
    walk(game, a, 0, 0, 0, dt)
    look(a, lamp.x - a.x, lamp.z - a.z)
    a.windup = Math.max(0, a.windup - dt)
    a.charge = 1 - a.windup / seconds
    if (a.windup) return true
    snuff(game, lamp, a.id)
    a.attack = null
    a.charge = 0
    a.cooldown = enemies.moth.recovery
    return true
  }
  if (d > flame.reach) {
    const next = route(game, a, lamp as unknown as Combatant, layout(game))
    look(a, next.x - a.x, next.z - a.z)
    walk(game, a, a.dx, a.dz, speed, dt)
  } else {
    walk(game, a, 0, 0, 0, dt)
    look(a, lamp.x - a.x, lamp.z - a.z)
    if (a.cooldown <= 0) {
      a.windup = seconds
      a.attack = 'heavy'
      a.queue = []
    }
  }
  return true
}
