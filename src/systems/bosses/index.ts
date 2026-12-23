// The seam between the shared systems and each boss gimmick. A boss with a
// gimmick is an entry in src/enemies.ts, a field list in GIMMICK_FIELDS
// (src/model.ts) and a module here, all named after its kind.
import { ecs } from '../../ecs/world.ts'
import { emit } from '../../combat.ts'
import { gutter } from './gutter.ts'
import { monolith } from './monolith.ts'
import { bellows } from './bellows.ts'
import { dollop, melts } from './dollop.ts'
import { kingpin } from './kingpin.ts'
import { hellbox } from './hellbox.ts'
import { hush } from './hush.ts'
import { piggy } from './piggy.ts'
import { lampblack } from './lampblack.ts'
import { maker } from './maker.ts'
import { verdict } from './verdict.ts'
import { undertow } from './undertow.ts'
import { GIMMICKS, type Actor, type Combatant, type Game, type Gimmick } from '../../model.ts'
import type { Boss, BossModule, BotPlan, Hit } from './kit.ts'
import { thicket } from './thicket.ts'
export type { Boss, BossModule, BotPlan, Hit, PropKind } from './kit.ts'
export { asked, attach, paced, propSpots, propsOf, spawnProp } from './kit.ts'

// Built on first use: a boss module imports combat, which imports this seam,
// so whichever of them loads first must not find the others half made.
let MODULES: { [K in Gimmick]: BossModule<K> } | undefined
type Any = BossModule<Gimmick>
const mod = (kind: string) =>
  (MODULES ??= {
    monolith,
    thicket,
    undertow,
    hellbox,
    maker,
    hush,
    kingpin,
    piggy,
    gutter,
    bellows,
    dollop,
    verdict,
    lampblack,
  })[kind as Gimmick] as Any | undefined

// The wave spawner calls this for every new monster.
export function equipBoss(game: Game, a: Actor) {
  mod(a.kind)?.equip(game, a)
}

// Props leave with their boss. Run at the end of every tick, so a boss
// felled by the blow that clears the run takes its props with it. The
// caller flushes.
export function orphans(game: Game) {
  const world = ecs(game)
  const props = world.props
  for (let i = 0; i < props.length; i++) {
    const owner = world.fighter(props[i].prop.owner)
    if (!owner || owner.hp <= 0) world.destroy(props[i])
  }
  melts(game)
}

// Each gimmick advances.
export function bosses(game: Game, dt: number) {
  const world = ecs(game)
  for (const kind of GIMMICKS) {
    const list = world.gimmick(kind)
    if (!list.length) continue
    const m = mod(kind)!
    for (let i = 0; i < list.length; i++) {
      const boss = list[i] as Boss<Gimmick>
      if (boss.hp <= 0) continue
      // Healing never resets the phase. Each attack commits its pattern at windup.
      if (!boss[kind].fury && boss.hp * 2 <= boss.maxHp) {
        boss[kind].fury = 1
        emit(game, 'fury', boss.id, boss, 'ink', { y: boss.y, r: boss.scale })
      }
      m.tick(game, boss, dt)
    }
    world.flush()
  }
}

// Ordinary AI yields while this is true.
export function busy(a: Actor) {
  const m = mod(a.kind)
  return !!m?.busy && !!a[a.kind as Gimmick] && m.busy(a as Boss<Gimmick>)
}

// The boss a target answers to: itself, or the owner of a prop.
let owner: Boss<Gimmick> | undefined
function answering(game: Game, target: Combatant): Any | undefined {
  const prop = (target as Actor).prop
  const a = prop ? ecs(game).fighter(prop.owner) : (target as Actor)
  const m = a && mod(a.kind)
  if (!m || !a[a.kind as Gimmick]) return
  owner = a as Boss<Gimmick>
  return m
}

// Combat's ward calls this for Horde damage to any monster. Returns whether
// the target is sealed: no plating wear, no crack and no exposed bonus.
export function bossWard(game: Game, target: Combatant, hit: Hit) {
  const m = answering(game, target)
  if (!m) return false
  m.ward?.(game, owner!, target, hit)
  return !!m.sealed?.(owner!, target)
}

// Whether a plain hit may mark the target.
export function bossSealed(game: Game, target: Combatant) {
  const m = answering(game, target)
  return !!m?.sealed?.(owner!, target)
}

// A Horde team bot asks the live bosses before it plays.
export function botPlan(game: Game, a: Actor, target: Combatant | undefined): BotPlan | undefined {
  const world = ecs(game)
  for (const kind of GIMMICKS) {
    const m = mod(kind)!
    if (!m.bot) continue
    const list = world.gimmick(kind)
    for (let i = 0; i < list.length; i++) {
      if (list[i].hp <= 0) continue
      const plan = m.bot(game, list[i] as Boss<Gimmick>, a, target)
      if (plan) return plan
    }
  }
}
