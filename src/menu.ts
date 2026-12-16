import { touchActive, touchBall } from './touch'
import { SKINS, FACES } from './hero'
import { data, costs, faceCosts, abilities, roles, save } from './profile'
import { icon, type Icon } from './icons'
import { ROOM_KEYS, cleanName, type Lobby } from './protocol'
import type { Nav } from './controls'
import { RECIPES, ELEMENTS, type Element as Hue, type Game, type Spell } from './model'
const ui = document.querySelector<HTMLElement>('#ui')!
const notice = document.querySelector<HTMLElement>('#notice')!
let timeout = 0
export function notify(message: string) {
  clearTimeout(timeout)
  notice.textContent = message
  notice.classList.add('show')
  timeout = window.setTimeout(() => notice.classList.remove('show'), 2400)
}
export type Page =
  | 'home'
  | 'play'
  | 'guide'
  | 'recipes'
  | 'options'
  | 'style'
  | 'rooms'
  | 'keypad'
  | 'lobby'
  | 'joining'
  | 'fight'
  | 'pause'
  | 'results'
export const keyOf = (k: Hue, pad: boolean) => (pad ? k.toUpperCase() : String(ELEMENTS.indexOf(k) + 1))
export const ball = (k: Hue, pad: boolean) =>
  !pad && touchActive()
    ? touchBall(k)
    : `<b class="ball" style="--color:${RECIPES[k].color}">${keyOf(k, pad)}</b>`
const btn = (action: string, word: string, symbol?: Icon, suffix = '') =>
  `<button data-act="${action}" class="row"><span>${symbol ? icon(symbol) : ''}${word}</span>${suffix ? '<em>' + suffix + '</em>' : ''}${icon('right')}</button>`
const square = (action: string, symbol: Icon, label: string) =>
  `<button class="square" data-act="${action}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`
const hex = (color: number) => '#' + color.toString(16).padStart(6, '0')
const iconBar = () =>
  `<aside>${square('sound', data.sound ? 'sound' : 'mute', data.sound ? 'Mute' : 'Unmute')}${square('screen', 'screen', 'Full screen')}</aside>`
const rolePicker = () =>
  `<div class="role">${square('prev', 'left', 'Previous class')}<button data-act="next" title="Change class">${data.role}</button>${square('next', 'right', 'Next class')}</div>`
function guide(pad: boolean, match: boolean) {
  const touch = !pad && touchActive()
  const keys = touch
    ? ['Stick', 'Drag', 'Light', 'Heavy', 'Dash', 'Clear']
    : pad
      ? ['LS', 'RS', 'LT', 'RT', 'RB', 'LB']
      : ['WASD', 'Mouse', 'LMB', 'RMB', 'Space', 'Shift']
  return `<div class="controls">${keys.map((k, i) => '<span><kbd>' + k + '</kbd>' + (touch ? ['Move', 'Aim', 'Quick', 'Strong', 'Evade', 'Reset'] : ['Move', 'Aim', 'Light', 'Heavy', 'Dash', 'Clear'])[i] + '</span>').join('')}</div>
   <div class="colors">${ELEMENTS.map((k) => '<span>' + ball(k, pad) + '<b>' + RECIPES[k].name + '</b><small>' + { x: 'Push', b: 'Burn', y: 'Chain', a: 'Drain' }[k] + '</small></span>').join('')}</div>
   <p>Mix two colors in either order. Hold to charge, then release. ${pad ? 'Release the right stick for auto-aim.' : touch ? 'Drag Light or Heavy to aim. Tap for auto-aim.' : 'Q E R F also load colors.'}</p>
   ${match ? btn('resume', 'Resume', 'play') : btn('training', 'Start tutorial', 'target')}${btn('recipes', 'Mix book', 'book')}`
}
function recipes(pad: boolean) {
  const combos = (Object.keys(RECIPES) as Spell[]).filter((k) => k.length === 2)
  return `<div class="recipes">${combos.map((k) => `<div>${Array.from(k, (c) => ball(c as Hue, pad)).join('')}<b>${RECIPES[k].name}</b><small>${RECIPES[k].effect}</small></div>`).join('')}</div>`
}
type Info = {
  pad: boolean
  id: string
  code: string
  lobby?: Lobby
  game?: Game
  online: boolean
  xp: number
  unlocks: number[]
  skin: number
  face: number
  faces: number[]
}
function content(page: Page, info: Info): [string, string] {
  const { pad, id, lobby, game: g, skin, face } = info
  const ability = abilities[data.role]
  switch (page) {
    case 'home':
      return [
        '',
        btn('play', 'Play', 'play') +
          btn('style', 'Fighter', 'shirt') +
          btn('guide', 'How to play', 'book') +
          btn('options', 'Settings', 'settings'),
      ]
    case 'play':
      return [
        'Play',
        btn('horde', 'Horde', 'horde', 'Survival') +
          btn('pvp', 'Versus', 'pvp', 'vs. bots') +
          btn('rooms', 'Multiplayer', 'friends') +
          btn('training', 'Training', 'target') +
          `<p class="tip"><strong>${data.role}</strong> ${ability[2]}</p>`,
      ]
    case 'style': {
      const locked = costs[skin] > data.xp
      return [
        'Fighter',
        `<div class="field">Name<input maxlength="14" spellcheck="false" id="nickname" aria-label="Fighter name" value="${data.name}"></div>
       <div class="equipment"><strong>${data.role}</strong> ${ability[0]} / ${ability[1]}</div>
       <div class="swatches">${SKINS.map((s, i) => `<button data-act="skin${i}" class="${i === skin ? 'chosen' : ''}" title="${s.name}" aria-label="${s.name}" style="--p:${hex(s.primary)};--s:${hex(s.secondary)}">${data.xp < costs[i] ? icon('lock') : i === data.skin ? icon('check') : ''}</button>`).join('')}</div>
       <div class="item"><strong>${SKINS[skin].name}</strong>${locked ? data.xp + ' / ' + costs[skin] + ' XP' : 'Equipped'}</div>
       <div class="faces">${FACES.map((name, i) => `<button data-act="face${i}" class="${i === face ? 'chosen' : ''}">${faceCosts[i] > data.xp ? icon('lock') : ''}${name}</button>`).join('')}</div>
       <div class="face-label">${faceCosts[face] > data.xp ? data.xp + ' / ' + faceCosts[face] + ' XP' : 'Visor · ' + FACES[face]}</div>${btn('back', 'Done', 'check')}`,
      ]
    }
    case 'guide':
      return ['How to play', guide(pad, !!g)]
    case 'recipes':
      return ['Mix book', recipes(pad)]
    case 'options':
      return [
        'Settings',
        btn('sound', 'Sound', undefined, data.sound ? 'On' : 'Off') +
          btn('music', 'Music', undefined, data.music ? 'On' : 'Off') +
          btn('shake', 'Impact shake', undefined, data.shake ? 'On' : 'Off') +
          btn('quality', 'Resolution', undefined, data.quality ? 'High' : 'Low') +
          btn('screen', 'Full screen', 'screen'),
      ]
    case 'rooms':
      return [
        'Multiplayer',
        `<div class="field">Room code<input id="code" maxlength="5" value="${info.code}" autocomplete="off" placeholder="ABCDE" aria-label="Room code"></div>` +
          btn('join', 'Join room', 'friends') +
          '<div class="divider">Host a room</div>' +
          btn('hostHorde', 'Horde', 'horde', '1–4 players') +
          btn('hostPvp', 'Versus', 'pvp', '2–4 players'),
      ]
    case 'keypad':
      return [
        'Join room',
        `<div class="padcode">${info.code.padEnd(5, '_')}</div><div class="letters">${[...ROOM_KEYS].map((c) => '<button data-act="letter' + c + '">' + c + '</button>').join('')}</div>` +
          btn('erase', 'Erase', 'back') +
          btn('join', 'Join room', 'friends'),
      ]
    case 'joining':
      return ['Connecting…', btn('leave', 'Cancel', 'back')]
    case 'lobby':
      return [
        lobby!.mode === 'pvp' ? 'Versus' : 'Horde',
        `<button class="copy" data-act="copy"><small>Room</small>${lobby!.code} ${icon('copy')}</button>
      <div class="roster">${lobby!.players.map((p) => `<div><b>${p.name}${p.id === id ? ' · You' : ''}</b>${p.role}</div>`).join('')}</div>` +
          (id === lobby!.host ? btn('launch', 'Start match', 'play') : '<p>Waiting for the host…</p>') +
          btn('leave', 'Leave room', 'back'),
      ]
    case 'pause':
      return [
        info.online ? 'Live match' : 'Paused',
        btn('resume', 'Resume', 'play') +
          (g!.mode === 'training' ? btn('again', 'Restart', 'target') : '') +
          btn('pauseGuide', 'Controls', 'book') +
          btn('sound', 'Sound', undefined, data.sound ? 'On' : 'Off') +
          btn('quit', 'Exit match', 'back'),
      ]
    case 'results': {
      const me = g!.actors.find((a) => a.id === id)!
      const title =
        g!.mode === 'horde'
          ? 'Wave ' + g!.wave
          : g!.winner === id
            ? 'Victory'
            : g!.winner
              ? g!.actors.find((a) => a.id === g!.winner)?.name + ' wins'
              : 'Draw'
      return [
        title,
        `<div class="stats"><span>${me.kills} KOs</span><span>${Math.round(me.damage)} DMG</span><span>+${info.xp} XP</span></div>` +
          [...info.unlocks.map((i) => SKINS[i].name), ...info.faces.map((i) => FACES[i])]
            .map((n) => '<p>Unlocked ' + n + '</p>')
            .join('') +
          (info.online ? btn('return', 'Return to room', 'friends') : btn('again', 'Play again', 'play')) +
          btn('quit', 'Main menu', 'back'),
      ]
    }
    default:
      return ['', '']
  }
}
export class Menu {
  page: Page = 'home'
  private selected = 0
  private buttons: HTMLButtonElement[] = []
  private act: (action: string) => void
  constructor(act: (action: string) => void) {
    this.act = act
    ui.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')
      if (btn) this.act(btn.dataset.act!)
    })
    ui.addEventListener('pointerover', (e) => {
      const i = this.buttons.indexOf((e.target as HTMLElement).closest('button')!)
      if (i >= 0) this.highlight(i)
    })
    ui.addEventListener('focusout', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.id === 'nickname') {
        data.name = cleanName(e.target.value)
        e.target.value = data.name
        save()
      }
    })
  }
  private highlight(i: number) {
    this.selected = i
    this.buttons.forEach((b, index) => b.classList.toggle('active', index === i))
  }
  render(page: Page, info: Info) {
    const same = this.page === page && ui.classList.contains(page)
    this.page = page
    const match = !!info.game
    ui.className = page + (match ? ' overlay' : '') + (same ? ' same' : '')
    const [title, body] = content(page, info)
    if (page === 'fight') {
      ui.innerHTML = ''
      return
    }
    ui.innerHTML = `${!match ? iconBar() : ''}
      <section>${page === 'home' ? '<img class="logo" src="/splotch.svg" alt="Splotch">' : '<h1>' + title + '</h1>'}
      <nav>${body}</nav></section>
      ${match || page === 'keypad' || page === 'lobby' || page === 'joining' ? '' : rolePicker()}
      <footer>${
        page === 'home'
          ? `<span class="points">${icon('bolt')}${data.xp} XP</span><span class="personal">Best wave <b>${String(data.best).padStart(2, '0')}</b></span>`
          : '<button data-act="back">' + icon('back') + (page === 'pause' ? 'Resume' : 'Back') + '</button>'
      }</footer>`
    this.buttons = [...ui.querySelectorAll<HTMLButtonElement>('nav button')]
    const fallback = page === 'style' ? info.skin : page === 'lobby' && info.lobby?.host === info.id ? 1 : 0
    this.highlight(
      page === 'keypad' && info.code.length === 5
        ? ROOM_KEYS.length + 1
        : same
          ? Math.min(this.selected, this.buttons.length - 1)
          : fallback,
    )
    const code = ui.querySelector<HTMLInputElement>('#code')
    if (code)
      code.oninput = () => {
        code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
      }
  }
  nav(k: Nav) {
    const n = this.buttons.length
    if (k === 'back' || k === 'pause') {
      this.act('back')
      return
    }
    if (k === 'ok') {
      this.buttons[this.selected]?.click()
      return
    }
    if (this.page === 'keypad') {
      const step = k === 'up' ? -8 : k === 'down' ? 8 : k === 'left' ? -1 : 1
      const index = this.selected + step
      const target =
        index >= n ? (this.selected < ROOM_KEYS.length ? ROOM_KEYS.length : 0) : index < 0 ? n - 1 : index
      this.highlight(target)
      return
    }
    if (k === 'next' || k === 'prev' || (this.page !== 'style' && (k === 'left' || k === 'right'))) {
      this.act(k === 'right' || k === 'next' ? 'next' : 'prev')
      return
    }
    if (n) {
      const step = k === 'down' || k === 'right' ? 1 : -1
      this.highlight((this.selected + step + n) % n)
      if (this.page === 'style' && this.selected < SKINS.length + FACES.length)
        this.buttons[this.selected].click()
    }
  }
}
