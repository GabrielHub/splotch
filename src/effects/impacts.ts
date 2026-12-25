import { RECIPES, type Game } from '../model'
import { reagent } from '../alchemy'
import { ground } from '../collision'
import { isIcy } from '../weather'
import { steams } from '../footprint'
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
  pale,
  path,
  segment,
} from './draw'

import type { BurstFrame } from './bursts'

const PRISM_SPELLS = ['x', 'b', 'y'] as const
const pt = { x: 0, z: 0 }

type ImpactFrame = {
  burst: BurstFrame
  family: ReturnType<typeof element>
  big: boolean
  water: boolean
  fire: boolean
  boom: boolean
  steam: boolean
  burning: boolean
  charged: boolean
  front: number
  flash: number
  center: number
  duration: number
  thrust: number
}

const scratchImpact: ImpactFrame = {
  burst: undefined as unknown as BurstFrame,
  family: 'force',
  big: false,
  water: false,
  fire: false,
  boom: false,
  steam: false,
  burning: false,
  charged: false,
  front: 0,
  flash: 0,
  center: 0,
  duration: 0,
  thrust: 0,
}

function impactFrame(frame: BurstFrame): ImpactFrame {
  const {
    e: { hazard },
    heavy,
    spell,
    t,
    y,
    f,
  } = frame
  const school = element(spell)
  const family = school === 'tide' && isIcy() ? 'frost' : school
  const big = (!!hazard && hazard !== 'echo') || !!heavy
  const water = family === 'tide',
    fire = family === 'meteor' || family === 'flame'
  scratchImpact.burst = frame
  scratchImpact.family = family
  scratchImpact.big = big
  scratchImpact.water = water
  scratchImpact.fire = fire
  scratchImpact.boom = family === 'prism' || fire
  scratchImpact.steam = steams(spell)
  scratchImpact.burning = reagent(spell) === 'fire'
  scratchImpact.charged = family !== 'bolt' && spell.includes('y') && spell.includes('a')
  // The initial strike is tight. Pressure runs across the ground ahead of
  // the slower material it throws up, even on a large blast.
  scratchImpact.front = 1 - (1 - saturate(t / (big ? 0.43 : 0.29))) ** 3
  scratchImpact.flash = saturate(1 - t / (big ? 0.2 : 0.14))
  scratchImpact.center = y + 0.31
  scratchImpact.duration = saturate(1 - t / (big ? 0.63 : 0.33))
  scratchImpact.thrust = Math.sin(Math.sqrt(f) * Math.PI)
  return scratchImpact
}

export function drawImpact(fx: EffectDraw, burst: BurstFrame, g: Game, closeup = 0) {
  const frame = impactFrame(burst)
  const air = 1 - 0.94 * closeup
  frame.flash *= air
  const { family, big, water, steam, boom, center, flash, front } = frame
  const { x, z, r, c, fade, f, id, floor, shape } = burst
  const m = fx.magic
  if (family === 'frost' || family === 'vine') {
    m.mark(family === 'frost' ? 'rime' : 'roots', shape, front * 1.19, c, fade, f, id)
  } else if (family === 'vortex' || family === 'prism') {
    m.mark('spiral', shape, front * 1.15, c, fade * 0.89, f, id)
  } else if (big && !water && !steam && family !== 'bolt') {
    m.mark('crack', shape, 1.14 * front, c, fade, f, id)
  }

  secondaryReactions(fx, frame)
  shockwave(fx, frame)
  if (steam || boom) plume(fx, frame, air)
  if (family === 'bolt') m.mark('seams', shape, front * 1.36, c, fade, f, id)
  if (family === 'vortex' || family === 'prism') {
    for (let i = 0; i < 3; i++)
      fx.spiral(
        x,
        floor + 0.3,
        z,
        (0.36 + 0.64 * front) * r,
        1.4,
        fx.clock * -9 + (tau * i) / 3,
        family === 'prism' ? ink(PRISM_SPELLS[i]) : c,
        fade,
        3.45,
      )
  }

  if (boom || steam || big) smoke(fx, frame, air)
  lightning(fx, frame)
  if (family === 'frost') snow(fx, frame)
  if (family === 'frost' || family === 'vine' || water) growth(fx, frame, g)
  const flare = family === 'bolt' ? 0.68 : 0.85
  const core = Math.min(3, r) * (0.56 + 0.92 * front)
  m.stamp('glow', x, center, z, core * 1.55, c, flash * flare * 0.72)
  m.stamp('flash', x, center, z, core * 2.64, pale, flash ** 2 * flare)
  if (big) m.stamp('flash', x, center, z, core * 1.83, c, flash * flare * 0.69, f, id, 1.29)
}

function secondaryReactions(fx: EffectDraw, frame: ImpactFrame) {
  const { charged, center, front, burning, fire, thrust } = frame
  const { t, id, x, z, r, spell, f, fade } = frame.burst
  const m = fx.magic
  // Secondary reactions stay subordinate to the main shape and timing.
  if (charged && t < 0.39) {
    const power = 1 - t / 0.39
    for (let j = 0; j < 3; j++) {
      const a = id + (j * tau) / 3 + t * 2
      fx.bolt(
        x,
        center,
        z,
        Math.cos(a) * r * front,
        0.36,
        Math.sin(a) * r * front,
        '#ffed66',
        id + j,
        0.56 * power,
      )
    }
  }
  if (burning && !fire) {
    for (let j = 0; j < 5; j++) {
      const a = id + j * 2.4 + f * 2
      const d = r * front * (0.36 + 0.46 * hash(id + j))
      m.stamp(
        'ember',
        x + Math.cos(a) * d,
        center + f * 0.78,
        z + Math.sin(a) * d,
        Math.min(1.2, r * 0.38) * thrust,
        '#ff7217',
        fade * 0.89,
        f,
        id + j,
      )
    }
  }
  if (RECIPES[spell].field === 'heal') {
    for (let j = 0; j < 5; j++) {
      const a = id + (j * tau) / 5 + f
      const d = r * (0.35 + 0.46 * hash(id - j)) * front
      m.stamp(
        'flash',
        x + d * Math.cos(a),
        center + f * 1.8,
        z + d * Math.sin(a),
        0.46 * thrust,
        '#bdffcb',
        fade,
        f,
        id + j,
        a,
      )
    }
  }
}

function shockwave(fx: EffectDraw, frame: ImpactFrame) {
  const { water, front, thrust, big, duration } = frame
  const { shape, r, c, fade, f, id } = frame.burst
  const m = fx.magic
  if (water) {
    m.mark('foam', shape, front * 1.23, c, fade * 0.85, f, id)
    m.surfaces.sheet(
      shape,
      front * 1.08,
      Math.min(4.2, r) * thrust * (big ? 0.94 : 0.72),
      c,
      f,
      true,
      fade * 1.29,
      id,
    )
  } else if (big) {
    m.surfaces.sheet(shape, front * 1.22, Math.min(r, 4) * duration * 0.62 * front, c, f, false, duration, id)
  }
  m.mark('wave', shape, front * 1.32, c, duration * 0.76, f, id)
}

function plume(fx: EffectDraw, frame: ImpactFrame, air: number) {
  const { front, steam, family, big, fire, thrust } = frame
  const { r, f, x, y, z, c, fade, id, shape, t, spell } = frame.burst
  const m = fx.magic
  const billow = 1 - (1 - saturate(f * 2.1)) ** 3
  const h = Math.min(3.6, r) * (0.14 + 0.75 * billow + 0.18 * f)
  const vapor = steam || family === 'prism'
  const heat = vapor ? -2 : 1.18 - f * 2.32
  const reach = Math.min(4.2, r) * (0.12 + 0.6 * billow + 0.14 * f)
  if (fx.high)
    m.surfaces.plume(
      x + 0.24 * f,
      y + h * (0.36 + 0.86 * f),
      z,
      reach,
      h,
      c,
      f,
      heat,
      fade * air * (steam ? 0.71 : 0.67),
      id,
    )
  if (big && fx.high)
    for (let i = 0; i < 3; i++) {
      const a = id + (tau * i) / 3
      const px = x + reach * 0.62 * Math.sin(a),
        pz = z + reach * 0.62 * Math.cos(a)
      m.surfaces.plume(
        px,
        y + h * (0.21 + f * hash(id + i)),
        pz,
        reach * 0.59,
        h * (0.46 + 0.61 * hash(id - i)),
        c,
        f,
        heat + 0.06,
        fade * air * 0.5,
        id + i * 21,
      )
    }
  if (fire) {
    m.mark('seams', shape, front * 1.17, '#ff9800', fade, f, id)
    // Hot trails break into individual coals as they fall past the smoke.
    if (big && f < 0.9)
      for (let i = 0; i < 8; i++) {
        const a = i * 2.4 + id
        const dist = r * (0.78 + 0.38 * hash(id + 7 * i))
        const loft = hash(id - 2 * i)
        const lift = Math.min(r, 4) * (0.28 + 0.48 * loft)
        const phase = saturate((f - 0.07 * hash(id + i)) / (0.52 + 0.31 * loft))
        if (!phase || phase === 1) continue
        for (let j = 0; j < segment.length; j++) {
          const u = Math.max(0, phase - (0.21 * j) / 9)
          const d = dist * u * (1.6 - 0.6 * u),
            h = lift * 4 * u * (1 - u)
          segment[j].set(x + Math.sin(a) * d, y + h, z + Math.cos(a) * d)
        }
        const tip = segment[0]
        const alpha = Math.sin(Math.PI * phase)
        m.strip(segment, 0.07 * r, '#ff5506', alpha * saturate(2 - phase * 2.7), true, 'fire')
        m.stamp('glow', tip.x, tip.y, tip.z, 0.11 * r, '#ff9a30', alpha)
      }
  }
  if (t < 0.6) fx.light(x, y + 1.25, z, fire ? '#ff7122' : c, (big ? 58 : 22) * (1 - t / 0.6))
  if (steam || spell === 'ba') {
    for (let j = 0; j < 5; j++) {
      const a = id + (tau * j) / 5
      for (let i = 0; i < path.length; i++) {
        const q = i / 24,
          theta = a + q * 1.6 - f * 4,
          d = reach * (0.96 - q * 0.72)
        path[i].set(x + d * Math.cos(theta), y + h * (0.25 + q * 1.36) * thrust, z + d * Math.sin(theta))
      }
      m.strip(
        path,
        h * 0.12,
        steam ? (j % 2 ? '#59e9ff' : '#fb9572') : '#61fc49',
        fade * 0.86,
        true,
        steam ? 'wave' : 'leaf',
      )
    }
  }
}

function smoke(fx: EffectDraw, frame: ImpactFrame, air: number) {
  const { big, front, boom, water, steam } = frame
  const { r, id, x, y, z, t, f, fade, c } = frame.burst
  const m = fx.magic
  const n = big ? (r > 3.45 ? 7 : 5) : 3
  for (let j = 0; j < n; j++) {
    const a = j * 2.4 + id,
      d = front * r * (0.18 + 0.62 * hash(j + id))
    const px = x + Math.cos(a) * d,
      pz = z + Math.sin(a) * d
    const size = r * (0.24 + 0.3 * hash(j - id)) * (0.48 + 0.63 * front)
    const lift = (0.24 + hash(3 * j + id)) * t * (boom ? 3.1 : 1.25)
    m.stamp(
      'smoke',
      px,
      y + lift,
      pz,
      size * (0.8 + f),
      water || steam ? '#deedf5' : boom ? '#39323d' : '#aea6bc',
      fade * air * (boom || steam ? 0.28 : water ? 0.19 : 0.38),
      f,
      a,
    )
    if (boom && t < 0.82)
      m.stamp(
        'flame',
        px,
        y + 0.26 + 1.34 * lift,
        pz,
        size * 1.21,
        c,
        air * (fx.high ? 0.27 : 0.58) * saturate(1.15 - t * 2.24),
        t * 1.38,
        a,
      )
  }
}

function lightning(fx: EffectDraw, frame: ImpactFrame) {
  const { family, big } = frame
  const { t, x, y, z, id, c, r } = frame.burst

  if (family === 'bolt' && t < 0.29) {
    const amount = 1 - t / 0.29
    if (big) {
      fx.bolt(x, y, z, 1.2, 16, -1.8, '#bd9fff', id, amount * 1.42)
      fx.bolt(x, y, z, -0.8, 13, 1.6, c, id + 141, amount * 0.63)
    }
    for (let i = 0; i < 5; i++) {
      const a = (i * tau) / 5 + id
      fx.bolt(x, y, z, Math.sin(a) * r, 0.13, Math.cos(a) * r, c, i + id, amount * 0.82)
    }
  }
}

function snow(fx: EffectDraw, frame: ImpactFrame) {
  const { front } = frame
  const { id, r, f, x, floor, z } = frame.burst
  const m = fx.magic
  // Snow drifts after the ice spikes have started to recede.
  for (let i = 0; i < (fx.high ? 12 : 6); i++) {
    const a = id + i * 2.4,
      d = r * (0.38 + 0.6 * hash(id + i * 3)) * front
    const u = saturate((f - 0.14 * hash(id - i)) * 1.23)
    const h = (1 - u) * (0.74 + 1.42 * hash(id + i))
    m.stamp(
      'snow',
      x + Math.sin(a) * d + 0.36 * Math.sin(a + u * 4),
      floor + 0.16 + h,
      z + Math.cos(a) * d,
      0.095 + 0.113 * hash(id + i * 5),
      pale,
      Math.sin(u * Math.PI) * 0.88,
      f,
      id + i,
      a + u * 2.7,
    )
  }
}

function growth(fx: EffectDraw, frame: ImpactFrame, g: Game) {
  const { water, front, family, burning } = frame
  const { f, r, id, x, z, c, fade } = frame.burst
  const m = fx.magic
  const count = water ? 16 : 14
  const size = Math.sin(Math.PI * Math.sqrt(f)) * Math.min(r, 3.2)
  for (let i = 0; i < count; i++) {
    const a = (i * tau) / count + id,
      sn = Math.sin(a),
      cs = Math.cos(a)
    const d = front * r * (0.48 + 0.37 * hash(i * 9 + id))
    const px = x + sn * d,
      pz = z + cs * d,
      h = size * (0.18 + hash(i + id) * 0.57)
    pt.x = px
    pt.z = pz
    const bottom = ground(g, pt)
    if (water) {
      for (let j = 0; j < segment.length; j++) {
        const v = j / 9
        const offset = h * v * v * 0.65,
          curl = h * v * 0.18
        segment[j].set(
          px + sn * offset + cs * curl,
          bottom + h * Math.sin(v * 2.04) * 1.18,
          pz + cs * offset - sn * curl,
        )
      }
      m.strip(segment, size * 0.114, i % 4 ? c : pale, fade, true, 'wave')
      // The spray keeps moving out as the sheet collapses underneath it.
      const tip = segment[9]
      const flight = saturate((f - 0.16 - 0.12 * hash(id + i)) / 0.72)
      const drift = Math.min(3.2, r) * (0.5 + 0.48 * hash(id - i)) * flight
      const drop = h * 0.036
      fx.drops.put(
        tip.x + sn * drift,
        tip.y + h * 0.13 + 3.6 * flight * (1 - flight),
        tip.z + cs * drift,
        drop,
        drop * (1 + 1.5 * Math.abs(2 * flight - 1)),
        drop,
        '#c9faff',
      )
    } else if (family === 'vine') {
      for (let j = 0; j < segment.length; j++) {
        const v = j / 9,
          angle = a + v * 3 + f * 1.24
        segment[j].set(
          px + Math.sin(angle) * h * v * 0.45,
          bottom + h * 1.12 * v,
          pz + Math.cos(angle) * h * v * 0.45,
        )
      }
      m.strip(segment, size * 0.117, c, fade, true, 'leaf')
      const tip = segment[8]
      const crown = Math.min(0.95, h * 0.66)
      const plant = i % 3 === 0 ? fx.flowers : fx.grasses
      plant.put(
        tip.x,
        tip.y,
        tip.z,
        crown,
        crown * 0.66,
        crown,
        burning ? '#ff994e' : '#ffffff',
        rot.setFromAxisAngle(up, a + f),
      )
    } else {
      const q = rot.setFromUnitVectors(up, axis.set(sn * 0.45, 1, cs * 0.45).normalize())
      fx.ice.put(px, bottom + h * 0.54, pz, h * 0.26, h * 1.08, h * 0.22, i % 4 ? c : '#acdeff', q)
      if (i % 3 === 0)
        m.stamp(
          'flash',
          px + sn * h * 0.36,
          bottom + h * 1.44,
          pz + cs * h * 0.36,
          h * 0.48,
          pale,
          fade,
          f,
          id + i,
          a,
        )
    }
  }
}
