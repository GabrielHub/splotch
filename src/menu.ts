import { label, movement, bindings, guestMix, altMix, type Binding } from './bindings'
import { padPanel, windowsHost } from './gamepads'
import { touchActive, touchBall } from './touch'
import { deviceName, STYLES, tags, type Couch, type Picker } from './couch'
import { CREW_NAMES, matchup } from './crews.ts'
import { data, save } from './profile'
import { PARTS, label as partLabel, nameOf, price, worn, type Look, type Part } from './closet/parts'
import { icon, sigil, type Icon } from './icons'
import { BEATS } from './systems/rules'
import { RUN_WAVES, floorOf, waveInFloor } from './systems/tower'
import { songs } from './trackMeta'
import type { Finale } from './finale'
import { ROOM_KEYS, cleanName } from './roomMeta'
import type { Lobby } from './protocol'
import type { Nav } from './controls'
import { RECIPES, ELEMENTS, type Element as Hue, type Spell } from './recipes'
import type { Game, Reagent } from './model'
import { calm, count, depart, flip, play, shove, splat, stamp, wiping } from './motion'
const ui = document.querySelector<HTMLElement>('#ui')!
const notice = document.querySelector<HTMLElement>('#notice')!
let timeout = 0
export function notify(message: string) {
  clearTimeout(timeout)
  if (notice.classList.contains('show')) shove(notice, 0, 0.5)
  notice.textContent = message
  notice.classList.add('show')
  timeout = window.setTimeout(() => notice.classList.remove('show'), 2400)
}
export type Page =
  | 'home'
  | 'play'
  | 'versus'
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
export const RIVALS = ['Drip', 'Blitz', 'Slash']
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
const audio = () => btn('audio', 'Audio', undefined, data.sound ? '' : 'Muted')
function volume(key: 'musicVolume' | 'effectsVolume', label: string) {
  return `<label class="row"><span>${label}</span><input type="range" aria-label="${label}" id="${key}" min="0" max="100" step="5" value="${data[key]}" style="--fill:${data[key]}%"><em>${data[key]}%</em></label>`
}
// One row for the whole songbook. Left and right turn the page.
const soundtrack = () =>
  `<button class="row" data-act="track:next" id="soundtrack"><span>Song</span><em><i data-act="track:back">${icon('left')}</i><b>${data.track === 'shuffle' ? 'Shuffle' : songs[data.track].name}</b><i>${icon('right')}</i></em></button>`
const iconBar = () =>
  `<aside><button data-act="pads" id="padMini">Connect pad</button><button data-act="trailer" class="chip" aria-label="Trailer" title="Trailer">${icon('film')}<kbd>X</kbd><span>Trailer</span></button>${square('sound', data.sound ? 'sound' : 'mute', data.sound ? 'Mute' : 'Unmute')}${square('screen', 'screen', 'Full screen')}</aside>`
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
  const { fighter, ready, device } = seat
  const act = 'seat' + i
  const keys = device === 'keys' ? movement() : device === 'arrows' ? 'Arrows' : deviceName(device)
  const confirm = device === 'keys' ? 'Space' : device === 'arrows' ? 'Enter' : 'A'
  const drop = i
    ? `<button data-act="${act}:drop" aria-label="Remove P${i + 1}">${icon('close')}</button>`
    : ''
  return stand(
    i,
    ready,
    keys + drop,
    customizer(act, fighter, seat, ready) + readyButton(act, ready, confirm),
    c.hue(i),
    c.mode === 'pvp' ? hues(act, seat) : '',
  )
}
const readyButton = (act: string, ready: boolean, key: string) =>
  `<button class="set" data-act="${act}:ok" aria-pressed="${ready}">${ready ? icon('check') + 'Ready!' : (key ? `<kbd>${key}</kbd> ` : '') + 'Ready'}</button>`
// The four colors of Versus. Wearing the same one makes a team.
const hues = (act: string, { crew, row }: Picker) =>
  `<div class="hues${row === 'team' ? ' picking' : ''}" role="group" aria-label="Team color"><small>Team</small>${tags.map((c, k) => `<button data-act="${act}:team:${k}" style="--hue:${c}" aria-pressed="${k === crew}" aria-label="${CREW_NAMES[k]}"></button>`).join('')}</div>`
const stand = (i: number, ready: boolean, who: string, body: string, color = tags[i], team = '') =>
  `<div class="lane${ready ? ' ready' : ''}" style="--tag:${color}" role="group" aria-label="P${i + 1}">
    <header><b>P${i + 1}</b><span>${who}</span>${team}</header>${body}</div>`
const styleIcons: Record<Picker['style'], Icon> = {
  avatar: 'helmet',
  face: 'visor',
  gear: 'shirt',
  accessory: 'cape',
  skin: 'paint',
  tint: 'brush',
  finish: 'finish',
  charm: 'charm',
}
// Keep Class and Weapon in view while the last row follows the selected part.
function customizer(act: string, look: Look, { row, style }: Picker, ready: boolean) {
  if (ready) return `<p class="class">${look.role} · ${nameOf('weapon', worn(look, 'weapon'))}</p>`
  const piece = (field: 'class' | Part, active: boolean) => {
    const label = field === 'class' ? 'Class' : field === 'skin' ? 'Suit paint' : partLabel(field)
    const name = field === 'class' ? look.role : nameOf(field, worn(look, field))
    const target = act + ':' + field
    const arrow = (dir: 'left' | 'right') =>
      `<button data-act="${target}:${dir}" aria-label="${dir === 'left' ? 'Previous' : 'Next'} ${label}">${icon(dir)}</button>`
    return `<div class="piece${active ? ' picking' : ''}">${arrow('left')}
      <button data-act="${target}" aria-pressed="${active}"><small>${label}</small> <em>${name}</em></button>
      ${arrow('right')}</div>`
  }
  const tabs = STYLES.map((part) => {
    const title = partLabel(part) + ' · ' + nameOf(part, look[part])
    return `<button data-act="${act}:${part}:focus" title="${title}" aria-label="${title}" aria-pressed="${style === part}">${icon(styleIcons[part])}</button>`
  })
  return (
    piece('class', row === 'class') +
    piece('weapon', row === 'weapon') +
    `<div class="styles" role="group" aria-label="Appearance">${tabs.join('')}</div>` +
    piece(style, row === 'style')
  )
}
const sides = (crews: number[]) => `<p class="sides"><b>${matchup(crews)}</b></p>`
// Everyone in an online room. You change your own fighter while you wait.
function waiting({ id, lobby, ready, wins, pad, mine: selection }: Info) {
  const { code, mode, difficulty, host, players } = lobby!
  const versus = mode === 'pvp'
  const crews = players.map((p, i) => (p.id === id ? selection.crew : (p.crew ?? i)))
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
          ? readyButton('mine', set, pad ? 'A' : touchActive() ? '' : 'Enter')
          : `<p class="set">${set ? 'Ready!' : p.id === host ? 'Host' : 'Getting ready'}</p>`
    return stand(
      i,
      set,
      p.name + (mine ? ' · You' : '') + won,
      (mine ? customizer('mine', data, selection, set) : `<p class="class">${p.role}</p>`) + mark,
      versus ? tags[crews[i]] : tags[i],
      versus && mine ? hues('mine', selection) : '',
    )
  })
  const done = id === host ? 'start' : 'ready'
  return `<button class="mode" data-act="copy"><small>${mode === 'pvp' ? 'Versus' : 'Horde · ' + difficulty} · Room</small><span class="code">${code}</span> ${icon('copy')}</button>${versus && players.length > 1 ? sides(crews) : ''}
    <div class="lineup">${lanes.join('')}</div>
    <p class="hint">${
      pad
        ? `↑ ↓ Select · ← → Change · LB / RB Class · A ${done} · B Leave · X Copy invite`
        : touchActive()
          ? 'Tap a part, then use its arrows'
          : `↑ ↓ Select · ← → Change · Q / E Class · Enter ${done}`
    }</p>`
}
function local(c: Couch, pad: boolean) {
  const shared = c.find('keys') >= 0 && c.find('arrows') >= 0
  // Every choice is on show, so nobody has to walk past three to find the fourth.
  const pick = (to: string, on: boolean) =>
    `<button data-act="mode:${to}" aria-pressed="${on}">${to === 'pvp' ? 'Versus' : to}</button>`
  const horde = c.mode === 'horde'
  return `<div class="mode modes" role="group" aria-label="Mode"><small>Horde</small>${(['easy', 'normal', 'hard'] as const).map((d) => pick(d, horde && data.difficulty === d)).join('')}<small>or</small>${pick('pvp', !horde)}</div>${!horde && c.seats.length > 1 ? sides(c.seats.map((s) => s.crew)) : ''}
    <div class="lineup">${[0, 1, 2, 3].map((i) => lane(c, i)).join('')}</div>
    <p class="hint">${
      pad
        ? '↑ ↓ Select · ← → Change · LB / RB Class · B Leave · X Mode · Menu Start'
        : shared
          ? `${label('up')} / ${label('down')} or ↑ ↓ Select · ${label('left')} / ${label('right')} or ← → Change`
          : '↑ ↓ Select · ← → Change · Q / E Class · K Join keyboard 2'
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
  // Whether a controller or phone here can vibrate.
  vibrates: boolean
  book: number
  couch?: Couch
  finale?: Finale
  wins: (id: string) => number
  look: Look
  part: Part
  // Your picker in a private room and the colors against bots.
  mine: Picker
  crews: number[]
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
          btn('versus', 'Versus', 'pvp', 'Fight bots') +
          btn('friends', 'Friends', 'friends', 'Couch or online') +
          difficulty(),
      ]
    case 'versus':
      return [
        'Versus',
        btn('pvp', 'Fight', 'play', matchup(info.crews)) +
          info.crews
            .map(
              (crew, i) =>
                `<button class="row crew" data-act="crew${i}" style="--hue:${tags[crew]}"><span><i class="hue"></i>${i ? RIVALS[i - 1] : 'You'}</span><em>${CREW_NAMES[crew]}</em></button>`,
            )
            .join('') +
          '<p class="hint">Same color, same team</p>',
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
          soundtrack() +
          '<p class="playing" id="playing"></p>',
      ]
    case 'bindings':
      return [
        'Keyboard',
        '<p>Pick an action, then press its new key. Esc cancels.</p><strong>Keyboard 1 + mouse</strong>' +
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
          (info.vibrates
            ? btn(
                'vibration',
                'Vibration',
                undefined,
                { full: 'Full', light: 'Light', off: 'Off' }[data.vibration],
              )
            : '') +
          btn(
            'quality',
            'Resolution',
            undefined,
            { auto: 'Auto', ultra: 'Ultra', low: 'Low' }[data.quality],
          ) +
          numbers() +
          btn('pads', 'Controller test') +
          btn('screen', 'Full screen'),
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

// How far a page is from the fight or the title, so leaving one knows whether
// it goes deeper or backs out.
const depth: Partial<Record<Page, number>> = {
  home: 0,
  friends: 2,
  versus: 2,
  guide: 2,
  audio: 2,
  bindings: 2,
  pads: 2,
  host: 3,
  couch: 3,
  rooms: 3,
  recipes: 3,
  tips: 3,
  keypad: 4,
  joining: 5,
  loading: 5,
  lobby: 5,
}
// Which way a control turns the value beside it.
const turn = (act: string) => (/(prev|left|back|-1|up)$/.test(act) ? -1 : 1)
// What each control says now, to spot the ones a press just changed.
const readout = () =>
  new Map([...ui.querySelectorAll<HTMLElement>('[data-act]')].map((el) => [el.dataset.act!, el.textContent]))

export class Menu {
  page: Page = 'home'
  private selected = 0
  private buttons: HTMLElement[] = []
  private ready = 0
  private pressed = ''
  private act: (action: string) => void
  constructor(act: (action: string) => void) {
    this.act = act
    ui.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')
      if (!btn) return
      this.pressed = btn.dataset.act!
      if (btn.classList.contains('row')) {
        const box = btn.getBoundingClientRect()
        // A key or a pad presses the middle of the row.
        const aimed = e.detail > 0
        splat(
          aimed ? e.clientX : box.x + box.width * 0.82,
          aimed ? e.clientY : box.y + box.height / 2,
          'var(--pink)',
        )
      }
      this.act(this.pressed)
      this.pressed = ''
    })
    ui.addEventListener('input', (e) => {
      const input = e.target
      if (!(input instanceof HTMLInputElement) || input.type !== 'range') return
      input.nextElementSibling!.textContent = input.value + '%'
      input.style.setProperty('--fill', input.value + '%')
      this.act('volume:' + input.id + ':' + input.value)
    })
    const highlight = (e: Event) => {
      const i = this.buttons.indexOf((e.target as HTMLElement).closest<HTMLElement>('button,label')!)
      if (i >= 0) this.highlight(i)
    }
    // Rows slide in under a mouse that is resting. Only one that moves picks,
    // even when it never leaves the row it woke up on.
    let rest = ''
    const steer = (e: PointerEvent) => {
      const at = e.clientX + ',' + e.clientY
      if (at === rest) return
      rest = at
      const row = (e.target as Element | null)?.closest?.('button,label')
      if (row && row !== this.buttons[this.selected]) highlight(e)
    }
    addEventListener('pointerover', steer, { capture: true })
    addEventListener('pointermove', steer, { capture: true })
    ui.addEventListener('focusin', highlight)
    ui.addEventListener('focusout', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.id === 'nickname') {
        data.name = cleanName(e.target.value)
        e.target.value = data.name
        save()
      }
    })
  }
  private highlight(i: number, moved = true) {
    const last = this.buttons[this.selected]
    const from = moved && this.selected !== i && last?.classList.contains('active') ? last : undefined
    this.selected = i
    this.buttons.forEach((b, index) => b.classList.toggle('active', index === i))
    const to = this.buttons[i]
    if (!from || !to?.classList.contains('row') || !from.classList.contains('row')) return
    // One slab of ink jumps from row to row, stretched by the speed.
    const a = from.getBoundingClientRect()
    const b = to.getBoundingClientRect()
    const dx = a.x - b.x
    const dy = a.y - b.y
    const stretch = Math.min(0.9, (Math.abs(dy) / b.height) * 0.45)
    for (const pseudoElement of ['::before', '::after'])
      play(
        to,
        [
          { translate: `${dx}px ${dy}px`, scale: '1' },
          { translate: `${dx * 0.4}px ${dy * 0.4}px`, scale: `0.98 ${1 + stretch}`, offset: 0.3 },
          { translate: `0 ${-dy * 0.07}px`, scale: '1.015 0.9', offset: 0.62 },
          { translate: '0 0', scale: '1' },
        ],
        { duration: 170, pseudoElement },
      )
  }
  // Called while the old page is still up, before anything about it changes.
  leave(next: Page) {
    const over = ui.classList.contains('overlay')
    // The curtain covers every way out of the results.
    if (next === this.page || this.page === 'fight' || wiping() || ui.classList.contains('finale')) return
    const level = (page: Page) => depth[page] ?? 1
    depart(ui, next === 'fight' && over ? 'resume' : level(next) < level(this.page) ? 'back' : 'in')
  }
  // Answers a press on the page that stays: the value that changed turns over
  // and a fighter who joins or gets ready lands.
  private react(before: Map<string, string | null>, lanes: string[]) {
    for (const el of ui.querySelectorAll<HTMLElement>('[data-act]')) {
      const act = el.dataset.act!
      const old = before.get(act)
      if (act === this.pressed && !el.classList.contains('row') && el.querySelector('.icon'))
        shove(el, turn(act) * 0.28)
      if (old === undefined || old === el.textContent) continue
      flip(el.querySelector(':scope > em') ?? el, turn(this.pressed))
    }
    ui.querySelectorAll('.lane').forEach((lane, i) => {
      const old = lanes[i] ?? ''
      if (old === lane.className) return
      if (lane.classList.contains('ready')) stamp(lane.querySelector('.set'), 1.8, 280)
      else if (old.includes('open')) stamp(lane, 1.25, 280)
    })
  }
  render(page: Page, info: Info) {
    const scroll = ui.querySelector('nav')?.scrollTop ?? 0
    const same = this.page === page && ui.classList.contains(page)
    this.page = page
    const finale = page === 'results' && !!info.finale
    const before = same ? readout() : undefined
    const lanes = same ? [...ui.querySelectorAll('.lane')].map((lane) => lane.className) : []
    const typed = ui.querySelector('.padcode')?.textContent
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
      false,
    )
    if (before) this.react(before, lanes)
    else {
      ui.querySelectorAll<HTMLElement>('nav > *').forEach((el, i) => el.style.setProperty('--i', String(i)))
      if (finale) this.tally()
    }
    const letters = ui.querySelector('.padcode')
    if (same && letters?.textContent !== typed) stamp(letters, 1.12, 180)
    if (same && page === 'bindings') ui.querySelector('nav')!.scrollTop = scroll
    const code = ui.querySelector<HTMLInputElement>('#code')
    if (code)
      code.oninput = () => {
        code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
      }
  }
  // The song that Shuffle has come to.
  playing(title: string) {
    const line = ui.querySelector('#playing')
    const text = title && data.track === 'shuffle' ? 'Playing ' + title : ''
    if (line && line.textContent !== text) line.textContent = text
  }
  // How far the match has loaded, from 0 to 1.
  progress(amount: number) {
    const bar = this.page === 'loading' && ui.querySelector<HTMLElement>('.progress')
    if (!bar) return
    bar.style.setProperty('--done', String(amount))
    bar.ariaValueNow = String(Math.round(amount * 100))
  }
  // The result screen adds itself up, then the headline takes a splash.
  private tally() {
    ui.querySelectorAll<HTMLElement>('.tally dd').forEach((el, i) => count(el, 620, 420 + i * 110))
    ui.querySelectorAll<HTMLElement>('.board [data-count]').forEach((el, i) => count(el, 560, 480 + i * 70))
    const xp = ui.querySelector<HTMLElement>('.xp b')
    if (xp) count(xp, 900, 700)
    if (calm.matches) return
    const word = ui.querySelector<HTMLElement>('h1 em') ?? ui.querySelector<HTMLElement>('h1 span')
    setTimeout(() => {
      if (!word?.isConnected) return
      const box = word.getBoundingClientRect()
      // It may still be flattened by its landing, so go by its resting width.
      const right = box.x + (box.width + word.offsetWidth) / 2
      splat(right, box.y + box.height * 0.25, 'var(--splash, var(--yellow))', 15)
    }, 330)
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
      } else if (this.buttons[this.selected].id === 'soundtrack')
        this.act(k === 'left' || k === 'prev' ? 'track:back' : 'track:next')
      return
    }
    if (this.page === 'style') {
      this.pressed = { left: 'swap-1', right: 'swap1', up: 'part-1', down: 'part1' }[k as string] ?? k
      if (k === 'ok') this.act('back')
      else if (k === 'up' || k === 'down') this.act(k === 'up' ? 'part-1' : 'part1')
      else if (k === 'left' || k === 'right') this.act(k === 'left' ? 'swap-1' : 'swap1')
      else this.act(k)
      this.pressed = ''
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
      if (classPages.has(this.page)) {
        this.pressed = k === 'right' || k === 'next' ? 'next' : 'prev'
        this.act(this.pressed)
        this.pressed = ''
      }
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
