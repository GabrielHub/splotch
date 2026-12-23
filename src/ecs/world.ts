import {
  GIMMICKS,
  type GameEvent,
  type Actor,
  type Biter,
  type Body,
  type Brood,
  type Casting,
  type Combatant,
  type Conditions,
  type Facing,
  type Field,
  type Fighter,
  type Game,
  type Gimmick,
  type Gimmicks,
  type Hazard,
  type Health,
  type Point,
  type Projectile,
  type Prop,
  type Roach,
  type Score,
  type Velocity,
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
  prop: Prop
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
  gimmick: Partial<Gimmicks>
}

const body = ['position', 'elevation', 'velocity', 'facing', 'health', 'body', 'conditions'] as const
const fighter = [...body, 'solid', 'fighter', 'casting', 'score'] as const
const biter = [...body, 'biter'] as const
// A prop carries a fighter's identity so it travels and renders like one,
// but no loadout, score or control tag, so no fighter system selects it.
const prop = [...body, 'solid', 'fighter', 'prop'] as const

// Tags carry no data. Give their intersections the identity type.
type Schema = { [K in keyof Components]: Components[K] extends true ? object : Components[K] }
export type PropRow = Actor & Prop
export class CombatWorld extends Registry<Schema> {
  readonly splats = new Map<string, GameEvent>()
  readonly affected = this.query('health', 'conditions')
  readonly bodies = this.query(...body)
  readonly solid = this.query(...body, 'solid')
  // Everything on the actor wire in spawn order: fighters and props.
  readonly roster = this.query(...body, 'fighter')
  readonly actors = this.query(...fighter)
  readonly team = this.query(...fighter, 'team')
  readonly humans = this.query(...fighter, 'human')
  readonly rivals = this.query(...fighter, 'rival')
  readonly monsters = this.query(...fighter, 'monster')
  readonly dummies = this.query(...fighter, 'dummy')
  readonly spawners = this.query(...fighter, 'brood')
  readonly props = this.query(...prop) as readonly PropRow[]
  // Every boss with a gimmick shares one component, whichever fields it holds.
  // A mask has 32 bits, so one for each kind would run out.
  readonly keepers = this.query(...fighter, 'gimmick')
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
  private readonly propMask = this.maskOf(...prop)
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
    if (GIMMICKS.some((k) => a[k])) this.add(a, 'gimmick', {})
    return a
  }
  // The fighters carrying one boss's gimmick.
  gimmick<K extends Gimmick>(kind: K) {
    const list = this.keepers.length ? this.keepers.filter((a) => a[kind]) : this.keepers
    return list as readonly Actor[] as readonly (Actor & Pick<Gimmicks, K>)[]
  }
  // Spawn a boss's prop through spawnProp in src/systems/bosses/index.ts.
  spawnProp(a: PropRow) {
    this.spawnByMask(a, this.propMask)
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
  prop(id: string) {
    return this.getByMask<PropRow>(id, this.propMask)
  }
  field(id: string | number) {
    return this.getByMask<Field>(id, this.fieldMask)
  }
  clearSpells(keep?: (field: Field) => boolean) {
    for (const e of this.timed) {
      const field = keep && this.field(e.id)
      if (!field || !keep(field)) this.destroy(e)
    }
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
    if (a.prop) w.spawnProp(a as PropRow)
    else w.spawnFighter(a)
  }
  while (next < game.swarm.length) w.spawnBiter(game.swarm[next++])
  for (const p of game.projectiles) w.spawnShot(p)
  for (const h of game.hazards) w.spawnMark(h)
  for (const f of game.fields) w.spawnField(f)
  Object.assign(game, {
    actors: w.roster,
    swarm: w.swarm,
    projectiles: w.shots,
    hazards: w.marks,
    fields: w.fields,
  })
  worlds.set(game, w)
  return w
}
