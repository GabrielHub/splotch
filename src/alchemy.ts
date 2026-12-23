import { ecs } from './ecs/world.ts'
import { affinity, type EnemyKind } from './enemies.ts'
import {
  ELEMENTS,
  RECIPES,
  pool,
  type Combatant,
  type Field,
  type Game,
  type Paint,
  type Point,
  type Reagent as Element,
  type Spell,
} from './model.ts'
import { distance, obstacle } from './collision.ts'
import { covers, family, reach, steams, type Family } from './footprint.ts'
import { matchup } from './systems/rules.ts'
import { settle } from './systems/climate.ts'
import { mods } from './systems/cards.ts'

export type Reaction = 'xb' | 'xy' | 'xa' | 'ba' | 'by' | 'ya'

// Use the element delivered on impact. A mixed healing spell is safe to
// shoot through a fire, and already-boiled water cannot be boiled again.
const reagents: Partial<Record<Family, Element>> = {
  water: 'water',
  frost: 'water',
  fire: 'fire',
  spark: 'spark',
  growth: 'growth',
}
const REAGENTS = {} as Record<Spell, Element | undefined>
for (const spell of Object.keys(RECIPES) as Spell[]) REAGENTS[spell] = reagents[family(spell)]
export const reagent = (spell: Spell) => REAGENTS[spell]

export function mix(a?: Element, b?: Element): Reaction | undefined {
  if (!a || !b || a === b) return
  if (a === 'water' || b === 'water') {
    if (a === 'fire' || b === 'fire') return 'xb'
    if (a === 'spark' || b === 'spark') return 'xy'
    return 'xa'
  }
  if (a === 'spark' || b === 'spark') return a === 'fire' || b === 'fire' ? 'by' : 'ya'
  return 'ba'
}

export const INGREDIENTS: Record<Reaction, readonly [Element, Element]> = {
  xb: ['water', 'fire'],
  xy: ['water', 'spark'],
  xa: ['water', 'growth'],
  ba: ['fire', 'growth'],
  by: ['fire', 'spark'],
  ya: ['spark', 'growth'],
}
// How a Horde monster of this kind takes a spell, or the reaction it set off.
export function versus(kind: EnemyKind, spell: Spell, reaction?: Reaction) {
  const own = affinity(kind)
  if (!own) return
  if (!reaction) return matchup(own, REAGENTS[spell])
  const pair = INGREDIENTS[reaction]
  return matchup(own, pair[0], pair[1])
}

// A Horde monster reacts to a fresh mark of another element. Every other
// target reacts to the status it still carries.
export const markMix = (spell: Spell, target: Combatant) => mix(REAGENTS[spell], target.mark)

export function statusMix(spell: Spell, target: Combatant) {
  const element = reagent(spell)
  return (
    (target.slow > 0 && mix(element, 'water')) ||
    (target.burn > 0 && mix(element, 'fire')) ||
    (target.root > 0 && mix(element, 'growth')) ||
    undefined
  )
}

// Water and growth prime the two-step drills. Their live window also
// drives the tutorial's countdown, including its slow-motion first try.
export const FIELD_SECONDS = 5.5

function lifetime(kind: Field['kind'], spell: Spell) {
  switch (kind) {
    case 'steam':
      return 0.95
    case 'storm':
      return 1.4
    case 'heal':
      return 3.2
    case 'fire':
      return pool(spell) === 'burn' ? 5.25 : 4
    default:
      return FIELD_SECONDS
  }
}

// Low embers still react at full radius. Their light and contact damage
// die down together, leaving the last coals at about 2 HP/s.
export function fireHeat(remaining: number) {
  return 0.25 + 0.75 * Math.min(1, Math.max(0, remaining / 2.25))
}

// Paint is a permanent, append-only record shared with remote players.
// Active surfaces can be consumed without invalidating a paint delta.
function fieldKind(spell: Spell): Field['kind'] | undefined {
  if (pool(spell) === 'heal') return 'heal'
  if (steams(spell)) return 'steam'
  if (spell === 'xy') return 'storm'
  const element = reagent(spell)
  if (element !== 'spark') return element
}
// Everburning: long enough to outlast any run, and as many as a court can hold
// without turning into one sheet of fire.
const EVERBURN = { seconds: 3600, limit: 12 }
// Live Wire: how long the floor stays electrified after a Spark.
const LIVE = 4
export function electrify(game: Game, stain: Paint) {
  placeField(game, { ...stain, spell: 'xy', color: RECIPES.xy.color }, false, LIVE)
}
export function placeField(game: Game, stain: Paint, spent = false, seconds?: number) {
  const { spell } = stain
  const kind = fieldKind(spell)
  if (!kind) return
  // A fan can leave multiple fires on the same spot. Boiling there douses
  // every flame inside the burst, so the mist is safe to run through.
  const world = ecs(game)
  if (kind === 'steam') {
    for (const f of world.fields)
      if ((f.kind === 'water' || f.kind === 'fire') && covers(stain, f)) world.destroy(f)
    world.flush()
  }
  // One pool to a spot. A fresh one takes over whatever the same side already
  // left under it, so a long fight never piles fire on fire.
  const hostile = stain.owner.startsWith('mob-')
  for (const f of world.fields)
    if (f.kind === kind && f.owner.startsWith('mob-') === hostile && covers(stain, f)) world.destroy(f)
  world.flush()
  const duration = seconds ?? lifetime(kind, spell)
  if (world.fields.length >= 48) world.remove([world.fields[0]])
  const field: Field = { ...stain, kind, life: duration, duration }
  if (spent) field.spent = true
  settle(game, field)
  if (kind === 'fire' && !hostile && mods(game).everburn) {
    field.life = field.duration = EVERBURN.seconds
    const lit = world.fields.filter((f) => f.kind === 'fire' && !f.owner.startsWith('mob-'))
    if (lit.length >= EVERBURN.limit) world.remove([lit[0]])
  }
  world.spawnField(field)
}

// What each element would set off right now, on the foe being aimed at or the
// ground beneath it. The palette shows these before anything is cast.
export function openings(game: Game, target: Combatant | undefined, ground: Point | undefined) {
  const found: Partial<Record<Element, Reaction>> = {}
  for (const rune of ELEMENTS) {
    const reaction =
      (target &&
        (game.mode === 'horde' && target.kind !== 'player' && target.kind !== 'roach'
          ? markMix(rune, target)
          : statusMix(rune, target))) ||
      (ground && surfaceMix(game, ground, rune)?.reaction)
    if (reaction) found[REAGENTS[rune]!] = reaction
  }
  return found
}

export function surfaceMix(game: Game, point: Point, spell: Spell) {
  const element = REAGENTS[spell]
  if (!element) return
  const fields = game.fields
  for (let i = fields.length - 1; i >= 0; i--) {
    const field = fields[i]
    if (field.spent || game.time - field.time >= field.duration) continue
    const reaction = mix(element, REAGENTS[field.spell])
    if (reaction && covers(field, point)) return { reaction, field }
  }
}

// Water conducts across touching pools. Stop at intact cover and limit a
// single surge to four pools even when a whole district has been flooded.
export function connectedWater(game: Game, first: Field) {
  const reached = [first]
  const links: { from: Field; to: Field }[] = []
  for (const from of reached) {
    for (const to of game.fields) {
      if (to.kind !== 'water' || reached.includes(to) || game.time - to.time >= to.duration) continue
      if (distance(from, to) > reach(from, to) + reach(to, from) || obstacle(game, from, to)) continue
      reached.push(to)
      links.push({ from, to })
      if (reached.length === 4) return links
    }
  }
  return links
}
