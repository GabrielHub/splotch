// Knell: the mark it will land on with its shadow closing in, the rings that
// roll out of each toll, and the heat that has to be put into it.
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import { KNELL, ringRadius } from '../../systems/bosses/knell'
import { paced } from '../../systems/bosses/kit'
import { alert, hash, pale, saturate } from '../draw'
import type { BossLook } from './index'
import { impact, opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const brass = '#ffb347'
const hot = '#ff6a1f'
const cold = '#6fe6ff'
const steam = '#8b9aab'

export const knellLook = {
  draw(fx, g, boss) {
    const m = fx.magic
    const t = fx.clock
    const k = boss.knell
    if (k.leap > 0) {
      const f = saturate(1 - k.leap / paced(g, KNELL.leap))
      m.circle(k.x, k.z, 0, KNELL.slam.r, alert, 0.5 + 0.5 * f, f)
    }
    for (const age of [k.near, k.far]) {
      if (!age) continue
      const r = ringRadius(age)
      const fade = saturate((KNELL.ring.reach - r) / 4)
      // The band drawn is the band that hurts.
      m.circle(
        k.ox,
        k.oz,
        Math.max(0, r - KNELL.ring.width),
        r + KNELL.ring.width,
        alert,
        0.35 + 0.65 * fade,
        1,
      )
      const n = 26
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + age
        shape.x = k.ox + Math.cos(a) * r
        shape.z = k.oz + Math.sin(a) * r
        if (Math.hypot(shape.x, shape.z) > 15) continue
        m.stamp('glow', shape.x, ground(g, shape) + 0.45, shape.z, 0.62, brass, 0.6 * fade)
      }
    }
    const s = boss.scale
    if (k.open > 0) {
      opened(fx, boss, 1.1)
      for (let i = 0; i < 4; i++) {
        const q = (t * 0.6 + i / 4) % 1,
          a = i * 1.7
        m.stamp(
          'smoke',
          boss.x + Math.cos(a) * (0.4 + q) * s,
          boss.y + (1.2 + 1.7 * q) * s,
          boss.z + Math.sin(a) * (0.4 + q) * s,
          (0.6 + 0.9 * q) * s,
          steam,
          0.8 * (1 - q),
          q,
          i,
        )
      }
      m.stamp('glow', boss.x, boss.y + 1.1 * s, boss.z, 1.8 * s, cold, 0.4)
      return
    }
    if (k.heat < 0.08) return
    const ready = k.heat >= KNELL.hot
    const throb = 0.8 + 0.2 * Math.sin(t * (ready ? 13 : 5))
    m.stamp(
      'glow',
      boss.x,
      boss.y + 0.9 * s,
      boss.z,
      (1 + 1.1 * k.heat) * s,
      ready ? '#ffd9a0' : hot,
      0.55 * k.heat * throb,
    )
    fx.light(boss.x, boss.y + s, boss.z, hot, 30 * k.heat * throb)
    for (let i = 0; i < 4; i++) {
      const q = (t * 1.1 + i / 4) % 1,
        a = i * 1.9 + Math.floor(t * 1.1 + i / 4)
      m.stamp(
        'ember',
        boss.x + Math.cos(a) * s * 0.9,
        boss.y + (0.4 + 2 * q) * s,
        boss.z + Math.sin(a) * s * 0.9,
        0.7 * s * (1 - q),
        hot,
        k.heat,
        q,
        i,
      )
    }
    if (ready) {
      // The cue to change element: a cool ring against all that orange.
      const beat = (t * 1.2) % 1
      m.circle(boss.x, boss.z, s * 1.2, s * (1.45 + 0.3 * beat), cold, 1 - beat * 0.6, 1)
    }
  },
  bursts: { toll: 0.85, quench: 1.4 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    if (e.kind === 'toll') {
      if (e.heavy) impact(fx, g, e, f, brass, 11)
      const y = ground(g, e) + 1.6
      // The note itself, a pair of thin circles lifting off the bell.
      for (const d of [0, 0.22]) {
        const q = saturate(f * 1.3 - d)
        if (!q) continue
        const r = 1.4 + q * 3.4
        fx.ring.put(e.x, y + q * 2.4, e.z, r, 1, r, q > 0.6 ? hot : pale)
      }
      return
    }
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + e.id,
        d = (0.6 + 1.6 * hash(e.id + i)) * (0.4 + Math.sqrt(f)) * e.r
      m.stamp(
        'smoke',
        e.x + Math.cos(a) * d,
        e.y + 1 + f * (3 + i * 0.4),
        e.z + Math.sin(a) * d,
        (1.2 + 2.6 * f) * e.r * 0.6,
        steam,
        fade,
        f,
        e.id + i,
      )
    }
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r * 1.4
    m.mark('wave', shape, 0.6 + 2.4 * f, cold, fade)
    m.mark('foam', shape, 0.8 + 1.2 * f, cold, fade * 0.8, f, e.id)
    m.stamp('flash', e.x, e.y, e.z, 4 * e.r, pale, saturate(1 - f * 5), f, e.id, 0.4)
    if (f < 0.4) fx.light(e.x, e.y + 1, e.z, cold, 40 * (1 - f / 0.4))
  },
} satisfies BossLook<'knell', 'toll' | 'quench'>
