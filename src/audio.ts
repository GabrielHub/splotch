import type { Element, Game, GameEvent } from './model'
import { bossFor, isBoss } from './enemies'
import { FLOORS, RIDE, floorOf, isBossWave, openingLayout, waveInFloor } from './systems/tower'
import { HushClock, hushScore } from './hushScore'
import type { Profile } from './profile'
import { intensity, score, songs, arrangements, type Energy, type Song } from './music'
import { chime, effect, footfall, hoist, mix } from './sfx'
import type { Footfall } from './footfalls'
import { OPEN_AIR, Synth } from './synth'

type Settings = Pick<Profile, 'sound' | 'musicVolume' | 'effectsVolume' | 'track'>

// Keep the beat on the audio clock, even when the renderer misses a frame.
export class ScoreClock {
  private next = 0
  private lastFrame = 0
  private lookahead = 0
  private step = 0

  start(now: number, restart: boolean) {
    this.next = now + 0.012
    this.step = restart ? 0 : this.step - (this.step % 4)
    this.lastFrame = now
    this.lookahead = 0.75
  }

  schedule(song: Song, now: number, emit: (step: number, time: number) => void) {
    const { bpm, swing } = songs[song]
    const tick = 15 / bpm
    // Keep roughly a beat queued for a sudden stall on the first cast.
    // Cover two frames during sustained slowdown, then ease back down.
    const elapsed = now - this.lastFrame
    this.lastFrame = now
    this.lookahead = Math.min(1, Math.max(0.55, elapsed * 2, this.lookahead - elapsed * 0.2))
    // Skip elapsed ticks after a stall instead of firing a backlog.
    if (this.next < now) {
      const skipped = Math.ceil((now - this.next) / tick)
      this.next += skipped * tick
      this.step += skipped
    }
    while (this.next < now + this.lookahead) {
      emit(this.step, this.next + tick * swing[this.step % 4])
      this.step++
      this.next += tick
    }
  }
}

// How far the air has closed over the score and over everything else, in Hz.
// Choir Loft goes quiet wave by wave, and Hush holds the rest until it is won back.
const FADING = [
  [5200, 9000],
  [2400, 6000],
  [1100, 3800],
  [480, 2400],
]
const HUSHED = [520, 1100, 2600, 7000, OPEN_AIR]
const inLoft = (game?: Game) =>
  game?.mode === 'horde' &&
  !game.practiceBoss &&
  floorOf(game.wave) <= FLOORS &&
  bossFor(floorOf(game.wave)) === 'hush'

export class Sound {
  private synth?: Synth
  private settings: Settings
  private locals = new Set<string>()
  private charge = new Map<string, number>()
  private duckUntil = 0
  private cooldown = new Map<string, number>()
  private activeUntil = 0
  private lastTick = -1
  private seed = 0
  private shuffled = arrangements[0]
  private playing?: Song | 'hush'
  private hush = new HushClock()
  private hushed = NaN
  private transport?: ReturnType<Synth['stage']>
  private clock = new ScoreClock()
  private energy: Energy = 1
  private phase?: Game['phase']
  private lesson?: string

  constructor(settings: Settings) {
    this.settings = settings
  }

  enable() {
    if (!window.AudioContext) return
    if (!this.synth) {
      this.synth = new Synth(new AudioContext())
      this.configure()
    }
    const ctx = this.synth.ctx
    if (ctx.state === 'suspended') void ctx.resume()
  }

  configure() {
    const s = this.synth
    if (!s) return
    const { sound, musicVolume, effectsVolume } = this.settings
    const now = s.ctx.currentTime
    const audible = sound && !document.hidden
    s.master.gain.setTargetAtTime(audible ? 0.68 : 0, now, 0.009)
    s.music.gain.setTargetAtTime(musicVolume / 100, now, 0.012)
    s.effects.gain.setTargetAtTime(effectsVolume / 100, now, 0.012)
    s.clear.gain.setTargetAtTime(effectsVolume / 100, now, 0.012)
    if (!audible || !musicVolume) this.stop()
  }

  begin(game: Game, self: string, couch: boolean) {
    this.locals = new Set(
      couch ? game.actors.filter((a) => a.kind === 'player' && !a.bot).map((a) => a.id) : [self],
    )
    this.cooldown.clear()
    this.charge.clear()
    this.activeUntil = 0
    this.phase = game.phase
    this.lesson = game.tutorial?.stage
    this.seed = openingLayout(game)
    this.shuffled = arrangements[this.seed % arrangements.length]
    this.playing = undefined
    this.stop()
    if (this.settings.sound && this.settings.musicVolume && this.settings.track !== 'classic')
      void this.synth?.loadBand()
  }

  private effects() {
    const s = this.synth
    if (s?.ctx.state !== 'running' || !this.settings.sound || !this.settings.effectsVolume || document.hidden)
      return
    return s
  }

  private cue() {
    const s = this.effects()
    return s?.voice(s.effects)
  }

  tick() {
    const now = this.synth?.ctx.currentTime
    if (now === undefined || now - this.lastTick < 0.055) return
    this.lastTick = now
    this.cue()?.('keys', 720, 410, 0.07, 0.086)
  }

  select(action: 'back' | 'equip' | 'locked' | 'start' | 'confirm') {
    const play = this.cue()
    if (!play) return
    if (action === 'locked') {
      play('buzz', 154, 115, 0.09, 0.11)
      play('buzz', 154, 115, 0.09, 0.11, 0.095)
      return
    }
    if (action === 'equip') {
      play('noise', 6600, 280, 0.1, 0.15)
      play('keys', 440, 660, 0.2, 0.105, 0.035)
      return
    }
    if (action === 'start') {
      play('noise', 420, 5300, 0.36, 0.21, 0, 0.12)
      play('triangle', 92, 360, 0.29, 0.14)
      return
    }
    const back = action === 'back'
    play('triangle', back ? 490 : 240, back ? 170 : 690, 0.105, 0.115)
    play('noise', 3800, 1100, 0.06, 0.08)
  }

  mix(key: Element) {
    const play = this.cue()
    if (play) mix(play, key)
  }

  clear() {
    this.cue()?.('keys', 740, 115, 0.22, 0.13)
  }

  slam() {
    this.stop()
    const play = this.cue()
    if (!play) return
    play('triangle', 128, 31, 0.85, 0.34)
    play('noise', 2600, 90, 0.5, 0.26)
    play('buzz', 74, 38, 0.36, 0.12, 0.03)
  }

  finish(game: Game, unlocked: boolean) {
    this.stop()
    const play = this.cue()
    if (!play) return
    // Outside versus the winner only marks the clear, which the whole team shares.
    const pvp = game.mode === 'pvp'
    const win = pvp ? !!game.winner && this.locals.has(game.winner) : !!game.winner
    const draw = pvp && !game.winner
    chime(play, win ? [330, 415, 495, 660, 990] : draw ? [392, 440, 392] : [330, 294, 247, 165], 0.22, 0.135)
    if (unlocked) chime(play, [660, 830, 990, 1320], 1.15, 0.067)
  }

  event(e: GameEvent, game: Game, focusX: number) {
    // A roach's splash is silent. A lesser blow of a big mix is only softer.
    if (e.small && e.kind !== 'impact') return
    const mine = this.locals.has(e.owner)
    const incoming = !!e.target && this.locals.has(e.target)
    if ((mine && e.kind === 'cast') || (e.kind === 'hit' && (incoming || mine)))
      this.activeUntil = game.time + 3
    const s = this.effects()
    if (!s || (!mine && !incoming && e.kind === 'hit')) return
    const owner = game.actors.find((a) => a.id === e.owner)
    const boss = !!owner && isBoss(owner.kind)
    const local = incoming || mine || e.kind === 'wave' || e.kind === 'draft' || e.kind === 'crack' || boss
    // Coalesce simultaneous fan shots, rubble, crowd hits and network
    // batches. Keep separate slots for local releases and incoming damage.
    const key = [e.kind, incoming, mine, boss, !!e.hazard, !!e.weak, !!e.resist].join('/')
    const now = s.ctx.currentTime
    if (now < (this.cooldown.get(key) ?? 0)) return
    const gap = e.kind === 'spawn' ? 0.16 : e.kind === 'impact' ? 0.055 : 0.045
    if (!(mine && (e.kind === 'cast' || e.kind === 'dash'))) this.cooldown.set(key, now + gap)
    const pan =
      e.kind === 'wave' || e.kind === 'draft' ? 0 : Math.max(-0.78, Math.min(0.78, (e.x - focusX) / 16))
    const scale = (e.small ? 0.5 : 1) * (local ? 0.93 : 0.43) * (1 + (e.charge ?? 0) * 0.16)
    const won = e.kind === 'ring' || e.kind === 'chord' || e.kind === 'voice'
    const play = s.voice(won ? s.clear : s.effectBus(pan), now, scale)
    effect(play, e, owner, mine, incoming)
    // Give boss cues, breaking armor and local knockouts a moment above
    // the score. The stage gain is independent of the user's music slider.
    const priority =
      e.kind === 'crack' || (incoming && e.kind === 'death') || e.kind === 'quench' || e.kind === 'pin'
    if (priority && this.transport && now >= this.duckUntil) {
      const gain = this.transport.output.gain
      const release = now + 0.18
      gain.setTargetAtTime(0.72, now, 0.008)
      gain.setTargetAtTime(1, release, 0.13)
      this.duckUntil = release + 0.27
    }
  }

  footfalls(contacts: readonly Footfall[], focusX: number) {
    const s = this.effects()
    if (!s) return
    const now = s.ctx.currentTime
    for (const step of contacts) {
      if (!this.locals.has(step.id) || (step.kind === 'dash' && step.surface !== 'water')) continue
      // Coalesce couch footsteps. Let a landing cut through, and play just
      // one splash for a dash even when it leaves a long trail in the water.
      const key = 'feet/' + step.kind
      if (now < (this.cooldown.get(key) ?? 0)) continue
      this.cooldown.set(key, now + (step.kind === 'dash' ? 0.2 : 0.085))
      const pan = Math.max(-0.65, Math.min(0.65, (step.x - focusX) / 16))
      footfall(s.voice(s.effectBus(pan), now, step.weight), step)
    }
  }

  private progress(game: Game) {
    const stage = game.tutorial?.stage
    if (game.phase === 'exit' && this.phase !== 'exit') {
      const play = this.cue()
      if (play) chime(play, [330, 440, 554, 660, 880, 1108], 0, 0.13)
    } else if (game.phase === 'ascend' && this.phase === 'exit') {
      const play = this.cue()
      if (play) hoist(play, RIDE)
    } else if ((game.phase === 'break' && this.phase !== 'break') || (stage && stage !== this.lesson)) {
      const play = this.cue()
      if (play) chime(play, [392, 494, 587, 784])
    }
    this.phase = game.phase
    this.lesson = stage
    for (const a of game.actors) {
      if (!this.locals.has(a.id)) continue
      const level = a.attack ? Math.floor(a.charge * 4) : 0
      if (level > (this.charge.get(a.id) ?? 0)) {
        const play = this.cue()
        if (play) {
          const f = [0, 220, 330, 440, 660][level]
          play('triangle', f * 0.84, f, 0.17, 0.096)
          if (level === 4) play('keys', 990, 990, 0.38, 0.068, 0.045)
        }
      }
      this.charge.set(a.id, level)
    }
  }

  private stop() {
    if (!this.transport) return
    // Retire this bus so already scheduled notes can't leak into the
    // next song or resume after a mute. All sources have finite lifetimes.
    const { output } = this.transport
    const now = output.context.currentTime
    if (this.duckUntil > now) output.gain.cancelScheduledValues(now)
    this.duckUntil = 0
    output.gain.setTargetAtTime(0, now, 0.024)
    this.transport = undefined
  }

  // Silence is a filter, so nothing the settings control moves.
  private muffle(game: Game | undefined) {
    let score = OPEN_AIR,
      world = OPEN_AIR
    if (inLoft(game) && game!.phase !== 'over' && game!.phase !== 'exit') {
      if (isBossWave(game!.wave)) {
        const boss = game!.actors.find((a) => a.hush && a.hp > 0)
        if (boss) world = HUSHED[boss.hush!.voices]
      } else [score, world] = FADING[waveInFloor(game!.wave) - 1]
    }
    if (world === this.hushed || !this.synth) return
    this.hushed = world
    this.synth.muffle(score, world)
  }

  // Hush's fight has its own score, played on the fight's clock.
  private quiet(game: Game, s: Synth) {
    const now = s.ctx.currentTime
    if (this.playing !== 'hush') {
      this.stop()
      this.hush.reset()
      this.playing = 'hush'
    }
    if (game.phase === 'intro') return
    const boss = game.actors.find((a) => a.hush && a.hp > 0)
    if (boss) this.hush.follow(boss.hush!.song, now)
    // Nothing but the last escorts is left, or a player joined after the end.
    else if (!this.hush.started) this.hush.follow(0, now)
    if (!this.transport) {
      void s.loadBand()
      this.transport = s.stage()
    }
    const { input } = this.transport
    this.hush.schedule(now, (tick, time) => hushScore(s.voice(input, time), boss?.hush, tick))
  }

  track(game: Game | undefined, preview: boolean) {
    if (game) this.progress(game)
    this.muffle(game)
    const s = this.synth
    if (
      !s ||
      s.ctx.state !== 'running' ||
      !this.settings.sound ||
      !this.settings.musicVolume ||
      document.hidden ||
      (!game && !preview)
    )
      return this.stop()
    if (game && inLoft(game) && isBossWave(game.wave) && game.phase !== 'over') return this.quiet(game, s)
    const song = this.settings.track === 'shuffle' ? this.shuffled : this.settings.track
    const now = s.ctx.currentTime
    const changed = this.playing !== song
    if (changed) this.stop()
    if (!this.transport) {
      if (song !== 'classic') void s.loadBand()
      this.playing = song
      this.transport = s.stage(song === 'classic')
      this.clock.start(now, changed)
    }
    const { input } = this.transport
    this.clock.schedule(song, now, (step, time) => {
      if (step % 4 === 0) this.energy = game ? intensity(game, this.locals, game.time < this.activeUntil) : 2
      score(s.voice(input, time), song, step, this.energy, this.seed)
    })
  }
}
