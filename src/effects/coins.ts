// The Counting House's money. A coin rocks where it lies, shows the color of
// the mana bar in its middle and blinks before it goes. One sneezed out by
// the bank marks where it will land, and glows until it is cool.
import { Quaternion, Vector3 } from 'three'
import { ground } from '../collision'
import type { BurstFrame } from './bursts'
import type { Game, GameEvent, Hazard } from '../model'
import { OVER } from '../systems/bosses/piggy'
import { COIN, flightOf, isHot, thrown } from '../systems/coins'
import { alert, hash, pale, saturate, tau, up, type EffectDraw } from './draw'

export const GOLD = '#ffc24a'
const HOT = '#ff5a1e'
const DROP = '#51eaff'
const turn = new Quaternion(),
  lean = new Quaternion()
const tilt = new Vector3(1, 0, 0)

function coin(
  fx: EffectDraw,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  s: number,
  c: string,
) {
  // It leans back to face the camera, which looks down on the court.
  turn.setFromAxisAngle(tilt, pitch - 0.75).multiply(lean.setFromAxisAngle(up, yaw))
  fx.coin.put(x, y, z, s, s, s, c, turn)
  fx.pip.put(x, y, z, s, s, s, c === HOT ? '#fff0b0' : DROP, turn)
}

export function drawCoin(fx: EffectDraw, g: Game, h: Hazard) {
  const age = h.duration - h.life + fx.age
  const left = h.life - fx.age
  if (left <= 0) return
  const flight = flightOf(h)
  const floor = ground(g, h)
  const seed = hash(h.id)
  const hot = isHot(h)
  if (age < flight) {
    const f = age / flight
    const from = thrown(h)
    const x = from.x + (h.x - from.x) * f,
      z = from.z + (h.z - from.z) * f
    // Out of the slot, wherever that is now, or out of its snout.
    const bank = fx.actorById.get(h.owner)
    const over = bank?.piggy?.state === OVER
    const mouth = bank ? bank.scale * (h.heavy ? 0.42 : over ? 0.7 : 1.45) : 1.7
    const rise = h.heavy ? 5.2 : over ? 0.7 : 2.4
    const y = floor + 0.4 + mouth * (1 - f) + 4 * rise * f * (1 - f)
    coin(fx, x, y, z, seed * tau, age * (14 + 6 * seed), h.heavy ? 0.52 : 0.4, h.heavy ? HOT : GOLD)
    if (h.heavy) {
      fx.magic.circle(h.x, h.z, 0, h.r, alert, 0.5 + 0.5 * f, f)
      fx.magic.stamp('glow', x, y, z, 0.9, HOT, 0.6)
    }
    return
  }
  // It drops the last bit, bounces and settles, rocking to and fro.
  const since = age - flight
  const bounce = 0.5 * Math.abs(Math.cos(since * 9)) * Math.exp(-5 * since)
  // Every blink is shorter than the last.
  if (left < COIN.fade && Math.sin((COIN.fade - left) ** 2 * 5) < -0.25) return
  const y = floor + 0.5 + bounce + 0.06 * Math.sin(fx.clock * 2.4 + seed * tau)
  const s = 0.42 * Math.min(1, left * 4)
  coin(fx, h.x, y, h.z, 0.85 * Math.sin(fx.clock * 2.6 + seed * tau), 0, s, hot ? HOT : GOLD)
  if (!hot) return
  const heat = 1 - saturate(since / COIN.hot.cool)
  fx.magic.stamp('glow', h.x, y, h.z, 1.1, HOT, 0.25 + 0.5 * heat)
  if (since < 0.3) fx.light(h.x, y + 0.4, h.z, HOT, 14 * (1 - since / 0.3))
}

// Knocked out, picked up, or not there when they were needed.
export function drawMoney(fx: EffectDraw, frame: BurstFrame) {
  const { kind, x, y, z, r, f, fade, id, e } = frame
  const m = fx.magic
  if (kind === 'mint') {
    m.stamp('flash', x, y, z, 1.1 * r, pale, saturate(1 - f * 3), f, id, 0.3)
    const n = Math.min(14, 5 + 2 * (e.value ?? 1))
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + id,
        d = f * (0.7 + hash(i + id)) * (0.6 + r * 0.6)
      const s = 0.1 * fade
      fx.star.put(
        x + Math.cos(a) * d,
        y + 2.2 * f * (0.9 - f),
        z + Math.sin(a) * d,
        s,
        s * 2,
        s,
        i % 3 ? GOLD : pale,
      )
    }
    return
  }
  const who = e.target ? fx.actorById.get(e.target) : undefined
  if (kind === 'coin') {
    // It leaps into whoever took it.
    const q = f * f
    const tx = who?.x ?? x,
      tz = who?.z ?? z,
      ty = (who?.y ?? 0) + (who?.scale ?? 1) * 0.95
    const cx = x + (tx - x) * q,
      cz = z + (tz - z) * q,
      cy = y + (ty - y) * q + 1.1 * Math.sin(Math.PI * f)
    coin(fx, cx, cy, cz, f * 14, 0, 0.42 * (1 - 0.7 * q), GOLD)
    m.stamp('glow', cx, cy, cz, 0.55, who?.kind === 'player' ? DROP : GOLD, 0.6 * fade)
    for (let i = 0; i < 5; i++) {
      const a = i * 1.256 + id
      const d = 0.2 + 0.7 * f
      const s = 0.075 * fade
      fx.star.put(x + Math.cos(a) * d, y + 0.5 * f, z + Math.sin(a) * d, s, s * 2.2, s, DROP)
    }
    return
  }
  // Nothing in the purse: a puff and two dry scratches where the spell should be.
  const px = who?.x ?? x,
    pz = who?.z ?? z,
    py = (who?.y ?? 0) + 1.5
  for (let i = 0; i < 5; i++) {
    const a = i * 1.256 + id
    m.stamp(
      'smoke',
      px + Math.cos(a) * (0.25 + 0.5 * f),
      py + 0.5 * f,
      pz + Math.sin(a) * (0.25 + 0.5 * f),
      0.55 + 0.6 * f,
      '#6d6480',
      0.75 * fade,
      f,
      i,
    )
  }
  for (const s of [-1, 1]) fx.line(px - 0.32, py + 0.32 * s, pz, 0.64, -0.64 * s, 0, 0.05 * fade, DROP)
}

// A shower of money with nothing behind it but the look of it.
export function fountain(fx: EffectDraw, e: GameEvent, f: number, count: number, wide: number, high: number) {
  for (let i = 0; i < count; i++) {
    const late = 0.22 * hash(i + e.id)
    const q = saturate((f - late) / (1 - late))
    if (q <= 0 || q >= 1) continue
    const a = i * 2.4 + e.id
    const d = q * wide * (0.35 + 0.65 * hash(i * 3 + e.id))
    const y = e.y + 0.6 + 4 * high * (0.55 + 0.45 * hash(i * 7)) * q * (1 - q)
    coin(
      fx,
      e.x + Math.cos(a) * d,
      y,
      e.z + Math.sin(a) * d,
      a,
      q * 17 + i,
      0.36 * Math.min(1, (1 - q) * 5),
      GOLD,
    )
  }
}
