import type { Couch } from './couch'
import type { Actor, Game, GameEvent } from './model'
import type { World } from './world'
import { reagent } from './alchemy'
import { sigil } from './icons'
import { ball } from './menu'
import { allied } from './crews.ts'
import { stamp } from './motion'
import { seatColor } from './splotch'
import { codeOf, isSplotch, isWhole, matched } from './systems/revive'
import './revive.css'

type Note = {
  node: HTMLElement
  balls: HTMLElement[]
  gather: HTMLElement
  tip: HTMLElement
  sig: string
  lit: number
  whole: boolean
  seen: number
}

// The three colors over a fallen teammate. They fill in as somebody loads them.
export class ReviveHud {
  private notes = new Map<string, Note>()
  private frame = 0
  // The caption goes once somebody here has called a teammate back.
  private learned = false

  begin() {
    this.notes.clear()
  }

  events(events: GameEvent[], local: (id: string) => boolean) {
    for (const e of events) if (e.kind === 'recall' && !e.small && local(e.owner)) this.learned = true
  }

  update(g: Game, me: Actor, world: World, pad: boolean, labels: HTMLElement, couch?: Couch) {
    const frame = ++this.frame
    // Two who fell together would share one label.
    const taken: { x: number; y: number }[] = []
    for (const a of g.actors) {
      if (!isSplotch(g, a) || g.phase === 'over' || !(couch || allied(g, me, a))) continue
      const code = codeOf(g, a)
      // Friends on one couch can hold different things, so they get the elements.
      const mixed =
        couch && couch.seats.some((s) => s.device.startsWith('pad') !== pad || s.device === 'arrows')
      const sig = code.join('') + a.deaths + (mixed ? 'm' : pad ? 'p' : 'k')
      let note = this.notes.get(a.id)
      if (!note || note.sig !== sig) {
        note?.node.remove()
        const node = document.createElement('div')
        node.className = 'rally'
        node.style.setProperty('--crew', seatColor(g, a.id))
        node.innerHTML = `<small></small><strong></strong><div class="code">${code.map((k) => (mixed ? sigil(reagent(k)!) : ball(k, pad))).join('')}</div><s><i></i></s>`
        const name = node.querySelector('strong')!
        name.textContent = a.name
        labels.append(node)
        note = {
          node,
          balls: [...node.querySelector('.code')!.children] as HTMLElement[],
          gather: node.querySelector('s i')!,
          tip: node.querySelector('small')!,
          sig,
          lit: -1,
          whole: false,
          seen: frame,
        }
        this.notes.set(a.id, note)
        stamp(node, 1.6, 260)
      }
      note.seen = frame
      const at = world.spot(a, 1.5)
      const edge = Math.max(74, innerHeight * 0.1)
      let x = Math.max(edge, Math.min(innerWidth - edge, at.x))
      // Its own height, and the wave counter in the top left corner.
      const tall = 6 * Math.max(14, Math.min(26, 0.021 * Math.min(innerWidth, innerHeight))),
        top = tall + (x < innerWidth / 2 ? 52 : 10),
        // Up at the edge it hangs under the splotch instead of over it.
        want = at.y < top ? world.spot(a, 0).y + tall * 1.35 : at.y,
        y = Math.max(top, Math.min(innerHeight - edge * 0.4, want))
      const wide = tall * 1.35
      for (const other of taken)
        if (Math.abs(other.x - x) < wide && Math.abs(other.y - y) < tall)
          x = other.x + (x < other.x || other.x + wide > innerWidth - edge ? -wide : wide)
      taken.push({ x, y })
      note.node.style.transform = `translate(-50%,-100%) translate(${Math.round(x)}px,${Math.round(y)}px)`
      let lit = 0
      for (const mate of couch ? g.actors : [me])
        if (mate.kind === 'player' && mate.hp > 0 && allied(g, mate, a))
          lit = Math.max(lit, matched(code, mate.queue))
      if (note.lit !== lit) {
        for (let i = 0; i < 3; i++) note.balls[i].classList.toggle('lit', i < lit)
        if (lit > note.lit && note.lit >= 0) stamp(note.balls[lit - 1], 1.5, 180)
        note.lit = lit
      }
      note.gather.style.transform = `scaleX(${a.charge.toFixed(3)})`
      const whole = isWhole(a)
      if (note.whole !== whole) {
        note.whole = whole
        note.node.classList.toggle('whole', whole)
        if (whole) stamp(note.node, 1.3, 240)
      }
      const tip = this.learned || a === me ? '' : lit === 3 && whole ? 'Now cast' : 'Load in order'
      if (note.tip.textContent !== tip) note.tip.textContent = tip
    }
    for (const [id, note] of this.notes)
      if (note.seen !== frame) {
        note.node.remove()
        this.notes.delete(id)
      }
  }
}
