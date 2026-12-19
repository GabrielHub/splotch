import type { BossLook } from './index'
import { IRIS, irisTime } from '../../systems/bosses/overprint'
import { paced } from '../../systems/bosses/kit'
import { alert, tau, saturate } from '../draw'
import { ground } from '../../collision'

const ink = '#ff318d'
export const overprintLook = {
  draw(fx, g, boss) {
    const eye = boss.overprint
    if (!eye.pulse) return
    const { x, z, beat } = eye
    const f = saturate(1 - eye.pulse / paced(g, irisTime(beat)))
    const disk = beat === 2
    fx.magic.circle(x, z, disk ? 0 : IRIS.inside, disk ? IRIS.inside : IRIS.outside, alert, 1, f)
    const top = boss.y + boss.scale * 1.3
    const y = ground(g, eye) + 0.1
    fx.line(boss.x, top, boss.z, x - boss.x, y - top, z - boss.z, 0.024, ink)
    fx.magic.stamp('glow', x, y, z, 0.7 + f * 0.4, ink, 0.85)
    // On the hazardous side, inward or outward chevrons point to the crossing.
    for (let i = 0; i < 12; i++) {
      const a = (tau * i) / 12
      const u = Math.sin(a),
        v = Math.cos(a)
      const d = IRIS.inside + (disk ? -1 : 1) * (1.1 - f)
      for (const s of [-1, 1]) {
        const back = disk ? -0.52 : 0.52
        fx.line(
          x + u * d,
          y,
          z + v * d,
          u * back + v * s * 0.32,
          0,
          v * back - u * s * 0.32,
          0.065,
          '#fff3dc',
        )
      }
    }
  },
  bursts: { iris: 0.44 },
  burst(fx, g, e, f) {
    const y = ground(g, e)
    // Only the live warning fills the floor. Lift the old one into the air.
    const r = e.r
    for (let i = 0; i < 24; i++) {
      const a = (tau * i) / 24
      const x = e.x + r * Math.sin(a),
        z = e.z + r * Math.cos(a)
      fx.line(x, y, z, 0, (1 - f) * (i % 2 ? 1.3 : 2.2), 0, 0.09 * (1 - f), ink)
    }
  },
} satisfies BossLook<'overprint', 'iris'>
