import assert from 'node:assert/strict'
import { broken, type Game } from '../src/model.ts'
import { layout } from '../src/terrain.ts'

// Take the stage's props away, for a fight that is about something else.
export function clearProps(game: Game) {
  for (const b of layout(game).vessels) game.damage[b.id] = b.hp
}
// A new floor carries no damage over. Its props and its sets of cover are
// either whole or absent.
export function onlyProps(game: Game) {
  const { blocks } = layout(game)
  for (const id in game.damage) {
    const b = blocks[+id]
    assert.ok(
      (b.holds || b.blank || b.layer) && (game.damage[id] === 0 || broken(game, b)),
      'damage came along to a new floor',
    )
  }
}
