import { label, guestMix } from './bindings'
import { chapter, guardians } from './floorCards'
import { FIELD_SECONDS, openings, reagent, type Reaction } from './alchemy'
import { tags, type Couch } from './couch'
import { affinity, isBoss, enraged } from './enemies'
import { isNote } from './systems/bosses/hush'
import {
  type Element as Rune,
  MAX_MIX,
  form,
  type Actor,
  type Element as Hue,
  RECIPES,
  ELEMENTS,
  recipe,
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
import { DOWN, stateOf } from './systems/bosses/maker'
import { AIM as BOWLING, FLAT, SET } from './systems/bosses/kingpin'
import { AIM, BEACHED, UNDER } from './systems/bosses/undertow'
import { COUNTERS, MANA } from './systems/rules'
import { mods } from './systems/cards'
import { DraftHud } from './draft'
import { FLOORS, FLOOR_WAVES, LIFT_WAIT, floorOf, isBossWave, waveInFloor } from './systems/tower'
import { available } from './tutorial'
import { lessonMarkup } from './lessonHud'
import { data } from './profile'
import './tutorial.css'
import { touchActive, touchMarkup, touchPalette } from './touch'
import type { World } from './world'

const view = document.querySelector<HTMLElement>('#hud')!
const get = (id: string) => document.getElementById(id)!
const qBar = (v: number) => Math.round(v * 1000) / 1000
const calm = matchMedia('(prefers-reduced-motion: reduce)')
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
  if (boss.maker) {
    const { lean, pins } = boss.maker
    if (lean > 0) return set('Leaning in · attack', 'open', -1, lean)
    let down = false
    for (let i = 0; i < 4; i++) down ||= stateOf(boss as Boss<'maker'>, i) === DOWN
    return set(
      down ? 'Hand down · hit it with its counter' : 'Pin the hands · ' + pins + ' of 4',
      down ? 'hot' : '',
      pins / 4,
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

function renderSlots(el: HTMLElement, queue: Hue[], pad: boolean, arrows = false) {
  let html = ''
  for (let i = 0; i < MAX_MIX; i++) {
    const k = queue[i]
    html += k
      ? '<b style="--color:' +
        RECIPES[k].color +
        '">' +
        (arrows ? label(guestMix[k]) : !pad && touchActive() ? ball(k, false) : keyOf(k, pad)) +
        '</b>'
      : '<b></b>'
  }
  el.innerHTML = html
}

const dashRing = (id = '') => `<span class="dash" role="img" id="dash${id}">${icon('dash')}</span>`
const manaBar = (id = '') =>
  `<div class="reserve">Mana<div class="mana" role="meter" aria-label="Mana" aria-valuemin="0" aria-valuemax="${MANA.max}"><i id="mana${id}"></i></div></div>`

function gauges(id = '') {
  const mana = get('mana' + id)
  return { mana, meter: mana.parentElement!, dash: get('dash' + id), manaVal: -1, dashVal: -1 }
}

function updateGauges(el: ReturnType<typeof gauges>, a: Actor, cooldown: number) {
  const mana = Math.floor(a.mana)
  if (el.manaVal !== mana) {
    el.manaVal = mana
    el.mana.style.transform = 'scaleX(' + mana / MANA.max + ')'
    el.meter.setAttribute('aria-valuenow', String(mana))
    el.meter.classList.toggle('low', mana < MANA.light)
  }
  const dash = a.hp > 0 ? Math.max(0, 100 - Math.ceil((100 * a.dashCd) / cooldown)) : 0
  if (el.dashVal !== dash) {
    el.dashVal = dash
    el.dash.style.setProperty('--progress', dash + '%')
    el.dash.classList.toggle('ready', dash === 100)
    el.dash.setAttribute('aria-label', dash === 100 ? 'Dash ready' : 'Dash')
  }
}

type HudRefs = {
  damage: HTMLElement
  labels: HTMLElement
  status: HTMLElement
  ascent: HTMLElement
  phase: HTMLElement
  floors: HTMLElement
  count: HTMLElement
  boss: HTMLElement
  bossName: HTMLElement
  bossHp: HTMLElement
  bossArmor: HTMLElement
  bossWard: HTMLElement
  swarm: HTMLElement
  gimmick: HTMLElement
  gimmickText: HTMLElement
  gimmickBar: HTMLElement
  hp: HTMLElement
  hpbar: HTMLElement
  gauges: ReturnType<typeof gauges>
  party: HTMLElement
  load: HTMLElement
  palette: HTMLElement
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
  life: HTMLElement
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
  x: number
  y: number
  hp: number
  off: boolean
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
  private draft = new DraftHud()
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
  private swarmText = ''
  private hpText = ''
  private mixText = ''
  private deliveryText = ''
  private opened: Partial<Record<Rune, Reaction>> = {}
  private slotsSig = ''
  private bossHpVal = -1
  private bossArmorVal = -1
  private bossWard = -1
  private gimmickText = ''
  private gimmickMode = ''
  private gimmickVal = -2
  private gimmickPeak = 0
  private hpVal = -1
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
    this.bossArmorVal = this.bossWard = this.floorVal = -1
    this.gimmickText = this.gimmickMode = ''
    this.gimmickVal = -2
    this.gimmickPeak = 0
    this.bossHpVal = this.hpVal = this.powerVal = this.linkBarVal = -1
    this.lastUnlocked = -1
    view.innerHTML = `<div class="damage" hidden></div><div id="labels"></div>
    <div id="ascent" role="status" hidden></div>
    <div id="deck" hidden></div><div id="draft" hidden></div>
    <div id="status"><div id="phase"></div><div id="floors" hidden>${'<i></i>'.repeat(FLOORS)}</div><div id="count"></div></div><div id="boss" hidden><b id="bossName"></b><em id="bossWard"></em><i id="bossArmor" hidden></i><i id="bossHp"></i><div id="swarm"></div><div id="gimmick" hidden><span></span><s><i></i></s></div></div>
    <div id="vitals"><header><strong id="hp"></strong>${dashRing()}</header><div class="life"><i id="hpbar"></i></div>${manaBar()}</div>
    <div id="party"></div>
    <div id="load"><div id="palette"></div><div id="formula"><div class="slots" id="slots"></div><div class="delivery"><div id="mix"></div><small id="delivery"></small></div></div><div id="charge"><i id="power"></i></div></div>
    <div id="help"></div><div id="training" role="status"></div>
    <button id="stop" aria-label="Pause">${icon('pause')}</button>${touchMarkup}`
    this.draft.begin()
    this.el = {
      damage: view.firstElementChild as HTMLElement,
      labels: get('labels'),
      status: get('status'),
      ascent: get('ascent'),
      phase: get('phase'),
      floors: get('floors'),
      count: get('count'),
      boss: get('boss'),
      bossName: get('bossName'),
      bossHp: get('bossHp'),
      bossArmor: get('bossArmor'),
      bossWard: get('bossWard'),
      swarm: get('swarm'),
      gimmick: get('gimmick'),
      gimmickText: get('gimmick').firstElementChild as HTMLElement,
      gimmickBar: get('gimmick').querySelector('i')!,
      hp: get('hp'),
      hpbar: get('hpbar'),
      gauges: gauges(),
      party: get('party'),
      load: get('load'),
      palette: get('palette'),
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
  }

  events(events: GameEvent[], self: string) {
    let linked: string | undefined
    for (let i = 0; i < events.length; i++) {
      const e = events[i]
      // An arc announces its target just before it lands there.
      if (e.kind === 'chain') linked = e.target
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

  // Each color names the reaction it would set off on the foe in front, or on
  // the ground under it, so a chain can be read before it is cast.
  private hints(g: Game, me: Actor) {
    let target: Actor | undefined,
      best = Infinity
    for (const a of g.actors) {
      if (a === me || a.hp <= 0 || a.prop || (g.mode !== 'pvp' && a.kind === 'player')) continue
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
    const open = me.hp > 0 ? openings(g, target, target) : {}
    for (const item of this.paletteItems) {
      const rune = item.dataset.k as Rune
      const reaction = open[reagent(rune)!]
      if (this.opened[rune] === reaction) continue
      this.opened[rune] = reaction
      const name = item.querySelector('small')
      if (name) name.textContent = RECIPES[reaction ?? rune].name
      item.classList.toggle('opens', !!reaction)
      item.style.setProperty('--opens', reaction ? RECIPES[reaction].color : '')
    }
    const selected = recipe(me.queue)
    const element = reagent(selected)
    const next = element && open[element]
    const text = RECIPES[selected].name + (next ? ' → ' + RECIPES[next].name : '')
    if (this.mixText !== text) {
      this.mixText = text
      this.el.mix.textContent = text
    }
  }

  private party(couch: Couch, g: Game) {
    const el = this.el.party
    if (this.seats.length === 0) {
      el.innerHTML = couch.seats
        .map(
          (_, i) =>
            `<div style="--tag:${tags[i]}" class="seat"><header><b>P${i + 1}</b><span id="hp${i}"></span>${dashRing(String(i))}<em id="spell${i}"></em></header><div class="stamina"><i id="life${i}"></i></div>${manaBar(String(i))}<div class="hand"><div class="slots" id="queue${i}"></div><small id="method${i}"></small></div><div class="force"><i id="force${i}"></i></div></div>`,
        )
        .join('')
      for (let i = 0; i < couch.seats.length; i++) {
        this.seats.push({
          seat: el.children[i] as HTMLElement,
          hp: get('hp' + i),
          spell: get('spell' + i),
          method: get('method' + i),
          life: get('life' + i),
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
      const selected = recipe(a.queue)
      const mix = RECIPES[selected]
      const hpText =
        a.hp <= 0 ? (g.mode === 'pvp' ? Math.ceil(a.respawn) + 's' : 'Down') : Math.ceil(a.hp) + ' HP'
      if (seat.hpText !== hpText) {
        seat.hpText = hpText
        seat.hp.textContent = hpText
      }
      const spellText = mix.dud ? mix.name + ' · clear' : mix.name
      if (seat.spellText !== spellText) {
        seat.spellText = spellText
        seat.spell.textContent = spellText
      }
      const methodText = a.attack && !mix.dud ? form(selected, a.role, a.attack) : ''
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
        seat.lifeVal = lifeVal
        seat.life.style.transform = 'scaleX(' + lifeVal + ')'
      }
      updateGauges(seat.gauges, a, mods(g).dash)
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
        renderSlots(seat.queue, a.queue, pad, arrows)
      }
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
    if (this.hit > 0) this.hit = Math.max(0, this.hit - dt)
    const hurt = couch ? 0 : this.hit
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
    if (couch) this.party(couch, g)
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
        el.training.innerHTML = markup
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
    const timer = Math.max(0, Math.ceil(g.timer))
    const pvp = g.mode === 'pvp'
    const bugs = g.swarm.length
    const exit = g.phase === 'exit' || g.phase === 'ascend'
    const statusHidden = g.mode === 'training' || exit || g.phase === 'draft'
    this.markMs = mods(g).mark * 1000
    this.draft.update(g, id, pad, touch, couch)
    const ascentText = !exit
      ? ''
      : g.phase === 'ascend'
        ? `<b>Going up</b>${chapter(g.wave + 1).name}`
        : `<b>Floor ${floorOf(g.wave)} clear</b>` +
          (g.timer < LIFT_WAIT ? 'Going up in ' + timer : 'Stand on the lift in the middle')
    if (this.ascentText !== ascentText) {
      this.ascentText = ascentText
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
        ? Math.floor(timer / 60) + ':' + String(timer % 60).padStart(2, '0') + '  ·  First to 5'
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
      for (let i = 0; i < g.actors.length; i++) {
        const a = g.actors[i]
        if (a.kind !== 'player') continue
        if (countText) countText += '  /  '
        countText += (a.id === id && !couch ? 'You' : a.name) + (couch ? ' · ' : ' ') + a.kills
      }
    } else {
      countText =
        g.phase === 'break'
          ? (isBossWave(g.wave + 1) ? 'Boss in ' : 'Next wave in ') + timer
          : boss && climb
            ? aliveEnemies + g.remaining > 1
              ? plural(aliveEnemies + g.remaining - 1, 'escort')
              : ''
            : aliveEnemies + g.remaining + bugs + ' left'
    }
    if (this.countText !== countText) {
      this.countText = countText
      el.count.textContent = countText
    }
    const bossHidden = !boss && !bugs
    if (this.bossHidden !== bossHidden) {
      this.bossHidden = bossHidden
      el.boss.hidden = bossHidden
    }
    if (!bossHidden) {
      el.boss.classList.toggle('fury', !!boss && enraged(boss))
      const bossName = boss?.name ?? 'Clear the swarm'
      if (this.bossNameText !== bossName) {
        this.bossNameText = bossName
        el.bossName.textContent = bossName
        el.boss.classList.toggle('guardian-bar', !!boss && climb)
        if (boss && isBoss(boss.kind)) el.boss.style.setProperty('--boss-ink', guardians[boss.kind].color)
      }
      const bossHpHidden = !boss
      if (this.bossHpHidden !== bossHpHidden) {
        this.bossHpHidden = bossHpHidden
        el.bossHp.hidden = bossHpHidden
      }
      if (boss) {
        const bossHpVal = qBar(boss.hp / boss.maxHp)
        if (this.bossHpVal !== bossHpVal) {
          this.bossHpVal = bossHpVal
          el.bossHp.style.transform = 'scaleX(' + bossHpVal + ')'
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
    const hpText =
      me.hp > 0 ? Math.ceil(me.hp) + ' HP' : g.mode === 'pvp' ? 'Back in ' + Math.ceil(me.respawn) : 'Down'
    if (this.hpText !== hpText) {
      this.hpText = hpText
      el.hp.textContent = hpText
    }
    const hpVal = qBar(Math.max(0, me.hp / me.maxHp))
    if (this.hpVal !== hpVal) {
      this.hpVal = hpVal
      el.hpbar.style.transform = 'scaleX(' + hpVal + ')'
    }
    if (!shared) updateGauges(el.gauges, me, mods(g).dash)
    const key = me.queue.join('')
    const selected = recipe(me.queue)
    const spell = RECIPES[selected]
    if (key !== this.lastMix) {
      this.lastMix = key
      for (let i = 0; i < this.paletteItems.length; i++) {
        const btn = this.paletteItems[i]
        const k = btn.dataset.k!
        btn.classList.toggle('loaded', key.includes(k))
        btn.classList.toggle('double', key === k + k)
      }
      const miscast = !!spell.dud
      if (this.miscast !== miscast) {
        this.miscast = miscast
        el.formula.classList.toggle('miscast', miscast)
      }
      const sig = (pad ? 'p' : touch ? 't' : 'k') + key
      if (this.slotsSig !== sig) {
        this.slotsSig = sig
        renderSlots(el.slots, me.queue, pad)
      }
      el.load.style.setProperty('--pigment', spell.color)
    }
    this.hints(g, me)
    const light = form(selected, me.role, 'light')
    const heavy = form(selected, me.role, 'heavy')
    const deliveryText = spell.dud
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
      el.power.style.transform = 'scaleX(' + powerVal + ')'
    }

    const vw = innerWidth
    const vh = innerHeight
    const edge = Math.max(17, vh * 0.016)
    const maxY = vh - edge * 1.4
    const frame = ++this.frame
    for (let i = 0; i < g.actors.length; i++) {
      const actor = g.actors[i]
      if (actor.hp <= 0) continue
      if (actor === boss && isBoss(actor.kind) && !affinity(actor.kind) && !actor.mark) continue
      if (actor.kind === 'inkball' || actor.kind === 'pin') continue
      // Only the coil that can be hurt is worth a badge.
      if (actor.kind === 'coil' && (!actor.prop?.fill || actor.y < -1)) continue
      if (actor.undertow && actor.undertow.state !== BEACHED) continue
      // A stolen note has no health to wear down. It rings or it doesn't.
      if (isNote(actor.kind)) continue
      const mine = !couch && actor.id === id
      const local = couch && actor.kind === 'player'
      const anchor = world.tag(actor)
      const off = anchor.x < 20 || anchor.x > vw - 20 || anchor.y < 18 || anchor.y > vh - 24
      let mark = this.marks.get(actor.id)
      if (!mark) {
        const node = document.createElement('div')
        node.innerHTML = '<span></span><i></i>'
        node.className = 'tag' + (mine ? ' self' : actor.kind === 'player' && !pvp ? ' friend' : '')
        if (local) {
          node.className = 'tag local'
          node.style.setProperty('--tag', tags[Number(actor.id.slice(1)) - 1])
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
      const nx = Math.round(rawX * 2) * 0.5
      const ny = Math.round(rawY * 2) * 0.5
      if (mark.x !== nx || mark.y !== ny) {
        mark.x = nx
        mark.y = ny
        mark.node.style.transform = 'translate(-50%,-100%) translate(' + nx + 'px,' + ny + 'px)'
      }
      const text = off || mine ? '' : actor.kind === 'player' || g.tutorial ? actor.name : ''
      if (mark.text !== text) {
        mark.text = text
        mark.span.textContent = text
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
