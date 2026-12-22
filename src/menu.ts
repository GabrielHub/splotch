import { label, movement, bindings, guestMix, altMix, type Binding } from './bindings'
import { padPanel, windowsHost } from './gamepads'
import { touchActive, touchBall } from './touch'
import { deviceName, tags, type Couch } from './couch'
import { SKINS, FACES, AVATARS, GEAR, ACCESSORIES, eyeGlyphs } from './hero'
import { data, costs, faceCosts, abilities, save } from './profile'
import { icon, sigil, type Icon } from './icons'
import { BEATS } from './systems/rules'
import { RUN_WAVES, floorOf, waveInFloor } from './systems/tower'
import { tracks, songs, type Track } from './trackMeta'
import type { Finale } from './finale'
import { ROOM_KEYS, cleanName } from './roomMeta'
import type { Lobby } from './protocol'
import type { Nav } from './controls'
import { RECIPES, ELEMENTS, type Element as Hue, type Spell } from './recipes'
import type { Game, Player, Reagent } from './model'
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
  | 'friends'
  | 'host'
  | 'learn'
  | 'guide'
  | 'tips'
  | 'recipes'
  | 'pads'
  | 'options'
  | 'audio'
  | 'bindings'
  | 'style'
  | 'couch'
  | 'rooms'
  | 'keypad'
  | 'lobby'
  | 'joining'
  | 'fight'
  | 'radio'
  | 'pause'
  | 'results'
export const keyOf = (k: Hue, pad: boolean) => (pad ? k.toUpperCase() : label(k))
export const ball = (k: Hue, pad: boolean) =>
  !pad && touchActive()
    ? touchBall(k)
    : `<b class="ball" style="--color:${RECIPES[k].color}">${keyOf(k, pad)}</b>`
const btn = (action: string, word: string, symbol?: Icon, suffix = '') =>
  `<button data-act="${action}" class="row"><span>${symbol ? icon(symbol) : ''}${word}</span>${suffix ? '<em>' + suffix + '</em>' : ''}${icon('right')}</button>`
const actions: Record<Binding, string> = {
  up: 'Up',
  left: 'Left',
  down: 'Down',
  right: 'Right',
  x: 'Water',
  b: 'Fire',
  y: 'Spark',
  a: 'Growth',
  altX: 'Water · alt',
  altB: 'Fire · alt',
  altY: 'Spark · alt',
  altA: 'Growth · alt',
  dash: 'Dash',
  clear: 'Clear',
  guestUp: 'Up',
  guestLeft: 'Left',
  guestDown: 'Down',
  guestRight: 'Right',
  guestX: 'Water',
  guestB: 'Fire',
  guestY: 'Spark',
  guestA: 'Growth',
  light: 'Light',
  heavy: 'Heavy',
  guestDash: 'Dash',
  guestClear: 'Clear',
}
function keyGrid(guest: boolean) {
  return (
    '<div class="keyGrid">' +
    bindings
      .filter((k) => (k.startsWith('guest') || k === 'light' || k === 'heavy') === guest)
      .map((k) => btn('bind-' + k, actions[k], undefined, label(k)))
      .join('') +
    '</div>'
  )
}
const guestHelp = () =>
  `<p>${label('guestUp')}${label('guestLeft')}${label('guestDown')}${label('guestRight')} move · ${ELEMENTS.map((k) => label(guestMix[k])).join(' ')} mix · ${label('light')} / ${label('heavy')} cast · ${label('guestDash')} dash · ${label('guestClear')} clear</p>`
const square = (action: string, symbol: Icon, label: string) =>
  `<button class="square" data-act="${action}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`
const hex = (color: number) => '#' + color.toString(16).padStart(6, '0')
// A setting that belongs to the choices above it, kept smaller than they are.
const difficulty = (word = 'Difficulty') =>
  `<div class="quiet">${btn('difficulty', word, undefined, data.difficulty)}</div>`
const numbers = () => btn('numbers', 'Damage numbers', undefined, data.numbers ? 'On' : 'Off')
const audio = () => btn('audio', 'Audio', data.sound ? 'sound' : 'mute', data.sound ? '' : 'Muted')
function volume(key: 'musicVolume' | 'effectsVolume', label: string) {
  return `<label class="row"><span>${label}</span><input type="range" aria-label="${label}" id="${key}" min="0" max="100" step="5" value="${data[key]}"><em>${data[key]}%</em></label>`
}
function track(key: Track) {
  const song = key === 'shuffle' ? undefined : songs[key]
  const checked = data.track === key
  return `<button class="row" data-act="track:${key}" aria-pressed="${checked}">
    <span><b>${checked ? icon('check') : ''}</b>${song?.name ?? 'Shuffle'}</span>
    <em>${song ? song.bpm + ' BPM' : 'Per match'}</em></button>`
}
const iconBar = () =>
  `<aside><button data-act="pads" id="padMini">Connect pad</button>${square('sound', data.sound ? 'sound' : 'mute', data.sound ? 'Mute' : 'Unmute')}${square('screen', 'screen', 'Full screen')}</aside>`
const rolePicker = () =>
  `<div class="role">${square('prev', 'left', 'Previous class')}<button data-act="next" title="Change class">${data.role}</button>${square('next', 'right', 'Next class')}</div>`
// Horde's counter wheel, walked from Water until it comes back around.
const cycle: Reagent[] = ['water']
while (cycle.length < 5) cycle.push(BEATS[cycle[cycle.length - 1]])
const wheel = () =>
  `<div class="wheel" aria-label="${cycle.join(' beats ')}"><b>Horde</b>${cycle.map(sigil).join(icon('right'))}<small>Each beats the next</small></div>`
function guide(pad: boolean, match: boolean, couch?: Couch) {
  const touch = !pad && touchActive()
  const keys = touch
    ? ['Stick', 'Drag', 'Light', 'Heavy', 'Dash', 'Clear']
    : pad
      ? ['LS', 'RS', 'LT', 'RT', 'RB', 'LB']
      : [movement(), 'Mouse', 'LMB', 'RMB', label('dash'), label('clear')]
  return `<div class="controls">${keys.map((k, i) => '<span><kbd>' + k + '</kbd>' + (touch ? ['Move', 'Aim', 'Quick', 'Strong', 'Evade', 'Reset'] : ['Move', 'Aim', 'Light', 'Heavy', 'Dash', 'Clear'])[i] + '</span>').join('')}</div>
   <div class="colors">${ELEMENTS.map((k) => '<span>' + ball(k, pad) + '<b>' + RECIPES[k].name + '</b><small>' + { x: 'Push', b: 'Burn', y: 'Chain', a: 'Drain' }[k] + '</small></span>').join('')}</div>
   <p>Mix up to four elements, then cast. Hold to charge.</p>
   ${couch && couch.find('arrows') >= 0 ? guestHelp() : ''}
   ${match ? btn('resume', 'Resume', 'play') : ''}${btn('recipes', 'Mix book', 'book')}${btn('tips', 'Tips', 'target')}`
}
function tips(pad: boolean) {
  const aim = pad
    ? 'Tilt RS partway to place a cast. Let go for auto-aim.'
    : touchActive()
      ? 'Drag Light or Heavy to aim. Tap for auto-aim.'
      : ELEMENTS.map((k) => label(altMix[k])).join(' ') + ' also load elements.'
  const list = [
    [pad || touchActive() ? 'Aim' : 'Keys', aim],
    [
      'Cast',
      'Spark fires a beam. A Mage pours Water while you hold, breathes Fire up close and grabs with Growth. Water + Growth heals on contact.',
    ],
    ['Combine', 'Hit wet ground with Fire for steam or Spark for a shock.'],
    [
      'Careful',
      'Any two colors blend. A third spoils the mix, unless you load all four. A red cross warns of friendly fire.',
    ],
    ['Move', 'Dash is ready when the circle by your HP is yellow. Break gates or dash across craters.'],
    ['Horde', 'A foe’s badge is its weakness. Mark it, then hit it with another element to crack armor.'],
  ]
  return `<dl class="tipList">${list.map(([word, text]) => `<dt>${word}</dt><dd>${text}</dd>`).join('')}</dl>${wheel()}`
}
const all = (Object.keys(RECIPES) as Spell[]).filter((k) => k !== 'ink')
const pages = [1, 2, 3, 4].flatMap((tier) => {
  const spells = all.filter((k) => k.length === tier)
  return Array.from({ length: Math.ceil(spells.length / 10) }, (_, i) => spells.slice(i * 10, i * 10 + 10))
})
function recipes(pad: boolean, n: number) {
  const combos = pages[n]
  const tier = combos[0].length
  const group = pages.filter((p) => p[0].length === tier)
  return `<div class="tiers">${[1, 2, 3, 4].map((i) => `<button class="${i === tier ? 'chosen' : ''}" data-act="book${pages.findIndex((p) => p[0].length === i)}">${i} slot${i === 1 ? '' : 's'}</button>`).join('')}</div>
  <div class="spells">${combos.map((k) => `<div class="${RECIPES[k].dud ? 'conflict' : ''}">${Array.from(k, (c) => ball(c as Hue, pad)).join('')}<span><b>${RECIPES[k].name}</b><small>${RECIPES[k].effect}</small></span></div>`).join('')}</div>
  <div class="pager">${square('book' + ((n + pages.length - 1) % pages.length), 'left', 'Previous page')}<b>${tier} input${tier === 1 ? '' : 's'} · ${group.indexOf(combos) + 1} / ${group.length}</b>${square('book' + ((n + 1) % pages.length), 'right', 'Next page')}</div>`
}
const pick = (field: string, label: string, value: string) =>
  `<button data-act="pick${field}"><small>${label}</small>${value} ${icon('right')}</button>`
function outfit(f: Player) {
  return (
    pick('avatar', 'Head', AVATARS[f.avatar ?? 0]) +
    pick('gear', 'Outfit', GEAR[f.gear ?? 0]) +
    pick('accessory', 'Back cloth', ACCESSORIES[f.accessory ?? 0])
  )
}
function local(c: Couch, looks: boolean) {
  const f = c.active.fighter
  const open = c.seats.length < 4
  return (
    btn('localStart', 'Start match', 'play', c.seats.length + ' / 4') +
    `<div class="seats">${c.seats.map(({ device, fighter }, i) => `<button class="${c.selected === i ? 'chosen' : ''}" data-act="seat${i}" style="--tag:${tags[i]}"><b>P${i + 1}</b><span>${deviceName(device)}</span>${fighter.role}</button>`).join('')}</div>
 <div class="closet">${pick('role', 'Class', f.role)}<button data-act="looks" aria-expanded="${looks}"><small>Look</small>${looks ? 'Hide' : 'Change'} ${icon(looks ? 'left' : 'right')}</button>${looks ? outfit(f) + pick('skin', 'Color', SKINS[f.skin].name) + pick('face', 'Eyes', FACES[f.face ?? 0]) : ''}</div>
 <div class="joins">${open ? (c.find('keys') < 0 ? '<button data-act="addKeys">+ Keyboard 1</button>' : '') + (c.find('arrows') < 0 ? '<button data-act="addGuest">+ Keyboard 2</button>' : '') : ''}${c.seats.length > 1 ? '<button data-act="drop">Remove P' + (c.selected + 1) + '</button>' : ''}</div>
 <div class="bindings">${open ? 'Press A on a controller to join.' : ''}${c.find('arrows') < 0 ? '' : guestHelp()}</div>` +
    btn('mode', 'Mode', 'friends', c.mode === 'pvp' ? 'Versus' : 'Horde') +
    (c.mode === 'horde' ? difficulty() : '')
  )
}
type Info = {
  pad: boolean
  id: string
  code: string
  lobby?: Lobby
  game?: Game
  online: boolean
  book: number
  couch?: Couch
  looks: boolean
  finale?: Finale
  wins: (id: string) => number
  skin: number
  face: number
  radio?: (g: Game) => string
  deck?: (g: Game) => string
  report?: (f: Finale, actions: string) => string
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
          btn('learn', 'Training', 'target', data.xp || data.best ? '' : 'Start here') +
          btn('options', 'Settings', 'settings') +
          (import.meta.env.DEV ? btn('lab', 'Lab', 'target', 'Dev') : ''),
      ]
    case 'play':
      return [
        'Play',
        btn('horde', 'Horde', 'horde', 'Climb the tower') +
          btn('pvp', 'Versus', 'pvp', 'Fight bots') +
          btn('friends', 'Friends', 'friends', 'Couch or online') +
          difficulty(),
      ]
    case 'friends':
      return [
        'Friends',
        btn('couch', 'Same screen', 'friends') +
          btn('host', 'Host online', 'play') +
          btn('rooms', 'Join online', 'right'),
      ]
    case 'host':
      return [
        'Host online',
        btn('hostHorde', 'Horde', 'horde', '1–4 players') +
          btn('hostPvp', 'Versus', 'pvp', '2–4 players') +
          difficulty('Horde difficulty'),
      ]
    case 'learn':
      return [
        'Training',
        btn('tutorial', 'Tutorial', 'play', '≈ 5 min') +
          btn('training', 'Free practice', 'target') +
          btn('brood', 'Swarm practice', 'horde') +
          btn('guide', 'How to play', 'book'),
      ]
    case 'style': {
      const locked = costs[skin] > data.xp
      return [
        'Fighter',
        `<div class="field">Name<input maxlength="14" spellcheck="false" id="nickname" aria-label="Fighter name" value="${data.name}"></div>
       <div class="equipment"><strong>${data.role}</strong> ${ability[0]} / ${ability[1]}</div>
       <div class="closet">${outfit({ ...data, id: 'preview' })}</div><div class="swatches">${SKINS.map((s, i) => `<button data-act="skin${i}" class="${i === skin ? 'chosen' : ''}" title="${s.name}" aria-label="${s.name}" style="--p:${hex(s.primary)};--s:${hex(s.secondary)}">${data.xp < costs[i] ? icon('lock') : i === data.skin ? icon('check') : ''}</button>`).join('')}</div>
       <div class="item"><strong>${SKINS[skin].name}</strong>${locked ? data.xp + ' / ' + costs[skin] + ' XP' : 'Equipped'}</div>
       <div class="faces" role="group" aria-label="Eyes">${FACES.map((name, i) => {
         const price = faceCosts[i] > data.xp ? faceCosts[i] : 0
         const label = price ? name + ' · ' + price + ' XP' : name
         return `<button data-act="face${i}" aria-label="${label}" title="${label}" aria-pressed="${i === data.face}" class="${i === face ? 'chosen' : ''}">
           <svg aria-hidden="true" viewBox="-106 -53 212 106"><path fill="currentColor" d="${eyeGlyphs.get(name)}"/></svg>${price ? icon('lock') : ''}</button>`
       }).join('')}</div>
       <div class="face-label">Eyes · ${FACES[face]}<span>${faceCosts[face] > data.xp ? data.xp + ' / ' + faceCosts[face] + ' XP' : 'Equipped'}</span></div>${btn('back', 'Done', 'check')}`,
      ]
    }
    case 'couch':
      return ['Couch play', local(info.couch!, info.looks)]
    case 'guide':
      return ['How to play', guide(pad, !!g, info.couch)]
    case 'tips':
      return ['Tips', tips(pad)]
    case 'recipes':
      return ['Mix book', recipes(pad, info.book)]
    case 'pads':
      return [
        'Controller',
        padPanel() +
          (windowsHost ? btn('native', '<span id="sourceName">Use Windows Xbox input</span>') : '') +
          btn('back', 'Done', 'check'),
      ]
    case 'audio':
      return [
        'Audio',
        btn('sound', 'Master sound', data.sound ? 'sound' : 'mute', data.sound ? 'On' : 'Off') +
          volume('musicVolume', 'Music') +
          volume('effectsVolume', 'SFX') +
          '<div class="divider">Soundtrack</div>' +
          track('shuffle') +
          tracks.map(track).join(''),
      ]
    case 'bindings':
      return [
        'Keyboard',
        '<p>Select an action and press a key. Used keys swap. Esc cancels.</p><strong>Keyboard 1 + mouse</strong>' +
          keyGrid(false) +
          '<strong>Keyboard 2 · Couch</strong>' +
          keyGrid(true) +
          btn('resetKeys', 'Reset both layouts'),
      ]
    case 'options':
      return [
        'Settings',
        audio() +
          btn('bindings', 'Keyboard controls') +
          btn('shake', 'Screen shake', undefined, data.shake ? 'On' : 'Off') +
          btn(
            'quality',
            'Resolution',
            undefined,
            { auto: 'Auto', ultra: 'Ultra', low: 'Low' }[data.quality],
          ) +
          numbers() +
          btn('pads', 'Controller test', 'friends') +
          btn('screen', 'Full screen', 'screen'),
      ]
    case 'rooms':
      return [
        'Join online',
        `<div class="field">Room code<input id="code" maxlength="5" value="${info.code}" autocomplete="off" placeholder="ABCDE" aria-label="Room code"></div>` +
          btn('join', 'Join room', 'friends'),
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
        lobby!.mode === 'pvp' ? 'Versus' : 'Horde · ' + lobby!.difficulty,
        `<button class="copy" data-act="copy"><small>Room</small>${lobby!.code} ${icon('copy')}</button>
      <div class="roster">${lobby!.players.map((p) => `<div><b>${p.name}${p.id === id ? ' · You' : ''}</b>${info.wins(p.id) ? `<em>${info.wins(p.id)} won</em>` : ''}${p.role}</div>`).join('')}</div>` +
          (id === lobby!.host ? btn('launch', 'Start match', 'play') : '<p>Waiting for the host…</p>') +
          btn('leave', 'Leave room', 'back'),
      ]
    case 'radio':
      return [
        '',
        (info.radio?.(g!) ?? '') +
          (g!.tutorial!.stage === 'duel' && g!.tutorial!.briefing
            ? btn('crowd', 'Take the bridge', 'friends', 'Crowds') +
              btn('brutes', 'Guard the pump', 'target', 'Blots')
            : btn('continue', g!.tutorial!.briefing ? 'Ready' : 'Resume', 'play')),
      ]
    case 'pause':
      return [
        info.online ? 'Live match' : 'Paused',
        (info.deck?.(g!) ?? '') +
          btn('resume', 'Resume', 'play') +
          (g!.mode === 'training' || g!.practiceBoss
            ? btn('again', g!.tutorial ? 'Restart tutorial' : 'Restart', 'target')
            : '') +
          (g!.tutorial
            ? btn('review', 'Radio log', 'book') +
              btn('retry', 'Retry chapter', 'target') +
              btn('training', 'Free practice', 'play')
            : '') +
          (info.couch ? btn('lineup', 'Change players', 'friends') : '') +
          btn('pauseGuide', 'Controls', 'book') +
          btn('options', 'Settings', 'settings') +
          btn('quit', 'Exit match', 'back'),
      ]
    case 'results': {
      if (g!.tutorial) {
        const hits = g!.tutorial.hits
        const duds = all.filter((k) => RECIPES[k].dud && k.length === 3)
        return [
          'District clear',
          `<div class="debrief">
          <p><strong>Rook</strong> “Last time I shut that gate too soon. Today we got everyone through.”</p>
          <p><strong>Jinx</strong> “Pulse, your name’s on the Whiteout report. It’s dated yesterday.”</p>
          <h2>Your hits · ${data.role} · DMG</h2>
          <div class="hits">${Object.entries(hits)
            .map(([spell, n]) => `<span>${spell} <b>${n}</b></span>`)
            .join('')}</div>
          <p><strong>Speed</strong> Circle and tap light Storm <span>${ball('x', pad)}${ball('y', pad)}</span>. Save dash for the landing mark.</p>
          <p><strong>Power</strong> Load Meteor <span>${ball('b', pad)}${ball('b', pad)}${ball('y', pad)}</span> early. Dodge, then charge heavy as it recovers.</p>
          <p><strong>Chain</strong> Cast Water, then Spark into the pool. Against a runner, cast Bramble, then Fire for Wildfire.</p>
          <h2>Three colors? Clear! · All four</h2>
          <div class="duds">${duds.map((k) => `<span aria-label="${Array.from(k, (c) => RECIPES[c as Hue].name).join(', ')}">${Array.from(k, (c) => ball(c as Hue, pad)).join('')}</span>`).join('')}</div>
        </div>` +
            btn('training', 'Free practice', 'target') +
            btn('horde', 'Play Horde', 'horde', data.difficulty) +
            btn('again', 'Replay tutorial', 'play') +
            btn('quit', 'Main menu', 'back'),
        ]
      }
      return [
        '',
        info.report?.(
          info.finale!,
          (info.online
            ? btn('return', 'Back to room', 'friends')
            : btn(
                'again',
                g!.mode === 'pvp' ? 'Next round' : g!.winner ? 'Play again' : 'Try again',
                'play',
              )) +
            (info.couch ? btn('lineup', 'Change players', 'friends') : '') +
            btn('quit', 'Main menu', 'back'),
        ) ?? '',
      ]
    }
    default:
      return ['', '']
  }
}
// The home footer's account of the tower: cleared, or the highest floor and wave reached.
function climbed() {
  if (data.cleared) return `Tower cleared <b>${data.cleared}×</b>`
  const best = Math.min(data.best, RUN_WAVES)
  return best ? `Best <b>Floor ${floorOf(best)} · Wave ${waveInFloor(best)}</b>` : 'Tower <b>unclimbed</b>'
}

// Menus that dress the fighter or start a match with it.
const classPages = new Set<Page>(['home', 'play', 'host', 'rooms', 'learn', 'style'])

export class Menu {
  page: Page = 'home'
  private selected = 0
  private buttons: HTMLElement[] = []
  private ready = 0
  private act: (action: string) => void
  constructor(act: (action: string) => void) {
    this.act = act
    ui.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')
      if (btn) this.act(btn.dataset.act!)
    })
    ui.addEventListener('input', (e) => {
      const input = e.target
      if (!(input instanceof HTMLInputElement) || input.type !== 'range') return
      input.nextElementSibling!.textContent = input.value + '%'
      this.act('volume:' + input.id + ':' + input.value)
    })
    const highlight = (e: Event) => {
      const i = this.buttons.indexOf((e.target as HTMLElement).closest<HTMLElement>('button,label')!)
      if (i >= 0) this.highlight(i)
    }
    ui.addEventListener('pointerover', highlight)
    ui.addEventListener('focusin', highlight)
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
    const scroll = ui.querySelector('nav')?.scrollTop ?? 0
    const same = this.page === page && ui.classList.contains(page)
    this.page = page
    const finale = page === 'results' && !!info.finale
    const match = !!info.game && !finale
    ui.className = page + (match ? ' overlay' : '') + (finale ? ' finale' : '') + (same ? ' same' : '')
    // Buttons mashed in the last exchange shouldn't answer the result screen.
    if (page === 'results' && !same) this.ready = performance.now() + 750
    const [title, body] = content(page, info)
    if (page === 'fight') {
      ui.innerHTML = ''
      return
    }
    ui.innerHTML = finale
      ? body
      : `${page === 'home' ? iconBar() : ''}
      <section>${page === 'home' ? '<img class="logo" src="/splotch.svg" alt="Splotch">' : '<h1>' + title + '</h1>'}
      <nav>${body}</nav></section>
      ${!match && classPages.has(page) ? rolePicker() : ''}
      <footer>${
        page === 'home'
          ? `<span class="points">${icon('bolt')}${data.xp} XP</span><span class="personal">${climbed()}</span>`
          : '<button data-act="back">' +
            icon('back') +
            (page === 'pause' ? 'Resume' : page === 'radio' ? 'Pause' : 'Back') +
            '</button>'
      }</footer>`
    this.buttons = [...ui.querySelectorAll<HTMLElement>('nav button, nav label')]
    const fallback =
      page === 'style' ? 3 + info.skin : page === 'lobby' && info.lobby?.host === info.id ? 1 : 0
    this.highlight(
      page === 'keypad' && info.code.length === 5
        ? ROOM_KEYS.length + 1
        : same
          ? Math.min(this.selected, this.buttons.length - 1)
          : fallback,
    )
    if (same && page === 'bindings') ui.querySelector('nav')!.scrollTop = scroll
    const code = ui.querySelector<HTMLInputElement>('#code')
    if (code)
      code.oninput = () => {
        code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
      }
  }
  nav(k: Nav) {
    const n = this.buttons.length
    if (this.page === 'results' && performance.now() < this.ready) return
    if (k === 'back' || k === 'pause') {
      this.act('back')
      return
    }
    if (this.page === 'audio' && (k === 'left' || k === 'right' || k === 'next' || k === 'prev')) {
      const range = this.buttons[this.selected].querySelector('input')
      if (range) {
        if (k === 'left' || k === 'prev') range.stepDown()
        else range.stepUp()
        range.dispatchEvent(new Event('input', { bubbles: true }))
      }
      return
    }
    if (k === 'ok') {
      this.buttons[this.selected]?.click()
      return
    }
    if (this.page === 'recipes' && (k === 'left' || k === 'right' || k === 'next' || k === 'prev')) {
      this.buttons[k === 'left' || k === 'prev' ? 4 : 5]?.click()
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
    if (
      this.page !== 'results' &&
      (k === 'next' || k === 'prev' || (this.page !== 'style' && (k === 'left' || k === 'right')))
    ) {
      if (classPages.has(this.page)) this.act(k === 'right' || k === 'next' ? 'next' : 'prev')
      return
    }
    if (n) {
      const step = k === 'down' || k === 'right' || k === 'next' ? 1 : -1
      this.highlight((this.selected + step + n) % n)
      if (this.page === 'results' || this.page === 'bindings' || this.page === 'options')
        this.buttons[this.selected].scrollIntoView({ block: 'nearest' })
      if (this.page === 'style' && this.selected >= 3 && this.selected < 3 + SKINS.length + FACES.length)
        this.buttons[this.selected].click()
    }
  }
}
