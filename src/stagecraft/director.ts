// Runs the entrance or the death that is on, and remembers the boss it is about
// after the match has let go of it.
import type { EffectDraw } from '../effects/draw'
import { isBoss, type BossKind } from '../enemies'
import type { Actor, Game } from '../model'
import { bossFall, ENTRANCE, fallTime } from '../systems/tower'
import { LAND, type Cue } from './cues'
import { STAGINGS } from './index'
import { Stage, type Act, type Body } from './stage'

// The blow that ends it hangs in the air: this long, at this speed.
const HANG = 0.55,
  SLOW = 0.27
export const slowed = (t: number) => (t < HANG ? t * SLOW : t - HANG * (1 - SLOW))
// A clock this far from the match jumps to it. Anything less is caught up with.
const SLACK = 0.2

export class Director {
  readonly stage = new Stage()
  // What this frame set off. Sound, rumble and shake all read these.
  readonly beats: Cue[] = []
  // The act on now. Reduced motion has a still picture and no act.
  act?: Act
  leaving = false
  // The body or bodies of a boss that fell. They stay hidden once its act ends.
  private boss?: Actor
  private props: Actor[] = []
  private alive = false
  private clock = 0
  private heard = -1
  private begun = false
  private readonly at: Body = { ...this.stage.body }

  reset() {
    this.boss = this.act = undefined
    this.props = []
    this.alive = this.leaving = this.begun = false
    this.beats.length = 0
  }

  // Whether the picture is the scene's rather than the fight's.
  get cinema() {
    return !!this.act && this.stage.court < 0.5
  }

  get entering() {
    return !!this.act && !this.leaving
  }

  // Returns true on the frame a boss falls.
  update(dt: number, game: Game, calm: boolean, online: boolean) {
    this.beats.length = 0
    this.act = undefined
    const boss = game.actors.find((a) => isBoss(a.kind) && a.hp > 0)
    let fell = false
    if (boss) {
      this.boss = boss
      this.props = game.actors.filter((a) => a.prop?.owner === boss.id && a.hp > 0)
      this.alive = true
      this.leaving = false
      if (game.phase !== 'intro') this.begun = false
      else this.run(dt, game, ENTRANCE - game.timer, calm, online)
      return false
    }
    if (this.alive) {
      this.alive = this.begun = false
      fell = this.leaving = game.phase === 'playing' || game.phase === 'over'
    }
    if (!this.leaving) return false
    const length = bossFall(game.wave)
    if ((game.phase !== 'playing' && game.phase !== 'over') || this.clock > length) {
      if (this.begun) {
        this.leaving = this.begun = false
        return false
      }
    }
    this.run(dt, game, fallTime(game), calm, online)
    return fell
  }

  private run(dt: number, game: Game, due: number | undefined, calm: boolean, online: boolean) {
    const { stage, leaving } = this
    if (!this.begun) {
      this.begun = true
      stage.begin()
      this.clock = due ?? 0
      this.heard = -1
    } else {
      // Snapshots arrive in steps, so run between them and drift back.
      this.clock += dt
      if (due !== undefined) {
        const gap = due - this.clock
        this.clock += !online || Math.abs(gap) > SLACK ? gap : gap * Math.min(1, dt * 6)
      }
    }
    const t = leaving ? slowed(this.clock) : this.clock
    const boss = this.boss!
    const length = leaving ? slowed(bossFall(game.wave)) : ENTRANCE
    // Reduced motion gets one still of the boss at full height, then the court.
    stage.open(game, boss, this.props, calm ? LAND + 0.62 : t, length, leaving)
    for (const cue of stage.cues)
      if (cue.at <= t && cue.at > Math.max(this.heard, t - 0.3)) this.beats.push(cue)
    this.heard = t
    if (calm && leaving) return
    const act = STAGINGS[boss.kind as BossKind][leaving ? 'leave' : 'enter']
    act.play(stage)
    stage.rig.court = stage.court
    if (calm) {
      stage.dark = 0
      stage.bugs.length = 0
      stage.court = t > ENTRANCE - 0.9 ? 1 : 0
    }
    this.act = act
  }

  // Whether a body is the boss last seen, or part of it.
  stars(id: string) {
    return this.boss?.id === id || this.props.some((a) => a.id === id)
  }
  // Whether this body has fallen and belongs to the act, even once it is over.
  holds(id: string) {
    return !this.alive && this.stars(id)
  }
  // Where the act wants a body, or nothing if it is not in it.
  place(id: string): { actor: Actor; body: Body } | undefined {
    if (!this.act) return
    const { stage, at } = this
    if (stage.boss.id === id) return { actor: stage.boss, body: stage.body }
    const i = this.props.findIndex((a) => a.id === id)
    if (i < 0) return
    stage.rest(this.props[i], at)
    this.act.prop?.(stage, this.props[i], i, at)
    return { actor: this.props[i], body: at }
  }
  paint(fx: EffectDraw, game: Game, calm: boolean) {
    if (!calm) this.act?.paint?.(this.stage, fx, game)
  }
}
