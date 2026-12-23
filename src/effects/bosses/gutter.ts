// The Gutter: the threads it holds the four pages by, the edges it is about to
// climb between, and the pages snapping shut on it.
import { UNDER, HOLD, CAUGHT, RISE } from '../../systems/bosses/gutter'
import { layout } from '../../terrain'
import { ground } from '../../collision'
import { alert, hash, pale, saturate, tau } from '../draw'
import type { BossLook } from './index'
import { impact, opened } from './parts'

const red = '#e4574d'
export const gutterLook = {
  draw(fx, g, boss) {
    const k = boss.gutter
    const { pages } = layout(g)
    if (!pages) return
    if (k.state === CAUGHT && boss.exposed) opened(fx, boss, 1.1)
    if (k.state === UNDER || (k.state !== HOLD && k.state !== RISE)) return
    const t = fx.clock
    const grip = k.state === HOLD ? 1 : saturate(1 + boss.y / 3)
    for (let i = 0; i < 4; i++) {
      const held = i < k.hands
      if (!held) continue
      // The one about to give shakes.
      const last = i === k.hands - 1
      const jolt = last ? k.strain * 0.12 * Math.sin(t * 47) : 0
      const sx = i & 1 ? 1 : -1,
        sz = i & 2 ? 1 : -1
      const x = pages.x + pages.off[i * 2] + sx * 0.9,
        z = pages.z + pages.off[i * 2 + 1] + sz * 0.9
      const y = 1.9 + boss.y
      const hx = boss.x + sx * 0.8,
        hz = boss.z + sz * 0.8
      for (const [ox, oz] of [
        [0, 0],
        [sx * 1.1, 0],
        [0, sz * 1.1],
      ]) {
        const dx = (x + ox - hx) * grip,
          dy = (0.06 - y) * grip,
          dz = (z + oz - hz) * grip
        const w = 0.09 + 0.03 * k.strain
        fx.line(hx, y + jolt, hz, dx, dy, dz, w, last && k.strain > 0.5 ? alert : red)
      }
      fx.magic.circle(x, z, 0, 0.42, red, 0.8 * grip, 1)
    }
  },
  bursts: { clamp: 1.1, snap: 0.6 },
  burst(fx, g, e, f) {
    const fade = 1 - f
    if (e.kind === 'snap') {
      // A thread flies apart in curls.
      fx.magic.stamp('flash', e.x, e.y + 0.6, e.z, 3, pale, saturate(1 - f * 3), f, e.id, 0.3)
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4 + e.id
        const d = 0.7 + 3.4 * f * (0.5 + hash(i + e.id))
        fx.line(
          e.x + Math.cos(a) * d,
          e.y + 0.8 + 4 * f * (0.8 - f) * (0.4 + hash(i * 5 + e.id)),
          e.z + Math.sin(a) * d,
          Math.cos(a + f * 9) * 0.7 * fade,
          Math.sin(f * 14 + i) * 0.4 * fade,
          Math.sin(a + f * 9) * 0.7 * fade,
          0.07 * fade,
          i % 3 ? red : pale,
        )
      }
      return
    }
    impact(fx, g, e, f, red, 18)
    // Dust and scraps shot up all along both seams.
    const y = ground(g, e)
    for (let i = 0; i < 36; i++) {
      const along = (hash(i * 3 + e.id) * 2 - 1) * 12
      const x = e.x + (i % 2 ? along : 0),
        z = e.z + (i % 2 ? 0 : along)
      const h = 1.2 + 2.6 * hash(i + e.id)
      const s = 0.26 * fade
      fx.chip.put(
        x + Math.cos(i * tau * 0.3) * f,
        y + h * 4 * f * (1 - f),
        z + Math.sin(i * 2.1) * f,
        s,
        s * 0.3,
        s,
        i % 4 ? '#f2e8d2' : red,
      )
    }
  },
} satisfies BossLook<'gutter', 'clamp' | 'snap'>
