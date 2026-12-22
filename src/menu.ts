import { label, movement, bindings, guestMix, altMix, type Binding } from './bindings'
import { padPanel, windowsHost } from './gamepads'
import { touchActive, touchBall } from './touch'
import { deviceName, tags, type Couch } from './couch'
import { data, save } from './profile'
import { PARTS, label as partLabel, lookOf, nameOf, price, worn, type Look, type Part } from './closet/parts'
import { icon, sigil, type Icon } from './icons'
import { BEATS } from './systems/rules'
import { RUN_WAVES, floorOf, waveInFloor } from './systems/tower'
import { tracks, songs, type Track } from './trackMeta'
import type { Finale } from './finale'
import { ROOM_KEYS, cleanName } from './roomMeta'
import type { Lobby } from './protocol'
import type { Nav } from './controls'
import { RECIPES, ELEMENTS, type Element as Hue, type Spell } from './recipes'
import type { Game, Reagent } from './model'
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
  | 'loading'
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
// What is under each fighter in the lineup: who it is, what they are changing
// and whether they are done.
function lane(c: Couch, i: number) {
  const seat = c.seats[i]
  if (!seat) {
    const next = i === c.seats.length
    const keyboards = next
      ? (c.find('keys') < 0 ? '<button data-act="addKeys">+ Keyboard 1</button>' : '') +
        (c.find('arrows') < 0 ? '<button data-act="addGuest">+ Keyboard 2</button>' : '')
      : ''
    return `<div class="lane open"><p>${next ? 'Press A to join' : ''}</p>${keyboards}</div>`
  }
  const { fighter, part, ready, device } = seat
  const drop = i ? `<button data-act="seat${i}drop" aria-label="Remove P${i + 1}">×</button>` : ''
  return stand(
    i,
    ready,
    deviceName(device) + drop,
    piece('seat' + i, 'P' + (i + 1), fighter, part) +
      `<button class="set" data-act="seat${i}ok" aria-pressed="${ready}">${ready ? 'Ready!' : 'Ready?'}</button>`,
  )
}
const stand = (i: number, ready: boolean, who: string, body: string) =>
  `<div class="lane${ready ? ' ready' : ''}" style="--tag:${tags[i]}" role="group" aria-label="P${i + 1}">
    <header><b>P${i + 1}</b><span>${who}</span></header>${body}</div>`
// The part being changed and what is worn there, between two arrows.
function piece(act: string, who: string, look: Look, part: Part) {
  const move = (k: string, symbol: Icon, label: string) =>
    `<button data-act="${act}${k}" aria-label="${who} ${label}">${icon(symbol)}</button>`
  return `<div class="piece">${move('left', 'left', 'previous')}<button data-act="${act}down" title="Next part"><small>${partLabel(part)}${part === 'weapon' ? ' · ' + look.role : ''}</small>${nameOf(part, worn(look, part))}</button>${move('right', 'right', 'next')}</div>`
}
// Everyone in an online room. You change your own fighter while you wait.
function waiting({ id, lobby, part, ready, wins, pad }: Info) {
  const { code, mode, difficulty, host, players } = lobby!
  const lanes = [0, 1, 2, 3].map((i) => {
    const p = players[i]
    if (!p) return `<div class="lane open"><p>${i === players.length ? 'Waiting for a friend' : ''}</p></div>`
    const mine = p.id === id
    const set = mine ? ready : lobby!.ready.includes(p.id)
    const won = wins(p.id) ? `<em>${wins(p.id)} won</em>` : ''
    const mark =
      mine && id === host
        ? '<button class="set go" data-act="launch">Start match</button>'
        : mine
          ? `<button class="set" data-act="mineok" aria-pressed="${set}">${set ? 'Ready!' : 'Ready?'}</button>`
          : `<p class="set">${set ? 'Ready!' : p.id === host ? 'Host' : 'Getting ready'}</p>`
    return stand(
      i,
      set,
      p.name + (mine ? ' · You' : '') + won,
      (mine ? piece('mine', 'Your', lookOf(data), part) : `<p class="class">${p.role}</p>`) + mark,
    )
  })
  const done = id === host ? 'start' : 'ready'
  return `<button class="mode" data-act="copy"><small>${mode === 'pvp' ? 'Versus' : 'Horde · ' + difficulty} · Room</small><span class="code">${code}</span> ${icon('copy')}</button>
    <div class="lineup">${lanes.join('')}</div>
    <p class="hint">${
      pad
        ? `Up / down: part · Left / right: change · A: ${done} · B: leave · X: copy invite`
        : touchActive()
          ? 'Tap a part of your fighter to change it'
          : `Up / down: part · Left / right: change · Enter: ${done}`
    }</p>`
}
function local(c: Couch, pad: boolean) {
  const shared = c.find('keys') >= 0 && c.find('arrows') >= 0
  return `<button class="mode" data-act="mode"><small>Mode</small>${c.mode === 'pvp' ? 'Versus' : 'Horde · ' + data.difficulty}</button>
    <div class="lineup">${[0, 1, 2, 3].map((i) => lane(c, i)).join('')}</div>
    <p class="hint">${
      pad
        ? 'Up / down: part · Left / right: change · A: ready · B: leave · X: mode · Menu: start'
        : shared
          ? `P${c.find('keys') + 1}: ${movement()} and Space · P${c.find('arrows') + 1}: arrows and Enter`
          : 'Up / down: part · Left / right: change · Space: ready'
    }</p>`
}
type Info = {
  pad: boolean
  id: string
  code: string
  lobby?: Lobby
  // Whether you are marked ready in it.
  ready: boolean
  game?: Game
  online: boolean
  book: number
  couch?: Couch
  finale?: Finale
  wins: (id: string) => number
  look: Look
  part: Part
  radio?: (g: Game) => string
  deck?: (g: Game) => string
  report?: (f: Finale, actions: string) => string
}
function content(page: Page, info: Info): [string, string] {
  const { pad, game: g } = info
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
      const { look, part } = info
      const i = worn(look, part)
      const cost = price(part, i)
      const locked = cost > data.xp
      return [
        '',
        `<input maxlength="14" spellcheck="false" id="nickname" aria-label="Fighter name" value="${data.name}">
       <div class="worn" role="group" aria-label="${partLabel(part)}">
         ${square('swap-1', 'left', 'Previous')}
         <button data-act="part1" title="Next part" aria-live="polite"><small>${partLabel(part)}${part === 'weapon' ? ' · ' + data.role : ''}</small>${nameOf(part, i)}${locked ? `<em>${icon('lock')}${data.xp} / ${cost} XP</em>` : ''}</button>
         ${square('swap1', 'right', 'Next')}
       </div>
       <div class="unseen">${PARTS.map((p) => `<button data-act="part:${p}" aria-pressed="${p === part}">${partLabel(p)}: ${nameOf(p, worn(look, p))}</button>`).join('')}</div>
       <p class="hint">${pad ? 'Up / down: part · Left / right: change' : 'Pick a part of your fighter'}</p>`,
      ]
    }
    case 'couch':
      return ['', local(info.couch!, pad)]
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
    case 'loading':
      return [
        'Setting the stage',
        '<div class="progress" role="progressbar" aria-label="Loading"><i></i></div>' +
          btn('back', 'Cancel', 'back'),
      ]
    case 'lobby':
      return ['', waiting(info)]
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

// Menus that start a match with the chosen class.
const classPages = new Set<Page>(['home', 'play', 'host', 'rooms', 'learn'])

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
      <section>${page === 'home' ? '<img class="logo" src="/splotch.svg" alt="Splotch">' : title ? '<h1>' + title + '</h1>' : ''}
      <nav>${body}</nav></section>
      ${!match && classPages.has(page) ? rolePicker() : ''}
      <footer>${
        page === 'loading'
          ? ''
          : page === 'home'
            ? `<span class="points">${icon('bolt')}${data.xp} XP</span><span class="personal">${climbed()}</span>`
            : '<button data-act="back">' +
              icon('back') +
              (page === 'pause' ? 'Resume' : page === 'radio' ? 'Pause' : 'Back') +
              '</button>'
      }</footer>`
    this.buttons = [...ui.querySelectorAll<HTMLElement>('nav button, nav label')]
    this.highlight(
      page === 'keypad' && info.code.length === 5
        ? ROOM_KEYS.length + 1
        : page === 'couch' || page === 'lobby'
          ? -1
          : same
            ? Math.min(this.selected, this.buttons.length - 1)
            : 0,
    )
    if (same && page === 'bindings') ui.querySelector('nav')!.scrollTop = scroll
    const code = ui.querySelector<HTMLInputElement>('#code')
    if (code)
      code.oninput = () => {
        code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
      }
  }
  // How far the match has loaded, from 0 to 1.
  progress(amount: number) {
    const bar = this.page === 'loading' && ui.querySelector<HTMLElement>('.progress')
    if (!bar) return
    bar.style.setProperty('--done', String(amount))
    bar.ariaValueNow = String(Math.round(amount * 100))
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
    if (this.page === 'style') {
      if (k === 'ok') this.act('back')
      else if (k === 'up' || k === 'down') this.act(k === 'up' ? 'part-1' : 'part1')
      else if (k === 'left' || k === 'right') this.act(k === 'left' ? 'swap-1' : 'swap1')
      else this.act(k)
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
    if (this.page !== 'results' && (k === 'next' || k === 'prev' || k === 'left' || k === 'right')) {
      if (classPages.has(this.page)) this.act(k === 'right' || k === 'next' ? 'next' : 'prev')
      return
    }
    if (n) {
      const step = k === 'down' || k === 'right' || k === 'next' ? 1 : -1
      this.highlight((this.selected + step + n) % n)
      if (this.page === 'results' || this.page === 'bindings' || this.page === 'options')
        this.buttons[this.selected].scrollIntoView({ block: 'nearest' })
    }
  }
}
