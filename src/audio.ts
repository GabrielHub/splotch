import { victor } from './crews.ts'
import type { Element, Game, GameEvent } from './model'
import { DROPS, rideTime, whereabouts } from './ascent'
import { isBoss } from './enemies'
import { isBossWave, placeAfter, placeOf, RIDE, waveInFloor } from './systems/tower'
import { HushClock, hushScore } from './hushScore'
import type { Profile } from './profile'
import { intensity, isWritten, score, type Energy } from './music'
import { barOf, lengthOf, playersOf } from './songbook'
import { BOSS_SONGS, FIGHTS, STAGE_SONGS, gridOf, songs, stepSeconds, type Song } from './trackMeta'
import {
  chestLanding,
  chime,
  effect,
  footfall,
  hoist,
  menuCue,
  mix,
  pulse,
  stageCue,
  staged,
  tone,
} from './sfx'
import type { Cue } from './stagecraft/cues'
import { place } from './ambience'
import { BEAT, LOW } from './heartbeat'
import type { Footfall } from './footfalls'
import { distance } from './collision.ts'
import { bearing, behind, nearest } from './earshot'
import { Flybys } from './flyby'
import { OPEN_AIR, Synth, type Play } from './synth'

type Settings = Pick<Profile, 'sound' | 'musicVolume' | 'effectsVolume' | 'track'> &
  Partial<Pick<Profile, 'headphones'>>

// Keep the beat on the audio clock, even when the renderer misses a frame.
export class ScoreClock {
  private next = 0
  private lastFrame = 0
  private lookahead = 0
  private step = 0

  start(now: number, restart: boolean, grid = 4) {
    this.next = now + 0.012
    this.step = restart ? 0 : this.step - (this.step % grid)
    this.lastFrame = now
    this.lookahead = 0.75
  }

  // Begin the next song exactly where the last one stopped.
  follow() {
    this.step = 0
    return this.next
  }

  // The first step from here that starts a bar.
  bar(steps: number) {
    return Math.max(1, Math.ceil(this.step / steps)) * steps
  }

  // Beats since the song began, as heard rather than as queued.
  beat(now: number, song: Song) {
    return (this.step - (this.next - now) / stepSeconds(song)) / gridOf(song)
  }

  // Returns true once everything before `until` has been queued.
  schedule(song: Song, now: number, emit: (step: number, time: number) => void, until = Infinity) {
    const swing: readonly number[] = songs[song].swing
    const tick = stepSeconds(song)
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
      if (this.step >= until) return true
      emit(this.step, this.next + tick * swing[this.step % swing.length])
      this.step++
      this.next += tick
    }
    return false
  }
}

// How far the air has closed over the score and over everything else, in Hz.
// The band also loses a part with each wave of Choir Loft after the first. Hush
// holds the rest until it is won back.
const FADING = [
  [5200, 9000],
  [2400, 6000],
  [1100, 3800],
  [480, 2400],
]
const HUSHED = [520, 1100, 2600, 7000, OPEN_AIR]
const inLoft = (game?: Game) => !!game && game.mode === 'horde' && placeOf(game) === 'Choir Loft'

// The songs that suit what is on screen. Every client picks its own.
export function repertoire(game: Game): readonly Song[] {
  const tower = game.mode === 'horde' && !game.practiceBoss
  // The next stage's song carries the ride up to it.
  const riding = game.phase === 'ascend'
  if ((tower && isBossWave(game.wave) && !riding) || game.actors.some((a) => isBoss(a.kind) && a.hp > 0))
    return BOSS_SONGS
  // Practice and the plain court have no stage, and no songs of their own.
  return STAGE_SONGS[(riding ? placeAfter(game) : placeOf(game)) ?? ''] || FIGHTS
}

// A boss's song holds something back until the fight turns.
export function bossEnergy(game: Game, energy: Energy): Energy {
  const boss = game.actors.find((a) => isBoss(a.kind) && a.hp > 0)
  return energy && boss ? (boss.hp <= boss.maxHp / 2 ? 3 : 2) : energy
}

// Shuffle plays whatever has gone unheard the longest.
export class Shelf {
  private heard: Song[] = []
  pick(pool: readonly Song[], random = Math.random) {
    const fresh = pool.filter((s) => !this.heard.includes(s))
    const song = fresh.length
      ? fresh[Math.floor(random() * fresh.length)]
      : this.heard.find((s) => pool.includes(s))!
    this.heard = [...this.heard.filter((s) => s !== song), song]
    return song
  }
}

// How close the one player this screen follows is to a knockout, 0 to 1.
export function danger(game: Game, locals: ReadonlySet<string>) {
  if (game.phase !== 'playing' || locals.size !== 1) return 0
  const me = game.actors.find((a) => locals.has(a.id))
  return me && me.hp > 0 ? Math.max(0, 1 - me.hp / (me.maxHp * LOW)) : 0
}

const warnings = new Set<GameEvent['kind']>([
  'press',
  'sweep',
  'tumble',
  'shift',
  'tint',
  'quench',
  'fury',
  'rake',
  'bloom',
  'erupt',
  'stamp',
  'slam',
  'pin',
  'ring',
  'chord',
  'voice',
  'bowl',
  'strike',
  'snort',
  'sneeze',
  'jackpot',
  'rift',
  'plunge',
  'snap',
  'clamp',
  'pop',
  'spines',
  'thud',
  'weigh',
  'poise',
  'cleave',
  'doom',
  'splat',
  'spit',
  'gulp',
  'lunge',
  'flare',
])
const spacing: Partial<Record<GameEvent['kind'], number>> = {
  heal: 0.66,
  spawn: 0.28,
  break: 0.28,
  death: 0.21,
  crack: 0.32,
  // One reaction can ring two of Hush's notes at once. Sound both.
  ring: 0,
  // One landing can take back several slimes.
  gulp: 0.07,
  // A rack goes over pin by pin.
  bowl: 0.04,
  // Every hit on a pan is counted out loud.
  weigh: 0.05,
  // A handful of coins picked up in one sweep is a run of notes.
  coin: 0.05,
  mint: 0.09,
}

// A shared allowance for the rest of the arena. Separate cooldowns keep
// a volley from taking the place of a warning or a local player's input.
export class CombatMix {
  private next = new Map<string, number>()
  private refill = 0
  private available = 2

  // One instant strike can report a release, reaction, several hits,
  // chains, a landing and a beam. Keep one of each shared texture. A
  // second couch player gets their own stroke even in the same frame.
  stroke(play: Play, kind: GameEvent['kind'], source: string, now: number): Play {
    if (kind !== 'cast' && kind !== 'reaction' && kind !== 'impact') return play
    return (wave, ...args) => {
      if (wave === 'arc' || wave === 'brush' || wave === 'splash' || wave === 'flame') {
        const key = source + '/' + wave
        if (kind !== 'cast' && now < (this.next.get(key) ?? 0)) return
        this.next.set(key, now + 0.055)
      }
      play(wave, ...args)
    }
  }

  admit(e: GameEvent, now: number, mine: boolean, incoming: boolean, boss: boolean) {
    const kind = e.kind
    if (!mine && !incoming && (kind === 'hit' || kind === 'heal')) return
    const priority =
      warnings.has(kind) ||
      kind === 'crack' ||
      kind === 'recall' ||
      (kind === 'spawn' && !!e.heavy && e.owner === e.target && !boss) ||
      (kind === 'death' && (incoming || !!e.heavy))
    const distant = !priority && !mine && !incoming && !boss && kind !== 'wave' && kind !== 'draft'
    const release = mine && (kind === 'cast' || kind === 'dash' || kind === 'dud' || kind === 'recall')
    const source = release ? e.owner : incoming ? 'incoming' : mine ? 'local' : boss ? 'boss' : 'arena'
    const accent = !!e.heavy || !!e.hazard
    // Secondary blows can't take the place of the next full impact.
    const key = [kind, source, e.small ? 'small' : accent].join('/')
    if (now < (this.next.get(key) ?? 0)) return
    if (distant) {
      // A remote spell already has a release and a landing. Let only
      // the local player hear its internal chains and transformations.
      if (kind === 'chain' || kind === 'reaction' || kind === 'dash') return
      this.available = Math.min(2, this.available + (now - this.refill) * 7)
      this.refill = now
      if (this.available < 1) return
      this.available--
    }
    const gap = spacing[kind] ?? (release ? 0.035 : distant ? 0.14 : 0.086)
    this.next.set(key, now + gap)
    return { distant, priority }
  }
}

// Some sound cards run at 192 kHz, where the same fight takes five times the work and
// headphones would take most of a processor. Nobody hears past half of this.
const FASTEST = 48000
function openContext() {
  const ctx = new AudioContext()
  if (ctx.sampleRate <= FASTEST) return ctx
  void ctx.close()
  return new AudioContext({ sampleRate: FASTEST })
}

export class Sound {
  private context?: AudioContext
  private synth?: Synth
  // The press that wakes the sound is heard too. Its clock starts a moment later.
  private wakeUntil = 0
  private settings: Settings
  private locals = new Set<string>()
  private charge = new Map<string, number>()
  private duckUntil = 0
  private quietUntil = 0
  private scene = new CombatMix()
  private cooldown = new Map<string, number>()
  private activeUntil = 0
  private lastTick = -1
  private seed = 0
  private shelf = new Shelf()
  // A song waiting for its instruments, and the one that follows it.
  private opening?: Song
  private coming?: Song
  private until = Infinity
  private playing?: Song | 'hush'
  private hush = new HushClock()
  private hushed = NaN
  private transport?: ReturnType<Synth['stage']>
  private clock = new ScoreClock()
  private energy: Energy = 1
  private fought?: Song
  private phase?: Game['phase']
  private ride?: number
  private lesson?: string
  private sole = place().sole
  private throb = -1
  private readonly flybys = new Flybys()

  constructor(settings: Settings) {
    this.settings = settings
  }

  // Build the instrument before the first press, which would otherwise stop the
  // picture. The browser keeps it silent until then. `pause` finds a moment
  // when nothing is moving, for each of the two steps that stop the screen.
  async prepare(pause: () => Promise<void>) {
    if (!window.AudioContext || !this.settings.sound) return
    await pause()
    if (this.synth || this.context) return
    this.context = openContext()
    await pause()
    this.build()
  }

  private build() {
    if (this.synth) return this.synth
    this.synth = new Synth((this.context ??= openContext()))
    this.configure()
    return this.synth
  }

  enable() {
    if (!window.AudioContext) return
    const { ctx } = this.build()
    if (ctx.state !== 'suspended') return
    void ctx.resume()
    // A gamepad can't unlock sound. Its cues would pile up on a stopped clock.
    if (navigator.userActivation?.isActive !== false) this.wakeUntil = performance.now() + 250
  }

  configure() {
    const s = this.synth
    if (!s) return
    const { sound, musicVolume, effectsVolume } = this.settings
    const now = s.ctx.currentTime
    const audible = sound && !document.hidden
    void s.wear(!!this.settings.headphones)
    s.master.gain.setTargetAtTime(audible ? 0.68 : 0, now, 0.009)
    // Calibrate the two stems before the master. At the saved defaults
    // the band carries the average level and close hits supply the peaks.
    s.music.gain.setTargetAtTime((musicVolume / 100) * 1.22, now, 0.012)
    s.effects.gain.setTargetAtTime((effectsVolume / 100) * 0.59, now, 0.012)
    s.clear.gain.setTargetAtTime((effectsVolume / 100) * 0.59, now, 0.012)
    if (!audible || !musicVolume) this.stop()
  }

  begin(game: Game, self: string, couch: boolean) {
    this.locals = new Set(
      couch ? game.actors.filter((a) => a.kind === 'player' && !a.bot).map((a) => a.id) : [self],
    )
    this.scene = new CombatMix()
    if (this.synth && this.quietUntil) {
      const now = this.synth.ctx.currentTime
      this.synth.background.gain.cancelScheduledValues(now)
      this.synth.background.gain.setTargetAtTime(1, now, 0.012)
      this.quietUntil = 0
    }
    this.cooldown.clear()
    this.charge.clear()
    this.activeUntil = 0
    this.phase = game.phase
    this.ride = rideTime(game)
    this.lesson = game.tutorial?.stage
    this.seed = game.runSeed
    this.playing = this.fought = undefined
    this.stop(0.18)
    if (this.settings.sound && this.settings.musicVolume && this.settings.track !== 'classic')
      void this.synth?.loadBand()
  }

  private effects() {
    const s = this.synth
    if (!s || !this.settings.sound || !this.settings.effectsVolume || document.hidden) return
    if (s.ctx.state !== 'running' && performance.now() > this.wakeUntil) return
    return s
  }

  private cue() {
    const s = this.effects()
    return s?.voice(s.close)
  }

  tick() {
    const now = this.synth?.ctx.currentTime
    if (now === undefined || now - this.lastTick < 0.055) return
    this.lastTick = now
    const play = this.cue()
    if (play) menuCue(play, 'tick')
  }

  select(action: 'back' | 'equip' | 'locked' | 'start' | 'confirm') {
    const play = this.cue()
    if (play) menuCue(play, action)
  }

  mix(key: Element) {
    const play = this.cue()
    if (play) mix(play, key)
  }

  clear() {
    const play = this.cue()
    if (play) menuCue(play, 'clear')
  }

  stage(kind: 'land' | 'step' | 'catch') {
    const play = this.cue()
    if (play) stageCue(play, kind)
  }

  // The beat the soundtrack is on and how many pass each second.
  get beat() {
    const now = this.synth?.ctx.currentTime
    if (!this.transport || now === undefined || !this.playing || this.playing === 'hush') return
    return { pulse: this.clock.beat(now, this.playing), tempo: songs[this.playing].bpm / 60 }
  }

  // What to call the song that is playing.
  get title() {
    return this.transport && this.playing && this.playing !== 'hush' ? songs[this.playing].name : ''
  }

  slam() {
    this.stop()
    const play = this.cue()
    if (play) menuCue(play, 'slam')
  }

  finish(game: Game, unlocked: boolean) {
    this.stop()
    const play = this.cue()
    if (!play) return
    // Outside versus the winner only marks the clear, which the whole team shares.
    const pvp = game.mode === 'pvp'
    const win = pvp ? [...this.locals].some((id) => victor(game, id)) : !!game.winner
    const draw = pvp && !game.winner
    chime(play, win ? [53, 60, 63, 68, 72, 77] : draw ? [65, 68, 65] : [65, 63, 60, 56, 53], 0.22, 0.135)
    if (unlocked) chime(play, [68, 72, 75, 80], 1.15, 0.067)
  }

  // A beat of a boss's entrance or death. It is in the middle of the picture.
  scenery(cue: Cue) {
    const s = this.effects()
    if (s) staged(s.voice(s.effectBus(0, false)), cue)
  }

  event(e: GameEvent, game: Game, focusX: number) {
    // Skip roach splashes before looking up their owners.
    if (e.small && e.kind !== 'impact' && e.kind !== 'recall') return
    const mine = this.locals.has(e.owner)
    const incoming = !!e.target && this.locals.has(e.target)
    if ((mine && (e.kind === 'cast' || e.kind === 'wash')) || (e.kind === 'hit' && (incoming || mine)))
      this.activeUntil = game.time + 3
    const s = this.effects()
    if (!s) return
    const owner = game.actors.find((a) => a.id === e.owner)
    const boss = !!owner && isBoss(owner.kind)
    const now = s.ctx.currentTime
    const lane = this.scene.admit(e, now, mine, incoming, boss)
    if (!lane) return
    const pan = e.kind === 'wave' ? 0 : Math.max(-0.78, Math.min(0.78, (e.x - focusX) / 16))
    // Blows past the edge of the screen lose their weight, then their edge. Cover
    // takes the edge off too, but never off a warning, a boss, which stands taller
    // than any of it, or a player's own blows. A call to everybody has no place.
    const ear = nearest(game, this.locals, e)
    const others = !mine && !incoming
    const call = e.kind === 'wave' || e.kind === 'draft'
    const away = ear && others ? Math.max(0, distance(ear, e) - 8) : 0
    const hidden = others && !lane.priority && !boss && !call && behind(game, this.locals, e)
    const scale =
      (e.small ? 0.5 : 1) *
      (lane.distant ? 0.27 : 1) *
      (1 + (e.charge ?? 0) * 0.12) *
      (1 / (1 + away * 0.055))
    // What the team wins back from Hush isn't muffled with the rest.
    const won = e.kind === 'ring' || e.kind === 'chord' || e.kind === 'voice'
    const voice = s.voice(
      won
        ? s.ringing
        : s.effectBus(
            pan,
            lane.distant || (away > 9 && !lane.priority),
            hidden,
            ear && !call ? bearing(game, ear, e) : undefined,
          ),
      now,
      scale,
    )
    const play = this.scene.stroke(voice, e.kind, mine ? e.owner : boss ? 'boss' : 'arena', now)
    effect(play, e, owner, mine, incoming, placeOf(game))

    // Move the crowd back for a warning. Keep the groove steady on
    // routine hits, and keep the player's volume controls independent.
    if (lane.priority) {
      const release = now + 0.18
      if (release > this.quietUntil) {
        const bed = s.background.gain
        bed.cancelScheduledValues(now)
        bed.setTargetAtTime(0.32, now, 0.009)
        bed.setTargetAtTime(1, release, 0.17)
        this.quietUntil = release
      }
      if (this.transport && now >= this.duckUntil) {
        const gain = this.transport.output.gain
        gain.setTargetAtTime(0.81, now, 0.012)
        gain.setTargetAtTime(1, release, 0.17)
        this.duckUntil = release + 0.35
      }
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
      footfall(s.voice(s.effectBus(pan), now, step.weight), step, this.sole)
    }
  }

  private progress(game: Game) {
    const stage = game.tutorial?.stage
    const ride = rideTime(game)
    if (ride !== undefined && (ride < RIDE || this.phase === 'ascend')) {
      const play = this.cue()
      if (play) hoist(play, this.ride, ride)
    }
    this.ride = ride
    if (game.phase === 'draft' && this.phase !== 'draft') {
      const play = this.cue()
      if (play) chime(play, [53, 60, 65, 68, 72], 0, 0.13)
      // The next stage's song has the whole vote to get its players in.
      const s = this.settings.track === 'shuffle' ? this.effects() : undefined
      if (s) for (const song of repertoire({ ...game, phase: 'ascend' })) this.ready(song, s)
      // Someone who comes back late finds the chests standing.
      if (play && this.phase === 'playing') DROPS.forEach((d, i) => chestLanding(play, d.lands, i === 2))
    } else if ((game.phase === 'break' && this.phase !== 'break') || (stage && stage !== this.lesson)) {
      const play = this.cue()
      if (play) chime(play, [60, 63, 68, 72])
    }
    this.phase = game.phase
    this.lesson = stage
    for (const a of game.actors) {
      if (!this.locals.has(a.id)) continue
      const level = a.attack ? Math.floor(a.charge * 4) : 0
      if (level > (this.charge.get(a.id) ?? 0)) {
        const play = this.cue()
        if (play) {
          tone(play, [0, 53, 60, 65, 72][level], level === 4 ? 0.103 : 0.054)
          if (level === 4) tone(play, 77, 0.068, 0.042, 0.43)
        }
      }
      this.charge.set(a.id, level)
    }
  }

  // `fade` is how slowly it goes, and `at` when it starts to.
  private stop(fade = 0.024, at = 0) {
    this.opening = this.coming = undefined
    this.until = Infinity
    if (!this.transport) return
    // Retire this bus so already scheduled notes can't leak into the
    // next song or resume after a mute. All sources have finite lifetimes.
    const { output } = this.transport
    const now = output.context.currentTime
    if (this.duckUntil > now) output.gain.cancelScheduledValues(now)
    this.duckUntil = 0
    output.gain.setTargetAtTime(0, Math.max(now, at), fade)
    this.transport = undefined
  }

  // Silence is a filter, so nothing the settings control moves.
  private muffle(game: Game | undefined) {
    let score = OPEN_AIR,
      world = OPEN_AIR
    if (inLoft(game) && game!.phase !== 'over' && game!.phase !== 'draft') {
      if (isBossWave(game!.wave)) {
        const boss = game!.actors.find((a) => a.hush && a.hp > 0)
        if (boss) world = HUSHED[boss.hush!.voices]
      } else [score, world] = FADING[waveInFloor(game!.wave) - 1]
    }
    // The band steps back to make room for a pulse.
    if (game && danger(game, this.locals)) score = Math.min(score, 1700)
    const key = score * 1e5 + world
    if (key === this.hushed || !this.synth) return
    this.hushed = key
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
      if (s.warmingUp) return
      this.transport = s.stage()
    }
    const { input } = this.transport
    this.hush.schedule(now, (tick, time) => hushScore(s.voice(input, time), boss?.hush, tick))
  }

  // The air of the place, and the pulse of a player in trouble.
  private surround(game: Game | undefined, focusX: number) {
    const s = this.effects()
    if (!game || !s || game.phase === 'over') {
      this.flybys.stop()
      return this.synth?.enter(undefined)
    }
    this.flybys.update(game, this.locals, focusX, s)
    const here = place(whereabouts(game))
    this.sole = here.sole
    // Hush has taken even the wind.
    s.enter(here, inLoft(game) && isBossWave(game.wave))
    s.live(game.phase === 'playing')
    const risk = danger(game, this.locals)
    const beat = Math.floor(game.time / BEAT)
    if (risk && beat !== this.throb) pulse(s.voice(s.effects), risk)
    this.throb = beat
  }

  // `scene` is what is on screen when no fight is.
  track(game: Game | undefined, scene?: 'menu' | 'audio', focusX = 0) {
    if (game) this.progress(game)
    this.surround(game, focusX)
    this.muffle(game)
    const s = this.synth
    if (
      !s ||
      s.ctx.state !== 'running' ||
      !this.settings.sound ||
      !this.settings.musicVolume ||
      document.hidden ||
      (!game && !scene)
    )
      return this.stop()
    if (game && inLoft(game) && isBossWave(game.wave) && game.phase !== 'over') return this.quiet(game, s)
    if (this.playing === 'hush') this.stop(0.3)
    const now = s.ctx.currentTime
    // Outside a fight nobody waits for the bar to end.
    if (this.transport && !game && !this.fits(this.playing as Song, game, scene)) this.stop(0.12)
    if (!this.transport) {
      if (this.opening && !this.fits(this.opening, game, scene)) this.opening = undefined
      const song = (this.opening ??= this.choose(game, scene))
      if (!this.ready(song, s)) return
      const changed = this.playing !== song
      this.open(song, s)
      this.clock.start(now, changed, gridOf(song))
    }
    const song = this.playing as Song
    this.plan(game, scene, song, s)
    const { input } = this.transport!
    const parts = inLoft(game) && game!.phase !== 'over' ? 5 - waveInFloor(game!.wave) : 4
    const done = this.clock.schedule(
      song,
      now,
      (step, time) => {
        if (step % gridOf(song) === 0) {
          this.energy = game
            ? intensity(game, this.locals, game.time < this.activeUntil)
            : scene === 'menu'
              ? 1
              : 2
          if (game && isWritten(song)) this.energy = bossEnergy(game, this.energy)
        }
        score(s.voice(input, time), song, step, this.energy, this.seed, parts)
      },
      this.until,
    )
    if (!done) return
    const next = this.coming
    // Go round again if the next song isn't ready to play.
    if (!next || !this.ready(next, s)) this.until = Infinity
    else {
      this.stop(0.3, this.clock.follow())
      this.open(next, s)
    }
  }

  private fits(song: Song, game: Game | undefined, scene?: 'menu' | 'audio') {
    if (!game && scene === 'menu') return song === 'blankpage'
    if (this.settings.track !== 'shuffle') return song === this.settings.track
    return (game ? repertoire(game) : [...FIGHTS, ...BOSS_SONGS]).includes(song)
  }

  // Look for a reason to move on: the song is over, or the fight has gone
  // somewhere it doesn't belong.
  private plan(game: Game | undefined, scene: 'menu' | 'audio' | undefined, song: Song, s: Synth) {
    const astray = !this.fits(song, game, scene)
    if (this.coming && !this.fits(this.coming, game, scene)) {
      this.coming = undefined
      this.until = Infinity
    }
    const ends = isWritten(song) && song !== 'blankpage' && !BOSS_SONGS.includes(song)
    if (!this.coming) {
      if (!astray && (!ends || this.settings.track !== 'shuffle')) return
      const next = this.choose(game, scene, song)
      if (next === song) return
      this.coming = next
    }
    if (!this.ready(this.coming, s)) return
    if (astray) this.until = Math.min(this.until, this.clock.bar(barOf(song)))
    else if (this.until === Infinity && ends) this.until = this.clock.bar(lengthOf(song))
  }

  private choose(game: Game | undefined, scene?: 'menu' | 'audio', after?: Song): Song {
    if (!game && scene === 'menu') return 'blankpage'
    if (this.settings.track !== 'shuffle') return this.settings.track
    // Settings opened from a pause keep the song of the fight behind them.
    if (!game && !after && this.fought && this.fits(this.fought, game, scene)) return this.fought
    const pool = game ? repertoire(game) : FIGHTS
    if (!after && this.fought && pool.includes(this.fought)) return this.fought
    const others = pool.filter((song) => song !== after)
    return others.length ? this.shelf.pick(others) : after!
  }

  private open(song: Song, s: Synth) {
    this.playing = song
    if (song !== 'blankpage') this.fought = song
    this.transport = s.stage(song === 'classic')
  }

  private ready(song: Song, s: Synth) {
    if (song !== 'classic' && song !== 'blankpage') {
      void s.loadBand()
      if (s.warmingUp) return false
    }
    if (!isWritten(song)) return true
    const players = playersOf(song)
    if (s.orchestra.has(players)) return true
    s.orchestra.seat(players)
    return false
  }
}
