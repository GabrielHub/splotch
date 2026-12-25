import { RECIPES, type Point, type Spell } from './model.ts'
import { pageAt, type Raft } from './pages.ts'

// The outline of a spell on the ground. The rules, the live field, its
// warning and the stain it leaves all cut the same shape, so a tongue of
// flame reaches exactly as far as it burns.
export type Footprint = Point & { r: number; spell: Spell; turn?: number; raft?: Raft }
export type Family = 'force' | 'water' | 'fire' | 'spark' | 'growth' | 'heal' | 'frost'

// Number of waves around the edge, their height, the cut (0 is smooth, 1
// rounds the crests and -1 sharpens them) and how quickly they roll as the
// shape travels over the court. Integer counts close the outline.
type Wave = readonly [count: number, height: number, cut: -1 | 0 | 1, east: number, south: number]
export const SHAPES: Record<Family, readonly Wave[]> = {
  force: [
    [2, 0.09, 0, 0.7, -0.4],
    [3, 0.08, 0, -0.5, 0.8],
    [5, 0.04, 0, 1.1, 0.6],
  ],
  water: [
    [2, 0.09, 0, 0.5, 0.7],
    [3, 0.1, 0, -0.8, 0.4],
    [5, 0.06, 0, 0.9, -1],
    [7, 0.06, 1, -0.6, 1.2],
  ],
  fire: [
    [2, 0.06, 0, -0.6, 0.5],
    [3, 0.07, 0, 0.7, 0.8],
    [7, 0.12, -1, 1.1, -0.7],
    [11, 0.08, -1, -0.9, 1.3],
  ],
  spark: [
    [2, 0.06, 0, 0.8, 0.4],
    [5, 0.16, -1, -0.7, 0.9],
    [8, 0.1, -1, 1.2, 0.6],
  ],
  growth: [
    [2, 0.06, 0, 0.6, -0.6],
    [5, 0.14, 1, -0.8, -0.5],
    [8, 0.08, 1, 0.7, 1.1],
  ],
  heal: [
    [2, 0.04, 0, 0.5, 0.6],
    [5, 0.19, 1, 0.6, -0.8],
  ],
  frost: [
    [2, 0.04, 0, -0.5, 0.6],
    [6, 0.17, -1, 0.7, 0.5],
    [12, 0.07, -1, -1.2, 0.8],
  ],
}
// Splashes carry a little of the caster's aim.
export const THROW = [0.07, 0.06] as const
export const REACH = { min: 0.62, max: 1.42 }
// Centers a folded cosine so a cut edge keeps the area of the plain circle.
export const FOLD = 4 / Math.PI

export const steams = (spell: Spell) => /^x+b+$/.test(spell)

function computeFamily(spell: Spell): Family {
  const { field, school, summon } = RECIPES[spell]
  if (field === 'heal') return 'heal'
  if (spell === 'xxby') return 'water'
  // Fire and water together land as steam, whatever carried them there.
  if (steams(spell)) return 'force'
  // Scorching vortexes and bolts retain their fire on contact.
  if (field === 'burn' || (summon && spell.includes('b'))) return 'fire'
  switch (school) {
    case 'flame':
    case 'meteor':
      return 'fire'
    case 'vine':
      return 'growth'
    case 'frost':
      return 'frost'
    case 'tide':
      return 'water'
    case 'bolt':
      return 'spark'
  }
  return 'force'
}

const FAMILIES = {} as Record<Spell, Family>
const SPELL_SHAPES = {} as Record<Spell, readonly Wave[]>
for (const spell of Object.keys(RECIPES) as Spell[]) {
  const fam = computeFamily(spell)
  FAMILIES[spell] = fam
  SPELL_SHAPES[spell] = SHAPES[fam]
}

export function family(spell: Spell): Family {
  return FAMILIES[spell]
}

// Angles match Math.atan2(x, z), like an actor's heading.
export function outline(f: Footprint, angle: number) {
  // A shape that rides on a page keeps the edge it landed with.
  const x = f.x - (f.raft ? f.raft.x : 0),
    z = f.z - (f.raft ? f.raft.z : 0)
  const a = angle - (f.turn ?? 0)
  let r = 1 + THROW[0] * Math.cos(a) + THROW[1] * Math.cos(2 * a)
  const waves = SPELL_SHAPES[f.spell]
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i]
    const t = w[0] * angle + w[3] * x + w[4] * z
    const cut = w[2]
    r += w[1] * (cut ? cut * (2 * Math.abs(Math.cos(t * 0.5)) - FOLD) : Math.cos(t))
  }
  return r > REACH.max ? REACH.max : r < REACH.min ? REACH.min : r
}

export const reach = (f: Footprint, p: Point) => f.r * outline(f, Math.atan2(p.x - f.x, p.z - f.z))

export function covers(f: Footprint, p: Point, margin = 0) {
  const dx = p.x - f.x,
    dz = p.z - f.z
  const d2 = dx * dx + dz * dz
  const maxR = f.r * REACH.max + margin
  if (maxR < 0 || d2 > maxR * maxR) return false
  const { raft } = f
  if (raft?.sx !== undefined && pageAt({ x: raft.sx, z: raft.sz! }, p.x - raft.x, p.z - raft.z) !== raft.page)
    return false
  const minR = f.r * REACH.min + margin
  if (minR >= 0 && d2 <= minR * minR) return true
  return Math.sqrt(d2) - margin <= f.r * outline(f, Math.atan2(dx, dz))
}
