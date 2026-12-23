// The lab's built-in entries. A feature adds its own the same way, from a
// module under src/lab/ that index.ts imports, so nothing ships to players.
import { BOSSES } from '../enemies.ts'
import { FLOORS, RUN_WAVES } from '../systems/tower.ts'
import { registerLab, type LabArg, type LabEntry } from './registry.ts'
import { SPEEDS } from './scenario.ts'
import { fellMate, KINDS } from './sim.ts'

const where: LabArg = { type: 'choice', label: 'at', options: () => ['player', 'center'] }
const horde = ['horde'] as const

registerLab(
  {
    id: 'run.wave',
    group: 'Run',
    label: 'Jump to wave',
    modes: horde,
    args: [{ type: 'number', label: 'wave', min: 1, max: RUN_WAVES, value: 10 }],
    run: (lab, [wave]) => lab.jump(Number(wave)),
  },
  {
    id: 'run.floor',
    group: 'Run',
    label: 'Jump to floor',
    modes: horde,
    args: [{ type: 'number', label: 'floor', min: 1, max: FLOORS, value: 2 }],
    run: (lab, [floor]) => lab.floor(Number(floor)),
  },
  { id: 'run.next', group: 'Run', label: 'Next wave', modes: horde, run: (lab) => lab.next() },
  { id: 'run.boss', group: 'Run', label: 'Boss of this floor', modes: horde, run: (lab) => lab.boss() },
  {
    id: 'run.bossKind',
    group: 'Run',
    label: 'Boss wave of',
    modes: horde,
    args: [{ type: 'choice', label: 'boss', options: () => BOSSES }],
    run: (lab, [kind]) => lab.boss(kind),
  },
  { id: 'run.clear', group: 'Run', label: 'Force clear', modes: horde, run: (lab) => lab.clear() },
  { id: 'run.wipe', group: 'Run', label: 'Force wipe', modes: horde, run: (lab) => lab.wipe() },
  { id: 'run.restart', group: 'Run', label: 'Restart, same seed', run: (lab) => lab.restart() },
  {
    id: 'spawn.enemy',
    group: 'Spawn',
    label: 'Spawn',
    args: [
      { type: 'choice', label: 'kind', options: () => KINDS },
      { type: 'number', label: 'count', min: 1, max: 40, value: 3 },
      where,
    ],
    run: (lab, [kind, count, at]) => lab.spawn(kind, Number(count), at),
  },
  {
    id: 'spawn.boss',
    group: 'Spawn',
    label: 'Spawn boss',
    args: [{ type: 'choice', label: 'boss', options: () => BOSSES }, where],
    run: (lab, [kind, at]) => lab.spawn(kind, 1, at),
  },
  { id: 'kill.all', group: 'Kill', label: 'All monsters', run: (lab) => lab.killAll() },
  { id: 'kill.minions', group: 'Kill', label: 'All but bosses', run: (lab) => lab.killMinions() },
  { id: 'kill.roaches', group: 'Kill', label: 'Roaches', run: (lab) => lab.clearRoaches() },
  {
    id: 'team.god',
    group: 'Team',
    label: 'God mode',
    pressed: (lab) => lab.state().god,
    run: (lab) => lab.god(),
  },
  {
    id: 'team.fell',
    group: 'Team',
    label: 'Knock out a teammate',
    modes: horde,
    run: (lab) => void lab.act(fellMate),
  },
  { id: 'team.heal', group: 'Team', label: 'Heal, revive, refill', run: (lab) => lab.heal() },
  {
    id: 'time.pause',
    group: 'Time',
    label: 'Pause',
    pressed: (lab) => lab.state().paused,
    run: (lab) => lab.pause(),
  },
  { id: 'time.step', group: 'Time', label: 'Step', run: (lab) => void lab.step(1) },
  ...SPEEDS.map((x): LabEntry => ({
    id: 'time.speed.' + x,
    group: 'Time',
    label: x + '×',
    pressed: (lab) => lab.state().speed === x,
    run: (lab) => lab.speed(x),
  })),
  { id: 'floor.sweep', group: 'Floor', label: 'Clear shots and fields', run: (lab) => lab.sweep() },
)
