import { pace } from '../systems/casks'
import {
  aimRange,
  mortarTime,
  summonRadius,
  form,
  recipe,
  RECIPES,
  type Actor,
  type Game,
  type Spell,
  type Hazard,
} from '../model'
import { preview, plannedSummon, opposed } from '../combat'
import { ground, radius as bodyRadius } from '../collision'
import { clampTarget } from '../terrain'
import { isWeather } from '../systems/climate'
import { enemies, bossVolley, isBoss, lacquerTargets, roach } from '../enemies'
import { type Footprint, covers } from '../footprint'
import {
  type EffectDraw,
  axis,
  up,
  rot,
  hash,
  saturate,
  tau,
  ink,
  pale,
  path,
  segment,
  fanAngle,
  alert,
} from './draw'

import { drawCoin } from './coins'
import { drawLane } from './washes'
import { drawPlan, drawWork } from './works'

const warnPt = { x: 0, z: 0 }
const aimEnd = { x: 0, y: 0, z: 0 }
const warnShape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
const lacquer = '#ffb53d'

// Follow moving allies both while aiming and after the marks have landed.
function dangerToTeam(g: Game, owner: string, spell: Spell, at: Footprint, sweep?: Actor) {
  if (g.mode === 'training' || RECIPES[spell].field === 'heal') return false
  return g.actors.some((ally) => {
    if (ally.kind !== 'player' || ally.hp <= 0 || ally.dash > 0 || opposed(g, owner, ally)) return false
    if (ally.id === owner && ally.role === 'warrior') return false
    const dx = ally.x - at.x,
      dz = ally.z - at.z
    const d = Math.hypot(dx, dz)
    if (!sweep) return covers(at, ally, bodyRadius(ally))
    return d <= at.r + bodyRadius(ally) && dx * sweep.dx + dz * sweep.dz >= 0.23 * d
  })
}
export function drawHazard(fx: EffectDraw, g: Game, h: Hazard) {
  if (h.kind === 'coin') return drawCoin(fx, g, h)
  const { x, z, r, color: c, id, kind } = h
  const life = Math.max(0, h.life - fx.age),
    f = 1 - life / h.duration
  const y = ground(g, h) + 0.097,
    m = fx.magic
  const t = fx.clock
  const bright = 0.41 + 0.49 * f
  // Show exactly the affected ground even when a crater cuts the ring.
  const enemy = fx.hostile(g, h.owner)
  warnShape.x = x
  warnShape.z = z
  warnShape.r = r
  warnShape.spell = h.spell
  warnShape.turn = Math.atan2(h.dx, h.dz)
  const risk = !enemy && !isWeather(h) && dangerToTeam(g, h.owner, h.spell, warnShape)
  const danger = enemy || risk ? '#ff1450' : c
  // Something heavy is coming down. Fill the ground under it, whoever's it is.
  const falls = kind === 'quake' && h.spell === 'ink'
  const quiet = falls ? 1 : fx.quiet(g, h.owner)
  if (kind === 'cask') {
    // A ring rolls with it and a dash of color points where it is headed.
    const v = pace({ life, duration: h.duration })
    const cx = x + h.dx * v * fx.age,
      cz = z + h.dz * v * fx.age
    // Fire is close to the danger red, so a cask that can't hurt us rings pale.
    const ring = enemy || risk ? danger : pale
    m.circle(cx, cz, 0.62, 0.95, ring, 0.9, 1)
    for (let i = 1; i <= 3; i++)
      fx.line(
        cx + h.dx * (0.5 + i * 0.75),
        y,
        cz + h.dz * (0.5 + i * 0.75),
        h.dx * 0.42,
        0,
        h.dz * 0.42,
        0.16 - i * 0.03,
        ring,
      )
    for (const s of [-1, 1])
      fx.line(
        cx - h.dx * 1.2 - h.dz * s * 0.4,
        y + 0.3,
        cz - h.dz * 1.2 + h.dx * s * 0.4,
        -h.dx * 1.3,
        0,
        -h.dz * 1.3,
        0.07,
        c,
      )
    fx.light(cx, y + 1, cz, c, 9)
    return
  }
  if (kind === 'work') {
    const elapsed = h.duration - life
    // Once it is running, the body shows where it is. Keep the ground clear.
    drawPlan(fx, g, h, elapsed, enemy ? danger : c, (enemy ? 0.8 : 0.5 * quiet) * (life > 0 ? 1 : 0), (at) =>
      dangerToTeam(g, h.owner, h.spell, at),
    )
    drawWork(fx, g, h, elapsed)
    return
  }
  m.mark(
    !enemy && RECIPES[h.spell].field === 'heal' ? 'sanctuary' : 'danger',
    warnShape,
    1,
    danger,
    (0.79 + 0.21 * f) * (risk ? 1 : quiet),
    f,
    id,
  )
  if (kind === 'echo') {
    // The sound comes back in from the walls and lands as the rings meet.
    m.mark('danger', warnShape, 1 + (1 - f) * 0.6, danger, 0.45 * quiet, f, id)
    return
  }
  if (risk) fx.misfire(x, y + 0.085, z, Math.min(0.95, r * 0.44), 0.8)
  if (falls) {
    m.stamp('surface', x, y, z, r * (0.35 + 0.65 * f), '#17121f', 0.55 + 0.3 * f)
    m.mark('danger', warnShape, 0.25 + 0.75 * f, danger, 1, f, id)
  }
  if (falls || g.hazards.length <= 4 || kind === 'meteor')
    m.mark('glyph', warnShape, 0.87, c, bright * 0.72 * quiet, f, id, t * 0.78)
  if (kind === 'meteor' && life < 0.65) {
    const p = life / 0.65,
      height = 13 * p * (1.4 - 0.4 * p)
    const size = r * 0.257,
      px = x - height * 0.46,
      py = y + height + size * 0.57,
      pz = z - height * 0.19
    m.rock(px, py, pz, size, t)
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < path.length; i++) {
        const u = i / 24,
          d = u * size * 7.3,
          a = t * 9 + u * 7 + (j * tau) / 3
        path[i].set(px - d * 0.46 + Math.sin(a) * size, py + d, pz - d * 0.19 + Math.cos(a) * size)
      }
      m.strip(path, size * 0.57, c, 0.77, true, 'fire')
    }
    for (let j = 10; j >= 0; j--) {
      const v = j * 0.1,
        d = j * size * 0.62
      const a = px - d * 0.46 + Math.sin(t * 22 + j) * size * 0.34,
        b = py + d,
        o = pz - d * 0.19 + Math.cos(t * 15 + j) * size * 0.28
      m.stamp('flame', a, b, o, size * (1.78 - v * 0.84), c, 0.71 * (1 - v * v), v * 0.83, id + j)
      if (j % 2 === 0) m.stamp('smoke', a, b + 0.58, o, size * 1.68, '#514352', v * (1 - v) * 2.6, v, id + j)
    }
    for (let i = 0; i < 20; i++) {
      const d = ((i / 20 + t * 1.54) % 1) * size * 7,
        a = i * 2.4
      fx.star.put(
        px - d * 0.46 + Math.cos(a) * size * 1.16,
        py + d,
        pz - d * 0.19 + Math.sin(a) * size * 1.16,
        0.031,
        0.34,
        0.031,
        i % 2 ? c : pale,
        rot.setFromUnitVectors(up, axis.set(-0.46, 1, -0.19).normalize()),
      )
    }
    m.stamp('glow', px, py, pz, size * 2.56, c, 0.6)
    fx.light(px, py + size, pz, c, 54)
  } else if (kind === 'bolt') {
    if (life < 0.31) {
      const h = 13 * (1 - life / 0.31)
      fx.bolt(x, y, z, h * 0.064, h, -h * 0.13, '#be92ff', id, 0.56)
      m.stamp('glow', x, y, z, 1.9, c, bright)
      fx.light(x, y + 1, z, c, bright * 19)
    }
    m.stamp('flash', x, y, z, r, c, bright)
  } else if (kind === 'vortex' || kind === 'nova') {
    m.mark('spiral', warnShape, 1.07, c, 0.9 * quiet, f, id, t)
    for (let j = 0; j < 3; j++)
      fx.spiral(x, y + 0.18, z, r * (1 - f * 0.76), r * 0.48, t * 7 + (j * tau) / 3, c, bright)
    if (kind === 'nova') {
      m.stamp('glow', x, y + 0.98, z, r * bright, c, 0.85)
      m.stamp('flash', x, y + 0.98, z, r * bright * 1.55, pale, 0.87)
      fx.light(x, y + 1.8, z, c, bright * 32)
    }
  } else
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4,
        d = r * hash(id + i * 7)
      fx.star.put(
        x + d * Math.sin(a),
        y + 0.47 * ((i / 12 + t) % 1),
        z + d * Math.cos(a),
        0.031,
        0.18,
        0.031,
        c,
      )
    }
}
function indicator(fx: EffectDraw, a: Actor, radius: number, color: string, opacity: number, age: number) {
  const { x, z, dx, dz } = a
  const y = a.y + 0.09
  if (a.attack === 'light') {
    const angle = Math.atan2(dx, dz)
    fx.fan.put(x, y, z, radius, 1, radius, color, rot.setFromAxisAngle(up, angle))
    for (let i = -1; i <= 1; i += 2) {
      const rad = angle + i * fanAngle
      fx.line(x, y, z, Math.sin(rad) * radius, 0, Math.cos(rad) * radius, 0.023, color)
    }
  } else {
    warnShape.x = x
    warnShape.z = z
    warnShape.r = radius
    warnShape.spell = recipe(a.queue)
    warnShape.turn = Math.atan2(dx, dz)
    fx.magic.mark('danger', warnShape, 1, color, opacity, age, 0)
  }
}

export function drawAim(fx: EffectDraw, g: Game, a: Actor, tag: string) {
  const { x, y, z, dx, dz, charge } = a
  const spell = recipe(a.queue),
    c = ink(spell),
    m = fx.magic,
    t = fx.clock
  const turn = Math.atan2(dx, dz)
  const quiet = fx.quiet(g, a.id)
  // Leave room for the fighter's head when aiming away from the camera.
  const reach = 0.57 * Math.max(0, -dz) ** 6
  m.stamp('locator', x, 0, z, 1.9 * (1 + reach), tag, 1, reach, 0, turn)
  if (a.attack) {
    const dist = aimRange(a),
      heavy = a.attack === 'heavy',
      delivery = form(spell, a.role, a.attack)
    if (RECIPES[spell].summon) {
      const marks = plannedSummon(g, a)
      for (let i = 0; i < marks.length; i++) {
        const p = marks[i]
        if (p.kind === 'work') {
          drawPlan(fx, g, p, 0, c, quiet, (at) => dangerToTeam(g, a.id, spell, at))
          continue
        }
        if (i && marks[0].x === p.x && marks[0].z === p.z) continue
        warnShape.x = p.x
        warnShape.z = p.z
        warnShape.r = p.r
        warnShape.spell = spell
        warnShape.turn = turn
        const risk = dangerToTeam(g, a.id, spell, warnShape)
        const heal = RECIPES[spell].field === 'heal'
        m.mark(
          heal ? 'sanctuary' : 'danger',
          warnShape,
          1,
          risk ? '#ff1447' : c,
          risk ? 0.9 : quiet * (i ? 0.6 : 1),
          0.06,
        )
        if (risk) fx.misfire(p.x, ground(g, p) + 0.18, p.z, Math.min(1, p.r * 0.46), 0.78)
      }
    }
    if (delivery === 'spin' || delivery === 'sweep') {
      warnShape.x = x
      warnShape.z = z
      warnShape.r = dist
      warnShape.spell = spell
      warnShape.turn = turn
      const risk = dangerToTeam(g, a.id, spell, warnShape, heavy ? undefined : a)
      indicator(fx, a, dist, risk ? '#ff1447' : c, risk ? 0.9 : quiet, 0.06)
      if (risk) fx.misfire(x + dx * dist * 0.6, ground(g, a) + 0.18, z + dz * dist * 0.6, 0.56, 0.86)
    } else if (delivery !== 'dud' && delivery !== 'summon' && !drawLane(fx, g, a, quiet)) {
      const stop = preview(g, a)
      let p: { x: number; y: number; z: number }
      if (stop) p = stop
      else {
        aimEnd.x = x + dx * dist
        aimEnd.y = y + 1.1
        aimEnd.z = z + dz * dist
        p = aimEnd
      }
      const length = Math.hypot(p.x - x, p.z - z)
      const mortar = delivery === 'mortar'
      const fan = delivery === 'fan' ? (charge >= 0.9 ? 2 : 1) : 0
      warnPt.x = x + dx * dist
      warnPt.z = z + dz * dist
      const center = clampTarget(g, warnPt)
      const u = Math.min(1, length / Math.max(0.01, Math.hypot(center.x - x, center.z - z)))
      const time = mortar ? mortarTime(dist) * u : 0
      if (stop) {
        const { mark, friendly } = stop
        const heal = RECIPES[mark.spell].field === 'heal'
        const warn = friendly ? '#ff1447' : ink(mark.spell)
        m.mark(heal ? 'sanctuary' : 'danger', mark, 1, warn, friendly ? 0.9 : quiet, 0.06)
        if (friendly) fx.misfire(mark.x, ground(g, mark) + 0.18, mark.z, Math.min(1.2, mark.r * 0.52), 0.73)
        m.stamp('glow', p.x, p.y, p.z, 0.47, warn, 0.75)
      }
      for (let j = -fan; j <= fan; j++) {
        const angle = Math.atan2(dx, dz) - 0.135 * j
        const side = j ? preview(g, a, j * 0.135) : undefined
        const reach = j ? (side ? Math.hypot(side.x - x, side.z - z) : dist) : length
        if (side?.friendly) fx.misfire(side.mark.x, ground(g, side.mark) + 0.18, side.mark.z, 0.39, 0.82)
        for (let i = 1.34; i < reach; i += 0.58) {
          const q = i / reach
          const px = j ? x + Math.sin(angle) * i : x + q * (p.x - x),
            pz = j ? z + Math.cos(angle) * i : z + q * (p.z - z)
          const py = y + 1.1 + q * (p.y - y - 1.1) + 14 * time * time * q * (1 - q)
          const size = 0.046 + 0.026 * Math.sin(i * 2.4 - t * 9) ** 4
          fx.core.put(px, py, pz, size, size, size, side?.friendly ? '#ff1447' : c)
        }
      }
    }
  }
}
export function drawWindup(fx: EffectDraw, g: Game, a: Actor) {
  const { x, y, z, dx, dz } = a
  const { magic: m, clock: t } = fx
  const spell = recipe(a.queue),
    turn = Math.atan2(dx, dz)
  const radius = aimRange(a)
  const species = a.kind === 'player' ? undefined : enemies[a.kind]
  if (a.brood?.sent === 0) {
    const bearing = Math.atan2(dx, dz)
    const len = roach.rushSpeed * roach.rushTime + bodyRadius(a) + 0.32
    for (let j = -2; j <= 2; j++) {
      const angle = bearing + (j * roach.arc) / 2
      const nx = Math.sin(angle),
        nz = Math.cos(angle)
      for (let i = 0; i < segment.length; i++) {
        const d = 1 + ((len - 1) * i) / (segment.length - 1)
        warnPt.x = x + nx * d
        warnPt.z = z + nz * d
        segment[i].set(warnPt.x, ground(g, warnPt) + 0.09, warnPt.z)
      }
      m.strip(segment, Math.abs(j) === 2 ? 0.13 : 0.07, alert, 0.85, false)
      const d = 1 + (len - 1) * a.charge
      warnPt.x = x + nx * d
      warnPt.z = z + nz * d
      m.stamp('glow', warnPt.x, ground(g, warnPt) + 0.13, warnPt.z, 0.32, alert, 0.95)
    }
  } else if (species && 'mend' in species && a.attack === 'light') {
    // The tether ends on the packmate the server keeps it pointed at.
    const distance = a.range ?? 0,
      h = y + 1.1 * a.scale,
      c = ink(spell)
    for (let i = 0; i < segment.length; i++) {
      const q = i / 9
      segment[i].set(x + dx * distance * q, h + Math.sin(q * Math.PI) * 0.6, z + dz * distance * q)
    }
    m.strip(segment, 0.12, c, 0.9, false, 'leaf')
    const p = segment[Math.min(9, Math.floor(a.charge * 10))]
    m.stamp('glow', p.x, p.y, p.z, 0.34, c, 0.9)
    warnShape.x = x + dx * distance
    warnShape.z = z + dz * distance
    warnShape.r = 1.1
    warnShape.spell = spell
    warnShape.turn = turn
    m.mark('sanctuary', warnShape, 1, c, 0.9, 1 - saturate(a.windup))
  } else if (species && 'lacquer' in species && a.attack === 'light') {
    // The same picks the cast will coat, recomputed as the pack moves.
    m.stamp('glow', x, y + 1.1 * a.scale, z, 0.6 + 0.8 * a.charge, lacquer, 0.8)
    for (const mate of lacquerTargets(g.actors, a)) {
      fx.line(x, y + 1, z, mate.x - x, mate.y - y, mate.z - z, 0.05, lacquer)
      warnShape.x = mate.x
      warnShape.z = mate.z
      warnShape.r = bodyRadius(mate) + 0.45
      warnShape.spell = 'ink'
      warnShape.turn = 0
      m.mark('sanctuary', warnShape, 1, lacquer, 0.95, 1 - saturate(a.windup))
    }
  } else if (a.kind === 'moth' && a.attack === 'heavy') {
    // Dust from its wings settles over the flame. It threatens nobody.
    const d = a.range ?? 0
    for (let i = 0; i < 6; i++) {
      const q = (t * 1.1 + i / 6) % 1
      m.stamp(
        'smoke',
        x + dx * d + 0.5 * Math.sin(i * 2.4 + t),
        y + 2.5 - 1.1 * q,
        z + dz * d + 0.5 * Math.cos(i * 2.4 + t),
        0.35 + 0.5 * a.charge,
        '#5d5870',
        0.8 * Math.sin(Math.PI * q),
        q,
        i,
      )
    }
  } else if (a.kind === 'pouncer' || (species && 'seed' in species)) {
    const distance = a.range ?? 0
    warnPt.x = x + dx * distance
    warnPt.z = z + dz * distance
    const p = clampTarget(g, warnPt)
    const bottom = ground(g, p)
    warnShape.x = p.x
    warnShape.z = p.z
    warnShape.r = radius
    warnShape.spell = spell
    warnShape.turn = turn
    m.mark('danger', warnShape, 1, alert, 0.96, 1 - saturate(a.windup))
    if (species && 'seed' in species) {
      const time = species.seed.flight(distance),
        h = y + 1.1 * a.scale
      for (let i = 0; i < segment.length; i++) {
        const q = i / 9
        segment[i].set(
          x + (p.x - x) * q,
          h + (bottom - h) * q + 14 * time * time * q * (1 - q),
          z + (p.z - z) * q,
        )
      }
      m.strip(segment, 0.14, alert, 0.74)
    }
  } else if (species && 'shot' in species) {
    const { offsets } = species.shot
    const h = y + 1.1 * a.scale
    m.stamp('glow', x, h, z, 0.54 + 0.74 * (1 - saturate(a.windup)), alert, 0.78)
    for (const offset of offsets) {
      const angle = Math.atan2(dx, dz) - offset
      for (let j = 0; j < segment.length; j++) {
        const d = (radius * j) / 9
        segment[j].set(x + Math.sin(angle) * d, h, z + Math.cos(angle) * d)
      }
      m.strip(segment, 0.127, alert, 0.81, false)
      const p = segment[Math.floor(((t * 2) % 1) * 10)]
      m.stamp('glow', p.x, p.y, p.z, 0.28, alert, 0.8)
    }
  } else if (isBoss(a.kind) && a.queue.length >= 3) {
    const distance = a.range ?? radius
    warnPt.x = x + dx * distance
    warnPt.z = z + dz * distance
    const p = clampTarget(g, warnPt)
    const w = summonRadius(spell, 'mage', false, 1)
    warnShape.x = p.x
    warnShape.z = p.z
    warnShape.r = w
    warnShape.spell = spell
    warnShape.turn = turn
    m.mark('danger', warnShape, 1, alert, 0.94, 1 - saturate(a.windup))
    m.mark('glyph', warnShape, 0.91, alert, 0.71, 0, 0, t)
  } else if (isBoss(a.kind) && a.attack === 'light') {
    const { count } = bossVolley(a)
    for (let j = 0; j < count; j++) {
      const angle = Math.atan2(dx, dz) - (tau * j) / count,
        len = 7
      fx.line(x, y + 0.12, z, Math.sin(angle) * len, 0, Math.cos(angle) * len, 0.03, alert)
    }
  } else {
    indicator(fx, a, radius, alert, 0.96, 1 - saturate(a.windup))
    if (a.attack === 'light') indicator(fx, a, radius / (1 + a.windup * 1.7), pale, 1, 0)
    if (species && 'burst' in species) {
      // The fuse sputters faster as it burns down.
      const h = y + 1.5 * a.scale,
        flicker = 0.55 + 0.45 * Math.sin(t * (9 + 40 * a.charge))
      m.stamp('flame', x, h, z, 0.3 + 0.35 * a.charge, ink(spell), flicker, a.charge)
      m.stamp('glow', x, h, z, 0.5 + 0.9 * a.charge, alert, 0.6 * flicker)
    }
  }
}
