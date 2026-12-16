import type {
  GameEvent,
  Actor,
  Biter,
  Body,
  Brood,
  Casting,
  Conditions,
  Facing,
  Field,
  Fighter,
  Game,
  Hazard,
  Health,
  Point,
  Projectile,
  Roach,
  Score,
  Velocity,
} from '../model.ts'
import { Registry } from './registry.ts'

type Components = {
  position: Point
  elevation: { y: number }
  velocity: Velocity
  facing: Facing
  health: Health
  body: Body
  conditions: Conditions
  fighter: Fighter
  score: Score
  casting: Casting
  brood: Brood
  solid: true
  biter: Biter
  rush: { rush: number }
  seeking: true
  team: true
  human: true
  rival: true
  monster: true
  dummy: true
  lifetime: { life: number }
  shot: Omit<Projectile, keyof Point | keyof Velocity | 'life' | 'y'>
  mark: Omit<Hazard, keyof Point | keyof Facing | 'life'>
  field: Omit<Field, keyof Point | 'life'>
}

const body = ['position', 'elevation', 'velocity', 'facing', 'health', 'body', 'conditions'] as const
const fighter = [...body, 'solid', 'fighter', 'casting', 'score'] as const
const biter = [...body, 'biter'] as const

// Tags carry no data. Give their intersections the identity type.
type Schema = { [K in keyof Components]: Components[K] extends true ? object : Components[K] }
export class CombatWorld extends Registry<Schema> {
  readonly splats = new Map<string, GameEvent>()
  readonly affected = this.query('health', 'conditions')
  readonly bodies = this.query(...body)
  readonly solid = this.query(...body, 'solid')
  readonly actors = this.query(...fighter)
  readonly team = this.query(...fighter, 'team')
  readonly humans = this.query(...fighter, 'human')
  readonly rivals = this.query(...fighter, 'rival')
  readonly monsters = this.query(...fighter, 'monster')
  readonly dummies = this.query(...fighter, 'dummy')
  readonly spawners = this.query(...fighter, 'brood')
  readonly swarm = this.query(...biter)
  readonly rushing = this.query(...biter, 'rush')
  readonly hunters = this.query(...biter, 'seeking')
  readonly shots = this.query('position', 'elevation', 'velocity', 'lifetime', 'shot')
  readonly marks = this.query('position', 'facing', 'lifetime', 'mark')
  readonly fields = this.query('position', 'lifetime', 'field')
  readonly timed = this.query('lifetime')

  spawnFighter(a: Actor) {
    if (a.kind === 'player') this.spawn(a, ...fighter, 'team', a.bot ? 'rival' : 'human')
    else this.spawn(a, ...fighter, a.bot ? 'monster' : 'dummy')
    if (a.brood) this.add(a, 'brood', { brood: a.brood })
    return a
  }
  spawnBiter(a: Roach) {
    if (a.rush !== undefined) this.spawn(a as Roach & { rush: number }, ...biter, 'rush')
    else this.spawn(a, ...biter, 'seeking')
    return a
  }
  spawnShot(p: Projectile) {
    this.spawn(p, 'position', 'elevation', 'velocity', 'lifetime', 'shot')
  }
  spawnMark(h: Hazard) {
    this.spawn(h, 'position', 'facing', 'lifetime', 'mark')
  }
  spawnField(f: Field) {
    this.spawn(f, 'position', 'lifetime', 'field')
  }
  fighter(id: string) {
    return this.get(id, ...fighter)
  }
  clearSpells(keepHealing = false) {
    for (const e of this.timed) if (!keepHealing || this.get(e.id, 'field')?.kind !== 'heal') this.destroy(e)
    this.flush()
  }
}

const worlds = new WeakMap<Game, CombatWorld>()

// Match resources and the five live query views form the serializable
// snapshot. Reconstruct indexes only on first use of a clone or packet.
// Neither the registry nor any client-side caches cross the wire.
export function ecs(game: Game) {
  let w = worlds.get(game)
  if (w) return w
  w = new CombatWorld()
  // Reinforcements can arrive between ranks. Merge the two spawn-ordered
  // views using the shared mob sequence to preserve targeting and hit order.
  let next = 0
  for (const a of game.actors) {
    if (a.kind !== 'player' && next < game.swarm.length) {
      const sequence = Number(a.id.slice(4))
      while (next < game.swarm.length && Number(game.swarm[next].id.slice(4)) < sequence)
        w.spawnBiter(game.swarm[next++])
    }
    w.spawnFighter(a)
  }
  while (next < game.swarm.length) w.spawnBiter(game.swarm[next++])
  for (const p of game.projectiles) w.spawnShot(p)
  for (const h of game.hazards) w.spawnMark(h)
  for (const f of game.fields) w.spawnField(f)
  Object.assign(game, {
    actors: w.actors,
    swarm: w.swarm,
    projectiles: w.shots,
    hazards: w.marks,
    fields: w.fields,
  })
  worlds.set(game, w)
  return w
}
