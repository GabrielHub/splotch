// Kiln's heat, white-hot glaze, firing telegraph and quench. Drawn from the
// replicated heat and firing timer, the live Water pools and its events.
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import { KILN, firingTime, shelter } from '../../systems/bosses/kiln'
import { alert, hash, pale, saturate, tau } from '../draw'
import type { BossLook } from './index'
import { drawLanes, laneBurst } from './lanes'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'bb', turn: 0 }
const ember = '#ff5a1f'
const white = '#fff3d6'
const water = '#00C9FF'
const steam = '#8b9aab'
// The closing front starts at the rim of the floor.
const RIM = 15

export const kilnLook = {
  draw(fx, g, boss) {
    const { heat, firing, shock } = boss.kiln
    if (boss.kiln.vent) drawLanes(fx, g, boss, boss.kiln.vent)
    const m = fx.magic
    const t = fx.clock
    const hot = heat >= KILN.white
    const floor = ground(g, boss)
    const s = boss.scale
    // The firebox door faces the way the furnace walks.
    const dx = boss.x + boss.dx * 0.55 * s,
      dy = boss.y + 0.75 * s,
      dz = boss.z + boss.dz * 0.55 * s
    const throb = 0.8 + 0.2 * Math.sin(t * (hot ? 14 : 5))
    const c = hot ? white : shock > 0 ? water : ember
    m.stamp('glow', dx, dy, dz, (0.5 + 1.1 * heat) * s, c, (0.35 + 0.6 * heat) * throb)
    // Stepped ink flames lick from the chimney mouth, which stands at the
    // back of the furnace on its right and turns with it.
    const top = boss.y + 2.17 * s
    const cx = boss.x + (-0.21 * boss.dz - 0.17 * boss.dx) * s,
      cz = boss.z + (0.21 * boss.dx - 0.17 * boss.dz) * s
    for (let i = 0; i < 3; i++) {
      const lift = ((t * 1.7 + i / 3) % 1) * (0.4 + heat)
      m.stamp(
        'flame',
        cx,
        top + lift,
        cz,
        (0.25 + 0.55 * heat) * s * (1 - i * 0.2),
        c,
        heat,
        lift,
        boss.id.length + i,
      )
    }
    fx.light(dx, dy, dz, c, (6 + 34 * heat) * throb)
    // Quenched, the cracked glaze steams for as long as it stands open.
    if (shock > 0)
      for (let i = 0; i < 4; i++) {
        const q = (t * 0.6 + i / 4) % 1,
          a = i * 1.7
        const x = boss.x + Math.cos(a) * (0.4 + q) * s,
          z = boss.z + Math.sin(a) * (0.4 + q) * s
        m.stamp('smoke', x, top + 1.6 * q * s, z, (0.6 + 0.9 * q) * s, steam, 0.9 * (1 - q), q, i)
      }
    if (hot) {
      // White-hot reads from the high camera as a pale halo around its feet
      // and a glow over the whole body that throbs at the model's slow rate.
      const beat = 0.5 + 0.5 * Math.sin(t * 7)
      shape.x = boss.x
      shape.z = boss.z
      shape.r = 1.1 * s
      shape.spell = 'bb'
      m.mark('wave', shape, 1 + 0.15 * Math.sin(t * 9), white, 0.75)
      m.stamp('flash', dx, dy, dz, 1.2 * s, white, 0.45 * throb, 0, 0, t)
      m.stamp('glow', boss.x, boss.y + 1.1 * s, boss.z, 2.6 * s, white, 0.35 + 0.35 * beat)
      fx.light(boss.x, boss.y + 1.4 * s, boss.z, white, 18 + 22 * beat)
    }
    if (firing <= 0) return
    const f = saturate(1 - firing / firingTime(g.difficulty))
    // The whole floor is in the blast, and a front closes on the furnace.
    shape.x = boss.x
    shape.z = boss.z
    shape.r = KILN.reach
    shape.spell = 'bb'
    m.mark('danger', shape, 1, alert, 0.3 + 0.45 * f, f)
    const front = Math.max(0.4, RIM * (1 - f))
    fx.ring.put(boss.x, floor + 0.09, boss.z, front, 1, front, alert)
    m.stamp('glow', cx, top, cz, (0.6 + 0.8 * f) * s, white, 0.5 + 0.4 * f)
    // Only a live Water pool is safe. Each stands out in the same outline the rule uses.
    const pulse = 0.75 + 0.25 * Math.sin(t * 8)
    for (let i = 0; i < g.fields.length; i++) {
      const p = g.fields[i]
      if (!shelter(p, g.time)) continue
      m.mark('sanctuary', p, 1, water, pulse, f, p.id)
      m.stamp('glow', p.x, ground(g, p) + 0.3, p.z, p.r * 1.2, water, 0.5 * pulse)
    }
  },
  bursts: { quench: 1.4, firing: 1.2, vent: 0.61 },
  burst(fx, g, e, f) {
    if (e.kind === 'vent') return laneBurst(fx, e, f)
    const m = fx.magic
    const floor = ground(g, e)
    const fade = 1 - f
    shape.x = e.x
    shape.z = e.z
    shape.spell = e.kind === 'quench' ? 'x' : 'bb'
    if (e.kind === 'quench') {
      // Water meets white-hot glaze: a column of steam and a cold ring.
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + e.id,
          d = (0.6 + 1.6 * hash(e.id + i)) * (0.4 + Math.sqrt(f)) * e.r
        const y = e.y + 1.5 + f * (3 + i * 0.4)
        m.stamp(
          'smoke',
          e.x + Math.cos(a) * d,
          y,
          e.z + Math.sin(a) * d,
          (1.2 + 2.6 * f) * e.r * 0.6,
          steam,
          fade,
          f,
          e.id + i,
        )
      }
      shape.r = e.r * 1.4
      m.mark('wave', shape, 0.6 + 2.4 * f, water, fade)
      m.mark('foam', shape, 0.8 + 1.2 * f, water, fade * 0.8, f, e.id)
      m.stamp('flash', e.x, e.y, e.z, 4 * e.r, pale, saturate(1 - f * 5), f, e.id, 0.4)
      m.stamp('flash', e.x, e.y, e.z, 4 * e.r, water, saturate(1 - f * 4), f, e.id, -0.7)
      if (f < 0.4) fx.light(e.x, e.y + 1, e.z, water, 40 * (1 - f / 0.4))
      return
    }
    if (!e.charge) {
      // The telegraph opens with a roar from the firebox.
      shape.r = 2
      m.mark('wave', shape, 0.5 + 3 * f, alert, fade)
      m.stamp('flash', e.x, e.y + 0.5, e.z, 5, white, saturate(1 - f * 4), f, e.id, 0.2)
      return
    }
    // The blast rolls out over the whole floor.
    shape.r = RIM
    m.mark('wave', shape, 0.1 + 1.1 * f, ember, fade)
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12 + e.id,
        d = RIM * (0.1 + 0.9 * f)
      m.stamp(
        'flame',
        e.x + Math.cos(a) * d,
        floor + 0.5,
        e.z + Math.sin(a) * d,
        1.4 * fade + 0.3,
        ember,
        fade,
        f,
        e.id + i,
      )
    }
    m.stamp('flash', e.x, e.y + 1, e.z, 9, white, saturate(1 - f * 3), f, e.id)
    if (f < 0.5) fx.light(e.x, e.y + 2, e.z, ember, 90 * (1 - f / 0.5))
  },
} satisfies BossLook<'kiln', 'quench' | 'firing' | 'vent'>
