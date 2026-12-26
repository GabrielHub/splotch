import { label, guestMix } from './bindings'
import { guardians, upcoming } from './floorCards'
import { FIELD_SECONDS, openings, reagent } from './alchemy'
import { EARSHOT, stationAt } from './systems/chests'
import type { Couch } from './couch'
import { allied, CREW_NAMES, crewsOf, goal, teamed } from './crews.ts'
import { affinity, isBoss, enraged } from './enemies'
import { outlined } from './lampLight'
import { isNote } from './systems/bosses/hush'
import {
  type Element as Rune,
  MAX_MIX,
  COMBO_SECONDS,
  FINISHERS,
  comboOnly,
  comboSpell,
  type Spell,
  PVP_TIME,
  form,
  type Actor,
  type Element as Hue,
  RECIPES,
  ELEMENTS,
  loaded,
  type Game,
  type GameEvent,
  type Reagent,
} from './model'
import { ball, keyOf } from './menu'
import { icon, sigil } from './icons'
import { HELLBOX } from './systems/bosses/hellbox'
import type { Boss } from './systems/bosses/kit'
import { HUSH } from './systems/bosses/hush'
import { OPEN, PLAYING, WRITING } from './systems/bosses/staff'
import { CAUGHT, GUTTER, HOLD, RISE as CLIMBING } from './systems/bosses/gutter'
import { colored, DOWN, handIndex, IN_PERSON, MAKER, stateOf } from './systems/bosses/maker'
import { BRISTLE, BURST, FLAT as SPENT, GULP, RISE } from './systems/bosses/bellows'
import { LEVEL, SENTENCE, WEIGHING, low, uneven } from './systems/bosses/verdict'
import { FLAT as FLATTENED, SWELL, isSlime } from './systems/bosses/dollop'
import * as keeper from './systems/bosses/lampblack'
import { AIM as BOWLING, FLAT, SET } from './systems/bosses/kingpin'
import { AIM as PAWING, CHARGE as RUNNING, LEAP, OVER, SNEEZE, SNUFFLE } from './systems/bosses/piggy'
import { AIM, BEACHED, UNDER } from './systems/bosses/undertow'
import { COUNTERS, MANA } from './systems/rules'
import { mods } from './systems/cards'
import { calling, canRevive, helped, isDropping, isWhole } from './systems/revive'
import { ReviveHud } from './reviveHud'
import { seatColor } from './splotch'
import { DeckHud } from './draft'
import { FLOORS, FLOOR_WAVES, floorOf, isBossWave, turnsTo, waveInFloor } from './systems/tower'
import { available } from './tutorial'
import { lessonMarkup } from './lessonHud'
import { data } from './profile'
import { arrive, calm, fling, jolt, play, shove, stamp } from './motion'
import './tutorial.css'
import { InkBar } from './inkBar'
import { heartbeat, LOW } from './heartbeat'
import { touchActive, touchMarkup, touchPalette } from './touch'
import type { World } from './world'

const view = document.querySelector<HTMLElement>('#hud')!
const get = (id: string) => document.getElementById(id)!
const qBar = (v: number) => Math.round(v * 1000) / 1000
// A mark's timer stays with the match. The pip runs its own from the hit
// that set it, which is close enough to tell a player to hurry.
const fuse = [
  { transform: 'translateX(-50%) scale(1.7)', opacity: 0.4, offset: 0 },
  { transform: 'translateX(-50%) scale(1)', opacity: 1, offset: 0.06 },
  { transform: 'translateX(-50%) scale(0.76)', opacity: 0.9, offset: 1 },
]
const pop = [
  { transform: 'translateX(-50%) scale(1)', opacity: 1 },
  { transform: 'translateX(-50%) scale(2.6)', opacity: 0 },
]
const fizzle = [
  { transform: 'translateX(-50%) scale(0.76)', opacity: 0.9 },
  { transform: 'translateX(-50%) scale(0.2)', opacity: 0 },
]
// A resisted hit makes the badge jump: this is the element to bring instead.
const nudge = [
  { transform: 'translateY(-50%) scale(1)' },
  { transform: 'translateY(-50%) scale(1.9)', offset: 0.25 },
  { transform: 'translateY(-50%) scale(1.2)', offset: 0.5 },
  { transform: 'translateY(-50%) scale(1.7)', offset: 0.72 },
  { transform: 'translateY(-50%) scale(1)' },
]
// A summon's opening shot does not mark. The strike that lands later does,
// and it arrives together with its own impact.
const landed = (events: GameEvent[], hit: GameEvent) =>
  events.some((e) => e.kind === 'impact' && e.hazard && e.owner === hit.owner && e.spell === hit.spell)
const plural = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's')

// The boss bar's line for a gimmick, read from replicated state only. `fill`
// is a meter from 0 to 1, or -1 for none. `clock` is a telegraph or window
// in seconds that the caller drains against its own peak.
const line = { text: '', mode: '', fill: -1, clock: 0 }
function set(text: string, mode: string, fill = -1, clock = 0) {
  line.text = text
  line.mode = mode
  line.fill = fill
  line.clock = clock
  return line
}
function gimmickLine(boss: Actor, actors: readonly Actor[]) {
  if (boss.monolith) {
    if ((boss.brood?.sent ?? -1) >= 0) return set('Cast Steam at its jaws', 'hot')
    if (boss.monolith.rake)
      return set(
        boss.monolith.beat === 1 ? 'Claws · split lanes' : 'Crush · leave the middle',
        'danger',
        -1,
        boss.monolith.rake,
      )
  }
  if (boss.undertow) {
    const { state, clock, coils } = boss.undertow
    if (state === BEACHED) return set('Beached · attack the head', 'open', -1, clock)
    if (state === UNDER) return set('Under · leave the ring', 'danger', -1, clock)
    if (state === AIM) return set('Charge · step off the lane', 'danger', -1, clock)
    return set('Hit the glowing tail · ' + coils + ' left', '')
  }
  if (boss.hellbox) {
    const { heat, open } = boss.hellbox
    if (open > 0) return set('Cracked · attack now', 'open', -1, open)
    if (heat >= HELLBOX.hot) return set('Glowing · hit it with Water', 'hot', heat)
    return set('Heat it with Fire', '', heat)
  }
  if (boss.kingpin) {
    const { state, clock, pins } = boss.kingpin
    if (state === FLAT) return set('Down · attack now', 'open', -1, clock)
    if (state === SET) return set('Setting up again', '')
    if (state === BOWLING) return set('Bowling · hit the red ball first', 'danger', -1, clock)
    if (!pins) return set('Now bowl it over', 'hot')
    return set('Knock a ball into the pins · ' + pins + ' left', '')
  }
  if (boss.piggy) {
    const { state, clock, fill } = boss.piggy
    if (state === OVER) return set('Knocked over · attack now', 'open', -1, clock)
    if (state === PAWING || state === RUNNING) return set('Charge · step off the lane', 'danger', fill, clock)
    if (state === LEAP) return set('Leap · leave the circle', 'danger', fill, clock)
    if (state === SNEEZE) return set('Hot coins · keep moving', 'danger', fill, clock)
    if (state === SNUFFLE) return set('Inhaling · use a reaction', 'hot', fill)
    return set('Bait it into a safe', '', fill)
  }
  if (boss.gutter) {
    const { state, clock, hands, strain, shut } = boss.gutter
    if (state === CAUGHT && !shut) return set('Caught · attack now', 'open', -1, clock)
    if (state === HOLD)
      return set('Holding on · tear off ' + plural(hands, 'hand'), 'hot', 1 - (hands - strain) / GUTTER.hands)
    if (state === CLIMBING) return set('Coming up · get off the folds', 'danger', -1, clock)
    return set(state === CAUGHT ? '' : 'Under the floor · catch your breath', '')
  }
  if (boss.bellows) {
    const { state, clock, air } = boss.bellows
    if (state === SPENT) return set('Flat · attack now', 'open', -1, clock)
    if (state === BURST) return set('Loose · keep out of its way', 'danger', -1, clock)
    if (state === GULP) return set('Gulping · dash away or feed it a spell', 'danger', air, clock)
    if (state === RISE) return set('Above you · leave the ring', 'danger', air, clock)
    if (state === BRISTLE) return set('Spines · stand between the lines', 'danger', air, clock)
    if (air > 0.75) return set('Nearly full · one more push', 'hot', air)
    return set('Hit it to fill it with air', '', air)
  }
  if (boss.verdict) {
    const v = boss.verdict
    if (v.state === LEVEL) return set('Level · attack now', 'open', -1, v.clock)
    if (v.state === SENTENCE) return set('Get to the high side', 'danger', -1, v.clock)
    if (v.state !== WEIGHING || !(v.east + v.west)) return set('Raising a weight', '')
    if (!uneven(v)) return set('Level · hold it there', 'hot')
    const load = Math.max(v.east, v.west)
    return set(
      `Hit the ${low(v) ? 'left' : 'right'} pan · ${Math.abs(v.east - v.west)} to go`,
      v.clock < 5 ? 'hot' : '',
      Math.min(v.east, v.west) / load,
    )
  }
  if (boss.dollop) {
    const { state, clock, load } = boss.dollop
    if (state === FLATTENED) return set('Flat · attack now', 'open', -1, clock)
    if (state === SWELL) return set('Spitting · ' + plural(load, 'slime'), 'danger', -1, clock)
    let loose = 0
    for (let i = 0; i < actors.length; i++) if (actors[i].hp > 0 && isSlime(actors[i].kind)) loose++
    if (loose) return set('Pop the slimes · ' + loose + ' left', 'hot')
    return set('Get out from under it', '')
  }
  if (boss.lampblack) {
    const { state, clock, flare } = boss.lampblack
    if (state === keeper.CAUGHT) return set('Caught in the light · attack', 'open', -1, clock)
    if (state === keeper.SMOTHER && !boss.lampblack.lamp)
      return set('Snuffer · leave the ring', 'danger', -1, clock)
    if (state === keeper.SMOTHER) return set('Feed the lamp Fire or Spark', 'hot', flare)
    if (state === keeper.AIM) return set('Lunge · step off the lane', 'danger', -1, clock)
    if (state === keeper.GULP) return set('Every light is going out', 'danger', -1, clock)
    return set('Fight it where there is light', '')
  }
  if (boss.maker) {
    const { lean, pins, act, stamp } = boss.maker
    if (lean > 0) return set('Leaning in · attack', 'open', -1, lean)
    if (act === IN_PERSON) {
      if (stamp > 0) return set('Stamping · leave the ring', 'danger', -1, stamp)
      const full = colored(boss.maker)
      return set('Fill it with every element · ' + full + ' of 4', '', full / 4)
    }
    const wanted = MAKER.pins[act]
    let down = false
    for (let i = 0; i < 4; i++) down ||= stateOf(boss as Boss<'maker'>, i) === DOWN
    return set(
      down ? 'Hand down · hit it with its counter' : 'Pin the hands · ' + pins + ' of ' + wanted,
      down ? 'hot' : '',
      pins / wanted,
    )
  }
  if (boss.hush) {
    const { state, left, rung } = boss.hush
    if (state === OPEN) return set('Silence broken · attack', 'open', -1, left)
    let hanging = 0
    for (let i = 0; i < actors.length; i++) if (actors[i].prop && actors[i].hp > 0) hanging++
    const chord = hanging ? rung / HUSH.chord : -1
    // The bar comes first. Notes can still be hanging when the next one starts.
    if (state === WRITING) return set('Writing · find the gaps', 'danger', chord, left)
    if (state === PLAYING) return set('Playing · stay in the gaps', 'danger', chord)
    if (hanging) return set('Ring each note with its color', 'hot', chord)
    return set('Silence · hits barely land', '')
  }
  if (boss.thicket) {
    if (boss.stun && boss.exposed) return set('Limp · attack now', 'open', -1, boss.stun)
    if (boss.thicket.warn > 0) return set('Vines · run with them', 'danger', -1, boss.thicket.warn)
    let ripest = 0
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i]
      if (a.prop?.owner === boss.id && a.hp > 0 && a.prop.fill > ripest) ripest = a.prop.fill
    }
    if (!boss.thicket.pods) return set('', '')
    return set(
      plural(boss.thicket.pods, 'pod') + ' ripening · burn them',
      ripest >= 0.75 ? 'danger' : 'grow',
      ripest,
    )
  }
  if (boss.stun && boss.exposed) return set('Exposed · attack now', 'open', -1, boss.stun)
  return set('', '')
}

// Slots filled by this press drop in. The ones already loaded hold still.
const filled = (el: HTMLElement) => el.querySelectorAll(':scope > b:not(:empty)').length
function renderSlots(el: HTMLElement, queue: Hue[], pad: boolean, arrows = false) {
  let html = ''
  const held = filled(el)
  for (let i = 0; i < MAX_MIX; i++) {
    const k = queue[i]
    html += k
      ? '<b' +
        (i >= held ? ' class="fresh"' : '') +
        ' style="--color:' +
        RECIPES[k].color +
        '">' +
        (arrows ? label(guestMix[k]) : !pad && touchActive() ? ball(k, false) : keyOf(k, pad)) +
        '</b>'
      : '<b></b>'
  }
  el.innerHTML = html
}

const dashRing = (id = '') =>
  `<span class="dash" role="img" id="dash${id}"><svg class="ring" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="8" pathLength="100"/></svg>${icon('dash')}</span>`
const manaBar = (id = '') =>
  `<div class="reserve">Mana<div class="mana" role="meter" aria-label="Mana" aria-valuemin="0" aria-valuemax="${MANA.max}" id="mana${id}"></div></div>`

function gauges(id = '') {
  const meter = get('mana' + id)
  return { meter, ink: new InkBar(meter, 'mana'), dash: get('dash' + id), manaVal: -1, dashVal: -1 }
}

function updateGauges(el: ReturnType<typeof gauges>, a: Actor, cooldown: number, dt: number) {
  el.ink.set(a.mana / MANA.max)
  el.ink.tick(dt)
  const mana = Math.floor(a.mana)
  if (el.manaVal !== mana) {
    el.manaVal = mana
    el.meter.setAttribute('aria-valuenow', String(mana))
    el.meter.classList.toggle('low', mana < MANA.light)
  }
  const dash = a.hp > 0 ? Math.max(0, 100 - Math.ceil((100 * a.dashCd) / cooldown)) : 0
  if (el.dashVal !== dash) {
    el.dashVal = dash
    el.dash.style.setProperty('--progress', String(dash))
    el.dash.classList.toggle('ready', dash === 100)
    el.dash.setAttribute('aria-label', dash === 100 ? 'Dash ready' : 'Dash')
  }
}

type HudRefs = {
  damage: HTMLElement
  impact: HTMLElement
  labels: HTMLElement
  status: HTMLElement
  ascent: HTMLElement
  phase: HTMLElement
  floors: HTMLElement
  count: HTMLElement
  boss: HTMLElement
  bossName: HTMLElement
  bossLife: HTMLElement
  bossHp: HTMLElement
  bossLag: HTMLElement
  bossArmor: HTMLElement
  bossWard: HTMLElement
  swarm: HTMLElement
  gimmick: HTMLElement
  gimmickText: HTMLElement
  gimmickBar: HTMLElement
  out: HTMLElement
  outBy: HTMLElement
  outWait: HTMLElement
  outBar: HTMLElement
  hp: HTMLElement
  vitals: HTMLElement
  ink: InkBar
  gauges: ReturnType<typeof gauges>
  party: HTMLElement
  load: HTMLElement
  palette: HTMLElement
  combo: HTMLElement
  formula: HTMLElement
  slots: HTMLElement
  mix: HTMLElement
  delivery: HTMLElement
  charge: HTMLElement
  power: HTMLElement
  help: HTMLElement
  training: HTMLElement
  thumbs: HTMLElement
}

type SeatRefs = {
  seat: HTMLElement
  hp: HTMLElement
  spell: HTMLElement
  method: HTMLElement
  ink: InkBar
  gauges: ReturnType<typeof gauges>
  force: HTMLElement
  queue: HTMLElement
  hpText: string
  spellText: string
  methodText: string
  lifeVal: number
  forceVal: number
  forceBg: string
  queueSig: string
  miscast: boolean
}

type Mark = {
  node: HTMLElement
  span: HTMLElement
  bar: HTMLElement
  text: string
  // The size of the tag with its name, and whether a sign has silenced it.
  wide: number
  tall: number
  hushed: boolean
  x: number
  y: number
  hp: number
  off: boolean
  dark?: boolean
  seen: number
  // Horde monsters only: the mark it carries and the state of its plating.
  foe: boolean
  badge?: HTMLElement
  turned: boolean
  pip?: HTMLElement
  fuse?: Animation
  plate?: HTMLElement
  element?: Reagent
  struck: number
  lit: boolean
  armor: number
  ward: number
}

// 1 plated, 2 cracked, 4 exposed. Zero for a body that never wore plating.
const warded = (a: Actor) => (a.maxArmor ? (a.armor! > 0 ? 1 : 2) | (a.exposed! > 0 ? 4 : 0) : 0)

export class Hud {
  private el!: HudRefs
  private paletteItems: HTMLElement[] = []
  private linkBar: HTMLElement | null = null
  private seats: SeatRefs[] = []
  private marks = new Map<string, Mark>()
  private frame = 0
  private markMs = 0
  private rally = new ReviveHud()
  // The fallen teammate the bar is calling, instead of a spell.
  private callee?: string
  private deck = new DeckHud()
  private pageWidth = 0
  private panels: { node: HTMLElement; box?: DOMRect; over: boolean; hold: number; glass: boolean }[] = []
  private downed = false
  private wait = ''
  // Whoever landed the knockout on the local fighter.
  private killer?: string
  private pad?: boolean
  private touch = false
  private shared?: boolean
  private goal = ''
  private lastMix = ''
  private hit = 0
  private lastHurt = 0
  private damageHidden = true
  private statusHidden = false
  private bossHidden = true
  private bossHpHidden = false
  private swarmIncoming = false
  private chargeShow?: boolean
  private miscast = false
  private phaseText = ''
  private ascentText = ''
  private floorVal = -1
  private countText = ''
  private bossNameText = ''
  private bossKind?: Actor['kind']
  private swarmText = ''
  private hpText = ''
  private mixText = ''
  private deliveryText = ''
  private opened: Partial<Record<Rune, Spell>> = {}
  private combo?: Spell
  private selected?: Spell
  private slotsSig = ''
  private bossHpVal = -1
  private bossArmorVal = -1
  private bossWard = -1
  private gimmickText = ''
  private gimmickMode = ''
  private gimmickVal = -2
  private gimmickPeak = 0
  private hpVal = -1
  private fired = new Set<string>()
  private staged = false
  private felling?: Animation
  private powerVal = -1
  private linkBarVal = -1
  private lastUnlocked = -1

  refreshKeys() {
    this.pad = undefined
    this.slotsSig = ''
    for (let i = 0; i < this.seats.length; i++) this.seats[i].queueSig = ''
  }

  begin() {
    this.marks.clear()
    this.seats.length = 0
    this.paletteItems.length = 0
    this.linkBar = null
    this.frame = 0
    this.pad = undefined
    this.touch = false
    this.shared = undefined
    this.goal = this.lastMix = ''
    this.staged = false
    this.felling = undefined
    this.fired.clear()
    this.hit = 0
    this.lastHurt = 0
    this.damageHidden = true
    this.statusHidden = false
    this.bossHidden = true
    this.bossHpHidden = false
    this.swarmIncoming = false
    this.chargeShow = undefined
    this.miscast = false
    this.phaseText =
      this.ascentText =
      this.countText =
      this.bossNameText =
      this.swarmText =
      this.hpText =
      this.mixText =
      this.deliveryText =
      this.slotsSig =
        ''
    this.bossKind = undefined
    this.bossArmorVal = this.bossWard = this.floorVal = -1
    this.gimmickText = this.gimmickMode = ''
    this.gimmickVal = -2
    this.gimmickPeak = 0
    this.bossHpVal = this.hpVal = this.powerVal = this.linkBarVal = -1
    this.lastUnlocked = -1
    view.innerHTML = `<div class="damage" hidden></div><div id="labels"></div><div id="impact" hidden></div>
    <div id="ascent" role="status" hidden></div>
    <div id="deck" hidden></div>
    <div id="status"><div id="phase"></div><div id="floors" hidden>${'<i></i>'.repeat(FLOORS)}</div><div id="count"></div></div><div id="boss" hidden><b id="bossName"></b><em id="bossWard"></em><i id="bossArmor" hidden></i><div id="bossLife"><u class="lag"></u><i id="bossHp"></i></div><div id="swarm"></div><div id="gimmick" hidden><span></span><s><i></i></s></div></div>
    <div id="vitals"><header><strong id="hp"></strong>${dashRing()}</header><div class="life" id="life"></div>${manaBar()}</div>
    <div id="party"></div>
    <div id="load"><div id="combo" hidden></div><div id="palette"></div><div id="formula"><div class="slots" id="slots"></div><div class="delivery"><div id="mix"></div><small id="delivery"></small></div></div><div id="charge"><i id="power"></i></div></div>
    <div id="out" role="status" hidden><strong>Knocked out</strong><span></span><b></b><s hidden><i></i></s></div>
    <div id="help"></div><div id="training" role="status"></div>
    <button id="stop" aria-label="Pause">${icon('pause')}</button>${touchMarkup}`
    this.rally.begin()
    this.callee = this.combo = this.selected = undefined
    this.deck.begin()
    this.el = {
      damage: view.firstElementChild as HTMLElement,
      impact: get('impact'),
      labels: get('labels'),
      status: get('status'),
      ascent: get('ascent'),
      phase: get('phase'),
      floors: get('floors'),
      count: get('count'),
      boss: get('boss'),
      bossName: get('bossName'),
      bossLife: get('bossLife'),
      bossHp: get('bossHp'),
      bossLag: get('bossLife').firstElementChild as HTMLElement,
      bossArmor: get('bossArmor'),
      bossWard: get('bossWard'),
      swarm: get('swarm'),
      gimmick: get('gimmick'),
      gimmickText: get('gimmick').firstElementChild as HTMLElement,
      gimmickBar: get('gimmick').querySelector('i')!,
      out: get('out'),
      outBy: get('out').querySelector('span')!,
      outWait: get('out').querySelector('b')!,
      outBar: get('out').querySelector('s')!,
      hp: get('hp'),
      vitals: get('vitals'),
      ink: new InkBar(get('life'), 'life'),
      gauges: gauges(),
      party: get('party'),
      load: get('load'),
      palette: get('palette'),
      combo: get('combo'),
      formula: get('formula'),
      slots: get('slots'),
      mix: get('mix'),
      delivery: get('delivery'),
      charge: get('charge'),
      power: get('power'),
      help: get('help'),
      training: get('training'),
      thumbs: get('thumbs'),
    }
    this.panels = [this.el.vitals, get('load'), get('help')].map((node) => ({
      node,
      over: false,
      hold: 0,
      glass: false,
    }))
  }

  events(events: GameEvent[], self: string) {
    let linked: string | undefined
    this.rally.events(events, (id) => id === self || (!!this.shared && /^p\d$/.test(id)))
    for (let i = 0; i < events.length; i++) {
      const e = events[i]
      // An arc announces its target just before it lands there.
      if (e.kind === 'chain') linked = e.target
      if (e.kind === 'cast' || e.kind === 'dud' || (e.kind === 'recall' && !e.small)) this.fired.add(e.owner)
      if (e.kind === 'death' && e.target === self) this.killer = e.owner
      if (e.kind === 'hit') {
        const mark = e.target && this.marks.get(e.target)
        if (mark) {
          mark.struck = this.frame + 1
          // The same element again relights the fuse, as it renews the mark.
          // An arc or a summon's opening shot does neither.
          if (
            mark.element &&
            e.target !== linked &&
            reagent(e.spell) === mark.element &&
            (!RECIPES[e.spell].summon || landed(events, e))
          )
            mark.lit = true
          if (e.resist) mark.turned = true
        }
        linked = undefined
        if (e.target === self) this.hit = 0.47
        if (this.shared && e.target?.startsWith('p')) {
          const seat = this.seats[Number(e.target.slice(1)) - 1]?.seat
          seat?.animate([{ background: e.friendly ? '#d5164f' : '#904248' }, { background: '#17141c' }], {
            duration: 350,
          })
        }
      }
    }
  }

  // Knocked out, the spell bar has nothing to offer. In its place goes who did
  // it, whose fight is on screen and when it is time to get up again.
  private fallen(g: Game, me: Actor, couch?: Couch) {
    const down = !couch && me.hp <= 0 && g.phase === 'playing' && g.mode !== 'training'
    const el = this.el
    if (this.downed !== down) {
      this.downed = down
      el.out.hidden = !down
      view.classList.toggle('downed', down)
      if (down) {
        const by = g.actors.find((a) => a.id === this.killer && a !== me)
        el.outBy.textContent = by ? 'by ' + by.name : ''
        stamp(el.out, 1.4, 260)
      }
      this.killer = undefined
      this.wait = ''
    }
    if (!down) return
    // The camera frames every teammate still standing.
    const up = g.actors.filter((a) => a.kind === 'player' && !a.bot && a.hp > 0)
    const seen = up.length > 1 ? 'your team' : up[0]?.name
    const back = canRevive(g, me)
    const home = g.mode === 'pvp' && !isDropping(me) ? ' · Back in ' + Math.ceil(me.respawn) : ''
    if (back) (el.outBar.firstElementChild as HTMLElement).style.transform = `scaleX(${me.charge.toFixed(3)})`
    el.outBar.hidden = !back || isDropping(me)
    const wait = back
      ? (isDropping(me)
          ? 'Steer your landing'
          : isWhole(me)
            ? 'Ready! Waiting for a call'
            : helped(g, me)
              ? 'Coming together fast'
              : 'Crawl to a teammate') + home
      : g.mode === 'pvp'
        ? 'Back in ' + Math.ceil(me.respawn)
        : 'Back when the wave is clear' + (seen ? ' · Watching ' + seen : '')
    if (this.wait === wait) return
    if (this.wait && g.mode === 'pvp' && !back) stamp(el.outWait, 1.2, 200)
    this.wait = wait
    el.outWait.textContent = wait
  }

  // A reaction turns the palette into four single-color finishers. Print
  // the two pairs above them, with a fuse that waits during hitstop.
  private finishers(g: Game, me: Actor) {
    const pair = me.combo
    const strip = this.el.combo
    if (this.combo !== pair) {
      this.combo = pair
      strip.hidden = !pair
      this.el.palette.classList.toggle('finishing', !!pair)
      if (pair) {
        const choices = Object.entries(FINISHERS[pair]).filter(([code]) => code.length === 2)
        strip.style.setProperty('--accent', RECIPES[pair].color)
        strip.innerHTML =
          '<strong>' +
          RECIPES[pair].name +
          ' · Heavy</strong>' +
          choices
            .map(
              ([code, result]) =>
                '<span>' +
                Array.from(code, (k) => ball(k as Rune, !!this.pad)).join('') +
                RECIPES[result].name +
                '</span>',
            )
            .join('') +
          '<i></i>'
        if (!this.busy) stamp(strip, 1.12, 180)
      }
    }
    if (pair) {
      const left = Math.max(0, (me.comboUntil! - g.time) / COMBO_SECONDS)
      strip.style.setProperty('--remaining', String(qBar(left)))
    }
  }

  // Each color names the reaction it would set off on the foe in front, or on
  // the ground under it, so a chain can be read before it is cast.
  private hints(g: Game, me: Actor) {
    let target: Actor | undefined,
      best = Infinity
    for (const a of g.actors) {
      if (a === me || a.hp <= 0 || a.prop || (a.kind === 'player' && allied(g, me, a))) continue
      const dx = a.x - me.x,
        dz = a.z - me.z
      const d = Math.hypot(dx, dz)
      if (d > 13) continue
      const ahead = (dx * me.dx + dz * me.dz) / Math.max(0.01, d)
      const score = a.id === me.lock ? -1 : d + 9 * (1 - ahead)
      if (score < best) {
        best = score
        target = a
      }
    }
    const open = me.hp > 0 && !me.combo ? openings(g, target, target) : {}
    this.finishers(g, me)
    for (const item of this.paletteItems) {
      const rune = item.dataset.k as Rune
      const reaction = me.combo ? comboSpell(me.combo, rune) : open[reagent(rune)!]
      if (this.opened[rune] === reaction) continue
      this.opened[rune] = reaction
      const name = item.querySelector('small')
      if (name) name.textContent = RECIPES[reaction ?? rune].name
      item.classList.toggle('opens', !!reaction)
      item.style.setProperty('--opens', reaction ? RECIPES[reaction].color : '')
    }
    const selected = loaded(me)
    const element = reagent(selected)
    const next = element && open[element]
    const mate = calling(g, me)
    const text = mate
      ? 'Call back ' + mate.name
      : RECIPES[selected].name + (next ? ' → ' + RECIPES[next].name : '')
    if (this.mixText !== text) {
      this.mixText = text
      this.el.mix.textContent = text
    }
  }

  private party(couch: Couch, g: Game, dt: number) {
    const el = this.el.party
    if (this.seats.length === 0) {
      el.innerHTML = couch.seats
        .map(
          (_, i) =>
            `<div style="--tag:${seatColor(g, 'p' + (i + 1))}" class="seat"><header><b>P${i + 1}</b><span id="hp${i}"></span>${dashRing(String(i))}<em id="spell${i}"></em></header><div class="stamina" id="life${i}"></div>${manaBar(String(i))}<div class="hand"><div class="slots" id="queue${i}"></div><small id="method${i}"></small></div><div class="force"><i id="force${i}"></i></div></div>`,
        )
        .join('')
      for (let i = 0; i < couch.seats.length; i++) {
        this.seats.push({
          seat: el.children[i] as HTMLElement,
          hp: get('hp' + i),
          spell: get('spell' + i),
          method: get('method' + i),
          ink: new InkBar(get('life' + i), 'life'),
          gauges: gauges(String(i)),
          force: get('force' + i),
          queue: get('queue' + i),
          hpText: '',
          spellText: '',
          methodText: '',
          lifeVal: -1,
          forceVal: -1,
          forceBg: '',
          queueSig: '',
          miscast: false,
        })
      }
    }
    for (let i = 0; i < couch.seats.length; i++) {
      const { device } = couch.seats[i]
      const seat = this.seats[i]
      const pid = 'p' + (i + 1)
      let a: Actor | undefined
      for (let j = 0; j < g.actors.length; j++) {
        if (g.actors[j].id === pid) {
          a = g.actors[j]
          break
        }
      }
      if (!a) continue
      const selected = loaded(a)
      const mate = calling(g, a)
      const mix = mate
        ? { ...RECIPES.ink, name: 'Call ' + mate.name, color: seatColor(g, mate.id) }
        : RECIPES[selected]
      const hpText =
        a.hp <= 0 ? (g.mode === 'pvp' ? Math.ceil(a.respawn) + 's' : 'Down') : Math.ceil(a.hp) + ' HP'
      if (seat.hpText !== hpText) {
        seat.hpText = hpText
        seat.hp.textContent = hpText
      }
      const spellText = mix.dud
        ? mix.name + ' · clear'
        : a.combo && !a.queue.length
          ? RECIPES[a.combo].name + ' combo'
          : mix.name
      if (seat.spellText !== spellText) {
        seat.spellText = spellText
        seat.spell.textContent = spellText
      }
      const methodText =
        a.combo && !mate && !mix.dud
          ? 'Heavy · ' + Math.ceil(a.comboUntil! - g.time) + 's'
          : a.attack && !mix.dud && !mate
            ? form(selected, a.role, a.attack)
            : ''
      if (seat.methodText !== methodText) {
        seat.methodText = methodText
        seat.method.textContent = methodText
      }
      const miscast = !!mix.dud
      if (seat.miscast !== miscast) {
        seat.miscast = miscast
        seat.seat.classList.toggle('miscast', miscast)
      }
      const lifeVal = qBar(Math.max(0, a.hp / a.maxHp))
      if (seat.lifeVal !== lifeVal) {
        const lost = seat.lifeVal - lifeVal
        if (lost > 0.015) jolt(seat.seat, Math.min(1, lost * 2.6))
        else if (seat.lifeVal >= 0 && lost < -0.04) stamp(seat.hp, 1.3)
        seat.lifeVal = lifeVal
        seat.ink.set(lifeVal, lifeVal > 0 && lifeVal < LOW)
        seat.seat.classList.toggle('low', lifeVal > 0 && lifeVal < LOW)
        seat.seat.classList.toggle('down', lifeVal <= 0)
      }
      seat.ink.tick(dt)
      updateGauges(seat.gauges, a, mods(g).dash, dt)
      const forceVal = qBar(a.charge)
      if (seat.forceVal !== forceVal) {
        seat.forceVal = forceVal
        seat.force.style.transform = 'scaleX(' + forceVal + ')'
      }
      if (seat.forceBg !== mix.color) {
        seat.forceBg = mix.color
        seat.force.style.background = mix.color
      }
      const pad = device.startsWith('pad')
      const arrows = device === 'arrows'
      const sig = (arrows ? 'g' : pad ? 'p' : touchActive() ? 't' : 'k') + a.queue.join('')
      if (seat.queueSig !== sig) {
        seat.queueSig = sig
        if (!a.queue.length) {
          if (filled(seat.queue)) fling(seat.queue, this.fired.has(pid))
        } else stamp(seat.spell, 1.2, 180)
        renderSlots(seat.queue, a.queue, pad, arrows)
      }
    }
  }

  private busy = false
  // A panel comes in from its edge, or is just there on a computer that would
  // drop frames over it.
  private slide(...from: Parameters<typeof arrive>) {
    if (!this.busy) arrive(...from)
  }
  // The panels come in from their own edges once the introduction is over.
  private enter() {
    const { status, vitals, load, help, party, training } = this.el
    for (const { ink, gauges } of [this.el, ...this.seats]) {
      ink.open()
      gauges.ink.open()
    }
    this.slide(status, '-40vw', '0')
    this.slide(vitals, '-32vw', '0', 60)
    this.slide(load, '0', '30vh', 110)
    this.slide(help, '30vw', '0', 160)
    this.slide(party, '0', '30vh', 60)
    this.slide(training, '0', '-20vh')
    this.slide(get('stop'), '16vw', '0')
    this.slide(get('deck'), '-40vw', '0', 40)
  }
  // The boss bar fills as it drops in, and tips off its nail when the boss goes.
  private boss(hidden: boolean) {
    const { boss, bossLife, bossHp, bossLag } = this.el
    this.felling?.cancel()
    this.felling = undefined
    if (!hidden) {
      boss.hidden = false
      this.slide(boss, '0', '-24vh', 80)
      play(bossLife, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
        duration: 620,
        delay: 300,
        easing: 'cubic-bezier(0.3, 0, 0.2, 1)',
        fill: 'backwards',
      })
      return
    }
    bossHp.style.transform = bossLag.style.transform = 'scaleX(0)'
    this.bossHpVal = 0
    const fall = play(
      boss,
      [
        { translate: '0 0', rotate: '0deg' },
        { translate: '0 0.5em', rotate: '4deg', offset: 0.22 },
        { translate: '0 0.3em', rotate: '3deg', offset: 0.45, easing: 'ease-in' },
        { translate: '0 115vh', rotate: '19deg' },
      ],
      { duration: 680 },
    )
    if (!fall) {
      boss.hidden = true
      return
    }
    this.felling = fall
    fall.onfinish = () => {
      boss.hidden = true
      this.felling = undefined
    }
  }

  update(g: Game, id: string, pad: boolean, world: World, dt: number, couch?: Couch) {
    let me: Actor | undefined
    let aliveEnemies = 0
    let boss: Actor | undefined
    for (let i = 0; i < g.actors.length; i++) {
      const a = g.actors[i]
      if (a.id === id) me = a
      // A boss's props never count as foes left.
      if (a.kind !== 'player' && a.hp > 0 && !a.prop) {
        aliveEnemies++
        if (isBoss(a.kind)) boss = a
      }
    }
    if (!me) return
    const el = this.el
    const cut = g.hitStop?.kind === 'smash' ? undefined : g.hitStop
    if (cut) {
      // In reduced motion the caption still explains the shared pause.
      const shot = world.cut
      el.impact.classList.toggle('still', !shot?.hit)
      view.style.setProperty('--closeup', String(qBar(shot?.strength ?? 0)))
      view.style.setProperty('--controls', String(qBar(shot?.hud ?? 1)))
    }
    if (el.impact.hidden !== !cut) {
      el.impact.hidden = !cut
      if (cut) {
        const spell = RECIPES[cut.spell]
        const label = cut.kind === 'ko' ? 'KO' : 'Combo'
        el.impact.style.setProperty('--accent', spell.color)
        el.impact.innerHTML = '<b>' + label + '</b>' + spell.name
      }
    }
    this.busy = world.resolution.busy
    const staged = g.phase !== 'intro' && !world.staging
    if (this.staged !== staged) {
      this.staged = staged
      if (staged) this.enter()
    }
    if (this.hit > 0) this.hit = Math.max(0, this.hit - dt)
    // Close to a knockout the rim of the page stays inked and beats like a heart.
    const danger = me.hp > 0 && g.phase === 'playing' ? Math.max(0, 1 - me.hp / (me.maxHp * LOW)) : 0
    const beat = calm.matches ? 0.5 : heartbeat(g.time)
    const hurt = couch ? 0 : Math.max(this.hit, danger && (0.36 + 0.34 * danger) * (0.62 + 0.38 * beat))
    if (hurt !== this.lastHurt) {
      this.lastHurt = hurt
      const hide = hurt <= 0
      if (this.damageHidden !== hide) {
        this.damageHidden = hide
        el.damage.hidden = hide
      }
      if (!hide) el.damage.style.opacity = hurt.toFixed(3)
    }
    const touch = !couch && !pad && touchActive()
    const shared = !!couch
    if (couch) this.party(couch, g, dt)
    if (this.shared !== shared) {
      this.shared = shared
      view.classList.toggle('shared', shared)
    }
    if (this.pad !== pad || this.touch !== touch) {
      this.pad = pad
      this.touch = touch
      view.classList.toggle('touch', touch)
      el.thumbs.hidden = !touch
      el.palette.innerHTML = touch
        ? touchPalette()
        : ELEMENTS.map(
            (k) =>
              '<span data-k="' + k + '">' + ball(k, pad) + '<small>' + RECIPES[k].name + '</small></span>',
          ).join('')
      this.paletteItems.length = 0
      for (let i = 0; i < el.palette.children.length; i++)
        this.paletteItems.push(el.palette.children[i] as HTMLElement)
      this.opened = {}
      if (me.combo) this.combo = undefined
      this.lastUnlocked = -1
      // The key legend is for the first few matches. After that it lives under Pause → Controls.
      el.help.hidden = data.xp >= 100 && g.mode !== 'training'
      el.help.innerHTML = pad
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
        const step = () => {
          const brief = el.training.firstElementChild as HTMLElement | null
          return (
            brief &&
            brief.dataset.stage + (brief.querySelector('.task')!.textContent === 'Complete' ? '!' : '')
          )
        }
        const last = step()
        const count = (el.training.firstElementChild as HTMLElement | null)?.dataset.count
        el.training.innerHTML = markup
        const brief = el.training.firstElementChild as HTMLElement
        const now = step()!
        // A new lesson drops in. Finishing one, or a step of one, is stamped.
        if (now.endsWith('!') && now !== last) stamp(brief.querySelector('.task'), 1.9, 300)
        else if (now !== last) brief.classList.add('fresh')
        else if (brief.dataset.count !== count) stamp(brief.querySelector('strong'), 1.16, 180)
        this.linkBar = document.getElementById('linkBar')
        this.linkBarVal = -1
      }
      if (g.tutorial.primedUntil && this.linkBar) {
        const val = qBar(Math.max(0, (g.tutorial.primedUntil - g.time) / FIELD_SECONDS))
        if (this.linkBarVal !== val) {
          this.linkBarVal = val
          this.linkBar.style.transform = 'scaleX(' + val + ')'
        }
      }
      const unlocked = available(g.tutorial.stage)
      if (this.lastUnlocked !== unlocked) {
        this.lastUnlocked = unlocked
        for (let i = 0; i < this.paletteItems.length; i++)
          this.paletteItems[i].classList.toggle('locked', i >= unlocked)
      }
    }
    const pvp = g.mode === 'pvp'
    // Before the round is called the clock already shows what it will start from.
    const timer = pvp && !staged ? PVP_TIME : Math.max(0, Math.ceil(g.timer))
    const bugs = g.swarm.length
    const exit = g.phase === 'draft' || g.phase === 'ascend'
    // Out of the way of the signs once somebody has walked up to one.
    const { draft } = g
    const reading =
      !!draft &&
      (draft.won !== undefined ||
        g.actors.some((a) => a.kind === 'player' && a.hp > 0 && stationAt(draft, a, EARSHOT) !== undefined))
    el.ascent.classList.toggle('aside', reading)
    const statusHidden = g.mode === 'training' || exit
    this.markMs = mods(g).mark * 1000
    this.deck.update(g)
    const ascentText = !exit
      ? ''
      : g.phase === 'ascend'
        ? `<b>${turnsTo(g.wave + 1) ? 'Hold on' : 'Going up'}</b>${upcoming(g).name}`
        : `<b class="sole">Floor ${floorOf(g.wave)} clear</b>`
    if (this.ascentText !== ascentText) {
      this.ascentText = ascentText
      if (el.ascent.hidden && exit) arrive(el.ascent, '0', '-20vh')
      else if (exit) shove(el.ascent, 0, 0.18, 160)
      el.ascent.hidden = !exit
      el.ascent.innerHTML = ascentText
    }
    if (this.statusHidden !== statusHidden) {
      this.statusHidden = statusHidden
      el.status.hidden = statusHidden
    }
    const climb = g.mode === 'horde' && !g.practiceBoss
    const phaseText = g.practiceBoss
      ? 'Practice'
      : pvp
        ? Math.floor(timer / 60) + ':' + String(timer % 60).padStart(2, '0') + '  ·  First to ' + goal(g)
        : climb
          ? 'Floor ' +
            floorOf(g.wave) +
            ' · ' +
            (isBossWave(g.wave)
              ? boss
                ? 'Boss'
                : 'Boss down'
              : 'Wave ' + waveInFloor(g.wave) + '/' + FLOOR_WAVES)
          : 'Wave ' + String(g.wave).padStart(2, '0')
    if (this.phaseText !== phaseText) {
      if (this.phaseText && !pvp) stamp(el.phase, 1.28, 280)
      // The last seconds of a round are counted out loud.
      else if (this.phaseText && timer <= 10) stamp(el.phase, 1.2, 200)
      this.phaseText = phaseText
      el.phase.textContent = phaseText
    }
    // The tower beside the label: floors below are climbed, the current one is lit.
    const floorVal = climb ? floorOf(g.wave) : 0
    if (this.floorVal !== floorVal) {
      this.floorVal = floorVal
      el.floors.hidden = !floorVal
      for (let i = 0; i < FLOORS; i++)
        el.floors.children[i].className = i + 1 < floorVal ? 'climbed' : i + 1 === floorVal ? 'here' : ''
    }
    let countText: string
    if (pvp) {
      countText = ''
      const teams = teamed(g)
      for (const { crew, members, kills } of crewsOf(g)) {
        if (countText) countText += '  /  '
        const mine = !couch && members.some((a) => a.id === id)
        countText +=
          (teams ? CREW_NAMES[crew] + (mine ? ' (you)' : '') : mine ? 'You' : members[0].name) +
          (couch && !teams ? ' · ' : ' ') +
          kills
      }
    } else {
      countText =
        g.phase === 'break'
          ? (isBossWave(g.wave + 1) ? 'Boss in ' : 'Next wave in ') + timer
          : boss && climb
            ? aliveEnemies + g.remaining > 1
              ? plural(aliveEnemies + g.remaining - 1, 'escort')
              : ''
            : aliveEnemies + g.remaining + bugs
              ? aliveEnemies + g.remaining + bugs + ' left'
              : 'Clear'
    }
    if (this.countText !== countText) {
      if (g.phase === 'break') stamp(el.count, timer <= 3 ? 1.4 : 1.16, 200)
      else if (pvp) stamp(el.count, 1.3)
      else shove(el.count, 0, -0.2, 140)
      this.countText = countText
      el.count.textContent = countText
    }
    const bossHidden = !boss && !bugs
    if (this.bossHidden !== bossHidden) {
      this.bossHidden = bossHidden
      this.boss(bossHidden)
    }
    if (!bossHidden) {
      el.boss.classList.toggle('fury', !!boss && enraged(boss))
      // The bar says that it is a boss, never what it is called.
      const bossName = boss ? '' : 'Clear the swarm'
      if (this.bossNameText !== bossName || this.bossKind !== boss?.kind) {
        this.bossNameText = bossName
        this.bossKind = boss?.kind
        el.bossName.textContent = bossName
        el.boss.classList.toggle('guardian-bar', !!boss)
        if (boss && isBoss(boss.kind)) el.boss.style.setProperty('--boss-ink', guardians[boss.kind])
      }
      const bossHpHidden = !boss
      if (this.bossHpHidden !== bossHpHidden) {
        this.bossHpHidden = bossHpHidden
        el.bossLife.hidden = bossHpHidden
      }
      if (boss) {
        const bossHpVal = qBar(boss.hp / boss.maxHp)
        if (this.bossHpVal !== bossHpVal) {
          const lost = this.bossHpVal - bossHpVal
          if (lost > 0.012) jolt(el.boss, Math.min(1, lost * 7))
          this.bossHpVal = bossHpVal
          el.bossHp.style.transform = el.bossLag.style.transform = 'scaleX(' + bossHpVal + ')'
        }
      }
      const ward = boss ? warded(boss) : 0
      if (this.bossWard !== ward) {
        this.bossWard = ward
        el.boss.classList.toggle('cracked', (ward & 2) > 0)
        el.boss.classList.toggle('exposed', (ward & 4) > 0)
        el.bossArmor.hidden = !ward
        el.bossWard.textContent = ward & 2 ? 'Cracked' : ward ? 'Armored' : ''
      }
      if (ward & 1) {
        const val = qBar(boss!.armor! / boss!.maxArmor!)
        if (this.bossArmorVal !== val) {
          this.bossArmorVal = val
          el.bossArmor.style.transform = 'scaleX(' + val + ')'
        }
      } else this.bossArmorVal = -1
      const incoming = boss?.brood?.sent === 0
      const tip = me.role === 'warrior' ? 'Heavy spin' : me.role === 'ranger' ? 'Double Fire' : 'Heavy mortar'
      const swarmText = incoming
        ? 'Swarm incoming'
        : bugs
          ? bugs + (bugs === 1 ? ' roach' : ' roaches') + '  ·  ' + tip
          : ''
      if (this.swarmText !== swarmText) {
        this.swarmText = swarmText
        el.swarm.textContent = swarmText
      }
      if (this.swarmIncoming !== incoming) {
        this.swarmIncoming = incoming
        el.swarm.classList.toggle('incoming', incoming)
      }
      const gim = boss ? gimmickLine(boss, g.actors) : set('', '')
      if (this.gimmickText !== gim.text) {
        this.gimmickPeak = 0
        this.gimmickText = gim.text
        el.gimmickText.textContent = gim.text
        shove(el.gimmickText, 0.5, 0, 220)
        el.gimmick.hidden = !gim.text
      }
      if (this.gimmickMode !== gim.mode) {
        this.gimmickMode = gim.mode
        el.gimmick.className = gim.mode
      }
      // A telegraph or window drains from the longest value seen since it opened.
      this.gimmickPeak = gim.clock > 0 ? Math.max(this.gimmickPeak, gim.clock) : 0
      const gimmickVal =
        gim.clock > 0 ? qBar(gim.clock / this.gimmickPeak) : gim.fill < 0 ? -1 : qBar(gim.fill)
      if (this.gimmickVal !== gimmickVal) {
        this.gimmickVal = gimmickVal
        el.gimmickBar.parentElement!.hidden = gimmickVal < 0
        if (gimmickVal >= 0) el.gimmickBar.style.transform = 'scaleX(' + gimmickVal + ')'
      }
    }
    // Swap the loadout for the respawn panel while the HUD is out of view.
    if (!cut || !world.cut?.hit || world.cut.hud === 0) this.fallen(g, me, couch)
    const hpText = me.hp > 0 ? Math.ceil(me.hp) + ' HP' : 'Down'
    if (this.hpText !== hpText) {
      this.hpText = hpText
      el.hp.textContent = hpText
    }
    const hpVal = qBar(Math.max(0, me.hp / me.maxHp))
    if (this.hpVal !== hpVal) {
      const lost = this.hpVal - hpVal
      if (lost > 0.015) jolt(el.vitals, Math.min(1, lost * 2.6))
      else if (this.hpVal >= 0 && lost < -0.04) stamp(el.hp, 1.35)
      this.hpVal = hpVal
      el.vitals.classList.toggle('low', hpVal > 0 && hpVal < LOW)
      el.vitals.classList.toggle('down', hpVal <= 0)
      el.ink.set(hpVal, hpVal > 0 && hpVal < LOW)
    }
    if (!shared) {
      el.ink.tick(dt)
      updateGauges(el.gauges, me, mods(g).dash, dt)
    }
    const key = me.queue.join('')
    const selected = loaded(me)
    const spell = RECIPES[selected]
    const mate = calling(g, me)
    if (key !== this.lastMix || this.callee !== mate?.id || this.selected !== selected) {
      this.selected = selected
      this.callee = mate?.id
      const added = key.length > this.lastMix.length ? key.at(-1) : undefined
      this.lastMix = key
      if (added) stamp(el.mix, 1.12 + key.length * 0.07, 210)
      for (let i = 0; i < this.paletteItems.length; i++) {
        const btn = this.paletteItems[i]
        const k = btn.dataset.k!
        btn.classList.toggle('loaded', key.includes(k))
        btn.classList.toggle('double', key === k + k)
        if (k === added) stamp(btn.querySelector('.ball'), 0.62, 200)
      }
      const miscast = !!spell.dud && !mate
      if (this.miscast !== miscast) {
        this.miscast = miscast
        el.formula.classList.toggle('miscast', miscast)
      }
      const sig = (pad ? 'p' : touch ? 't' : 'k') + key
      if (this.slotsSig !== sig) {
        this.slotsSig = sig
        if (!key && filled(el.slots)) fling(el.slots, this.fired.has(me.id))
        renderSlots(el.slots, me.queue, pad)
      }
      el.load.style.setProperty('--pigment', mate ? seatColor(g, mate.id) : spell.color)
    }
    this.hints(g, me)
    const light = form(selected, me.role, 'light')
    const heavy = form(selected, me.role, 'heavy')
    const deliveryText = mate
      ? isWhole(mate)
        ? 'Cast now'
        : 'Too early'
      : comboOnly(selected)
        ? 'Heavy · ' + form(selected, me.role, 'heavy')
        : spell.dud
          ? touch
            ? 'Tap Clear'
            : (pad ? 'LB' : label('clear')) + ' · Clear'
          : me.attack
            ? form(selected, me.role, me.attack)
            : light === heavy
              ? light
              : light + ' / ' + heavy
    if (this.deliveryText !== deliveryText) {
      this.deliveryText = deliveryText
      el.delivery.textContent = deliveryText
    }
    const chargeShow = !!me.attack
    if (this.chargeShow !== chargeShow) {
      this.chargeShow = chargeShow
      el.charge.style.opacity = chargeShow ? '1' : '0'
    }
    const powerVal = qBar(me.charge)
    if (this.powerVal !== powerVal) {
      this.powerVal = powerVal
      el.charge.classList.toggle('full', powerVal >= 1)
      el.power.style.transform = 'scaleX(' + powerVal + ')'
    }
    this.fired.clear()
    this.rally.update(g, me, world, pad, el.labels, couch)

    const vw = innerWidth
    const vh = innerHeight
    const edge = Math.max(17, vh * 0.016)
    const maxY = vh - edge * 1.4
    const frame = ++this.frame
    if (frame % 30 === 1 || this.pageWidth !== vw) {
      this.pageWidth = vw
      for (const p of this.panels) p.box = p.node.getBoundingClientRect()
    }
    for (const p of this.panels) p.over = false
    for (let i = 0; i < g.actors.length; i++) {
      const actor = g.actors[i]
      if (actor.hp <= 0) continue
      // Creatures are still rising into place while a floor is introduced.
      if (!staged && actor.kind !== 'player') continue
      if (actor === boss && isBoss(actor.kind) && !affinity(actor.kind) && !actor.mark) continue
      if (actor.kind === 'inkball' || actor.kind === 'pin' || actor.kind === 'pan') continue
      // Only the coil that can be hurt is worth a badge.
      if (actor.kind === 'coil' && (!actor.prop?.fill || actor.y < -1)) continue
      if (actor.undertow && actor.undertow.state !== BEACHED) continue
      // A stolen note has no health to wear down. It rings or it doesn't.
      if (isNote(actor.kind)) continue
      // Held for good, the hands have nothing left to answer.
      if (boss?.maker?.act === IN_PERSON && handIndex(actor.kind) >= 0) continue
      const mine = !couch && actor.id === id
      const local = couch && actor.kind === 'player'
      const low = !!g.draft && !mine && actor.kind === 'player'
      const anchor = low ? world.foot(actor) : world.tag(actor)
      // A body hangs below its tag. Whatever panel it walks behind turns to glass.
      for (const p of this.panels)
        if (
          p.box &&
          anchor.x > p.box.left - 14 &&
          anchor.x < p.box.right + 14 &&
          anchor.y < p.box.bottom &&
          anchor.y + (low ? 0 : vh * 0.09) > p.box.top
        )
          p.over = true
      const off = anchor.x < 20 || anchor.x > vw - 20 || anchor.y < 18 || anchor.y > vh - 24
      let mark = this.marks.get(actor.id)
      if (!mark) {
        const node = document.createElement('div')
        node.innerHTML = '<span></span><i></i>'
        node.className = 'tag' + (mine ? ' self' : actor.kind === 'player' && !pvp ? ' friend' : '')
        if (local) {
          node.className = 'tag local'
          node.style.setProperty('--tag', seatColor(g, actor.id))
        } else if (pvp && actor.kind === 'player') {
          // Rivals and teammates alike go by the color they picked.
          node.classList.add('crew')
          node.classList.toggle('friend', allied(g, me, actor))
          node.style.setProperty('--tag', seatColor(g, actor.id))
        }
        const foe = g.mode === 'horde' && actor.kind !== 'player'
        const own = foe ? affinity(actor.kind as Exclude<Actor['kind'], 'player'>) : undefined
        if (own) {
          // The badge answers the player's question: what do I hit this with?
          node.dataset.aff = own
          node.dataset.weak = COUNTERS[own]
          node.insertAdjacentHTML('beforeend', sigil(COUNTERS[own]))
        }
        el.labels.append(node)
        mark = {
          node,
          span: node.firstElementChild as HTMLElement,
          bar: node.children[1] as HTMLElement,
          foe,
          badge: own && (node.lastElementChild as HTMLElement),
          turned: false,
          struck: 0,
          lit: false,
          armor: -1,
          ward: 0,
          text: '',
          wide: 0,
          tall: 0,
          hushed: false,
          x: NaN,
          y: NaN,
          hp: NaN,
          off: false,
          seen: frame,
        }
        this.marks.set(actor.id, mark)
      }
      mark.seen = frame
      if (mark.off !== off) {
        mark.off = off
        mark.node.classList.toggle('off', off)
        mark.hp = NaN
      }
      const rawX = Math.max(edge, Math.min(vw - edge, anchor.x))
      const rawY = Math.max(edge, Math.min(maxY, anchor.y))
      // Nobody can read the health of something they can't see.
      const dark = !off && mark.foe && outlined(actor.x, actor.z) < 0.1
      if (mark.dark !== dark) mark.node.classList.toggle('dark', (mark.dark = dark))
      const text = off || mine ? '' : actor.kind === 'player' || g.tutorial ? actor.name : ''
      if (mark.text !== text) {
        mark.text = text
        mark.span.textContent = text
        mark.wide = Math.max(mark.node.offsetWidth, mark.span.offsetWidth)
        mark.tall = mark.node.offsetHeight + mark.span.offsetHeight * 1.2
      }
      // A tag hangs from its foot, so under a fighter it has to clear its own height.
      const y = low && !off ? Math.min(maxY, rawY + mark.tall) : rawY
      const nx = Math.round(rawX * 2) * 0.5
      const ny = Math.round(y * 2) * 0.5
      // The team votes on what the signs say, so nothing is written over them.
      // It has to get well clear before it comes back, so it can't flicker at the edge.
      const slack = mark.hushed ? vh * 0.012 : 0
      const half = mark.wide / 2 + slack
      const hushed =
        !!g.draft && !off && world.signed(rawX - half, y - mark.tall - slack, rawX + half, y + slack)
      if (mark.hushed !== hushed) {
        mark.hushed = hushed
        mark.node.classList.toggle('hushed', hushed)
      }
      if (mark.x !== nx || mark.y !== ny) {
        mark.x = nx
        mark.y = ny
        mark.node.style.transform = 'translate(-50%,-100%) translate(' + nx + 'px,' + ny + 'px)'
      }
      if (off) {
        const angle = Math.round(Math.atan2(anchor.y - rawY, anchor.x - rawX) * 100) / 100
        if (mark.hp !== angle) {
          mark.hp = angle
          mark.bar.style.transform = 'rotate(' + angle + 'rad)'
        }
      } else if (!mine) {
        const hp = qBar(actor.hp / actor.maxHp)
        if (mark.hp !== hp) {
          mark.hp = hp
          mark.bar.style.transform = 'scaleX(' + hp + ')'
        }
      }
      if (mark.foe) this.ward(mark, actor, frame)
    }
    for (const p of this.panels) {
      // It stays glass a moment longer, so a passing crowd can't make it flicker.
      p.hold = p.over ? 0.5 : Math.max(0, p.hold - dt)
      const glass = p.hold > 0
      if (p.glass === glass) continue
      p.glass = glass
      p.node.classList.toggle('glass', glass)
    }
    for (const [k, mark] of this.marks) {
      if (mark.seen !== frame) {
        mark.node.remove()
        this.marks.delete(k)
      }
    }
  }

  private ward(mark: Mark, actor: Actor, frame: number) {
    const element = actor.mark
    if (mark.element !== element) {
      const pip = (mark.pip ??= mark.node.appendChild(document.createElement('em')))
      if (element) {
        pip.innerHTML = sigil(element)
        pip.hidden = false
        mark.node.dataset.mark = element
      } else {
        // A hit that lands as the mark goes set it off. Otherwise it ran out.
        const blown = frame - mark.struck < 8
        delete mark.node.dataset.mark
        mark.fuse?.cancel()
        if (calm.matches) pip.hidden = true
        else {
          const out = pip.animate(blown ? pop : fizzle, {
            duration: blown ? 260 : 180,
            easing: 'ease-out',
            fill: 'forwards',
          })
          out.onfinish = () => {
            pip.hidden = !mark.element
            out.cancel()
          }
        }
      }
      mark.element = element
      mark.lit = !!element
    }
    if (mark.lit) {
      mark.lit = false
      mark.fuse?.cancel()
      if (element && !calm.matches)
        mark.fuse = mark.pip!.animate(fuse, { duration: this.markMs, fill: 'forwards' })
    }
    if (mark.turned) {
      mark.turned = false
      if (!calm.matches) mark.badge?.animate(nudge, { duration: 460, easing: 'ease-out' })
    }
    const state = warded(actor)
    if (mark.ward !== state) {
      mark.ward = state
      mark.plate ??= mark.node.appendChild(
        Object.assign(document.createElement('u'), { innerHTML: '<i></i>' }),
      ).firstElementChild as HTMLElement
      const list = mark.node.classList
      list.toggle('plated', state === 1)
      list.toggle('cracked', (state & 2) > 0)
      list.toggle('exposed', (state & 4) > 0)
    }
    if (state === 1) {
      const armor = qBar(actor.armor! / actor.maxArmor!)
      if (mark.armor !== armor) {
        mark.armor = armor
        mark.plate!.style.transform = 'scaleX(' + armor + ')'
      }
    }
  }
}
