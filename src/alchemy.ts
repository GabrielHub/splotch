import {
  RECIPES,
  pool,
  type Actor,
  type Field,
  type Game,
  type Paint,
  type Point,
  type Spell,
} from './model.ts'
import { distance, obstacle } from './collision.ts'

type Element = 'water' | 'fire' | 'spark' | 'growth'
export type Reaction = 'xb' | 'xy' | 'xa' | 'ba' | 'by' | 'ya'

// Use the element delivered on impact. A mixed healing spell is safe to
// shoot through a fire, and already-boiled water cannot be boiled again.
export function reagent(spell: Spell): Element | undefined {
  if (pool(spell) === 'heal') return
  if (pool(spell) === 'burn') return 'fire'
  // Scorching vortexes and bolts retain their fire on contact.
  if (RECIPES[spell].summon && spell.includes('b') && !spell.includes('x')) return 'fire'
  switch (RECIPES[spell].school) {
    case 'flame':
    case 'meteor':
      return 'fire'
    case 'vine':
      return 'growth'
    case 'frost':
    case 'tide':
      return 'water'
    case 'bolt':
      return 'spark'
  }
  if (spell === 'xxx') return 'water'
  if (spell === 'xyy') return 'spark'
}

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

export function statusMix(spell: Spell, target: Actor) {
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
  if (spell === 'xb' || spell === 'xxb' || spell === 'xxxb') return 'steam'
  if (spell === 'xy') return 'storm'
  const element = reagent(spell)
  if (element !== 'spark') return element
}
export function placeField(game: Game, stain: Paint) {
  const { spell } = stain
  const kind = fieldKind(spell)
  if (!kind) return
  // A fan can leave multiple fires on the same spot. Boiling there douses
  // every flame inside the burst, so the mist is safe to run through.
  if (kind === 'steam')
    game.fields = game.fields.filter(
      (f) => (f.kind !== 'water' && f.kind !== 'fire') || distance(f, stain) > stain.r,
    )
  const duration = lifetime(kind, spell)
  game.fields.push({ ...stain, kind, life: duration, duration })
  if (game.fields.length > 48) game.fields.shift()
}

export function surfaceMix(game: Game, point: Point, spell: Spell) {
  const element = reagent(spell)
  if (!element) return
  for (let i = game.fields.length - 1; i >= 0; i--) {
    const field = game.fields[i]
    if (game.time - field.time >= field.duration) continue
    if ((field.x - point.x) ** 2 + (field.z - point.z) ** 2 > field.r ** 2) continue
    const reaction = mix(element, reagent(field.spell))
    if (reaction) return { reaction, field }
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
      if (distance(from, to) > from.r + to.r || obstacle(game, from, to)) continue
      reached.push(to)
      links.push({ from, to })
      if (reached.length === 4) return links
    }
  }
  return links
}
