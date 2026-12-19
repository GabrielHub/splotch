import type { BossLook } from './index'
import { drawLanes, laneBurst } from './lanes'

export const monolithLook = {
  draw(fx, g, boss) {
    if (boss.monolith.rake) drawLanes(fx, g, boss, boss.monolith.rake)
    if (boss.brood && boss.brood.sent >= 0) {
      const x = boss.x + boss.dx * boss.scale * 0.95,
        z = boss.z + boss.dz * boss.scale * 0.95
      const s = 1 + 0.22 * Math.sin(fx.clock * 18)
      fx.magic.stamp('glow', x, boss.y + 1.67, z, 1.5 * s, '#ff451e', 0.87)
      fx.light(x, boss.y + 1.67, z, '#ff3611', 13 * s)
    }
  },
  bursts: { rake: 0.43 },
  burst(fx, _game, e, f) {
    laneBurst(fx, e, f)
  },
} satisfies BossLook<'monolith', 'rake'>
