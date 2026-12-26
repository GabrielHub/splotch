import { label, movement, bindings, guestMix, altMix, type Binding } from './bindings'
import { padPanel, windowsHost } from './gamepads'
import { touchActive, touchBall } from './touch'
import { deviceName, nextField, tags, type Couch, type Field, type Picker } from './couch'
import { WEAPONS } from './wardrobe.ts'
import { CREW_NAMES, matchup } from './crews.ts'
import { data, save } from './profile'
import { PARTS, label as partLabel, nameOf, price, worn, type Look, type Part } from './closet/parts'
import { icon, sigil, type Icon } from './icons'
import { BEATS } from './systems/rules'
import { RUN_WAVES, floorOf, waveInFloor } from './systems/tower'
import { nameOfStage, type Choice } from './systems/venues.ts'
import { songs } from './trackMeta'
import type { Finale } from './finale'
import { ROOM_KEYS, cleanName } from './roomMeta'
import type { Lobby } from './protocol'
import type { Nav } from './controls'
import {
  RECIPES,
  ELEMENTS,
  FINISHERS,
  COMBO_SECONDS,
  setupFor,
  type Element as Hue,
  type Reaction,
  type Spell,
} from './recipes'
import type { Game, Player, Reagent } from './model'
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
// One row for a whole list. Left and right turn the page.
const turner = (act: string, word: string, value: string, id = act) =>
  `<button class="row turner" data-act="${act}:next" id="${id}"><span>${word}</span><em><i data-act="${act}:back">${icon('left')}</i><b>${value}</b><i>${icon('right')}</i></em></button>`
const soundtrack = () =>
  turner('track', 'Song', data.track === 'shuffle' ? 'Shuffle' : songs[data.track].name, 'soundtrack')
// The stage somebody settled on. The shuffle keeps its next one to itself.
const stageName = (pick: Choice) =>
  pick === 'shuffle' ? 'Shuffle' : nameOfStage(pick === 'court' ? undefined : pick)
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
   <p>Load up to two colors, then cast. Hold to charge. Four slots take one color only.</p>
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
    ['Combo', 'Cast Water, then Fire on the pool for Steam. Follow with heavy Spark + Growth for Supernova.'],
    [
      'Careful',
      'Three colors backfire. Fill four slots with just one color. A red cross warns of friendly fire.',
    ],
    ['Move', 'Dash is ready when the circle by your HP is yellow. Break gates or dash across craters.'],
    ['Horde', 'A foe’s badge is its weakness. Mark it, then hit it with another element to crack armor.'],
  ]
  return `<dl class="tipList">${list.map(([word, text]) => `<dt>${word}</dt><dd>${text}</dd>`).join('')}</dl>${wheel()}`
}
const all = Object.keys(RECIPES) as Spell[]
const duds = all.filter((k) => RECIPES[k].dud && k.length === 3)
const pairs = Object.keys(FINISHERS) as Reaction[]
const triples = all.filter((k) => k.length === 3 && !RECIPES[k].dud && k !== 'ink')
// A combo's four-letter ID is never a recipe. Show its setup and follow-ups.
const pages = [
  {
    tab: 'Basics',
    spells: ELEMENTS.flatMap((k) => [k, (k + k) as Spell]),
    hint: 'Cast a single color or double it. Empty slots fire Pulse.',
  },
  {
    tab: 'Basics',
    spells: pairs,
    hint: 'Load both colors for one spell. Cast them separately on the same spot for a reaction that opens a combo.',
  },
  ...[0, 8].map((start) => ({
    tab: '3 slots',
    spells: triples.slice(start, start + 8),
    hint: 'Load three of one color, or two of one and one of another. Order is up to you.',
  })),
  {
    tab: '4 slots',
    spells: ELEMENTS.map((k) => k.repeat(4) as Spell),
    hint: 'Fill four slots with one color. Two or four different colors cause Overload and waste your cast.',
  },
  ...pairs.map((pair) => ({
    tab: 'Combos',
    pair,
    hint: `Cast each color separately on one spot. After the reaction, use Heavy on your next cast within ${COMBO_SECONDS}s.`,
  })),
]
const tabs = [...new Set(pages.map((p) => p.tab))]
function recipes(pad: boolean, n: number) {
  const page = pages[n]
  const group = pages.filter((p) => p.tab === page.tab)
  const number = group.length > 1 ? ' · ' + (group.indexOf(page) + 1) + ' / ' + group.length : ''
  const keys = (code: Spell) => Array.from(code, (c) => ball(c as Hue, pad)).join('')
  const row = (code: Spell, spell: Spell) => {
    const { name, effect, dud } = RECIPES[spell]
    return `<div class="${dud ? 'conflict' : ''}">${keys(code)}<span><b>${name}</b><small>${effect}</small></span></div>`
  }
  function combo(pair: Reaction) {
    const [a, b] = [...setupFor(pair)] as Hue[]
    const choices = pairs.map(
      (k) =>
        `<button aria-label="${RECIPES[k].name}" aria-pressed="${k === pair}" data-act="book${pages.findIndex((p) => 'pair' in p && p.pair === k)}">${keys(k)}<em>${RECIPES[k].name}</em></button>`,
    )
    return (
      `<div class="reactionTabs">${choices.join('')}</div>
      <h2>${ball(a, pad)}${icon('arrow')}${ball(b, pad)} <strong style="color:${RECIPES[pair].color}">${RECIPES[pair].name}</strong>Next heavy</h2>` +
      Object.entries(FINISHERS[pair])
        .map(([follow, spell]) => row(follow as Spell, spell))
        .join('')
    )
  }
  const lines = 'pair' in page ? combo(page.pair) : page.spells.map((k) => row(k, k)).join('')
  const warnings =
    page.tab === '4 slots'
      ? '<h2>Three different colors? Clear!</h2>' + duds.map((k) => row(k, k)).join('')
      : ''
  return `<div class="tiers">${tabs.map((tab) => `<button class="${tab === page.tab ? 'chosen' : ''}" aria-pressed="${tab === page.tab}" data-act="book${pages.findIndex((p) => p.tab === tab)}">${tab}</button>`).join('')}</div>
  <div class="spells"><p>${page.hint}</p>${lines}${warnings}</div>
  <div class="pager">${square('book' + ((n + pages.length - 1) % pages.length), 'left', 'Previous page')}<b>${page.tab}${number}</b>${square('book' + ((n + 1) % pages.length), 'right', 'Next page')}</div>`
}
// Each fighter has one pair of arrows. The next line is also the way into
// customization, so a player who likes the default can just ready up.
const fieldName = (field: Field) =>
  field === 'team'
    ? 'Team'
    : field === 'class'
      ? 'Class'
      : field === 'accessory'
        ? 'Back item'
        : partLabel(field)

type Editor = { act: string; look: Look; at: Picker; host?: boolean }

function customizer({ act, look, at: { field, crew } }: Editor, versus: boolean) {
  const editing = field !== 'class'
  const title = fieldName(field)
  const value =
    field === 'team' ? CREW_NAMES[crew] : field === 'class' ? look.role : nameOf(field, worn(look, field))
  const next = fieldName(nextField(field, versus, 1))
  const detail = editing ? next : WEAPONS[look.role][look.weapon].name
  return `<div class="piece" role="group" aria-label="${title}">
    <button data-act="${act}:left" aria-label="Previous ${title}">${icon('left')}</button>
    <button data-act="${act}:change" aria-live="polite">${editing ? '<small>' + title + '</small>' : ''}<em>${value}</em></button>
    <button data-act="${act}:right" aria-label="Next ${title}">${icon('right')}</button>
  </div>
  <button class="detail" data-act="${act}:down" aria-label="Customize ${next}">${detail}${icon('right')}</button>`
}

function stand(
  i: number,
  who: string,
  fighter: Pick<Player, 'role' | 'weapon'>,
  ready: boolean,
  crew?: number,
  editor?: Editor,
) {
  const id = 'P' + (i + 1)
  const versus = crew !== undefined
  const active = !ready && editor
  const editing = active && active.at.field !== 'class'
  const tag =
    versus && active
      ? `<button class="number" data-act="${active.act}:team" aria-label="${id} team · ${CREW_NAMES[crew]}">${id}</button>`
      : `<b class="number">${id}</b>`
  const back = editing
    ? `<button class="toClass" data-act="${active.act}:back" aria-label="Back to class">${icon('left')}${fighter.role}</button>`
    : ''
  const mark = ready ? icon('check') + 'Ready!' : 'Ready up'
  const confirm = editor?.host
    ? '<button class="set go" data-act="launch">Start match</button>'
    : editor
      ? `<button class="set" data-act="${editor.act}:ok" aria-pressed="${ready}" aria-label="${id} ready"><span>${mark}</span></button>`
      : ready
        ? `<div class="set"><span>${mark}</span></div>`
        : ''
  const choice = active
    ? customizer(active, versus)
    : `<div class="piece"><em>${fighter.role}</em></div><div class="detail">${WEAPONS[fighter.role][fighter.weapon ?? 0].name}</div>`
  return `<div class="lane${ready ? ' ready' : editing ? ' editing' : ''}" style="--tag:${tags[crew ?? i]}" role="group" aria-label="${id}">
    <header>${tag}${who}${back}</header>${confirm}${choice}</div>`
}

function lane(c: Couch, i: number) {
  const seat = c.seats[i]
  if (!seat) {
    if (i !== c.seats.length) return '<div class="lane open"></div>'
    const first = c.find('keys') < 0 ? '<button data-act="addKeys">+ Keyboard 1</button>' : ''
    const second =
      c.find('arrows') < 0 ? '<button data-act="addGuest">+ Keyboard 2 <small>K</small></button>' : ''
    return `<div class="lane open"><b>Press A to join</b>${first}${second}</div>`
  }
  const { fighter, device, ready } = seat
  const act = 'seat' + i
  const keys = device === 'keys' ? movement() : device === 'arrows' ? 'Arrows' : deviceName(device)
  const drop = i
    ? `<button class="remove" data-act="${act}:drop" aria-label="Remove P${i + 1}">${icon('close')}</button>`
    : ''
  return stand(i, `<span>${keys}</span>${drop}`, fighter, ready, c.mode === 'pvp' ? seat.crew : undefined, {
    act,
    at: seat,
    look: fighter,
  })
}

// What the round will be: who is on which side, and where. `live` for whoever may change it.
function bill(crews: number[], pick: Choice, live: boolean, pad: boolean) {
  const name = `<small>Stage</small><em>${stageName(pick)}</em>`
  const chip = live
    ? `<button class="venue" data-act="stage:next" title="Change stage">${name}${pad ? '<i>Y</i>' : icon('right')}</button>`
    : `<b class="venue">${name}</b>`
  return `<div class="bill">${crews.length > 1 ? `<p class="sides">${matchup(crews)}</p>` : ''}${chip}</div>`
}

function lineupHint(editing: boolean, versus: boolean, confirm: string, done = 'Ready') {
  const action = editing ? 'Change' : 'Class'
  const team = versus && !editing ? '<span><b>↑</b> Team</span>' : ''
  return `<div class="lineupHint"><span><b>← →</b> ${action}</span>
    <span><b>${editing ? '↑ ↓' : '↓'}</b> Customize</span>${team}
    <span><b>${confirm === 'A' ? '<i>A</i>' : confirm}</b> ${done}</span></div>`
}

// Everyone in an online room. You change your own fighter while you wait.
function waiting({ id, lobby, ready, wins, pad, mine: selection }: Info) {
  const { code, mode, difficulty, host, players } = lobby!
  const versus = mode === 'pvp'
  const crews = players.map((p, i) => (p.id === id ? selection.crew : (p.crew ?? i)))
  const lanes = tags.map((_, i) => {
    const p = players[i]
    if (!p) return `<div class="lane open">${i === players.length ? '<b>Waiting for a friend</b>' : ''}</div>`
    const mine = p.id === id
    const set = mine ? ready : lobby!.ready.includes(p.id)
    const won = wins(p.id) ? `<em>${wins(p.id)} won</em>` : ''
    const who = `<span>${p.name}${mine ? ' · You' : p.id === host ? ' · Host' : ''}</span>${won}`
    const editor = mine ? { act: 'mine', at: selection, look: data, host: id === host } : undefined
    return stand(i, who, mine ? data : p, set, versus ? crews[i] : undefined, editor)
  })
  const done = id === host ? 'Start' : 'Ready'
  const hint =
    touchActive() && !pad ? '' : lineupHint(selection.field !== 'class', versus, pad ? 'A' : 'Enter', done)
  return `<button class="mode" data-act="copy" title="Copy invite"><small>${versus ? 'Versus' : 'Horde · ' + difficulty} · Room</small><span class="code">${code}</span> ${icon('copy')}</button>${versus ? bill(crews, lobby!.pick ?? 'shuffle', id === host, pad) : ''}
    <div class="lineup">${lanes.join('')}</div>${hint}`
}

function local(c: Couch, pad: boolean, pick: Choice) {
  const versus = c.mode === 'pvp'
  const mode = versus ? 'Versus' : `Horde <small>${data.difficulty}</small>`
  const editing = c.seats.some((s) => s.field !== 'class')
  const confirm = [
    c.find('keys') >= 0 && 'Space',
    c.find('arrows') >= 0 && 'Enter',
    c.seats.some((s) => s.device.startsWith('pad')) && 'A',
  ]
    .filter(Boolean)
    .join(' / ')
  return `<button class="mode" data-act="mode" title="Change mode or difficulty">${icon(c.mode)} ${mode} ${pad ? '<i>X</i>' : icon('right')}</button>
    ${
      versus
        ? bill(
            c.seats.map((s) => s.crew),
            pick,
            true,
            pad,
          )
        : ''
    }
    <div class="lineup">${tags.map((_, i) => lane(c, i)).join('')}</div>
    ${lineupHint(editing, versus, confirm)}`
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
  // The stage for Versus on this device.
  pick: Choice
  radio?: (g: Game) => string
  deck?: (g: Game) => string
  rule?: (g: Game) => string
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
          '<p class="hint">Same color, same team</p>' +
          `<div class="quiet">${turner('stage', 'Stage', stageName(info.pick))}</div>`,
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
      return ['', local(info.couch!, pad, info.pick)]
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
          btn('headphones', 'Headphones', undefined, data.headphones ? 'On' : 'Off') +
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
          (info.rule?.(g!) ?? '') +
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
          <p><strong>Combo</strong> Cast Water, then Fire into the pool. Follow the Steam reaction with heavy Spark + Growth for Supernova.</p>
          <h2>Three colors? Clear! · Four slots? One color!</h2>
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
      // The ready button covers the whole fighter. Only its stamp moves.
      if (el.classList.contains('set')) continue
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
      if (lane.classList.contains('ready')) stamp(lane.querySelector('.set span'), 1.22, 220)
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
              (page === 'pause'
                ? 'Resume'
                : page === 'radio'
                  ? 'Pause'
                  : page === 'lobby' || page === 'couch'
                    ? 'Leave'
                    : 'Back') +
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
  // Left and right on a row that holds a list.
  private turn(step: number) {
    const act = this.buttons[this.selected]?.dataset.act
    if (!act?.endsWith(':next')) return
    this.pressed = step < 0 ? act.replace(/next$/, 'back') : act
    this.act(this.pressed)
    this.pressed = ''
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
      } else this.turn(k === 'left' || k === 'prev' ? -1 : 1)
      return
    }
    if (this.page === 'versus' && (k === 'left' || k === 'right' || k === 'next' || k === 'prev')) {
      this.turn(k === 'left' || k === 'prev' ? -1 : 1)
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
      const pager = ui.querySelectorAll<HTMLButtonElement>('.pager button')
      pager[k === 'left' || k === 'prev' ? 0 : 1].click()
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
