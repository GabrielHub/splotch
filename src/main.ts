import { bindings, bind, defaults, keys, type Binding } from './bindings'
import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-800.css'
import './style.css'
import { hasHeroRoster, loadHero, loadHeroCore, loadHeroRoster, needsHeroRoster } from './hero'
import type { Sound } from './audio'
import type { Finale } from './finale'
import type { Hud } from './hud'
import type { Lab } from './lab/index.ts'
import type { Element, Mode, Game, Player, GameEvent } from './model'
import { Pulsebeat, buzz, cue, quake, sample, strain, type Cue } from './haptics'
import { STRENGTHS } from './motors'
import type { Prediction } from './prediction'
import type { Lobby, RoomMode } from './protocol'
import type { RoomClient } from './roomClient'
import { keepSeat, takeSeat, type Seat } from './seat'
import type { Recap, Series } from './results'
import { poster } from './poster'
import { World } from './world'
import * as trailer from './trailer'
import { Menu, notify, RIVALS, type Page } from './menu'
import { uncover, wipe, wiping } from './motion'
import { Controls, type Device, type Nav } from './controls'
import { ensureTouchCss, touchActive } from './touch'
import { Couch, adjust, deviceName, picker, pickerInput, selectedPart, tags } from './couch'
import { contested, crewsOf, CREWS, victor } from './crews.ts'
import { roles, data, player, reward, save } from './profile'
import { tracks } from './trackMeta'
import {
  PARTS,
  armory,
  lookOf,
  nextPart,
  price,
  swap,
  wear,
  worn,
  type Look,
  type Part,
} from './closet/parts'
import { nextQuality } from './resolution'
import { stepChoice, Tour, type Choice } from './systems/venues.ts'

type MatchRuntime = typeof import('./matchRuntime')

// Resolves once the page has drawn what it shows now. Hidden tabs never draw.
function painted() {
  return new Promise<void>((resolve) => {
    if (document.hidden) return resolve()
    requestAnimationFrame(() => setTimeout(resolve))
    setTimeout(resolve, 100)
  })
}

async function start() {
  poster()
  // Start downloading the fighter asset and menu fonts before WebGL2 context
  // creation so network fetches and decoding overlap with cold GPU startup.
  void document.fonts?.load('italic 800 16px "Barlow Condensed"')
  void document.fonts?.load('800 16px Barlow')
  let code = ''
  const codeFromLink = new URL(location.href).searchParams.get('room')
  if (codeFromLink && /^[0-9A-Z]{5}$/.test(codeFromLink)) code = codeFromLink
  const initial = player()
  const model = code || needsHeroRoster(initial) ? loadHero() : loadHeroCore()

  let rt: MatchRuntime | undefined
  let hud: Hud | undefined
  let series: Series | undefined
  let prediction: Prediction | undefined
  let runtimeLoading: Promise<MatchRuntime> | undefined
  function loadMatchRuntime() {
    if (rt) return Promise.resolve(rt)
    return (runtimeLoading ??= import('./matchRuntime').then((mod) => {
      rt = mod
      hud = new mod.Hud()
      series = new mod.Series()
      return mod
    }))
  }

  const linkRuntime = code ? loadMatchRuntime() : undefined
  // Show the loader first. Starting the graphics can block for over a second
  // in a browser that has only just opened.
  await painted()
  const world = new World()
  await world.start()
  world.onProgress = (amount) => menu.progress(amount)

  let touchCssLoaded = false
  function readyTouchCss() {
    if (!touchActive() || touchCssLoaded) return Promise.resolve()
    return ensureTouchCss().then(() => {
      touchCssLoaded = true
    })
  }

  await model
  if (linkRuntime) await linkRuntime

  let sound: Sound | undefined
  let audioLoading: Promise<Sound> | undefined
  let audioEnabled = false
  let pendingAudioBegin: [Game, string, boolean] | undefined
  function loadAudio() {
    if (sound) return Promise.resolve(sound)
    return (audioLoading ??= import('./audio').then(({ Sound }) => {
      const s = new Sound(data)
      sound = s
      if (audioEnabled) s.enable()
      s.configure()
      if (pendingAudioBegin) {
        s.begin(...pendingAudioBegin)
        pendingAudioBegin = undefined
      }
      return s
    }))
  }
  // A cue is heard and felt. It reaches the hand that pressed, never one that
  // has been put down.
  const touch = (name: Cue) => ctrl.feel(cue(name))
  world.onLand = (kind) => {
    sound?.stage(kind)
    if (!couch) touch(kind)
  }
  const audio = {
    enable() {
      audioEnabled = true
      if (sound) sound.enable()
      else void loadAudio()
    },
    configure() {
      sound?.configure()
    },
    begin(g: Game, id: string, shared: boolean) {
      if (sound) sound.begin(g, id, shared)
      else {
        pendingAudioBegin = [g, id, shared]
        void loadAudio()
      }
    },
    tick() {
      touch('tick')
      sound?.tick()
    },
    select(action: 'back' | 'equip' | 'locked' | 'start' | 'confirm') {
      touch(action)
      if (sound) sound.select(action)
      else void loadAudio().then((s) => s.select(action))
    },
    mix(key: Element) {
      // A real button already clicks. Glass doesn't.
      if (!ctrl.pad) touch('mix')
      sound?.mix(key)
    },
    clear() {
      touch('clear')
      sound?.clear()
    },
    slam() {
      sound?.slam()
    },
    finish(g: Game, unlocked: boolean) {
      sound?.finish(g, unlocked)
    },
    event(e: GameEvent, g: Game, focusX: number) {
      sound?.event(e, g, focusX)
    },
    track(g: Game | undefined, scene?: 'menu' | 'audio') {
      sound?.track(g, scene, world.focusX)
    },
  }

  const rehearsalPlayers = () =>
    roles.map((role, i) => ({ ...player(), id: 'p' + (i + 1), role, bot: i > 0, gear: i, avatar: i }))

  let game: Game | undefined
  let self = 'p1',
    look = lookOf(data),
    part: Part = 'weapon'
  let finale: Finale | undefined,
    recap: Recap | undefined,
    resting = false,
    finished = -1
  let socket: RoomClient | undefined,
    lobby: Lobby | undefined,
    waitingForLobby = false,
    ready = false
  let launchSeq = 0
  let loadingFrom: Page = 'play'
  // Development only. The lab never loads in a production build.
  let lab: Lab | undefined
  let couch: Couch | undefined
  let book = 0
  let padReturn: Page = 'home'
  const menu = new Menu(action)
  const pending: GameEvent[] = []
  const fight = () => !!game && menu.page === 'fight' && game.phase !== 'over'
  const ctrl = new Controls(
    fight,
    (k, d) => {
      if (trailer.showing()) return trailer.nav(k)
      if (menu.page === 'home' && k === 'look') return action('trailer')
      if (menu.page === 'pads' && d.startsWith('pad')) {
        if (k === 'pause') action('back')
        return
      }
      if (couch && menu.page === 'couch') {
        const n = couch.find(d)
        if (n < 0) {
          if (k === 'ok' || k === 'join') join(d)
          else if (k === 'back' && !d.startsWith('pad')) action('back')
        } else if (k === 'pause') action('localStart')
        else if (k === 'look') action('mode')
        else if (k === 'stage') action('stage:next')
        else if (k !== 'join') seat(n, k)
        return
      }
      if (menu.page === 'lobby' && k !== 'join') {
        if (k === 'look') action('copy')
        else if (k === 'stage') action('stage:next')
        else wait(k)
        return
      }
      if (k === 'stage' && menu.page === 'versus') return action('stage:next')
      if (k === 'join' || k === 'look' || k === 'stage') return
      if (fight()) {
        if (k === 'pause') show('pause')
      } else {
        if (k === 'up' || k === 'down') audio.tick()
        menu.nav(k)
      }
    },
    (key) => {
      const phase = game?.phase
      if (phase !== 'intro' && phase !== 'draft' && phase !== 'ascend') audio.mix(key)
    },
    () => audio.enable(),
    () => !!couch,
    (d) => !game || !couch || couch.find(d) >= 0,
    (d) => {
      if (couch ? couch.find(d) < 0 : ctrl.device !== d || !fight()) return
      if (fight()) show('pause')
      notify(deviceName(d) + ' disconnected')
    },
  )
  ctrl.split = () => (couch && menu.page === 'couch' ? couch.find('arrows') >= 0 : undefined)
  const root = document.getElementById('hud')!
  root.onclick = (e) => {
    if ((e.target as HTMLElement).closest('#stop') && fight()) show('pause')
  }
  let capturing: Binding | undefined
  addEventListener(
    'keydown',
    (e) => {
      if (!capturing) return
      e.preventDefault()
      if (e.repeat) return
      if (e.code !== 'Escape') {
        if (e.ctrlKey || e.metaKey || e.altKey || !bind(capturing, e.code)) {
          notify('Choose a single letter, number, arrow or punctuation key')
          return
        }
        save()
        hud?.refreshKeys()
      }
      show('bindings')
    },
    true,
  )
  // Rolled ahead, so the menu can fetch the print the next run opens on.
  const roll = () => Math.floor(Math.random() * 0xffffffff)
  let nextSeed = roll()
  // Colors against bots, and your own selection in a private room.
  const crews = [0, 1, 2, 3]
  let mine = picker(0)
  // Where the next round against bots or on the couch is fought. It lasts for the
  // visit, so leaving for the menu doesn't start the tower over.
  const tour = new Tour(roll())
  // What this host last asked the room for. Quick presses outrun its answers.
  let asked: Choice | undefined
  // The graphics card is gone. See below.
  let lost = false
  function show(page: Page, rear = false) {
    if (lost) return
    capturing = undefined
    const online = page === 'lobby' || (page === 'results' && !!socket)
    if (online ? lobby?.mode !== 'pvp' : page === 'play' || page === 'couch' || page === 'results')
      void loadMatchRuntime().then((m) => m.preloadChapter(online ? undefined : nextSeed))
    else if (page !== 'home' && !rt) void loadMatchRuntime()
    if ((page === 'style' || page === 'couch') && !hasHeroRoster()) void loadHeroRoster()
    if (page === 'audio') void loadAudio()
    if (menu.page !== page) ctrl.reset()
    if (menu.page === 'fight' && page !== 'fight') ctrl.still()
    menu.leave(page)
    world.shake = data.shake
    ctrl.strength = data.vibration
    world.numbers = data.numbers
    if (world.resolution.quality !== data.quality) {
      world.resolution.quality = data.quality
      world.resize()
    }
    audio.configure()
    // Trying on a locked piece never outlasts the visit.
    if (page !== 'style') look = lookOf(data)
    if (!game && page === 'couch' && couch) {
      if (!hasHeroRoster()) void loadHeroRoster().then(() => menu.page === 'couch' && !game && show('couch'))
      world.gather(
        Array.from({ length: 4 }, (_, i) => {
          const seat = couch!.seats[i]
          return {
            color: couch!.hue(i),
            seat: seat && {
              fighter: seat.fighter,
              part: selectedPart(seat),
              ready: seat.ready,
              twist: () => ctrl.twist(seat.device),
            },
          }
        }),
      )
    } else if (!game && page === 'lobby' && lobby) {
      const { players } = lobby
      world.gather(
        tags.map((tag, i) => {
          const fighter = players[i]
          const crew = fighter?.id === self ? mine.crew : fighter?.crew
          const color = lobby!.mode === 'pvp' && crew !== undefined ? tags[crew] : tag
          if (!fighter) return { color }
          // Your own changes show at once, before the room confirms them.
          if (fighter.id === self)
            return {
              color,
              seat: {
                fighter: { ...fighter, ...lookOf(data) },
                part: selectedPart(mine),
                ready,
                twist: () => ctrl.twist(),
              },
            }
          return {
            color,
            seat: {
              fighter: fighter as Player & Look,
              ready: lobby!.ready.includes(fighter.id),
            },
          }
        }),
      )
    } else if (!game) {
      const previewed = { ...player(), ...look }
      if (needsHeroRoster(previewed) && !hasHeroRoster()) {
        void loadHeroRoster().then(() => {
          if (!game && menu.page === 'style') show('style')
          else if (!game) world.preview({ ...player(), ...look }, menu.page !== 'home', rear, true)
        })
      }
      if (page === 'style' && hasHeroRoster()) world.dress({ ...player(), ...look }, part, data.xp)
      else world.preview(previewed, page !== 'home', rear)
    }
    if (page === 'fight') document.getElementById('notice')!.classList.remove('show')
    root.hidden = page !== 'fight'
    const stage = page === 'results' && finale && rt ? rt.staging(finale) : undefined
    if (stage) world.finale(stage.cast, stage.together)
    document.body.classList.toggle('match', !!game && !stage)
    document.body.classList.toggle('lost', !!stage?.lost)
    document.body.style.setProperty('--splash', stage?.splash ?? '')
    document.body.style.setProperty('--accent', stage?.accent ?? '')
    document.body.classList.toggle('playing', page === 'fight')
    menu.render(page, {
      pad: ctrl.pad,
      id: self,
      code,
      lobby,
      ready,
      game,
      online: !!socket,
      vibrates: ctrl.vibrates,
      finale,
      wins: (id) => series?.won(id) ?? 0,
      look,
      part,
      mine,
      crews,
      pick: tour.pick,
      couch,
      book,
      radio: rt?.radio,
      deck: rt?.deckList,
      rule: rt?.stageRule,
      report: rt?.report,
    })
  }
  function begin(g: Game) {
    const m = rt!
    if (game) world.preview(player())
    game = g
    audio.begin(g, self, !!couch)
    finished = -1
    finale = undefined
    resting = false
    waitingForLobby = false
    const fresh = series!.begin(g)
    if (fresh || !recap) recap = new m.Recap(g)
    m.clearBanner()
    beats.clear()
    if (fresh && g.mode === 'pvp' && !g.time) m.announce(...m.roundCalls(g, series!.round))
    pending.length = 0
    if (!socket || !document.hidden) pending.push(...g.events)
    if (g.tutorial) m.radioPortraits(world.renderer)
    world.begin()
    hud!.begin()
    show('fight')
  }
  function matchIsReady() {
    return !!rt && world.matchReady && hasHeroRoster() && (!touchActive() || touchCssLoaded)
  }
  function ensureMatch() {
    return Promise.all([loadMatchRuntime(), world.ensureMatchReady(rehearsalPlayers()), readyTouchCss()])
  }
  function join(device: Device) {
    if (!couch) return
    if (!couch.join(device)) notify('Four players already joined')
    show('couch')
  }
  // One seat's own controls. Nobody waits for a turn to dress.
  function seat(n: number, k: Nav): void {
    const s = couch?.seats[n]
    if (!s) return
    if (k === 'ok') {
      s.field = 'class'
      s.ready = !s.ready
      audio.select(s.ready ? 'confirm' : 'back')
      if (s.ready && couch!.allReady && !local()) s.ready = false
    } else if (k === 'back') {
      if (!s.ready && s.field === 'class' && !n) return action('back')
      audio.select('back')
      if (s.ready) s.ready = false
      else if (s.field !== 'class') s.field = 'class'
      else couch!.remove(n)
    } else {
      if (s.ready) return
      const [what, step] = pickerInput(k)
      couch!.dress(n, what, step)
      if (what === 'part') audio.tick()
      else audio.select('equip')
    }
    if (menu.page === 'couch') show('couch')
  }
  // Your own fighter in an online lobby. The host starts the match and the
  // others mark themselves ready.
  function wait(k: Nav): void {
    if (!lobby || !socket) return
    if (k === 'back' && mine.field !== 'class') {
      mine.field = 'class'
      audio.select('back')
      return show('lobby')
    }
    if (k === 'pause' || (k === 'back' && !ready)) return action('back')
    if (k === 'ok' && lobby.host === self) return action('launch')
    if (k === 'ok' || k === 'back') {
      mine.field = 'class'
      ready = k === 'ok' && !ready
      audio.select(ready ? 'confirm' : 'back')
    } else {
      if (ready) return
      const [what, step] = pickerInput(k)
      adjust(mine, data, lobby.mode === 'pvp', what, step)
      if (what === 'part') {
        audio.tick()
        return show('lobby')
      }
      audio.select('equip')
      save()
    }
    dressRoom()
  }
  function dressRoom() {
    socket!.dress({ ...player(), ...(lobby!.mode === 'pvp' && { crew: mine.crew }) }, ready)
    show('lobby')
  }
  function local() {
    if (!couch) return false
    if (couch.mode === 'pvp' && couch.seats.length < 2) {
      notify('Join a second player for Versus')
      return false
    }
    if (couch.mode === 'pvp' && !contested(couch.seats)) {
      notify('Somebody pick another color')
      return false
    }
    const missing = couch.seats.find((s) => !ctrl.connected(s.device))
    if (missing) {
      notify('Reconnect ' + deviceName(missing.device))
      return false
    }
    whenReady(() => {
      if (!couch) return
      self = 'p1'
      const versus = couch.mode === 'pvp'
      const venue = versus ? tour.stage : undefined
      const g = rt!.createGame(couch.mode, couch.roster(), nextSeed, data.difficulty, venue)
      nextSeed = roll()
      if (versus) tour.move()
      begin(versus ? rt!.standoff(g) : g)
    })
    return true
  }
  function whenReady(run: () => void) {
    if (matchIsReady()) {
      wipe(run)
      return
    }
    const gen = ++launchSeq
    // Answer the press at once, and go back to the same menu on a cancel.
    if (menu.page !== 'loading') loadingFrom = menu.page
    show('loading')
    menu.progress(world.progress)
    painted()
      .then(() => (launchSeq === gen ? ensureMatch() : undefined))
      .then(
        () => {
          if (launchSeq === gen) wipe(run)
        },
        (e) => {
          console.error(e)
          if (launchSeq !== gen) return
          show(loadingFrom)
          notify('Couldn’t load the match. Try again.')
        },
      )
  }
  // A lab scenario: a solo local match built by the lab.
  function launch(make: () => Game) {
    if (socket) leave('home')
    couch = undefined
    return new Promise<void>((done) =>
      whenReady(() => {
        self = 'p1'
        begin(make())
        done()
      }),
    )
  }
  function solo(mode: Mode | 'tutorial' | 'brood') {
    whenReady(() => {
      const m = rt!
      self = 'p1'
      const seed = nextSeed
      nextSeed = roll()
      if (mode === 'brood') return begin(m.createBossPractice(player(), seed, data.difficulty))
      if (mode === 'tutorial') return begin(m.createTutorial(player(), seed))
      const rivals: Player[] =
        mode === 'pvp'
          ? roles.map((role, i) => ({
              name: RIVALS[i],
              crew: crews[i + 1],
              id: 'cpu' + i,
              bot: true,
              avatar: i,
              face: (i + 1) % 4,
              gear: [1, 2, 0][i],
              accessory: [3, 1, 2][i],
              skin: (data.skin + i + 1) % 6,
              role,
            }))
          : []
      const g = m.createGame(
        mode,
        [mode === 'pvp' ? { ...player(), crew: crews[0] } : player(), ...rivals],
        seed,
        data.difficulty,
        mode === 'pvp' ? tour.stage : undefined,
      )
      if (mode === 'pvp') tour.move()
      begin(mode === 'pvp' ? m.standoff(g) : g)
    })
  }
  // A match the dev lab started or acted on leaves the profile alone.
  function earn(g: Game) {
    if (import.meta.env.DEV && lab?.touched(g)) return { xp: 0, unlocks: [], faces: [], record: false }
    return reward(g, self, !!couch)
  }
  // Banks a Horde run that is being left. It counts even if the page closes
  // before the curtain does.
  function bank() {
    if (game?.mode !== 'horde' || finished >= 0) return
    earn(game)
    finished = performance.now()
  }
  function leave(page: Page) {
    launchSeq++
    bank()
    if (page !== 'couch') couch = undefined
    for (const seat of couch?.seats ?? []) {
      seat.ready = false
      seat.field = 'class'
    }
    const old = socket
    socket = lobby = game = undefined
    finale = recap = undefined
    if (rt) {
      series = new rt.Series()
      rt.clearBanner()
    }
    old?.close()
    pending.length = 0
    self = 'p1'
    show(page)
  }
  function connect(mode: RoomMode, invite?: string, seat?: Seat) {
    show('joining')
    const gen = ++launchSeq
    // A lobby may still have room after it gives the seat away. A match doesn't.
    const missed = (reason = 'Reconnect expired') => {
      if (seat && !seat.match) return connect(mode, seat.code)
      leave('friends')
      notify(reason)
    }
    const open = () => {
      if (launchSeq !== gen) return
      const m = rt!
      if (seat && seat.until <= Date.now()) return missed()
      socket = new m.RoomClient(
        (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/play',
        { type: 'join', mode, difficulty: data.difficulty, player: player(), code: invite },
        {
          retrying() {
            game = undefined
            show('joining')
            notify('Reconnecting…')
          },
          lost(reason) {
            if (seat && !lobby) return missed(reason)
            leave('friends')
            notify(reason)
          },
          message(msg) {
            if (msg.type === 'error') {
              if (!lobby) {
                code = ''
                leave(ctrl.pad ? 'keypad' : 'rooms')
              }
              notify(msg.reason)
            } else if (msg.type === 'lobby') {
              self = msg.self
              lobby = msg.data
              if (msg.resuming) return
              if (game?.phase === 'over' && !waitingForLobby) return
              if (menu.page !== 'lobby') {
                asked = undefined
                ready = lobby.ready.includes(self)
                mine = picker(lobby.players.find((p) => p.id === self)?.crew ?? 0)
              }
              game = undefined
              // A ready guest can take over when the host leaves. The host
              // starts the match directly, so unlock their picker for everyone.
              if (lobby.host === self && ready) {
                ready = false
                return dressRoom()
              }
              show('lobby')
            } else if (msg.type === 'state') {
              if (msg.first) {
                prediction = new m.Prediction()
                prediction.reconcile(msg.data, self, msg.ack[self])
                begin(msg.data)
                uncover()
                return
              }
              if (!game) return
              if (game.layout !== msg.data.layout) pending.length = 0
              if (!document.hidden) pending.push(...msg.data.events)
              recap?.record(msg.data.events, msg.data.winner)
              game = m.advance(game, msg.data)
              prediction!.reconcile(game, self, msg.ack[self])
              if (game.phase === 'over') finish()
            }
          },
        },
        seat,
      )
    }
    if (matchIsReady()) open()
    else void ensureMatch().then(open)
  }
  function finish() {
    if (!game || finished >= 0) return
    const m = rt!
    finished = performance.now()
    const result = earn(game)
    if (game.tutorial || !recap) {
      audio.finish(game, false)
      return
    }
    series!.finish(
      game.winner,
      game.mode === 'pvp'
        ? crewsOf(game).find((c) => c.members.some((a) => a.id === game!.winner))?.members
        : undefined,
    )
    finale = { game, self, couch: !!couch, recap, series: series!, result }
    const { title, note, color, focus } = m.finishCall(game, recap)
    m.stamp(title, note, color)
    audio.slam()
    for (const [, device] of hands()) ctrl.feel(cue('slam'), device)
    if (focus) world.linger(focus)
  }
  // Every way of changing the fighter in the closet: move to another part,
  // step along its choices or take one of them.
  function dress(cmd: string) {
    if (cmd.startsWith('part')) {
      look = lookOf(data)
      part = cmd[4] === ':' ? (cmd.slice(5) as Part) : nextPart(part, Number(cmd.slice(4)))
      audio.tick()
    } else {
      if (cmd === 'prev' || cmd === 'next') look = swap(look, 'weapon', cmd === 'next' ? armory : -armory)
      else if (cmd.startsWith('swap')) look = swap(look, part, Number(cmd.slice(4)))
      else look = wear(look, part, Number(cmd.slice(4)))
      const owned = (p: Part) => price(p, worn(look, p)) <= data.xp
      const changed = cmd === 'prev' || cmd === 'next' ? 'weapon' : part
      audio.select(owned(changed) ? 'equip' : 'locked')
      // A locked piece is only tried on. The rest of the outfit still counts.
      for (const p of PARTS)
        if (owned(p))
          Object.assign(data, p === 'weapon' ? { role: look.role, weapon: look.weapon } : { [p]: look[p] })
      save()
    }
    show('style')
  }
  function action(cmd: string) {
    if (lost || wiping()) return
    const page = menu.page
    const input = document.querySelector<HTMLInputElement>('#code')
    if (input) code = input.value
    audio.enable()
    if (import.meta.env.DEV && cmd === 'lab') {
      lab?.panel.form()
      return
    }
    if (cmd.startsWith('volume:')) {
      const [, key, value] = cmd.split(':')
      if (key === 'musicVolume' || key === 'effectsVolume') {
        data[key] = Number(value)
        audio.configure()
        if (key === 'effectsVolume') audio.tick()
        save()
      }
      return
    }
    if ((page === 'couch' && cmd.startsWith('seat')) || (page === 'lobby' && cmd.startsWith('mine'))) {
      const [target, input] = cmd.split(':')
      const n = Number(target[4])
      if (input === 'drop' && couch) {
        audio.select('back')
        couch.remove(n)
        return show(page)
      }
      if (input === 'team') {
        const at = couch ? couch.seats[n] : mine
        at.field = at.field === 'team' ? 'class' : 'team'
        audio.tick()
        return show(page)
      }
      const k = input === 'change' ? 'right' : (input as Nav)
      return couch ? seat(n, k) : wait(k)
    }
    if (page === 'style' && /^(part|swap|wear|prev|next)/.test(cmd)) {
      dress(cmd)
      return
    }
    // Only Versus has a stage to choose, and in a room only its host does.
    if (
      cmd.startsWith('stage:') &&
      (lobby ? lobby.mode !== 'pvp' || lobby.host !== self : couch?.mode === 'horde')
    )
      return
    if (cmd.startsWith('pick') || cmd.startsWith('stage:') || cmd === 'prev' || cmd === 'next')
      audio.select('equip')
    else if (['launch', 'horde', 'training', 'pvp', 'tutorial', 'localStart', 'again'].includes(cmd))
      audio.select('start')
    else if (['back', 'quit', 'leave'].includes(cmd)) audio.select('back')
    else audio.select('confirm')
    if (cmd.startsWith('stage:')) {
      const step = cmd === 'stage:back' ? -1 : 1
      // The room answers everybody with the new one.
      if (lobby) {
        asked = stepChoice(asked ?? lobby.pick ?? 'shuffle', step)
        return socket!.stage(asked)
      }
      tour.choose(stepChoice(tour.pick, step))
      show(page)
      return
    }
    if (cmd.startsWith('track:')) {
      const list = ['shuffle', ...tracks] as const
      const to = list.indexOf(data.track) + (cmd === 'track:back' ? -1 : 1)
      data.track = list[(to + list.length) % list.length]
      save()
      show('audio')
      return
    }
    if (game?.tutorial) {
      if (cmd === 'continue' || cmd === 'crowd' || cmd === 'brutes') {
        if (cmd !== 'continue') game.tutorial.route = cmd
        game.tutorial.briefing = false
        show('fight')
        return
      }
      if (cmd === 'retry') {
        rt!.retryChapter(game)
        show('fight')
        return
      }
      if (cmd === 'review' || (cmd === 'resume' && game.tutorial.briefing)) {
        show('radio')
        return
      }
    }
    if (cmd.startsWith('bind-')) {
      const key = bindings.find((k) => cmd === 'bind-' + k)
      if (!key) return
      show('bindings')
      capturing = key
      document.querySelector('[data-act="' + cmd + '"] em')!.textContent = 'Press key…'
      return
    }
    if (cmd === 'resetKeys') {
      Object.assign(keys, defaults)
      save()
      hud?.refreshKeys()
      show('bindings')
      return
    }
    if (cmd === 'pads') {
      padReturn = page
      show('pads')
      return
    }
    if (cmd === 'native') {
      ctrl.gamepads.toggle()
      return
    }
    if (cmd === 'difficulty') {
      data.difficulty = data.difficulty === 'easy' ? 'normal' : data.difficulty === 'normal' ? 'hard' : 'easy'
      save()
      show(page)
      return
    }
    if (cmd === 'back') {
      launchSeq++
      if (page === 'bindings' || page === 'audio') {
        show(capturing ? 'bindings' : 'options')
        return
      }
      if (page === 'pads') {
        show(padReturn)
        return
      }
      if (page === 'loading') {
        show(loadingFrom)
        return
      }
      if (game) {
        if (page === 'radio') show('pause')
        else if (page === 'pause') action('resume')
        else if (page === 'recipes' || page === 'tips') show('guide')
        else if (page === 'guide' || page === 'options') show('pause')
        else if (page === 'results') leave('home')
      } else if (socket) leave('friends')
      else if (page === 'keypad') show('rooms')
      else if (page === 'rooms' || page === 'host' || page === 'couch') leave('friends')
      else if (page === 'friends' || page === 'versus') show('play')
      else if (page === 'guide') show('learn')
      else if (page === 'recipes' || page === 'tips') show('guide')
      else if (page !== 'home') show('home')
      return
    }
    if (cmd === 'couch') {
      couch = new Couch()
      join(ctrl.device)
      if (touchActive() && !ctrl.pad) notify('Couch play uses keyboards or controllers')
    } else if (cmd === 'localStart') local()
    else if (cmd === 'lineup') leave('couch')
    else if (cmd === 'mode' && couch) {
      // One control walks the Horde difficulties, then Versus.
      if (couch.mode === 'pvp') {
        couch.mode = 'horde'
        data.difficulty = 'easy'
      } else if (data.difficulty === 'hard') couch.mode = 'pvp'
      else data.difficulty = data.difficulty === 'easy' ? 'normal' : 'hard'
      save()
      show('couch')
    } else if (/^crew\d$/.test(cmd)) {
      const i = Number(cmd[4])
      crews[i] = (crews[i] + 1) % CREWS
      show('versus')
    } else if (cmd === 'addKeys') join('keys')
    else if (cmd === 'addGuest') join('arrows')
    else if (cmd === 'recipes' || cmd.startsWith('book')) {
      book = cmd === 'recipes' ? 0 : Math.max(0, Number(cmd.slice(4)))
      show('recipes')
    } else if (cmd === 'prev' || cmd === 'next') {
      if (!game && !socket) {
        data.role = roles[(roles.indexOf(data.role) + (cmd === 'next' ? 1 : 2)) % 3]
        save()
        show(page)
      }
    } else if (cmd === 'trailer') trailer.watch(() => notify('Couldn’t play the trailer'))
    else if (cmd === 'screen') {
      const promise = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen?.()
      promise?.catch(() => notify('Full screen unavailable'))
    } else if (cmd === 'quality') {
      data.quality = nextQuality(data.quality)
      save()
      show(page)
    } else if (cmd === 'vibration') {
      data.vibration = STRENGTHS[(STRENGTHS.indexOf(data.vibration) + 1) % STRENGTHS.length]
      save()
      show(page)
      // Show the new strength in the hand that chose it.
      touch('slam')
    } else if (cmd === 'sound' || cmd === 'headphones' || cmd === 'shake' || cmd === 'numbers') {
      data[cmd] = !data[cmd]
      save()
      show(page)
    } else if (
      cmd === 'horde' ||
      cmd === 'brood' ||
      cmd === 'pvp' ||
      cmd === 'training' ||
      cmd === 'tutorial'
    ) {
      if (cmd === 'pvp' && !contested(crews.map((crew) => ({ crew })))) {
        notify('Pick another color for somebody')
        return
      }
      if (socket) leave('home')
      solo(cmd)
    } else if (cmd === 'hostHorde' || cmd === 'hostPvp') connect(cmd === 'hostHorde' ? 'horde' : 'pvp')
    else if (cmd.startsWith('letter')) {
      if (code.length < 5) code += cmd.at(-1)
      show('keypad')
    } else if (cmd === 'erase') {
      code = code.slice(0, -1)
      show('keypad')
    } else if (cmd === 'join') {
      if (ctrl.pad && (page === 'rooms' || code.length !== 5)) show('keypad')
      else if (!code || code.length !== 5) {
        input?.focus()
        notify('Enter a five-character code')
      } else connect('horde', code)
    } else if (cmd === 'launch') socket!.send('start')
    else if (cmd === 'copy') {
      navigator.clipboard
        ?.writeText(location.origin + '/?room=' + lobby!.code)
        .then(() => notify('Invite link copied'))
        .catch(() => notify('Room ' + lobby!.code))
      if (!navigator.clipboard) notify('Room ' + lobby!.code)
    } else if (cmd === 'leave') leave('friends')
    else if (cmd === 'quit') {
      bank()
      wipe(() => leave('home'))
    } else if (cmd === 'return') {
      waitingForLobby = true
      socket!.send('lobby')
    } else if (cmd === 'again') {
      if (couch) local()
      else solo(game!.tutorial ? 'tutorial' : game!.practiceBoss ? 'brood' : game!.mode)
    } else if (cmd === 'pauseGuide') show('guide')
    else if (cmd === 'resume') {
      const missing = couch?.seats.find((s) => !ctrl.connected(s.device))
      if (missing) notify('Reconnect ' + deviceName(missing.device) + ' or change players')
      else show('fight')
    } else show(cmd as Page)
  }
  let drag: number | undefined, pressed: [number, number] | undefined
  const canvas = world.renderer.domElement
  canvas.onpointerdown = (e) => {
    if (game) return
    drag = e.clientX
    pressed = [e.clientX, e.clientY]
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 8) pressed = undefined
    if (drag !== undefined && !pressed) {
      world.spin += (e.clientX - drag) * 0.014
      drag = e.clientX
    }
    if (menu.page === 'style' && e.pointerType === 'mouse')
      if (drag === undefined) world.point(e.clientX, e.clientY)
      else world.point()
  }
  canvas.onpointerleave = () => world.point()
  // A tap picks a part or a choice. A drag turns the fighter.
  canvas.onpointerup = () => {
    if (pressed && (menu.page === 'couch' || menu.page === 'lobby')) {
      const hit = world.reach(...pressed)
      if (!hit) return
      const at = couch ? couch.seats[hit.index] : lobby?.players[hit.index]?.id === self ? mine : undefined
      if (at && !(couch ? couch.seats[hit.index].ready : ready)) {
        at.field = hit.part
        audio.tick()
        show(menu.page)
      }
    }
    if (!pressed || menu.page !== 'style') return
    const hit = world.touch(...pressed)
    if (hit) action('part' in hit ? 'part:' + hit.part : 'wear' + hit.choice)
  }
  let scrolled = 0
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (menu.page !== 'style' || Math.abs(e.deltaY) < 4 || e.timeStamp < scrolled) return
      scrolled = e.timeStamp + 160
      action(e.deltaY > 0 ? 'swap1' : 'swap-1')
    },
    { passive: true },
  )
  canvas.onlostpointercapture = () => {
    drag = pressed = undefined
  }
  function pauseLocal() {
    if (fight() && !socket) show('pause')
  }
  addEventListener('blur', pauseLocal)
  document.addEventListener('visibilitychange', () => {
    audio.configure()
    if (document.hidden) ctrl.still()
    if (socket) pending.length = 0
    if (document.hidden) pauseLocal()
  })
  // Everyone playing on this device, with what they hold.
  const hands = (): [string, Device | undefined][] =>
    couch ? couch.seats.map(({ device }, i) => ['p' + (i + 1), device]) : [[self, undefined]]
  const beats = new Map<string, Pulsebeat>()
  function feel(events: GameEvent[]) {
    for (const [id, device] of hands())
      for (const e of events) {
        const b = buzz(e, id, game!)
        if (b) ctrl.feel(b, device)
      }
  }
  // A driver that restarts takes the picture with it. A room keeps a seat for
  // whoever comes back, so go straight back unless it has only just happened.
  world.onLost = () => {
    if (lost) return
    if (socket && performance.now() > 20000) return location.reload()
    // Whoever comes back to a room is paid when its run ends.
    if (!socket) bank()
    if (menu.page === 'fight') show('pause')
    lost = true
    audio.track(undefined)
    card('Lost the picture', 'The graphics card restarted. Reload to go on.')
  }
  // Or it went while the game was loading.
  if (world.lost) world.onLost()
  let last = performance.now()
  function frame(now: number) {
    if (lost) return
    const dt = Math.max(0.001, Math.min(0.09, (now - last) * 0.001))
    last = now
    ctrl.poll()
    if (menu.page === 'style') world.spin += ctrl.twist() * dt * 3.4
    // The menu's fighter can rest under the film once nothing is left to warm up.
    if (!game || (finale && menu.page === 'results')) {
      if (!trailer.showing() || !world.matchReady) world.menu(dt, sound?.beat)
    } else {
      const m = rt!
      const target = ctrl.mouse ? world.aim(game, ...ctrl.mouse) : null
      function read(device: Device, id: string) {
        if (!fight() || game!.phase === 'intro') return m.idle()
        const a = game!.actors.find((a) => a.id === id)!
        const aim = target ? { x: target.x - a.x, z: target.z - a.z } : undefined
        const input = ctrl.sample(device, aim, !!a.attack)
        if (input.clear && (a.queue.length || a.attack)) audio.clear()
        return input
      }
      if (socket) {
        const input = read(ctrl.device, self)
        const seq = prediction!.sample(game, self, input, dt)
        socket.input(input, seq, now)
      } else if (fight()) {
        const inputs = couch
          ? Object.fromEntries(
              couch.seats.map(({ device }, i) => {
                const id = 'p' + (i + 1)
                return [id, read(device, id)]
              }),
            )
          : { [self]: read(ctrl.device, self) }
        if (game.tutorial) m.stepTutorial(game, inputs[self], dt)
        else if (import.meta.env.DEV && lab) lab.advance(game, inputs, dt)
        else m.step(game, inputs, dt)
        pending.push(...game.events)
        recap?.record(game.events, game.winner)
      }
      if (pending.length) {
        world.events(pending, game, self)
        if (game.phase === 'playing' && pending.some((e) => e.kind === 'wave')) m.announce(m.waveCall(game))
        hud!.events(pending, self)
        for (const e of pending) {
          if (menu.page === 'fight') audio.event(e, game, world.focusX)
        }
        if (menu.page === 'fight') feel(pending)
        pending.length = 0
      }
      if (fight())
        for (const [id, device] of hands()) {
          let beat = beats.get(id)
          if (!beat) beats.set(id, (beat = new Pulsebeat()))
          const { hold, feels } = beat.update(game, id)
          if (hold) ctrl.hold(hold, device)
          for (const f of feels) ctrl.feel(f, device)
        }
      const live = fight() || !!socket || game.phase === 'over'
      if (live || world.stale) {
        const hidden = menu.page === 'fight' && m.updateBanner(dt, game, world.renderer)
        const contacts = world.draw(live ? dt : 0.001, game, self, !!socket, !!couch, hidden)
        const watching = menu.page === 'fight' && game.phase !== 'over'
        m.letterbox(watching && world.cinema, watching && world.staging)
        if (live && menu.page === 'fight')
          for (const beat of world.beats) {
            sound?.scenery(beat)
            if (beat.shake) for (const [, device] of hands()) ctrl.feel(quake(beat.shake), device)
          }
        if (contacts?.length && fight()) sound?.footfalls(contacts, world.focusX)
        if (game.tutorial?.briefing && fight()) show('radio')
        if (live && !root.hidden) hud!.update(game, self, ctrl.pad, world, dt, couch)
      }
      if (game.mode === 'horde' && resting !== (game.phase === 'break')) {
        resting = !resting
        if (resting) m.announce(m.restCall(game))
      }
      if (game.phase === 'over') {
        finish()
        const elapsed = now - finished
        if (elapsed > (finale ? 2000 : 1150) && menu.page !== 'results') {
          const results = () => {
            // The room may have moved on while the curtain closed.
            if (game?.phase !== 'over' || menu.page === 'results') return
            m.clearBanner()
            show('results')
            if (finale)
              for (const [id, device] of hands()) {
                // Only Versus has a loser among winners. A draw is just over.
                const won = victor(game, id)
                if (won || game.mode !== 'pvp' || game.winner) ctrl.feel(cue(won ? 'win' : 'loss'), device)
              }
            if (finale) audio.finish(game, !!(finale.result.unlocks.length || finale.result.faces.length))
          }
          if (finale) wipe(results)
          else results()
        }
      }
    }
    if (menu.page === 'audio') menu.playing(sound?.title ?? '')
    audio.track(
      fight() ? game : undefined,
      menu.page === 'audio' ? 'audio' : game || trailer.showing() ? undefined : 'menu',
    )
    if (menu.page === 'pads')
      for (const [device, buttons, light, heavy] of ctrl.pressed()) {
        for (const i of buttons) {
          const f = sample(i)
          if (f) ctrl.feel(f, device)
        }
        if (Math.max(light, heavy) > 0.06) ctrl.hold(strain(Math.max(light, heavy), heavy > light), device)
      }
    ctrl.drive()
    ctrl.endFrame()
    requestAnimationFrame(frame)
  }

  // Render the first 3D menu hero frame before exposing .home nav, then warm
  // the match runtime, arena/effects shaders and audio in idle background slices.
  world.shake = data.shake
  ctrl.strength = data.vibration
  world.numbers = data.numbers
  if (world.resolution.quality !== data.quality) {
    world.resolution.quality = data.quality
    world.resize()
  }
  await world.primeMenu(player(), !!code)
  addEventListener('pagehide', () => keepSeat(socket?.seat()))
  addEventListener('pageshow', (e) => {
    if (e.persisted) keepSeat()
  })
  // An invite opened in this tab outranks the room it left, but a reload
  // of a page that began as an invite does not follow it again.
  const kept = takeSeat()
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  if (kept && (!code || code === kept.code || visit?.type === 'reload')) connect(kept.mode, undefined, kept)
  else show(code ? 'rooms' : 'home')
  requestAnimationFrame(frame)
  if (import.meta.env.DEV)
    void import('./lab/index.ts').then(({ install }) => {
      lab = install({
        game: () => game,
        local: () => !!game && !socket && !game.tutorial,
        launch,
        world,
        renderer: () => world.renderer,
      })
    })
  setTimeout(() => {
    void world
      .prepareMatch(rehearsalPlayers())
      .then(loadAudio)
      .then((s) => (game ? undefined : s.prepare(() => painted().then(() => world.calm()))))
    setTimeout(() => void loadMatchRuntime(), 60)
    setTimeout(() => void loadAudio(), 120)
  }, 110)
}
// For when there is nothing left to play on.
function card(title: string, text: string) {
  document.getElementById('ui')!.innerHTML =
    `<section><h1>${title}</h1><p>${text}</p><button class="row active" onclick="location.reload()">Reload</button></section>`
}
start().catch((e) => {
  console.error(e)
  card('Couldn’t load', 'Your browser needs WebGPU or WebGL 2. Update it, then reload the game.')
})
