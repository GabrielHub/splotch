import type { Strike } from '../combat.ts'
import { isBoss } from '../enemies.ts'
import { ecs } from '../ecs/world.ts'
import { comboOnly, MAX_MIX, type Actor, type Game, type HitStop, type Input } from '../model.ts'

const LENGTH = { smash: 0.24, combo: 0.34, ko: 0.5 }
const REST = 5

// One cut per blow, even when the same explosion hits a whole crowd.
// Rank the hits before the next tick, with spawn order breaking ties.
// Power is after defenses but before capping the damage to remaining HP.
export function contactStop(
  game: Game,
  victim: Actor,
  strike: Strike,
  power: number,
  dx: number,
  dz: number,
) {
  if (game.tutorial || game.phase !== 'playing' || (isBoss(victim.kind) && !victim.hp)) return
  const spell = strike.castSpell ?? strike.spell
  const finisher = comboOnly(spell) && !!strike.hazard
  const combo = finisher || (!!strike.reaction && power >= 42)
  const knockout = game.mode === 'pvp' && !victim.hp
  const big = power >= 80 || (strike.heavy && strike.charge >= 0.85 && power >= 55)
  if (!big && !combo && !(knockout && (power >= 40 || strike.hazard || strike.reaction))) return
  // A big KO takes priority even shortly after the blow that set it up.
  const last = game.lastStop
  if (!knockout && last) {
    const rest = finisher && !last.finisher ? 1 : REST
    if (game.time - last.at < rest) return
  }
  const kind = knockout ? 'ko' : combo ? 'combo' : 'smash'
  const duration = LENGTH[kind]
  const current = game.hitStop
  if (
    current &&
    (current.duration > duration || (current.duration === duration && (current.power ?? 0) >= power))
  )
    return
  game.hitStop = {
    left: duration,
    duration,
    kind,
    power,
    spell: finisher ? spell : strike.spell,
    x: victim.x,
    y: victim.y + victim.scale,
    z: victim.z,
    dx,
    dz,
    owner: strike.owner,
    target: victim.id,
  }
}

// Keep only a hand, a dash and a tap. Holding the trigger across a dozen
// frozen ticks contributes no charge, and never stacks a dozen attacks.
export function hold(game: Game, stop: HitStop, inputs: Record<string, Input>, dt: number, first: boolean) {
  if (first)
    for (const a of ecs(game).humans) {
      const sample = inputs[a.id]
      if (!sample || a.hp <= 0) continue
      const old = a.buffered
      const press = sample.clear ? [] : [...(old?.press ?? []), ...sample.press].slice(-MAX_MIX)
      const cancelled = (sample.clear || (old?.cancelled ?? !!a.cancelled)) && (sample.light || sample.heavy)
      // A release also commits aim. Moving the cursor during the rest of the
      // shot mustn't redirect a spell that was already let go.
      const attack = old?.heavy ? 'heavy' : old?.light ? 'light' : old?.clear ? null : a.attack
      const released = !sample.clear && !cancelled && (!!old?.released || (!!attack && !sample[attack]))
      a.buffered = {
        ...(old?.released && released ? old : sample),
        cancelled,
        released,
        light: !cancelled && (released ? attack === 'light' : sample.light),
        heavy: !cancelled && (released ? attack === 'heavy' : sample.heavy),
        press,
        clear: sample.clear || !!old?.clear,
        dash: sample.dash || !!old?.dash,
        mx: old?.dash ? old.mx : sample.mx,
        mz: old?.dash ? old.mz : sample.mz,
      }
    }
  stop.left -= dt
  if (stop.left > 1e-9) return
  game.hitStop = undefined
  game.lastStop = { at: game.time, finisher: comboOnly(stop.spell) }
}

export function resume(a: Actor, input: Input, first: boolean, time: number, dealt: boolean) {
  const held = a.buffered!
  a.buffered = undefined
  if (first && input.clear) return input
  a.cancelled = held.cancelled
  if (held.clear) {
    if (!dealt) a.queue = []
    a.charge = 0
    a.attack = null
    a.tap = undefined
  }
  if (held.dash) a.dashRequest = { until: time + 0.15, mx: held.mx, mz: held.mz }
  if (held.released) {
    const { ax, az, mouse, aimDistance } = held
    input = { ...input, light: false, heavy: false, ax, az, mouse, aimDistance }
  }
  if (!a.attack && !input.heavy && !input.light && (held.heavy || held.light)) {
    const { ax, az, mouse, aimDistance } = held
    a.tap = { until: time + 0.15, attack: held.heavy ? 'heavy' : 'light', ax, az, mouse, aimDistance }
  }
  return {
    ...input,
    clear: false,
    dash: first && input.dash,
    press: first ? [...held.press, ...input.press].slice(-MAX_MIX) : held.press,
  }
}
