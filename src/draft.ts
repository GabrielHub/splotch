// The cards a run holds, as chips by the health bar and by name on the pause and
// results screens. Choosing one happens in the scene. See rewards.ts.
import './draft.css'
import { cardColor, cardGlyph } from './cardArt'
import type { Game } from './model'
import { calm, play } from './motion'
import { CARDS } from './systems/cards'

export class DeckHud {
  private held = ''
  begin() {
    this.held = ''
  }
  update(g: Game) {
    const held = g.cards.join()
    if (this.held === held) return
    const grew = held.length > this.held.length && held.startsWith(this.held)
    this.held = held
    const deck = document.getElementById('deck')!
    deck.hidden = !held
    deck.innerHTML = g.cards
      .map(
        (id) =>
          `<b style="--ink:${cardColor(id)}" role="img" aria-label="${CARDS[id].name}">${cardGlyph(id)}</b>`,
      )
      .join('')
    // It lands as the coin leaves its chest.
    if (grew && !calm.matches && g.phase === 'draft')
      play(
        deck.lastElementChild,
        [{ scale: '0' }, { scale: '0', offset: 0.88 }, { scale: '1.7', offset: 0.89 }, { scale: '1' }],
        { duration: 2300 },
      )
  }
}

// The run's cards by name, for the pause and results screens.
export const deckList = (g: Game) =>
  g.cards.length
    ? `<p class="deck-list">${g.cards.map((id) => `<b style="--ink:${cardColor(id)}">${cardGlyph(id)}${CARDS[id].name}</b>`).join('')}</p>`
    : ''
