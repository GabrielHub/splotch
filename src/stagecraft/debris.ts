// Things thrown about by entrances and deaths. Every piece is placed from its
// seed and its age, so nothing has to be kept between frames.
import { Quaternion, Vector3 } from 'three'
import { ground } from '../collision'
import { hash, pale, saturate, tau, up, type EffectDraw } from '../effects/draw'
import type { Footprint } from '../footprint'
import type { Game, Point } from '../model'

const axis = new Vector3(),
  turn = new Quaternion(),
  shape: Footprint = { x: 0, z: 0, r: 1, spell: 'ink', turn: 0 },
  at: Point = { x: 0, z: 0 }
// Where the camera is. Pieces that would fly into it shrink out of the way.
export const lens = new Vector3(0, 99, 0)
export const clear = (x: number, y: number, z: number) =>
  saturate((lens.distanceTo(axis.set(x, y, z)) - 2) / 2.5)
type Batch = 'coin' | 'chip' | 'type' | 'core' | 'drops' | 'star' | 'crystal' | 'flowers' | 'goo'
export type Throw = {
  batch: Batch
  n: number
  // Metres a second along the floor and upwards, before each piece varies.
  out: number
  rise: number
  size: number
  // Seconds a piece lasts.
  life: number
  colors: readonly string[]
  seed?: number
  // Where they start: this far around the point.
  spread?: number
  // Sends them mostly one way, as [x, z].
  way?: readonly [number, number]
  gravity?: number
  stretch?: number
}

// A burst of pieces that arc, bounce once or twice and shrink away.
export function scatter(fx: EffectDraw, g: Game, x: number, y: number, z: number, age: number, o: Throw) {
  if (age < 0) return
  const { batch, n, colors, seed = 0, spread = 0.5, way, gravity = 17, stretch = 1 } = o
  for (let i = 0; i < n; i++) {
    const k = i + seed * 17.3
    const life = o.life * (0.65 + 0.35 * hash(k + 1))
    if (age >= life) continue
    const a = tau * hash(k + 2),
      v = o.out * (0.3 + 0.7 * hash(k + 3))
    let vx = Math.sin(a) * v,
      vz = Math.cos(a) * v,
      vy = o.rise * (0.45 + 0.55 * hash(k + 4))
    if (way) {
      vx += way[0] * o.out
      vz += way[1] * o.out
    }
    let t = age,
      from = y + spread * (hash(k + 5) - 0.3)
    at.x = x + Math.sin(a) * spread * hash(k + 6)
    at.z = z + Math.cos(a) * spread * hash(k + 6)
    const floor = Math.max(-0.2, ground(g, at)) + o.size * 0.4
    let spin = 1
    for (let bounce = 0; bounce < 3; bounce++) {
      const land = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * gravity * (from - floor)))) / gravity
      if (t < land) break
      at.x += vx * land
      at.z += vz * land
      t -= land
      from = floor
      vy = bounce === 2 ? 0 : (gravity * land - vy) * 0.36
      vx *= 0.5
      vz *= 0.5
      spin *= 0.6
      if (vy < 0.6) {
        t = vy = vx = vz = 0
        break
      }
    }
    // Chips and drops are round, so they look bigger than a flat piece.
    const whole =
      o.size *
      (batch === 'chip' || batch === 'drops' ? 0.6 : 1) *
      (0.55 + 0.75 * hash(k + 7)) *
      saturate((life - age) * 3.5)
    const px = at.x + vx * t,
      py = from + vy * t - 0.5 * gravity * t * t,
      pz = at.z + vz * t
    const s = whole * clear(px, py, pz)
    if (!s) continue
    axis.set(hash(k + 8) - 0.5, hash(k + 9) - 0.5, hash(k + 10) - 0.5).normalize()
    turn.setFromAxisAngle(axis, k + age * spin * (4 + 9 * hash(k + 11)))
    fx[batch].put(px, py, pz, s, s * stretch, s, colors[i % colors.length], turn)
  }
}

const sheets = ['#fffaf0', '#f3ead8', '#fffaf0', '#e9e2ee']
// Loose pages: thrown up at once, then a long way down, rocking as they fall.
export function pages(
  fx: EffectDraw,
  g: Game,
  x: number,
  y: number,
  z: number,
  age: number,
  o: { n: number; out: number; rise: number; life: number; seed?: number; size?: number },
) {
  if (age < 0) return
  for (let i = 0; i < o.n; i++) {
    const k = i * 1.7 + (o.seed ?? 0)
    const life = o.life * (0.7 + 0.3 * hash(k))
    if (age >= life) continue
    const a = tau * hash(k + 1),
      far = o.out * Math.sqrt(hash(k + 2))
    const kick = 1 - Math.exp(-age * 3.2),
      rock = age * (2.2 + 1.6 * hash(k + 3)) + k
    at.x = x + Math.sin(a) * far * kick + 0.5 * Math.sin(rock)
    at.z = z + Math.cos(a) * far * kick + 0.4 * Math.cos(rock * 0.8)
    const top = y + o.rise * (0.35 + 0.65 * hash(k + 4)) * kick
    const h = Math.max(ground(g, at) + 0.05, top - Math.max(0, age - 0.35) * (1.7 + 1.1 * hash(k + 5)))
    const s = (o.size ?? 0.5) * (0.7 + 0.6 * hash(k + 6)) * saturate((life - age) * 3) * clear(at.x, h, at.z)
    if (!s) continue
    axis.set(Math.sin(k * 3), 0.25, Math.cos(k * 3)).normalize()
    turn.setFromAxisAngle(axis, 0.75 * Math.sin(rock) + 5 * Math.exp(-age * 2.4))
    fx.type.put(at.x, h, at.z, s, 0.02, s * 1.36, sheets[i % sheets.length], turn)
  }
}

// Broken slabs heaped round the hole something came up through.
export function mound(fx: EffectDraw, g: Game, x: number, z: number, r: number, size: number) {
  if (size <= 0) return
  for (let i = 0; i < 40; i++) {
    const a = (tau * (i + hash(i))) / 40,
      d = r * (0.86 + 0.42 * hash(i + 3)),
      s = size * (0.32 + 0.42 * hash(i + 5))
    at.x = x + Math.sin(a) * d
    at.z = z + Math.cos(a) * d
    axis.set(Math.cos(a), 0.3 * hash(i + 7), -Math.sin(a)).normalize()
    turn.setFromAxisAngle(axis, 0.5 + 0.8 * hash(i + 9))
    fx.type.put(at.x, ground(g, at) + s * 0.18, at.z, s * 1.5, s * 0.5, s, slabs[i % 3], turn)
  }
}
const slabs = ['#d8d0dc', '#8d8494', '#5b5466']

// Dust and a split floor where something very heavy has just come down.
export function crash(fx: EffectDraw, g: Game, x: number, z: number, age: number, r: number, color = pale) {
  if (age < 0 || age > 1.5) return
  const m = fx.magic
  const f = age / 1.5,
    fade = 1 - f,
    front = 1 - (1 - saturate(age * 2.4)) ** 3
  at.x = x
  at.z = z
  const floor = ground(g, at)
  shape.x = x
  shape.z = z
  shape.r = r
  m.mark('crack', shape, 0.7 + 0.3 * front, '#1a1420', fade, f, r)
  if (age < 0.6) m.mark('wave', shape, 0.4 + 1.5 * front, color, 1 - age / 0.6)
  for (let i = 0; i < 14; i++) {
    const a = (i * tau) / 14 + hash(i + r),
      d = r * (0.45 + 1.15 * front * (0.7 + 0.5 * hash(i * 3 + r)))
    m.stamp(
      'smoke',
      x + Math.sin(a) * d,
      floor + 0.55 + 0.9 * f * hash(i + 9),
      z + Math.cos(a) * d,
      (1.1 + 1.6 * front) * (0.7 + 0.5 * hash(i)),
      i % 2 ? '#c9c0ca' : '#8b8494',
      0.85 * fade * fade * saturate(age * 14),
      f,
      i + r,
    )
  }
  if (age < 0.3) {
    m.stamp('flash', x, floor + 0.6, z, r * 3.4, pale, 1 - age / 0.3, f, r, 0.2)
    fx.light(x, floor + 1.6, z, color, 60 * (1 - age / 0.3))
  }
}

// A roar you can see: strokes of ink driven outward from the mouth.
export function howl(
  fx: EffectDraw,
  x: number,
  y: number,
  z: number,
  dx: number,
  dz: number,
  age: number,
  color: string,
  size = 1,
) {
  if (age < 0 || age > 0.8) return
  for (let i = 0; i < 26; i++) {
    const f = ((age * 3.4 + hash(i + 2)) % 1) * saturate(age * 8)
    const a = (tau * (i + 0.6 * hash(i))) / 26,
      from = size * (2.1 + 1.6 * f + 0.5 * hash(i + 4)),
      long = size * (0.5 + 1.3 * hash(i + 6)) * (0.4 + f)
    const c = Math.cos(a),
      h = Math.sin(a)
    // Outward and a little forward, like spray from a shout.
    axis.set(dx * 0.35 + dz * c, h, dz * 0.35 - dx * c).normalize()
    turn.setFromUnitVectors(ahead, axis)
    const thin = 0.075 * size * (1 - f) * saturate((0.8 - age) * 4)
    const r = from + long / 2,
      d = size * (0.6 + 0.35 * r)
    fx.type.put(
      x + dx * d + dz * c * r,
      y + h * r,
      z + dz * d - dx * c * r,
      thin,
      thin,
      long,
      i % 3 ? pale : color,
      turn,
    )
  }
}
const ahead = new Vector3(0, 0, 1)
export const line = Array.from({ length: 12 }, () => new Vector3())
export { axis, turn, up }
