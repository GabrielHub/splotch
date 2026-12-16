import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-800.css'
import './style.css'
import { loadHero } from './hero'
import { createGame, step } from './sim'
import { idle, type Mode, type Game, type Player, type GameEvent } from './model'
import { send, type Lobby, type ServerMessage, type RoomMode } from './protocol'
import { poster } from './poster'
import { World } from './world'
import { Menu, notify, type Page } from './menu'
import { Hud } from './hud'
import { Sound } from './audio'
import { Controls } from './controls'
import { roles, data, costs, faceCosts, player, reward, save } from './profile'

async function start() {
  poster()
  const world = new World()
  await loadHero()
  const audio = new Sound()
  let game: Game | undefined
  let self = 'p1',
    code = '',
    skin = data.skin,
    face = data.face
  let result = { xp: 0, unlocks: [] as number[], faces: [] as number[] },
    finished = -1
  let socket: WebSocket | undefined,
    lobby: Lobby | undefined,
    waitingForLobby = false
  let sentAt = 0,
    lastInput = '',
    lastTrigger = ''
  const menu = new Menu(action)
  const hud = new Hud()
  const pending: GameEvent[] = []
  const fight = () => !!game && menu.page === 'fight' && game.phase !== 'over'
  const ctrl = new Controls(
    fight,
    (k) => {
      if (fight()) {
        if (k === 'pause') show('pause')
      } else menu.nav(k)
    },
    (key) => audio.mix(key),
    () => audio.enable(),
  )
  const root = document.getElementById('hud')!
  root.onclick = (e) => {
    if ((e.target as HTMLElement).closest('#stop') && fight()) show('pause')
  }
  const codeFromLink = new URL(location.href).searchParams.get('room')
  if (codeFromLink && /^[0-9A-Z]{5}$/.test(codeFromLink)) code = codeFromLink
  function show(page: Page) {
    if (menu.page !== page) ctrl.reset()
    world.shake = data.shake
    if (world.quality !== data.quality) {
      world.quality = data.quality
      world.resize()
    }
    audio.active = data.sound
    audio.music = data.music
    if (page !== 'style') {
      skin = data.skin
      face = data.face
    }
    if (!game) world.preview({ ...player(), skin, face }, page !== 'home')
    root.hidden = page !== 'fight'
    document.body.classList.toggle('match', !!game)
    document.body.classList.toggle('playing', page === 'fight')
    menu.render(page, { pad: ctrl.pad, id: self, code, lobby, game, online: !!socket, ...result, skin, face })
  }
  function begin(g: Game) {
    if (game) world.preview(player())
    game = g
    finished = -1
    waitingForLobby = false
    pending.length = 0
    pending.push(...g.events)
    world.begin()
    hud.begin()
    show('fight')
  }
  function solo(mode: Mode) {
    self = 'p1'
    const rivals: Player[] =
      mode === 'pvp'
        ? roles.map((role, i) => ({
            name: ['Drip', 'Blitz', 'Slash'][i],
            id: 'cpu' + i,
            bot: true,
            skin: (data.skin + i + 1) % 6,
            role,
          }))
        : []
    begin(createGame(mode, [player(), ...rivals], Math.floor(Math.random() * 0xffffffff)))
  }
  function leave(page: Page) {
    const old = socket
    socket = lobby = game = undefined
    old?.close()
    pending.length = 0
    self = 'p1'
    show(page)
  }
  function connect(mode: RoomMode, invite?: string) {
    show('joining')
    const ws = (socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/play',
    ))
    const timeout = window.setTimeout(() => {
      if (socket === ws && !lobby) {
        leave('rooms')
        notify('Connection timed out')
      }
    }, 9000)
    ws.onopen = () => send(ws, { type: 'join', mode, player: player(), code: invite })
    ws.onclose = () => {
      clearTimeout(timeout)
      if (socket !== ws) return
      leave('rooms')
      notify('Connection lost')
    }
    ws.onmessage = (event) => {
      if (ws !== socket) return
      const msg: ServerMessage = JSON.parse(event.data)
      if (msg.type === 'error') {
        if (!lobby) {
          code = ''
          leave(ctrl.pad ? 'keypad' : 'rooms')
        }
        notify(msg.reason)
      } else if (msg.type === 'lobby') {
        self = msg.self
        lobby = msg.data
        if (game?.phase === 'over' && !waitingForLobby) return
        game = undefined
        show('lobby')
      } else if (msg.type === 'state') {
        if (msg.first) {
          lastInput = lastTrigger = ''
          begin(msg.data)
          return
        }
        if (!game) return
        Object.assign(game.damage, msg.data.damage)
        game.paint.push(...msg.data.paint)
        if (game.paint.length > 600) game.paint.splice(0, game.paint.length - 600)
        pending.push(...msg.data.events)
        game = { ...msg.data, paint: game.paint, damage: game.damage }
        if (game.phase === 'over') finish()
      }
    }
  }
  function finish() {
    if (!game || finished >= 0) return
    finished = performance.now()
    result = reward(game, self)
  }
  function action(cmd: string) {
    const page = menu.page
    const input = document.querySelector<HTMLInputElement>('#code')
    if (input) code = input.value
    audio.enable()
    audio.select(cmd === 'back')
    if (cmd === 'back') {
      if (game) {
        if (page === 'pause') show('fight')
        else if (page === 'recipes') show('guide')
        else if (page === 'guide') show('pause')
        else if (page === 'results') leave('home')
      } else if (socket) leave('rooms')
      else if (page === 'keypad') show('rooms')
      else if (page === 'rooms') show('play')
      else if (page === 'recipes') show('guide')
      else if (page !== 'home') show('home')
      return
    }
    if (cmd === 'prev' || cmd === 'next') {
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
    } else if (cmd === 'sound' || cmd === 'music' || cmd === 'quality' || cmd === 'shake') {
      data[cmd] = !data[cmd]
      save()
      show(page)
    } else if (cmd === 'horde' || cmd === 'pvp' || cmd === 'training') {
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
    } else if (cmd === 'launch') send(socket!, { type: 'start' })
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
      send(socket!, { type: 'lobby' })
    } else if (cmd === 'again') solo(game!.mode)
    else if (cmd === 'pauseGuide') show('guide')
    else if (cmd === 'resume') show('fight')
    else show(cmd as Page)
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
  addEventListener('visibilitychange', () => {
    if (document.hidden && fight() && !socket) show('pause')
  })
  let last = performance.now()
  function frame(now: number) {
    const dt = Math.max(0.001, Math.min(0.09, (now - last) * 0.001))
    last = now
    ctrl.poll()
    audio.track(fight())
    if (!game) world.menu(dt)
    else {
      const me = game.actors.find((a) => a.id === self)!
      const target = ctrl.mouse ? world.aim(...ctrl.mouse) : null
      const input = fight()
        ? ctrl.sample(target ? { x: target.x - me.x, z: target.z - me.z } : undefined)
        : idle()
      if (socket) {
        const serialized = JSON.stringify(input)
        const trigger = Number(input.light) + '/' + Number(input.heavy)
        const instant = input.dash || input.clear || input.press.length || lastTrigger !== trigger
        if (
          socket.readyState === 1 &&
          (instant || now - sentAt > 150 || (lastInput !== serialized && now - sentAt > 16)) &&
          game.phase !== 'over'
        ) {
          send(socket, { type: 'input', data: input })
          sentAt = now
          lastTrigger = trigger
          lastInput = input.press.length || input.dash || input.clear ? '' : serialized
        }
      } else if (fight()) {
        step(game, { [self]: input }, dt)
        pending.push(...game.events)
      }
      if (pending.length) {
        world.events(pending, game, self)
        hud.events(pending, self)
        for (const e of pending) {
          audio.event(e, self)
          if ((e.kind === 'hit' && e.target === self) || (e.kind === 'cast' && e.owner === self && e.heavy))
            ctrl.rumble(e.kind === 'hit')
        }
        pending.length = 0
      }
      if (fight() || socket || game.phase === 'over') {
        world.draw(dt, game, self, !!socket)
        if (!root.hidden) hud.update(game, self, ctrl.pad, world, dt)
      }
      if (game.phase === 'over') {
        finish()
        if (now - finished > 1150 && menu.page !== 'results') show('results')
      }
    }
    requestAnimationFrame(frame)
  }
  show(code ? 'rooms' : 'home')
  requestAnimationFrame(frame)
}
start().catch((e) => {
  console.error(e)
  document.getElementById('ui')!.innerHTML =
    '<section><h1>Couldn’t load</h1><p>Check WebGL 2 and reload the game.</p><button class="row active" onclick="location.reload()">Reload</button></section>'
})
