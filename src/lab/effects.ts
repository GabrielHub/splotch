// What flies off a blow, to tune and throw again while a match runs. Pick a blow
// and an element, change a number and it is thrown at once. "Copy" prints the
// recipe as it stands, ready to paste into src/effects/throws.ts.
import { RECIPES, type GameEvent, type Spell } from '../model.ts'
import type { Book } from '../effects/flipbook.ts'
import { retune, STUFFS, stuffOf, THROWS, type ThrowName } from '../effects/throws.ts'
import { school } from '../recipes.ts'
import { isIcy } from '../weather.ts'
import type { LabApi } from './index.ts'
import { registerLab, type LabEntry } from './registry.ts'

const throws = Object.keys(THROWS) as ThrowName[]
// One spell for each thing there is to throw.
const spells = () => {
  const found = new Map<Book, Spell>()
  for (const spell of Object.keys(RECIPES) as Spell[]) {
    const stuff = stuffOf(school(spell))
    if (!found.has(stuff)) found.set(stuff, spell)
  }
  return found
}
const last: { name: ThrowName; stuff: Book } = { name: 'blast', stuff: 'ember' }

// What that turns into on the stage we are on.
const thrown = () => (last.stuff === 'drop' && isIcy() ? 'flake' : last.stuff)

// Throw it again, a few steps ahead of the player.
function replay(lab: LabApi) {
  const { name, stuff } = last
  const spell = spells().get(stuff)
  if (!spell) return `No spell throws ${stuff}. Water throws flake on a frozen stage.`
  const big = name === 'blast' || name === 'back'
  const kind = (name === 'blast' ? 'impact' : name === 'back' ? 'spawn' : name) as GameEvent['kind']
  lab.act((g) => {
    const { x, z, dx, dz } = g.actors[0]
    g.events.push({
      id: ++g.seq,
      kind,
      // Nobody in the match, so nobody flinches.
      owner: 'lab',
      x: x + dx * 3.4,
      y: 0.4,
      z: z + dz * 3.4,
      dx,
      dz,
      r: big ? 2 : 1.2,
      color: RECIPES[spell].color,
      spell,
      heavy: big,
    } as GameEvent)
  })
  return `${name} of ${thrown()}`
}

let loop = 0
const stop = () => {
  clearInterval(loop)
  loop = 0
}

registerLab(
  {
    id: 'fx.throw',
    group: 'Effects',
    label: 'Throw',
    args: [
      { type: 'choice', label: 'blow', options: () => throws },
      { type: 'choice', label: 'stuff', options: () => [...spells().keys()] },
    ],
    run: (lab, [name, stuff]) => {
      Object.assign(last, { name, stuff })
      return replay(lab)
    },
  },
  { id: 'fx.again', group: 'Effects', label: 'Again', run: replay },
  {
    id: 'fx.loop',
    group: 'Effects',
    label: 'Keep throwing',
    pressed: () => loop > 0,
    run: (lab) => {
      if (loop) return stop()
      loop = window.setInterval(() => {
        // The match ended or left this machine.
        if (!lab.state().local || lab.state().phase === 'over') return stop()
        replay(lab)
      }, 900)
    },
  },
  {
    id: 'fx.blow',
    group: 'Effects',
    label: 'Set blow',
    args: [
      { type: 'choice', label: 'number', options: () => Object.keys(THROWS.hit) },
      { type: 'number', label: 'value', min: -40, max: 1000, value: 60 },
    ],
    run: (lab, [field, value]) => {
      Object.assign(THROWS[last.name], { [field]: Number(value) })
      return replay(lab)
    },
  },
  {
    id: 'fx.stuff',
    group: 'Effects',
    label: 'Set stuff',
    args: [
      { type: 'choice', label: 'number', options: () => Object.keys(STUFFS.spark) },
      { type: 'number', label: 'value', min: -40, max: 100, value: 1 },
    ],
    run: (lab, [field, value]) => {
      Object.assign(STUFFS[thrown()], { [field]: Number(value) })
      retune()
      return replay(lab)
    },
  },
  {
    id: 'fx.copy',
    group: 'Effects',
    label: 'Copy',
    run: () => {
      const { name } = last
      const stuff = thrown()
      const text = `${name}: ${JSON.stringify(THROWS[name])},\n${stuff}: ${JSON.stringify(STUFFS[stuff])},`
      console.log(text)
      void navigator.clipboard?.writeText(text).catch(() => {})
      return text
    },
  } satisfies LabEntry,
)
