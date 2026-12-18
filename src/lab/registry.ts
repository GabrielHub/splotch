import type { Game, Mode } from '../model.ts'
import type { LabApi } from './index.ts'

// One input in front of an entry's button. Options are read when the panel
// is drawn, so a table that grows shows its new rows without a change here.
export type LabArg =
  | { type: 'number'; label: string; min: number; max: number; value: number }
  | { type: 'choice'; label: string; options: () => readonly string[] }

// A lab action. The panel draws it as a button under `group` and scripts
// reach it with `__lab.run(id, ...args)`. `run` receives the lab API, whose
// `act` hands over the live local match between sim steps.
export type LabEntry = {
  id: string
  group: string
  label: string
  // Where the entry applies. Every local mode when left out.
  modes?: readonly Mode[]
  // Shown only while this holds for the live match, such as a boss being alive.
  when?: (game: Game) => boolean
  args?: readonly LabArg[]
  // Draws the button as switched on.
  pressed?: (lab: LabApi) => boolean
  run: (lab: LabApi, args: string[]) => unknown
}

const entries: LabEntry[] = []

// Later registrations with the same id replace the earlier one in place.
export function registerLab(...list: LabEntry[]) {
  for (const entry of list) {
    const i = entries.findIndex((e) => e.id === entry.id)
    if (i >= 0) entries[i] = entry
    else entries.push(entry)
  }
}

export const labEntries = (): readonly LabEntry[] => entries

export const labEntriesFor = (game: Game | undefined) =>
  entries.filter(
    (e) => (!e.modes || (game && e.modes.includes(game.mode))) && (!e.when || (game && e.when(game))),
  )
