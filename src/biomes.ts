import { look, shown } from './looks.ts'
import { broken, type Game, type Point } from './model.ts'
import { climateOf, type Climate } from './systems/climate.ts'
import { layout } from './terrain.ts'

// What Growth puts out depends on where it lands. The floor sets how a tuft
// grows, and whatever is beside it changes that again: moss at the foot of a
// wall, reeds at a pool, scorched blades by a fire. Only the picture differs.
// The hue stays that of Growth, and the outline of the spell is the same.
export const biomeRules = look('biomeRules', {
  title: 'Growth that suits the floor and whatever is beside it',
  on: true,
  free: true,
  ms: 0,
})

export type Habit = {
  // The share of tufts that flower.
  flowers: number
  tint: string
  tall: number
  wide: number
}
export const PLAIN: Habit = { flowers: 0.2, tint: '#ffffff', tall: 1, wide: 1 }
type Site = { climate?: Climate; wall: number; pool: number; fire: number }
type Rule = { where: (at: Site) => boolean; grows: (from: Habit) => Partial<Habit> }

// In order. Each starts from what the ones above it made.
const RULES: readonly Rule[] = [
  {
    where: (s) => s.climate === 'flood',
    grows: () => ({ tall: 1.5, wide: 0.72, tint: '#d2fff0', flowers: 0.1 }),
  },
  {
    where: (s) => s.climate === 'float',
    grows: () => ({ tall: 1.75, wide: 0.66, tint: '#c6ffef', flowers: 0.06 }),
  },
  { where: (s) => s.climate === 'freeze', grows: () => ({ tall: 0.74, tint: '#cdf3ff', flowers: 0.05 }) },
  { where: (s) => s.climate === 'overgrowth', grows: () => ({ tall: 1.12, wide: 1.2, flowers: 0.42 }) },
  { where: (s) => s.climate === 'furnace', grows: () => ({ tall: 0.86, tint: '#ffeeb0', flowers: 0.08 }) },
  { where: (s) => s.climate === 'dark', grows: () => ({ tint: '#d3dcff', flowers: 0.34 }) },
  { where: (s) => s.climate === 'vivid', grows: () => ({ flowers: 0.5 }) },
  // Damp and out of the light. It spreads low and doesn't flower.
  { where: (s) => s.wall < 0.8, grows: (h) => ({ tall: h.tall * 0.62, wide: h.wide * 1.3, flowers: 0 }) },
  {
    where: (s) => s.pool < 0.7 && s.climate !== 'freeze',
    grows: (h) => ({ tall: h.tall * 1.35, wide: h.wide * 0.84, tint: '#d2fff0' }),
  },
  { where: (s) => s.fire < 0.9, grows: (h) => ({ tall: h.tall * 0.72, tint: '#f1c188', flowers: 0 }) },
]
export function habitOf(at: Site): Habit {
  return RULES.reduce((h, rule) => (rule.where(at) ? { ...h, ...rule.grows(h) } : h), PLAIN)
}

// How far it is from the edge of the nearest of some things.
const nearest = <T extends Point>(p: Point, all: readonly T[], reach: (one: T) => number) =>
  all.reduce((least, one) => Math.min(least, Math.hypot(p.x - one.x, p.z - one.z) - reach(one)), Infinity)

export function habitAt(game: Game, p: Point): Habit {
  if (!shown(biomeRules)) return PLAIN
  const { fields } = game
  const pools = fields.filter((f) => f.kind === 'water' || f.kind === 'storm')
  const fires = fields.filter((f) => f.kind === 'fire')
  let wall = Infinity
  for (const b of layout(game).covers) {
    if (broken(game, b)) continue
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)]
    const [dx, dz] = [p.x - b.x, p.z - b.z]
    const x = Math.max(0, Math.abs(dx * c - dz * s) - b.w / 2),
      z = Math.max(0, Math.abs(dx * s + dz * c) - b.d / 2)
    wall = Math.min(wall, Math.hypot(x, z))
  }
  return habitOf({
    climate: climateOf(game),
    wall,
    pool: nearest(p, pools, (f) => f.r),
    fire: nearest(p, fires, (f) => f.r),
  })
}
