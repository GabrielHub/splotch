// What the cards add to a fight, and the light the chests give off.
import { cardColor } from '../cardArt'
import { ground } from '../collision'
import { ecs } from '../ecs/world'
import type { Game, GameEvent } from '../model'
import { CARD_IDS } from '../systems/cards'
import { LEVER, REVEAL } from '../systems/chests'
import { NO_CARD } from '../systems/cards'
import { hash, path, pale, saturate, tau, type EffectDraw } from './draw'
import { ease } from '../ascent'

// Each chest lights the floor around it in the color of its card, so it can be
// found on a dark stage. Motes climb out of whichever one stands open.
export function drawStations(fx: EffectDraw, g: Game) {
  const { draft } = g
  if (!draft) return
  for (let i = 0; i < 2; i++) {
    if (draft.won !== undefined && draft.won !== i) continue
    const { x, z } = draft.spots[i]
    const color = cardColor(draft.offer[i])
    const open = draft.won === i ? 1 : Object.values(draft.votes).includes(i as 0) ? 0.6 : 0.3
    const y = ground(g, draft.spots[i])
    fx.light(x, y + 1.7, z + 0.6, color, 16 + 34 * open)
    fx.magic.stamp('glow', x, y + 1.15, z, 0.9 + open, color, 0.26 + 0.4 * open)
    for (let j = 0; j < 9; j++) {
      const age = (fx.clock * (0.32 + 0.2 * hash(j)) + hash(j + 31 * i)) % 1
      const a = j * 2.4 + fx.clock * 0.4
      const size = 0.05 * Math.sin(Math.PI * age) * (0.5 + open)
      fx.star.put(
        x + Math.sin(a) * (0.6 + 0.3 * age),
        y + 1 + age * (1 + 1.4 * open),
        z + Math.cos(a) * 0.4,
        size,
        size * 2.4,
        size,
        j % 3 ? color : pale,
      )
    }
  }
}

// The team has settled. The card's ink climbs out of the chest and pours into
// everyone who will carry it. A lever only knocks some dust loose.
export function drawDraft(fx: EffectDraw, g: Game, e: GameEvent, t: number) {
  const { x, z } = e
  const floor = ground(g, e)
  if (e.value === NO_CARD || e.value === undefined) {
    if (t < 0.5) fx.magic.stamp('smoke', x, floor + 0.5, z, 1 + t, '#8f8896', 0.7 * (1 - t * 2), t * 2, e.id)
    return
  }
  const color = cardColor(CARD_IDS[e.value])
  const flash = saturate(1 - t * 3.4)
  fx.magic.stamp('flash', x, floor + 1.3, z, 4.2, color, flash, t, e.id)
  fx.magic.stamp('glow', x, floor + 1.4, z, 2.4, color, 0.8 * saturate((REVEAL[0] - t) * 1.6))
  const start = 1.45
  const f = (t - start) / 0.95
  if (f <= 0 || f >= 1) return
  for (const [n, a] of ecs(g).team.entries()) {
    if (a.hp <= 0) continue
    const head = ease(f * 1.5),
      tail = ease(f * 1.5 - 0.5)
    const sway = (n % 2 ? 1 : -1) * (0.7 + 0.2 * n)
    for (let i = 0; i < path.length; i++) {
      const u = tail + ((head - tail) * i) / (path.length - 1)
      const side = Math.sin(u * Math.PI) * sway
      path[i].set(
        x + (a.x - x) * u + side * 0.5,
        floor + 2.3 + (a.y + 0.9 - floor - 2.3) * u + Math.sin(u * Math.PI) * 1.8,
        z + (a.z - z) * u + side,
      )
    }
    fx.magic.strip(path, 0.5, color, 0.95, true, 'beam')
    if (head > 0.96) {
      fx.magic.stamp('flash', a.x, a.y + 0.9, a.z, 2.4 * (1 - tail), color, 1 - tail, f, n)
      fx.light(a.x, a.y + 1.4, a.z, color, 26 * (1 - tail))
    }
  }
}

const jaw = { x: 0, z: 0, r: 1, spell: 'a' as const, turn: 0 }
// Two rows of leaves close over whoever stood nearest.
export function drawBite(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const x = e.x + e.dx * e.r,
    z = e.z + e.dz * e.r
  const y = ground(g, { x, z })
  const shut = ease(f * 3.2),
    fade = 1 - ease((f - 0.45) / 0.55)
  jaw.x = x
  jaw.z = z
  jaw.r = 1.1
  fx.magic.mark('roots', jaw, 1, e.color, fade, f, e.id)
  for (let s = -1; s <= 1; s += 2)
    for (let i = 0; i < 5; i++) {
      const a = (i / 4 - 0.5) * 2.3
      const reach = 1.05 * (1 - 0.72 * shut)
      const bx = x + Math.sin(a) * 0.7,
        bz = z + s * reach * Math.cos(a)
      for (let j = 0; j < path.length; j++) {
        const u = j / (path.length - 1)
        path[j].set(bx, y + 1.5 * u * (0.6 + 0.4 * shut), bz - s * u * u * 0.75 * shut)
      }
      fx.magic.strip(path, 0.42 * fade, i % 2 ? '#2fae3a' : e.color, fade, true)
    }
  if (shut > 0.9) fx.magic.stamp('flash', x, y + 0.8, z, 1.3, pale, saturate(1 - (f - 0.3) * 5), f, e.id)
}

// A plate spins from the broken body to the next one.
export function drawShard(fx: EffectDraw, _g: Game, e: GameEvent, f: number) {
  const u = saturate(f * 2.4)
  for (let i = 0; i < 3; i++) {
    const at = saturate(u - i * 0.08)
    const px = e.x + e.dx * e.r * at,
      pz = e.z + e.dz * e.r * at
    const py = e.y + Math.sin(at * Math.PI) * 0.8
    if (u < 1) fx.star.put(px, py, pz, 0.24 - i * 0.05, 0.42 - i * 0.08, 0.08, i ? '#8b86a0' : '#dfe7ff')
  }
  for (let i = 0; i < path.length; i++) {
    const at = Math.max(0, u - 0.4) + (Math.min(u, 0.4) * i) / (path.length - 1)
    path[i].set(e.x + e.dx * e.r * at, e.y + Math.sin(at * Math.PI) * 0.8, e.z + e.dz * e.r * at)
  }
  fx.magic.strip(path, 0.3, '#dfe7ff', (1 - f) * 0.8, true, 'beam')
}

const well = { x: 0, z: 0, r: 1, spell: 'ink' as const, turn: 0 }
// The floor dims, spirals close on the middle, and the last ring goes under.
export function drawSwallow(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const { x, z, r, color, id } = e
  const y = ground(g, e)
  const shut = ease(f * 1.5),
    fade = 1 - f
  well.x = x
  well.z = z
  well.r = r
  fx.magic.mark('spiral', well, 1.05 - 0.75 * shut, color, fade * 0.9, f, id, -fx.clock * 3)
  fx.magic.mark('wave', well, 1 - 0.92 * shut, '#0d0814', fade)
  for (let i = 0; i < 4; i++)
    fx.spiral(
      x,
      y + 0.2,
      z,
      r * (1 - shut) * 0.9 + 0.2,
      0.5,
      f * 9 + (i * tau) / 4,
      i % 2 ? '#2a1838' : color,
      fade,
    )
  fx.magic.stamp('glow', x, y + 0.6, z, 1.6 * fade, '#0d0814', fade)
}
