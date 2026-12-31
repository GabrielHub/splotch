// Every other boss is loud. The light goes, the sound goes, and somebody comes
// down out of the dark with their back to you.
import { ground } from '../collision'
import { hash, saturate, tau } from '../effects/draw'
import type { Footprint } from '../footprint'
import type { Point } from '../model'
import { LAND } from './cues'
import { line } from './debris'
import { mix, span, type Staging } from './stage'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'ink', turn: 0 },
  at: Point = { x: 0, z: 0 }
const colors = ['#00c9ff', '#ff527f', '#ffd21f', '#54c93a', '#fff0c2']
const AWAY = 2.25

export const hush: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const down = span(t, 0.2, 3)
      body.y += 10.5 * (1 - down) + 0.1 * Math.sin(t * 1.7)
      // It takes its time turning round.
      const round = span(t, 2.3, 3.5)
      body.yaw += Math.PI * (1 - round)
      // A step out from the wall, so that its pipes have room to turn.
      const out = 0.6 * span(t, 1.9, 2.5) * (1 - span(t, LAND, 5.4))
      body.x += s.boss.dx * out
      body.z += s.boss.dz * out
      // Then it leans in, as you would to a child.
      const lean = span(t, 3.5, LAND + 0.3) * (1 - span(t, LAND + 0.55, 5.5))
      body.pitch = 0.13 * lean
      body.roll = 0.03 * Math.sin(t * 1.1) - 0.09 * lean
      rig.lamp = span(t, 3.1, 3.3)
      rig.shut = 1 - span(t, 3.1, 3.35)
      // The finger comes up last.
      rig.part = 1 - span(t, 3.35, LAND)
      s.dark = 0.86 * span(t, 0.1, 1.1) * (1 - 0.75 * span(t, LAND + 0.5, 5.6))
      s.film(
        [
          { at: 0, eye: [-1.8, 2.3, 17], look: [0, 5, 0], toEye: [-1, 2.8, 14.4], toLook: [0, 4.9, 0] },
          {
            at: 3,
            eye: [0.9, 3.9, 12],
            look: [0, 5.4, 0],
            toEye: [-0.6, 5, 9.6],
            toLook: [0, 6.6, 0],
            lens: { mm: 62 },
            toLens: 130,
          },
        ],
        [LAND + 0.55, 5.6],
      )
      // Follow it down.
      if (t < 3) s.look.y = mix(s.look.y, body.y + 5, 0.85)
    },
    paint(s, fx) {
      const { t, boss, body } = s
      const m = fx.magic
      // One light, straight down, with the dust hanging in it.
      const lit = span(t, 0.5, 1.6) * (1 - span(t, LAND + 0.5, 5.4))
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < line.length; j++)
          line[j].set(boss.x + (i - 1) * 0.7, 14 - (14 * j) / (line.length - 1), boss.z)
        m.strip(line, 3.6 - i * 0.5, '#fff0c2', 0.13 * lit, false, 'beam')
      }
      fx.light(boss.x + boss.dx * 2.4, body.y + 5.4, boss.z + boss.dz * 2.4, '#fff0c2', 30 * lit)
      fx.spot(boss.x, 0, boss.z, 0, 14, 0, 4.6, '#fff0c2', 34 * lit)
      shape.x = boss.x
      shape.z = boss.z
      shape.r = 3.4
      m.mark('wave', shape, 1, '#fff0c2', 0.35 * lit)
      for (let i = 0; i < 40; i++) {
        const a = i * 2.4 + t * 0.13,
          d = 3.1 * Math.sqrt(hash(i)),
          h = (12 * hash(i + 2) - t * 0.35 + 24) % 12
        const k = 0.035 * lit * (0.6 + hash(i + 4))
        fx.star.put(boss.x + Math.sin(a) * d, h, boss.z + Math.cos(a) * d, k, k, k, '#fff6dc')
      }
      // The ring that takes the sound with it. No crash, only dust moving.
      const age = t - LAND
      if (age > 0 && age < 1.2) {
        shape.r = 1
        m.mark('wave', shape, 1 + 13 * (1 - (1 - age / 1.2) ** 2), '#aab2ff', 0.8 * (1 - age / 1.2))
      }
    },
  },
  // It gives everything back, and there is nothing left of it when it has.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const rise = span(t, 0.2, 2.1)
      body.y += 3.4 * rise
      body.yaw += 0.4 * Math.sin(t * 1.4) * rise
      const thin = span(t, 1.75, AWAY)
      body.wide = 1 - 0.97 * thin
      body.tall = 1 + 0.75 * thin
      body.shown = t < AWAY
      rig.part = span(t, 0.15, 0.8)
      rig.sing = span(t, 0.2, 0.7)
      rig.lamp = 1 + rise
      rig.flash = 0.85 * thin
      s.dark = 0.72 * (1 - span(t, 0.7, AWAY + 0.5))
      s.film(
        [
          // The notes fly every way at once, and they are what this is about.
          {
            at: 0,
            eye: [2.2, 3, 14],
            look: [0, 4.8, 0],
            toEye: [-0.8, 3, 16.5],
            toLook: [0, 8, 0],
            lens: { stop: 8 },
          },
          {
            at: AWAY,
            eye: [-0.8, 3, 16.5],
            look: [0, 8, 0],
            toEye: [-1.4, 5, 14],
            toLook: [0, 4, 3],
            lens: { stop: 8 },
          },
        ],
        [2.5, 3.18],
      )
    },
    prop(s, _note, i, at) {
      // The stolen notes rise with it.
      at.y += 5 * span(s.t, 0.1 + i * 0.1, 1.6)
      at.wide = at.tall = 1 - span(s.t, 1.1, 1.6)
      at.shown = at.wide > 0.02
    },
    paint(s, fx, g) {
      const { t, boss, body } = s
      const m = fx.magic
      const y = body.y + 3.6
      const lit = span(t, 0.1, 0.8) * (1 - span(t, AWAY + 0.2, 3.2))
      fx.light(boss.x + boss.dx * 2, y, boss.z + boss.dz * 2, '#fff0c2', 24 + 60 * lit)
      // Each chord it lets go rolls the color back over the stone.
      for (const [i, from] of [0.1, 0.8, 1.5, 2.2].entries()) {
        const f = (t - from) / 1.3
        if (f <= 0 || f >= 1) continue
        shape.x = boss.x
        shape.z = boss.z
        shape.r = 1
        m.mark('wave', shape, 1 + 19 * (1 - (1 - f) ** 2), colors[i], 0.95 * (1 - f))
      }
      // Notes stream off it and out over the court.
      for (let i = 0; i < 44; i++) {
        const born = i < 26 ? 0.3 + (i / 26) * 1.8 : AWAY
        const age = t - born
        const life = i < 26 ? 1.5 : 1.25 + 0.4 * hash(i)
        if (age < 0 || age > life) continue
        const f = age / life
        const a = i * 2.4 + (i < 26 ? age * 1.6 : 0),
          d = i < 26 ? 1 + 3.4 * f : 0.6 + 9.5 * (1 - (1 - f) ** 2)
        const px = boss.x + Math.sin(a) * d,
          pz = boss.z + Math.cos(a) * d
        const h = i < 26 ? y - 1.5 + 4 * f : y + 2.4 * Math.sin(f * 2.6) - 2.6 * f * f
        fx.note(
          px,
          h,
          pz,
          (i < 26 ? 0.55 : 0.8) * saturate((1 - f) * 4) * saturate(age * 9),
          colors[i % 5],
          i % 2 === 0,
        )
      }
      const pop = t - AWAY + 0.05
      if (pop > 0 && pop < 0.6) {
        const k = 1 - pop / 0.6
        m.stamp('flash', boss.x, y + 1, boss.z, 15 * k, '#fffaf0', k, pop, 4, 0.5)
        m.stamp('glow', boss.x, y + 1, boss.z, 6, '#fff0c2', k)
      }
      at.x = boss.x
      at.z = boss.z
      for (let j = 0; j < line.length; j++)
        line[j].set(boss.x, mix(ground(g, at), y + 11, j / (line.length - 1)), boss.z)
      m.strip(line, 1.5 * span(t, 1.5, AWAY) * (1 - span(t, AWAY, AWAY + 0.5)), '#fffaf0', 0.9, false, 'beam')
      for (let i = 0; i < 3; i++)
        if (t > 0.3 && t < AWAY)
          fx.spiral(boss.x, body.y, boss.z, 2.4, 5, t * 2.4 + (i * tau) / 3, colors[i], 0.55 * lit, 3)
    },
  },
}
