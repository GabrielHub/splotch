// Bellows: the water it draws in, the lines its spines will take, the ring it
// will land in, and the air it loses when somebody finally pops it.
import { ground, radius } from '../../collision'
import type { Footprint } from '../../footprint'
import {
  BELLOWS,
  BRISTLE,
  BURST,
  FLAT,
  GULP,
  RISE,
  riseSeconds,
  slamRadius,
  spine,
} from '../../systems/bosses/bellows'
import { paced } from '../../systems/bosses/kit'
import { alert, hash, pale, saturate, tau, type EffectDraw } from '../draw'
import type { BossLook } from './index'
import { telegraph } from './lanes'
import { impact, opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const foam = '#dffcff'
const air = '#9fe9f2'

// A bubble bends what is behind it, as a bead of water does. The white in it
// keeps it clear of a floor the color of water. Seen close up, a `glint` will do.
export function bubble(fx: EffectDraw, x: number, y: number, z: number, r: number, fade = 1, glint = 0.58) {
  const size = r * Math.min(1, fade * 2)
  if (size <= 0.02) return
  fx.drops.put(x, y, z, size, size, size, foam)
  const white = size * glint
  const off = (1 - glint) * size
  fx.core.put(x - off * 0.29, y + off * 0.38, z, white, white, white, foam)
}

export const bellowsLook = {
  draw(fx, g, boss) {
    const t = fx.clock
    const b = boss.bellows
    const m = fx.magic
    const r = radius(boss)
    const mid = boss.y + boss.scale * 0.6
    if (b.state === FLAT) opened(fx, boss, 1.15)
    if (b.state === GULP) {
      // Streaks and bubbles run down a cone into its mouth, faster closer in.
      const turn = Math.atan2(boss.dx, boss.dz)
      const half = Math.acos(BELLOWS.gulp.cos)
      const f = saturate(1 - b.clock / paced(g, BELLOWS.gulp.seconds))
      const strength = saturate(f * 5) * saturate(b.clock * 4)
      const reach = BELLOWS.gulp.reach
      for (let i = 0; i < 44; i++) {
        const q = (t * 0.85 + hash(i)) % 1
        const near = 1 - q * q
        const a = turn + (hash(i * 3 + 1) * 2 - 1) * half * (0.35 + 0.6 * near)
        const d = r + 0.4 + (reach - r - 0.4) * near
        const x = boss.x + Math.sin(a) * d,
          z = boss.z + Math.cos(a) * d
        const y = 0.3 + (mid - 0.3) * (1 - near) + 0.5 * hash(i * 7) * near
        const show = strength * saturate((1 - near) * 5)
        if (i % 2 === 0) bubble(fx, x, y, z, 0.17 + 0.26 * hash(i * 5), show)
        else {
          const long = (0.7 + 2 * q) * show
          fx.line(
            x,
            y,
            z,
            -Math.sin(a) * long,
            ((mid - 0.3) * long) / reach,
            -Math.cos(a) * long,
            0.055,
            i % 4 === 1 ? foam : air,
          )
        }
      }
      // The edges of the pull, and the bite at the end of it.
      for (const s of [-1, 1]) {
        const a = turn + s * half
        for (let i = 0; i < 7; i++) {
          const u = (i / 7 + (1 - ((t * 0.5) % 1)) / 7) % 1
          const d = r + 1 + (reach - r - 1) * u
          fx.line(
            boss.x + Math.sin(a) * d,
            0.12,
            boss.z + Math.cos(a) * d,
            -Math.sin(a) * 0.8,
            0,
            -Math.cos(a) * 0.8,
            0.06 * strength,
            pale,
          )
        }
      }
      m.circle(boss.x, boss.z, r * 0.9, r + BELLOWS.gulp.bite + 0.3, alert, 0.75 * strength, 1)
    }
    if (b.state === RISE) {
      const f = saturate(1 - b.clock / riseSeconds(g, b.again))
      m.circle(b.x, b.z, 0, slamRadius(b.air), alert, 0.5 + 0.5 * f, f)
    }
    if (b.state === BRISTLE) {
      const f = saturate(1 - b.clock / paced(g, b.again ? BELLOWS.bristle.again : BELLOWS.bristle.seconds))
      const y = ground(g, boss)
      for (let i = 0; i < BELLOWS.bristle.count; i++) {
        const a = spine(b.turn, i, b.again > 0)
        const x = Math.sin(a),
          z = Math.cos(a)
        const far = BELLOWS.bristle.reach
        telegraph(
          fx,
          boss.x + x * r,
          y,
          boss.z + z * r,
          boss.x + x * far,
          y,
          boss.z + z * far,
          f,
          BELLOWS.bristle.width,
        )
      }
    }
    if (b.state === BURST) {
      const v = Math.hypot(boss.vx, boss.vz) || 1
      const ux = boss.vx / v,
        uz = boss.vz / v
      for (let i = 0; i < 44; i++) {
        const q = (t * 1.7 + i / 44) % 1
        const back = r * 0.9 + q * 5.5
        const wide = (hash(i * 11) - 0.5) * (0.4 + 2.4 * q)
        bubble(
          fx,
          boss.x - ux * back - uz * wide,
          mid + (hash(i * 5) - 0.4) * 1.3 * q + 1.2 * q * q,
          boss.z - uz * back + ux * wide,
          0.14 + 0.34 * hash(i * 3) ** 2,
          (1 - q) * (0.4 + 0.6 * b.air),
        )
      }
      m.circle(boss.x, boss.z, r * 0.8, r + 0.35, alert, 0.8, 1)
    }
  },
  bursts: { pop: 1.1, spines: 0.42, thud: 0.7 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    const y = ground(g, e)
    if (e.kind === 'spines') {
      const turn = Math.atan2(e.dx, e.dz)
      for (let i = 0; i < BELLOWS.bristle.count; i++) {
        const a = spine(turn, i, !!e.heavy)
        const x = Math.sin(a),
          z = Math.cos(a)
        // Long quills that shoot out and stick, then fade where they stand.
        for (let k = 0; k < 3; k++) {
          const d = Math.min(1, f * 3.4) * (e.r - 1.4) * (0.45 + k * 0.275)
          fx.line(
            e.x + x * (d + 1),
            y + 0.5 - 0.1 * k,
            e.z + z * (d + 1),
            x * 1.8,
            -0.1,
            z * 1.8,
            0.17 * fade,
            k % 2 ? pale : '#ffe0a8',
          )
        }
      }
      m.stamp('flash', e.x, e.y, e.z, 4.5, pale, saturate(1 - f * 4), f, e.id, 0.3)
      return
    }
    if (e.kind === 'thud') {
      impact(fx, g, e, f, '#ffb14a', e.heavy ? 16 : 7)
      const n = e.heavy ? 22 : 9
      for (let i = 0; i < n; i++) {
        const a = (i * tau) / n + e.id
        const d = e.r * (0.7 + 0.9 * Math.sqrt(f)) * (0.8 + 0.4 * hash(i + e.id))
        bubble(
          fx,
          e.x + Math.cos(a) * d,
          y + 0.2 + 2.4 * f * hash(i * 3),
          e.z + Math.sin(a) * d,
          0.12 + 0.2 * hash(i * 7),
          fade,
        )
      }
      return
    }
    // The pop. A white star, a hard ring and a column of let-go breath.
    m.stamp('flash', e.x, e.y, e.z, e.r * 4.2, pale, saturate(1 - f * 3), f, e.id, 0.3)
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r * 1.5
    m.mark('wave', shape, 0.4 + 1.9 * Math.sqrt(f), foam, fade)
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4
      const d = e.r * (0.3 + 1.7 * Math.sqrt(f) * hash(i + e.id))
      bubble(
        fx,
        e.x + Math.cos(a) * d,
        e.y + (6 * hash(i * 5) + 1) * f - 0.4,
        e.z + Math.sin(a) * d,
        0.12 + 0.34 * hash(i * 3) ** 2,
        saturate(fade * 1.6),
      )
    }
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12 + 0.3
      const l = e.r * (0.6 + 1.3 * Math.sqrt(f))
      fx.line(
        e.x + Math.cos(a) * l,
        e.y,
        e.z + Math.sin(a) * l,
        Math.cos(a) * 1.6 * fade,
        0.3,
        Math.sin(a) * 1.6 * fade,
        0.16 * fade,
        i % 2 ? '#ffb14a' : pale,
      )
    }
    if (f < 0.4) fx.light(e.x, y + 1.5, e.z, foam, 34 * (1 - f / 0.4))
  },
} satisfies BossLook<'bellows', 'pop' | 'spines' | 'thud'>
