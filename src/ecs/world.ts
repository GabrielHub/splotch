import type {
  GameEvent,
  Actor,
  Biter,
  Body,
  Brood,
  Casting,
  Combatant,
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

  private readonly bodyMask = this.maskOf('body')
  private readonly fighterMask = this.maskOf(...fighter)
  private readonly broodMask = this.maskOf('brood')
  private readonly fieldMask = this.maskOf('field')
  private readonly humanMask = this.maskOf(...fighter, 'team', 'human')
  private readonly rivalMask = this.maskOf(...fighter, 'team', 'rival')
  private readonly monsterMask = this.maskOf(...fighter, 'monster')
  private readonly dummyMask = this.maskOf(...fighter, 'dummy')
  private readonly rushingMask = this.maskOf(...biter, 'rush')
  private readonly seekingMask = this.maskOf(...biter, 'seeking')
  private readonly shotMask = this.maskOf('position', 'elevation', 'velocity', 'lifetime', 'shot')
  private readonly markMask = this.maskOf('position', 'facing', 'lifetime', 'mark')
  private readonly fieldSpawnMask = this.maskOf('position', 'lifetime', 'field')

  spawnFighter(a: Actor) {
    const mask =
      a.kind === 'player'
        ? a.bot
          ? this.rivalMask
          : this.humanMask
        : a.bot
          ? this.monsterMask
          : this.dummyMask
    this.spawnByMask(a, mask)
    if (a.brood) this.add(a, 'brood', { brood: a.brood })
    return a
  }
  spawnBiter(a: Roach) {
    this.spawnByMask(a, a.rush !== undefined ? this.rushingMask : this.seekingMask)
    return a
  }
  spawnShot(p: Projectile) {
    this.spawnByMask(p, this.shotMask)
  }
  spawnMark(h: Hazard) {
    this.spawnByMask(h, this.markMask)
  }
  spawnField(f: Field) {
    this.spawnByMask(f, this.fieldSpawnMask)
  }
  fighter(id: string) {
    return this.getByMask<Actor>(id, this.fighterMask)
  }
  body(id: string) {
    return this.getByMask<Combatant>(id, this.bodyMask)
  }
  brood(id: string) {
    return this.getByMask<Actor & Brood>(id, this.broodMask)
  }
  field(id: string | number) {
    return this.getByMask<Field>(id, this.fieldMask)
  }
  clearSpells(keepHealing = false) {
    for (const e of this.timed) if (!keepHealing || this.field(e.id)?.kind !== 'heal') this.destroy(e)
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
