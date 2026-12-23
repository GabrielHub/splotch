import { recipe, RECIPES, type Actor, type Game } from '../model'
import { pouring } from '../combat'
import { isBoss } from '../enemies'
import { STAGGER } from '../systems/rules'
import {
  type EffectDraw,
  axis,
  up,
  rot,
  hash,
  saturate,
  tau,
  ink,
  element,
  brush,
  pale,
  exposed,
  glyphOpacity,
  glyphRadius,
  palmHeight,
  palmReach,
  plating,
  path,
} from './draw'

import { ground } from '../collision'
import { type Footprint } from '../footprint'
import { FALL_OFF } from '../pages'
import { FLAT } from '../systems/bosses/kingpin'
import { skids } from '../systems/climate'
import { FROST, isIcy } from '../weather'
import { drawCall } from './revive'
import { seatColor } from '../splotch'
import { calling } from '../systems/revive'
import { drawAim, drawWindup } from './warnings'

const actorShape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }
export function drawActor(fx: EffectDraw, g: Game, a: Actor, tag?: string) {
  const mate = calling(g, a)
  if (mate) drawCall(fx, g, a, mate)
  // Someone falling between two pages has no floor to mark.
  else if (tag && !(g.shift && a.y < ground(g, a) - FALL_OFF)) drawAim(fx, g, a, tag)
  if (a.windup > 0) drawWindup(fx, g, a)

  if (a.burn > 0 || a.slow > 0 || a.root > 0 || a.stun > STAGGER) drawStatus(fx, a)
  if (a.launch && a.y < 0.5 && skids(g, a)) drawSkid(fx, a)
  if (a.maxArmor) drawPlating(fx, a)
  if (a.kind === 'player' || isBoss(a.kind)) drawCharge(fx, g, a)
}
// Off its feet on the waxed lane: two dark scrapes trail the way it came.
function drawSkid(fx: EffectDraw, a: Actor) {
  const speed = Math.hypot(a.vx, a.vz)
  if (speed < 2) return
  const ux = a.vx / speed,
    uz = a.vz / speed,
    long = Math.min(3.2, speed * 0.3)
  for (let i = -1; i <= 1; i += 2) {
    const side = 0.32 * a.scale * i
    const x = a.x - uz * side,
      z = a.z + ux * side
    fx.magic.stroke(x, z, x - ux * long, z - uz * long, 0.07, '#4b3a48')
  }
}
function drawStatus(fx: EffectDraw, a: Actor) {
  const { x, y, z } = a
  const { magic: m, clock: t } = fx
  // Keep the stun stars clear above the head.
  // Flames would hide a felled Kingpin, or pass for the red of a bowled ball.
  if (a.burn > 0 && a.kind !== 'inkball' && a.kingpin?.state !== FLAT) {
    const heat = saturate(a.burn * 5)
    for (let i = 0; i < 3; i++) {
      const angle = (i * tau) / 3 + t * 1.4
      const f = (t * 1.53 + i / 3) % 1
      const s = a.scale
      const px = x + s * (Math.sin(angle) * 0.34 + f * f * 0.36) - a.vx * f * 0.054
      const py = y + s * (1.46 + 1.44 * f)
      const pz = z + s * 0.33 * Math.cos(angle) - a.vz * f * 0.054
      const fade = heat * Math.sin(f * Math.PI)
      m.stamp('smoke', px, py, pz, s * (0.42 + 0.72 * f), '#413748', 0.78 * fade, 0.35 + 0.65 * f, i + 0.45)
      m.stamp('glow', px, py - 0.11, pz, 0.14 * s, '#ff921d', fade)
      m.stamp(
        'ember',
        x + s * 0.46 * Math.cos(angle),
        y + s * 0.43,
        z + s * 0.46 * Math.sin(angle),
        s * 0.53,
        '#ff7421',
        heat * 0.8,
        0,
        i,
      )
    }
  }
  if (a.slow > 0) {
    for (let i = 0; i < 5; i++) {
      const f = (t * 1.87 + i * 0.2) % 1
      const angle = i * 2.4 + Math.floor(t * 1.87 + i * 0.2)
      const dx = 0.48 * Math.cos(angle) * a.scale
      const dz = 0.48 * Math.sin(angle) * a.scale
      const s = 0.043 * saturate(a.slow * 4) * Math.sin(f * Math.PI) * a.scale
      const py = y + a.scale * (1.61 - 1.56 * f * f)
      fx.drops.put(x + dx, py, z + dz, s * 1.15, s * 1.15 * (1 + 2 * f), s * 1.15, '#37ceff')
    }
  }
  if (a.root > 0 || a.slow > 0) {
    actorShape.x = x
    actorShape.z = z
    actorShape.r = 1.12
    actorShape.spell = a.root > 0 ? 'a' : 'x'
    actorShape.turn = 0
    m.mark(
      a.root > 0 ? 'roots' : 'rime',
      actorShape,
      1,
      a.root > 0 ? '#86ff59' : '#72dcff',
      0.87 * saturate(Math.max(a.slow, a.root) * 5),
      0,
      0,
    )
  }
  if (a.root > 0) {
    const growth = saturate(a.root * 5)
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < path.length; i++) {
        const f = i / (path.length - 1)
        const angle = j * Math.PI + f * 6.8 + Math.sin(t * 3) * 0.11
        const r = (0.58 - 0.19 * f) * a.scale
        path[i].set(x + r * Math.cos(angle), y + 0.09 + f * a.scale * growth, z + r * Math.sin(angle))
      }
      m.strip(path, 0.135 * a.scale, '#75ed37', growth, true, 'leaf')
    }
  }
  // Water that set on a monster. It bursts free when the stun runs out.
  const frozen = a.stun > 0 && a.slow > 0 && a.kind !== 'player' && isIcy()
  if (frozen) {
    const s = a.scale * saturate(a.stun * 9)
    for (let i = 0; i < 7; i++) {
      const angle = i * 2.4 + a.id.length
      const lift = 0.35 + 0.19 * i
      rot.setFromUnitVectors(up, axis.set(Math.sin(angle) * 0.55, 1, Math.cos(angle) * 0.55).normalize())
      fx.ice.put(
        x + Math.sin(angle) * 0.42 * s,
        y + lift * s,
        z + Math.cos(angle) * 0.42 * s,
        0.21 * s,
        (0.72 - 0.05 * i) * s,
        0.21 * s,
        FROST,
        rot,
      )
    }
  }
  const color = frozen
    ? '#bff3ff'
    : a.stun > STAGGER
      ? '#ffef24'
      : a.root > 0
        ? '#76fa3f'
        : a.burn > 0
          ? '#ff365f'
          : '#00cfff'
  for (let i = 0; i < 6; i++) {
    const angle = (i * tau) / 6 + t * 4
    fx.star.put(
      x + Math.sin(angle) * 0.57,
      y + (a.stun > STAGGER ? 2.18 : 0.4 + 0.2 * Math.sin(angle * 3)),
      z + Math.cos(angle) * 0.57,
      0.09,
      0.22,
      0.09,
      color,
    )
  }
}

// Slabs circle a plated body and thin out as the plating wears down. A
// cracked one stands on a bright fault for as long as it is open.
const SLABS = 6
function drawPlating(fx: EffectDraw, a: Actor) {
  const { x, y, z, scale: s } = a
  const t = fx.clock
  if (a.armor! > 0) {
    const left = Math.ceil((SLABS * a.armor!) / a.maxArmor!)
    for (let i = 0; i < left; i++) {
      const angle = t * 0.8 + (i * tau) / SLABS
      const px = x + Math.sin(angle) * s * 0.92,
        py = y + s * ((isBoss(a.kind) ? 0.33 : 1.02) + 0.07 * Math.sin(t * 2.2 + i * 1.9)),
        pz = z + Math.cos(angle) * s * 0.92
      const facing = rot.setFromAxisAngle(up, angle)
      // A wider, thinner slab behind each face stands in for its ink contour.
      fx.chip.put(px, py, pz, s * 0.33, s * 0.42, s * 0.035, '#151319', facing)
      fx.chip.put(px, py, pz, s * 0.25, s * 0.34, s * 0.075, plating, facing)
    }
    return
  }
  if (!(a.exposed! > 0)) return
  const pulse = 0.5 + 0.5 * Math.sin(t * 11)
  actorShape.x = x
  actorShape.z = z
  actorShape.r = 1.3 * s
  actorShape.spell = 'x'
  actorShape.turn = 0
  fx.magic.mark('crack', actorShape, 1, exposed, 0.62 + 0.3 * pulse, 0.35, 3)
  fx.magic.stamp('glow', x, y + s * 1.1, z, s * (1.5 + 0.2 * pulse), exposed, 0.2 + 0.14 * pulse)
}

function drawCharge(fx: EffectDraw, g: Game, a: Actor) {
  const { x, y, z, dx, dz, charge } = a
  const spell = recipe(a.queue),
    caller = calling(g, a),
    c = caller ? seatColor(g, caller.id) : ink(spell),
    m = fx.magic,
    t = fx.clock
  const turn = Math.atan2(dx, dz)
  const quiet = fx.quiet(g, a.id)
  const error = caller ? undefined : RECIPES[spell].dud
  const bites = error === 'burst' || error === 'shock'
  if (bites) fx.misfire(x, z, 1.1 + 0.1 * Math.sin(t * 24), 0.84)
  if (!a.attack) {
    for (let i = 0; i < a.queue.length; i++) {
      const angle = t * (error ? -7 : 3) + (i * tau) / a.queue.length
      fx.spiral(x, y + 1 + 0.4 * Math.sin(angle), z, 0.94, 0.31, angle, ink(a.queue[i]), 0.8, 1.2)
    }
    return
  }
  // A pouring stream is its own cue.
  if (pouring(a)) return
  const heavy = a.attack === 'heavy',
    px = x + dx * palmReach,
    py = y + palmHeight,
    pz = z + dz * palmReach,
    gather = saturate(charge * 10),
    s = (0.15 + 0.29 * charge + 0.017 * Math.sin(t * 23)) * (0.36 + 0.64 * gather),
    r = glyphRadius(heavy, charge),
    family = element(spell),
    count = Math.max(2, a.queue.length)
  actorShape.x = x
  actorShape.z = z
  actorShape.r = r
  actorShape.spell = spell
  actorShape.turn = turn
  m.mark('glyph', actorShape, 1, c, glyphOpacity(charge) * (error ? 0.48 : quiet), charge, 0, -t)
  if (heavy) m.mark('wave', actorShape, 1.31 - (t % 1) * 0.88, c, charge * 0.52 * quiet * (1 - (t % 1)))
  m.stamp('glow', px, py, pz, s * 3.82, c, 0.7)
  m.stamp('flash', px, py, pz, s * 6, c, charge * 0.82, charge, 0, 0.13)
  fx.core.put(px, py, pz, s * 0.64, s * 0.64, s * 0.64, pale)
  fx.light(px, py, pz, c, charge * 19 + 4)
  // Each loaded color is drawn from the glyph, bends up around the
  // fighter and feeds into a single point at the front of the cast.
  for (let i = 0; i < count; i++) {
    const theta = t * (error ? -11 : 5.2) + (i * tau) / count
    const ingredient = a.queue.length ? a.queue[i % a.queue.length] : spell
    const dye = error ? c : ink(ingredient)
    for (let j = 0; j < path.length; j++) {
      const q = j / 24,
        w = q * q * (3 - 2 * q),
        a = theta - q * 5.33,
        arc = r * (0.16 * saturate(q * 6) + Math.sin(q * 2.23) * 0.71),
        h = (1 - w) * (palmHeight - 0.07) + Math.sin(Math.PI * q) * (0.21 + Math.cos(a) * 0.62)
      path[j].set(
        px - dx * palmReach * w + arc * Math.cos(a),
        y + 0.07 + h,
        pz - dz * palmReach * w + arc * Math.sin(a),
      )
    }
    m.strip(path, s * 0.72, dye, 0.82, true, brush(error ? spell : ingredient))
    m.strip(path, s * 0.16, pale, 0.54)
    const p = path[Math.floor(23 * (1 - ((t * 1.57 + i * 0.36) % 1)))]
    m.stamp('glow', p.x, p.y, p.z, s * 1.47, dye, 0.79)
  }
  if (family === 'frost') {
    for (let i = 0; i < 5; i++) {
      const a = t * 3.4 + (i * tau) / 5
      const q = rot.setFromUnitVectors(up, axis.set(Math.cos(a), 0.66, Math.sin(a)).normalize())
      fx.ice.put(
        px + s * 1.31 * Math.cos(a),
        py + s * Math.sin(a * 2),
        pz + s * 1.31 * Math.sin(a),
        s * 0.19,
        s * 0.54,
        s * 0.16,
        c,
        q,
      )
    }
  } else if (family === 'bolt') {
    const a = t * 11
    fx.bolt(px, py, pz, Math.cos(a) * r, -1.14, Math.sin(a) * r, '#9a7fff', 7, charge * 0.65)
  } else if (family === 'tide') {
    for (let i = 0; i < 9; i++) {
      const phase = i * 2.4 + t * 3.2
      const d = s * (1.32 + 0.6 * Math.sin(phase * 1.7))
      const drop = s * (0.07 + 0.08 * hash(i))
      fx.core.put(
        px + d * Math.cos(phase),
        py + s * Math.sin(phase * 2),
        pz + d * Math.sin(phase),
        drop,
        drop * 1.42,
        drop,
        '#b6f6ff',
      )
    }
  } else if (brush(spell) === 'fire') {
    m.stamp('flame', px, py, pz, s * 1.59, c, 0.82, 0.18, 1)
    for (let i = 0; i < 10; i++) {
      const u = (i / 10 + t * 1.26) % 1,
        theta = i * 2.4 + u * 2.17
      const d = s * (1 + u * 1.84)
      m.stamp(
        'ember',
        px + d * Math.cos(theta),
        py + u * 1.63,
        pz + d * Math.sin(theta),
        s * 0.43,
        c,
        1 - u,
        u,
        i,
      )
    }
  }
}
