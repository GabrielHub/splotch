import { label, guestMix } from './bindings'
import { FIELD_SECONDS } from './alchemy'
import { tags, type Couch } from './couch'
import {
  MAX_MIX,
  form,
  type Element as Hue,
  RECIPES,
  ELEMENTS,
  recipe,
  type Game,
  type GameEvent,
} from './model'
import { ball, keyOf } from './menu'
import { icon } from './icons'
import { available } from './tutorial'
import { lessonMarkup } from './lessonHud'
import './tutorial.css'
import { touchActive, touchMarkup, touchPalette } from './touch'
import type { World } from './world'

const view = document.querySelector<HTMLElement>('#hud')!
const get = (id: string) => document.getElementById(id)!
function bar(id: string, size: number) {
  get(id).style.transform = 'scaleX(' + size + ')'
}
function write(id: string, value: string) {
  const el = get(id)
  if (el.textContent !== value) el.textContent = value
}
function slots(id: string, queue: Hue[], pad: boolean, arrows = false) {
  const el = get(id)
  const sig = (arrows ? 'g' : pad ? 'p' : touchActive() ? 't' : 'k') + queue.join('')
  if (el.dataset.sig === sig) return
  el.dataset.sig = sig
  el.innerHTML = Array.from({ length: MAX_MIX }, (_, i) => {
    const k = queue[i]
    return k
      ? '<b style="--color:' +
          RECIPES[k].color +
          '">' +
          (arrows ? label(guestMix[k]) : !pad && touchActive() ? ball(k, false) : keyOf(k, pad)) +
          '</b>'
      : '<b></b>'
  }).join('')
}
export class Hud {
  private marks = new Map<string, HTMLElement>()
  private pad?: boolean
  private touch = false
  private goal = ''
  private lastMix = ''
  private hit = 0
  refreshKeys() {
    this.pad = undefined
    view.querySelectorAll<HTMLElement>('[data-sig]').forEach((el) => delete el.dataset.sig)
  }
  begin() {
    this.marks.clear()
    this.pad = undefined
    this.goal = this.lastMix = ''
    this.hit = 0
    view.innerHTML = `<div class="damage"></div><div id="labels"></div>
    <div id="status"><div id="phase"></div><div id="count"></div></div><div id="boss" hidden><b id="bossName"></b><i id="bossHp"></i><div id="swarm"></div></div>
    <div id="vitals"><strong id="hp"></strong><div class="life"><i id="hpbar"></i></div><div class="dash"><i id="dashbar"></i></div></div>
    <div id="party"></div>
    <div id="load"><div id="palette"></div><div id="formula"><div class="slots" id="slots"></div><div class="delivery"><div id="mix"></div><small id="delivery"></small></div></div><div id="charge"><i id="power"></i></div></div>
    <div id="help"></div><div id="training" role="status"></div>
    <button id="stop" aria-label="Pause">${icon('pause')}</button>${touchMarkup}`
  }
  events(events: GameEvent[], self: string) {
    for (const e of events) {
      if (e.kind === 'hit') {
        if (e.target === self) this.hit = 0.47
        if (view.classList.contains('shared') && e.target?.startsWith('p')) {
          const seat = get('hp' + (Number(e.target.slice(1)) - 1))?.closest('.seat')
          seat?.animate([{ background: e.friendly ? '#d5164f' : '#904248' }, { background: '#17141c' }], {
            duration: 350,
          })
        }
      }
    }
  }
  private party(couch: Couch, g: Game) {
    const el = get('party')
    if (!el.childElementCount) {
      el.innerHTML = couch.seats
        .map(
          (_, i) =>
            `<div style="--tag:${tags[i]}" class="seat"><header><b>P${i + 1}</b><span id="hp${i}"></span><em id="spell${i}"></em></header><div class="stamina"><i id="life${i}"></i></div><div class="reload"><i id="dash${i}"></i></div><div class="hand"><div class="slots" id="queue${i}"></div><small id="method${i}"></small></div><div class="force"><i id="force${i}"></i></div></div>`,
        )
        .join('')
    }
    couch.seats.forEach(({ device }, i) => {
      const a = g.actors.find((a) => a.id === 'p' + (i + 1))!
      const mix = RECIPES[recipe(a.queue)]
      write(
        'hp' + i,
        a.hp <= 0 ? (g.mode === 'pvp' ? Math.ceil(a.respawn) + 's' : 'Down') : Math.ceil(a.hp) + ' HP',
      )
      const method = form(recipe(a.queue), a.role, a.attack)
      write('spell' + i, mix.dud ? 'Backfire · clear' : mix.name)
      write('method' + i, a.attack && !mix.dud ? method : '')
      el.children[i].classList.toggle('miscast', !!mix.dud)
      bar('life' + i, Math.max(0, a.hp / a.maxHp))
      bar('dash' + i, 1 - a.dashCd / 1.4)
      bar('force' + i, a.charge)
      get('force' + i).style.background = mix.color
      slots('queue' + i, a.queue, device.startsWith('pad'), device === 'arrows')
    })
  }
  update(g: Game, id: string, pad: boolean, world: World, dt: number, couch?: Couch) {
    const me = g.actors.find((a) => a.id === id)
    if (!me) return
    this.hit = Math.max(0, this.hit - dt)
    view.style.setProperty('--hurt', String(couch ? 0 : this.hit))
    const touch = !couch && !pad && touchActive()
    if (couch) this.party(couch, g)
    view.classList.toggle('shared', !!couch)
    if (this.pad !== pad || this.touch !== touch) {
      this.pad = pad
      this.touch = touch
      view.classList.toggle('touch', touch)
      get('thumbs').hidden = !touch
      get('palette').innerHTML = touch
        ? touchPalette()
        : ELEMENTS.map(
            (k) =>
              '<span data-k="' + k + '">' + ball(k, pad) + '<small>' + RECIPES[k].name + '</small></span>',
          ).join('')
      get('help').innerHTML = pad
        ? '<b>LT</b> Light &nbsp; <b>RT</b> Heavy <br><b>RB</b> Dash &nbsp; <b>LB</b> Clear'
        : '<b>LMB</b> Light &nbsp; <b>RMB</b> Heavy <br><b>' +
          label('dash') +
          '</b> Dash &nbsp; <b>' +
          label('clear') +
          '</b> Clear'
      this.lastMix = '-'
    }
    if (g.tutorial) {
      const markup = lessonMarkup(g, pad, touch)
      if (this.goal !== markup) {
        this.goal = markup
        get('training').innerHTML = markup
      }
      if (g.tutorial.primedUntil)
        bar('linkBar', Math.max(0, (g.tutorial.primedUntil - g.time) / FIELD_SECONDS))
      const unlocked = available(g.tutorial.stage)
      for (const [i, button] of Array.from(get('palette').children).entries())
        button.classList.toggle('locked', i >= unlocked)
    }
    const team = g.actors.filter((a) => a.kind === 'player')
    const alive = g.actors.filter((a) => a.hp > 0 && a.kind !== 'player')
    const timer = Math.max(0, Math.ceil(g.timer))
    const time = Math.floor(timer / 60) + ':' + String(timer % 60).padStart(2, '0')
    const pvp = g.mode === 'pvp'
    const bugs = g.swarm.reduce((n, b) => n + Number(b.hp > 0), 0)
    const boss = alive.find((a) => a.kind === 'boss')
    get('status').hidden = g.mode === 'training'
    write(
      'phase',
      g.practiceBoss
        ? 'Practice'
        : pvp
          ? time + '  ·  First to 5'
          : 'Wave ' + String(g.wave).padStart(2, '0'),
    )
    write(
      'count',
      pvp
        ? team
            .map((a) => (a.id === id && !couch ? 'You' : a.name) + (couch ? ' · ' : ' ') + a.kills)
            .join('  /  ')
        : g.phase === 'break'
          ? 'Next wave in ' + timer
          : alive.length + g.remaining + bugs + ' left',
    )
    get('boss').hidden = !boss && !bugs
    if (boss || bugs) {
      write('bossName', boss?.name ?? 'Clear the swarm')
      get('bossHp').hidden = !boss
      if (boss) bar('bossHp', boss.hp / boss.maxHp)
      const incoming = boss?.brood?.sent === 0
      const tip = me.role === 'warrior' ? 'Heavy spin' : me.role === 'ranger' ? 'Double Fire' : 'Heavy mortar'
      write(
        'swarm',
        incoming ? 'Swarm incoming' : bugs ? bugs + (bugs === 1 ? ' roach' : ' roaches') + '  ·  ' + tip : '',
      )
      get('swarm').classList.toggle('incoming', incoming)
    }
    write(
      'hp',
      me.hp > 0 ? Math.ceil(me.hp) + ' HP' : g.mode === 'pvp' ? 'Back in ' + Math.ceil(me.respawn) : 'Down',
    )
    bar('hpbar', Math.max(0, me.hp / me.maxHp))
    bar('dashbar', 1 - me.dashCd / 1.4)
    if (touch) get('attacks').style.setProperty('--dash-ready', String(1 - me.dashCd / 1.4))
    const key = me.queue.join('')
    const spell = RECIPES[recipe(me.queue)]
    if (key !== this.lastMix) {
      this.lastMix = key
      for (const btn of get('palette').children) {
        const k = (btn as HTMLElement).dataset.k!
        btn.classList.toggle('loaded', key.includes(k))
        btn.classList.toggle('double', key === k + k)
      }
      write('mix', spell.name)
      get('formula').classList.toggle('miscast', !!spell.dud)
      slots('slots', me.queue, pad)
      get('load').style.setProperty('--pigment', spell.color)
    }
    const selected = recipe(me.queue)
    const light = form(selected, me.role, 'light')
    const heavy = form(selected, me.role, 'heavy')
    write(
      'delivery',
      spell.dud
        ? touch
          ? 'Tap Clear'
          : (pad ? 'LB' : label('clear')) + ' · Clear'
        : me.attack
          ? form(selected, me.role, me.attack)
          : light === heavy
            ? light
            : light + ' / ' + heavy,
    )
    get('charge').style.opacity = me.attack ? '1' : '0'
    bar('power', me.charge)
    for (const node of this.marks.values()) node.hidden = true
    for (const actor of g.actors) {
      if (actor.hp <= 0) continue
      const mine = !couch && actor.id === id
      const local = couch && actor.kind === 'player'
      const anchor = world.tag(actor)
      const off = anchor.x < 20 || anchor.x > innerWidth - 20 || anchor.y < 18 || anchor.y > innerHeight - 24
      let node = this.marks.get(actor.id)
      if (!node) {
        node = document.createElement('div')
        node.innerHTML = '<span></span><i></i>'
        node.className = 'tag' + (mine ? ' self' : actor.kind === 'player' && !pvp ? ' friend' : '')
        if (local) {
          node.className = 'tag local'
          node.style.setProperty('--tag', tags[Number(actor.id.slice(1)) - 1])
        }
        get('labels').append(node)
        this.marks.set(actor.id, node)
      }
      node.hidden = false
      node.classList.toggle('off', off)
      const edge = Math.max(17, innerHeight * 0.016)
      const nx = Math.max(edge, Math.min(innerWidth - edge, anchor.x)),
        ny = Math.max(edge, Math.min(innerHeight - edge * 1.4, anchor.y))
      node.style.transform = 'translate(-50%,-100%) translate(' + nx + 'px,' + ny + 'px)'
      node.firstElementChild!.textContent = off
        ? ''
        : mine
          ? ''
          : actor.kind === 'player' || g.tutorial
            ? actor.name
            : ''
      ;(node.lastElementChild as HTMLElement).style.transform = off
        ? 'rotate(' + Math.atan2(anchor.y - ny, anchor.x - nx) + 'rad)'
        : 'scaleX(' + actor.hp / actor.maxHp + ')'
    }
    for (const [key, node] of this.marks)
      if (node.hidden) {
        node.remove()
        this.marks.delete(key)
      }
  }
}
