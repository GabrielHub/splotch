// Penny: the line it will charge down, where it will land, the wind it
// draws in, and the money it drops when it goes over.
import { ground, radius } from '../../collision'
import { paced } from '../../systems/bosses/kit'
import { AIM, LEAP, OVER, PIGGY, SNEEZE, SNUFFLE } from '../../systems/bosses/piggy'
import { fountain, GOLD } from '../coins'
import { alert, hash, pale, saturate } from '../draw'
import type { BossLook } from './index'
import { telegraph } from './lanes'
import { impact, opened } from './parts'

export const piggyLook = {
  draw(fx, g, boss) {
    const m = fx.magic
    const t = fx.clock
    const k = boss.piggy
    const { dx, dz } = boss
    // The end of its snout.
    const reach = boss.scale * 0.8
    const nx = boss.x + dx * reach,
      nz = boss.z + dz * reach,
      ny = boss.y + boss.scale * 0.42
    if (k.state === OVER) opened(fx, boss, 0.95)
    if (k.state === AIM) {
      const f = saturate(1 - k.clock / paced(g, PIGGY.aim))
      telegraph(fx, boss.x, boss.y, boss.z, k.x, ground(g, k), k.z, f, PIGGY.charge.width)
      // Dust off the hoof it scrapes with.
      const beat = (t * 2.6) % 1
      for (let i = 0; i < 3; i++)
        m.stamp(
          'smoke',
          boss.x - dx * (1 + beat * 1.6) + dz * (i - 1) * 0.5,
          boss.y + 0.25 + beat * 0.5,
          boss.z - dz * (1 + beat * 1.6) - dx * (i - 1) * 0.5,
          0.7 + beat,
          '#cbbfae',
          0.6 * (1 - beat),
          beat,
          i,
        )
    }
    if (k.state === LEAP) {
      const f = saturate(1 - k.clock / paced(g, PIGGY.leap.seconds))
      m.circle(k.x, k.z, 0, PIGGY.leap.r, alert, 0.6 + 0.4 * f, f)
    }
    if (k.state === SNUFFLE)
      // Long pale strokes rush up its nose from all over the court in front.
      for (let i = 0; i < 18; i++) {
        const q = (t * 1.5 + hash(i)) % 1
        const a = (hash(i * 5 + 1) - 0.5) * 2.5
        const far = (1 - q) * (3 + 5 * hash(i * 3))
        const ux = dx * Math.cos(a) - dz * Math.sin(a),
          uz = dz * Math.cos(a) + dx * Math.sin(a)
        const l = 0.5 + 1.1 * (1 - q)
        fx.line(
          nx + ux * (far + l),
          ny * (0.35 + 0.65 * q) + 0.2,
          nz + uz * (far + l),
          -ux * l,
          0.18,
          -uz * l,
          0.11 * Math.sin(Math.PI * q),
          i % 3 ? '#6a5f8c' : pale,
        )
      }
    if (k.state === SNEEZE) {
      const f = saturate(1 - k.clock / paced(g, PIGGY.sneeze.seconds))
      m.stamp('glow', nx, ny, nz, 0.5 + 1.5 * f, '#ff6a24', 0.25 + 0.6 * f)
      fx.light(nx, ny + 0.4, nz, '#ff6a24', 18 * f)
    }
    // Stuffed full, coins jingle about in the slot.
    if (k.fill > 0.5 && k.state !== OVER) {
      const s = boss.scale
      for (let i = 0; i < 3; i++) {
        const hop = Math.abs(Math.sin(t * 7 + i * 2.1))
        fx.star.put(
          boss.x - dx * (0.1 + 0.16 * i) * s,
          boss.y + s * (1.42 + 0.22 * hop),
          boss.z - dz * (0.1 + 0.16 * i) * s,
          0.08,
          0.2,
          0.08,
          GOLD,
        )
      }
    }
  },
  bursts: { snort: 0.4, sneeze: 0.6, jackpot: 1.5 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    if (e.kind === 'jackpot') {
      const hit = saturate(f * 2.2)
      if (hit < 1) impact(fx, g, e, hit, GOLD, 12)
      // Its last fall empties it.
      fountain(fx, e, f, e.heavy ? 54 : 14, e.heavy ? 9 : 4, e.heavy ? 6.5 : 3.4)
      if (f < 0.5) fx.light(e.x, e.y + 2, e.z, GOLD, 30 * (1 - f * 2))
      return
    }
    const out = e.kind === 'sneeze' ? 1 : -1
    const n = out > 0 ? 16 : 7
    for (let i = 0; i < n; i++) {
      const a = (hash(i + e.id) - 0.5) * (out > 0 ? 1.1 : 1.8)
      const ux = e.dx * Math.cos(a) - e.dz * Math.sin(a),
        uz = e.dz * Math.cos(a) + e.dx * Math.sin(a)
      const far = out > 0 ? 1.6 + Math.sqrt(f) * e.r * hash(i * 3 + e.id) : 1.8 + fade * 2
      m.stamp(
        'smoke',
        e.x + ux * far,
        e.y + 0.3 + 0.9 * f * hash(i * 7),
        e.z + uz * far,
        0.7 + 1.5 * f,
        out > 0 && i % 3 === 0 ? '#ff8a4a' : '#d9cfc4',
        0.8 * fade,
        f,
        i,
      )
    }
    if (out > 0 && f < 0.4) {
      const far = radius({ scale: 2.4 })
      m.stamp('flash', e.x + e.dx * far, e.y, e.z + e.dz * far, 3.4, '#ffb070', 1 - f * 2.5, f, e.id, 0.3)
      fx.light(e.x + e.dx * 2, e.y + 1, e.z + e.dz * 2, '#ff6a24', 26 * (1 - f * 2.5))
    }
  },
} satisfies BossLook<'piggy', 'snort' | 'sneeze' | 'jackpot'>
