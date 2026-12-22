// Undertow: the lane it will charge, the ground it will burst out of, its
// wake, and a beacon on the only part of it that is soft.
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import { AIM, BEACHED, CHARGE, UNDER, UNDERTOW, chargeLength } from '../../systems/bosses/undertow'
import { paced } from '../../systems/bosses/kit'
import { alert, hash, saturate, tau } from '../draw'
import type { BossLook } from './index'
import { telegraph } from './lanes'
import { impact, opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const water = '#38c6ff'
const soft = '#ff5fd2'

export const undertowLook = {
  draw(fx, g, boss, props) {
    const m = fx.magic
    const t = fx.clock
    const u = boss.undertow
    if (u.state === AIM) {
      const f = saturate(1 - u.clock / paced(g, UNDERTOW.aim))
      const x = boss.x + boss.dx * chargeLength,
        z = boss.z + boss.dz * chargeLength
      telegraph(fx, boss.x, boss.y, boss.z, x, boss.y, z, f, UNDERTOW.charge.width)
    }
    if (u.state === UNDER) {
      // Rings close on the spot as it rises.
      const f = saturate(1 - u.clock / paced(g, UNDERTOW.under))
      m.circle(u.x, u.z, 0, UNDERTOW.erupt.r, alert, 0.55 + 0.45 * f, f)
      shape.x = u.x
      shape.z = u.z
      shape.r = UNDERTOW.erupt.r
      m.mark('foam', shape, 0.5 + 0.5 * f, water, 0.75 * f, (t * 0.7) % 1)
      const y = ground(g, u)
      for (let i = 0; i < 6; i++) {
        const a = i * 2.4 + Math.floor(t * 3),
          d = UNDERTOW.erupt.r * hash(i + Math.floor(t * 3)) * f
        fx.drops.put(
          u.x + d * Math.cos(a),
          y + 0.4 * f * ((t * 3) % 1),
          u.z + d * Math.sin(a),
          0.09,
          0.13,
          0.09,
          water,
        )
      }
    }
    if (u.state === BEACHED) opened(fx, boss, 1.1)
    if (boss.y > -1 && u.state !== BEACHED) {
      // A bow wave, taller when it charges.
      shape.x = boss.x
      shape.z = boss.z
      shape.r = u.state === CHARGE ? 2.3 : 1.5
      m.mark('foam', shape, 1, water, u.state === CHARGE ? 0.9 : 0.5, (t * 1.6) % 1)
    }
    const tail = props[props.length - 1]
    if (!tail || tail.y < -1) return
    const pulse = 0.5 + 0.5 * Math.sin(t * 8)
    m.circle(tail.x, tail.z, tail.scale * 0.72, tail.scale * 0.9 + 0.1 * pulse, soft, 0.5 + 0.4 * pulse, 1)
    const bx = tail.x - tail.dx * 1.1,
      bz = tail.z - tail.dz * 1.1
    m.stamp('glow', bx, tail.y + 0.9, bz, 1.5 + 0.35 * pulse, soft, 0.55 + 0.3 * pulse)
    fx.light(bx, tail.y + 1, bz, soft, 12 + 8 * pulse)
  },
  bursts: { shed: 0.95, erupt: 1.05 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    if (e.kind === 'erupt') impact(fx, g, e, f, water)
    const y = ground(g, e)
    const c = e.kind === 'shed' ? soft : water
    // A crown of water, or of ink where a stretch of body came apart.
    const n = e.kind === 'shed' ? 10 : 14
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n + e.id
      const d = e.r * (0.3 + 0.9 * f),
        h = 9 * f * (0.8 - f) * (0.7 + 0.6 * hash(i + e.id))
      const s = 0.28 * fade * (0.6 + hash(i * 5 + e.id))
      const beads = e.kind === 'shed' ? fx.core : fx.drops
      beads.put(
        e.x + d * Math.cos(a),
        y + Math.max(0.05, h),
        e.z + d * Math.sin(a),
        s,
        s * 1.6,
        s,
        i % 3 ? c : '#e9fbff',
      )
    }
    m.stamp('flash', e.x, y + 0.7, e.z, 4 * fade, c, saturate(1 - f * 3), f, e.id)
    if (e.kind !== 'shed') return
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r
    m.mark('wave', shape, 0.4 + f, soft, fade)
  },
} satisfies BossLook<'undertow', 'shed' | 'erupt'>
