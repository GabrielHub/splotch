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
import type { Element, Mode, Game, Input, Player, GameEvent } from './model'
import type { Prediction } from './prediction'
import type { Lobby, RoomMode } from './protocol'
import type { Recap, Series } from './results'
import { poster } from './poster'
import { World } from './world'
import { Menu, notify, type Page } from './menu'
import { Controls, type Device } from './controls'
import { ensureTouchCss, touchActive } from './touch'
import { Couch, cycle, deviceName, type Field } from './couch'
import { roles, data, costs, faceCosts, player, reward, save } from './profile'
import { nextQuality } from './resolution'

type MatchRuntime = typeof import('./matchRuntime')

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
      prediction = new mod.Prediction()
      return mod
    }))
  }

  const linkRuntime = code ? loadMatchRuntime() : undefined
  const world = new World()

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
      sound?.tick()
    },
    select(action: 'back' | 'equip' | 'locked' | 'start' | 'confirm') {
      if (sound) sound.select(action)
      else void loadAudio().then((s) => s.select(action))
    },
    mix(key: Element) {
      sound?.mix(key)
    },
    clear() {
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
    track(g: Game | undefined, preview: boolean) {
      sound?.track(g, preview)
    },
  }

  const rehearsalPlayers = () =>
    roles.map((role, i) => ({ ...player(), id: 'p' + (i + 1), role, bot: i > 0, gear: i, avatar: i }))

  let game: Game | undefined
  let self = 'p1',
    skin = data.skin,
    face = data.face
  let finale: Finale | undefined,
    recap: Recap | undefined,
    resting = false,
    finished = -1
  let socket: WebSocket | undefined,
    lobby: Lobby | undefined,
    waitingForLobby = false
  let token = ''
  let sentAt = 0,
    lastInput: Input | undefined,
    lastTrigger = -1
  let launchSeq = 0
  // Development only. The lab never loads in a production build.
  let lab: Lab | undefined
  const sameInput = (a: Input, b: Input) =>
    a.mx === b.mx &&
    a.mz === b.mz &&
    a.ax === b.ax &&
    a.az === b.az &&
    a.mouse === b.mouse &&
    a.aimDistance === b.aimDistance &&
    a.light === b.light &&
    a.heavy === b.heavy &&
    a.dash === b.dash &&
    a.clear === b.clear &&
    !a.press.length &&
    !b.press.length
  let couch: Couch | undefined
  let book = 0
  let padReturn: Page = 'home'
  const menu = new Menu(action)
  const pending: GameEvent[] = []
  const fight = () => !!game && menu.page === 'fight' && game.phase !== 'over'
  const ctrl = new Controls(
    fight,
    (k, d) => {
      if (menu.page === 'pads' && d.startsWith('pad')) {
        if (k === 'pause') action('back')
        return
      }
      if (couch && menu.page === 'couch') {
        const n = couch.find(d)
        if (n < 0 && (k === 'ok' || k === 'join')) {
          join(d)
          return
        }
        if (n < 0 && d.startsWith('pad')) return
        if (n >= 0 && (k === 'next' || k === 'prev' || k === 'look')) {
          couch.selected = n
          cycle(couch.active.fighter, k === 'look' ? 'avatar' : 'role', k === 'prev' ? -1 : 1)
          show('couch')
          return
        }
        if (n > 0 && d.startsWith('pad') && k === 'back') {
          couch.remove(n)
          show('couch')
          return
        }
        if (k === 'pause') {
          action('localStart')
          return
        }
        if (k === 'left' || k === 'right') {
          action('mode')
          return
        }
      }
      if (k === 'join' || k === 'look') return
      if (fight()) {
        if (k === 'pause') show('pause')
      } else {
        if (k === 'up' || k === 'down') audio.tick()
        menu.nav(k)
      }
    },
    (key) => {
      if (game?.phase !== 'intro' && game?.phase !== 'exit') audio.mix(key)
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
  function show(page: Page, rear = false) {
    capturing = undefined
    if (page === 'play') void loadMatchRuntime().then((m) => m.preloadChapter(1))
    else if (page !== 'home' && !rt) void loadMatchRuntime()
    if ((page === 'style' || page === 'couch') && !hasHeroRoster()) void loadHeroRoster()
    if (page === 'audio') void loadAudio()
    if (menu.page !== page) ctrl.reset()
    world.shake = data.shake
    world.numbers = data.numbers
    if (world.resolution.quality !== data.quality) {
      world.resolution.quality = data.quality
      world.resize()
    }
    audio.configure()
    if (page !== 'style') {
      skin = data.skin
      face = data.face
    }
    if (!game) {
      const previewed = couch?.active.fighter ?? { ...player(), skin, face }
      if (needsHeroRoster(previewed) && !hasHeroRoster()) {
        void loadHeroRoster().then(() => {
          if (!game)
            world.preview(
              couch?.active.fighter ?? { ...player(), skin, face },
              menu.page !== 'home',
              rear,
              true,
            )
        })
      }
      world.preview(previewed, page !== 'home', rear)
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
      game,
      online: !!socket,
      finale,
      wins: (id) => series?.won(id) ?? 0,
      skin,
      face,
      couch,
      book,
      radio: rt?.radio,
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
    if (fresh && g.mode === 'pvp')
      m.announce({ title: 'Round ' + series!.round, seconds: 1 }, { title: 'Fight!', seconds: 0.75 })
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
  function local() {
    if (!couch) return
    if (couch.mode === 'pvp' && couch.seats.length < 2) {
      notify('Join a second player for Versus')
      return
    }
    const missing = couch.seats.find((s) => !ctrl.connected(s.device))
    if (missing) {
      notify('Reconnect ' + deviceName(missing.device))
      return
    }
    whenReady(() => {
      if (!couch) return
      self = 'p1'
      begin(
        rt!.createGame(couch.mode, couch.roster(), Math.floor(Math.random() * 0xffffffff), data.difficulty),
      )
    })
  }
  function whenReady(run: () => void) {
    if (matchIsReady()) {
      run()
      return
    }
    const gen = ++launchSeq
    void ensureMatch().then(() => {
      if (launchSeq === gen) run()
    })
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
      const seed = Math.floor(Math.random() * 0xffffffff)
      if (mode === 'brood') return begin(m.createBossPractice(player(), seed, data.difficulty))
      if (mode === 'tutorial') return begin(m.createTutorial(player(), seed))
      const rivals: Player[] =
        mode === 'pvp'
          ? roles.map((role, i) => ({
              name: ['Drip', 'Blitz', 'Slash'][i],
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
      begin(m.createGame(mode, [player(), ...rivals], seed, data.difficulty))
    })
  }
  // A match the dev lab started or acted on leaves the profile alone.
  function earn(g: Game) {
    if (import.meta.env.DEV && lab?.touched(g)) return { xp: 0, unlocks: [], faces: [], record: false }
    return reward(g, self, !!couch)
  }
  function leave(page: Page) {
    launchSeq++
    if (game?.mode === 'horde' && finished < 0) earn(game)
    if (page !== 'couch') couch = undefined
    const old = socket
    socket = lobby = game = undefined
    finale = recap = undefined
    if (rt) {
      series = new rt.Series()
      rt.clearBanner()
    }
    token = ''
    old?.close(1000)
    pending.length = 0
    self = 'p1'
    show(page)
  }
  function connect(mode: RoomMode, invite?: string, deadline = 0) {
    if (deadline) {
      game = undefined
      lobby = undefined
    }
    show('joining')
    if (deadline) notify('Reconnecting…')
    const gen = ++launchSeq
    const open = () => {
      if (launchSeq !== gen) return
      const m = rt!
      const ws = (socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/play',
      ))
      ws.binaryType = 'arraybuffer'
      const decoder = m.createStateDecoder()
      const timeout = window.setTimeout(() => {
        if (socket === ws && !lobby) {
          if (deadline) ws.close()
          else {
            leave('rooms')
            notify('Connection timed out')
          }
        }
      }, 9000)
      ws.onopen = () =>
        m.send(ws, {
          type: 'join',
          mode,
          difficulty: data.difficulty,
          player: player(),
          code: invite,
          token: token || undefined,
        })
      ws.onclose = () => {
        clearTimeout(timeout)
        if (socket !== ws) return
        if (game && game.phase !== 'over' && lobby) {
          deadline = Date.now() + 14000
          invite = lobby.code
          mode = lobby.mode
        }
        if (Date.now() < deadline && token) {
          window.setTimeout(() => {
            if (socket === ws) connect(mode, invite, deadline)
          }, 450)
          return
        }
        leave('rooms')
        notify('Connection lost')
      }
      ws.onmessage = (event) => {
        if (ws !== socket) return
        const msg = decoder.decode(event.data)
        if (msg.type === 'error') {
          if (!lobby) {
            code = ''
            leave(ctrl.pad ? 'keypad' : 'rooms')
          }
          notify(msg.reason)
        } else if (msg.type === 'lobby') {
          token = msg.token
          self = msg.self
          lobby = msg.data
          if (game?.phase === 'over' && !waitingForLobby) return
          game = undefined
          show('lobby')
        } else if (msg.type === 'state') {
          if (msg.first) {
            lastInput = undefined
            lastTrigger = -1
            prediction = new m.Prediction()
            prediction.reconcile(msg.data, self, msg.ack[self])
            begin(msg.data)
            return
          }
          if (!game) return
          if (game.layout !== msg.data.layout) {
            game.damage = {}
            game.paint = []
            pending.length = 0
          }
          Object.assign(game.damage, msg.data.damage)
          game.paint.push(...msg.data.paint)
          if (game.paint.length > 600) game.paint.splice(0, game.paint.length - 600)
          if (!document.hidden) pending.push(...msg.data.events)
          recap?.record(msg.data.events, msg.data.winner)
          game = { ...msg.data, paint: game.paint, damage: game.damage }
          prediction!.reconcile(game, self, msg.ack[self])
          if (game.phase === 'over') finish()
        }
      }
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
    series!.finish(game.winner)
    finale = { game, self, couch: !!couch, recap, series: series!, result }
    const { title, note, color, focus } = m.finishCall(game, recap)
    m.stamp(title, note, color)
    audio.slam()
    if (focus) world.linger(focus)
  }
  function action(cmd: string) {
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
    if (cmd.startsWith('skin') || cmd.startsWith('face')) {
      const price = (cmd.startsWith('skin') ? costs : faceCosts)[Number(cmd.slice(4))]
      audio.select(price <= data.xp ? 'equip' : 'locked')
    } else if (cmd.startsWith('pick') || cmd === 'prev' || cmd === 'next') audio.select('equip')
    else if (['launch', 'horde', 'training', 'pvp', 'tutorial', 'localStart', 'again'].includes(cmd))
      audio.select('start')
    else if (['back', 'quit', 'leave'].includes(cmd)) audio.select('back')
    else audio.select('confirm')
    if (cmd.startsWith('track:')) {
      data.track = cmd.slice(6) as typeof data.track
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
      if (game) {
        if (page === 'radio') show('pause')
        else if (page === 'pause') action('resume')
        else if (page === 'recipes') show('guide')
        else if (page === 'guide' || page === 'options') show('pause')
        else if (page === 'results') leave('home')
      } else if (socket) leave('rooms')
      else if (page === 'keypad') show('rooms')
      else if (page === 'rooms' || page === 'couch') leave('play')
      else if (page === 'recipes') show('guide')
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
      couch.mode = couch.mode === 'pvp' ? 'horde' : 'pvp'
      show('couch')
    } else if (cmd === 'addKeys') join('keys')
    else if (cmd === 'addGuest') join('arrows')
    else if (cmd.startsWith('seat') && couch) {
      couch.selected = Number(cmd.slice(4))
      show('couch')
    } else if (cmd === 'drop' && couch) {
      couch.remove(couch.selected)
      show('couch')
    } else if (cmd.startsWith('pick')) {
      const field = cmd.slice(4) as Field
      cycle(couch?.active.fighter ?? data, field)
      if (!couch) save()
      show(page, field === 'accessory')
    } else if (cmd === 'recipes' || cmd.startsWith('book')) {
      book = cmd === 'recipes' ? 0 : Math.max(0, Number(cmd.slice(4)))
      show('recipes')
    } else if (cmd === 'prev' || cmd === 'next') {
      if (!game && !socket) {
        data.role = roles[(roles.indexOf(data.role) + (cmd === 'next' ? 1 : 2)) % 3]
        save()
        show(page)
      }
    } else if (cmd.startsWith('skin')) {
      skin = Number(cmd.slice(4))
      if (costs[skin] <= data.xp) {
        data.skin = skin
        save()
      }
      show('style')
    } else if (cmd.startsWith('face')) {
      face = Number(cmd.slice(4))
      if (faceCosts[face] <= data.xp) {
        data.face = face
        save()
      }
      show('style')
    } else if (cmd === 'screen') {
      const promise = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen?.()
      promise?.catch(() => notify('Full screen unavailable'))
    } else if (cmd === 'quality') {
      data.quality = nextQuality(data.quality)
      save()
      show(page)
    } else if (cmd === 'sound' || cmd === 'shake' || cmd === 'numbers') {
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
    } else if (cmd === 'launch') rt!.send(socket!, { type: 'start' })
    else if (cmd === 'copy') {
      navigator.clipboard
        ?.writeText(location.origin + '/?room=' + lobby!.code)
        .then(() => notify('Invite link copied'))
        .catch(() => notify('Room ' + lobby!.code))
      if (!navigator.clipboard) notify('Room ' + lobby!.code)
    } else if (cmd === 'leave') leave('rooms')
    else if (cmd === 'quit') leave('home')
    else if (cmd === 'return') {
      waitingForLobby = true
      rt!.send(socket!, { type: 'lobby' })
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
  let drag: number | undefined
  const canvas = world.renderer.domElement
  canvas.onpointerdown = (e) => {
    if (game) return
    drag = e.clientX
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (drag !== undefined) {
      world.spin += (e.clientX - drag) * 0.014
      drag = e.clientX
    }
  }
  canvas.onlostpointercapture = () => {
    drag = undefined
  }
  function pauseLocal() {
    if (fight() && !socket) show('pause')
  }
  addEventListener('blur', pauseLocal)
  document.addEventListener('visibilitychange', () => {
    audio.configure()
    if (socket) pending.length = 0
    if (document.hidden) pauseLocal()
  })
  let last = performance.now()
  function frame(now: number) {
    const dt = Math.max(0.001, Math.min(0.09, (now - last) * 0.001))
    last = now
    ctrl.poll()
    if (!game || (finale && menu.page === 'results')) world.menu(dt)
    else {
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
        const trigger = (input.light ? 1 : 0) | (input.heavy ? 2 : 0)
        const discrete = !!(input.dash || input.clear || input.press.length)
        const instant = discrete || lastTrigger !== trigger
        if (
          socket.readyState === 1 &&
          (instant ||
            now - sentAt > 150 ||
            ((!lastInput || !sameInput(lastInput, input)) && now - sentAt > 16)) &&
          game.phase !== 'over'
        ) {
          m.send(socket, { type: 'input', data: input, seq })
          sentAt = now
          lastTrigger = trigger
          lastInput = discrete ? undefined : input
        }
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
          const id = e.kind === 'hit' ? e.target : e.owner
          const seat = couch?.seats[Number(id?.slice(1)) - 1]
          if (menu.page === 'fight') audio.event(e, game, world.focusX)
          if ((seat || id === self) && (e.kind === 'hit' || (e.kind === 'cast' && e.heavy)))
            ctrl.rumble(e.kind === 'hit', seat?.device)
        }
        pending.length = 0
      }
      if (fight() || socket || game.phase === 'over') {
        if (menu.page === 'fight') m.updateBanner(dt, game, world.renderer)
        world.draw(dt, game, self, !!socket, !!couch)
        if (game.tutorial?.briefing && fight()) show('radio')
        if (!root.hidden) hud!.update(game, self, ctrl.pad, world, dt, couch)
      }
      if (game.mode === 'horde' && resting !== (game.phase === 'break')) {
        resting = !resting
        if (resting) m.announce(m.restCall(game))
      }
      if (game.phase === 'over') {
        finish()
        const elapsed = now - finished
        if (finale && elapsed > 1900) m.sweep()
        if (elapsed > (finale ? 2250 : 1150) && menu.page !== 'results') {
          m.clearBanner()
          show('results')
          if (finale) audio.finish(game, !!(finale.result.unlocks.length || finale.result.faces.length))
        }
      }
    }
    audio.track(fight() ? game : undefined, menu.page === 'audio')
    ctrl.endFrame()
    requestAnimationFrame(frame)
  }

  // Render the first 3D menu hero frame before exposing .home nav, then warm
  // the match runtime, arena/effects shaders and audio in idle background slices.
  world.shake = data.shake
  world.numbers = data.numbers
  if (world.resolution.quality !== data.quality) {
    world.resolution.quality = data.quality
    world.resize()
  }
  await world.primeMenu(player(), !!code)
  show(code ? 'rooms' : 'home')
  requestAnimationFrame(frame)
  if (import.meta.env.DEV)
    void import('./lab/index.ts').then(({ install }) => {
      lab = install({ game: () => game, local: () => !!game && !socket && !game.tutorial, launch })
    })
  setTimeout(() => {
    void world.prepareMatch(rehearsalPlayers())
    setTimeout(() => void loadMatchRuntime(), 60)
    setTimeout(() => void loadAudio(), 120)
  }, 110)
}
start().catch((e) => {
  console.error(e)
  document.getElementById('ui')!.innerHTML =
    '<section><h1>Couldn’t load</h1><p>Check WebGL 2 and reload the game.</p><button class="row active" onclick="location.reload()">Reload</button></section>'
})
