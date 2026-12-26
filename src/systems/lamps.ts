import { emit } from '../combat.ts'
import { distance } from '../collision.ts'
import type { Block, Game, Point, Spell } from '../model.ts'
import { layout } from '../terrain.ts'
import { ecs } from '../ecs/world.ts'
import { SMOTHER } from './bosses/lampblack.ts'
import { LAMP } from './courts.ts'
import { isBossWave } from './tower.ts'

// The oil lamps of the Lamp House. A lamp is a block that never breaks. Its
// entry in the damage map counts the oil it has left, so 0 is a dark lamp and
// who joins late sees the same light. Fire and Spark light one, Water puts it
// out. They burn down by themselves.
// Seconds for one step of oil.
const BEAT = 4

export const fuel = (game: Game, b: Block) => game.damage[b.id] ?? 0
export const lit = (game: Game, b: Block) => fuel(game, b) > 0
export const glowing = (game: Game) => layout(game).lamps.reduce((n, b) => n + Number(lit(game, b)), 0)

export type Touch = 'light' | 'douse' | undefined
export const touch = (spell: Spell): Touch =>
  spell === 'ink' ? undefined : spell.includes('x') ? 'douse' : /[by]/.test(spell) ? 'light' : undefined

export function kindle(game: Game, b: Block, owner: string, spell: Spell = 'b') {
  const dark = !lit(game, b)
  game.damage[b.id] = LAMP.full
  if (dark) emit(game, 'kindle', owner, b, spell, { block: b.id, r: LAMP.r, y: b.h })
}
export function snuff(game: Game, b: Block, owner: string, spell: Spell = 'ink') {
  if (!lit(game, b)) return
  game.damage[b.id] = 0
  emit(game, 'snuff', owner, b, spell, { block: b.id, r: LAMP.r, y: b.h })
}

// Whether light falls on a spot: a lamp, or flames and lightning on the floor.
export function inLight(game: Game, p: Point, margin = 0) {
  for (const b of layout(game).lamps) if (lit(game, b) && distance(b, p) < LAMP.r + margin) return true
  for (const f of game.fields)
    if ((f.kind === 'fire' || f.kind === 'storm') && distance(f, p) < f.r + 1.2 + margin) return true
  return false
}

// A wave opens with at least one lamp burning, so there is a way to read the
// room. The boss finds two, and puts out the rest on its way in.
export function trim(game: Game) {
  const { lamps } = layout(game)
  const least = isBossWave(game.wave) ? 2 : 1
  for (let i = 0, n = glowing(game); i < lamps.length && n < least; i++)
    if (!lit(game, lamps[i])) {
      game.damage[lamps[i].id] = LAMP.full
      n++
    }
}

// Rivals walk in with the whole room lit, and see it go dark lamp by lamp.
export function lightUp(game: Game) {
  layout(game).lamps.forEach((b, i) => {
    game.damage[b.id] = LAMP.full - i
  })
}

// Oil burns down a step at a time. Lamps take turns, so they never all go out
// together, and flames at the foot of one keep it burning.
export function burn(game: Game, before: number) {
  const { lamps } = layout(game)
  if (!lamps.length || game.phase !== 'playing') return
  lamps.forEach((b, i) => {
    const turn = (i * BEAT) / lamps.length
    if (Math.floor((before + turn) / BEAT) === Math.floor((game.time + turn) / BEAT)) return
    const fire = game.fields.find(
      (f) => (f.kind === 'fire' || f.kind === 'storm') && distance(f, b) < f.r + 0.6,
    )
    if (fire) return kindle(game, b, fire.owner, fire.spell)
    const left = fuel(game, b)
    if (left > 1) game.damage[b.id] = left - 1
    // Under the snuffer the last of it holds until the bell comes down.
    // Nobody comes round to light them in Versus, so the last one keeps burning
    // until somebody puts it out.
    else if (
      left &&
      !(game.mode === 'pvp' && glowing(game) === 1) &&
      !ecs(game)
        .gimmick('lampblack')
        .some((a) => a.lampblack.state === SMOTHER && a.lampblack.lamp === i + 1)
    )
      snuff(game, b, '')
  })
}

// Every lamp in the house, once nobody is left to put them out.
export function illuminate(game: Game) {
  for (const b of layout(game).lamps) kindle(game, b, '')
}
