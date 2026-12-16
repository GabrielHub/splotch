import { RECIPES, ELEMENTS, recipe, type Actor, type Game, type GameEvent } from './model'
import { ball, keyOf } from './menu'
import { icon } from './icons'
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
export class Hud {
  private marks = new Map<string, HTMLElement>()
  private actions = new Set<string>()
  private moving = false
  private pad?: boolean
  private touch = false
  private goal = ''
  private lastMix = ''
  private started = -1
  private hit = 0
  begin() {
    this.marks.clear()
    this.actions.clear()
    this.moving = false
    this.pad = undefined
    this.goal = this.lastMix = ''
    this.started = -1
    this.hit = 0
    view.innerHTML = `<div class="damage"></div><div id="labels"></div>
    <div id="status"><div id="phase"></div><div id="count"></div></div><div id="boss" hidden><b id="bossName"></b><i id="bossHp"></i></div>
    <div id="vitals"><strong id="hp"></strong><div class="life"><i id="hpbar"></i></div><div class="dash"><i id="dashbar"></i></div></div>
    <div id="load"><div id="palette"></div><div id="mix"></div><div id="charge"><i id="power"></i></div></div>
    <div id="help"></div><div id="training"></div>
    <button id="stop" aria-label="Pause">${icon('pause')}</button>${touchMarkup}`
  }
  events(events: GameEvent[], self: string) {
    for (const e of events) {
      if (e.target === self && e.kind === 'hit') this.hit = 0.47
      if (e.owner !== self) continue
      if (e.kind === 'cast') {
        if (e.spell === 'xb') this.actions.add('steam')
        if (e.heavy && (e.charge ?? 0) >= 0.72) this.actions.add('charge')
        if (!e.heavy) this.actions.add('light')
      }
      this.actions.add(e.kind)
    }
  }
  private tutorial(a: Actor, pad: boolean, g: Game) {
    if (Math.hypot(a.vx, a.vz) > 1) this.moving = true
    const light = this.touch ? 'Light' : pad ? 'LT' : 'left click'
    const heavy = this.touch ? 'Heavy' : pad ? 'RT' : 'right click'
    const goals = [
      [this.moving, this.touch ? 'Drag the left stick' : pad ? 'Move with the left stick' : 'Move with WASD'],
      [
        this.actions.has('steam'),
        recipe(a.queue) === 'xb'
          ? (a.attack ? 'Release ' + (a.attack === 'heavy' ? heavy : light) : 'Tap ' + light) +
            ' to cast Steam'
          : this.touch
            ? 'Tap Water + Fire'
            : 'Mix Water (' + keyOf('x', pad) + ') + Fire (' + keyOf('b', pad) + ')',
      ],
      [
        this.actions.has('light'),
        this.touch ? 'Tap Light for a quick shot' : 'Tap ' + light + ' for a light attack',
      ],
      [
        this.actions.has('charge'),
        a.charge >= 0.72 && a.attack === 'heavy'
          ? 'Release to fire'
          : this.touch
            ? 'Hold Heavy and drag to aim'
            : 'Hold ' + heavy + ' to charge a heavy attack',
      ],
      [this.actions.has('dash'), this.touch ? 'Tap Dash' : 'Dash with ' + (pad ? 'RB' : 'Space')],
      [this.actions.has('break'), 'Shatter part of the arena'],
    ] as const
    const i = goals.findIndex(([done]) => !done)
    if (i < 0 && this.started === -1) this.started = g.time
    const text = i >= 0 ? goals[i][1] : g.time - this.started < 3 ? 'Training complete' : 'Free play'
    if (this.goal !== text) {
      this.goal = text
      get('training').innerHTML = (i >= 0 ? '<b>' + (i + 1) + ' / ' + goals.length + '</b>' : '') + text
    }
  }
  update(g: Game, id: string, pad: boolean, world: World, dt: number) {
    const me = g.actors.find((a) => a.id === id)
    if (!me) return
    this.hit = Math.max(0, this.hit - dt)
    view.style.setProperty('--hurt', String(this.hit))
    const touch = !pad && touchActive()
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
        : '<b>LMB</b> Light &nbsp; <b>RMB</b> Heavy <br><b>Space</b> Dash &nbsp; <b>Shift</b> Clear'
      this.lastMix = '-'
    }
    if (g.mode === 'training') this.tutorial(me, pad, g)
    const team = g.actors.filter((a) => a.kind === 'player')
    const alive = g.actors.filter((a) => a.hp > 0 && a.kind !== 'player')
    const timer = Math.max(0, Math.ceil(g.timer))
    const time = Math.floor(timer / 60) + ':' + String(timer % 60).padStart(2, '0')
    const pvp = g.mode === 'pvp'
    const boss = alive.find((a) => a.kind === 'boss')
    get('status').hidden = g.mode === 'training'
    write('phase', pvp ? time + '  ·  First to 5' : 'Wave ' + String(g.wave).padStart(2, '0'))
    write(
      'count',
      pvp
        ? team.map((a) => (a.id === id ? 'You' : a.name) + ' ' + a.kills).join('  /  ')
        : g.phase === 'break'
          ? 'Next wave in ' + timer
          : alive.length + g.remaining + ' left',
    )
    get('boss').hidden = !boss
    if (boss) {
      write('bossName', boss.name)
      bar('bossHp', boss.hp / boss.maxHp)
    }
    write(
      'hp',
      me.hp > 0 ? Math.ceil(me.hp) + ' HP' : g.mode === 'pvp' ? 'Back in ' + Math.ceil(me.respawn) : 'Down',
    )
    bar('hpbar', me.hp / me.maxHp)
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
      write('mix', key ? spell.name : '')
      get('load').style.setProperty('--pigment', spell.color)
    }
    get('charge').style.opacity = me.attack ? '1' : '0'
    bar('power', me.charge)
    for (const node of this.marks.values()) node.hidden = true
    for (const actor of g.actors) {
      if (actor.hp <= 0) continue
      const mine = actor.id === id
      const anchor = world.tag(actor)
      const off = anchor.x < 20 || anchor.x > innerWidth - 20 || anchor.y < 18 || anchor.y > innerHeight - 24
      let node = this.marks.get(actor.id)
      if (!node) {
        node = document.createElement('div')
        node.innerHTML = '<span></span><i></i>'
        node.className = 'tag' + (mine ? ' self' : actor.kind === 'player' && !pvp ? ' friend' : '')
        get('labels').append(node)
        this.marks.set(actor.id, node)
      }
      node.hidden = false
      node.classList.toggle('off', off)
      const nx = Math.max(17, Math.min(innerWidth - 17, anchor.x)),
        ny = Math.max(18, Math.min(innerHeight - 24, anchor.y))
      node.style.transform = 'translate(-50%,-100%) translate(' + nx + 'px,' + ny + 'px)'
      node.firstElementChild!.textContent = off ? '' : mine ? '' : actor.kind === 'player' ? actor.name : ''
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
