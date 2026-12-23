// A little fish paddles up to have a look at the party. It takes a breath, and
// another, and a third. Beaten, it finally lets all of them go.
import { hash, saturate, tau } from '../effects/draw'
import type { EffectDraw } from '../effects/draw'
import { bubble } from '../effects/bosses/bellows'
import { ground } from '../collision'
import { puffed } from '../figures'
import { broken, type Game } from '../model'
import { activeIn, layout } from '../terrain'
import { LAND } from './cues'
import { crash, scatter } from './debris'
import { jolt, mix, ramp, span, type Stage, type Staging } from './stage'

const BREATHS = [1.7, 2.45, 3.2]
const POP = 1.25
const GLINT = 0.3
const quills = ['#fff3d2', '#f1ead9', '#ffffff']

// How far it is through its three breaths, each drawn in fast and then held.
const drawnIn = (t: number) => BREATHS.reduce((sum, at) => sum + span(t, at, at + 0.5), 0) / 3
// The last flight: round, up and out over the roofs, tail first.
function flight(t: number) {
  const k = ramp(t, POP, 2.75)
  const turn = k * 9.5
  const wide = 4.6 * Math.sin(Math.PI * Math.min(1, k * 1.15)) * (1 - 0.3 * k)
  return {
    x: Math.sin(turn) * wide,
    y: 1.2 + 1.5 * Math.sin(k * 13) * (1 - k) + 19 * k ** 2.6,
    z: (Math.cos(turn) - 1) * wide * 0.7,
    turn,
    k,
  }
}

// It is a ball of quills, so it floats over whatever it would grow into. Call
// this once its size and place are set. Returns how far it was lifted.
function clear(s: Stage) {
  const { game, body } = s
  const { r, mid } = puffed(s.rig.air)
  const reach = r * body.wide * 1.06
  const centre = body.y + mid * body.tall
  let need = ground(game, body) + reach
  const over = (x: number, z: number, w: number, d: number, top: number, yaw: number) => {
    const c = Math.cos(yaw),
      n = Math.sin(yaw)
    const dx = body.x - x,
      dz = body.z - z
    const gap = Math.hypot(
      Math.max(0, Math.abs(dx * c - dz * n) - w / 2),
      Math.max(0, Math.abs(dx * n + dz * c) - d / 2),
    )
    if (gap < reach) need = Math.max(need, top + Math.sqrt(reach * reach - gap * gap))
  }
  const all = layout(game).blocks
  for (const o of all)
    if (o.kind !== 'floor' && !broken(game, o) && activeIn(game, all, o)) over(o.x, o.z, o.w, o.d, o.h, o.yaw)
  for (const a of game.actors) if (a !== s.boss && a.hp > 0) over(a.x, a.z, 0.6, 0.6, a.y + 2, 0)
  const lift = Math.max(0, need - centre)
  body.y += lift
  return lift
}
// Turns it about its middle instead of its feet.
function tumble(s: Stage, pitch: number, roll: number) {
  const { body } = s
  const mid = puffed(s.rig.air).mid * body.tall
  const up = Math.cos(roll) * Math.sin(pitch),
    side = -Math.sin(roll)
  body.x -= mid * (side * Math.cos(body.yaw) + up * Math.sin(body.yaw))
  body.y += mid * (1 - Math.cos(roll) * Math.cos(pitch))
  body.z -= mid * (up * Math.cos(body.yaw) - side * Math.sin(body.yaw))
  body.pitch = pitch
  body.roll = roll
}

// Everything it drew in, coming back up.
function column(fx: EffectDraw, x: number, z: number, age: number, n: number, life: number) {
  if (age < 0 || age > life + 0.6) return
  for (let i = 0; i < n; i++) {
    const t = age - 0.6 * hash(i * 3)
    const f = t / (life * (0.6 + 0.4 * hash(i * 5)))
    if (f < 0 || f >= 1) continue
    const a = i * 2.4 + 0.7 * Math.sin(t * 3 + i),
      d = 0.5 + 3.4 * Math.sqrt(f) * hash(i * 7)
    bubble(
      fx,
      x + Math.cos(a) * d,
      0.8 + 11 * f * (0.5 + 0.5 * hash(i)),
      z + Math.sin(a) * d,
      0.12 + 0.3 * hash(i * 11) ** 2,
      (1 - f) * 1.6,
      GLINT,
    )
  }
}

function inhale(s: Stage, fx: EffectDraw) {
  const { t, body } = s
  for (const at of BREATHS) {
    const pull = span(t, at, at + 0.12) * (1 - span(t, at + 0.42, at + 0.6))
    if (pull <= 0) continue
    const mouth = body.y + 1.35 * body.tall * (1 + s.rig.air * 0.5)
    for (let i = 0; i < 30; i++) {
      const f = ((t - at) * 1.9 + hash(i + at)) % 1
      const near = 1 - f * f
      const a = (hash(i * 3 + at) - 0.5) * 2.2,
        lift = (hash(i * 5 + at) - 0.35) * 3.4
      const d = 1.2 * body.wide + 5 * near
      const x = body.x + Math.sin(a) * d,
        z = body.z + Math.cos(a) * d,
        y = Math.max(0.15, mouth + lift * near)
      if (i % 2) bubble(fx, x, y, z, 0.08 + 0.14 * hash(i * 7), pull * saturate((1 - near) * 5), GLINT)
      else
        fx.line(
          x,
          y,
          z,
          -Math.sin(a) * f * 1.5,
          -lift * 0.3 * f,
          -Math.cos(a) * f * 1.5,
          0.045 * pull,
          '#dffcff',
        )
    }
  }
}

export const bellows: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const big = drawnIn(t)
      const size = mix(0.2, 1, big)
      const settle = span(t, LAND + 0.55, 5.45)
      // It comes in from the side, busily, and turns to look.
      const come = ramp(t, 0, 1.35)
      const arrive = 1 - (1 - come) ** 2.2
      body.x += 6 * (1 - arrive)
      body.y += mix(2.35, 0, span(t, 2.3, LAND)) + 0.16 * Math.sin(t * 7) * (1 - big)
      body.yaw = mix(body.yaw - 1.5, body.yaw, span(t, 1, 1.5))
      body.tall = body.wide = size
      // Full at the third breath, and then a little more than full.
      rig.air = mix(mix(0.1, 0.72, big) + 0.28 * span(t, 3.85, LAND), 0.25, settle)
      rig.roar = Math.max(
        ...BREATHS.map((at) => span(t, at, at + 0.1) * (1 - span(t, at + 0.42, at + 0.6))),
        span(t, LAND + 0.5, LAND + 0.65) * (1 - span(t, 5.1, 5.4)) * 0.5,
      )
      rig.look = Math.max(span(t, 1.3, 1.5) * (1 - span(t, 1.7, 1.9)), jolt(t, LAND, 0.9))
      rig.kick = span(t, 3.6, LAND) * (1 - span(t, LAND, LAND + 0.3))
      rig.flash = 0.5 * jolt(t, LAND, 0.3)
      const burst = jolt(t, LAND, 0.45)
      body.wide *= 1 + 0.12 * burst
      body.tall *= 1 + 0.08 * burst
      tumble(s, 0, 0.14 * Math.sin(t * 9) * (1 - span(t, 1.2, 1.6)))
      const lift = clear(s)
      s.film(
        [
          { at: 0, eye: [1.4, 2.6, 6.6], look: [1.6, 2.9, 0], toEye: [0.5, 2.7, 4.2], toLook: [0, 2.8, 0] },
          { at: 1.62, eye: [0.7, 2.5, 5.4], look: [0, 2.8, 0], toEye: [2.4, 1.7, 15], toLook: [0, 3.9, 0] },
          {
            at: LAND,
            eye: [-3.8, 1.9, 15],
            look: [0, 4, 0],
            toEye: [-4.2, 2.6, 14.4],
            toLook: [0, 3, 0],
          },
        ],
        [LAND + 0.82, 5.55],
      )
      s.look.y += lift * 0.9
    },
    paint(s, fx, g: Game) {
      const { t, boss } = s
      inhale(s, fx)
      crash(fx, g, boss.x, boss.z, t - LAND, 5, '#ff9cc0')
      scatter(fx, g, boss.x, 2.4, boss.z, t - LAND, {
        batch: 'core',
        n: 26,
        out: 9,
        rise: 6,
        size: 0.1,
        life: 1,
        colors: quills,
        spread: 2,
        stretch: 9,
      })
      column(fx, boss.x, boss.z, t - LAND - 0.5, 34, 1)
    },
  },
  // One last breath, held as long as it can.
  leave: {
    play(s) {
      const { t, body, rig } = s
      const swell = span(t, 0.1, 1.1)
      const out = ramp(t, POP, 2.6)
      const fly = flight(t)
      rig.limp = 0
      rig.air = t < POP ? mix(0.3, 1, swell) : 1 - out
      rig.look = span(t, 0.5, 1)
      rig.kick = span(t, 0.5, POP) * (t < POP ? 1.6 : 0)
      rig.roar = t < POP ? 0.7 * (1 - span(t, 0.7, 0.95)) : 0.9
      rig.flash = 0.6 * jolt(t, POP, 0.3)
      body.y += 1.2 * swell
      if (t >= POP) {
        body.x += fly.x
        body.y += fly.y - 1.2
        body.z += fly.z
        body.yaw += fly.turn * 1.3
      }
      const small = 1 - 0.75 * out
      body.tall = body.wide = small * (1 - span(t, 2.5, 2.75))
      body.shown = t < 2.75
      if (t >= POP) tumble(s, -0.5 * span(t, POP, 2), Math.sin(fly.turn * 2.2) * 0.9)
      const lift = clear(s) * span(t, 0.1, 0.4)
      s.film(
        [
          { at: 0, eye: [4.6, 3.4, 11], look: [0, 2.6, 0], toEye: [2.8, 2.4, 15], toLook: [0, 4.9, 0] },
          { at: POP, eye: [1.4, 2.2, 15.5], look: [0, 4.8, 0], toEye: [0.4, 2, 16], toLook: [0, 3.8, 0] },
        ],
        [2.6, 3.18],
      )
      s.look.y += lift * 0.9
      // Heads follow it round, and up.
      if (t >= POP) {
        const k = 0.75 * (1 - span(t, 2.5, 2.9))
        s.look.x += (body.x - s.look.x) * k * 0.7
        s.look.y += (Math.min(15, body.y + 2.4) - s.look.y) * k
      }
    },
    paint(s, fx, g: Game) {
      const { t, boss } = s
      const x = boss.x,
        z = boss.z
      crash(fx, g, x, z, t - POP, 4.5, '#ff9cc0')
      // Its quills go everywhere at once.
      scatter(fx, g, x, 3, z, t - POP, {
        batch: 'core',
        n: 70,
        out: 11,
        rise: 10,
        size: 0.1,
        life: 1.5,
        colors: quills,
        spread: 2.4,
        stretch: 9,
      })
      column(fx, x, z, t - POP, 90, 1.5)
      // And a trail of air all the way round.
      if (t < POP) return
      for (let i = 0; i < 60; i++) {
        const born = POP + i * 0.022
        const age = t - born
        if (age < 0 || age > 0.8) continue
        const at = flight(born)
        const a = i * 2.4
        bubble(
          fx,
          x + at.x + Math.cos(a) * age * 0.9,
          boss.y + at.y + 1.6 + age * 1.4,
          z + at.z + Math.sin(a) * age * 0.9,
          (0.14 + 0.3 * hash(i * 3)) * (1 - 0.5 * at.k),
          1.6 * (1 - age / 0.8),
        )
      }
      for (let i = 0; i < 14; i++) {
        const f = ramp(t, POP, POP + 0.35)
        if (f >= 1) break
        const a = (i * tau) / 14
        fx.line(
          x + Math.sin(a) * (2 + 5 * f),
          3.4 + Math.cos(a) * (2 + 5 * f),
          z,
          Math.sin(a) * 2 * (1 - f),
          Math.cos(a) * 2 * (1 - f),
          0,
          0.2 * (1 - f),
          i % 2 ? '#ff9cc0' : '#fffde4',
        )
      }
    },
  },
}
