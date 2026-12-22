// Thicket's garden, and the vines that sweep the court around it. Each pod draws the exact ground its bloom will root,
// filling as it ripens, and a vine to Thicket carries a bead of sap that
// arrives as the pod blooms. A bloom bursts into flowers and pours sap home.
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import { bloomShape, THICKET, vineBearing, vineTip } from '../../systems/bosses/thicket'
import { paced } from '../../systems/bosses/kit'
import { telegraph } from './lanes'
import { alert, rot, saturate, segment, tau, up, type EffectDraw } from '../draw'
import type { Game, Point } from '../../model'
import type { Boss } from '../../systems/bosses/kit'
import type { BossLook } from './index'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'a', turn: 0 }
const at: Point = { x: 0, z: 0 }
const sap = '#69E52C'
const bead = '#dcff8a'
// Past this ripeness the warning turns to danger red.
const LATE = THICKET.late

// A sagging vine from (x, z) toward (tx, tz), on the ground at both ends.
function vine(g: Game, x: number, z: number, tx: number, tz: number, lift: number) {
  const last = segment.length - 1
  for (let i = 0; i <= last; i++) {
    const q = i / last
    at.x = x + (tx - x) * q
    at.z = z + (tz - z) * q
    segment[i].set(at.x, ground(g, at) + 0.12 + Math.sin(q * Math.PI) * lift, at.z)
  }
  return segment
}

// A thick, thorned vine on the exact line the rule tests. Held still it is a
// warning lane with sparks running the way it will turn. Moving, it drags a
// few fading copies behind it, so its direction reads at a glance.
const thorn = '#2c9c43'
function sweep(fx: EffectDraw, g: Game, boss: Boss<'thicket'>) {
  const t = boss.thicket
  const m = fx.magic
  const way = t.way === 1 ? 1 : -1
  for (let i = 0; i < t.vines; i++) {
    const bearing = vineBearing(t.turn, i, t.vines)
    const end = vineTip(g, boss, bearing)
    const ex = end.x,
      ez = end.z
    const y = ground(g, boss)
    if (t.warn > 0) {
      const f = saturate(1 - t.warn / paced(g, THICKET.warn))
      telegraph(fx, boss.x, y, boss.z, ex, y, ez, f, THICKET.width)
      for (let j = 1; j <= 4; j++) {
        const d = 3 + j * 2.1,
          a = bearing + way * ((fx.clock * 0.9) % 1) * 0.42
        m.stamp('glow', boss.x + Math.sin(a) * d, y + 0.35, boss.z + Math.cos(a) * d, 0.55, alert, 0.85)
      }
    } else {
      m.lane(boss.x, boss.z, ex, ez, THICKET.width, alert, 1)
      for (let k = 1; k <= 3; k++) {
        const a = bearing - way * k * 0.075
        const reach = Math.hypot(ex - boss.x, ez - boss.z)
        const line = vine(g, boss.x, boss.z, boss.x + Math.sin(a) * reach, boss.z + Math.cos(a) * reach, 0.35)
        m.strip(line, 0.3, thorn, 0.34 - 0.09 * k, true, 'leaf')
      }
    }
    const lift = t.warn > 0 ? 1.1 : 0.45
    const line = vine(g, boss.x, boss.z, ex, ez, lift)
    m.strip(line, 0.52, thorn, 1, true, 'leaf')
    m.strip(line, 0.2, sap, 0.9, true, 'leaf')
    for (let j = 1; j < line.length; j++) {
      const p = line[j]
      const s = 0.3 * (1 - (0.5 * j) / line.length)
      fx.crystal.put(
        p.x,
        p.y + 0.22,
        p.z,
        0.1,
        s * 1.7,
        0.1,
        '#f7ffd0',
        rot.setFromAxisAngle(up, bearing + j),
      )
      fx.chip.put(p.x, p.y, p.z, s, s, s, thorn)
    }
    m.stamp('glow', ex, y + 0.5, ez, 0.9, '#ff459a', 0.8)
  }
}

export const thicketLook = {
  draw(fx, g, boss, props) {
    const m = fx.magic
    sweep(fx, g, boss)
    for (const p of props) {
      const fill = p.prop.fill
      const late = fill >= LATE
      const c = late ? alert : sap
      // The rim lies on the footprint the bloom roots, filling to the moment it blooms.
      bloomShape(p, shape)
      m.mark('danger', shape, 1, c, 0.62 + 0.38 * fill, fill, Number(p.id.slice(4)))
      if (late) m.mark('roots', shape, 0.9, sap, 0.5 * saturate((fill - LATE) / (1 - LATE)), fill)
      // Sap runs up the vine toward Thicket as the pod ripens.
      const line = vine(g, p.x, p.z, boss.x, boss.z, 0.7)
      m.strip(line, 0.09 + 0.06 * fill, sap, 0.35 + 0.4 * fill, false, 'leaf')
      const tip = line[Math.min(line.length - 1, Math.floor(fill * line.length))]
      m.stamp('glow', tip.x, tip.y, tip.z, 0.28 + 0.2 * fill, bead, 0.55 + 0.4 * fill)
      // The bulb lights from within as it swells.
      const y = p.y + 1.1 * p.scale
      m.stamp('glow', p.x, y, p.z, 0.4 + 0.9 * fill, late ? '#fff38a' : bead, 0.25 + 0.55 * fill)
      if (late) fx.light(p.x, y, p.z, '#c8ff6a', 6 * fill)
    }
  },
  bursts: { bloom: 1.1, lash: 0.4 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    if (e.kind === 'lash') {
      m.stamp('flash', e.x, e.y, e.z, 2.6 * fade, bead, fade, f, e.id, Math.atan2(e.dx, e.dz))
      for (let i = -2; i <= 2; i++)
        fx.line(
          e.x,
          e.y + i * 0.14,
          e.z,
          e.dx * 2.2 * f,
          i * 0.2,
          e.dz * 2.2 * f,
          0.05 * fade,
          i % 2 ? sap : bead,
        )
      return
    }
    bloomShape(e, shape)
    m.mark('wave', shape, 0.35 + 0.75 * f, sap, fade)
    m.mark('roots', shape, 1, sap, 0.8 * fade, f)
    const y = ground(g, e)
    if (f < 0.35) {
      const pop = 1 - f / 0.35
      m.stamp('flash', e.x, y + 0.6, e.z, 3.4 * pop, '#f4ffd0', 0.9)
      m.stamp('glow', e.x, y + 0.8, e.z, e.r * pop, bead, 0.8 * pop)
      fx.light(e.x, y + 1, e.z, '#b6ff6a', 26 * pop)
    }
    // The bulb splits into tendrils that lash out to the edge of the root.
    for (let j = 0; j < 6; j++) {
      const a = (j * tau) / 6 + e.id * 0.7
      for (let i = 0; i < segment.length; i++) {
        const v = i / (segment.length - 1),
          d = e.r * v * saturate(f * 2.5),
          bend = a + v * 1.1
        at.x = e.x + Math.sin(bend) * d
        at.z = e.z + Math.cos(bend) * d
        segment[i].set(at.x, ground(g, at) + 0.15 + Math.sin(v * Math.PI) * 0.9 * fade, at.z)
      }
      m.strip(segment, 0.16 * fade + 0.04, sap, fade, true, 'leaf')
    }
    // Blossoms spring up across the rooted ground.
    const grow = saturate(f * 3) * fade
    for (let i = 0; i < 9; i++) {
      const a = (i * tau) / 9 + e.id,
        d = e.r * (0.3 + 0.6 * ((i * 0.618) % 1))
      at.x = e.x + Math.sin(a) * d
      at.z = e.z + Math.cos(a) * d
      const s = 0.55 * grow
      ;(i % 3 ? fx.grasses : fx.flowers).put(
        at.x,
        ground(g, at),
        at.z,
        s,
        s * 0.7,
        s,
        '#ffffff',
        rot.setFromAxisAngle(up, a),
      )
    }
    // Sap pours home along the vine.
    const boss = fx.actorById.get(e.owner)
    if (!boss) return
    const line = vine(g, e.x, e.z, boss.x, boss.z, 0.7 * fade)
    m.strip(line, 0.2 * fade, sap, fade, true, 'leaf')
    const tip = line[Math.min(line.length - 1, Math.floor(saturate(f * 1.6) * line.length))]
    m.stamp('glow', tip.x, tip.y, tip.z, 0.7, bead, fade)
  },
} satisfies BossLook<'thicket', 'bloom' | 'lash'>
