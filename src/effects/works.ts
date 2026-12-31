import type { Vector3 } from 'three'
import type { BurstFrame } from './bursts'
import type { Game, Hazard, Spell } from '../model'
import { MINE_FUSE } from '../combat'
import { family, steams, type Footprint } from '../footprint'
import { ground } from '../collision'
import { EELS, FLOOD, TWISTER, WORKS, WORK_UNIT, eel, twister, type Blow, type Work } from '../works'
import { type EffectDraw, hash, ink, pale, path, rot, saturate, segment, tau, up } from './draw'

// Every big mix has a body of its own that stands, rolls or grows where its
// blows land. The bursts themselves stay small, so the body is what you read.
type Stage = {
  fx: EffectDraw
  g: Game
  h: Hazard
  w: Work
  // Anchor, heading and scale.
  x: number
  z: number
  y: number
  dx: number
  dz: number
  k: number
  // Seconds since the first blow, negative through the windup.
  now: number
  // Grows through the windup and shrinks at the very end.
  grow: number
  out: number
  c: string
}
const pt = { x: 0, z: 0 }
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const spot = { x: 0, z: 0, y: 0 }

function floorAt(g: Game, x: number, z: number) {
  pt.x = x
  pt.z = z
  return ground(g, pt)
}
function place(s: Stage, f: number, side: number) {
  spot.x = s.x + (s.dx * f - s.dz * side) * s.k
  spot.z = s.z + (s.dz * f + s.dx * side) * s.k
  spot.y = floorAt(s.g, spot.x, spot.z)
  return spot
}
function stage(fx: EffectDraw, g: Game, h: Hazard, elapsed: number): Stage | undefined {
  const w = WORKS[h.spell]
  if (!w) return
  const at = w.from === 'follow' ? fx.actorById.get(h.owner) : h
  if (!at) return
  const now = elapsed - w.wind
  return {
    fx,
    g,
    h,
    w,
    x: at.x,
    z: at.z,
    y: floorAt(g, at.x, at.z),
    dx: at.dx,
    dz: at.dz,
    k: h.r / WORK_UNIT,
    now,
    grow: saturate(elapsed / w.wind),
    out: saturate((w.last - now) / 0.22 + 0.25),
    c: ink(h.spell),
  }
}

// The ground a work will touch. Many small blows collapse into one outline,
// so a warning never turns into a pile of rings.
function outlines(w: Work) {
  const hunts = w.blows.filter((b) => b.seek !== undefined || b.hop !== undefined)
  const rings = w.blows.filter((b) => b.hollow !== undefined)
  const spots: { f: number; s: number; r: number; loud: boolean }[] = []
  // A path from the caster needs only enough rings to show where it runs.
  const near = w.from === 'caster' ? 1.9 : 0.3
  const add = (f: number, s: number, r: number, loud = false) => {
    const old = spots.find((p) => Math.hypot(p.f - f, p.s - s) < near)
    if (!old) spots.push({ f, s, r, loud })
    else {
      old.r = Math.max(old.r, r)
      old.loud ||= loud
    }
  }
  if (hunts.length && !hunts[0].near && w.from !== 'caster')
    add(0, 0, Math.max(...hunts.map((b) => b.within ?? 5)))
  else if (rings.length) add(0, 0, Math.max(...w.blows.map((b) => b.r)))
  else if (w.mines) add(0, 0, w.mines.r)
  else {
    // A sweep that turns with the caster only shows the middle of its arc.
    for (const b of w.blows)
      if (w.from !== 'follow' || Math.abs(b.s) < b.f * 0.2 || !b.f) add(b.f, b.s, b.r, b.loud)
    if (spots.length > 10) {
      const reach = Math.max(...spots.map((p) => Math.hypot(p.f, p.s) + p.r))
      spots.length = 0
      add(0, 0, reach)
    }
  }
  if (w.pull) add(0, 0, w.pull.r)
  return spots
}
const OUTLINES = {} as Partial<Record<Spell, ReturnType<typeof outlines>>>

// `risk` is asked only about the blows that can hurt the team.
export function drawPlan(
  fx: EffectDraw,
  g: Game,
  h: Hazard,
  elapsed: number,
  tint: string,
  opacity: number,
  risk: (at: Footprint) => boolean,
) {
  const s = stage(fx, g, h, elapsed)
  if (!s) return
  const spots = (OUTLINES[h.spell] ??= outlines(s.w))
  const heal = s.w.blows.some((b) => b.mend)
  for (let i = 0; i < spots.length; i++) {
    const { f, s: side, r, loud } = spots[i]
    const p = place(s, f, side)
    shape.x = p.x
    shape.z = p.z
    shape.r = r * s.k
    shape.spell = h.spell
    shape.turn = Math.atan2(s.dx, s.dz)
    const danger = loud && risk(shape)
    fx.magic.mark(
      heal ? 'sanctuary' : 'danger',
      shape,
      1,
      danger ? '#ff1447' : tint,
      danger ? 0.9 : opacity / Math.sqrt(spots.length > 3 ? 2 : 1),
      0.06 + 0.9 * s.grow * +(elapsed > 0),
      h.id,
    )
    if (danger) fx.misfire(p.x, p.z, Math.min(1, r * 0.4), 0.78)
  }
}

export function drawWork(fx: EffectDraw, g: Game, h: Hazard, elapsed: number) {
  const s = stage(fx, g, h, elapsed)
  if (s) BODIES[h.spell]?.(s)
}

const ease = (n: number) => 1 - (1 - saturate(n)) ** 3
// How far through its beats a traveling work has come, in blows.
const pace = (s: Stage, every: number, count: number) => Math.max(0, Math.min(count - 1, s.now / every))

// ---- Shared pieces ----

function ribbon(points: Vector3[], n: number, make: (u: number, p: Vector3) => void) {
  for (let i = 0; i < n; i++) make(i / (n - 1), points[i])
}
// A closed ring of water, fire or petals at one distance from the middle.
function hoop(
  s: Stage,
  r: number,
  height: number,
  width: number,
  c: string,
  alpha: number,
  brush: 'wave' | 'fire' | 'leaf',
  inward = false,
) {
  const { fx, g } = s
  if (brush === 'wave') {
    const way = inward ? -1 : 1
    for (let half = 0; half < 2; half++)
      fx.magic.breakers.wave(c, width * Math.min(1, r * 0.6), (u, crest) => {
        const a = (u + half) * Math.PI
        crest.dx = Math.cos(a) * way
        crest.dz = Math.sin(a) * way
        crest.x = s.x + Math.cos(a) * r
        crest.z = s.z + Math.sin(a) * r
        crest.y = floorAt(g, crest.x, crest.z) + 0.04
        crest.girth = 1
        crest.height = height * (0.85 + 0.15 * Math.sin(a * 9 + fx.clock * 8))
        return alpha
      })
    return
  }
  for (let half = 0; half < 2; half++) {
    ribbon(path, path.length, (u, p) => {
      const a = (u + half) * Math.PI
      const x = s.x + Math.cos(a) * r,
        z = s.z + Math.sin(a) * r
      p.set(x, floorAt(g, x, z) + height * (0.85 + 0.15 * Math.sin(a * 9 + fx.clock * 8)), z)
    })
    fx.magic.strip(path, width, c, alpha, false, brush)
  }
}
// A wall of water across the heading.
function breaker(s: Stage, f: number, half: number, height: number, c: string, crest: string, alpha: number) {
  const { fx } = s
  for (let row = 0; row < 2; row++)
    fx.magic.breakers.wave(row ? c : crest, (row ? 0.85 : 1.15) * s.k, (u, v) => {
      const q = Math.sin((u - 0.5) * Math.PI)
      // The heading turns outward along the crest, so the ends curl away.
      const turn = q * 0.42,
        cos = Math.cos(turn),
        sin = Math.sin(turn)
      v.dx = s.dx * cos - s.dz * sin
      v.dz = s.dz * cos + s.dx * sin
      const p = place(s, f + (1 - q * q) * 0.6 - row * 1.3, q * half)
      v.x = p.x
      v.y = p.y + 0.04
      v.z = p.z
      v.girth = Math.sqrt(1 - q * q)
      v.height =
        height * (row ? 0.6 : 1) * (1 - q * q) ** 0.7 + 0.06 * v.girth * Math.sin(q * 11 + fx.clock * 16)
      return saturate(v.girth * 3) * alpha
    })
  for (let i = 0; i < (fx.high ? 14 : 7); i++) {
    const p = place(s, f + 0.5 + hash(i + 3) * 0.7, (hash(i) * 2 - 1) * half)
    const d = 0.05 + 0.06 * hash(i + 5)
    fx.drops.put(
      p.x,
      p.y + height * (0.6 + 0.6 * hash(i + Math.floor(fx.clock * 12))),
      p.z,
      d,
      d,
      d,
      '#dff6ff',
    )
  }
}
function cloud(s: Stage, f: number, side: number, r: number, height: number, c: string, alpha: number) {
  const { fx } = s
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4,
      d = r * Math.sqrt(i / 11) * 0.85
    const p = place(s, f, side)
    fx.magic.stamp(
      'smoke',
      p.x + Math.cos(a) * d,
      p.y + height + 0.25 * Math.sin(fx.clock * 1.7 + i) - (i % 3) * 0.16,
      p.z + Math.sin(a) * d * 0.8,
      r * (0.62 + 0.2 * hash(i)),
      i % 3 ? c : pale,
      alpha * (i % 3 ? 1 : 0.55),
      0.25 + 0.1 * Math.sin(fx.clock + i),
      i * 17,
    )
  }
}
function rain(s: Stage, f: number, side: number, r: number, height: number, c: string, n: number) {
  const { fx } = s
  for (let i = 0; i < (fx.high ? n : n / 2); i++) {
    const a = i * 2.4,
      d = r * Math.sqrt(hash(i + 2)),
      fall = (hash(i) + fx.clock * 2.4) % 1
    const p = place(s, f, side)
    fx.line(p.x + Math.cos(a) * d, p.y + height * (1 - fall), p.z + Math.sin(a) * d, 0, -0.42, 0, 0.017, c)
  }
}
function flame(s: Stage, x: number, y: number, z: number, size: number, alpha: number, seed: number) {
  const { fx } = s
  for (let i = 0; i < 4; i++) {
    const u = (hash(seed + i) + fx.clock * 1.5) % 1
    fx.magic.stamp(
      'flame',
      x + (hash(seed + i * 3) - 0.5) * size * 0.7,
      y + size * (0.35 + u * 1.3),
      z + (hash(seed + i * 5) - 0.5) * size * 0.4,
      size * (1.15 - 0.6 * u),
      i % 3 ? '#ff541c' : '#ffb63d',
      alpha * (1 - u * u),
      u,
      seed + i,
    )
  }
}
function rockfall(s: Stage, b: Blow, seed: number) {
  const wait = b.t - s.now
  if (wait <= 0 || wait > 0.5) return
  const { fx } = s
  const q = wait / 0.5,
    p = place(s, b.f, b.s),
    size = b.r * s.k * 0.26,
    x = p.x - q * 3.4,
    y = p.y + q * 9 + size,
    z = p.z - q * 1.6
  fx.magic.rock(x, y, z, size, fx.clock + seed)
  ribbon(segment, segment.length, (u, v) => v.set(x - u * 1.6, y + u * 4.2, z - u * 0.75))
  fx.magic.strip(segment, size * 2.6, s.c, 0.85, true, 'fire')
  fx.magic.stamp('glow', x, y, z, size * 2.4, s.c, 0.6)
}
// Growth keeps low and thick, so roots never hide a body.
function vine(
  s: Stage,
  f0: number,
  s0: number,
  f1: number,
  s1: number,
  width: number,
  reach: number,
  alpha: number,
  c: string,
  seed: number,
) {
  const { fx } = s
  ribbon(path, path.length, (u, v) => {
    const q = u * reach,
      sway = Math.sin(u * 12 + seed) * 0.22
    const p = place(s, f0 + (f1 - f0) * q + sway * 0.5, s0 + (s1 - s0) * q + sway)
    v.set(p.x, p.y + 0.12 + 0.34 * Math.abs(Math.sin(u * 9 + seed)), p.z)
  })
  fx.magic.strip(path, width, c, alpha, true, 'leaf')
}
function thorn(s: Stage, x: number, y: number, z: number, height: number, seed: number, c: string) {
  const { fx } = s
  for (let j = 0; j < 3; j++) {
    const a = seed + (j * tau) / 3
    ribbon(segment, segment.length, (u, v) =>
      v.set(
        x + Math.cos(a + u * 1.6) * 0.42 * (1 - u * 0.55),
        y + height * u,
        z + Math.sin(a + u * 1.6) * 0.42 * (1 - u * 0.55),
      ),
    )
    fx.magic.strip(segment, 0.46, c, 1, true, 'leaf')
  }
  fx.grasses.put(
    x,
    y - 0.03,
    z,
    height * 0.6,
    height * 0.42,
    height * 0.6,
    '#ffffff',
    rot.setFromAxisAngle(up, seed),
  )
}
function tree(s: Stage, f: number, side: number, size: number, bloom: string, lean = 0) {
  const { fx } = s
  const p = place(s, f, side),
    { x, y, z } = p
  if (size < 0.03) return
  const height = 3 * size,
    fall = Math.sin(lean),
    rise = Math.cos(lean)
  const at = (u: number, v: Vector3, dx = 0, dz = 0) =>
    v.set(x + s.dx * fall * height * u + dx, y + rise * height * u + 0.1, z + s.dz * fall * height * u + dz)
  for (let j = 0; j < 3; j++) {
    const a = (j * tau) / 3
    ribbon(segment, segment.length, (u, v) =>
      at(u, v, Math.cos(a + u * 2) * 0.3 * size * (1.4 - u), Math.sin(a + u * 2) * 0.3 * size * (1.4 - u)),
    )
    fx.magic.strip(segment, 0.62 * size, j ? '#7a4f35' : '#a06a42', 1, true, 'leaf')
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      d = 1.25 * size * Math.sqrt(i / 9)
    at(0.86 + 0.16 * hash(i), segment[0], Math.cos(a) * d, Math.sin(a) * d)
    const v = segment[0],
      b = size * (1.1 + 0.4 * hash(i + 4))
    ;(i % 3 ? fx.grasses : fx.flowers).put(
      v.x,
      v.y - 0.25 * size,
      v.z,
      b,
      b * 0.9,
      b,
      i % 3 ? '#ffffff' : bloom,
      rot.setFromAxisAngle(up, a),
    )
  }
}
function pylon(s: Stage, f: number, side: number, height: number) {
  const { fx } = s
  const { x, y, z } = place(s, f, side)
  fx.line(x, y, z, 0, height, 0, 0.09, '#3a3046')
  fx.line(x, y + height * 0.55, z, 0, height * 0.45, 0, 0.12, s.c)
  fx.star.put(x, y + height + 0.16, z, 0.17, 0.26, 0.17, pale)
  fx.magic.stamp('glow', x, y + height + 0.16, z, 0.75, s.c, 0.8)
}
function inward(s: Stage, r: number, alpha: number) {
  const { fx } = s
  shape.x = s.x
  shape.z = s.z
  shape.r = r
  shape.spell = s.h.spell
  fx.magic.mark('spiral', shape, 1, s.c, alpha, 0.3, s.h.id, fx.clock * 2)
}

// ---- One body per mix ----

const BODIES: Partial<Record<Spell, (s: Stage) => void>> = {
  xxx(s) {
    const f = 1.2 + (s.now < 0 ? 0 : pace(s, 0.11, 9) * 1.15 + 0.5)
    breaker(s, f, 2.1, (0.5 + 1.9 * s.grow) * s.k * s.out, '#1fb4f5', '#35cbff', 1)
  },
  xxb(s) {
    // Boils between eruptions, so the next one never comes as a surprise.
    const beat = (s.now / 0.62) % 1,
      heat = s.now < 0 ? s.grow : beat
    const { fx } = s
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4,
        d = 1.3 * s.k * Math.sqrt(i / 9),
        u = (hash(i) + fx.clock * (1 + heat * 2)) % 1
      const b = 0.09 + 0.16 * heat * (1 - u)
      fx.core.put(
        s.x + Math.cos(a) * d,
        s.y + u * 0.5 * heat,
        s.z + Math.sin(a) * d,
        b,
        b,
        b,
        i % 2 ? s.c : pale,
      )
    }
    if (s.now >= 0) jet(fx, s.x, s.y, s.z, s.k * 1.25, saturate(1 - beat * 1.5) * s.out, s.c, s.h.id)
  },
  xxy(s) {
    if (s.now < 0.6) {
      breaker(
        s,
        1.4 + pace(s, 0.12, 4) * 2.2,
        1.6,
        1.15 * s.k * s.grow,
        '#25b6f2',
        s.c,
        1 - saturate((s.now - 0.36) * 4),
      )
      return
    }
    // The charge gathers at the near end before it runs down the water.
    const q = saturate((s.now - 0.6) / 0.35),
      p = place(s, 1.9, 0)
    s.fx.bolt(p.x, p.y + 2.6, p.z, 0.4, -2.4, 0.3, '#ffe94a', s.h.id, q)
    s.fx.magic.stamp('glow', p.x, p.y + 2.6, p.z, 0.5 + q, '#ffe94a', q)
  },
  xxa(s) {
    cloud(s, 0, 0, 2.2 * s.k * s.grow, 4.1, '#5fe8c4', 0.62 * s.out)
    if (s.now > 0) rain(s, 0, 0, 2.4 * s.k, 3.7, '#9bffd9', 34)
  },
  bbb(s) {
    for (let i = -4; i <= 4; i++) {
      const p = place(s, 0, i * 0.98)
      flame(s, p.x, p.y, p.z, (0.45 + 0.85 * (s.now < 0 ? s.grow * 0.4 : 1)) * s.out, 0.95, i * 31 + 200)
    }
    if (s.now <= 0) return
    s.fx.light(s.x, s.y + 1.2, s.z, '#ff7726', 34 * s.out)
    // It lights the court from one end to the other, not only round its middle.
    const span = 7.8 * s.k
    s.fx.along(
      s.x + (s.dz * span) / 2,
      s.y + 1,
      s.z - (s.dx * span) / 2,
      -s.dz * span,
      0,
      s.dx * span,
      '#ff7726',
      16 * s.out,
      0.6,
    )
  },
  xbb(s) {
    const { fx } = s,
      q = s.grow,
      size = (0.35 + 1.05 * q * q + 0.09 * q * Math.sin(fx.clock * (14 + 30 * q))) * s.k
    fx.magic.rock(s.x, s.y + 0.4 + size * 0.6, s.z, size * 0.6, 0.4)
    fx.magic.stamp('glow', s.x, s.y + 0.6 + size * 0.5, s.z, size * 2, q > 0.75 ? pale : s.c, 0.35 + 0.5 * q)
    // Steam whistles out of the seams, faster and faster.
    for (let i = 0; i < 6; i++) {
      const a = (i * tau) / 6 + fx.clock * 1.5,
        u = (hash(i) + fx.clock * (1.4 + q * 2)) % 1
      fx.magic.stamp(
        'smoke',
        s.x + Math.cos(a) * (size + u * 1.5),
        s.y + 0.7 + u * 0.8,
        s.z + Math.sin(a) * (size + u * 1.5),
        0.3 + u * 0.7,
        '#e7dcff',
        q * (1 - u) * 0.8,
        u,
        i,
      )
    }
  },
  bba(s) {
    const { fx, h } = s
    const lit = h.life <= MINE_FUSE + 0.02,
      pulse = 0.5 + 0.5 * Math.sin(fx.clock * (lit ? 60 : 5) + h.id),
      size = (lit ? 1.5 : 1) * s.grow * s.k
    fx.flowers.put(
      s.x,
      s.y - 0.02,
      s.z,
      0.95 * size,
      0.7 * size,
      0.95 * size,
      '#ff8a6b',
      rot.setFromAxisAngle(up, h.id),
    )
    fx.core.put(
      s.x,
      s.y + 0.36 * size,
      s.z,
      0.2 * size,
      0.25 * size,
      0.2 * size,
      pulse > 0.6 ? '#ffd27a' : '#ff4a1c',
    )
    fx.magic.stamp('glow', s.x, s.y + 0.4, s.z, 0.6 * size, s.c, 0.35 + 0.45 * pulse)
  },
  yyy(s) {
    // A funnel of sparks that walks. It widens upward and leans as it goes.
    const { fx } = s,
      u = saturate(s.now / (TWISTER.every * (TWISTER.blows - 1))),
      [f, side] = twister(u),
      size = s.grow * s.out,
      { x, y, z } = place(s, f, side)
    if (size < 0.03) return
    const wide = (q: number) => (0.28 + 1.25 * q ** 1.4) * s.k * size
    for (let j = 0; j < 4; j++) {
      ribbon(path, path.length, (q, v) => {
        const a = (j * tau) / 4 + q * 9 - fx.clock * 13,
          r = wide(q),
          sway = 0.3 * q * Math.sin(fx.clock * 4 + q * 3)
        v.set(x + sway + Math.cos(a) * r, y + 0.1 + 4 * size * q, z + Math.sin(a) * r)
      })
      fx.magic.strip(path, 0.62 * s.k, j % 2 ? '#f0a800' : '#5a4a78', size, false, 'leaf')
      fx.magic.strip(path, 0.26 * s.k, j % 2 ? pale : s.c, size, false, 'beam')
    }
    for (let i = 0; i < 3; i++) {
      const a = hash(Math.floor(fx.clock * 12) + i * 7) * tau,
        q = 0.25 + 0.3 * i
      fx.bolt(
        x + Math.cos(a) * wide(q),
        y + 4 * size * q,
        z + Math.sin(a) * wide(q),
        Math.cos(a + 1.8) * 1.4,
        -0.5,
        Math.sin(a + 1.8) * 1.4,
        s.c,
        i + 20,
        0.5 * size,
      )
    }
    // Torn-up chips circle the foot, so the strong part reads at floor level.
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 - fx.clock * 9,
        d = (0.7 + 0.6 * hash(i)) * s.k * size,
        b = 0.06 + 0.07 * hash(i + 3)
      fx.core.put(
        x + Math.cos(a) * d,
        y + 0.15 + hash(i + 8),
        z + Math.sin(a) * d,
        b,
        b,
        b,
        i % 2 ? s.c : pale,
      )
    }
    fx.light(x, y + 1.4, z, s.c, 36 * size)
  },
  xyy(s) {
    const f = 2 + Math.max(0, s.now / 0.32) * 0.75
    cloud(s, f, 0, 1.9 * s.k * s.grow, 3.9, '#52779f', 0.8 * s.out)
    if (s.now > 0) rain(s, f, 0, 1.7 * s.k, 3.5, '#8fdcff', 26)
  },
  byy(s) {
    const { fx } = s,
      p = place(s, 1.4 + Math.max(0, s.now / 0.16) * 0.72, 0),
      { x, y, z } = p,
      size = (0.35 + 0.35 * s.grow) * s.k
    fx.core.put(x, y + 0.85, z, size, size, size, '#fff3b0')
    fx.magic.stamp('glow', x, y + 0.85, z, size * 3.4, s.c, 0.95)
    fx.magic.stamp('flash', x, y + 0.85, z, size * 5, '#ff7a26', 0.5)
    for (let i = 0; i < 4; i++) {
      const a = hash(Math.floor(fx.clock * 14) + i * 5) * tau
      fx.bolt(
        x,
        y + 0.85,
        z,
        Math.cos(a) * 1.3,
        0.5 * hash(i) - 0.6,
        Math.sin(a) * 1.3,
        '#ffe27a',
        i + 40,
        0.42,
      )
    }
    fx.light(x, y + 1, z, s.c, 40)
  },
  yya(s) {
    pylon(s, 0, 0, 2.7 * s.grow)
    if (s.now > 0) {
      inward(s, 4.4 * s.k, 0.8)
      s.fx.bolt(s.x, s.y + 2.8, s.z, 0.5, 9 * saturate(s.now), 0.4, '#e2b6ff', s.h.id, saturate(s.now) * 0.55)
    }
  },
  aaa(s) {
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16,
        p = place(s, 3 * Math.cos(a), 3 * Math.sin(a))
      thorn(
        s,
        p.x,
        p.y,
        p.z,
        (0.3 + 1.05 * (s.now < 0 ? s.grow * 0.25 : ease(s.now * 5))) * s.out,
        i,
        i % 2 ? '#2fae2f' : '#1f7f33',
      )
    }
  },
  xaa(s) {
    tree(s, 0, 0, 0.85 * s.k * ease(s.grow) * s.out, '#ffd7f0')
    if (s.now > 0)
      hoop(
        s,
        2.9 * s.k * ((s.now / 0.85) % 1),
        0.15,
        0.5,
        '#8dffca',
        0.8 * (1 - ((s.now / 0.85) % 1)),
        'leaf',
      )
  },
  yaa(s) {
    const reach = s.now < 0 ? 0 : saturate(s.now / 0.45)
    for (let j = -1; j <= 1; j += 2)
      vine(s, 0.8, 0.25 * j, 9.1, 0.35 * j, 0.5, reach, s.out, j > 0 ? '#4fae2c' : s.c, j)
    for (let i = 0; i < 5; i++) {
      if (s.now < i * 0.09) continue
      const p = place(s, 1.8 + i * 1.65, 0)
      thorn(s, p.x, p.y, p.z, 1.25 * s.out, i, '#6fc92f')
      if (i === 4) continue
      const { x, y, z } = p,
        q = place(s, 1.8 + (i + 1) * 1.65, 0)
      s.fx.bolt(x, y + 1, z, q.x - x, 0, q.z - z, '#f6ff6a', i + 9, 0.42 * s.out)
    }
  },

  xxxx(s) {
    // Arms of water wind down into the drain, faster as it fills, then it blows.
    const { fx, g } = s
    if (s.now > 2.5) return
    const turn = fx.clock * 3 + Math.max(0, s.now) ** 2 * 1.3,
      size = 4.6 * s.k * s.grow,
      heap = saturate((s.now - 1.7) / 0.8)
    for (let arm = 0; arm < 5; arm++) {
      ribbon(path, path.length, (u, v) => {
        const a = (arm * tau) / 5 + u * 3.6 + turn,
          r = size * (1 - u * 0.93),
          x = s.x + Math.cos(a) * r,
          z = s.z + Math.sin(a) * r
        v.set(x, floorAt(g, x, z) + 0.62 * (1 - u) + 0.12 + heap * u * 1.1, z)
      })
      fx.magic.strip(path, 1.25 * s.k * s.grow, arm % 2 ? s.c : '#5fd8ff', 0.95, true, 'wave')
    }
    fx.magic.stamp('glow', s.x, s.y + 0.3 + heap, s.z, (0.7 + heap) * s.k, '#d9f6ff', 0.4 + 0.6 * heap)
  },
  xxxy(s) {
    const { fx } = s,
      head = Math.min(EELS.steps - 1, Math.max(0, s.now / EELS.every)),
      long = 2.4 * s.grow
    for (let i = 0; i < EELS.count; i++) {
      const at = (q: number, v: Vector3) => {
        const step = head - q * long,
          [f, side] = eel(i, Math.max(-1.2, step))
        const wag = Math.sin(q * 7 - fx.clock * 15 + i) * 0.24 * q
        const p = place(s, f, side + wag)
        // They leap like dolphins, so a back always shows above a thick crowd.
        v.set(p.x, p.y + 0.45 + 2.3 * Math.max(0, Math.sin(step * 1.7 + 0.5 + i * 0.7)), p.z)
      }
      ribbon(path, path.length, at)
      const { x, y, z } = path[0]
      const size = 0.44 * s.k * s.grow * s.out
      // Fat at the head and thin at the tail, on a dark underside.
      for (let n = path.length - 1; n >= 0; n -= fx.high ? 1 : 2) {
        const v = path[n],
          d = size * (1 - (0.8 * n) / path.length)
        fx.core.put(v.x, v.y - 0.1, v.z, d * 1.2, d, d * 1.2, '#0b2a63')
        fx.core.put(v.x, v.y, v.z, d, d, d, n % 5 === 3 ? '#fff27a' : '#1f86f0')
      }
      const eye = place(s, ...eel(i, head + 0.18)),
        lead = Math.hypot(eye.x - x, eye.z - z) || 1,
        ex = ((eye.x - x) / lead) * size * 0.7,
        ez = ((eye.z - z) / lead) * size * 0.7
      for (const turn of [-1, 1])
        fx.core.put(
          x + ex - ez * turn * 0.8,
          y + size * 0.62,
          z + ez + ex * turn * 0.8,
          size * 0.26,
          size * 0.26,
          size * 0.26,
          '#fff6b0',
        )
      const a = hash(Math.floor(fx.clock * 12) + i * 5) * tau
      fx.bolt(x, y, z, Math.cos(a) * 0.9, 0.35, Math.sin(a) * 0.9, '#fff27a', i + 50, 0.4 * s.out)
    }
  },
  xxxa(s) {
    const back = s.now > 1.05
    const r = back ? 6.6 - (s.now - 1.05) / 0.11 : 1.4 + Math.min(5.4, Math.max(0, s.now) / 0.11)
    hoop(s, r * s.k, 1.15 * s.k * s.grow, 1.2, back ? '#4dffb8' : '#25b9f0', 1, 'wave', back)
    hoop(
      s,
      Math.max(0.3, r - (back ? -0.5 : 0.5)) * s.k,
      0.6 * s.k * s.grow,
      1,
      back ? '#c9ffe3' : s.c,
      0.75,
      'wave',
      back,
    )
  },
  bbbb(s) {
    const { fx } = s,
      up3 = ease(s.grow) * s.out
    // A low cone keeps the crater, and the foes around it, in view.
    for (let i = 0; i < 26; i++) {
      const q = i / 26,
        a = i * 2.4,
        d = (1.55 - 1.05 * q) * s.k * up3
      const b = (0.42 - 0.16 * q) * s.k * up3
      fx.chip.put(
        s.x + Math.cos(a) * d,
        s.y + q * 1.35 * s.k * up3,
        s.z + Math.sin(a) * d,
        b,
        b * 0.9,
        b,
        i % 5 ? '#4a3a40' : '#ff5a1c',
      )
    }
    if (s.now > 0) {
      flame(s, s.x, s.y + 1.2 * s.k, s.z, 0.85 * s.out, 0.95, 70)
      fx.light(s.x, s.y + 2, s.z, '#ff5a1c', 44 * s.out)
    }
    s.w.blows.forEach((b, i) => {
      if (b.kind !== 'meteor' || b.seek !== undefined) return
      const wait = b.t - s.now
      if (wait <= 0 || wait > 0.6) return
      const q = 1 - wait / 0.6,
        p = place(s, b.f * q, b.s * q)
      fx.magic.rock(p.x, p.y + 1.2 + 14 * q * (1 - q), p.z, 0.32 * s.k, fx.clock + i)
      fx.magic.stamp('flame', p.x, p.y + 1.3 + 14 * q * (1 - q), p.z, 0.75 * s.k, '#ff6a1c', 0.8, 0.3, i)
    })
  },
  xbbb(s) {
    // One boulder skips from footfall to footfall, venting where it lands.
    const q = pace(s, 0.22, 6),
      i = Math.floor(q),
      u = q - i
    const side = (i % 2 ? 0.95 : -0.95) * (1 - 2 * (i < 5 ? u : 0))
    const p = place(s, s.now < 0 ? 2.5 * s.grow : 2.5 + q * 1.4, s.now < 0 ? -0.95 * s.grow : side)
    const high = s.now < 0 ? 3 * (1 - s.grow) : 1.5 * Math.sin(u * Math.PI)
    s.fx.magic.rock(p.x, p.y + 0.55 + high, p.z, 0.72 * s.k, s.fx.clock * 1.6)
    s.fx.magic.stamp('glow', p.x, p.y + 0.6 + high, p.z, 1.4 * s.k, '#ff6a3a', 0.6)
    s.fx.magic.stamp(
      'smoke',
      p.x - s.dx * 0.7,
      p.y + 0.8 + high,
      p.z - s.dz * 0.7,
      1.1,
      '#e7dcff',
      0.7,
      0.4,
      i,
    )
  },
  bbby(s) {
    s.w.blows.forEach((b, i) => rockfall(s, b, i))
  },
  bbba(s) {
    const angle = -0.75 + (pace(s, 0.18, 8) * 1.5) / 7
    const { fx } = s
    const hand = place(s, 0.6, 0)
    if (s.now < 0) {
      fx.magic.stamp('glow', hand.x, s.y + 1.2, hand.z, 1.1 * s.grow, '#ffb63d', s.grow)
      return
    }
    // The tip travels out of the charge. Keep the root fixed as the fan swings.
    const reach = ease(s.now / 0.095)
    const heat = saturate((s.w.last - s.now) / 0.15)
    fx.magic.stamp('glow', hand.x, s.y + 1.2, hand.z, 1.1, '#ffb63d', heat * (1 - reach * 0.5))
    for (let j = 0; j < 4; j++) {
      ribbon(path, path.length, (u, v) => {
        const d = 6.1 * u * reach,
          a = angle + (j - 1.5) * 0.1 * u + Math.sin(u * 7 - fx.clock * 22 + j) * 0.05
        const p = place(s, 0.6 + d * Math.cos(a), d * Math.sin(a))
        v.set(p.x, p.y + 1.15 - 0.55 * u + 0.35 * u * u, p.z)
      })
      fx.magic.strip(path, 0.95 * s.k * reach, j % 2 ? '#ff4a12' : '#ffa21c', heat, 'jet', 'fire')
    }
    for (let i = 0; i < 8; i++) {
      const u = (hash(i) + fx.clock * 1.9) % 1,
        d = (0.4 + 5.6 * u) * reach,
        p = place(s, 0.6 + d * Math.cos(angle), d * Math.sin(angle))
      fx.magic.stamp(
        'flame',
        p.x,
        p.y + 0.8 + 0.5 * u,
        p.z,
        (0.5 + 1.1 * u) * reach,
        i % 2 ? '#ff5a1c' : '#ffb63d',
        0.75 * heat * Math.sin(Math.PI * u),
        u,
        i,
      )
    }
    const p = place(s, 0.6 + 3 * reach * Math.cos(angle), 3 * reach * Math.sin(angle))
    fx.light(p.x, p.y + 1.2, p.z, '#ff7a26', 55 * heat * reach)
    const { x, z } = place(s, 0.6 + 6 * reach * Math.cos(angle), 6 * reach * Math.sin(angle))
    fx.along(s.x, s.y + 1.1, s.z, x - s.x, -0.3, z - s.z, '#ff7a26', 16 * heat * reach, 0.5)
  },
  yyyy(s) {
    // The air holds its breath. Leaders feel their way down, then it hits.
    const q = s.grow
    if (s.now > 0) return
    cloud(s, 0, 0, 3.2 * s.k * q, 7, '#4b4560', 0.7 * q)
    for (let i = 0; i < 3; i++)
      s.fx.bolt(
        s.x,
        s.y + 7,
        s.z,
        (hash(i) - 0.5) * 2.4,
        -6.6 * q * q,
        (hash(i + 4) - 0.5) * 2,
        i ? '#c8a4ff' : s.c,
        i + 3,
        0.25 + 0.5 * q,
      )
    s.fx.magic.stamp('glow', s.x, s.y + 0.2, s.z, 0.4 + 1.2 * q, s.c, q)
  },
  xyyy(s) {
    if (s.now < 0) s.fx.magic.stamp('glow', s.x, s.y + 1, s.z, 1.2 * s.grow, s.c, s.grow)
  },
  byyy(s) {
    const { fx } = s,
      y = s.y + 1,
      turn = Math.max(0, s.now / 0.17) * 0.35
    fx.core.put(
      s.x,
      y,
      s.z,
      0.55 * s.k * s.grow * s.out,
      0.55 * s.k * s.grow * s.out,
      0.55 * s.k * s.grow * s.out,
      '#fff6c8',
    )
    fx.magic.stamp('glow', s.x, y, s.z, 1.7 * s.k * s.grow, s.c, 0.95 * s.out)
    if (s.now < 0) return
    for (let j = 0; j < 2; j++) {
      const a = turn + j * Math.PI,
        p = place(s, 5 * Math.cos(a), 5 * Math.sin(a))
      ribbon(segment, segment.length, (u, v) =>
        v.set(s.x + (p.x - s.x) * u, y - 0.5 * u, s.z + (p.z - s.z) * u),
      )
      fx.magic.strip(segment, 1.3 * s.k, '#ff8a1c', s.out, false, 'beam')
      fx.magic.strip(segment, 0.5 * s.k, pale, s.out, false, 'beam')
      fx.along(s.x, y, s.z, p.x - s.x, -0.5, p.z - s.z, '#ff8a1c', 18 * s.out, 0.5)
    }
    fx.light(s.x, y, s.z, s.c, 50 * s.out)
  },
  yyya(s) {
    for (let i = 0; i < 3; i++) {
      const a = (i * tau) / 3,
        b = a + tau / 3
      pylon(s, 3.2 * Math.cos(a), 3.2 * Math.sin(a), 2 * s.grow * s.out)
      if (s.now < 0.3) continue
      const p = place(s, 3.2 * Math.cos(a), 3.2 * Math.sin(a)),
        { x, y, z } = p,
        q = place(s, 3.2 * Math.cos(b), 3.2 * Math.sin(b))
      s.fx.bolt(x, y + 0.7, z, q.x - x, 0, q.z - z, s.c, i + 60, 0.62 * s.out)
      s.fx.bolt(x, y + 1.6, z, q.x - x, 0, q.z - z, '#efe2ff', i + 70, 0.4 * s.out)
    }
    if (s.now > 0 && s.now < 0.4) inward(s, 4.6 * s.k, 0.8)
  },
  aaaa(s) {
    tree(s, 0, 0, 1.55 * s.k * ease(s.grow) * s.out, '#fff2b8')
    for (let i = 0; i < 8; i++) {
      const a = (i * tau) / 8
      vine(
        s,
        0.4 * Math.cos(a),
        0.4 * Math.sin(a),
        4.7 * Math.cos(a),
        4.7 * Math.sin(a),
        0.62,
        ease(s.grow * 0.35 + saturate(s.now * 5)),
        s.out,
        i % 2 ? '#2f9f2f' : s.c,
        i,
      )
    }
  },
  xaaa(s) {
    s.w.blows.forEach((b, i) => {
      const rise = s.now < b.t ? 0.2 * s.grow : 0.2 + 0.5 * ease((s.now - b.t) * 4)
      tree(s, b.f, b.s, rise * s.k, i % 2 ? '#ffd7f0' : '#b8fff0')
    })
  },
  baaa(s) {
    // It roots them, catches fire, then comes down across the line.
    const burn = saturate((s.now - 0.25) / 0.5),
      lean = saturate((s.now - 0.72) / 0.43) ** 3 * 1.45
    tree(s, 0, 0, 1.75 * s.k * ease(s.grow), '#ff9a6b', lean)
    for (let i = 0; i < 6 * burn; i++) {
      const u = 0.25 + i * 0.13,
        d = Math.sin(lean) * 5.2 * u * s.k
      flame(s, s.x + s.dx * d, s.y + Math.cos(lean) * 5 * u * s.k, s.z + s.dz * d, 0.62, 0.9 * burn, i * 13)
    }
    if (s.now > 0)
      for (let i = 0; i < 5; i++) {
        const a = (i * tau) / 5
        vine(s, 0, 0, 2.1 * Math.cos(a), 2.1 * Math.sin(a), 0.5, 1, 1 - burn * 0.6, '#5f8f2c', i)
      }
  },
  yaaa(s) {
    const reach = s.now < 0 ? 0 : s.now < 0.62 ? ease(s.now / 0.36) : 1 - 0.8 * saturate((s.now - 0.62) / 0.2)
    for (let j = -1; j <= 1; j++) {
      const a = j * 0.42
      vine(s, 0.5, 0.2 * j, 8 * Math.cos(a), 8 * Math.sin(a), 0.72, reach, 1, j ? '#69b82c' : s.c, j * 2 + 5)
      vine(s, 0.5, 0.2 * j, 8 * Math.cos(a), 8 * Math.sin(a), 0.26, reach, 1, '#f8ff8a', j * 2 + 5.4)
    }
  },

  xxbb(s) {
    // A bank of fog that rolls on. It stays below the shoulders.
    const f = 1.6 + Math.max(0, s.now / 0.3) * 0.95
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4,
        d = 2.15 * Math.sqrt(i / 18),
        p = place(s, f + d * Math.cos(a), d * Math.sin(a))
      s.fx.magic.stamp(
        'smoke',
        p.x,
        p.y + 0.42 + 0.22 * Math.sin(s.fx.clock * 2 + i),
        p.z,
        1.05 * s.k * s.grow,
        i % 3 ? '#cdb9ff' : pale,
        0.75 * s.out,
        0.3,
        i * 7,
      )
    }
  },
  xxyy(s) {
    for (let i = 0; i < 3; i++) {
      const a = (i * tau) / 3 + s.fx.clock * 0.2
      cloud(
        s,
        2.6 * Math.cos(a),
        2.6 * Math.sin(a),
        2.3 * s.k * s.grow,
        5.2,
        i ? '#3f5f80' : '#5a6f96',
        0.72 * s.out,
      )
    }
    if (s.now > 0) rain(s, 0, 0, 5 * s.k, 4.8, '#a5e8ff', 60)
  },
  xxaa(s) {
    // A single flower opens in three turns, and each turn throws a wave.
    const { fx } = s
    for (let ring = 0; ring < 3; ring++) {
      const open = s.now < 0 ? 0.12 * s.grow : 0.12 + 0.88 * ease((s.now - ring * 0.32) * 4)
      const n = 5 + ring * 2
      for (let i = 0; i < n; i++) {
        const a = (i * tau) / n + ring * 0.4,
          far = (1 + ring * 1.35) * open * s.k
        ribbon(segment, segment.length, (u, v) => {
          const bow = Math.sin(u * Math.PI) * 0.34 * (1 - u * 0.5)
          v.set(
            s.x + Math.cos(a + bow) * far * (0.2 + 1.1 * u),
            s.y + 0.2 + Math.sin(u * 2.4) * (0.75 - 0.2 * ring),
            s.z + Math.sin(a + bow) * far * (0.2 + 1.1 * u),
          )
        })
        fx.magic.strip(
          segment,
          (0.7 + 0.2 * ring) * s.k,
          ring === 1 ? '#ffd0ee' : s.c,
          0.95 * s.out,
          true,
          'leaf',
        )
      }
    }
    fx.core.put(s.x, s.y + 0.6, s.z, 0.32, 0.26, 0.32, '#fff1a0')
  },
  bbyy(s) {
    if (s.now < 0) {
      // A spark eats its way down the fuse.
      const q = s.grow
      s.fx.core.put(s.x, s.y + 0.4, s.z, 0.36, 0.36, 0.36, '#2d2530')
      s.fx.magic.stamp('flash', s.x, s.y + 1.3 - 0.6 * q, s.z, 1.1, '#ffe27a', 0.9, 0, 0, s.fx.clock * 9)
      s.fx.line(s.x, s.y + 0.7, s.z, 0, 0.6 * (1 - q), 0, 0.03, '#ffd27a')
    }
  },
  bbaa(s) {
    const r = (s.now < 0 ? 0.5 * s.grow : 1.2 + (s.now / 0.42) * 0.95) * s.k,
      n = Math.min(26, Math.ceil(r * 5))
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n + 0.2 * hash(i),
        x = s.x + Math.cos(a) * r,
        z = s.z + Math.sin(a) * r,
        y = floorAt(s.g, x, z)
      flame(s, x, y, z, 0.62 * s.out, 0.85, i * 11)
      if (i % 2) s.fx.grasses.put(x, y, z, 0.8, 0.8, 0.8, '#ffb08a', rot.setFromAxisAngle(up, a))
    }
    s.fx.light(s.x, s.y + 1.5, s.z, '#ff6a2a', 26)
  },
  yyaa(s) {
    // The net draws tight with each tug and lets out a little between them.
    const beat = Math.max(0, s.now / 0.6),
      tug = Math.min(1, (beat % 1) / 0.57),
      r = (4.8 - 2.5 * (s.now < 0 ? 0 : tug)) * s.k * s.grow
    for (let i = 0; i < 10; i++) {
      const across = i >= 5,
        q = ((i % 5) - 2) / 2.5,
        half = Math.sqrt(1 - q * q) * r
      ribbon(segment, segment.length, (u, v) => {
        const a = (u * 2 - 1) * half,
          b = q * r + Math.sin(u * 9 + s.fx.clock * 7 + i) * 0.07
        const x = s.x + (across ? a : b),
          z = s.z + (across ? b : a)
        v.set(x, floorAt(s.g, x, z) + 0.18 + 0.16 * Math.sin(u * Math.PI * 4), z)
      })
      s.fx.magic.strip(segment, 0.3, i % 2 ? s.c : '#5da82c', s.out, false, 'leaf')
    }
    hoop(s, r, 0.24, 0.5, s.c, s.out, 'leaf')
    if (s.now > 0 && tug < 1) inward(s, r, 0.55)
  },

  xxby(s) {
    // Branches of lightning ride the breaker. Each vent behind it gets
    // its jet from the actual steam impact, even if the wave meets cover.
    const f = (1 + pace(s, FLOOD.every, FLOOD.steps)) * FLOOD.stride
    const size = s.grow * s.out,
      height = 1.55 * s.k * size
    breaker(s, f - 0.45, 1.9, height, '#2074ce', s.c, size)
    const { x, y, z } = place(s, f, 0)
    for (const side of [-1, 1]) {
      const p = place(s, f - 0.45, side * 1.7)
      s.fx.bolt(
        x,
        y + height,
        z,
        p.x - x,
        p.y - y - height * 0.76,
        p.z - z,
        '#fff78b',
        s.h.id + side,
        size * 0.56,
      )
    }
  },
  xxba(s) {
    // A low crown of briars chars to black, then flowers through the ash.
    const { fx, w } = s
    const heat = saturate((s.now - w.blows[1].t) * 7)
    const bloom = ease((s.now - w.blows[2].t) * 4)
    const size = s.k * ease(s.grow) * s.out
    for (let i = 0; i < 9; i++) {
      const a = (i * tau) / 9,
        r = i % 3 ? 2.45 : 1.3
      const { x, y, z } = place(s, Math.cos(a) * r, Math.sin(a) * r)
      const h = (0.35 + 0.74 * ease(s.now * 5)) * size * (1 - heat * 0.63)
      thorn(s, x, y, z, h, i, heat ? '#442a3a' : '#4b9e3f')
      if (heat && !bloom) flame(s, x, y, z, size * 0.68, heat * 0.9, i * 13)
      if (bloom) {
        const d = size * bloom
        fx.flowers.put(x, y + h * 0.5, z, d, d, d, '#ffecd0', rot.setFromAxisAngle(up, i))
      }
    }
    if (bloom) hoop(s, w.blows[2].r * size * bloom, 0.2, 0.72, '#87ffb7', s.out, 'leaf')
    fx.light(s.x, s.y + 1.2, s.z, bloom ? '#61ffbc' : s.c, 28 * heat * s.out)
  },
  xxya(s) {
    // The petals spiral shut with the pull. Leaders jump from the tips
    // to the heart of the flower before the bolt strikes.
    const { fx, w } = s
    const close = saturate(s.now / w.blows[0].t)
    const power = saturate((s.now - w.blows[0].t) / (w.last - w.blows[0].t))
    const reach = w.pull!.r * s.k * s.grow * (1 - 0.58 * close)
    if (reach < 0.05) return
    hoop(s, reach, s.k * 0.45, 0.65, '#41bbff', s.out, 'wave', true)
    if (s.now > 0 && !power) inward(s, reach, 0.6)
    for (let i = 0; i < 6; i++) {
      const a = (i * tau) / 6 + close * 2
      ribbon(segment, segment.length, (u, p) => {
        const turn = a + 1.6 * u
        const x = s.x + reach * u * Math.cos(turn),
          z = s.z + reach * u * Math.sin(turn)
        p.set(x, floorAt(s.g, x, z) + 0.14 + (0.4 + close) * u ** 2, z)
      })
      fx.magic.strip(segment, 0.82 * s.k, i % 2 ? '#26a674' : s.c, s.out, true, 'leaf')
      if (power) {
        const tip = segment[segment.length - 1]
        fx.bolt(
          tip.x,
          tip.y,
          tip.z,
          s.x - tip.x,
          s.y + 0.6 - tip.y,
          s.z - tip.z,
          '#fff998',
          i + 17,
          power * 0.6,
        )
      }
    }
    fx.magic.stamp('glow', s.x, s.y + 0.5, s.z, (0.75 + power) * s.k, pale, power)
  },
  bbya(s) {
    // Each remaining spark circles the launch point on tiny beating wings.
    // Its final dash to a moving foe uses the chain drawn by the strike.
    const { fx, w } = s
    for (let i = 0; i < w.blows.length; i++) {
      const wait = w.blows[i].t - s.now
      if (wait <= 0) continue
      const dive = saturate(1 - wait / 0.28)
      const a = (i * tau) / w.blows.length + s.now * 3.7
      const size = s.grow * s.k,
        r = (1 - dive ** 2) * size * 2.4
      const x = s.x + r * Math.cos(a),
        z = s.z + r * Math.sin(a)
      const y = s.y + 0.7 + (1 - dive) * (0.85 + 0.48 * Math.sin(a * 2 + i))
      const d = size * (0.17 + 0.1 * dive)
      fx.core.put(x, y, z, d, d, d, pale)
      fx.magic.stamp('glow', x, y, z, d * 6, s.c, 0.8)
      const flap = Math.sin(fx.clock * 38 + i)
      for (const side of [-1, 1]) {
        const wing = side * d * (1.2 + 0.45 * flap)
        fx.star.put(
          x + Math.cos(a) * wing,
          y + d * (0.75 - flap),
          z + Math.sin(a) * wing,
          d * 1.4,
          d * 0.42,
          d * 0.62,
          '#fff6b6',
          rot.setFromAxisAngle(up, -a),
        )
      }
      fx.magic.stamp('flame', x + Math.sin(a) * d, y, z - Math.cos(a) * d, d * 2.8, '#ff5926', 0.95, dive, i)
    }
  },
}

function jet(
  fx: EffectDraw,
  x: number,
  y: number,
  z: number,
  r: number,
  power: number,
  c: string,
  seed: number,
) {
  if (power <= 0) return
  const m = fx.magic,
    height = 4.6 * r * Math.sqrt(power)
  for (let j = 0; j < 3; j++) {
    const a = seed + (j * tau) / 3
    ribbon(segment, segment.length, (u, v) =>
      v.set(
        x + Math.cos(a + u * 2) * 0.26 * r * (1 + u),
        y + height * u,
        z + Math.sin(a + u * 2) * 0.26 * r * (1 + u),
      ),
    )
    m.strip(segment, r * (j ? 0.7 : 0.95), j ? c : pale, power, false, 'wave')
  }
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4
    m.stamp(
      'smoke',
      x + Math.cos(a) * r * 0.6,
      y + height * (0.72 + 0.1 * (i % 3)),
      z + Math.sin(a) * r * 0.6,
      r * 0.75,
      i % 2 ? c : pale,
      power * 0.6,
      1 - power,
      seed + i,
    )
  }
}

// A single blow of a work. One clear mark for its element and little else.
export function drawBlow(fx: EffectDraw, b: BurstFrame) {
  const { x, z, floor: y, r, f, fade, id, spell, c } = b
  const m = fx.magic,
    kind = family(spell),
    front = ease(f * 2.2)
  if (kind === 'spark' || b.e.hazard === 'bolt') {
    if (b.t < 0.22) {
      const power = 1 - b.t / 0.22
      fx.bolt(x, y, z, 0.5, 6, -0.7, c, id, power)
      m.stamp('flash', x, y + 0.3, z, r * 1.9, pale, power)
    }
    m.mark('seams', b.shape, front, c, fade * 0.8, f, id)
    return
  }
  if (steams(spell)) {
    jet(fx, x, y, z, r * 0.75, fade ** 1.4, c, id)
    m.mark('wave', b.shape, front, c, fade * 0.7, f, id)
    return
  }
  if (kind === 'fire') {
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + id,
        d = r * 0.62 * front * Math.sqrt(i / 7)
      m.stamp(
        'flame',
        x + Math.cos(a) * d,
        y + 0.35 + front * 0.8,
        z + Math.sin(a) * d,
        r * 0.62 * (1 - 0.4 * f),
        i % 3 ? '#ff541c' : '#ffb63d',
        fade,
        f,
        id + i,
      )
    }
    m.stamp('flash', x, y + 0.6, z, r * 2.2, '#ffd27a', saturate(1 - f * 5))
    m.mark('crack', b.shape, 0.9, c, fade * 0.7, f, id)
    return
  }
  if (kind === 'water') m.mark('foam', b.shape, front, c, fade * 0.8, f, id)
  else if (kind === 'growth' || kind === 'heal') m.mark('roots', b.shape, front, c, fade, f, id)
  else m.mark('wave', b.shape, front, c, fade * 0.8, f, id)
  m.stamp('glow', x, y + 0.4, z, r * 0.9, c, fade * fade * 0.55)
}
