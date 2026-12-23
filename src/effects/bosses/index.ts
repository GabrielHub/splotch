// Each boss gimmick's telegraphs and moments, drawn only from replicated
// state: the boss row, its props and the events it emits.
import type { PropRow } from '../../ecs/world'
import { GIMMICKS, type EventKind, type Game, type GameEvent, type Gimmick } from '../../model'
import type { Boss } from '../../systems/bosses/kit'
import type { EffectDraw } from '../draw'
import { gutterLook } from './gutter'
import { dollopLook } from './dollop'
import { hushLook } from './hush'
import { bellowsLook } from './bellows'
import { kingpinLook } from './kingpin'
import { hellboxLook } from './hellbox'
import { lampblackLook } from './lampblack'
import { makerLook } from './maker'
import { thicketLook } from './thicket'
import { monolithLook } from './monolith'
import { verdictLook } from './verdict'
import { piggyLook } from './piggy'
import { undertowLook } from './undertow'
import { FLOORS, floorOf } from '../../systems/tower'
import { tau } from '../draw'

export type BossLook<K extends Gimmick, E extends EventKind = never> = {
  // Every frame while the boss lives. `props` are its live props in spawn order.
  draw(fx: EffectDraw, g: Game, boss: Boss<K>, props: readonly PropRow[]): void
  // Seconds each of its events stays on screen.
  bursts: Record<E, number>
  // Each frame of one of those events. `f` runs from 0 to 1 over its life.
  burst(fx: EffectDraw, g: Game, e: GameEvent, f: number): void
}
type BossEvent =
  | 'rake'
  | 'bloom'
  | 'lash'
  | 'shed'
  | 'erupt'
  | 'stamp'
  | 'quench'
  | 'slam'
  | 'pin'
  | 'shift'
  | 'tint'
  | 'ring'
  | 'chord'
  | 'voice'
  | 'bowl'
  | 'strike'
  | 'weigh'
  | 'poise'
  | 'cleave'
  | 'doom'
  | 'snort'
  | 'sneeze'
  | 'jackpot'
  | 'clamp'
  | 'snap'
  | 'splat'
  | 'spit'
  | 'gulp'
  | 'lunge'
  | 'flare'
  | 'fury'
  | 'pop'
  | 'spines'
  | 'thud'

const LOOKS = {
  monolith: monolithLook,
  thicket: thicketLook,
  undertow: undertowLook,
  hellbox: hellboxLook,
  maker: makerLook,
  hush: hushLook,
  kingpin: kingpinLook,
  piggy: piggyLook,
  gutter: gutterLook,
  bellows: bellowsLook,
  verdict: verdictLook,
  dollop: dollopLook,
  lampblack: lampblackLook,
} satisfies {
  [K in Gimmick]: BossLook<K>
}
export const BOSS_LIFESPAN: Record<BossEvent, number> = {
  ...monolithLook.bursts,
  ...thicketLook.bursts,
  ...undertowLook.bursts,
  ...hellboxLook.bursts,
  ...makerLook.bursts,
  ...hushLook.bursts,
  ...kingpinLook.bursts,
  ...piggyLook.bursts,
  ...gutterLook.bursts,
  ...bellowsLook.bursts,
  ...verdictLook.bursts,
  ...dollopLook.bursts,
  ...lampblackLook.bursts,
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

// As each keeper falls, the shadow of a hand passes over the court and is
// gone. Nobody mentions it, and nothing is there until the last floor.
const shade = { x: 0, z: 0, r: 1, spell: 'ink' as const, turn: 0 }
const fell = { wave: 0, at: 0 }
function omen(fx: EffectDraw, g: Game) {
  if (floorOf(g.wave) >= FLOORS) return
  if (fell.wave !== g.wave) Object.assign(fell, { wave: g.wave, at: fx.clock })
  const f = (fx.clock - fell.at) / 3.4
  if (f < 0 || f >= 1) return
  const x = -17 + 34 * f,
    z = 2.5 - 5 * f
  const spot = (dx: number, dz: number, r: number) => {
    shade.x = x + dx
    shade.z = z + dz
    shade.r = r
    if (Math.hypot(shade.x, shade.z) < 15) fx.magic.mark('wave', shade, 1, '#0d0814', 0.8)
  }
  spot(0, 0, 2.3)
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++) spot(1.9 + j * 0.85, (i - 1.5) * (1.05 + j * 0.16), 0.62 - j * 0.09)
  for (let j = 0; j < 3; j++) spot(0.4 + j * 0.6, 2 + j * 0.55, 0.62 - j * 0.09)
}

const props: PropRow[] = []
export function drawBosses(fx: EffectDraw, g: Game) {
  if (g.phase === 'draft') omen(fx, g)
  else fell.wave = 0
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
