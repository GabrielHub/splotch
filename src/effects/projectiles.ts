import { splashRadius, RECIPES, type Game, type Projectile } from '../model'
import { type Footprint } from '../footprint'
import { type EffectDraw, saturate, brush, pale, path, alert } from './draw'

const lobShape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }

export function drawProjectile(fx: EffectDraw, g: Game, p: Projectile, elapsed: number) {
  const { clock: t, magic: m } = fx
  const style = brush(p.spell)
  const c = p.color,
    s = Math.max(0.18, p.r) * (1 + p.charge * 0.33),
    age = Math.min(fx.age, p.life)
  const x = p.x + p.vx * age,
    y = p.y + p.vy * age - (p.lob ? 14 * age * age : 0),
    z = p.z + p.vz * age
  const speed = Math.hypot(p.vx, p.vz) || 1
  for (let j = -1; j <= 1; j++) {
    for (let i = 0; i < path.length; i++) {
      const v = i / 24,
        d = v * Math.min(elapsed, p.lob ? 0.27 : p.heavy ? 0.18 : 0.138),
        a = t * 18 + i * 0.39 + j * 2,
        stretch = s * saturate(elapsed * 9) * (0.21 + 0.91 * Math.sin(v * 2.22)),
        height = stretch * Math.sin(a) * j,
        width = stretch * Math.cos(a) * j
      path[i].set(
        x - p.vx * d + (width * p.vz) / speed,
        y - (p.vy * d + (p.lob ? 14 * d * d : 0)) + height,
        z - p.vz * d - (width * p.vx) / speed,
      )
    }
    m.strip(path, s * (j ? 0.82 : 2.13), c, j ? 0.74 : 0.94, true, style)
    if (!j) {
      m.strip(path, s * 0.53, pale, 0.91)
      if (style === 'fire')
        for (let i = 4; i <= 24; i += 4) {
          const q = path[i]
          m.stamp(
            'smoke',
            q.x,
            q.y + 0.06,
            q.z,
            s * (1.1 + i * 0.06),
            '#422e41',
            0.52 - i * 0.015,
            i / 24,
            p.id + i,
          )
          m.stamp('flame', q.x, q.y, q.z, s * 1.68, c, 0.76 - i * 0.028, i / 34, p.id + i)
        }
    }
  }
  if (p.lob) {
    lobShape.x = p.x + p.vx * p.life
    lobShape.z = p.z + p.vz * p.life
    lobShape.r = splashRadius(p.spell, p.splash)
    lobShape.spell = p.spell
    lobShape.turn = Math.atan2(p.vx, p.vz)
    const heal = p.placed || RECIPES[p.spell].field === 'heal'
    const enemy = fx.hostile(g, p.owner)
    m.mark(
      heal ? 'sanctuary' : 'danger',
      lobShape,
      1,
      enemy ? alert : c,
      enemy ? 0.95 : 0.9 * fx.quiet(g, p.owner),
      elapsed / (elapsed + p.life),
      p.id,
    )
  }
  m.stamp('glow', x, y, z, s * 4.3, c, 0.83)
  if (style === 'fire') m.stamp('flame', x, y, z, s * 2.4, c, 0.87)
  m.stamp('flash', x, y, z, s * 3.16, c, 0.87, 0, p.id, t * 0.58)
  fx.core.put(x, y, z, s * 0.74, s * 0.74, s * 0.74, pale)
  fx.light(x, y + 0.2, z, c, s * 39)
}
