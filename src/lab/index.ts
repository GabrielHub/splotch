// The development lab. main.ts loads this module only when
// import.meta.env.DEV, so none of it reaches the production bundle.
import { BOSSES } from '../enemies.ts'
import type { Game, GameEvent, Input, Player } from '../model.ts'
import { createBossPractice, createGame, step } from '../sim.ts'
import type { Renderer } from '../passes.ts'
import { data, player } from '../profile.ts'
import type { World } from '../world.ts'
import './entries.ts'
import './cards.ts'
import './bosses.ts'
import './effects.ts'
import './looks.ts'
import './lens.ts'
import './views.ts'
import './light.ts'
import './figure.ts'
import './kit.ts'
import './ground.ts'
import './pose.ts'
import { Panel } from './panel.ts'
import { labEntries } from './registry.ts'
import { build, fromQuery, scenario, type Scenario } from './scenario.ts'
import {
  asBoss,
  bossWave,
  bossWaveOf,
  clear,
  cull,
  floorWave,
  isKind,
  isProp,
  jump,
  mend,
  readout,
  shield,
  spawn,
  sweep,
  wipe,
  type Where,
} from './sim.ts'

export { registerLab, type LabEntry, type LabArg } from './registry.ts'

// What the lab needs from main.ts.
export type LabHost = {
  game(): Game | undefined
  // A match in this browser: not a room, not the tutorial.
  local(): boolean
  // Start a local match once the match runtime and assets are ready.
  launch(make: () => Game): Promise<void>
  // What draws it. The tools for looking at a stage work on the picture.
  world: World
  renderer(): Renderer
}

export type LabApi = ReturnType<typeof scriptApi>

declare global {
  interface Window {
    __lab?: LabApi
  }
}

export class Lab {
  god = false
  rate = 1
  paused = false
  steps = 0
  private stepped: (() => void)[] = []
  private ticked: (() => void)[] = []
  private stash: GameEvent[] = []
  private current: Game | undefined
  private readonly launched = new WeakMap<Game, Scenario | undefined>()
  private readonly acted = new WeakSet<Game>()
  // The seed each match started from. game.seed is the generator's state,
  // and a boss jump can move game.runSeed.
  private readonly seeds = new WeakMap<Game, number>()
  readonly panel: Panel
  readonly api: LabApi
  readonly host: LabHost
  constructor(host: LabHost) {
    this.host = host
    this.api = scriptApi(this)
    this.panel = new Panel(this)
  }

  // A match the lab started or acted on records nothing to the profile.
  touched(game: Game) {
    return this.acted.has(game) || this.launched.has(game)
  }

  game() {
    const g = this.host.game()
    if (!g || !this.host.local()) throw new Error('No local match')
    return g
  }

  // Hand the live match to `fn` between sim steps. Events it emits reach
  // the renderer, the HUD, audio and the recap with the next step's.
  act<T>(fn: (game: Game) => T): T {
    const game = this.game()
    if (game.phase === 'over') throw new Error('The match is over')
    this.origin(game)
    this.acted.add(game)
    const n = game.events.length
    try {
      return fn(game)
    } finally {
      this.stash.push(...game.events.splice(n))
    }
  }

  // main.ts calls this in place of step() for a local match. Time is scaled
  // where the frame's time enters the fixed-step loop, so each tick is the
  // same length as in normal play.
  advance(game: Game, inputs: Record<string, Input>, dt: number) {
    if (game !== this.current) this.adopt(game)
    if (this.god) shield(game)
    let t = dt * this.rate
    if (this.paused) {
      t = this.steps > 0 ? 1 / 60 : 0
      if (this.steps > 0) this.steps--
    }
    step(game, inputs, t)
    if (this.stash.length) game.events.unshift(...this.stash.splice(0))
    if (this.god || this.rate !== 1 || this.paused) this.acted.add(game)
    if (!this.steps && this.stepped.length) for (const done of this.stepped.splice(0)) done()
    for (const done of this.ticked.splice(0)) done()
  }

  // Resolves after the next lab-driven frame, once a fresh match has had its first tick.
  private frame() {
    return new Promise<void>((done) => this.ticked.push(done))
  }

  // A match the lab did not start begins with the lab's switches off.
  private origin(game: Game) {
    if (!this.seeds.has(game)) this.seeds.set(game, this.launched.get(game)?.seed ?? game.runSeed)
    return this.seeds.get(game)!
  }

  private adopt(game: Game) {
    this.current = game
    this.origin(game)
    this.stash.length = 0
    if (!this.launched.has(game)) {
      this.god = false
      this.rate = 1
      this.paused = false
      this.steps = 0
    }
    this.panel.refresh()
  }

  start(s: Scenario) {
    return this.host
      .launch(() => {
        const game = build(s, player())
        this.launched.set(game, s)
        this.god = s.god
        this.rate = s.speed
        this.paused = false
        this.steps = 0
        return game
      })
      .then(() => this.frame())
      .then(() => this.panel.refresh())
  }

  // The scenario again with its seed, or the current match's mode, team and seed.
  restart() {
    const game = this.host.game()
    if (!game || !this.host.local()) throw new Error('No local match')
    const s = this.launched.get(game)
    if (s) return this.start(s)
    const roster: Player[] = game.actors
      .filter((a) => a.kind === 'player')
      .map(({ id, name, role, skin, face, avatar, gear, accessory, weapon, tint, finish, charm, bot }) => ({
        id,
        name,
        role,
        skin,
        face,
        avatar,
        gear,
        accessory,
        weapon,
        tint,
        finish,
        charm,
        bot,
      }))
    const { god, rate } = this
    const seed = this.origin(game)
    return this.host
      .launch(() => {
        const next = game.practiceBoss
          ? createBossPractice(roster[0], seed, game.difficulty)
          : createGame(game.mode, roster, seed, game.difficulty, game.venue)
        this.launched.set(next, undefined)
        this.god = god
        this.rate = rate
        this.paused = false
        return next
      })
      .then(() => this.frame())
  }

  pause(on: boolean) {
    this.paused = on
    if (!on) this.steps = 0
    this.panel.refresh()
  }

  step(ticks: number) {
    this.paused = true
    this.steps += Math.max(1, Math.round(ticks))
    this.panel.refresh()
    return new Promise<ReturnType<Lab['state']>>((done) => this.stepped.push(() => done(this.state())))
  }

  state() {
    const g = this.host.game()
    return {
      ...(g ? { ...readout(g), seed: this.host.local() ? this.origin(g) : g.runSeed } : {}),
      local: this.host.local(),
      lab: !!g && this.touched(g),
      god: this.god,
      speed: this.rate,
      paused: this.paused,
    }
  }
}

// The script API, `window.__lab`. The panel's built-in entries call it too.
function scriptApi(lab: Lab) {
  const at = (where?: string): Where => (where === 'center' ? 'center' : 'player')
  return {
    get game() {
      return lab.host.game()
    },
    get world() {
      return lab.host.world
    },
    state: () => lab.state(),
    renderer: () => lab.host.renderer(),
    act: <T>(fn: (game: Game) => T) => lab.act(fn),
    start: (s: Partial<Record<keyof Scenario, unknown>> | string = {}) =>
      lab
        .start(
          typeof s === 'string'
            ? fromQuery(new URLSearchParams(s + '&lab'), data.difficulty)!
            : scenario(s, data.difficulty),
        )
        .then(() => lab.state()),
    restart: () => lab.restart().then(() => lab.state()),
    jump: (wave: number) => lab.act((g) => jump(g, wave)),
    floor: (floor: number) => lab.act((g) => jump(g, floorWave(floor))),
    next: () => lab.act((g) => jump(g, g.wave + 1)),
    // This floor's boss wave, or with a kind the wave that kind guards.
    boss: (kind?: string) => lab.act((g) => jump(g, kind ? bossWave(g, asBoss(kind)) : bossWaveOf(g.wave))),
    spawn: (kind: string, count = 1, where?: string) =>
      lab.act((g) => {
        if (isProp(kind)) throw new Error(kind + ' is a prop. Its boss raises it')
        if (!isKind(kind)) throw new Error('Unknown enemy: ' + kind)
        return spawn(g, kind, Math.max(1, Math.min(40, Math.round(count))), at(where)).map((a) => a.id)
      }),
    killAll: () => lab.act((g) => cull(g, 'all')),
    killMinions: () => lab.act((g) => cull(g, 'minions')),
    clearRoaches: () => lab.act((g) => cull(g, 'roaches')),
    clear: () => lab.act(clear),
    wipe: () => {
      lab.god = false
      return lab.act(wipe)
    },
    god: (on = !lab.god) => {
      lab.god = on
      lab.panel.refresh()
      return on
    },
    heal: () => lab.act(mend),
    sweep: () => lab.act(sweep),
    pause: (on = !lab.paused) => {
      lab.pause(on)
      return on
    },
    // Pause, then advance this many sim ticks, one per frame.
    step: (ticks = 1) => lab.step(ticks),
    speed: (x: number) => {
      if (!(x > 0 && x <= 8)) throw new Error('Speed must be in (0, 8]')
      lab.rate = x
      lab.panel.refresh()
      return x
    },
    run: (id: string, ...args: unknown[]) => {
      const entry = labEntries().find((e) => e.id === id)
      if (!entry) throw new Error('No lab entry ' + id)
      return entry.run(lab.api, args.map(String))
    },
    actions: () => labEntries().map(({ id, group, label }) => ({ id, group, label })),
    bosses: () => [...BOSSES],
    open: () => lab.panel.open(),
    close: () => lab.panel.close(),
    form: () => lab.panel.form(),
  }
}

export function install(host: LabHost) {
  const lab = new Lab(host)
  window.__lab = lab.api
  addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'Backquote' || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (host.local()) lab.panel.toggle()
      else if (!host.game()) lab.panel.toggleForm()
    },
    true,
  )
  const s = fromQuery(new URL(location.href).searchParams, data.difficulty)
  if (s) void lab.start(s)
  return lab
}
