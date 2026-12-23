// Verdict: the weight it is about to drop, the pan that wants loading, the
// stroke of its sword and the half of the court it has given up on.
import type { Footprint } from '../../footprint'
import type { Game } from '../../model'
import { paced } from '../../systems/bosses/kit'
import { LEVEL, SENTENCE, VERDICT, WEIGHING, east, low, strokes, uneven } from '../../systems/bosses/verdict'
import { alert, exposed, hash, pale, saturate, tau, type EffectDraw } from '../draw'
import type { BossLook } from './index'
import { telegraph } from './lanes'
import { impact, opened } from './parts'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const gold = '#ffc23d'
const lead = '#3a3446'

// The half of the floor on one side, laid out in four broad strips.
function half(fx: EffectDraw, side: number, f: number) {
  const { edge } = VERDICT.sentence
  const wide = 1.55
  for (let i = 0; i < 4; i++) {
    const x = side * (edge + wide + i * 2 * wide)
    const end = Math.sqrt(Math.max(9, 14.5 ** 2 - x * x))
    fx.magic.lane(x, -end, x, end, wide, alert, f)
  }
}

// A weight in the air: a block of lead with a gold ring, turning as it falls.
function lump(fx: EffectDraw, g: Game, side: number, left: number) {
  const x = side * VERDICT.pans.x,
    z = VERDICT.pans.z
  const f = saturate(1 - left / paced(g, VERDICT.falls))
  const y = 2.2 + 13 * (1 - f * f)
  fx.magic.circle(x, z, 0, VERDICT.land.r, alert, 0.5 + 0.5 * f, f)
  fx.chip.put(x, y, z, 1.15, 1.15, 1.15, lead)
  fx.chip.put(x, y + 1, z, 0.55, 0.55, 0.55, gold)
  fx.line(x, y + 1, z, 0, 2.6 * f, 0, 0.12, pale)
}

export const verdictLook = {
  draw(fx, g, boss, props) {
    const m = fx.magic
    const t = fx.clock
    const v = boss.verdict
    if (v.state === LEVEL) {
      opened(fx, boss, 0.9)
      m.stamp('glow', boss.x, boss.y + 6.3, boss.z + 0.8, 2.6 + 0.3 * Math.sin(t * 7), exposed, 0.4)
    }
    if (v.falls > 0) lump(fx, g, v.side ? 1 : -1, v.falls)
    if (v.state === WEIGHING && v.east + v.west > 0 && uneven(v)) {
      // Light climbs out of the high pan, and a row of marks shows what is missing.
      const down = low(v) ? 1 : -1
      for (const pan of props) {
        if (east(pan) === down > 0) continue
        const y = 1.9 + Math.abs(v.tilt) * VERDICT.travel
        const pulse = 0.5 + 0.5 * Math.sin(t * 6)
        m.stamp('glow', pan.x, y, pan.z, 2.1 + 0.25 * pulse, exposed, 0.3 + 0.16 * pulse)
        for (let i = 0; i < 6; i++) {
          const q = (t * 0.7 + i / 6) % 1
          const a = i * 2.4 + t * 0.5
          const s = 0.15 * Math.sin(Math.PI * q)
          fx.star.put(
            pan.x + 1.35 * Math.cos(a),
            y + 2.4 * q,
            pan.z + 1.35 * Math.sin(a),
            s,
            s * 1.8,
            s,
            exposed,
          )
        }
        const total = Math.max(v.east, v.west),
          have = Math.min(v.east, v.west)
        const n = Math.min(12, total)
        for (let i = 0; i < n; i++) {
          const lit = (i + 0.5) / n < have / total
          const a = ((i + 0.5) / n - 0.5) * Math.PI * 1.1
          const s = lit ? 0.2 : 0.1
          fx.star.put(
            pan.x + 2.3 * Math.sin(a),
            y - 0.7,
            pan.z + 2.3 * Math.cos(a),
            s,
            s * 1.7,
            s,
            lit ? exposed : pale,
          )
        }
        fx.light(pan.x, y + 1, pan.z, exposed, 9 + 5 * pulse)
      }
    }
    if (v.cut > 0) {
      const f = saturate(1 - v.cut / paced(g, VERDICT.sword.aim))
      strokes(boss, (l) => {
        const far = VERDICT.sword.reach
        telegraph(fx, l.x, 0, l.z, l.x + l.ux * far, 0, l.z + l.uz * far, f, VERDICT.sword.width)
      })
    }
    if (v.state === SENTENCE)
      half(fx, v.side ? 1 : -1, saturate(1 - v.clock / paced(g, VERDICT.sentence.aim)))
  },
  bursts: { weigh: 0.9, poise: 1.2, cleave: 0.7, doom: 1.1 },
  burst(fx, g, e, f) {
    const m = fx.magic
    const fade = 1 - f
    if (e.kind === 'weigh') {
      if (e.heavy) {
        impact(fx, g, e, f, gold, 12)
        return
      }
      // One coin of light for each weight it counted.
      if (f > 0.55) return
      const k = f / 0.55
      const n = e.value ?? 1
      for (let i = 0; i < n; i++) {
        const s = 0.3 * (1 - k * k)
        fx.star.put(
          e.x + (i - (n - 1) / 2) * 0.55,
          e.y + 1.4 + 1.9 * Math.sqrt(k),
          e.z,
          s,
          s * 1.7,
          s,
          exposed,
        )
      }
      m.stamp('glow', e.x, e.y + 1, e.z, 1.7, exposed, 0.7 * (1 - k))
      return
    }
    if (e.kind === 'poise') {
      // The beam rings from end to end.
      const y = 4.75
      for (let i = 0; i < 26; i++) {
        const x = (i / 25 - 0.5) * 2 * VERDICT.pans.x
        const lag = saturate(f * 2.2 - Math.abs(x) / 9)
        const s = 0.26 * lag * (1 - lag) * 4 * (0.6 + 0.6 * hash(i))
        fx.star.put(x, y + 0.9 * lag * (hash(i + 9) - 0.3), e.z + 0.3, s, s * 2.2, s, i % 3 ? exposed : pale)
      }
      shape.x = e.x
      shape.z = e.z
      shape.r = e.r * (1 + 2.4 * f)
      m.mark('wave', shape, 1, exposed, 0.8 * fade)
      for (let i = 0; i < 16; i++) {
        const a = (i * tau) / 16
        const l = 1.5 + 5 * Math.sqrt(f)
        fx.line(
          e.x + Math.cos(a) * l,
          6.2 + Math.sin(a) * l,
          e.z - 0.6,
          Math.cos(a) * 2 * fade,
          Math.sin(a) * 2 * fade,
          0,
          0.16 * fade,
          i % 2 ? gold : pale,
        )
      }
      fx.light(e.x, 6.2, e.z + 3, exposed, 46 * fade)
      return
    }
    if (e.kind === 'cleave') {
      // A blade as long as the court comes down in a bright sheet and leaves its cut.
      const drop = saturate(f / 0.14)
      const life = saturate(1.25 - f * 1.4)
      for (let i = 0; i < 16; i++) {
        const u = (i + 0.5) / 16
        const x = e.x + e.dx * u * e.r,
          z = e.z + e.dz * u * e.r
        if (Math.hypot(x, z) > 15) continue
        const y = 7 * (1 - drop) * (1 - 0.4 * u)
        fx.line(x, y + 0.12, z, 0, (3.4 - 1.6 * u) * saturate(1.4 - f * 3), 0, 0.24 * life, pale)
        fx.line(x - e.dx, y + 0.12, z - e.dz, e.dx * 1.9, 0, e.dz * 1.9, 0.3 * life, i % 2 ? gold : pale)
        for (const s of [-1, 1]) {
          const d = VERDICT.sword.width * (0.4 + 1.6 * Math.sqrt(f)) * s
          const k = 0.2 * fade * (0.5 + hash(i * 3 + s + e.id))
          fx.chip.put(
            x + e.dz * d,
            0.2 + 5 * f * fade * hash(i + s),
            z - e.dx * d,
            k,
            k,
            k,
            i % 2 ? '#f6eadf' : '#cdbbe0',
          )
        }
      }
      if (f < 0.5) fx.light(e.x + e.dx * 9, 1.4, e.z + e.dz * 9, gold, 30 * (1 - 2 * f))
      return
    }
    // The whole low side is struck at once.
    for (let i = 0; i < 30; i++) {
      const x = e.dx * (1.2 + 11 * hash(i + e.id)),
        z = (hash(i * 7 + e.id) - 0.5) * 21
      if (Math.hypot(x, z) > 14) continue
      fx.line(x, 0.1, z, 0, 9 * fade * (0.5 + hash(i)), 0, 0.3 * fade * fade, i % 3 ? gold : pale)
      const s = 0.3 * fade
      fx.chip.put(x + f, 0.2 + 7 * f * fade, z, s, s, s, i % 2 ? '#f6eadf' : lead)
    }
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r
    m.mark('crack', shape, 1.1, '#1a1420', fade, f, e.id)
    fx.light(e.x, 3, e.z, gold, 60 * fade)
  },
} satisfies BossLook<'verdict', 'weigh' | 'poise' | 'cleave' | 'doom'>
