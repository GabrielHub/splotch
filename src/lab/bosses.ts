// Lab entries for the boss gimmicks, shown while that boss lives. Each one
// sets the module's own state so its own rule acts on the next tick, or
// deals damage through the normal path. None of them edits a rule.
import { ecs } from '../ecs/world.ts'
import { GIMMICKS, type Game, type Gimmick } from '../model.ts'
import { propsOf, type Boss } from '../systems/bosses/index.ts'
import { REST } from '../systems/bosses/dollop.ts'
import { standing } from '../systems/bosses/kingpin.ts'
import { HOLD } from '../systems/bosses/gutter.ts'
import { HELLBOX } from '../systems/bosses/hellbox.ts'
import { HUSH } from '../systems/bosses/hush.ts'
import { OPEN, PLAYING } from '../systems/bosses/staff.ts'
import { VERDICT, WEIGHING, low } from '../systems/bosses/verdict.ts'
import { AWAY, DOWN, MAKER } from '../systems/bosses/maker.ts'
import { SNUFFLE, TROT } from '../systems/bosses/piggy.ts'
import { CAUGHT, PROWL } from '../systems/bosses/lampblack.ts'
import { layout } from '../terrain.ts'
import { kindle } from '../systems/lamps.ts'
import { SWIM } from '../systems/bosses/undertow.ts'
import type { LabApi } from './index.ts'
import { registerLab, type LabEntry } from './registry.ts'
import { fell } from './sim.ts'

const horde = ['horde'] as const

function live<K extends Gimmick>(game: Game, kind: K) {
  return ecs(game)
    .gimmick(kind)
    .filter((a) => a.hp > 0) as Boss<K>[]
}

// An entry for every live boss of a kind. `run` returns a count for the note.
function entry<K extends Gimmick>(
  kind: K,
  id: string,
  label: string,
  run: (game: Game, boss: Boss<K>) => number,
): LabEntry {
  return {
    id: kind + '.' + id,
    group: 'Bosses',
    label,
    modes: horde,
    when: (game) => live(game, kind).length > 0,
    run: (lab: LabApi) =>
      lab.act((game) => {
        const bosses = live(game, kind)
        if (!bosses.length) throw new Error('No live ' + kind)
        let n = 0
        for (const boss of bosses) n += run(game, boss)
        return n
      }),
  }
}

registerLab(
  ...GIMMICKS.map((kind) =>
    entry(kind, 'phase2', 'Enter phase II', (_game, boss) => {
      boss.hp = Math.min(boss.hp, Math.floor(boss.maxHp / 2))
      return 1
    }),
  ),
  // Its tail falls to player 1. The next tick finds it one shorter.
  entry('undertow', 'shed', 'Undertow: cut the tail', (game, boss) => {
    const tail = propsOf(game, boss).at(-1)
    return tail && fell(game, 'p1', tail) ? 1 : 0
  }),
  // Every stretch falls, so the next tick beaches it.
  entry('undertow', 'beach', 'Undertow: beach it', (game, boss) => {
    let n = 0
    for (const c of propsOf(game, boss).slice()) {
      c.prop.fill = 1
      if (fell(game, 'p1', c)) n++
    }
    return n
  }),
  entry('undertow', 'dive', 'Undertow: dive now', (game, boss) => {
    if (boss.undertow.state !== SWIM) return 0
    boss.undertow.sound = game.time
    return 1
  }),
  // Moves come in a fixed order. The next one falls due, at this step of it.
  ...(
    [
      ['charge', 'charge now', 0],
      ['sneeze', 'sneeze now', 1],
    ] as const
  ).map(([id, label, beat]) =>
    entry('piggy', id, 'Penny: ' + label, (game, boss) => {
      if (boss.piggy.state !== TROT) return 0
      boss.piggy.beat = beat
      boss.piggy.next = game.time
      return 1
    }),
  ),
  // Full to the slot. Its next move is the leap.
  entry('piggy', 'stuff', 'Penny: stuff it full', (_game, boss) => {
    boss.piggy.fill = 1
    return 1
  }),
  // It breathes in, and a reaction has just caught it.
  entry('piggy', 'tip', 'Penny: tip it over', (_game, boss) => {
    boss.piggy.state = SNUFFLE
    boss.piggy.clock = 1
    boss.piggy.choke = 1
    return 1
  }),
  // Every pin counts as down. The next ball puts it over.
  entry('kingpin', 'clear', 'Kingpin: clear its pins', (game, boss) => {
    const pins = propsOf(game, boss).filter(standing)
    for (const p of pins) p.prop.fill = 0.01
    boss.kingpin.pins = 0
    return pins.length
  }),
  entry('kingpin', 'bowl', 'Kingpin: bowl now', (game, boss) => {
    boss.kingpin.next = game.time
    return 1
  }),
  entry('bellows', 'fill', 'Bellows: one hit from bursting', (game, boss) => {
    boss.bellows.air = 0.99
    boss.bellows.struck = game.time
    return 1
  }),
  entry('bellows', 'move', 'Bellows: next attack now', (game, boss) => {
    boss.bellows.next = game.time
    return 1
  }),
  // The light pan is loaded to match the heavy one.
  entry('verdict', 'level', 'Verdict: level the scales', (_game, boss) => {
    const v = boss.verdict
    if (v.state !== WEIGHING) return 0
    v.east = v.west = Math.max(v.east, v.west, VERDICT.weight)
    v.falls = v.again = v.tilt = 0
    return 1
  }),
  // Its patience runs out now.
  entry('verdict', 'condemn', 'Verdict: pass sentence', (_game, boss) => {
    const v = boss.verdict
    if (v.state !== WEIGHING || v.east === v.west) return 0
    v[low(v) ? 'east' : 'west'] = Math.min(VERDICT.most, v.east + v.west + VERDICT.weight)
    v.clock = 0
    return 1
  }),
  // It swells on the next tick and spits when it is full.
  entry('dollop', 'spit', 'Dollop: spit now', (_game, boss) => {
    if (boss.dollop.state !== REST) return 0
    boss.dollop.hops = 9
    boss.dollop.clock = 0
    return 1
  }),
  entry('lampblack', 'light', 'Lampblack: light every lamp', (game, boss) => {
    const { lamps } = layout(game)
    for (const b of lamps) kindle(game, b, boss.id)
    return lamps.length
  }),
  // Its next move is the snuffer, on the nearest lamp that burns.
  entry('lampblack', 'smother', 'Lampblack: go for a lamp', (game, boss) => {
    const k = boss.lampblack
    if (k.state !== PROWL) return 0
    k.beat = 1
    k.next = game.time
    return 1
  }),
  entry('lampblack', 'caught', 'Lampblack: catch it in the light', (_game, boss) => {
    boss.lampblack.state = CAUGHT
    boss.stun = boss.exposed = boss.lampblack.clock = 5
    return 1
  }),
  // The heat a Water strike quenches.
  entry('hellbox', 'heat', 'Hellbox: heat it through', (_game, boss) => {
    if (boss.hellbox.open > 0) return 0
    boss.hellbox.heat = Math.max(boss.hellbox.heat, (1 + HELLBOX.hot) / 2)
    return 1
  }),
  entry('hellbox', 'leap', 'Hellbox: leap now', (game, boss) => {
    boss.hellbox.next = game.time
    return 1
  }),
  // Each hand lands flat where it hangs, ready for its counter.
  entry('maker', 'drop', 'Maker: lay the free hands down', (_game, boss) => {
    let n = 0
    for (const i of [0, 1, 2, 3] as const)
      if (boss.maker[`s${i}`] === AWAY) {
        boss.maker[`s${i}`] = DOWN
        boss.maker[`t${i}`] = MAKER.flat
        n++
      }
    return n
  }),
  // As if the last pin went home. The next tick leans it in.
  entry('maker', 'lean', 'Maker: lean in', (_game, boss) => {
    if (boss.maker.lean > 0) return 0
    boss.maker.pins = 4
    return 1
  }),
  // Every hanging note is struck. The next tick breaks the silence.
  entry('hush', 'chord', 'Hush: break the silence', (game, boss) => {
    if (boss.hush.state === OPEN) return 0
    for (const note of propsOf(game, boss)) {
      note.hp = 0
      ecs(game).destroy(note)
    }
    ecs(game).flush()
    boss.hush.rung = HUSH.chord
    return 1
  }),
  // The current bar ends now, and leaves its chord hanging.
  entry('hush', 'hang', 'Hush: hang the notes', (_game, boss) => {
    if (boss.hush.state === OPEN) return 0
    boss.hush.state = PLAYING
    boss.hush.left = 0
    return 1
  }),
  // One hand is left, and it is about to go. The next hit shuts the pages.
  entry('gutter', 'last', 'Gutter: down to its last hand', (_game, boss) => {
    if (boss.gutter.state !== HOLD) return 0
    boss.gutter.hands = 1
    boss.gutter.strain = 0.95
    return 1
  }),
  // The planting falls due. The next tick plants up to the live cap.
  entry('thicket', 'plant', 'Thicket: plant now', (game, boss) => {
    boss.thicket.next = game.time
    return 1
  }),
  // Every pod is ripe. The next tick blooms each one.
  entry('thicket', 'ripen', 'Thicket: ripen all pods', (game, boss) => {
    const pods = propsOf(game, boss)
    for (const pod of pods) pod.prop.fill = 1
    return pods.length
  }),
)
