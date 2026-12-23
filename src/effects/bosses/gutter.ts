// The Gutter: the threads it holds the four pages by, the edges it is about to
// climb between, and the pages snapping shut on it.
import { UNDER, HOLD, CAUGHT, RISE } from '../../systems/bosses/gutter'
import { layout } from '../../terrain'
import type { Pages } from '../../pages'
import { ground } from '../../collision'
import { THREAD } from '../../floorPages'
import { alert, hash, pale, saturate, tau, type EffectDraw } from '../draw'
import type { BossLook } from './index'
import { impact, opened } from './parts'

// Three threads from its middle to each page a hand still has hold of. `grabs`
// is how far each hand has reached. The last one held shakes with `strain`.
export function cords(
  fx: EffectDraw,
  pages: Pages,
  bx: number,
  by: number,
  bz: number,
  grabs: readonly number[],
  strain: number,
) {
  const last = grabs.findLastIndex((grab) => grab > 0)
  for (let i = 0; i <= last; i++) {
    const grip = grabs[i]
    if (grip <= 0) continue
    const tight = i === last
    const jolt = tight ? strain * 0.12 * Math.sin(fx.clock * 47) : 0
    const sx = i & 1 ? 1 : -1,
      sz = i & 2 ? 1 : -1
    const x = pages.x + pages.off[i * 2] + sx * 0.9,
      z = pages.z + pages.off[i * 2 + 1] + sz * 0.9
    const y = 1.9 + by,
      hx = bx + sx * 0.8,
      hz = bz + sz * 0.8
    for (const [ox, oz] of [
      [0, 0],
      [sx * 1.1, 0],
      [0, sz * 1.1],
    ])
      fx.line(
        hx,
        y + jolt,
        hz,
        (x + ox - hx) * grip,
        (0.06 - y) * grip,
        (z + oz - hz) * grip,
        0.09 + 0.03 * strain,
        tight && strain > 0.5 ? alert : THREAD,
      )
    fx.magic.circle(x, z, 0, 0.42, THREAD, 0.8 * grip, 1)
  }
}
const grabs = [0, 0, 0, 0]
export const gutterLook = {
  draw(fx, g, boss) {
    const k = boss.gutter
    const { pages } = layout(g)
    // Its entrance draws its own.
    if (!pages || g.phase === 'intro') return
    if (k.state === CAUGHT && boss.exposed) opened(fx, boss, 1.1)
    if (k.state === UNDER || (k.state !== HOLD && k.state !== RISE)) return
    const grip = k.state === HOLD ? 1 : saturate(1 + boss.y / 3)
    for (let i = 0; i < 4; i++) grabs[i] = i < k.hands ? grip : 0
    cords(fx, pages, boss.x, boss.y, boss.z, grabs, k.strain)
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
          i % 3 ? THREAD : pale,
        )
      }
      return
    }
    impact(fx, g, e, f, THREAD, 18)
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
        i % 4 ? '#f2e8d2' : THREAD,
      )
    }
  },
} satisfies BossLook<'gutter', 'clamp' | 'snap'>
