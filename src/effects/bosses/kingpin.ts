// Kingpin: the lane it bowls down, the color each ink ball carries, where its
// pins will come down next, and the moments wood and ink meet.
import { ground, radius } from '../../collision'
import type { Footprint } from '../../footprint'
import type { Game } from '../../model'
import { AIM, BOWLED, FLAT, KINGPIN, SET, dyeOf, dyes, pinSpot } from '../../systems/bosses/kingpin'
import { paced } from '../../systems/bosses/kit'
import { alert, hash, pale, saturate, tau } from '../draw'
import type { BossLook } from './index'
import { telegraph } from './lanes'
import { impact, opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const cream = '#fff1d6'
const stripe = '#ff3148'
// How far a bowled ball is drawn to travel: past its target, to the rim.
const reach = (g: Game, x: number, z: number, ux: number, uz: number) => {
  let d = 1
  while (d < 26 && Math.hypot(x + ux * d, z + uz * d) < 13.5) d += 0.5
  return d
}

export const kingpinLook = {
  draw(fx, g, boss, props) {
    const m = fx.magic
    const t = fx.clock
    const k = boss.kingpin
    if (k.state === FLAT) opened(fx, boss, 1.1)
    if (k.state === SET) {
      const f = saturate(1 - k.clock / paced(g, KINGPIN.set))
      for (let i = 0; i < 6; i++) {
        const p = pinSpot(k.turn, i)
        m.circle(p.x, p.z, 0, 0.62, cream, 0.35 + 0.5 * f, f)
      }
      m.circle(k.x, k.z, 0, radius(boss) + 0.3, alert, 0.4 + 0.5 * f, f)
    }
    let n = 0
    for (const b of props) {
      if (b.kind !== 'inkball') continue
      const code = dyeOf(b)
      const color = dyes[code]
      const r = radius(b)
      const speed = Math.hypot(b.vx, b.vz)
      if (k.state === AIM && k.ball === n && code === BOWLED) {
        const f = saturate(1 - k.clock / paced(g, KINGPIN.bowl.aim))
        const dx = k.x - b.x,
          dz = k.z - b.z
        const d = Math.hypot(dx, dz) || 1
        const l = reach(g, b.x, b.z, dx / d, dz / d)
        const ex = b.x + (dx / d) * l,
          ez = b.z + (dz / d) * l
        telegraph(fx, b.x, b.y, b.z, ex, b.y, ez, f, KINGPIN.bowl.width)
        m.circle(b.x, b.z, r * 1.05, r * (1.5 - 0.3 * f), alert, 1, 1)
      }
      n++
      if (code) {
        // The bowled one outshines any ball that only carries an element.
        const bowled = code === BOWLED
        const live = (0.55 + 0.45 * saturate(speed / 10)) * (bowled ? 1 : 0.5)
        m.circle(b.x, b.z, r * 0.95, r * (bowled ? 1.3 : 1.12), color, 0.75 * live, 1)
        m.stamp('glow', b.x, b.y + r, b.z, r * 2.1, color, 0.34 * live)
        fx.light(b.x, b.y + 1.2, b.z, color, 9 * live)
      }
      if (speed < 4) continue
      // Ink thrown off the back of a fast one, longer the faster it goes.
      const ux = b.vx / speed,
        uz = b.vz / speed
      const pace = saturate(speed / 18)
      for (let i = 0; i < 7; i++) {
        const q = (t * 2.6 + i / 7) % 1
        const back = r * 0.7 + q * (1.4 + 3.6 * pace),
          side = (hash(i * 7 + Math.floor(t * 2.6 + i / 7)) - 0.5) * r * 1.5
        const x = b.x - ux * back - uz * side,
          z = b.z - uz * back + ux * side
        const s = 0.24 * (1 - q) * (0.5 + pace)
        fx.core.put(x, b.y + 0.15 + 0.9 * q * (1 - q) * 4 * pace, z, s, s, s, code ? color : '#3a3042')
      }
      for (const s of [-1, 1])
        fx.line(
          b.x - ux * r - uz * s * r * 0.7,
          b.y + r,
          b.z - uz * r + ux * s * r * 0.7,
          -ux * 3.2 * pace,
          0,
          -uz * 3.2 * pace,
          0.09 * pace,
          code ? color : pale,
        )
    }
  },
  bursts: { bowl: 0.42, strike: 1.25 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    const hard = 0.35 + 0.65 * (e.charge ?? 0.5)
    if (e.kind === 'bowl') {
      // A hard clack: a white star where they touched and splinters along the hit.
      m.stamp('flash', e.x, e.y, e.z, e.r * 3.4 * hard, pale, saturate(1 - f * 2.4), f, e.id, 0.25)
      const wood = (e.value ?? 9) < 6
      for (let i = 0; i < (wood ? 9 : 6); i++) {
        const a = i * 2.4 + e.id
        const d = f * (1.2 + 2 * hash(i + e.id)) * hard * e.r * 1.5
        const s = 0.17 * fade * (0.6 + hash(i * 3 + e.id))
        fx.chip.put(
          e.x + Math.cos(a) * d + e.dx * f * 2.6 * hard,
          Math.max(0.1, e.y + 3 * f * (0.7 - f) * (0.6 + hash(i + 4 * e.id))),
          e.z + Math.sin(a) * d + e.dz * f * 2.6 * hard,
          s,
          s,
          s,
          wood ? (i % 3 ? cream : stripe) : '#3a3042',
        )
      }
      if (f < 0.5) fx.light(e.x, e.y + 0.5, e.z, pale, 16 * hard * (1 - f * 2))
      return
    }
    impact(fx, g, e, f, e.heavy ? '#ffe100' : stripe, 14)
    const y = ground(g, e)
    // Broad paper rays, twice as many for a strike.
    const n = e.heavy ? 20 : 11
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n + e.id
      const l = e.r * (e.heavy ? 1.7 : 1.1) * Math.sqrt(f)
      fx.line(
        e.x + Math.cos(a) * l,
        y + 0.5 + 2.2 * f,
        e.z + Math.sin(a) * l,
        Math.cos(a) * 2.6 * fade,
        1.4 * fade,
        Math.sin(a) * 2.6 * fade,
        0.2 * fade,
        i % 2 ? '#ffe100' : stripe,
      )
    }
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r * 1.6
    m.mark('wave', shape, 0.5 + 1.8 * f, e.heavy ? '#ffe100' : pale, fade)
  },
} satisfies BossLook<'kingpin', 'bowl' | 'strike'>
