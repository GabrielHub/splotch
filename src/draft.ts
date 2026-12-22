// The card draft on screen, and the cards the run already holds. Everything
// here is drawn from replicated state. The match counts the votes.
import './draft.css'
import { guestMix, label } from './bindings'
import { cardColor, cardGlyph } from './cardArt'
import { tags, type Couch } from './couch'
import { ball, keyOf } from './menu'
import type { Game } from './model'
import { calm, play, splat, stamp } from './motion'
import { CARDS, DRAFT, VOTE_KEYS, tied, type CardId } from './systems/cards'

const get = (id: string) => document.getElementById(id)!

// The button behind a card on every device in play. Keys go in plain ink, so
// none of them reads as an element. A pad's button keeps the color it has there.
const plain = (text: string) => `<b class="ball plain">${text}</b>`
function keysFor(side: number, pad: boolean, touch: boolean, couch?: Couch) {
  const k = VOTE_KEYS[side]
  if (touch) return ''
  if (!couch) return pad ? ball(k, true) : plain(keyOf(k, false))
  const devices = couch.seats.map((s) => s.device)
  return (
    (devices.includes('keys') ? plain(keyOf(k, false)) : '') +
    (devices.includes('arrows') ? plain(label(guestMix[k])) : '') +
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
  private offer: CardId[] = []
  begin() {
    this.shown = this.tally = this.held = ''
    this.offer = []
  }
  // The team's card is held up, then flies into the row of cards in play. The
  // other one falls off the table.
  private settle(el: HTMLElement, won: number) {
    const cards = [...el.querySelectorAll<HTMLElement>('.offer button')]
    const chip = get('deck').lastElementChild
    const card = cards[won]
    if (!card || !chip) return false
    el.classList.add('settled')
    const from = card.getBoundingClientRect()
    const to = chip.getBoundingClientRect()
    const x = to.x + to.width / 2 - from.x - from.width / 2
    const y = to.y + to.height / 2 - from.y - from.height / 2
    splat(from.x + from.width / 2, from.y + from.height * 0.3, 'var(--yellow)', 34)
    play(
      cards[1 - won],
      [
        { translate: '0 0', rotate: '0deg' },
        { translate: '0 105vh', rotate: '22deg' },
      ],
      {
        duration: 300,
        easing: 'ease-in',
        fill: 'forwards',
      },
    )
    play(
      chip,
      [{ scale: '0' }, { scale: '0', offset: 0.88 }, { scale: '1.7', offset: 0.89 }, { scale: '1' }],
      {
        duration: 780,
      },
    )
    const flight = play(
      card,
      [
        { translate: '0 0', scale: '1', rotate: '0deg' },
        { translate: '0 -2vh', scale: '1.14', rotate: '-2deg', offset: 0.16 },
        {
          translate: '0 -1.5vh',
          scale: '1.1',
          rotate: '-1deg',
          offset: 0.58,
          easing: 'cubic-bezier(0.6, 0, 0.8, 0.5)',
        },
        { translate: `${x}px ${y}px`, scale: String(to.width / from.width), rotate: '-14deg' },
      ],
      { duration: 690, fill: 'forwards' },
    )
    flight!.onfinish = () => {
      // Another draft may already be on the table.
      if (this.shown) return
      el.hidden = true
      el.innerHTML = ''
    }
    return true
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
      const won = draft ? -1 : this.offer.indexOf(g.cards.at(-1)!)
      this.offer = draft ? [...draft.offer] : []
      if (won >= 0 && !calm.matches && this.settle(el, won)) return
      el.classList.remove('settled')
      el.hidden = !draft
      el.innerHTML = draft
        ? `<h2>${touch ? 'Tap a card' : 'Pick a card'}</h2><div class="clock"><i></i></div><div class="offer">${draft.offer.map((id, side) => card(id, side, keys[side])).join('')}</div>`
        : ''
    }
    if (!draft) return
    const clock = el.querySelector<HTMLElement>('.clock')!
    clock.classList.toggle('last', g.timer < 3)
    clock.querySelector('i')!.style.transform = `scaleX(${g.timer / DRAFT.seconds})`
    const team = g.actors.filter((a) => a.kind === 'player')
    const tally = team.map((a) => a.id + draft.votes[a.id]).join()
    if (this.tally === tally) return
    this.tally = tally
    const title = el.querySelector('h2')!
    const split = team.every((a) => a.bot || draft.votes[a.id] !== undefined) && tied(draft.votes, team)
    const ask = split ? 'A tie! Luck decides' : touch ? 'Tap a card' : 'Pick a card'
    if (title.textContent !== ask) {
      title.textContent = ask
      if (split) stamp(title, 1.3)
    }
    el.querySelectorAll<HTMLElement>('.offer button').forEach((node, side) => {
      const backers = team.filter((a) => draft.votes[a.id] === side)
      const mine = !couch && backers.some((a) => a.id === self)
      if (mine && !node.classList.contains('mine')) stamp(node.querySelector('.art'), 1.12)
      node.classList.toggle('mine', mine)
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
