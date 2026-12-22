import { form, lane, recipe, type Actor, type Game, type GameEvent } from '../model'
import { traceLane, washPlan } from '../combat'
import { family } from '../footprint'
import { ground } from '../collision'
import { type EffectDraw, hash, ink, path, saturate, segment, tau, up, rot } from './draw'

// The strips a Mage sends out in front: a pouring stream, a rolling surge, a
// cone of fire and vines along the floor. Each keeps one plain silhouette, so
// a glance tells which element left the hand.
const pt = { x: 0, z: 0 }
const mark = { x: 0, z: 0, r: 1, spell: 'x' as const, turn: 0 }

function floorAt(g: Game, x: number, z: number) {
  pt.x = x
  pt.z = z
  return ground(g, pt)
}

// Drawn from the caster's own state, so a held stream never flickers
// between beats and bends with the aim.
export function drawStream(fx: EffectDraw, g: Game, a: Actor) {
  if (a.attack !== 'light' || !(a.charge > 0) || a.role !== 'mage') return
  const spell = recipe(a.queue)
  if (form(spell, a.role, 'light') !== 'stream') return
  const strip = lane(spell, false, a.charge)!
  const { length } = traceLane(g, a, strip)
  const { x, y, z, dx, dz } = a
  const m = fx.magic,
    t = fx.clock,
    c = ink(spell),
    wide = strip.half * 1.25
  const drop = floorAt(g, x + dx * length, z + dz * length) + 0.25 - (y + 1.15)
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < path.length; i++) {
      const u = i / 24,
        d = 0.5 + (length - 0.5) * u,
        sway = Math.sin(u * 9 - t * 26 + j * 2.1) * (0.05 + 0.22 * u) * wide
      const side = j ? (j === 1 ? 1 : -1) * wide * (0.12 + 0.3 * u) + sway : sway * 0.4
      path[i].set(x + dx * d + dz * side, y + 1.15 + drop * u * u + sway * 0.3, z + dz * d - dx * side)
    }
    m.strip(path, j ? wide * 0.9 : wide * 1.7, j ? c : '#0a8fe6', 1, false, 'wave')
  }
  // Drops tear off along the way and the far end boils into foam.
  for (let i = 0; i < 14; i++) {
    const u = (hash(i) + t * 2.6) % 1,
      d = 0.6 + (length - 0.6) * u,
      side = (hash(i + 31) - 0.5) * 2.2 * wide * (0.4 + u)
    const s = 0.035 + 0.05 * hash(i + 7)
    fx.drops.put(
      x + dx * d + dz * side,
      y + 1.25 + drop * u * u + Math.sin(u * Math.PI) * 0.35 * hash(i + 3),
      z + dz * d - dx * side,
      s,
      s,
      s * 1.6,
      i % 3 ? '#9beaff' : '#e4f8ff',
    )
  }
  mark.x = x + dx * length
  mark.z = z + dz * length
  mark.r = 1.1 + 0.12 * Math.sin(t * 21)
  mark.turn = Math.atan2(dx, dz)
  m.mark('foam', mark, 1, c, 0.8, (t * 2.4) % 1)
}

export function drawWash(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const kind = family(e.spell)
  if (kind === 'fire') return flames(fx, g, e, f)
  if (kind === 'growth') return vines(fx, g, e, f)
  if (e.heavy) surge(fx, g, e, f)
}

function flames(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const { x, z, dx, dz, r, id } = e
  const strip = lane(e.spell, !!e.heavy, e.charge ?? 0)!
  const m = fx.magic
  const y = floorAt(g, x, z)
  const front = 1 - (1 - saturate(f * 2.6)) ** 3
  const tail = saturate((f - 0.35) * 1.6)
  const fade = 1 - saturate((f - 0.45) / 0.55)
  const half = Math.atan2(strip.half + strip.spread * r, r)
  const tongues = e.heavy ? 9 : 7
  for (let j = 0; j < tongues; j++) {
    const q = (2 * (j + 0.5)) / tongues - 1
    const angle = q * half
    const nx = dx * Math.cos(angle) + dz * Math.sin(angle),
      nz = dz * Math.cos(angle) - dx * Math.sin(angle)
    const reach = r * front * (0.84 + 0.2 * hash(id + j))
    for (let i = 0; i < path.length; i++) {
      const u = tail + (1 - tail) * (i / 24),
        d = 0.5 + (reach - 0.5) * u,
        lick = Math.sin(u * 8 - f * 15 + j * 1.9) * 0.24 * u
      path[i].set(x + nx * d + nz * lick, y + 1.05 - 0.55 * u + 0.5 * u * u + f * 0.5, z + nz * d - nx * lick)
    }
    m.strip(
      path,
      (e.heavy ? 1.15 : 0.86) * (0.7 + 0.5 * fade),
      j % 2 ? '#ff4a12' : '#ff9416',
      fade,
      true,
      'fire',
    )
  }
  const puffs = (e.heavy ? 22 : 15) * (fx.high ? 1 : 0.6)
  for (let i = 0; i < puffs; i++) {
    const u = Math.sqrt(hash(id + i * 3)),
      angle = (hash(id + i * 7) * 2 - 1) * half,
      d = r * front * u
    const px = x + d * (dx * Math.cos(angle) + dz * Math.sin(angle)),
      pz = z + d * (dz * Math.cos(angle) - dx * Math.sin(angle))
    const size = (0.45 + 0.75 * u) * (e.heavy ? 1.3 : 1)
    m.stamp(
      'flame',
      px,
      y + 0.6 + f * (0.6 + u),
      pz,
      size,
      i % 3 ? '#ff5a1c' : '#ffb63d',
      0.75 * fade,
      f,
      id + i,
    )
  }
  m.stamp('flash', x + dx * 0.8, y + 1.1, z + dz * 0.8, 2.3, '#ffd27a', saturate(1 - f * 5))
  fx.light(x + dx * r * 0.5, y + 1.2, z + dz * r * 0.5, '#ff7a26', (e.heavy ? 60 : 34) * fade)
}

function surge(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const { x, z, dx, dz, r, id, color: c } = e
  const strip = lane(e.spell, true, e.charge ?? 0)!
  const m = fx.magic
  const run = saturate(f * 1.35)
  const d = 0.8 + (r - 0.8) * (1 - (1 - run) ** 1.7)
  const height = (1.25 + 0.75 * (e.charge ?? 0)) * Math.sin(Math.PI * saturate(0.16 + run * 0.84)) ** 0.6
  const spent = saturate((f - 0.72) / 0.28)
  // The main wave, with a lower one running behind it.
  for (let row = 0; row < 2; row++) {
    const back = d - row * 1.35
    if (back < 0.3) continue
    const half = strip.half + strip.spread * back
    m.breakers.wave(c, row ? 0.8 : 1.15, (u, crest) => {
      const q = Math.sin((u - 0.5) * Math.PI),
        ahead = Math.min(r, back + (1 - q * q) * 0.75 - 0.4)
      crest.x = x + dx * ahead + dz * q * half
      crest.z = z + dz * ahead - dx * q * half
      crest.y = floorAt(g, crest.x, crest.z) + 0.04
      // The ends trail behind and curl outward.
      const turn = q * 0.42
      crest.dx = dx * Math.cos(turn) + dz * Math.sin(turn)
      crest.dz = dz * Math.cos(turn) - dx * Math.sin(turn)
      crest.girth = Math.sqrt(1 - q * q)
      crest.height =
        height * (row ? 0.55 : 1) * (1 - q * q) ** 0.7 + 0.07 * crest.girth * Math.sin(q * 11 + id + f * 20)
      return saturate(crest.girth * 3) * (1 - spent)
    })
  }
  for (let i = 0; i < (fx.high ? 20 : 10); i++) {
    const q = hash(id + i) * 2 - 1,
      half = strip.half + strip.spread * d,
      ahead = d + 0.5 * hash(i + 9)
    const s = 0.05 + 0.07 * hash(i + 4)
    const px = x + dx * ahead + dz * q * half,
      pz = z + dz * ahead - dx * q * half
    fx.drops.put(
      px,
      floorAt(g, px, pz) + height * (0.7 + 0.7 * hash(i + 17)),
      pz,
      s,
      s,
      s,
      i % 3 ? '#a4ecff' : '#e4f8ff',
    )
  }
  mark.x = x + dx * d
  mark.z = z + dz * d
  mark.r = strip.half * 1.15
  mark.turn = Math.atan2(dx, dz)
  m.mark('foam', mark, 1, c, 0.85 * (1 - saturate((f - 0.7) / 0.3)), f, id)
}

function vines(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const { x, z, dx, dz, r, id } = e
  const strip = lane(e.spell, !!e.heavy, e.charge ?? 0)!
  const m = fx.magic
  // Shoot out, hold on, then draw back into the floor.
  const grow = 1 - (1 - saturate(f * 4.5)) ** 2
  const sink = saturate((f - 0.62) / 0.38)
  const count = e.heavy ? 5 : 2
  for (let j = 0; j < count; j++) {
    const q = count > 2 ? (j / (count - 1)) * 2 - 1 : j ? 0.5 : -0.5
    const width = e.heavy ? strip.half : 0.24
    for (let i = 0; i < path.length; i++) {
      const u = i / 24,
        d = 0.35 + (r - 0.35) * grow * u
      const side = width * q * Math.min(1, u * 4) + Math.sin(u * 13 + j * 2.6 + id) * (e.heavy ? 0.24 : 0.2)
      const px = x + dx * d + dz * side,
        pz = z + dz * d - dx * side
      const hump = Math.abs(Math.sin(u * 9.5 + j * 1.7)) * (e.heavy ? 0.42 : 0.3)
      path[i].set(px, floorAt(g, px, pz) + 0.12 + hump * (1 - sink) - sink * 0.2, pz)
    }
    m.strip(path, e.heavy ? 0.5 : 0.62, j % 2 ? '#2fae2f' : '#7fe83a', 1 - sink, true, 'leaf')
    for (let i = 2; i < path.length; i += e.heavy ? 5 : 6) {
      const p = path[i]
      const s = (e.heavy ? 0.62 : 0.42) * grow * (1 - sink)
      fx.grasses.put(p.x, p.y - 0.05, p.z, s, s * 0.9, s, '#ffffff', rot.setFromAxisAngle(up, i + j))
    }
  }
  if (e.heavy) return
  // A lash closes on whatever it caught.
  const ex = x + dx * r,
    ez = z + dz * r,
    ey = floorAt(g, ex, ez)
  for (let i = 0; i < segment.length; i++) {
    const u = i / 9,
      a = u * tau * 1.4 + id
    segment[i].set(ex + Math.cos(a) * 0.6, ey + 0.15 + u * 1.1 * grow, ez + Math.sin(a) * 0.6)
  }
  m.strip(segment, 0.5, '#7fe83a', grow * (1 - sink), true, 'leaf')
}

// The aim shows the exact strip, and the reaction it is about to set off in
// that reaction's own color.
export function drawLane(fx: EffectDraw, g: Game, a: Actor, quiet: number) {
  const plan = washPlan(g, a)
  if (!plan) return false
  const { strip, at, r, reaction } = plan
  const { x, z, dx, dz } = a
  const c = plan.friendly ? '#ff1447' : ink(recipe(a.queue))
  const y = a.y + 0.1
  const near = 0.55,
    far = strip.length
  const w0 = strip.half + strip.spread * near,
    w1 = strip.half + strip.spread * far
  for (let s = -1; s <= 1; s += 2) {
    const sx = x + dx * near + dz * w0 * s,
      sz = z + dz * near - dx * w0 * s
    const tx = x + dx * far + dz * w1 * s,
      tz = z + dz * far - dx * w1 * s
    fx.line(sx, y, sz, tx - sx, 0, tz - sz, 0.035, c)
  }
  // Chevrons run outward so the direction reads even at a standstill.
  for (let i = 0; i < 4; i++) {
    const u = (i / 4 + fx.clock * 0.7) % 1,
      d = near + (far - near) * u,
      w = (strip.half + strip.spread * d) * 0.8,
      back = Math.min(0.5, w * 0.6)
    for (let s = -1; s <= 1; s += 2)
      fx.line(
        x + dx * d,
        y,
        z + dz * d,
        dz * w * s - dx * back,
        0,
        -dx * w * s - dz * back,
        0.03 * quiet * (1.3 - u),
        c,
      )
  }
  fx.line(x + dx * far + dz * w1, y, z + dz * far - dx * w1, -dz * w1 * 2, 0, dx * w1 * 2, 0.035, c)
  if (at && reaction) {
    const shape = { x: at.x, z: at.z, r, spell: reaction, turn: Math.atan2(dx, dz) }
    fx.magic.mark('danger', shape, 1, ink(reaction), 0.9, 0.06)
    fx.magic.stamp('glow', at.x, ground(g, at) + 0.4, at.z, 0.6, ink(reaction), 0.8)
  }
  if (plan.friendly) fx.misfire(x + dx * far * 0.5, y + 0.1, z + dz * far * 0.5, 0.6, 0.8)
  return true
}
