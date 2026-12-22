// The card draft on screen, and the cards the run already holds. Everything
// here is drawn from replicated state. The match counts the votes.
import './draft.css'
import { guestMix, label } from './bindings'
import { cardColor, cardGlyph } from './cardArt'
import { tags, type Couch } from './couch'
import { ball } from './menu'
import { RECIPES, type Game } from './model'
import { CARDS, DRAFT, VOTE_KEYS, type CardId } from './systems/cards'

const get = (id: string) => document.getElementById(id)!

// The button behind a card on every device in play.
function keysFor(side: number, pad: boolean, touch: boolean, couch?: Couch) {
  const k = VOTE_KEYS[side]
  if (touch) return ''
  if (!couch) return ball(k, pad)
  const devices = couch.seats.map((s) => s.device)
  const guest = `<b class="ball" style="--color:${RECIPES[k].color}">${label(guestMix[k])}</b>`
  return (
    (devices.includes('keys') ? ball(k, false) : '') +
    (devices.includes('arrows') ? guest : '') +
    (devices.some((d) => d.startsWith('pad')) ? ball(k, true) : '')
  )
}

function card(id: CardId, side: number, keys: string) {
  const { name, boon, cost } = CARDS[id]
  return `<button data-k="${VOTE_KEYS[side]}" style="--ink:${cardColor(id)}">
    <span class="art">${cardGlyph(id)}</span>
    <strong>${name}</strong><span class="boon">${boon}</span><span class="cost">${cost}</span>
    <span class="keys">${keys}</span><span class="votes"></span></button>`
}

export class DraftHud {
  private shown = ''
  private tally = ''
  private held = ''
  begin() {
    this.shown = this.tally = this.held = ''
  }
  update(g: Game, self: string, pad: boolean, touch: boolean, couch?: Couch) {
    const held = g.cards.join()
    if (this.held !== held) {
      this.held = held
      const deck = get('deck')
      deck.hidden = !held
      deck.innerHTML = g.cards
        .map(
          (id) =>
            `<b style="--ink:${cardColor(id)}" role="img" aria-label="${CARDS[id].name}">${cardGlyph(id)}</b>`,
        )
        .join('')
    }
    const el = get('draft')
    const { draft } = g
    const keys = draft ? VOTE_KEYS.map((_, side) => keysFor(side, pad, touch, couch)) : []
    const shown = draft ? draft.offer.join() + keys.join() : ''
    if (this.shown !== shown) {
      this.shown = shown
      this.tally = ''
      el.hidden = !draft
      el.innerHTML = draft
        ? `<h2>${touch ? 'Tap a card' : 'Pick a card'}</h2><div class="clock"><i></i></div><div class="offer">${draft.offer.map((id, side) => card(id, side, keys[side])).join('')}</div>`
        : ''
    }
    if (!draft) return
    el.querySelector<HTMLElement>('.clock i')!.style.transform = `scaleX(${g.timer / DRAFT.seconds})`
    const team = g.actors.filter((a) => a.kind === 'player')
    const tally = team.map((a) => a.id + draft.votes[a.id]).join()
    if (this.tally === tally) return
    this.tally = tally
    el.querySelectorAll<HTMLElement>('.offer button').forEach((node, side) => {
      const backers = team.filter((a) => draft.votes[a.id] === side)
      node.classList.toggle('mine', !couch && backers.some((a) => a.id === self))
      node.classList.toggle('backed', backers.length > 0)
      // Names came from other players, so they are set as text.
      node.querySelector('.votes')!.replaceChildren(
        ...(team.length > 1 ? backers : []).map((a) => {
          const chip = document.createElement('b')
          chip.textContent = a.id === self && !couch ? 'You' : a.name
          if (couch) chip.style.background = tags[Number(a.id.slice(1)) - 1] ?? ''
          return chip
        }),
      )
    })
  }
}

// The run's cards by name, for the pause and results screens.
export const deckList = (g: Game) =>
  g.cards.length
    ? `<p class="deck-list">${g.cards.map((id) => `<b style="--ink:${cardColor(id)}">${cardGlyph(id)}${CARDS[id].name}</b>`).join('')}</p>`
    : ''
