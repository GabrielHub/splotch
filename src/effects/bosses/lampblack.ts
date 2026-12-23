// Lampblack: two eyes in the dark, the snuffer coming down on a lamp, the
// flame that fights back, and the line it is about to lunge along.
import { ground } from '../../collision'
import { gaze } from '../../creatures/lampblack'
import type { Footprint } from '../../footprint'
import { LAMP } from '../../systems/courts'
import { AIM, CAUGHT, GULP, LAMPBLACK, LUNGE, SMOTHER } from '../../systems/bosses/lampblack'
import { paced } from '../../systems/bosses/kit'
import { glowing, lit } from '../../systems/lamps'
import { layout } from '../../terrain'
import { alert, hash, pale, saturate, tau } from '../draw'
import type { BossLook } from './index'
import { telegraph } from './lanes'
import { impact, opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'b', turn: 0 }
const amber = '#ffb347'
const soot = '#2b2434'

export const lampblackLook = {
  draw(fx, g, boss) {
    const m = fx.magic
    const t = fx.clock
    const k = boss.lampblack
    const s = boss.scale
    const facing = Math.atan2(boss.dx, boss.dz) + gaze.turn
    const dx = Math.sin(facing),
      dz = Math.cos(facing)
    if (k.state === CAUGHT) opened(fx, boss, 1.1)
    else {
      // The eyes carry across an unlit room, and shut now and then.
      const open = saturate(24 * Math.abs(Math.sin(t * 0.55 + 0.4)) - 0.6)
      const fierce = k.state === AIM || k.state === LUNGE ? 1.5 : 1
      for (const side of [-1, 1])
        m.stamp(
          'glow',
          boss.x + (dx * 0.5 + dz * side * 0.16) * s,
          boss.y + 1.75 * s,
          boss.z + (dz * 0.5 - dx * side * 0.16) * s,
          0.34 * fierce * s,
          fierce > 1 ? alert : amber,
          0.85 * open,
        )
    }
    // Soot comes off it wherever it goes.
    for (let i = 0; i < (fx.high ? 7 : 3); i++) {
      const u = t * 0.7 + i / 7
      const q = u % 1,
        a = i * 2.4 + Math.floor(u) * 1.7
      m.stamp(
        'smoke',
        boss.x + Math.cos(a) * s * (0.4 + 0.3 * q) - boss.vx * q * 0.16,
        boss.y + (0.2 + 1.1 * q) * s,
        boss.z + Math.sin(a) * s * (0.4 + 0.3 * q) - boss.vz * q * 0.16,
        (0.7 + 0.5 * q) * s * 0.7,
        soot,
        0.6 * Math.sin(Math.PI * q),
        q,
        i,
      )
    }
    if (k.state === AIM) {
      const f = saturate(1 - k.clock / paced(g, LAMPBLACK.aim))
      telegraph(fx, boss.x, ground(g, boss), boss.z, k.x, ground(g, k), k.z, f, LAMPBLACK.lunge.width)
    }
    if (k.state === SMOTHER) {
      const f = saturate(1 - k.clock / paced(g, LAMPBLACK.smother.seconds))
      m.circle(k.x, k.z, 0, LAMPBLACK.smother.r, alert, 0.4 + 0.6 * f, f)
      const lamp = layout(g).lamps[k.lamp - 1]
      // Over bare floor or a dark lamp there is no flame to feed.
      if (!lamp || !lit(g, lamp)) return
      // The flame swells with every bit of Fire and Spark it is fed.
      const y = ground(g, k) + LAMP.h
      const heat = 0.25 + 0.75 * k.flare
      m.stamp('glow', k.x, y + 0.7, k.z, 1.4 + 3.4 * k.flare, amber, 0.5 * heat)
      for (let i = 0; i < 5; i++) {
        const q = (t * 1.6 + i / 5) % 1
        m.stamp(
          'ember',
          k.x + 0.4 * Math.sin(i * 2.4 + t * 3),
          y + 0.2 + q * (0.7 + 2 * k.flare),
          k.z + 0.3 * Math.cos(i * 2.4 + t * 2),
          (0.5 + 1.1 * k.flare) * (1 - q),
          i % 2 ? amber : '#fff0b8',
          heat,
          q,
          i,
        )
      }
      if (k.flare) {
        m.circle(k.x, k.z, LAMP.w * 0.85, LAMP.w * 0.85 + 0.9 * k.flare, amber, 0.9, 1)
        fx.light(k.x, y + 1, k.z, amber, 24 * k.flare)
      }
    }
    if (k.state === GULP) {
      const f = saturate(1 - k.clock / paced(g, LAMPBLACK.gulp))
      const h = boss.y + 1.4 * s
      for (const b of layout(g).lamps) {
        if (!lit(g, b)) continue
        for (let i = 0; i < 9; i++) {
          const q = (t * 1.5 + i / 9) % 1,
            e = q * q
          const y = b.h + 0.6 + (h - b.h - 0.6) * e + Math.sin(Math.PI * q) * 1.6
          m.stamp(
            'ember',
            b.x + (boss.x - b.x) * e,
            y,
            b.z + (boss.z - b.z) * e,
            0.9 * (1 - 0.6 * q) * (0.4 + f),
            amber,
            0.95,
            q,
            i,
          )
        }
      }
      if (glowing(g)) m.stamp('glow', boss.x, h, boss.z, (0.8 + 1.6 * f) * s, amber, 0.5 * f)
    }
  },
  bursts: { lunge: 0.45, flare: 1.1 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    if (e.kind === 'lunge') {
      // What it leaves behind along the lane: torn soot.
      for (let i = 0; i < 9; i++) {
        const u = i / 8
        const life = saturate(fade * 1.5 - u * 0.4)
        m.stamp(
          'smoke',
          e.x + e.dx * e.r * u,
          e.y + 1 + hash(i + e.id),
          e.z + e.dz * e.r * u,
          2 * life,
          soot,
          0.85 * life,
          f,
          e.id + i,
        )
        fx.line(
          e.x + e.dx * e.r * u + e.dz * (hash(i) - 0.5) * 2,
          e.y + 0.5 + hash(i * 3) * 2,
          e.z + e.dz * e.r * u - e.dx * (hash(i) - 0.5) * 2,
          e.dx * 2,
          0,
          e.dz * 2,
          0.07 * life,
          pale,
        )
      }
      return
    }
    // The lamp goes up like a struck match.
    impact(fx, g, { ...e, r: 3 }, f, amber, 6)
    m.stamp('flash', e.x, e.y + 1, e.z, 9 * fade, pale, saturate(1 - f * 3), f, e.id, 0.2)
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16 + e.id
      const l = 1 + 4.4 * Math.sqrt(f)
      fx.line(
        e.x + Math.cos(a) * l,
        e.y + 0.6 + 1.6 * f,
        e.z + Math.sin(a) * l,
        Math.cos(a) * 2.4 * fade,
        0.8 * fade,
        Math.sin(a) * 2.4 * fade,
        0.17 * fade,
        i % 2 ? '#fff0b8' : amber,
      )
    }
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r
    m.mark('wave', shape, 0.4 + 0.9 * f, amber, fade)
    if (f < 0.7) fx.light(e.x, e.y + 1.4, e.z, amber, 60 * (1 - f / 0.7))
  },
} satisfies BossLook<'lampblack', 'lunge' | 'flare'>
