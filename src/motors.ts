// What a hand is told, and how it gets there. A controller has two motors in
// the grips and sometimes one in each trigger. A phone has a single motor that
// is either on or off.

// `low` is the heavy motor and `high` the light one, 0 to 1 as felt. `lt` and
// `rt` sit under the fingers that cast.
export type Level = { low: number; high: number; lt?: number; rt?: number }
export type Pulse = Level & { at: number; ms: number }
export type Feel = {
  pulses: Pulse[]
  // Milliseconds on, off, on. Left out when a phone has nothing to say.
  phone?: number[]
  // 0 answers a press, 1 is the run of the fight, 2 is a blow or a warning
  // and 3 is rare. A higher one takes a phone away from a lower one.
  rank: 0 | 1 | 2 | 3
}
export type Strength = 'full' | 'light' | 'off'
export const STRENGTHS: readonly Strength[] = ['full', 'light', 'off']

type Actuator = {
  effects?: readonly string[]
  playEffect?: (type: never, params: object) => Promise<unknown> | undefined
  reset?: () => Promise<unknown> | undefined
}
type Out = [low: number, high: number, lt: number, rt: number]

const GAIN: Record<Strength, number> = { full: 1, light: 0.5, off: 0 }
// Small motors sit still below a tenth of their range and need a moment to
// spin up. Anything softer or shorter is never felt.
const FLOOR = 0.1
const LEAST = 45
const levels = (l: Level): Out => [l.low, l.high, l.lt ?? 0, l.rt ?? 0]
const motor = (x: number, gain: number) => (x * gain < 0.02 ? 0 : FLOOR + (1 - FLOOR) * Math.min(1, x * gain))
const energy = ({ low, high, ms }: Pulse) => (low + 0.6 * high) * ms * 0.001

// One controller. Everything that shakes it at once is mixed into a single
// level per motor, because a pad plays only the last effect it was given.
export class Motors {
  private pulses: { from: number; ms: number; to?: number; out: Out }[] = []
  private held?: { out: Out; until: number }
  private sent?: { out: Out; at: number; until: number }
  private tired = 0
  private rested = 0
  private triggers = true

  play({ pulses, rank }: Feel, now: number) {
    let gain = 1
    if (rank === 1) {
      // A crowd lands dozens of blows a second. Each one that follows closely
      // is worth less, so the hand still feels the one that matters.
      this.tired *= Math.exp((this.rested - now) / 900)
      this.rested = now
      gain = 1 / (1 + 6 * this.tired)
      for (const p of pulses) this.tired += energy(p) * gain
    }
    for (const p of pulses) {
      const from = now + p.at
      const out = levels(p).map((x) => x * gain) as Out
      this.pulses.push({ from, ms: Math.max(LEAST, p.ms), out })
    }
  }
  // A steady pull, which lapses unless it is renewed every frame.
  hold(level: Level, now: number) {
    this.held = { out: levels(level), until: now + 130 }
  }
  // The level now, and when it next changes by itself.
  sample(now: number): { out: Out; until: number } {
    // A pulse runs its full length from the frame that first sees it, so a slow
    // frame delays it instead of eating it. After a real stall it is too late.
    for (const p of this.pulses) if (p.from <= now) p.to ??= now - p.from > 250 ? now : now + p.ms
    this.pulses = this.pulses.filter((p) => (p.to ?? Infinity) > now)
    if (this.held && this.held.until <= now) this.held = undefined
    const out: Out = [0, 0, 0, 0]
    let until = this.held?.until ?? Infinity
    const add = (more: Out) => more.forEach((x, i) => (out[i] = 1 - (1 - out[i]) * (1 - Math.min(1, x))))
    if (this.held) add(this.held.out)
    for (const p of this.pulses)
      if (p.to === undefined) until = Math.min(until, p.from)
      else {
        add(p.out)
        until = Math.min(until, p.to)
      }
    return { out, until }
  }
  drive(actuator: Actuator, now: number, strength: Strength) {
    const { out, until } = this.sample(now)
    const next = out.map((x) => motor(x, GAIN[strength])) as Out
    const last = this.sent && now < this.sent.until ? this.sent : undefined
    if (!next.some(Boolean)) {
      if (last && last.until - now > 25) this.stop(actuator)
      return
    }
    const rises = next.some((x, i) => x > (last?.out[i] ?? 0) + 0.04)
    if (last && !rises) {
      const same = next.every((x, i) => x > last.out[i] - 0.04)
      // Leave a level alone until it is about to run out, and never flood the
      // link to the pad with small steps down.
      if (same && until <= last.until + 5) return
      if (same && last.until - now > 40) return
      if (!same && now - last.at < 30) return
    }
    const duration = Math.round(Math.min(400, Math.max(20, until - now)))
    this.sent = { out: next, at: now, until: now + duration }
    const [strongMagnitude, weakMagnitude, leftTrigger, rightTrigger] = next
    const params = { duration, strongMagnitude, weakMagnitude }
    try {
      if (this.triggers && actuator.effects?.includes('trigger-rumble'))
        actuator
          .playEffect?.('trigger-rumble' as never, { ...params, leftTrigger, rightTrigger })
          ?.catch((e: Error) => {
            if (e.name === 'NotSupportedError') this.triggers = false
          })
      else actuator.playEffect?.('dual-rumble' as never, params)?.catch(() => {})
    } catch {}
  }
  stop(actuator?: Actuator) {
    const playing = this.sent
    this.sent = undefined
    if (!playing || !actuator) return
    try {
      if (actuator.reset) actuator.reset()?.catch(() => {})
      else
        actuator
          .playEffect?.('dual-rumble' as never, { duration: 1, strongMagnitude: 0, weakMagnitude: 0 })
          ?.catch(() => {})
    } catch {}
  }
  clear(actuator?: Actuator) {
    this.pulses = []
    this.held = undefined
    this.stop(actuator)
  }
}

// The phone in the player's hands. A new pattern cuts off the last, so a tap
// never interrupts a blow.
export class Buzzer {
  private until = 0
  private rank = 0
  private quiet = 0
  private vibrate?: (pattern: number[]) => unknown
  constructor(vibrate: ((pattern: number[]) => unknown) | undefined) {
    this.vibrate = vibrate
  }
  get works() {
    return !!this.vibrate
  }
  play({ phone, rank }: Feel, now: number, strength: Strength) {
    if (!phone || !this.vibrate || strength === 'off') return
    if (now < this.until && rank < this.rank) return
    // The run of the fight leaves gaps between its own buzzes.
    if (rank === 1 && now < this.quiet) return
    if (rank === 1) this.quiet = now + 140
    // It has no strength to turn down, only time.
    const pattern = strength === 'full' ? phone : phone.map((ms, i) => (i % 2 ? ms : Math.max(7, ms * 0.6)))
    const whole = pattern.map(Math.round)
    this.until = now + whole.reduce((a, b) => a + b, 0)
    this.rank = rank
    this.vibrate(whole)
  }
  clear(now: number) {
    if (now < this.until) this.vibrate?.([0])
    this.until = 0
  }
}
