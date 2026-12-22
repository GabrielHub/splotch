// Marks every stage boss shares: a boss lying open, a ring rolling over the
// court and the splash of something heavy landing.
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import type { Actor, Game, GameEvent } from '../../model'
import { exposed, hash, pale, saturate, type EffectDraw } from '../draw'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }

export function opened(fx: EffectDraw, a: Pick<Actor, 'x' | 'y' | 'z' | 'scale'>, size = 1.3) {
  const pulse = 0.5 + 0.5 * Math.sin(fx.clock * 11)
  shape.x = a.x
  shape.z = a.z
  shape.r = size * a.scale
  shape.spell = 'x'
  fx.magic.mark('crack', shape, 1, exposed, 0.62 + 0.3 * pulse, 0.35, 3)
  fx.magic.stamp(
    'glow',
    a.x,
    a.y + a.scale * 1.1,
    a.z,
    a.scale * (1.5 + 0.2 * pulse),
    exposed,
    0.2 + 0.14 * pulse,
  )
}

export function impact(fx: EffectDraw, g: Game, e: GameEvent, f: number, color: string, chips = 9) {
  const m = fx.magic
  const fade = 1 - f
  const y = ground(g, e)
  shape.x = e.x
  shape.z = e.z
  shape.r = e.r
  shape.spell = e.spell
  m.mark('wave', shape, 0.5 + 0.9 * f, color, fade)
  m.mark('crack', shape, 0.9, '#1a1420', fade, f, e.id)
  m.stamp('flash', e.x, y + 0.4, e.z, e.r * 2.2, pale, saturate(1 - f * 5), f, e.id, 0.3)
  for (let i = 0; i < chips; i++) {
    const a = i * 2.4 + e.id,
      d = e.r * (0.35 + f * (0.7 + 0.8 * hash(e.id + i)))
    const h = y + 0.2 + 7 * f * (1 - f) * (0.5 + hash(i * 3 + e.id))
    fx.chip.put(
      e.x + Math.cos(a) * d,
      h,
      e.z + Math.sin(a) * d,
      0.2 * fade,
      0.16 * fade,
      0.2 * fade,
      '#3a3042',
    )
    if (i % 2)
      m.stamp(
        'smoke',
        e.x + Math.cos(a) * d,
        y + 0.4 + f,
        e.z + Math.sin(a) * d,
        1.3 + f,
        '#7a7086',
        0.6 * fade,
        f,
        i,
      )
  }
  if (f < 0.4) fx.light(e.x, y + 1.2, e.z, color, 34 * (1 - f / 0.4))
}
