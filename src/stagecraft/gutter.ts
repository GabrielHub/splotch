// The floor comes loose before anything is on it. Then it parts, four hands
// find the edges, and what lives in the fold hauls itself out between them.
import { cords } from '../effects/bosses/gutter'
import { hash, pale, saturate } from '../effects/draw'
import type { EffectDraw } from '../effects/draw'
import { THREAD } from '../floorPages'
import { DRIFT } from '../systems/drift'
import { layout } from '../terrain'
import { LAND } from './cues'
import { crash, howl, pages, scatter } from './debris'
import { jolt, mix, ramp, span, type Staging } from './stage'

// When each hand takes hold, and when each lets go for good.
const GRABS = [2.85, 3, 3.18, 3.3]
const DROPS = [0.3, 0.55, 0.8, 1]
// The pages meet on it. See DRIFT.fall: the last blow plays slowly, so this is
// earlier than it is on the clock of the match.
const SHUT = 1.57
const sheets = ['#fffaf0', '#f3ead8', THREAD]
const REACH = 12

// Dust and scraps thrown up all along both folds.
function folds(fx: EffectDraw, x: number, z: number, age: number, high: number, n = 60) {
  if (age < 0 || age > 0.9) return
  const f = age / 0.9
  for (let i = 0; i < n; i++) {
    const along = (hash(i * 3 + 1) * 2 - 1) * REACH,
      off = (hash(i * 5 + 2) - 0.5) * (0.6 + 2.4 * f)
    const s = Math.min(0.3, 0.1 + 0.1 * high) * (1 - f) * (0.5 + hash(i))
    fx.chip.put(
      x + (i % 2 ? along : off),
      0.1 + high * (0.4 + hash(i + 7)) * 4 * f * (1 - f),
      z + (i % 2 ? off : along),
      s,
      s * 0.3,
      s,
      sheets[i % 5 ? i % 2 : 2],
    )
  }
}

export const gutter: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const heave = span(t, 3.3, LAND)
      // It stands in the fold, so its foot is never on the floor.
      body.sunk = 1
      // Two pulls. The first only gets its eyes over the edge.
      body.y +=
        -9.6 + 1.3 * span(t, 2.9, 3.4) + 8.3 * heave + 0.7 * Math.sin(Math.PI * ramp(t, 3.9, LAND + 0.2))
      body.roll = 0.09 * Math.sin(t * 9) * heave * (1 - span(t, 4, LAND + 0.2))
      const open = span(t, LAND - 0.05, LAND + 0.25)
      rig.grabs = GRABS.map((at) => span(t, at - 0.22, at))
      rig.roar = open * (1 - 0.4 * span(t, LAND + 0.8, 5.4))
      rig.land = jolt(t, LAND, 0.6)
      rig.lamp = 0.35 + 0.65 * heave
      s.dark = 0.5 * span(t, 0.2, 1.2) * (1 - span(t, LAND, LAND + 0.7))
      s.film(
        [
          {
            at: 0,
            eye: [5.4, 2.8, 10],
            look: [0, 0, 0],
            toEye: [2.6, 1.7, 7.6],
            toLook: [0, 0.1, -0.5],
            focus: [0, 0.1, 4],
            toFocus: [0, 0.1, -1.5],
          },
          { at: 2.45, eye: [1.8, 9.5, 8.6], look: [0, -0.6, 0], toEye: [1, 8, 8], toLook: [0, -0.4, 0] },
          { at: 3.38, eye: [-2.6, 1.3, 13], look: [0, 2.4, 0], toEye: [0.8, 2.2, 15], toLook: [0, 4.2, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
      // Keep the face in the picture on its way up.
      if (t > 3.38) s.look.y = mix(s.look.y, Math.max(2.4, body.y + 4.4), 0.8 * (1 - s.court))
    },
    paint(s, fx, g) {
      const { t, boss, body, rig } = s
      const { pages: floor } = layout(g)
      const m = fx.magic
      // Dust jumps from the folds while the floor shakes, then falls away.
      for (let i = 0; i < 5; i++) folds(fx, boss.x, boss.z, t - DRIFT.loosen - i * 0.36, 0.35, 26)
      folds(fx, boss.x, boss.z, t - DRIFT.open, 1.6)
      if (!floor) return
      // Something down there is looking up.
      const watch = span(t, 2.5, 2.9) * (1 - span(t, 3.4, 3.8))
      for (const side of [-1, 1])
        m.stamp('glow', boss.x + side * 1.4, body.y + 5, boss.z + 1, 1.7, THREAD, 0.8 * watch)
      for (let k = 0; k < 4; k++) {
        const age = t - GRABS[k]
        if (age < 0) continue
        const x = floor.x + floor.off[k * 2] + (k & 1 ? 0.75 : -0.75),
          z = floor.z + floor.off[k * 2 + 1] + (k & 2 ? 0.75 : -0.75)
        scatter(fx, g, x, 0.2, z, age, {
          batch: 'chip',
          n: 12,
          out: 3,
          rise: 5,
          size: 0.3,
          life: 0.9,
          colors: ['#d8d0dc', '#8d8494', '#4c4454'],
          seed: k,
        })
        if (age < 0.25) m.stamp('flash', x, 0.4, z, 2.6, pale, 1 - age / 0.25, age, k, 0.2)
      }
      cords(fx, floor, body.x, body.y, body.z, rig.grabs!, 0)
      const age = t - LAND
      pages(fx, g, boss.x, 3.4, boss.z, age, { n: 44, out: 7, rise: 5, life: 2.1 })
      howl(fx, boss.x, 4.4, boss.z, boss.dx, boss.dz, age - 0.12, THREAD, 1.3)
    },
  },
  // Every hand comes off, and the floor it was holding open shuts.
  leave: {
    play(s) {
      const { t, body, rig, boss } = s
      const hands = boss.gutter?.hands ?? 0
      const slip = span(t, 0.25, 1.1),
        press = ramp(t, SHUT - 0.42, SHUT) ** 2
      rig.grabs = DROPS.map((at, k) => (k < hands ? 1 - span(t, at, at + 0.14) : 0))
      rig.roar = mix(0.62, 1, slip) * (1 - press)
      rig.kick = slip
      rig.lamp = 1 - 0.6 * press
      rig.flash = 0.6 * jolt(t, 0, 0.3)
      body.sunk = 1
      body.y -= 1.1 * slip
      body.roll = 0.1 * Math.sin(t * 19) * slip * (1 - press)
      body.wide = mix(1, 0.34, press)
      body.tall = mix(1, 1.3, press)
      body.shown = t < SHUT + 0.05
      s.dark = 0.35 * slip * (1 - span(t, SHUT, SHUT + 0.5))
      s.film(
        [
          { at: 0, eye: [3.4, 2.4, 14], look: [0, 3.6, 0], toEye: [1.8, 2.6, 17], toLook: [0, 5, 0] },
          { at: SHUT + 0.05, eye: [2, 3, 10.5], look: [0, 2, 0], toEye: [3, 6.5, 13.5], toLook: [0, 2.4, 0] },
        ],
        [2.5, 3.18],
      )
    },
    paint(s, fx, g) {
      const { t, boss, body, rig } = s
      const { pages: floor } = layout(g)
      if (floor && body.shown) cords(fx, floor, body.x, body.y, body.z, rig.grabs!, 0.7)
      const age = t - SHUT
      if (age < 0) return
      crash(fx, g, boss.x, boss.z, age, 3.6, THREAD)
      folds(fx, boss.x, boss.z, age, 3, 90)
      // All that was left of it goes up like a dropped manuscript.
      pages(fx, g, boss.x, 0.6, boss.z, age, { n: 110, out: 8, rise: 9, life: 2.6 })
      // Its own thread sews the floor shut behind it.
      for (let i = 0; i < 44; i++) {
        const d = 0.5 + Math.floor(i / 4) * 1.05,
          pull = saturate((age - 0.15 - d * 0.045) * 7) * (1 - span(t, 2.9, 3.3))
        if (pull <= 0) continue
        const side = i & 1 ? 1 : -1,
          a = i & 2 ? d * side : 0,
          b = i & 2 ? 0 : d * side
        const w = 0.55 * pull
        // A stitch lies across its fold.
        if (i & 2) fx.line(boss.x + a - 0.16, 0.09, boss.z - w, 0.32, 0, 2 * w, 0.09, THREAD)
        else fx.line(boss.x - w, 0.09, boss.z + b - 0.16, 2 * w, 0, 0.32, 0.09, THREAD)
      }
    },
  },
}
