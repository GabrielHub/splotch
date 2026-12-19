// Dynamo's shield arcs, beam telegraphs and overload, from the replicated
// boss row and its pylons. The beam lines run through the same circuit and
// width as the rule, so the warning covers exactly the floor that is hit.
import { paced } from '../../systems/bosses/kit'
import { beams, circuit, DYNAMO } from '../../systems/bosses/dynamo'
import { enemies } from '../../enemies'
import type { Footprint } from '../../footprint'
import { alert, hash, pale, path, saturate, tau } from '../draw'
import type { EffectDraw } from '../draw'
import type { BossLook } from './index'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'y', turn: 0 }
const arc = '#fff07a'
// Coil caps sit this many body scales above the floor.
const cap = 1.9
const seed = (id: string) => Number(id.slice(4)) || 0

// A line on the floor between two pylons: its exact edges in ink, a wash that
// deepens as the telegraph runs, and two sparks that meet in the middle as it fires.
function telegraph(
  fx: EffectDraw,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  f: number,
) {
  const { width } = DYNAMO.beam
  const ex = bx - ax,
    ez = bz - az
  const l = Math.hypot(ex, ez) || 1
  const nx = (-ez / l) * width,
    nz = (ex / l) * width
  for (let s = -1; s <= 1; s += 2) fx.line(ax + nx * s, ay + 0.07, az + nz * s, ex, by - ay, ez, 0.028, alert)
  for (let i = 0; i < path.length; i++) {
    const u = i / (path.length - 1)
    path[i].set(ax + ex * u, ay + 0.05 + (by - ay) * u, az + ez * u)
  }
  fx.magic.strip(path, width, alert, 0.16 + 0.42 * f * f, false, 'beam')
  const run = 0.5 * f
  for (const u of [run, 1 - run])
    fx.magic.stamp('glow', ax + ex * u, ay + 0.3, az + ez * u, 0.3 + 0.25 * f, pale, 0.9)
}

export const dynamoLook = {
  draw(fx, g, boss, props) {
    const { pylons, overload, beam } = boss.dynamo
    const m = fx.magic,
      t = fx.clock
    const head = boss.y + 1.55 * boss.scale
    // Shielded: an arc from every coil cap to the head and a pale halo.
    if (pylons > 0 && overload <= 0) {
      for (const p of props) {
        const top = p.y + cap * p.scale,
          k = seed(p.id)
        const flicker = 0.4 + 0.2 * hash(Math.floor(t * 13) + k)
        fx.bolt(p.x, top, p.z, boss.x - p.x, head - top, boss.z - p.z, arc, k, flicker)
        m.stamp('glow', p.x, top, p.z, 0.45 * p.scale, arc, 0.5)
      }
      m.stamp('glow', boss.x, head, boss.z, 1.35 * boss.scale, arc, 0.16 + 0.06 * Math.sin(t * 9))
    }
    if (beam > 0) {
      const f = saturate(1 - beam / paced(g, DYNAMO.beam.telegraph))
      const ring = circuit(props)
      for (let i = 0; i < beams(ring.length); i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length]
        telegraph(fx, a.x, a.y, a.z, b.x, b.y, b.z, f)
      }
      for (const p of ring) {
        const top = p.y + cap * p.scale
        m.stamp('glow', p.x, top, p.z, (0.5 + 0.7 * f) * p.scale, alert, 0.5 + 0.4 * f)
        if (f > 0.6) fx.light(p.x, top, p.z, arc, 6 * f)
      }
    }
    // Overloaded: the coil spits arcs and a ring closes in as the window runs out.
    if (overload > 0) {
      const left = saturate(overload / paced(g, DYNAMO.overload))
      const r = 0.53 * boss.scale + 2.6 * left
      fx.ring.put(boss.x, boss.y + 0.06, boss.z, r, 1, r, arc)
      const k = seed(boss.id) + Math.floor(t * 8) * 5
      for (let i = 0; i < 3; i++) {
        const a = tau * hash(k + i),
          reach = 0.8 + 1.2 * hash(k + i + 9)
        fx.bolt(
          boss.x,
          head,
          boss.z,
          Math.sin(a) * reach,
          -0.6 * hash(k - i),
          Math.cos(a) * reach,
          arc,
          k + i,
          0.4,
        )
      }
    }
  },
  bursts: { zap: 0.5, overload: 1.3 },
  burst(fx, g, e, f) {
    if (e.kind === 'zap') {
      const far = e.target ? fx.actorById.get(e.target) : undefined
      const top = cap * enemies.pylon.scale
      const ay = e.y + top,
        by = (far?.y ?? e.y) + top
      const ex = e.dx * e.r,
        ez = e.dz * e.r
      fx.bolt(e.x, ay, e.z, ex, by - ay, ez, arc, e.id, 2 * (1 - f))
      fx.bolt(e.x, e.y + 0.3, e.z, ex, 0, ez, pale, e.id + 7, 0.9 * (1 - f) ** 2)
      for (let i = 0; i < path.length; i++) {
        const u = i / (path.length - 1)
        path[i].set(e.x + ex * u, e.y + 0.06, e.z + ez * u)
      }
      fx.magic.strip(path, DYNAMO.beam.width * (1 - f * 0.5), arc, 0.7 * (1 - f), false, 'discharge')
      // The floor along the line is scored in ink where the discharge ran.
      const steps = Math.max(1, Math.round(e.r / 1.3))
      shape.r = DYNAMO.beam.width
      for (let i = 0; i <= steps; i++) {
        shape.x = e.x + (ex * i) / steps
        shape.z = e.z + (ez * i) / steps
        fx.magic.mark('seams', shape, 1.3, arc, 1 - f * f, f, e.id + i)
      }
      if (f < 0.4) {
        fx.light(e.x + ex / 2, e.y + 1, e.z + ez / 2, arc, 40 * (1 - f / 0.4))
        fx.light(e.x, ay, e.z, pale, 20 * (1 - f / 0.4))
      }
      return
    }
    // Overload: a shock ring and a burst of arcs from the coil.
    const floor = e.y - e.r / 2,
      head = floor + 0.78 * e.r
    shape.x = e.x
    shape.z = e.z
    shape.r = 3
    fx.magic.mark('wave', shape, 0.4 + f, arc, 1 - f, f, e.id)
    for (let i = 0; i < 6; i++) {
      const a = (tau * i) / 6 + e.id
      fx.bolt(
        e.x,
        head,
        e.z,
        Math.sin(a) * 3.2,
        floor - head,
        Math.cos(a) * 3.2,
        arc,
        e.id + i,
        1.1 * (1 - f),
      )
    }
    if (f < 0.3) fx.light(e.x, head, e.z, pale, 18 * (1 - f / 0.3))
  },
} satisfies BossLook<'dynamo', 'zap' | 'overload'>
