// The flame of each lamp in the Lamp House, and the moment one catches or goes
// out. The light it throws is drawn with the rest of the stage's. See lampLight.ts.
import { flame } from '../lampLight'
import type { Game, GameEvent } from '../model'
import { layout } from '../terrain'
import { type EffectDraw, hash, pale, saturate } from './draw'

export function drawLamps(fx: EffectDraw, g: Game) {
  const { magic: m, clock: t } = fx
  for (const b of layout(g).lamps) {
    const level = flame(b.id)
    if (level < 0.03) continue
    const y = b.h - 0.08
    const h = 0.84 * level * (1 + 0.08 * Math.sin(t * 9 + b.id))
    for (let i = 0; i < 3; i++) {
      const lean = 0.2 * (i - 1)
      const f = (t * 1.3 + i * 0.37 + b.id) % 1
      m.stamp(
        'ember',
        b.x + lean,
        y + h * (0.68 + 0.06 * i),
        b.z,
        h * (1.5 - 0.3 * Math.abs(i - 1)),
        '#ff9a3c',
        0.9 * level,
        f,
        b.id + i,
      )
    }
    if (fx.high)
      m.surfaces.plume(b.x, y + h * 0.95, b.z, h * 0.8, h * 1.6, '#ff9f3a', t + b.id, 2, 0.9 * level, b.id)
    m.stamp('glow', b.x, y + 0.5, b.z, 3.1 * level, '#ffb75a', 0.3 * level)
    for (let i = 0; i < 3; i++) {
      const f = (t * 0.45 + hash(b.id + i)) % 1
      const s = 0.03 * Math.sin(f * Math.PI) * level
      fx.star.put(
        b.x + 0.3 * Math.sin(t * 1.7 + i * 2.1),
        y + 0.6 + f * 1.9,
        b.z + 0.24 * Math.cos(t + i * 2.4),
        s,
        s * 2.4,
        s,
        '#ffcf7a',
      )
    }
  }
}

export const LAMP_LIFESPAN = { kindle: 0.7, snuff: 1.1 }
export function drawLampBurst(fx: EffectDraw, e: GameEvent, f: number) {
  const m = fx.magic
  const fade = 1 - f
  if (e.kind === 'kindle') {
    // The oil goes up with a thump and a ring of sparks.
    m.stamp('flash', e.x, e.y + 0.5, e.z, 5 * fade, pale, saturate(1 - f * 3), f, e.id, 0.2)
    m.stamp('glow', e.x, e.y + 0.6, e.z, 5.5, '#ffb75a', 0.55 * fade)
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4 + e.id,
        d = 0.4 + 2.3 * Math.sqrt(f) * (0.5 + hash(i + e.id))
      const s = 0.06 * fade
      fx.star.put(
        e.x + Math.sin(a) * d,
        e.y + 0.3 + 5 * f * (0.85 - f),
        e.z + Math.cos(a) * d,
        s,
        s * 2.6,
        s,
        i % 3 ? '#ffc445' : pale,
      )
    }
    if (f < 0.6) fx.light(e.x, e.y + 0.9, e.z, '#ff9a3c', 34 * (1 - f / 0.6))
    return
  }
  // A curl of smoke, and one ember left on the wick.
  for (let i = 0; i < 6; i++) {
    const u = saturate(f * 1.5 - i * 0.08)
    if (!u) continue
    m.stamp(
      'smoke',
      e.x + 0.26 * Math.sin(u * 5 + i),
      e.y + 0.2 + u * (1.5 + i * 0.25),
      e.z,
      0.5 + 0.9 * u,
      '#5d5870',
      0.75 * Math.sin(Math.PI * u),
      u,
      e.id + i,
    )
  }
  m.stamp('glow', e.x, e.y, e.z, 0.6, '#ff6a2a', 0.8 * fade)
}
