// Hellbox: the mark it will land on with its shadow closing in, the wave of
// type that each landing drives through the floor, and the heat that has to
// be put into it.
import { Quaternion, Vector3 } from 'three'
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import { HELLBOX, ringRadius } from '../../systems/bosses/hellbox'
import { paced } from '../../systems/bosses/kit'
import type { Game } from '../../model'
import { alert, hash, pale, saturate, type EffectDraw } from '../draw'
import type { BossLook } from './index'
import { impact, opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const brass = '#ffb347'
const hot = '#ff6a1f'
const cold = '#6fe6ff'
const steam = '#8b9aab'
const lead = '#dfe5f2'

const up = new Vector3(0, 1, 0)
const facing = new Quaternion()
// Rows of type stand up out of the slabs as the ring reaches them and drop
// back behind it. A row keeps its place, so the wave moves and the blocks don't.
function rows(fx: EffectDraw, g: Game, x: number, z: number, r: number, heat: number) {
  for (let ring = Math.max(2, Math.round(r) - 1); ring <= Math.round(r) + 1; ring++) {
    const lift = 1 - Math.abs(ring - r) / 1.1
    if (lift <= 0) continue
    const n = Math.floor((Math.PI * 2 * ring) / 1.45)
    for (let i = 0; i < n; i++) {
      const a = ((i + (ring % 2) * 0.5) / n) * Math.PI * 2
      shape.x = x + Math.cos(a) * ring
      shape.z = z + Math.sin(a) * ring
      if (Math.hypot(shape.x, shape.z) > 15) continue
      const wide = 0.52 + 0.22 * hash(ring * 31 + i)
      const h = lift * (0.62 + 0.5 * hash(ring * 17 + i))
      const y = ground(g, shape)
      facing.setFromAxisAngle(up, -a + (hash(i + ring) - 0.5) * 0.5)
      fx.type.put(shape.x, y + h / 2, shape.z, wide, h, wide, '#3a3d50', facing)
      fx.type.put(
        shape.x,
        y + h,
        shape.z,
        wide * 0.78,
        0.1,
        wide * 0.78,
        heat > 0.4 ? '#ff8b33' : lead,
        facing,
      )
    }
  }
}

export const hellboxLook = {
  draw(fx, g, boss) {
    const m = fx.magic
    const t = fx.clock
    const k = boss.hellbox
    if (k.leap > 0) {
      const f = saturate(1 - k.leap / paced(g, HELLBOX.leap))
      m.circle(k.x, k.z, 0, HELLBOX.slam.r, alert, 0.5 + 0.5 * f, f)
    }
    for (const age of [k.near, k.far]) {
      if (!age) continue
      const r = ringRadius(age)
      const fade = saturate((HELLBOX.ring.reach - r) / 4)
      // The band drawn is the band that hurts.
      m.circle(
        k.ox,
        k.oz,
        Math.max(0, r - HELLBOX.ring.width),
        r + HELLBOX.ring.width,
        alert,
        0.35 + 0.65 * fade,
        1,
      )
      rows(fx, g, k.ox, k.oz, r, k.heat)
    }
    const s = boss.scale
    if (k.open > 0) {
      opened(fx, boss, 1.1)
      for (let i = 0; i < 4; i++) {
        const q = (t * 0.6 + i / 4) % 1,
          a = i * 1.7
        m.stamp(
          'smoke',
          boss.x + Math.cos(a) * (0.4 + q) * s,
          boss.y + (1.2 + 1.7 * q) * s,
          boss.z + Math.sin(a) * (0.4 + q) * s,
          (0.6 + 0.9 * q) * s,
          steam,
          0.8 * (1 - q),
          q,
          i,
        )
      }
      m.stamp('glow', boss.x, boss.y + 1.1 * s, boss.z, 1.8 * s, cold, 0.4)
      return
    }
    if (k.heat < 0.08) return
    const ready = k.heat >= HELLBOX.hot
    const throb = 0.8 + 0.2 * Math.sin(t * (ready ? 13 : 5))
    m.stamp(
      'glow',
      boss.x,
      boss.y + 0.9 * s,
      boss.z,
      (1 + 1.1 * k.heat) * s,
      ready ? '#ffd9a0' : hot,
      0.55 * k.heat * throb,
    )
    fx.light(boss.x, boss.y + s, boss.z, hot, 30 * k.heat * throb)
    for (let i = 0; i < 4; i++) {
      const q = (t * 1.1 + i / 4) % 1,
        a = i * 1.9 + Math.floor(t * 1.1 + i / 4)
      m.stamp(
        'ember',
        boss.x + Math.cos(a) * s * 0.9,
        boss.y + (0.4 + 2 * q) * s,
        boss.z + Math.sin(a) * s * 0.9,
        0.7 * s * (1 - q),
        hot,
        k.heat,
        q,
        i,
      )
    }
    if (ready) {
      // The cue to change element: a cool ring against all that orange.
      const beat = (t * 1.2) % 1
      m.circle(boss.x, boss.z, s * 1.2, s * (1.45 + 0.3 * beat), cold, 1 - beat * 0.6, 1)
    }
  },
  bursts: { stamp: 0.85, quench: 1.4 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    if (e.kind === 'stamp') {
      if (e.heavy) impact(fx, g, e, f, brass, 11)
      return
    }
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + e.id,
        d = (0.6 + 1.6 * hash(e.id + i)) * (0.4 + Math.sqrt(f)) * e.r
      m.stamp(
        'smoke',
        e.x + Math.cos(a) * d,
        e.y + 1 + f * (3 + i * 0.4),
        e.z + Math.sin(a) * d,
        (1.2 + 2.6 * f) * e.r * 0.6,
        steam,
        fade,
        f,
        e.id + i,
      )
    }
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r * 1.4
    m.mark('wave', shape, 0.6 + 2.4 * f, cold, fade)
    m.mark('foam', shape, 0.8 + 1.2 * f, cold, fade * 0.8, f, e.id)
    m.stamp('flash', e.x, e.y, e.z, 4 * e.r, pale, saturate(1 - f * 5), f, e.id, 0.4)
    if (f < 0.4) fx.light(e.x, e.y + 1, e.z, cold, 40 * (1 - f / 0.4))
  },
} satisfies BossLook<'hellbox', 'stamp' | 'quench'>
