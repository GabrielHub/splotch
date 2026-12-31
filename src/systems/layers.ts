import { contact, radius } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { enraged, isBoss } from '../enemies.ts'
import type { Block, Game } from '../model.ts'
import { layout } from '../terrain.ts'
import type { Layer } from './courts.ts'
import { fallTime, waveInFloor } from './tower.ts'

// Named sets of cover that stand for part of a floor. See `Layer` in courts.ts. A
// court is laid with every set on it, so all of them have room and everyone builds
// the same one. A set that isn't wanted is only put away.
function wanted(game: Game, { waves: [first, last], act }: Layer) {
  // Rivals fight on the court as it is on the first wave.
  const wave = waveInFloor(game.wave)
  if (wave < first || wave > last) return false
  if (!act) return true
  const boss = ecs(game).monsters.find((a) => isBoss(a.kind) && a.hp > 0)
  // Once the boss goes down, neither half of its fight is left.
  if (!boss && fallTime(game) !== undefined) return false
  // Once it is in its second half it stays there, even if it heals.
  return act === (boss && enraged(boss) ? 2 : 1)
}

// One past broken says that a piece was put away and not knocked down, and that
// already reaches every client. So a piece somebody broke stays broken.
const away = (b: Block) => b.hp + 1
// Keep clear of whoever is standing there. It waits for them to move.
const ROOM = 0.8
export function layers(game: Game) {
  const { layered } = layout(game)
  for (const { layer, blocks } of layered) {
    const up = wanted(game, layer)
    for (const b of blocks) {
      const gone = game.damage[b.id] === away(b)
      if (up !== gone) continue
      if (!up) game.damage[b.id] = away(b)
      else if (!ecs(game).bodies.some((a) => a.hp > 0 && contact(a, radius(a) + ROOM, b)))
        game.damage[b.id] = 0
    }
  }
}
