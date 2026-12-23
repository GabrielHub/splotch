// The thread that sews a loose floor together. It lies flat across the
// folds, runs out as the pages part and sings when they pull it tight.
import { EffectDraw, pale } from './draw'
import type { Game } from '../model'
import { offsets, shaking } from '../pages'
import { THREAD } from '../floorPages'
import { key, layout } from '../terrain'

const PLACES = [2.2, 5.2, 8.2, 11.2]
// How far apart its two ends can be before it is taut.
const SLACK = 3.4
const BENDS = 5

// `offset` is how far the floor under a point has fallen as the tower moves.
export function drawSeams(fx: EffectDraw, g: Game, offset: (x: number, z: number) => number) {
  const map = layout(g)
  const { pages } = map
  if (!pages) return
  const off = pages.whole ? offsets() : pages.off
  const rattle = g.shift ? shaking(g.shift) : 0
  const t = fx.clock
  for (let side = 0; side < 2; side++)
    for (const place of PLACES)
      for (const way of [-1, 1]) {
        const along = way * place
        // One end on each side of the fold, a little out of step.
        const a = { u: -0.5, v: along - 0.32 },
          b = { u: 0.5, v: along + 0.32 }
        const [p, q] = [a, b].map(({ u, v }) => {
          const hx = pages.x + (side ? v : u),
            hz = pages.z + (side ? u : v)
          if (!map.tiles.has(key(2 * Math.round(hx / 2), 2 * Math.round(hz / 2)))) return
          const k = ((side ? v : u) > 0 ? 1 : 0) + ((side ? u : v) > 0 ? 2 : 0)
          return { x: hx + off[k * 2], z: hz + off[k * 2 + 1] }
        })
        if (!p || !q) continue
        const floor = offset(2 * Math.round(p.x / 2), 2 * Math.round(p.z / 2))
        if (floor < -40) continue
        const dx = q.x - p.x,
          dz = q.z - p.z
        const span = Math.hypot(dx, dz)
        const pull = Math.min(1, Math.max(0, (span - SLACK) / 3))
        const apart = Math.min(1, Math.max(0, (span - 1.3) / 1))
        const sag = apart * Math.max(0, SLACK - span) * 0.55
        const hum = (0.05 * pull + 0.03 * rattle) * Math.sin(t * 60 + place * 3)
        const width = 0.075 - 0.03 * pull
        let x = p.x,
          y = floor + 0.05,
          z = p.z
        for (let i = 1; i <= BENDS; i++) {
          const f = i / BENDS
          const nx = p.x + dx * f,
            nz = p.z + dz * f
          const ny = floor + 0.05 - (sag - hum) * 4 * f * (1 - f)
          fx.line(x, y, z, nx - x, ny - y, nz - z, width, pull > 0.75 ? pale : THREAD)
          x = nx
          y = ny
          z = nz
        }
        for (const end of [p, q]) fx.chip.put(end.x, floor + 0.05, end.z, 0.09, 0.05, 0.09, '#2a2230')
      }
}
