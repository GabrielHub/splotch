import { rideTime, rush } from './ascent.ts'
import { BEAT, LOW } from './heartbeat.ts'
import { LOOSE, REST } from './pages.ts'
import { form, type Actor, type Game, type GameEvent } from './model.ts'
import type { Feel, Level, Pulse } from './motors.ts'
import { RECIPES, recipe, type Element, type Spell } from './recipes.ts'
import { NO_CARD } from './systems/cards.ts'
import { RIDE, TOUCHDOWN, isBossWave } from './systems/tower.ts'

// Everything the game says through a controller or a phone. Phones only speak
// up for what a thumb on glass can't tell by itself and for what matters.

const unit = (x: number) => Math.min(1, Math.max(0, x))
const p = (at: number, ms: number, low: number, high: number, lt = 0, rt = 0): Pulse => ({
  at,
  ms,
  low,
  high,
  lt,
  rt,
})
const feel = (rank: Feel['rank'], pulses: Pulse[], phone?: number[]): Feel => ({ rank, pulses, phone })
const scaled = (pulses: Pulse[], gain: number) =>
  pulses.map((x) => ({ ...x, low: unit(x.low * gain), high: unit(x.high * gain) }))

// The menus and the presses in a fight, by the name of their sound.
const CUES = {
  tick: feel(0, [p(0, 45, 0, 0.16)]),
  mix: feel(0, [p(0, 45, 0, 0.2)], [9]),
  confirm: feel(0, [p(0, 55, 0.14, 0.34)], [12]),
  back: feel(0, [p(0, 60, 0.2, 0.06)], [10]),
  clear: feel(0, [p(0, 50, 0.1, 0.14)], [10]),
  equip: feel(0, [p(0, 45, 0, 0.3), p(65, 45, 0, 0.2)], [10]),
  locked: feel(0, [p(0, 55, 0.4, 0), p(90, 60, 0.4, 0)], [16, 45, 16]),
  start: feel(1, [p(0, 60, 0.15, 0.35), p(80, 160, 0.6, 0.3)], [14, 40, 32]),
  // A fighter lands on the menu stage, stamps or catches a weapon.
  land: feel(0, [p(0, 90, 0.34, 0.14)]),
  step: feel(0, [p(0, 50, 0.12, 0.08)]),
  catch: feel(0, [p(0, 45, 0, 0.26)]),
  // The last blow of a match, then how it went. The steps keep time with the
  // chimes.
  slam: feel(3, [p(0, 160, 0.95, 0.6), p(160, 180, 0.4, 0.15)], [80]),
  win: feel(
    3,
    [0, 1, 2, 3, 4]
      .map((i) => p(220 + i * 135, 60, 0.05 + 0.05 * i, 0.22 + 0.08 * i))
      .concat(p(895, 320, 0.6, 0.6)),
    [18, 117, 18, 117, 18, 117, 18, 117, 24, 110, 90],
  ),
  loss: feel(3, [p(220, 150, 0.4, 0.05), p(490, 170, 0.32, 0), p(760, 380, 0.24, 0)], [50, 190, 80]),
  ready: feel(2, [p(0, 170, 0.6, 0.5)], [35]),
  charged: feel(1, [p(0, 50, 0.24, 0.7)], [14, 28, 18]),
  death: feel(3, [p(0, 280, 1, 0.7), p(400, 130, 0.6, 0.1), p(640, 200, 0.35, 0)], [110, 70, 60, 70, 35]),
  boss: feel(
    2,
    [p(0, 170, 0.75, 0.2), p(240, 170, 0.75, 0.2), p(680, 340, 0.95, 0.35)],
    [45, 195, 45, 395, 90],
  ),
} satisfies Record<string, Feel>
export type Cue = keyof typeof CUES
// The shake of a boss's entrance or death, felt by everyone. A phone leaves
// the small ones to the screen.
export const quake = (shake: number): Feel =>
  feel(
    shake > 0.6 ? 3 : 1,
    [
      p(0, 90 + 130 * shake, 0.25 + 0.75 * shake, 0.45 * shake),
      p(90 + 130 * shake, 160 * shake, 0.3 * shake, 0),
    ],
    shake > 0.6 ? [Math.round(80 * shake)] : undefined,
  )
export const cue = (name: Cue): Feel => CUES[name]

// How each element leaves the hand: a swell, a roar that dies down, two snaps
// and a slow push.
const HEAVY: Record<Element, Pulse[]> = {
  x: [p(0, 70, 0.1, 0.22), p(70, 110, 0.26, 0.4)],
  b: [p(0, 90, 0.5, 0.34), p(90, 150, 0.26, 0.14)],
  y: [p(0, 45, 0.05, 0.85), p(85, 45, 0, 0.55)],
  a: [p(0, 100, 0.18, 0), p(100, 150, 0.5, 0.05)],
}
const LIGHT: Record<Element, Pulse> = {
  x: p(0, 55, 0.05, 0.2),
  b: p(0, 60, 0.16, 0.12),
  y: p(0, 45, 0, 0.36),
  a: p(0, 70, 0.2, 0),
}
const WAIT = 85
export function release(spell: Spell, heavy: boolean, charge = 0): Feel {
  const parts = spell === 'ink' ? [] : ([...new Set(spell)] as Element[])
  if (!heavy) {
    const body = parts.length ? LIGHT[parts[parts.length - 1]] : p(0, 50, 0.08, 0.14)
    return feel(1, [body, p(0, 45, 0, 0, 0.3)])
  }
  // A mix is felt one ingredient after the other.
  const pulses = parts.length
    ? parts.flatMap((k, i) => HEAVY[k].map((x) => ({ ...x, at: x.at + i * WAIT })))
    : []
  if (!parts.length) pulses.push(p(0, 90, 0.2, 0.3))
  return feel(
    2,
    [...scaled(pulses, 0.6 + 0.5 * charge), p(0, 60, 0, 0, 0, 0.4 + 0.5 * charge)],
    [Math.round(14 + 20 * charge)],
  )
}

// A spoiled mix goes wrong in the hand the way it does on the court.
const DUDS = {
  fizzle: feel(2, [p(0, 45, 0.1, 0.24), p(90, 45, 0.08, 0.18), p(190, 45, 0.05, 0.12)], [10, 50, 8, 60, 7]),
  shock: feel(
    2,
    [0, 70, 140, 210].map((at) => p(at, 45, 0.1, 0.85)),
    [14, 26, 14, 26, 14],
  ),
  burst: feel(2, [p(0, 150, 0.85, 0.45)], [45]),
  snare: feel(2, [p(0, 70, 0.45, 0), p(120, 130, 0.45, 0)], [18, 60, 28]),
}

// What happens on the court to nobody in particular. It carries to whoever
// stands near, and a boss carries further.
const LOCAL = 8
const FAR = 20
type Carried = { reach: number; pulses: Pulse[]; phone?: number[] }
const WORLD: Partial<Record<GameEvent['kind'], Carried>> = {
  break: { reach: 5, pulses: [p(0, 70, 0.34, 0.3)] },
  fury: {
    reach: FAR,
    pulses: [p(0, 180, 0.3, 0.1), p(180, 200, 0.55, 0.2), p(380, 300, 0.85, 0.4)],
    phone: [30, 40, 70],
  },
  press: { reach: 60, pulses: [p(0, 220, 1, 0.6), p(220, 260, 0.5, 0.15)], phone: [90] },
  sweep: { reach: 60, pulses: [0, 1, 2, 3, 4].map((i) => p(i * 150, 150, 0.2 + 0.08 * i, 0.12)) },
  shift: {
    reach: 60,
    pulses: [p(0, 200, 0.4, 0.1), p(200, 400, 0.2, 0.3), p(900, 260, 0.8, 0.5)],
    phone: [40, 60, 90],
  },
  tint: { reach: 60, pulses: [p(0, 120, 0.7, 0.6), p(120, 400, 0.2, 0.4)], phone: [50] },
  quench: { reach: FAR, pulses: [p(0, 120, 0.6, 0.8), p(120, 380, 0.15, 0.45)], phone: [60] },
  rake: { reach: LOCAL, pulses: [p(0, 170, 0.4, 0.3)] },
  stamp: {
    reach: 12,
    pulses: [p(0, 120, 0.85, 0.3), p(150, 45, 0.1, 0.35), p(230, 45, 0.05, 0.28), p(310, 45, 0, 0.2)],
    phone: [40],
  },
  erupt: { reach: FAR, pulses: [p(0, 140, 0.9, 0.4), p(140, 260, 0.45, 0.35)], phone: [55] },
  slam: { reach: 14, pulses: [p(0, 170, 1, 0.4), p(170, 130, 0.35, 0.1)], phone: [55] },
  pin: {
    reach: FAR,
    pulses: [0, 1, 2, 3].map((i) => p(i * 60, 45, 0.1, 0.5)).concat(p(290, 110, 0.6, 0.3)),
    phone: [10, 50, 10, 50, 30],
  },
  pop: {
    reach: FAR,
    pulses: [p(0, 90, 1, 0.8), p(90, 520, 0.12, 0.42), p(610, 300, 0.06, 0.18)],
    phone: [60],
  },
  spines: { reach: 12, pulses: [p(0, 60, 0.15, 0.7), p(60, 90, 0.05, 0.3)] },
  thud: { reach: 13, pulses: [p(0, 190, 0.8, 0.12), p(190, 160, 0.25, 0.04)], phone: [40] },
  bite: { reach: LOCAL, pulses: [p(0, 45, 0.15, 0.4)] },
  swallow: { reach: 9, pulses: [p(0, 260, 0.2, 0.05), p(300, 110, 0.6, 0.2)] },
  lunge: { reach: 9, pulses: [p(0, 60, 0.2, 0.3), p(60, 150, 0.7, 0.25)], phone: [35] },
  flare: { reach: FAR, pulses: [p(0, 110, 0.8, 0.6), p(110, 360, 0.3, 0.4)], phone: [55] },
  kindle: { reach: 3, pulses: [p(0, 80, 0.22, 0.2)] },
  shed: { reach: LOCAL, pulses: [p(0, 130, 0.5, 0.25)] },
  bloom: { reach: LOCAL, pulses: [p(0, 60, 0.15, 0.5), p(60, 140, 0.45, 0.2)] },
  ring: { reach: FAR, pulses: [p(0, 50, 0.1, 0.7), p(50, 160, 0.04, 0.26)], phone: [16] },
  chord: {
    reach: FAR,
    pulses: [0, 1, 2, 3].map((i) => p(i * 45, 45, 0.2 * i, 0.4 + 0.1 * i)).concat(p(190, 420, 0.6, 0.5)),
    phone: [70],
  },
  voice: { reach: FAR, pulses: [p(0, 250, 0.05, 0.15), p(250, 250, 0.12, 0.3), p(500, 300, 0.3, 0.45)] },
  poise: {
    reach: FAR,
    pulses: [p(0, 60, 0.05, 0.5), p(160, 60, 0.05, 0.5), p(320, 380, 0.4, 0.5)],
    phone: [20, 60, 60],
  },
  cleave: { reach: 6, pulses: [p(0, 60, 0.15, 0.6), p(60, 160, 0.75, 0.2)], phone: [40] },
  doom: { reach: FAR, pulses: [p(0, 260, 1, 0.5), p(260, 260, 0.4, 0.15)], phone: [90] },
  sneeze: { reach: 12, pulses: [p(0, 60, 0.1, 0.4), p(60, 150, 0.7, 0.4)] },
  jackpot: {
    reach: FAR,
    pulses: [p(0, 150, 0.9, 0.4), ...[0, 1, 2, 3, 4].map((i) => p(170 + i * 60, 45, 0.06, 0.5 - 0.07 * i))],
    phone: [50, 40, 10, 40, 10, 40, 10],
  },
  snap: { reach: 14, pulses: [p(0, 45, 0.2, 0.8), p(55, 130, 0.4, 0.3)], phone: [18] },
  clamp: { reach: FAR, pulses: [p(0, 190, 1, 0.6), p(190, 260, 0.45, 0.2)], phone: [80] },
  strike: {
    reach: FAR,
    pulses: [p(0, 150, 0.95, 0.5), ...[0, 1, 2, 3].map((i) => p(180 + i * 65, 45, 0.15, 0.5 - 0.09 * i))],
    phone: [60, 40, 12, 40, 12],
  },
}
function carry(e: GameEvent, me: Actor | undefined, { reach, pulses, phone }: Carried, gain = 1) {
  if (!me || me.hp <= 0) return
  const near = unit(1.15 - Math.hypot(me.x - e.x, me.z - e.z) / (e.r + reach)) * gain
  if (near < 0.12) return
  return feel(phone ? 2 : 1, scaled(pulses, unit(near)), near > 0.5 ? phone : undefined)
}

// What one event is worth to the player `id`, or nothing.
export function buzz(e: GameEvent, id: string, game: Pick<Game, 'actors'>): Feel | undefined {
  const mine = e.owner === id
  const met = e.target === id
  const value = e.value ?? 0
  switch (e.kind) {
    case 'hit': {
      if (met) {
        if (e.shock)
          return feel(
            2,
            [0, 70, 140].map((at) => p(at, 45, 0.25, 0.9)),
            [12, 20, 12, 20, 16],
          )
        const force = unit(value / 45)
        // Standing in a burn is a mutter, not a row of blows.
        if (value < 4) return feel(1, [p(0, 50, 0.16, 0.12)])
        return feel(
          2,
          [
            p(0, 80 + 90 * force, 0.4 + 0.6 * force, 0.3 + 0.2 * force),
            p(90 + 90 * force, 70, 0.2 * force, 0),
          ],
          [Math.round(18 + 42 * force)],
        )
      }
      if (!mine || e.small || value <= 5) return
      if (e.weak) return feel(1, [p(0, 50, 0.2, 0.55)])
      if (e.resist) return feel(1, [p(0, 60, 0.24, 0)])
      return feel(1, [p(0, 45, 0.08 + 0.28 * unit(value / 50), 0.2)])
    }
    case 'death':
      if (met) return cue('death')
      if (e.heavy)
        return feel(
          3,
          [p(0, 240, 1, 0.7), p(240, 300, 0.6, 0.4), p(540, 420, 0.28, 0.15)],
          [90, 50, 60, 50, 40, 50, 20],
        )
      if (!mine || e.friendly) return
      return e.small ? feel(1, [p(0, 45, 0.1, 0.2)]) : feel(1, [p(0, 80, 0.42, 0.34)], [13])
    case 'cast':
      if (mine) return release(e.spell, !!e.heavy, e.charge)
      return
    case 'dash':
      if (mine) return feel(1, [p(0, 50, 0.1, 0.36), p(50, 60, 0.18, 0.1)], [14])
      return
    case 'dud': {
      const dud = RECIPES[e.spell].dud
      return mine && dud ? DUDS[dud] : undefined
    }
    case 'reaction':
      if (mine) return feel(1, [p(40, 90, 0.24, 0.4)], [15])
      return
    case 'crack':
      if (mine) return feel(2, [p(0, 50, 0.3, 0.8), p(75, 100, 0.6, 0.3)], [16, 35, 28])
      return
    // A vine has you.
    case 'lash':
      if (met) return feel(2, [p(0, 50, 0.1, 0.9), p(50, 170, 0.5, 0.3)], [14, 25, 40])
      return
    case 'recall':
      // Your call goes up, or it is still too early. Theirs is felt by whoever it lifts.
      if (e.small) return mine ? cue('locked') : undefined
      if (mine) return feel(2, [p(0, 60, 0.1, 0.5), p(70, 60, 0.2, 0.6), p(140, 120, 0.5, 0.7)], [12, 30, 28])
      if (met)
        return feel(
          2,
          [0, 1, 2, 3, 4].map((i) => p(i * 200, 150, 0.06 + 0.09 * i, 0.1 + 0.12 * i)),
          [20, 60, 30],
        )
      return
    case 'spawn':
      // Down from the sky.
      if (met && e.heavy) return feel(3, [p(0, 190, 1, 0.7), p(190, 220, 0.5, 0.25)], [75, 40, 30])
      // Back on your feet.
      if (met)
        return feel(2, [p(0, 80, 0.06, 0.16), p(80, 80, 0.14, 0.3), p(160, 110, 0.36, 0.5)], [10, 50, 24])
      return
    case 'draft':
      if (value === NO_CARD) return feel(1, [p(0, 50, 0.2, 0.3), p(100, 60, 0.4, 0.1)], [16])
      return feel(2, [p(0, 45, 0, 0.4), p(64, 120, 0.4, 0.5)], [12, 45, 28])
    case 'wave': {
      if (!isBossWave(value)) return feel(1, [p(0, 110, 0.3, 0.06)])
      if (!game.actors.some((a) => a.hush)) return cue('boss')
      // The air goes out of the room, and the hand empties with it.
      return feel(
        2,
        [0.5, 0.36, 0.24, 0.14, 0.07].map((x, i) => p(i * 260, 260, x * 0.7, x)),
        [90],
      )
    }
    case 'weigh':
      return carry(
        e,
        game.actors.find((a) => a.id === id),
        e.heavy
          ? { reach: FAR, pulses: [p(0, 180, 0.9, 0.3), p(180, 200, 0.3, 0.08)], phone: [50] }
          : { reach: LOCAL, pulses: [p(0, 35, 0, 0.3)] },
      )
    case 'plunge':
      if (e.target !== id) return
      return feel(3, [p(0, 260, 0.2, 0.5), p(260, 260, 0.45, 0.2), p(640, 120, 0.7, 0.3)], [30, 60, 60])
    // The floor goes with everyone on it, so all of them feel it.
    case 'rift':
      if (e.value === LOOSE)
        return feel(
          1,
          [0, 1, 2, 3, 4].map((i) => p(i * 260, 110, 0.12 + 0.05 * i, 0.1)),
        )
      return feel(
        1,
        e.value === REST ? [p(0, 130, 0.6, 0.2)] : [p(0, 320, 0.22, 0.08)],
        e.value === REST ? [24] : undefined,
      )
    case 'bowl':
      return carry(
        e,
        game.actors.find((a) => a.id === id),
        {
          reach: LOCAL,
          pulses: [p(0, 45, 0.4, 0.4)],
        },
        0.3 + 0.7 * (e.charge ?? 0.5),
      )
    case 'impact':
      // The ground carries a big blast to whoever stands near it.
      if (e.small || !(e.heavy || e.hazard)) return
      return carry(
        e,
        game.actors.find((a) => a.id === id),
        {
          reach: LOCAL,
          pulses: [p(0, 100, 0.55, 0.12), p(100, 70, 0.2, 0)],
        },
      )
  }
  const carried = WORLD[e.kind]
  return (
    carried &&
    carry(
      e,
      game.actors.find((a) => a.id === id),
      carried,
    )
  )
}

// A held spell strains against the hand and the finger that holds it. Once
// full it only hums, so waiting for a shot doesn't wear the hand out.
export const strain = (charge: number, heavy: boolean): Level => {
  const c = unit(charge)
  const finger = c < 1 ? 0.08 + 0.4 * c * c : 0.2
  return {
    low: c < 1 ? 0.18 * c * c : 0.05,
    high: c < 1 ? 0.03 + 0.2 * c : 0.07,
    ...(heavy ? { rt: finger } : { lt: finger }),
  }
}
// Water runs through the hand while it pours.
const flow = (pressure: number): Level => ({
  low: 0.03 + 0.07 * pressure,
  high: 0.1 + 0.12 * pressure,
  lt: 0.12,
})

// What a player feels between events. It remembers one player's last frame.
export class Pulsebeat {
  private charge = 0
  private beat = -1
  private phase?: Game['phase']
  private timer = 0

  // The steady level to hold this frame, and what has just begun.
  update(game: Game, id: string): { hold?: Level; feels: Feel[] } {
    const me = game.actors.find((a) => a.id === id)
    const feels: Feel[] = []
    let hold: Level | undefined
    const charge = me && me.hp > 0 && me.attack ? me.charge : 0
    if (me && charge > 0.06) {
      if (me.attack === 'light' && form(recipe(me.queue), me.role, 'light') === 'stream') hold = flow(charge)
      else {
        hold = strain(charge, me.attack === 'heavy')
        if (charge >= 1 && this.charge < 1) feels.push(cue('charged'))
      }
    }
    this.charge = charge

    const danger = me && me.hp > 0 && game.phase === 'playing' ? 1 - me.hp / (me.maxHp * LOW) : 0
    const beat = Math.floor(game.time / BEAT)
    // In time with the sound and the edge of the screen. A phone leaves it to them.
    if (danger > 0 && beat !== this.beat && this.beat >= 0)
      feels.push(feel(0, [p(0, 75, 0.14 + 0.24 * danger, 0), p(240, 85, 0.08 + 0.2 * danger, 0)]))
    this.beat = beat

    // The lift hums with its speed.
    const ride = rideTime(game)
    if (ride !== undefined && ride < RIDE) {
      const speed = rush(ride)
      if (speed > 0.05) hold = { low: 0.05 + 0.13 * speed, high: 0.08 * speed }
    }
    if (game.phase === 'intro') {
      const seen = this.phase === 'intro' ? this.timer : -1
      if (game.mode === 'horde' && isBossWave(game.wave) && seen > TOUCHDOWN && game.timer <= TOUCHDOWN)
        feels.push(feel(3, [p(0, 200, 1, 0.5), p(200, 260, 0.4, 0.12)], [90]))
      this.timer = game.timer
    } else if (game.phase === 'playing' && this.phase === 'intro' && game.mode === 'pvp')
      feels.push(cue('ready'))
    this.phase = game.phase
    return { hold, feels }
  }
}

// The controller test plays a sample of the fight on every button.
const SAMPLES: (Feel | undefined)[] = []
for (const [i, k] of (['a', 'b', 'x', 'y'] as const).entries()) SAMPLES[i] = release(k, true, 1)
const struck = (value: number) =>
  buzz({ kind: 'hit', target: 'me', value } as GameEvent, 'me', { actors: [] })
SAMPLES[4] = cue('clear')
SAMPLES[5] = buzz({ kind: 'dash', owner: 'me' } as GameEvent, 'me', { actors: [] })
SAMPLES[8] = cue('win')
SAMPLES[10] = cue('death')
SAMPLES[11] = cue('boss')
SAMPLES[12] = struck(45)
SAMPLES[13] = struck(12)
SAMPLES[14] = DUDS.shock
SAMPLES[15] = DUDS.burst
export const sample = (button: number) => SAMPLES[button]
