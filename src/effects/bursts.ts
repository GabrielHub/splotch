import { drawRecall, drawReturn } from './revive'
import { RECIPES, type Game, type GameEvent, type Spell } from '../model'
import { ground } from '../collision'
import { family, type Footprint } from '../footprint'
import {
  type EffectDraw,
  hash,
  saturate,
  tau,
  ink,
  brush,
  pale,
  exposed,
  path,
  segment,
  palmReach,
  palmHeight,
  glyphOpacity,
  glyphRadius,
} from './draw'

import { drawImpact } from './impacts'
import { drawBite, drawDraft, drawShard, drawSwallow } from './boons'
import { drawWash } from './washes'
import { drawBlow } from './works'
import { BOSS_LIFESPAN, drawBossBurst } from './bosses'
import { drawMoney } from './coins'
import { drawLampBurst, LAMP_LIFESPAN } from './lamps'
export type Burst = { e: GameEvent; t: number; life: number; slash: boolean }
export type BurstFrame = {
  shape: Footprint
  e: GameEvent
  t: number
  x: number
  z: number
  kind: GameEvent['kind']
  spell: Spell
  dx: number
  dz: number
  id: number
  heavy: boolean | undefined
  c: string
  f: number
  fade: number
  floor: number
  y: number
  r: number
}
// Durations in seconds, before charge and impact-size adjustments.
export const lifespan: Record<GameEvent['kind'], number> = {
  spawn: 0.42,
  heal: 0.42,
  dash: 0.28,
  hit: 0.16,
  death: 0.78,
  cast: 0.23,
  impact: 0.64,
  chain: 0.215,
  dud: 0.61,
  reaction: 0.83,
  beam: 0.39,
  break: 0.7,
  plunge: 0.9,
  rift: 0,
  wave: 0,
  crack: 0.72,
  wash: 0.5,
  recall: 0.6,
  draft: 2.8,
  bite: 0.6,
  shard: 0.34,
  swallow: 0.6,
  press: 0.9,
  sweep: 0.8,
  tumble: 0.7,
  mint: 0.5,
  coin: 0.34,
  broke: 0.5,
  ...LAMP_LIFESPAN,
  ...BOSS_LIFESPAN,
}

const pt = { x: 0, z: 0 }
const scratchShape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const scratchFrame: BurstFrame = {
  shape: scratchShape,
  e: undefined as unknown as GameEvent,
  t: 0,
  x: 0,
  z: 0,
  kind: 'hit',
  spell: 'x',
  dx: 0,
  dz: 0,
  id: 0,
  heavy: undefined,
  c: '',
  f: 0,
  fade: 0,
  floor: 0,
  y: 0,
  r: 1,
}

// Beams use the resolved end point. The inner lance snaps on, a pair of
// streams wind around it, then only collars and ground discharge remain.
function lance(fx: EffectDraw, b: Burst, g: Game) {
  const { e, t, life } = b
  const { x, y, z, dx, dz, r, color: c, id } = e
  if (r < 0.04) return
  const m = fx.magic,
    f = t / life,
    width = (0.32 + (e.charge ?? 0) * 0.19 + (e.heavy ? 0.18 : 0)) * (e.spell === 'y' ? 0.8 : 1),
    live = 1 - saturate((f - 0.2) * 1.65),
    ring = saturate(1 - f * f),
    near = Math.min(palmReach * 0.56, r * 0.5),
    end = near + (r - near) * (1 - (1 - saturate(t * 26)) ** 2),
    // Once the hand lets go the last pulse travels down the same line.
    start = near + (end - near) * saturate((f - 0.23) * 1.72) ** 1.6,
    bore = width * Math.sqrt(live) * (1 + 0.32 * Math.sin(Math.PI * saturate(t * 11))),
    tx = x + dx * end,
    tz = z + dz * end,
    secondary = e.spell === 'xy' ? '#7e83ff' : '#af73ff'
  for (let i = 0; i < path.length; i++) {
    const d = start + ((end - start) * i) / 24
    path[i].set(x + dx * d, y, z + dz * d)
  }
  m.strip(path, bore * 1.9, c, live * 0.27, 'beam', 'beam')
  m.strip(path, bore * 0.8, c, live * 0.77, 'beam', 'beam')
  const mid = (start + end) * 0.5
  if (live > 0.4) fx.light(x + dx * mid, y, z + dz * mid, c, width * 34 * live)
  const run = end - start
  fx.along(x + dx * start, y, z + dz * start, dx * run, 0, dz * run, c, width * 20 * live)
  for (let d = start; d < end; d += 2.4) fx.glow(x + dx * d, z + dz * d, c, width * 30 * live)
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < path.length; i++) {
      const d = start + ((end - start) * i) / 24,
        a = d * 1.96 - fx.clock * 24 + Math.PI * j,
        w = bore * (0.85 + 0.36 * Math.sin(i * 0.51 + f * 3)) * Math.sin((Math.PI * i) / 24),
        side = Math.cos(a) * w
      path[i].set(x + dx * d + dz * side, y + Math.sin(a) * w, z + dz * d - dx * side)
    }
    m.strip(path, bore * 0.44, j ? c : secondary, live * 0.83, 'beam')
  }
  const count = Math.max(1, Math.floor(r / 3))
  for (let i = 0; i < count; i++) {
    const u = (i + saturate(f * 1.8)) / count,
      d = near + (end - near) * u,
      px = x + dx * d,
      pz = z + dz * d,
      size = width * (1.3 + Math.sin(Math.PI * f) * 0.92)
    for (let j = 0; j < path.length; j++) {
      const a = (tau * j) / 24 + f * 8 + i * 1.7,
        h = Math.sin(a) * size,
        w = Math.cos(a) * size,
        flare = width * (1 - j / 24) * 0.66
      path[j].set(px + dz * w - dx * flare, y + h, pz - dx * w - dz * flare)
    }
    m.strip(path, 0.185, c, ring * 0.73)
    const gx = x + (dx * end * (i + 0.53)) / count,
      gz = z + (dz * end * (i + 0.53)) / count
    pt.x = gx
    pt.z = gz
    const floor = ground(g, pt)
    m.stamp('seams', gx, floor, gz, 1.26, c, ring * 0.78, f, id + i)
    if (f < 0.72) fx.bolt(gx, y, gz, dx * 0.53, floor + 0.09 - y, dz * 0.53, secondary, id + i, ring * 0.5)
    m.stamp(
      'smoke',
      gx,
      floor + 0.1 + f * 0.78,
      gz,
      0.62 * (1 + f),
      '#7a6b80',
      Math.sin(Math.PI * f) * 0.6,
      f,
      id + i,
    )
  }
  const sx = x + dx * start,
    sz = z + dz * start
  if (t < 0.23) fx.bolt(sx, y, sz, tx - sx, 0, tz - sz, secondary, id, live * saturate((0.23 - t) * 15))
  m.stamp('glow', sx, y, sz, bore * 3, c, live * 0.87)
  m.stamp('flash', tx, y, tz, width * 6.1, c, ring * 0.85)
  m.stamp('glow', tx, y, tz, width * 4.15, c, live)
  fx.light(tx, y, tz, c, live * 24)
}
function burstFrame(b: Burst, g: Game): BurstFrame {
  const { e, t, life } = b
  const { x, z, kind, spell, dx, dz, id, heavy } = e
  const f = t / life,
    fade = 1 - f,
    floor = ground(g, e),
    y = Math.max(e.y, floor) + 0.14,
    r = Math.max(0.86, e.r)

  scratchShape.x = x
  scratchShape.z = z
  scratchShape.r = r
  scratchShape.spell = spell
  scratchShape.turn = Math.atan2(dx, dz)

  scratchFrame.e = e
  scratchFrame.t = t
  scratchFrame.x = x
  scratchFrame.z = z
  scratchFrame.kind = kind
  scratchFrame.spell = spell
  scratchFrame.dx = dx
  scratchFrame.dz = dz
  scratchFrame.id = id
  scratchFrame.heavy = heavy
  scratchFrame.c = e.color
  scratchFrame.f = f
  scratchFrame.fade = fade
  scratchFrame.floor = floor
  scratchFrame.y = y
  scratchFrame.r = r
  return scratchFrame
}

export function drawBurst(fx: EffectDraw, b: Burst, g: Game, closeup = 0) {
  if (b.e.kind === 'beam') return lance(fx, b, g)
  if (b.e.kind === 'wash') return drawWash(fx, g, b.e, b.t / b.life)
  if (b.e.kind === 'draft') return drawDraft(fx, g, b.e, b.t)
  if (b.e.kind === 'bite') return drawBite(fx, g, b.e, b.t / b.life)
  if (b.e.kind === 'shard') return drawShard(fx, g, b.e, b.t / b.life)
  if (b.e.kind === 'swallow') return drawSwallow(fx, g, b.e, b.t / b.life)
  if (b.e.kind === 'kindle' || b.e.kind === 'snuff') return drawLampBurst(fx, b.e, b.t / b.life)
  if (drawBossBurst(fx, g, b.e, b.t / b.life)) return
  if (b.e.kind === 'recall') return drawRecall(fx, g, b.e, b.t / b.life)
  if (b.e.kind === 'spawn' && b.e.heavy) return drawReturn(fx, g, b.e, b.t / b.life)
  const frame = burstFrame(b, g)
  const { kind, x, y, z, shape, f, fade, r, dx, dz, id, c } = frame
  const m = fx.magic
  if (kind === 'reaction') return reaction(fx, frame)
  if (kind === 'crack') return crack(fx, frame)
  if (kind === 'plunge') {
    // Scraps thrown back up out of the dark by whatever went down.
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4 + id,
        d = (0.3 + hash(i + id)) * (0.5 + 2.2 * f)
      const up = (5.5 + 4 * hash(i * 7 + id)) * Math.sin(Math.PI * Math.min(1, f * 1.1))
      const s = 0.24 * fade * (0.5 + hash(i * 3 + id))
      fx.chip.put(x + Math.cos(a) * d, y + up, z + Math.sin(a) * d, s, s * 0.25, s, i % 3 ? '#f2e8d2' : c)
    }
    return
  }
  if (kind === 'break') return dust(fx, frame)
  if (kind === 'dud') return dud(fx, frame)
  if (kind === 'mint' || kind === 'coin' || kind === 'broke') return drawMoney(fx, frame)
  if (kind === 'chain') {
    const kin = family(b.e.spell)
    if (kin === 'growth' || kin === 'fire') return creep(fx, frame)
    fx.bolt(x, y, z, dx * r, 0, dz * r, c, id, fade)
    return
  }
  if (kind === 'spawn' || kind === 'heal') {
    if (kind === 'heal') m.stamp('glow', x, y + f * 0.57, z, 0.68 * fade, '#afffb2', fade * 0.63)
    m.mark('wave', shape, 0.5 + f, c, fade)
    return
  }
  if (kind === 'dash') {
    for (let j = -1; j <= 1; j += 2) {
      for (let i = 0; i < path.length; i++) {
        const q = 3.2 * f - i * 0.125
        path[i].set(x + q * dx + 0.43 * dz * j, y + 0.52, z + q * dz - 0.43 * dx * j)
      }
      m.strip(path, 0.47, c, fade, true, 'beam')
    }
    return
  }

  if (kind === 'cast' && fx.actorById.get(b.e.owner)?.kind === 'player') {
    // Let the seal recoil from its charged size as the spell breaks free.
    const charge = b.e.charge ?? 0
    if (charge > 0) {
      shape.r = glyphRadius(!!frame.heavy, charge)
      const strength = glyphOpacity(charge) * fx.quiet(g, b.e.owner)
      m.mark('glyph', shape, 1 + 0.25 * (1 - fade ** 3), c, strength * fade ** 2, charge, 0, -fx.clock)
    }
    if (!b.slash) return release(fx, frame, charge)
  }
  if (b.slash) return slash(fx, frame)
  if (kind === 'hit' || kind === 'cast') return hit(fx, frame)
  // Knockouts already carry an impact, persistent pigment and a ragdoll.
  // Keep the ink crown low to preserve the silhouette of the falling body.
  if (kind === 'death') {
    const d = 1 - 0.89 * fade ** 4
    m.mark('wave', shape, d * 1.33, c, fade ** 2, f, id)
    m.surfaces.sheet(shape, d, 0.74 * Math.sin(Math.PI * Math.sqrt(f)), c, f, true, fade * 0.76, id)
    m.stamp('flash', x, y + 0.64, z, r * 1.53, c, fade ** 8, f, id, hash(id) - 0.5)
    return
  }

  if (b.e.small) return drawBlow(fx, frame)
  drawImpact(fx, frame, g, closeup)
}

function reaction(fx: EffectDraw, frame: BurstFrame) {
  const { spell, f, x, y, z, r, shape, fade, id, c } = frame
  const m = fx.magic
  const front = 1 - (1 - saturate(f * 1.8)) ** 3
  if (spell === 'xy' || spell === 'xa') {
    m.mark('foam', shape, front * 1.16, '#08c6ff', fade * 0.76, f, id)
    m.surfaces.sheet(
      shape,
      front,
      Math.min(1.53, r) * Math.sin(Math.sqrt(f) * Math.PI),
      c,
      f,
      true,
      fade * 0.88,
      id,
    )
  }
  for (let i = 0; i < 4; i++) {
    const dye = ink(spell[i % 2] as Spell)
    fx.spiral(x, y + 0.14, z, r * front * 0.92, 0.86 * fade, id + f * 6 + i * tau * 0.25, dye, fade, 2.32)
  }
}

// Plating gives way at chest height. The fault it leaves on the floor
// outlasts the flash, in the yellow of the opening it warns of.
function crack(fx: EffectDraw, frame: BurstFrame) {
  const { x, y, z, r, shape, t, f, fade, id, floor } = frame
  const m = fx.magic
  const front = 1 - (1 - saturate(f * 2.6)) ** 3
  shape.r = r * 1.5
  m.mark('crack', shape, 0.9 + 0.4 * front, exposed, fade, f, id)
  m.mark('wave', shape, 0.5 + front * 1.5, pale, fade * fade, f, id)
  const snap = saturate(1 - t * 7)
  m.stamp('flash', x, y, z, r * 4.4, pale, snap, f, id, 0.5)
  m.stamp('flash', x, y, z, r * 4.4, exposed, snap, f, id, -0.62)
  m.stamp('glow', x, y, z, r * (1.6 + front), exposed, fade * fade * 0.8)
  if (t < 0.3) fx.light(x, Math.max(y, floor + 1), z, exposed, 46 * (1 - t / 0.3))
}

// Grit rolls out along the floor from broken stone. It stays below the waist
// and is gone in a moment, so it never passes for steam you can hide in.
function dust(fx: EffectDraw, { x, z, f, fade, id, floor }: BurstFrame) {
  const roll = 1 - fade ** 3
  for (let i = 0; i < (fx.high ? 5 : 3); i++) {
    const a = id + i * 2.4,
      d = 0.3 + (0.7 + 0.5 * hash(id + i)) * roll
    fx.magic.stamp(
      'smoke',
      x + Math.sin(a) * d,
      floor + 0.5 + 0.3 * f,
      z + Math.cos(a) * d,
      0.8 + 0.8 * roll,
      i % 2 ? '#c3bac4' : '#8f8896',
      0.9 * Math.sqrt(fade) * saturate(f * 12),
      f,
      id + i,
    )
  }
}

function dud(fx: EffectDraw, frame: BurstFrame) {
  const { x, y, z, f, fade, t, id, c, spell } = frame
  const m = fx.magic
  // Four rejected slots scatter a fleck of each color.
  const colors = spell === 'oops' ? 'xbya' : spell
  for (let j = 0; j < 4; j++) {
    const a = (j * tau) / 4 + t * 6
    const d = 1.57 * fade * fade
    m.stamp(
      'glow',
      x + Math.cos(a) * d,
      y + 0.54,
      z + Math.sin(a) * d,
      0.39,
      ink(colors[j % colors.length] as Spell),
      fade,
    )
  }
  const k = 1 - saturate(f * 1.55)
  // Only a whiff that hurts the caster wears the red cross.
  const kind = RECIPES[spell].dud
  if (kind === 'burst' || kind === 'shock') fx.misfire(x, z, 0.18 + k * 1.31, fade)
  for (let i = 0; i < 4; i++)
    fx.spiral(
      x,
      y + 0.32,
      z,
      0.16 + k * 1.44,
      k * 0.75,
      id - t * 9 + i * tau * 0.25,
      i % 2 ? c : ink(colors[i % colors.length] as Spell),
      fade,
      2.9,
    )
  m.stamp('smoke', x, y + 0.35 + f, z, 1.1 + f * 0.7, kind === 'burst' ? '#392c41' : c, fade, f, id)
  m.stamp('flash', x, y + 0.41, z, 2, c, saturate(1 - t * 8), f, id, 0.7)
}

// Keep the bright point at the hand, then peel the last threads of the charge
// forward. The attack itself travels independently of this short wake.
function release(fx: EffectDraw, frame: BurstFrame, charge: number) {
  const { e, dx, dz, spell, f, fade, c, heavy } = frame
  const x = e.x + dx * palmReach,
    y = e.y - 1 + palmHeight,
    z = e.z + dz * palmReach
  const size = 0.54 + charge * 0.34 + (heavy ? 0.17 : 0)
  const m = fx.magic
  m.stamp('flash', x, y, z, 2.8 * size, c, fade ** 3, f, e.id, 0.13)
  m.stamp('glow', x, y, z, size * (1 + fade), c, fade ** 2)
  const style = brush(spell)
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < segment.length; i++) {
      const u = i / (segment.length - 1)
      const ahead = size * (1 - fade ** 2) * (1.35 - 1.12 * u)
      const a = 0.28 + 2.4 * u + f * 2
      const radius = side * size * (0.13 + 0.72 * f) * (1 - u * 0.78)
      const offset = radius * Math.cos(a)
      segment[i].set(x + dx * ahead + dz * offset, y + radius * Math.sin(a), z + dz * ahead - dx * offset)
    }
    m.strip(segment, size * 0.26 * fade, c, fade, true, style)
  }
}

function slash(fx: EffectDraw, frame: BurstFrame) {
  const { x, y, z, dx, dz, heavy, f, r, c, spell, fade } = frame
  const m = fx.magic
  const span = 1 - (1 - saturate(f * 4)) ** 2
  const force = Math.sin(Math.sqrt(f) * Math.PI)
  for (let j = 0; j < (heavy ? 2 : 1); j++) {
    const a = Math.atan2(dx, dz) + Math.PI * j + 2.4 * f + 0.26
    for (let i = 0; i < path.length; i++) {
      const q = (i / 24) * span,
        theta = a - 2.95 * q,
        d = r * (0.5 + 0.52 * Math.sin(f ** 0.6 * Math.PI)) * (1 - q * 0.17)
      path[i].set(x + Math.sin(theta) * d, y + (q - 0.5) * 1.46, z + Math.cos(theta) * d)
    }
    m.strip(path, 0.78 * force, c, force, 'slash', brush(spell))
    m.strip(path, 0.19 * force, pale, fade, 'slash')
    m.stamp('glow', path[0].x, path[0].y, path[0].z, 1.1 * force, c, fade)
  }
}

function hit(fx: EffectDraw, frame: BurstFrame) {
  const { e, x, y, z, kind, c, t, id, f, fade } = frame
  const m = fx.magic
  if (e.shock) {
    const target = e.target ? fx.actorById.get(e.target) : undefined
    if (target && target.hp > 0) {
      const s = target.scale
      for (let side = -1; side <= 1; side += 2) {
        const angle = t * 13 + id + side * 1.8
        fx.bolt(
          target.x + side * s * 0.42,
          target.y + s * (1.48 + 0.26 * Math.sin(angle)),
          target.z,
          side * s * (0.33 + 0.27 * Math.cos(angle)),
          -1.14 * s,
          Math.sin(angle) * 0.39 * s,
          '#9275ff',
          id + side,
          0.72 * saturate(fade * 2),
        )
      }
    }
    if (t >= lifespan.hit) return
  }
  const tint = e.friendly ? '#ff174a' : c
  const flash = e.shock ? t / lifespan.hit : f
  m.stamp(
    'flash',
    x,
    y,
    z,
    kind === 'hit' ? 2.42 : 1.6,
    tint,
    1 - flash,
    flash,
    id,
    e.friendly ? 0.83 : hash(id) * 0.8 - 0.4,
  )
  m.stamp('glow', x, y, z, 1.04, tint, 1 - flash)
  if (e.friendly) m.stamp('flash', x, y, z, 2.42, tint, fade, f, id, -0.83)
}

// What links two bodies is a vine for Growth and a fuse of flame for Fire.
function creep(fx: EffectDraw, { x, y, z, dx, dz, r, id, f, fade, spell }: BurstFrame) {
  const grow = saturate(f * 5)
  for (let i = 0; i < path.length; i++) {
    const u = (i / 24) * grow,
      sway = Math.sin(u * 13 + id) * 0.26 * Math.sin(u * Math.PI)
    path[i].set(
      x + dx * r * u + dz * sway,
      y - 0.62 + 0.3 * Math.abs(Math.sin(u * 10 + id)),
      z + dz * r * u - dx * sway,
    )
  }
  const fire = family(spell) === 'fire'
  fx.magic.strip(path, fire ? 0.85 : 0.6, fire ? '#ff6a1c' : '#5fce32', fade, true, fire ? 'fire' : 'leaf')
}
