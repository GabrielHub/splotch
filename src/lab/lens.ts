// A lens to try on the shots that have one: a boss coming in or going down.
import { trial, type Glass } from '../optics.ts'
import { registerLab } from './registry.ts'

registerLab(
  {
    id: 'lens.try',
    group: 'Lens',
    label: 'Shoot everything with',
    args: [
      { type: 'number', label: 'mm', min: 30, max: 300, value: 88 },
      { type: 'number', label: 'f', min: 0.5, max: 22, value: 0.7 },
      { type: 'number', label: '1/s', min: 24, max: 1000, value: 100 },
      { type: 'number', label: 'ISO', min: 12, max: 12800, value: 100 },
    ],
    run: (_lab, [mm, stop, speed, iso]) =>
      void Object.assign(trial, {
        mm: Number(mm),
        stop: Number(stop),
        shutter: 1 / Number(speed),
        iso: Number(iso),
      }),
  },
  {
    id: 'lens.own',
    group: 'Lens',
    label: 'Each shot its own',
    run: () => {
      for (const key in trial) delete trial[key as keyof Glass]
    },
  },
)
