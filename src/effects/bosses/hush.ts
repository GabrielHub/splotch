// Hush's staff: five ruled lines, the notes written on them with the exact
// spot each will strike, the playhead that sweeps them down, and the stolen
// notes that hang between bars. All of it can be read with the sound off.
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import type { Game } from '../../model'
import {
  BEAT,
  OPEN,
  PLAYING,
  STAFF,
  WRITING,
  TEMPO,
  noteX,
  noteZ,
  playhead,
  written,
} from '../../systems/bosses/staff'
import { HUSH, RUNE, isNote, voiceOf } from '../../systems/bosses/hush'
import { alert, hash, ink, pale, saturate, tau, type EffectDraw } from '../draw'
import type { BossLook } from './index'
import { opened } from './parts'

const black = '#120c1c'
const gold = '#ffd76a'
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const spot = { x: 0, z: 0 }
const floorAt = (g: Game, x: number, z: number) => {
  spot.x = x
  spot.z = z
  return ground(g, spot)
}
// The colors the parts come back in, in the order they return.
export const PARTS = ['x', 'b', 'a', 'y'] as const

// A solid printed note standing up off the page: head, stem and flag.
function printed(fx: EffectDraw, x: number, y: number, z: number, s: number, color: string, flag: boolean) {
  fx.core.put(x, y, z, 0.46 * s, 0.34 * s, 0.34 * s, color)
  fx.line(x + 0.4 * s, y, z, 0, 1.75 * s, 0, 0.07 * s, color)
  if (flag) fx.line(x + 0.4 * s, y + 1.72 * s, z, 0.5 * s, -0.62 * s, 0, 0.08 * s, color)
}

export const hushLook = {
  draw(fx, g, boss, props) {
    const m = fx.magic
    const t = fx.clock
    const h = boss.hush
    const now = playhead(g, h)
    if (h.state === WRITING || h.state === PLAYING) {
      // Ruled across the court from the clef's side, then wiped behind the playhead.
      const full = TEMPO[g.difficulty].write * BEAT
      const ruled = h.state === WRITING ? saturate((full - h.left) / 0.7) : 1
      const from = STAFF.left - 1.6,
        width = STAFF.step * 7 + 3.2
      const way = boss.x > 0 ? -1 : 1
      const start = way > 0 ? from : from + width
      const pieces = 9
      for (let row = 0; row < STAFF.rows; row += 2) {
        const z = h.z + ((STAFF.rows - 1) / 2 - row) * STAFF.row
        for (let i = 0; i < pieces * ruled; i++) {
          const x = start + (way * i * width) / pieces
          const y = floorAt(g, x, z) + 0.07
          fx.line(x, y, z, (way * width) / pieces, 0, 0, 0.045, black)
        }
      }
      const notes = written(h)
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i]
        const x = noteX(n),
          z = noteZ(n, h.z)
        const wait = n.at - now
        const y = floorAt(g, x, z)
        if (wait > 0) {
          // It appears as the pen passes, and hangs until its moment.
          const pen = saturate((ruled * width - Math.abs(x - start)) * 0.8)
          if (!pen) continue
          const due = saturate(1 - wait / full)
          m.circle(x, z, 0, STAFF.r, alert, (0.3 + 0.7 * due) * pen, due)
          const drop = saturate(1 - wait / 0.16)
          const high = 2.3 + 0.12 * Math.sin(t * 3 + i)
          printed(
            fx,
            x,
            y + 0.35 + high * (1 - drop * drop),
            z,
            pen * 1.05,
            n.second ? '#4b2a72' : black,
            n.column % 2 === 1,
          )
        } else if (wait > -0.45) {
          const f = -wait / 0.45,
            fade = 1 - f
          shape.x = x
          shape.z = z
          shape.r = STAFF.r
          shape.spell = 'ink'
          m.mark('wave', shape, 0.6 + 0.8 * f, black, fade)
          m.stamp('flash', x, y + 0.4, z, 3.2, pale, saturate(1 - f * 4), f, i, 0.3)
          for (let j = 0; j < 5; j++) {
            const a = j * 2.4 + i,
              d = STAFF.r * (0.3 + f)
            fx.chip.put(
              x + Math.cos(a) * d,
              y + 0.2 + 5 * f * fade * (0.5 + hash(i * 5 + j)),
              z + Math.sin(a) * d,
              0.2 * fade,
              0.13 * fade,
              0.16 * fade,
              black,
            )
          }
        }
      }
      if (h.state === PLAYING) {
        // Where the music has got to. A canon has a second one behind it.
        for (const late of h.fury ? [0, 4] : [0]) {
          const column = (now * 2) / BEAT - late
          if (column < -0.4 || column > 7.6) continue
          const x = way > 0 ? STAFF.left + column * STAFF.step : STAFF.left + (7 - column) * STAFF.step
          const top = h.z - STAFF.row * 5,
            y = floorAt(g, x, h.z)
          fx.line(x, y + 0.12, top, 0, 0, STAFF.row * 10, 0.07, gold)
          for (const z of [top, top + STAFF.row * 10]) m.stamp('glow', x, y + 0.4, z, 0.8, gold, 0.9)
        }
      }
    }
    for (const p of props) {
      if (!isNote(p.kind)) continue
      const c = ink(RUNE[voiceOf(p.kind)])
      const pulse = 0.5 + 0.5 * Math.sin((h.song * tau) / BEAT)
      m.circle(p.x, p.z, 1.0, 1.24 + 0.12 * pulse, c, 0.8 + 0.2 * pulse, 1)
      m.stamp('glow', p.x, p.y + 1.5, p.z, 1.3 + 0.25 * pulse, c, 0.4)
      // A thread back to whoever took it.
      if (h.state !== OPEN)
        for (let i = 0; i < 6; i++) {
          const q = (i / 6 + t * 0.35) % 1
          m.stamp(
            'glow',
            p.x + (boss.x - p.x) * q,
            1.4 + 1.6 * Math.sin(Math.PI * q),
            p.z + (boss.z - p.z) * q,
            0.16,
            c,
            0.55 * (1 - q),
          )
        }
    }
    const s = boss.scale
    // The parts already won back circle its head.
    for (let i = 0; i < h.voices; i++) {
      const a = t * 0.9 + (i * tau) / HUSH.parts
      const x = boss.x + Math.cos(a) * 1.25 * s,
        z = boss.z + Math.sin(a) * 0.8 * s
      printed(fx, x, boss.y + 1.9 * s, z, 0.8, ink(PARTS[i]), true)
      m.stamp('glow', x, boss.y + 1.9 * s, z, 0.9, ink(PARTS[i]), 0.5)
    }
    if (h.state === OPEN) {
      opened(fx, boss, 1.1)
      for (let i = 0; i < 6; i++) {
        const q = (t * 0.7 + i / 6) % 1,
          a = i * 1.9
        printed(
          fx,
          boss.x + Math.cos(a) * (0.6 + q) * s,
          boss.y + (0.6 + 2 * q) * s,
          boss.z + Math.sin(a) * (0.6 + q) * s,
          0.55 * (1 - q),
          ink(PARTS[i % 4]),
          i % 2 > 0,
        )
      }
    }
  },
  bursts: { ring: 0.8, chord: 1.1, voice: 1.8 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    const y = ground(g, e)
    if (e.kind === 'ring') {
      const c = ink(e.spell)
      for (const late of [0, 0.18, 0.36]) {
        const q = saturate(f * 1.5 - late)
        if (!q || q >= 1) continue
        const r = 0.5 + q * 3
        fx.ring.put(e.x, y + 1.3, e.z, r, 1, r, c)
      }
      m.stamp('flash', e.x, y + 1.4, e.z, 5 * fade, pale, saturate(1 - f * 3), f, e.id)
      printed(fx, e.x, y + 1.4 + 5 * f, e.z, 1.2 * fade, c, true)
      if (f < 0.5) fx.light(e.x, y + 1.6, e.z, c, 44 * (1 - f * 2))
      return
    }
    // The silence breaks: rings of every color roll out over the whole court.
    const reach = e.kind === 'voice' ? 22 : 9
    for (let i = 0; i < PARTS.length; i++) {
      const q = saturate(f * 1.35 - i * 0.08)
      if (!q || q >= 1) continue
      const r = 1 + reach * (1 - (1 - q) ** 2)
      const c = e.kind === 'voice' ? ink(PARTS[(e.value ?? 1) - 1]) : ink(PARTS[i])
      fx.ring.put(e.x, y + 0.25 + i * 0.12, e.z, r, 1, r, i % 2 ? pale : c)
    }
    m.stamp('flash', e.x, y + e.y, e.z, 9 * fade, pale, saturate(1 - f * 3), f, e.id)
    if (f < 0.6) fx.light(e.x, y + 2.5, e.z, gold, 60 * (1 - f / 0.6))
  },
} satisfies BossLook<'hush', 'ring' | 'chord' | 'voice'>
