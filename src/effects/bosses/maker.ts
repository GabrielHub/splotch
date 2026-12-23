// The Maker's hands: the shadow each one drops on its mark, the row it is
// about to drag clear, and the element that will hold it down.
import { ground } from '../../collision'
import type { Footprint } from '../../footprint'
import { affinity, type EnemyKind } from '../../enemies'
import type { Game, GameEvent, Reagent } from '../../model'
import {
  DOWN,
  DRAG,
  HOVER,
  IN_PERSON,
  landing,
  taken,
  TAKES,
  MAKER,
  PINNED,
  REACH,
  clockOf,
  gloveSpell,
  handIndex,
  stateOf,
} from '../../systems/bosses/maker'
import { paced } from '../../systems/bosses/kit'
import { COUNTERS } from '../../systems/rules'
import { ON_EDGE } from '../../systems/upright'
import type { Boss } from '../../systems/bosses/kit'
import { pages } from '../../stagecraft/debris'
import { alert, ink, pale, saturate, tau, type EffectDraw } from '../draw'
import type { BossLook } from './index'
import { telegraph } from './lanes'
import { impact, opened } from './parts'

const RUNE = { water: 'x', fire: 'b', spark: 'y', growth: 'a' } as const satisfies Record<Reagent, string>
// The color of the element that beats a hand's glove.
const counterInk = (kind: string) => ink(RUNE[COUNTERS[affinity(kind as EnemyKind)!]])
const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'x', turn: 0 }

// Out on the page. A ring in four parts says what it has had of each element,
// and what it is still thirsty for.
function inPerson(fx: EffectDraw, g: Game, boss: Boss<'maker'>) {
  const m = fx.magic
  const t = fx.clock
  const { x, z } = boss
  const { stamp } = MAKER
  if (boss.maker.stamp > 0) {
    const f = saturate(1 - boss.maker.stamp / paced(g, stamp.warn))
    m.circle(x, z, 0, stamp.r, alert, 0.45 + 0.5 * f, f)
  }
  const n = 7
  const r = 3.1
  for (let i = 0; i < 4; i++) {
    const has = taken(boss.maker, i)
    const c = ink(TAKES[i])
    for (let j = 0; j < n; j++) {
      const a = -Math.PI * 0.75 + ((i + (j + 0.5) / n) * tau) / 4
      const lit = (j + 0.5) / n < has
      const s = lit ? 0.24 : 0.12
      fx.star.put(x + Math.sin(a) * r, 0.35, z + Math.cos(a) * r, s, s * 1.7, s, lit ? c : pale)
    }
    const a = -Math.PI * 0.75 + ((i + 0.5) * tau) / 4
    const thirst = has >= 0.99 ? 0 : 0.6 + 0.4 * Math.sin(t * 5 + i * 1.6)
    if (thirst)
      m.stamp(
        'glow',
        x + Math.sin(a) * (r + 0.7),
        0.7,
        z + Math.cos(a) * (r + 0.7),
        0.95,
        c,
        0.55 + 0.4 * thirst,
      )
    else fx.light(x + Math.sin(a) * 2.4, 2.6, z + Math.cos(a) * 2.4, c, 12)
  }
}

// It lets go, shakes the page, and everything loose comes off it.
function turnover(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const age = f * 2.1
  for (const s of [-1, 0, 1])
    pages(fx, g, s * 9, 0.6, -8, age, { n: 16, out: 8, rise: 7, life: 2, seed: s * 17 + 40, size: 0.6 })
  shape.x = 0
  shape.z = -3
  shape.r = 15
  shape.spell = 'ink'
  fx.magic.mark('wave', shape, 0.3 + 1.1 * f, e.value === IN_PERSON ? '#ffffff' : '#1c1526', 0.8 * (1 - f))
  for (let i = 0; i < 12; i++) {
    const x = (i - 5.5) * 2.4
    fx.magic.stamp('smoke', x, 0.6 + 2 * f, -12 + 3 * f, 2 + 2 * f, '#a79fb0', 0.6 * (1 - f), f, i)
  }
}

// One color goes in and stays in.
function drink(fx: EffectDraw, e: GameEvent, f: number, c: string) {
  const m = fx.magic
  const fade = 1 - f
  shape.x = e.x
  shape.z = e.z
  shape.r = e.r
  shape.spell = e.spell
  m.mark('wave', shape, 0.3 + 1.3 * f, c, fade)
  m.stamp('flash', e.x, 3.2, e.z, 9 * fade, pale, saturate(1 - f * 3), f, e.id)
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4,
      d = (1.2 + 3.4 * f) * (0.6 + (i % 5) * 0.16)
    const y = 2 + 9 * f * (1 - f) * (0.7 + (i % 4) * 0.25)
    fx.chip.put(
      e.x + Math.sin(a) * d,
      y,
      e.z + Math.cos(a) * d,
      0.3 * fade,
      0.3 * fade,
      0.3 * fade,
      i % 4 ? c : pale,
    )
  }
  if (f < 0.6) fx.light(e.x, 4, e.z, c, 90 * (1 - f / 0.6))
}

export const makerLook = {
  draw(fx, g, boss, props) {
    const m = fx.magic
    const t = fx.clock
    for (const h of props) {
      const i = handIndex(h.kind)
      const state = stateOf(boss, i),
        clock = clockOf(boss, i)
      const own = ink(gloveSpell(h.kind))
      if (state === HOVER && boss.maker.act === ON_EDGE) {
        // Down the whole column, as far as the first ledge that stops it.
        const f = saturate(1 - clock / paced(g, MAKER.aim))
        const to = landing(g, h.x)
        telegraph(fx, h.x, 0, -11, h.x, 0, to, f, 1.5)
        m.circle(h.x, to, 0, MAKER.slam.r, alert, 0.4 + 0.5 * f, f)
        m.stamp('glow', h.x, h.y + 0.4, h.z, 2.2, own, 0.4)
      } else if (state === HOVER) {
        const f = saturate(1 - clock / paced(g, MAKER.aim))
        // A palm's shadow, darker as it comes down, inside the exact mark.
        shape.x = h.x
        shape.z = h.z
        shape.r = MAKER.slam.r * 0.62
        shape.spell = 'ink'
        m.mark('wave', shape, 0.8 + 0.3 * f, '#120c1c', 0.6 + 0.4 * f)
        m.circle(h.x, h.z, 0, MAKER.slam.r, alert, 0.5 + 0.5 * f, f)
        m.stamp('glow', h.x, h.y + 0.4, h.z, 2.2, own, 0.4)
      } else if (state === REACH) {
        const f = saturate(1 - clock / paced(g, MAKER.reach))
        const w = MAKER.drag.half,
          from = h.x > 0 ? w : -w
        telegraph(fx, from, ground(g, h), h.z, -from, ground(g, h), h.z, f, MAKER.drag.width)
      } else if (state === DRAG) {
        const way = boss.maker.fury ? 1.2 : 1
        for (let j = 0; j < 7; j++) {
          const z = h.z + (j / 3 - 1) * MAKER.drag.width
          m.stamp('smoke', h.x, 0.4, z, 1.5 * way, '#7a7086', 0.7, (t * 3 + j / 7) % 1, j)
        }
        fx.light(h.x, 1.4, h.z, own, 22)
      } else if (state === DOWN) {
        // Fills with the counter's color, one hit at a time.
        const c = counterInk(h.kind)
        const r = h.scale * 1.05
        const pulse = 0.5 + 0.5 * Math.sin(t * 9)
        m.circle(h.x, h.z, r, r + 0.22 + 0.1 * pulse, c, 0.65 + 0.35 * pulse, 1)
        const n = 12
        for (let j = 0; j < n; j++) {
          const a = (j * tau) / n - Math.PI / 2
          const lit = (j + 0.5) / n < h.prop.fill
          const s = lit ? 0.19 : 0.08
          fx.star.put(
            h.x + Math.cos(a) * (r + 0.4),
            0.5,
            h.z + Math.sin(a) * (r + 0.4),
            s,
            s * 1.8,
            s,
            lit ? c : pale,
          )
        }
        // The rune to bring hangs over it.
        m.stamp('glow', h.x, 2.5 + 0.15 * Math.sin(t * 5), h.z, 0.9, c, 0.95)
        // It is about to lift.
        if (clock < 0.8) m.stamp('flash', h.x, 0.6, h.z, 2.4 * (1 - clock), own, 0.4)
      } else if (state === PINNED) {
        const c = counterInk(h.kind)
        for (let j = 0; j < 4; j++) {
          const x = h.x + (j % 2 ? 1 : -1) * h.scale * 0.42,
            z = h.z + (j < 2 ? 1 : -1) * h.scale * 0.36
          fx.crystal.put(x, 1.05, z, 0.16, 1.15, 0.16, c)
        }
        shape.x = h.x
        shape.z = h.z
        shape.r = h.scale * 0.95
        shape.spell = 'x'
        m.mark('roots', shape, 1, c, 0.7, 1)
      }
    }
    if (boss.maker.act === IN_PERSON) return inPerson(fx, g, boss)
    if (boss.maker.lean && boss.maker.act === ON_EDGE) {
      opened(fx, { x: boss.x, z: boss.z, y: boss.y + 1, scale: boss.scale }, 0.9)
    } else if (boss.maker.lean) {
      // Where to stand is part of the picture: light falls on the near rim.
      opened(fx, { x: boss.x, z: boss.z + 2.4, y: boss.y + 2, scale: boss.scale }, 0.9)
      fx.light(boss.x, 4, boss.z + 3, '#ffe9a0', 30)
    }
  },
  bursts: { slam: 0.95, pin: 0.9, shift: 2.1, tint: 1.5 },
  burst(fx, g, e, f) {
    const c = ink(e.spell)
    if (e.kind === 'slam') return impact(fx, g, e, f, c, 12)
    if (e.kind === 'shift') return turnover(fx, g, e, f)
    if (e.kind === 'tint') return drink(fx, e, f, c)
    const m = fx.magic
    const fade = 1 - f
    shape.x = e.x
    shape.z = e.z
    shape.r = e.r
    shape.spell = e.spell
    m.mark('wave', shape, 0.5 + 1.2 * f, c, fade)
    for (let i = 0; i < 8; i++) {
      const a = (i * tau) / 8
      const d = e.r * (1.6 - saturate(f * 3))
      fx.line(
        e.x + Math.cos(a) * d,
        2.4 * fade,
        e.z + Math.sin(a) * d,
        -Math.cos(a) * 0.8,
        -0.9,
        -Math.sin(a) * 0.8,
        0.07 * fade,
        i % 2 ? c : pale,
      )
    }
    m.stamp('flash', e.x, 0.8, e.z, 5 * fade, pale, saturate(1 - f * 3), f, e.id)
    if (f < 0.5) fx.light(e.x, 1.5, e.z, c, 40 * (1 - f * 2))
  },
} satisfies BossLook<'maker', 'slam' | 'pin' | 'shift' | 'tint'>
