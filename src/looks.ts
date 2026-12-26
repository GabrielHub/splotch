import { renderGroup, uniform } from 'three/tsl'
import type { Shade } from './shade.ts'

// Every look that can be switched or tuned, in one place. The dev lab lists
// them, and a slow machine turns off the ones that aren't `free`.
//
// `on` is what players get. A look that costs too much, or that makes a warning
// harder to read, stays off here and says why.
export type Look = {
  title: string
  on: boolean
  // Whether it needs WebGPU. The fallback leaves it out.
  gpu?: boolean
  // Costs too little to be worth turning off on a slow machine.
  free?: boolean
  // Measured on a GTX 1080 Ti at 3840 x 2160, in a full fight.
  ms?: number
  why?: string
  amount?: number
}
type Switch = Look & { readonly name: string; readonly value: Shade; readonly strength: Shade }

const all = new Map<string, Switch>()
let slow = false
let gpu = true

const refresh = (l: Switch) => {
  l.value.value = Number(l.on && (gpu || !l.gpu) && (!slow || !!l.free))
  l.strength.value = l.amount ?? 1
}

// Name a look. In a shader read `value`, 1 or 0, and `strength`. In the game ask
// `shown(look)`, so that a look nobody sees does no work.
export function look(name: string, settings: Look): Switch {
  const made = Object.assign(
    { ...settings, name },
    {
      value: uniform(0).setGroup(renderGroup),
      strength: uniform(settings.amount ?? 1).setGroup(renderGroup),
    },
  ) as Switch
  all.set(name, made)
  refresh(made)
  return made
}
export const shown = (l: Switch) => l.value.value > 0
export const looks = () => [...all.values()]

export function setLook(name: string, change: Partial<Pick<Look, 'on' | 'amount'>>) {
  const l = all.get(name)
  if (!l) throw new Error('No look called ' + name)
  Object.assign(l, change)
  refresh(l)
}
// What this machine can take. Called once a frame, and does nothing when it is
// told the same again.
export function fitLooks(full: boolean, webgpu: boolean) {
  if (slow === !full && gpu === webgpu) return
  slow = !full
  gpu = webgpu
  all.forEach(refresh)
}
