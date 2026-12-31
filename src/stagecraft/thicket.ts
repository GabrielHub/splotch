// The garden arrives before the gardener: green runs in across the stone from
// every side, and what it was running to pushes up through the middle.
import { NORMAL } from '../optics'
import { ground } from '../collision'
import { hash, saturate, tau } from '../effects/draw'
import type { Footprint } from '../footprint'
import type { Point } from '../model'
import { LAND } from './cues'
import { axis, crash, howl, line, mound, scatter, turn, up } from './debris'
import { jolt, mix, span, type Staging } from './stage'

const BUD = 1.9
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'a', turn: 0 },
  at: Point = { x: 0, z: 0 }
const petals = ['#ff459a', '#ffd0e6', '#ff8fc4']

export const thicket: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      // First only the bud, clenched. Then the stem under it, and it opens.
      const bud = span(t, BUD - 0.15, BUD + 0.45),
        stem = span(t, 3.1, LAND - 0.1)
      body.y += -8 + bud * 5.2 + stem * 2.8
      body.wide = mix(0.62, 1, stem) * (1 + 0.14 * jolt(t, LAND, 0.5))
      body.tall = mix(0.85, 1, stem) * (1 + 0.1 * Math.sin(Math.PI * stem))
      body.yaw += 1.4 * (1 - span(t, 2, LAND)) + 0.05 * Math.sin(t * 34) * bud * (1 - stem)
      body.sunk = 1 - span(t, LAND - 0.4, LAND)
      rig.roar = span(t, LAND - 0.15, LAND + 0.2) * (1 - span(t, LAND + 0.9, 5.5))
      rig.fold = 1 - span(t, LAND - 0.22, LAND - 0.02)
      rig.land = 0.6 * jolt(t, LAND, 0.5)
      rig.lamp = 0.3 + 0.7 * stem
      s.dark = 0.4 * span(t, 0, 0.6) * (1 - span(t, LAND, LAND + 0.6))
      s.film(
        [
          { at: 0, eye: [-4, 8.5, 11], look: [0, 0, 0.5], toEye: [-1.5, 5.4, 9], toLook: [0, 0, 0] },
          {
            at: 1.8,
            eye: [3.8, 1.7, 9.8],
            look: [0, 1.4, 0],
            toEye: [2.8, 1.6, 11.4],
            toLook: [0, 2.4, 0],
            lens: { mm: NORMAL },
          },
          { at: 3.3, eye: [2, 1.6, 12.5], look: [0, 2.6, 0], toEye: [-1.4, 1.9, 13.5], toLook: [0, 4, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const m = fx.magic
      // Runners race in along the joints, putting up leaves as they pass.
      const grown = span(t, 0.1, 1.7)
      const gone = 1 - span(t, LAND + 0.3, 5.4)
      for (let i = 0; i < 9; i++) {
        const a = (i * tau) / 9 + 0.4 * hash(i),
          from = 11.5
        for (let j = 0; j < line.length; j++) {
          const v = (j / (line.length - 1)) * grown,
            d = from * (1 - v) + 0.6,
            bend = a + 0.55 * Math.sin(v * 5 + i)
          at.x = boss.x + Math.sin(bend) * d
          at.z = boss.z + Math.cos(bend) * d
          line[j].set(at.x, ground(g, at) + 0.12 + 0.2 * Math.abs(Math.sin(v * 9)), at.z)
        }
        m.strip(line, 0.34, '#2c9c43', gone, true, 'leaf')
        m.strip(line, 0.12, '#69E52C', gone, true, 'leaf')
        const tip = line[line.length - 1]
        if (grown < 1) m.stamp('glow', tip.x, tip.y + 0.2, tip.z, 0.7, '#dcff8a', 0.8)
        for (let j = 0; j < 9; j++) {
          const v = (j + 0.5) / 9,
            d = from * (1 - v) + 0.6,
            bend = a + 0.55 * Math.sin(v * 5 + i)
          const s1 = 0.62 * (0.7 + 0.5 * hash(i * 9 + j)) * saturate((grown - v) * 9) * gone
          if (s1 <= 0) continue
          at.x = boss.x + Math.sin(bend) * d + 0.3 * (hash(i + j) - 0.5)
          at.z = boss.z + Math.cos(bend) * d
          turn.setFromAxisAngle(up, i + j)
          ;(j % 4 === 2 ? fx.flowers : fx.grasses).put(at.x, ground(g, at), at.z, s1, s1, s1, '#ffffff', turn)
        }
      }
      shape.x = boss.x
      shape.z = boss.z
      shape.r = 3.6
      m.mark('roots', shape, 1, '#69E52C', span(t, 1, 1.8) * gone, 1)
      crash(fx, g, boss.x, boss.z, t - BUD, 3)
      scatter(fx, g, boss.x, 0.2, boss.z, t - BUD, {
        batch: 'chip',
        n: 34,
        out: 5,
        rise: 9,
        size: 0.42,
        life: 1.5,
        colors: ['#d8d0dc', '#8d8494', '#4c4454'],
        spread: 1.6,
      })
      mound(fx, g, boss.x, boss.z, 2.5, span(t, BUD, BUD + 0.25) * (1 - span(t, 5, 5.45)))
      // Vines whip up around it and come down together as it opens.
      const whip = span(t, 3.05, 3.6),
        down = span(t, LAND - 0.35, LAND)
      if (whip > 0 && t < 5.2)
        for (let i = 0; i < 6; i++) {
          // None in front, where they would cover the face.
          const a = 0.95 + (i * (tau - 1.9)) / 5
          for (let j = 0; j < line.length; j++) {
            const v = j / (line.length - 1)
            const lean = v * v * (0.6 + 0.25 * Math.sin(t * 7 + i)) * (1 - down) + v * down * 1.35
            const l = 7.4 * whip * v
            line[j].set(
              boss.x + Math.sin(a) * (3.3 + l * Math.sin(lean)),
              0.1 + l * Math.cos(lean) * (1 - 0.86 * down * v) + 0.1,
              boss.z + Math.cos(a) * (3.3 + l * Math.sin(lean)),
            )
          }
          const fade = 1 - span(t, 4.7, 5.2)
          m.strip(line, 0.62, '#2c9c43', fade, true, 'leaf')
          m.strip(line, 0.22, '#69E52C', fade, true, 'leaf')
        }
      crash(fx, g, boss.x, boss.z, t - LAND, 4.6, '#b6ff6a')
      scatter(fx, g, boss.x, 4.2, boss.z, t - LAND + 0.08, {
        batch: 'core',
        n: 60,
        out: 7,
        rise: 6,
        size: 0.17,
        life: 1.3,
        colors: petals,
        gravity: 7,
        stretch: 0.3,
      })
      howl(fx, boss.x, 3.4, boss.z, boss.dx, boss.dz, t - LAND - 0.18, '#dcff8a', 1.25)
    },
  },
  // It withers from the top, then gives the whole court back in flower.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const droop = span(t, 0.35, 1.7),
        fold = span(t, 1.35, 2.1)
      body.pitch = 0.2 * droop + 0.05 * Math.sin(t * 23) * (1 - droop)
      body.yaw += 0.8 * fold
      body.tall = 1 - 0.3 * droop - 0.68 * fold
      body.wide = 1 - 0.2 * droop - 0.55 * fold
      body.shown = t < 2.1
      rig.roar = 1 - span(t, 0.2, 0.7)
      rig.limp = droop
      rig.lamp = 1 - droop
      s.dark = 0.4 * droop * (1 - span(t, 2.1, 2.6))
      s.film(
        [
          { at: 0, eye: [3.6, 3.4, 13.5], look: [0, 3.4, 0], toEye: [2.4, 2.6, 10], toLook: [0, 0.9, 0] },
          { at: 2.1, eye: [2.4, 2.8, 10], look: [0, 0.9, 0], toEye: [4, 7.5, 12], toLook: [0, 0.4, 0] },
        ],
        [2.5, 3.18],
      )
    },
    paint(s, fx, g) {
      const { t, boss } = s
      const m = fx.magic
      // Its petals come away while it sinks.
      for (let i = 0; i < 46; i++) {
        const age = t - 0.4 - 1.5 * hash(i + 1)
        if (age < 0 || age > 1.6) continue
        const a = i * 2.4 + age,
          d = 1.2 + 1.5 * age
        axis.set(Math.sin(i), 1, Math.cos(i)).normalize()
        turn.setFromAxisAngle(axis, age * 5 + i)
        const p = 0.2 * saturate((1.6 - age) * 3)
        fx.core.put(
          boss.x + Math.sin(a) * d,
          Math.max(0.1, 4.6 - 2.5 * age),
          boss.z + Math.cos(a) * d,
          p,
          p * 0.25,
          p * 1.5,
          petals[i % 3],
          turn,
        )
      }
      const age = t - 2.05
      if (age < 0) return
      crash(fx, g, boss.x, boss.z, age, 2.4, '#dcff8a')
      const front = 12 * (1 - (1 - saturate(age / 1.1)) ** 2),
        gone = 1 - span(t, 3.4, 4)
      shape.x = boss.x
      shape.z = boss.z
      shape.r = 1
      if (age < 1.1) m.mark('wave', shape, front, '#dcff8a', 1 - age / 1.1)
      for (let i = 0; i < 190; i++) {
        const d = 11.5 * Math.sqrt((i + 0.5) / 190),
          a = i * 2.39996
        const grow = saturate((front - d) * 0.8)
        if (grow <= 0) continue
        at.x = boss.x + Math.sin(a) * d
        at.z = boss.z + Math.cos(a) * d
        const k = 0.85 * (0.6 + 0.6 * hash(i)) * (1 - (1 - grow) ** 2 * Math.cos(grow * 7)) * gone
        turn.setFromAxisAngle(up, i)
        ;(i % 2 ? fx.flowers : fx.grasses).put(at.x, ground(g, at), at.z, k, k, k, '#ffffff', turn)
      }
      if (age < 0.8) fx.light(boss.x, 1.6, boss.z, '#dcff8a', 60 * (1 - age / 0.8))
    },
  },
}
