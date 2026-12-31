// Every look in the game, to switch and tune while a match runs.
import { looks, setLook, shown } from '../looks.ts'
import { registerLab, type LabEntry } from './registry.ts'

const list = () => looks().map((l) => l.name)

registerLab(
  {
    id: 'look.switch',
    group: 'Looks',
    label: 'Switch',
    args: [{ type: 'choice', label: 'look', options: list }],
    run: (_lab, [name]) => setLook(name, { on: !looks().find((l) => l.name === name)?.on }),
  },
  {
    id: 'look.amount',
    group: 'Looks',
    label: 'Set',
    args: [
      { type: 'choice', label: 'look', options: list },
      { type: 'number', label: 'amount', min: 0, max: 16, value: 1 },
    ],
    run: (_lab, [name, amount]) => setLook(name, { amount: Number(amount) }),
  },
  {
    id: 'look.none',
    group: 'Looks',
    label: 'All off',
    run: () => looks().forEach((l) => setLook(l.name, { on: false })),
  },
  {
    id: 'look.list',
    group: 'Looks',
    label: 'Say which are on',
    run: () =>
      console.table(
        looks().map((l) => ({ look: l.name, title: l.title, on: shown(l), ms: l.ms, why: l.why })),
      ),
  } satisfies LabEntry,
)
