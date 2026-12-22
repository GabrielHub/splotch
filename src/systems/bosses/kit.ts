// What a boss module is, and the helpers every module may use. A module
// never edits the protocol, the world or another module.
import type { Reaction } from '../../alchemy.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { enemies, enemyHp, horde, type EnemyKind } from '../../enemies.ts'
import { crack, emit, hurt } from '../../combat.ts'
import { ground, hasContactMeta } from '../../collision.ts'
import { activeIn, layout } from '../../terrain.ts'
import {
  blank,
  type Actor,
  type Combatant,
  type Element,
  type Game,
  type Gimmick,
  type Gimmicks,
  type Point,
  type Spell,
} from '../../model.ts'
import { mods } from '../cards.ts'
import { rand } from '../rules.ts'
import { grade } from '../tower.ts'
import { actor } from '../match.ts'

export type Boss<K extends Gimmick> = Actor & Pick<Gimmicks, K>
export type PropKind = { [K in EnemyKind]: (typeof enemies)[K] extends { prop: true } ? K : never }[EnemyKind]

// One point of Horde damage on a boss or one of its props, before plating.
// `power` already carries affinity. A hook may lower or raise it in place.
// `direct` is false for ground, burn and other silent ticks.
export type Hit = {
  owner: string
  spell: Spell
  reaction: Reaction | undefined
  direct: boolean
  power: number
  dx: number
  dz: number
}

// What a Horde team bot does instead of its own choice. Every field is optional:
// target replaces whom it aims at, rune the single rune it loads, move where it
// walks (it still aims at the target), dash slips it along that way if it can,
// hold keeps it from starting an attack.
export type BotPlan = { target?: Combatant; rune?: Element; move?: Point; dash?: boolean; hold?: boolean }

export type BossModule<K extends Gimmick> = {
  // Once, as the wave spawner creates the boss. Call attach, and spawn any opening props.
  equip(game: Game, boss: Actor): void
  // Every tick for each live boss carrying the gimmick, after broods and before
  // ordinary enemy decisions. May change the boss, its props and the arena, emit
  // events and hurt players through combat's hurt. Remove props with
  // world.destroy only: the seam flushes after the pass.
  tick(game: Game, boss: Boss<K>, dt: number): void
  // True while the gimmick holds the boss's turn. Ordinary AI then skips it,
  // so tick must walk it (walk(game, boss, 0, 0, 0, dt) to stand still).
  busy?(boss: Boss<K>): boolean
  // Horde damage to the boss or one of its props, after affinity and before
  // plating. Change hit.power in place. May change state, crack (combat's crack) and emit.
  ward?(game: Game, boss: Boss<K>, target: Combatant, hit: Hit): void
  // While true the target takes no mark and its plating neither wears nor cracks.
  sealed?(boss: Boss<K>, target: Combatant): boolean
  // Each tick for each live Horde team bot while this boss lives. Return a
  // reused object, or undefined to let the bot play as usual. Pure: no rand.
  bot?(game: Game, boss: Boss<K>, a: Actor, target: Combatant | undefined): BotPlan | undefined
}

export function attach<K extends Gimmick>(game: Game, boss: Actor, kind: K) {
  ecs(game).add(boss, kind, { [kind]: blank(kind) } as never)
  return (boss as Boss<K>)[kind]
}

// Seconds scaled for the tier, so Easy gives longer telegraphs and windows.
export const paced = (game: Game, seconds: number) => seconds * horde[game.difficulty].windup
// A successful counter drops the next cast and opens the existing plating.
export function stagger(game: Game, boss: Actor, seconds: number, owner = boss.lastHit || boss.id) {
  boss.attack = null
  boss.queue = []
  boss.windup = boss.charge = 0
  crack(game, owner, boss, 'ink', 0, 0)
  boss.stun = paced(game, seconds)
  boss.exposed = boss.stun * mods(game).exposed
  boss.rearm = Math.max(boss.rearm ?? 0, boss.exposed)
}
// One heavy blow to a player from a boss's body, worth `base` on the first
// wave. A dash slips it. The short grace keeps one pass from landing twice.
export function batter(
  game: Game,
  boss: Actor,
  p: Actor,
  base: number,
  spell: Spell,
  dx: number,
  dz: number,
  push = 0,
) {
  if (p.hp <= 0 || p.dash > 0 || p.invuln > 0) return false
  const d = Math.hypot(dx, dz) || 1
  const power = base * (1 + 0.035 * (grade(game.wave) - 1)) * horde[game.difficulty].damage
  hurt(game, boss.id, p, power, spell, dx / d, dz / d)
  p.invuln = Math.max(p.invuln, 0.55)
  if (push) {
    p.vx = (dx / d) * push
    p.vz = (dz / d) * push
  }
  return true
}
// A body in the air or under the floor. Renewed each tick, so it lapses by itself.
export const spare = (a: Combatant) => {
  a.invuln = 0.1
}

// Seconds until a gimmick puts its question. Easy asks as soon as Normal and
// Hard sooner, so a forgiving tier slows only the danger, never the question.
export const asked = (game: Game, seconds: number) =>
  seconds * Math.min(horde[game.difficulty].windup, horde.normal.windup)

// A prop joins the world beside its boss and leaves with it. Default health
// follows the wave and tier like an ordinary monster.
export function spawnProp(game: Game, boss: Actor, kind: PropKind, p: Point, hp?: number): PropRow {
  const species = enemies[kind]
  const health = hp ?? enemyHp(kind, game.wave, ecs(game).team.length) * horde[game.difficulty].hp
  const a = actor(
    { id: 'mob-' + ++game.seq, name: species.name, role: species.role, bot: true, skin: 0 },
    p,
    kind,
    Math.max(1, Math.round(health)),
  ) as PropRow
  a.y = ground(game, p)
  a.prop = { owner: boss.id, fill: 0 }
  ecs(game).spawnProp(a)
  emit(game, 'spawn', a.id, p, 'ink', { target: a.id, r: a.scale })
  return a
}

// The live props of a boss in spawn order. The result is reused.
const owned: PropRow[] = []
export function propsOf(game: Game, boss: Actor) {
  owned.length = 0
  const props = ecs(game).props
  for (let i = 0; i < props.length; i++) {
    const p = props[i]
    if (p.prop.owner === boss.id && p.hp > 0) owned.push(p)
  }
  return owned
}

// Up to `count` seeded floor points between `near` and `far` from the
// centre, `clear` from cover, walls, lifts and standing bodies, spread as
// far apart as the floor allows. Draws from the match generator.
export function propSpots(game: Game, count: number, near = 4, far = 11.5, clear = 1.2): Point[] {
  const { floors, structMeta, blocks } = layout(game)
  const solid = ecs(game).solid
  const open: Point[] = []
  for (let i = 0; i < floors.length; i++) {
    const f = floors[i]
    const r = Math.hypot(f.x, f.z)
    if (f.gate !== undefined || r < near || r > far) continue
    let blocked = false
    for (let j = 0; j < structMeta.length && !blocked; j++) {
      const b = structMeta[j].block
      if ((game.damage[b.id] ?? 0) >= b.hp || (b.gate !== undefined && !activeIn(game, blocks, b))) continue
      blocked = hasContactMeta(f, clear, structMeta[j])
    }
    for (let j = 0; j < solid.length && !blocked; j++) {
      const a = solid[j]
      blocked = a.hp > 0 && Math.hypot(a.x - f.x, a.z - f.z) < clear + 0.53 * a.scale
    }
    if (!blocked) open.push({ x: f.x, z: f.z })
  }
  const out: Point[] = []
  while (out.length < count && open.length) {
    let best = 0,
      score = -Infinity
    for (let i = 0; i < open.length; i++) {
      let gap = 30
      for (const p of out) gap = Math.min(gap, Math.hypot(p.x - open[i].x, p.z - open[i].z))
      const s = gap + rand(game) * 2
      if (s > score) {
        score = s
        best = i
      }
    }
    out.push(open.splice(best, 1)[0])
  }
  return out
}
