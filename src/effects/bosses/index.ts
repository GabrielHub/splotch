// Each boss gimmick's telegraphs and moments, drawn only from replicated
// state: the boss row, its props and the events it emits.
import type { PropRow } from '../../ecs/world'
import { GIMMICKS, type EventKind, type Game, type GameEvent, type Gimmick } from '../../model'
import type { Boss } from '../../systems/bosses/kit'
import type { EffectDraw } from '../draw'
import { dynamoLook } from './dynamo'
import { kilnLook } from './kiln'
import { thicketLook } from './thicket'
import { monolithLook } from './monolith'
import { overprintLook } from './overprint'
import { tau } from '../draw'

export type BossLook<K extends Gimmick, E extends EventKind = never> = {
  // Every frame while the boss lives. `props` are its live props in spawn order.
  draw(fx: EffectDraw, g: Game, boss: Boss<K>, props: readonly PropRow[]): void
  // Seconds each of its events stays on screen.
  bursts: Record<E, number>
  // Each frame of one of those events. `f` runs from 0 to 1 over its life.
  burst(fx: EffectDraw, g: Game, e: GameEvent, f: number): void
}
type BossEvent = 'quench' | 'firing' | 'zap' | 'overload' | 'bloom' | 'rake' | 'iris' | 'vent' | 'fury'

const LOOKS = {
  kiln: kilnLook,
  dynamo: dynamoLook,
  thicket: thicketLook,
  monolith: monolithLook,
  overprint: overprintLook,
} satisfies {
  [K in Gimmick]: BossLook<K>
}
export const BOSS_LIFESPAN: Record<BossEvent, number> = {
  ...kilnLook.bursts,
  ...dynamoLook.bursts,
  ...thicketLook.bursts,
  ...overprintLook.bursts,
  ...monolithLook.bursts,
  fury: 0.92,
}
const byEvent = new Map<EventKind, BossLook<Gimmick, BossEvent>['burst']>()
byEvent.set('fury', (fx, _g, e, f) => {
  // Broken red rays fan upward behind the silhouette. No danger mark on the ground.
  const c = '#ff3e27'
  const radius = e.r * (0.75 + f * 0.4)
  for (let i = 0; i < 14; i++) {
    const angle = (tau * i) / 14
    const x = Math.cos(angle) * radius,
      z = Math.sin(angle) * radius
    fx.line(e.x + x, e.y + f * 2, e.z + z, x * 0.38, (1 - f) * (i % 2 ? 4 : 2), z * 0.38, 0.12 * (1 - f), c)
  }
  fx.light(e.x, e.y + 2, e.z, c, 28 * (1 - f))
})
for (const look of Object.values(LOOKS))
  for (const kind in look.bursts) byEvent.set(kind as EventKind, look.burst)

const props: PropRow[] = []
export function drawBosses(fx: EffectDraw, g: Game) {
  for (let i = 0; i < g.actors.length; i++) {
    const boss = g.actors[i]
    if (boss.hp <= 0) continue
    for (const kind of GIMMICKS) {
      if (!boss[kind]) continue
      props.length = 0
      for (let j = 0; j < g.actors.length; j++) {
        const p = g.actors[j]
        if (p.prop?.owner === boss.id && p.hp > 0) props.push(p as PropRow)
      }
      ;(LOOKS[kind] as BossLook<Gimmick, never>).draw(fx, g, boss as Boss<Gimmick>, props)
    }
  }
}

// Whether a boss look drew this event.
export function drawBossBurst(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const draw = byEvent.get(e.kind)
  if (!draw) return false
  draw(fx, g, e, f)
  return true
}
