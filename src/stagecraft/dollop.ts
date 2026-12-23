// Somebody left the taps dripping. Each color lands alone, the puddles find
// one another, and what they make together sits up and looks round.
import { ground } from '../collision'
import { hash, saturate, tau, type EffectDraw } from '../effects/draw'
import { enemies } from '../enemies'
import type { Footprint } from '../footprint'
import { RECIPES, type Actor, type Game, type Point } from '../model'
import { slimeAt } from '../systems/bosses/dollop'
import { LAND } from './cues'
import { crash, scatter } from './debris'
import { tileAt } from '../terrain'
import { jolt, mix, ramp, span, type Staging } from './stage'

const COLORS = 4
const DRIP = 0.35,
  GAP = 0.34,
  RUN = 1.8,
  JUMP = 3.55
const SPURT = 0.45,
  NEXT = 0.26,
  POP = 1.65,
  CLANG = 0.75
const skin = '#a94bf5'
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'ink', turn: 0 },
  at: Point = { x: 0, z: 0 }
const dye = (boss: Actor, i: number) => RECIPES[enemies[slimeAt((boss.dollop?.beat ?? 0) + i)].queue[0]].color
// The way it faces is 0. Each color has its own side.
const side = (boss: Actor, i: number) => Math.atan2(boss.dx, boss.dz) + tau * ((i + 0.5) / COLORS) + 0.2
// Rings on after a blow, and dies away.
const quiver = (age: number, by: number) => (age < 0 ? 0 : by * Math.exp(-age * 4.2) * Math.cos(age * 14))

// A low mound of paint, with a few lobes round it so its edge isn't a circle.
function puddle(fx: EffectDraw, g: Game, x: number, z: number, r: number, color: string, seed: number) {
  if (r < 0.04) return
  for (let i = 0; i < 7; i++) {
    const a = i * 1.047 + seed,
      d = i ? r * (0.55 + 0.25 * hash(i + seed)) : 0,
      s = i ? r * (0.3 + 0.24 * hash(i * 3 + seed)) : r * 0.82
    at.x = x + Math.sin(a) * d
    at.z = z + Math.cos(a) * d
    if (tileAt(g, at)) fx.goo.put(at.x, ground(g, at) + 0.03, at.z, s, 0.1 + 0.07 * r, s, color)
  }
}

export const dollop: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const up = span(t, 2.3, 3.05),
        crouch = span(t, 3.2, JUMP - 0.1) * (1 - span(t, JUMP - 0.08, JUMP + 0.05)),
        leap = ramp(t, JUMP, LAND)
      body.shown = t > 2.25
      body.y += 13.5 * leap * (1 - leap)
      body.tall =
        mix(0.05, 1, up) *
        (1 +
          0.13 * Math.sin((t - 2.3) * 13) * up * (1 - span(t, 2.7, 3.2)) -
          0.36 * crouch +
          0.26 * Math.sin(Math.PI * leap) * (1 - leap * 0.5) -
          quiver(t - LAND, 0.46))
      // It keeps its bulk: what it loses upward it gains round the middle.
      body.wide = mix(0.75, 1, up) / Math.sqrt(Math.max(0.3, mix(1, body.tall, up)))
      body.roll = 0.05 * Math.sin((t - 2.3) * 8) * up * (1 - span(t, 2.8, 3.2))
      // A look to either side before it notices who is there.
      body.yaw += 0.5 * Math.sin((t - 2.95) * 9) * span(t, 2.95, 3.05) * (1 - span(t, 3.3, 3.5))
      rig.shut = 1 - span(t, 2.86, 2.98)
      rig.roar = Math.max(0.7 * Math.sin(Math.PI * leap), 0.9 * jolt(t, LAND + 0.3, 0.7))
      rig.load = Array.from({ length: COLORS }, (_, i) => span(t, 2.6 + i * 0.12, 2.85 + i * 0.12))
      s.dark = 0.3 * span(t, 0, 0.4) * (1 - span(t, LAND, LAND + 0.6))
      s.film(
        [
          { at: 0, eye: [3.2, 5.4, 9.5], look: [0, 0.6, 0.6], toEye: [1.8, 3.2, 8.6], toLook: [0, 0.3, 0.4] },
          { at: 2.2, eye: [-2, 1.5, 9.4], look: [0, 1, 0], toEye: [-1.2, 1.6, 10.4], toLook: [0, 2.6, 0] },
          { at: 3.42, eye: [2.6, 1.3, 11.4], look: [0, 2.6, 0], toEye: [2, 2.2, 12], toLook: [0, 2.9, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
      if (leap > 0 && leap < 1) s.look.y += 0.6 * (body.y - s.boss.y)
    },
    paint(s, fx, g) {
      const { t, boss } = s
      for (let i = 0; i < COLORS; i++) {
        const color = dye(boss, i),
          land = DRIP + i * GAP,
          a = side(boss, i)
        const run = span(t, RUN + i * 0.07, 2.5 + i * 0.05)
        const far = (2.3 + 0.6 * hash(i + 4)) * (1 - run)
        // They wander a little on the way in.
        const bend = a + 0.5 * Math.sin(run * 3.1) * (i % 2 ? 1 : -1)
        const x = boss.x + Math.sin(bend) * far,
          z = boss.z + Math.cos(bend) * far
        const age = t - land
        if (age < 0) {
          // A bead on its way down, drawn out by the fall.
          const y = -age * 26
          if (y < 16) fx.goo.put(x, y + 0.5, z, 0.34, 0.34 + Math.min(1, -age * 3), 0.34, color)
          continue
        }
        if (t < 3)
          puddle(
            fx,
            g,
            x,
            z,
            1.25 *
              (1 - Math.exp(-age * 9)) *
              (1 + quiver(age, 0.16)) *
              (1 - 0.35 * run) *
              (1 - span(t, 2.45, 2.7)),
            color,
            i * 1.7,
          )
        scatter(fx, g, x, 0.2, z, age, {
          batch: 'goo',
          n: 16,
          out: 3.4,
          rise: 6.5,
          size: 0.16,
          life: 0.9,
          colors: [color],
          seed: i,
          stretch: 1.5,
        })
        // What is left behind of it along the floor.
        for (let j = 0; j < 7; j++) {
          const u = (j + 0.5) / 7
          if (run < u) break
          const b = a + 0.5 * Math.sin(u * 3.1) * (i % 2 ? 1 : -1),
            d = (2.3 + 0.6 * hash(i + 4)) * (1 - u)
          at.x = boss.x + Math.sin(b) * d
          at.z = boss.z + Math.cos(b) * d
          const r = 0.24 * (0.6 + 0.7 * hash(i * 7 + j)) * (1 - span(t, 3, 4.2))
          if (r > 0.02) fx.goo.put(at.x, ground(g, at), at.z, r * 1.5, 0.06, r * 1.5, color)
        }
      }
      // Bubbles come up round it as it rises.
      for (let i = 0; i < 16; i++) {
        const age = (t - 2.35 - 0.7 * hash(i)) / 0.4
        if (age < 0 || age > 1) continue
        const a = i * 2.4,
          d = 1.5 + 1.1 * hash(i + 3),
          r = 0.34 * age * (0.5 + hash(i + 5))
        fx.goo.put(
          boss.x + Math.sin(a) * d,
          0.1 + r * 0.5,
          boss.z + Math.cos(a) * d,
          r,
          r,
          r,
          i % 3 ? skin : dye(boss, i),
        )
      }
      const age = t - LAND
      crash(fx, g, boss.x, boss.z, age, 4.4, skin)
      scatter(fx, g, boss.x, 0.4, boss.z, age, {
        batch: 'goo',
        n: 64,
        out: 10,
        rise: 13,
        size: 0.23,
        life: 1.2,
        colors: [skin, skin, '#7a34c8', dye(boss, 0), skin, dye(boss, 1), dye(boss, 2), dye(boss, 3)],
        spread: 2.2,
        stretch: 1.4,
      })
    },
  },
  // Every color it was holding on to gets out. There was never anything else
  // in there.
  leave: {
    play(s) {
      const { t, body, rig } = s
      let left = 0,
        kick = 0,
        lean = 0
      rig.load = Array.from({ length: COLORS }, (_, i) => {
        const at = SPURT + i * NEXT
        const gone = span(t, at - 0.02, at + 0.1)
        left += 1 - gone
        kick += quiver(t - at, 0.2)
        lean += jolt(t, at, 0.45) * (i % 2 ? 1 : -1)
        // It crowds the skin just before it goes.
        return (1 - gone) * (1 + 0.8 * span(t, at - 0.2, at))
      })
      const size = mix(0.42, 1, left / COLORS)
      // The last of it holds its breath.
      const puff = span(t, POP - 0.4, POP)
      body.tall = size * (1 - kick - quiver(t, 0.2) + 0.5 * puff + 0.03 * puff * Math.sin(t * 70))
      body.wide = size * (1 + kick * 0.6 + 0.75 * puff + 0.03 * puff * Math.sin(t * 63))
      body.roll = 0.2 * lean
      // The tin goes up with it, comes down on its rim and rocks to a stop.
      const age = t - POP
      if (age > 0) {
        body.tall = body.wide = 1
        body.roll = 0
        rig.fold = 1
        // What is left of its body hangs under the floor, so nothing may lift it.
        body.sunk = 1
        const bounce = age - CLANG
        rig.crown =
          bounce < 0 ? 1.4 + 13 * age - 19.8 * age * age : Math.max(0, 3.4 * bounce - 17 * bounce * bounce)
        rig.look = bounce < 0 ? (1 - age / CLANG) * 9 : 0.35 * Math.exp(-bounce * 6) * Math.sin(bounce * 26)
        // It goes with the paint, once it lies still.
        rig.crown -= 1.2 * span(t, 3.05, 3.18)
      }
      body.shown = t < 3.18
      rig.roar = Math.max(jolt(t, 0, 0.6), Math.abs(lean)) * (1 - puff)
      rig.shut = span(t, POP - 0.43, POP - 0.25)
      rig.flash = t < POP ? 0.5 * puff * puff : 0
      s.dark = 0.35 * span(t, 0.2, 1) * (1 - span(t, POP, POP + 0.2))
      s.film(
        [
          { at: 0, eye: [3.8, 3.2, 11], look: [0, 2.4, 0], toEye: [2, 1.8, 7.8], toLook: [0, 1.5, 0] },
          { at: POP, eye: [2, 2.2, 8.4], look: [0, 1.4, 0], toEye: [3.4, 8.5, 12.5], toLook: [0, 0.4, 0] },
        ],
        [2.25, 3],
      )
    },
    paint(s, fx, g) {
      const { t, boss, body } = s
      for (let i = 0; i < COLORS; i++) {
        const age = t - SPURT - i * NEXT
        if (age < 0) continue
        // Out of its sides and back, clear of the camera.
        const a = Math.atan2(boss.dx, boss.dz) + 1.3 + i * 1.22,
          color = dye(boss, i)
        const x = boss.x + Math.sin(a) * 1.3,
          z = boss.z + Math.cos(a) * 1.3
        scatter(fx, g, x, body.y + 2.1, z, age, {
          batch: 'goo',
          n: 46,
          out: 3.4,
          rise: 11,
          size: 0.24,
          life: 1.5,
          colors: [color],
          way: [Math.sin(a), Math.cos(a)],
          seed: i + 2,
          stretch: 1.5,
        })
        if (age < 0.3) fx.light(x, 2.6, z, color, 50 * (1 - age / 0.3))
      }
      const age = t - POP
      // Paint lies where it fell until the color has reached the walls.
      const front = 12.5 * (1 - (1 - saturate(age / 0.55)) ** 3),
        dry = 1 - span(t, 2.8, 3.25)
      for (let i = 0; i < 96; i++) {
        const own = i % COLORS,
          d = 1.2 + 11 * Math.sqrt((i + 0.5) / 96),
          a = i * 2.39996
        // The first of them come down from the spurts, on their own side.
        const early = i < 20 ? saturate((t - SPURT - own * NEXT - 0.55) * 7) : 0
        const wet = Math.max(early, age > 0 ? saturate((front - d) * 0.9) : 0) * dry
        if (wet <= 0) continue
        at.x = boss.x + Math.sin(a) * d
        at.z = boss.z + Math.cos(a) * d
        // None of it hangs over the drop.
        if (!tileAt(g, at)) continue
        const x = at.x,
          z = at.z,
          r = (0.55 + 0.75 * hash(i + 6)) * wet,
          color = dye(boss, own),
          y = ground(g, at) + 0.03
        fx.goo.put(x, y, z, r, 0.09, r * 0.86, color)
        for (let j = 0; j < 3; j++) {
          const b = i + j * 2.1,
            s1 = r * (0.28 + 0.2 * hash(i + j))
          at.x = x + Math.sin(b) * r * 1.05
          at.z = z + Math.cos(b) * r * 1.05
          if (tileAt(g, at)) fx.goo.put(at.x, y, at.z, s1, 0.07, s1, color)
        }
      }
      if (age < 0) return
      shape.x = boss.x
      shape.z = boss.z
      if (age < 0.7) fx.magic.mark('wave', shape, front, '#fff6ff', 1 - age / 0.7)
      if (age < 0.35) {
        const k = 1 - age / 0.35
        fx.magic.stamp('flash', boss.x, 1.6, boss.z, 9 * k + 3, '#fffaff', k, age, 4, 0.3)
        fx.light(boss.x, 2.4, boss.z, '#e9c8ff', 110 * k)
      }
      scatter(fx, g, boss.x, 1.4, boss.z, age, {
        batch: 'goo',
        n: 170,
        out: 11,
        rise: 17,
        size: 0.25,
        life: 1.7,
        colors: Array.from({ length: COLORS }, (_, i) => dye(boss, i)),
        spread: 1.4,
        stretch: 1.4,
        seed: 9,
      })
    },
  },
}
