// Lab entries for the boss gimmicks, shown while that boss lives. Each one
// sets the module's own state so its own rule acts on the next tick, or
// deals damage through the normal path. None of them edits a rule.
import { ecs } from '../ecs/world.ts'
import { GIMMICKS, type Game, type Gimmick } from '../model.ts'
import { propsOf, type Boss } from '../systems/bosses/index.ts'
import { KILN } from '../systems/bosses/kiln.ts'
import type { LabApi } from './index.ts'
import { registerLab, type LabEntry } from './registry.ts'
import { fell } from './sim.ts'

const horde = ['horde'] as const

function live<K extends Gimmick>(game: Game, kind: K) {
  return ecs(game).gimmicks[kind].filter((a) => a.hp > 0) as Boss<K>[]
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
  // The glaze a Water strike quenches.
  entry('kiln', 'whitehot', 'Kiln: white-hot', (_game, boss) => {
    const k = boss.kiln
    if (k.firing > 0) return 0
    k.heat = Math.max(k.heat, KILN.white)
    return 1
  }),
  // Full heat: the next tick ignites through the furnace's own rule.
  entry('kiln', 'fire', 'Kiln: fire now', (_game, boss) => {
    if (boss.kiln.firing > 0) return 0
    boss.kiln.heat = 1
    return 1
  }),
  // Every pylon falls to player 1. The next tick finds none standing and overloads.
  entry('dynamo', 'break', 'Dynamo: break all pylons', (game, boss) => {
    let n = 0
    // propsOf hands back a shared array, so walk a copy.
    for (const pylon of propsOf(game, boss).slice()) if (fell(game, 'p1', pylon)) n++
    return n
  }),
  // The overload's window runs out at once. The next tick ends it and, with
  // no pylon standing, raises a new set.
  entry('dynamo', 'raise', 'Dynamo: end overload, raise set', (_game, boss) => {
    const d = boss.dynamo
    if (d.overload <= 0) throw new Error('Dynamo is not overloaded. Break its pylons first')
    const left = d.overload
    d.overload = 1e-6
    boss.stun = Math.max(0, boss.stun - left)
    boss.exposed = Math.max(0, (boss.exposed ?? 0) - left)
    boss.rearm = Math.max(0, (boss.rearm ?? 0) - left)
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
