// Dollop: the shadow of where it comes down, the slop it throws up when it
// does, and slimes on their way out of it and back in.
import { ground, radius } from '../../collision'
import type { Footprint } from '../../footprint'
import { RECIPES } from '../../model'
import { DOLLOP, FLAT, HOP, SWELL, slamReach, slimeAt } from '../../systems/bosses/dollop'
import { paced } from '../../systems/bosses/kit'
import { enemies } from '../../enemies'
import { alert, hash, pale, saturate, tau } from '../draw'
import type { BossLook } from './index'
import { opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const skin = '#b25cff'
const dye = (n: number) => RECIPES[enemies[slimeAt(n)].queue[0]].color

export const dollopLook = {
  draw(fx, g, boss) {
    const m = fx.magic
    const k = boss.dollop
    if (k.state === FLAT) opened(fx, boss, 0.95)
    if (k.state === HOP) {
      const f = saturate(1 - k.clock / paced(g, DOLLOP.hop))
      const r = slamReach(boss.scale)
      // Hard edge where it crushes. A thin one where slime will reach.
      m.circle(k.x, k.z, 0, r, alert, 0.45 + 0.5 * f, f)
      const far = radius(boss) + DOLLOP.splash.edge
      m.circle(k.x, k.z, far - 0.14, far, skin, 0.3 + 0.4 * f, 1)
    }
    if (k.state === SWELL) {
      const f = saturate(1 - k.clock / paced(g, DOLLOP.swell))
      // One bead for each that is coming, in its color, drawn in to it.
      for (let i = 0; i < k.load; i++) {
        const a = (i * tau) / k.load + fx.clock * 2.4
        const r = boss.scale * (1.25 - 0.5 * f)
        const s = 0.16 + 0.12 * f
        const x = boss.x + Math.sin(a) * r,
          z = boss.z + Math.cos(a) * r
        const y = boss.y + boss.scale * (0.35 + 0.5 * f)
        fx.core.put(x, y, z, s, s, s, dye(k.beat + i))
        m.stamp('glow', x, y, z, 0.9, dye(k.beat + i), 0.3 + 0.3 * f)
      }
    }
  },
  bursts: { splat: 0.85, spit: 0.7, gulp: 0.5 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    const y = ground(g, e)
    if (e.kind === 'splat') {
      shape.x = e.x
      shape.z = e.z
      shape.r = e.r
      m.mark('wave', shape, 0.7 + 0.8 * f, skin, fade)
      m.stamp('flash', e.x, y + 0.4, e.z, e.r * 1.9, pale, 0.7 * saturate(1 - f * 5), f, e.id, 0.3)
      // A crown of slime stands up around it and falls back in drops.
      for (let i = 0; i < 22; i++) {
        const a = (i * tau) / 22 + hash(i + e.id) * 0.2
        const throw_ = 0.7 + 0.6 * hash(i * 3 + e.id)
        const r = e.r * (0.82 + 0.75 * f * throw_)
        const h = y + 0.1 + 9.5 * f * (0.62 * throw_ - f * 0.62)
        if (h < y) continue
        const s = (0.17 + 0.15 * hash(i * 5 + e.id)) * (1 - 0.6 * f)
        fx.core.put(
          e.x + Math.sin(a) * r,
          h,
          e.z + Math.cos(a) * r,
          s,
          s * (1.7 - f),
          s,
          i % 5 ? skin : dye(i),
        )
      }
      if (f < 0.35) fx.light(e.x, y + 1.2, e.z, skin, 26 * (1 - f / 0.35))
      return
    }
    if (e.kind === 'spit') {
      const top = e.y + e.r * 0.2
      m.stamp('flash', e.x, top, e.z, e.r * 1.1, pale, saturate(1 - f * 4), f, e.id, 0.3)
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4 + e.id
        const r = e.r * (0.2 + f * (0.6 + 0.6 * hash(i + e.id)))
        const s = 0.2 * fade * (0.6 + hash(i * 3 + e.id))
        const h = top + 8 * f * (0.7 - f) * (0.5 + hash(i * 7 + e.id))
        fx.core.put(
          e.x + Math.sin(a) * r,
          Math.max(y, h),
          e.z + Math.cos(a) * r,
          s,
          s * 1.3,
          s,
          i % 2 ? skin : dye(i >> 1),
        )
      }
      if (f < 0.4) fx.light(e.x, top, e.z, skin, 24 * (1 - f / 0.4))
      return
    }
    // Swallowed: its color streams across into the big one.
    const c = RECIPES[e.spell].color
    for (let i = 0; i < 9; i++) {
      const q = saturate(f * 1.5 - i * 0.05)
      const s = 0.2 * (1 - q) * (0.6 + hash(i + e.id))
      const off = (hash(i * 3 + e.id) - 0.5) * 1.1 * (1 - q)
      fx.core.put(e.x + e.dx * q + off, y + 0.4 + 2.6 * q, e.z + e.dz * q - off, s, s, s, c)
    }
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r
    m.mark('wave', shape, 1.4 - f, c, fade)
  },
} satisfies BossLook<'dollop', 'splat' | 'spit' | 'gulp'>
