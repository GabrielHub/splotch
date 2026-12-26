// Shaping the ground of the court you are standing on. Sculpt a hill, copy it as
// a unit for units.ts, try any unit on any stage, and hold a set of cover up or down.
import { broken, type Game, type Point } from '../model.ts'
import { COURTS, type Layer } from '../systems/courts.ts'
import { placeOf } from '../systems/tower.ts'
import { STEP, STEPS, UNITS, type UnitName } from '../systems/units.ts'
import { forgetLayouts, layout } from '../terrain.ts'
import type { LabApi } from './index.ts'
import { registerLab } from './registry.ts'

const steps = (rise = 0) => Math.round(rise / STEP)
const metres = (n: number) => +(n * STEP).toFixed(2)

// Raise or lower the stones within `reach` of a point, less towards the edge.
export function sculpt(game: Game, p: Point, by: number, reach: number) {
  const map = layout(game)
  let moved = 0
  for (const b of map.floors) {
    const far = Math.hypot(b.x - p.x, b.z - p.z) / 2
    if (far > reach + 0.5 || b.gate !== undefined) continue
    const share = reach ? 1 - far / (reach + 1) : 1
    const rise = metres(Math.max(0, Math.min(STEPS, steps(b.rise) + Math.round(by * share))))
    if (rise === (b.rise ?? 0)) continue
    b.rise = rise || undefined
    moved++
  }
  map.crest = Math.max(0, ...map.floors.map((b) => b.rise ?? 0))
  // A new record of the damage makes the match read the ground again.
  game.damage = { ...game.damage }
  return moved
}

// The raised stones that touch each other around a point, as a row of units.ts.
export function unitAt(game: Game, p: Point) {
  const map = layout(game)
  const high = map.floors.filter((b) => b.rise)
  if (!high.length) throw new Error('No raised ground here')
  const far = (b: Point) => Math.hypot(b.x - p.x, b.z - p.z)
  const found = new Set([high.reduce((a, b) => (far(b) < far(a) ? b : a))])
  for (const a of found)
    for (const b of high) if (Math.abs(a.x - b.x) <= 2 && Math.abs(a.z - b.z) <= 2) found.add(b)
  const [xs, zs] = [[...found].map((b) => b.x / 2), [...found].map((b) => b.z / 2)]
  // An odd number each way, so that it has a stone in the middle.
  const span = (all: number[]) => {
    const [low, high] = [Math.min(...all), Math.max(...all)]
    return [low, high + ((high - low) % 2)]
  }
  const [[left, right], [back, front]] = [span(xs), span(zs)]
  const stones: string[] = []
  for (let z = back; z <= front; z++) {
    let row = ''
    for (let x = left; x <= right; x++) {
      const b = [...found].find((b) => b.x === 2 * x && b.z === 2 * z)
      row += b ? steps(b.rise) : '.'
    }
    stones.push(row)
  }
  const middle = { x: left + right, z: back + front }
  const cover = map.covers
    .filter((b) => b.gate === undefined && !b.holds && !b.blank && !b.lamp && !broken(game, b))
    .filter((b) => [...found].some((s) => Math.abs(s.x - b.x) <= 1 && Math.abs(s.z - b.z) <= 1))
    .map(({ x, z, w, d, h, yaw, rise = 0 }) => ({
      x: +(x - middle.x).toFixed(2),
      z: +(z - middle.z).toFixed(2),
      w,
      d,
      h: +(h - rise).toFixed(2),
      yaw: +yaw.toFixed(3),
    }))
  const list = (s: string) => `[${s}]`
  const pieces = cover.map(
    (p) =>
      `{ ${Object.entries(p)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ')} }`,
  )
  return `name: { stones: ${list(stones.map((s) => `'${s}'`).join(', '))}${
    pieces.length ? `, cover: ${list(pieces.join(', '))}` : ''
  } },`
}

const me = (lab: LabApi) => {
  const a = lab.game?.actors.find((a) => a.kind === 'player')
  if (!lab.game || !a) throw new Error('No local match')
  return a
}
const shape = (lab: LabApi, by: number, reach: number) => {
  const moved = lab.act((game) => sculpt(game, me(lab), by, reach))
  lab.world.match!.arena.level(lab.game!)
  return `${moved} stones`
}

// What a set was written with, so that it can be put back.
const written = new Map<Layer, Pick<Layer, 'waves' | 'act'>>()
const HOLD = { up: [1, 5], down: [9, 9] } as const
const NAMES = Object.keys(UNITS) as UnitName[]

registerLab(
  {
    id: 'ground.raise',
    group: 'Ground',
    label: 'Raise under me',
    args: [
      { type: 'number', label: 'steps', min: 1, max: STEPS, value: STEPS },
      { type: 'number', label: 'stones around', min: 0, max: 5, value: 2 },
    ],
    run: (lab, [by, reach]) => shape(lab, Number(by), Number(reach)),
  },
  {
    id: 'ground.lower',
    group: 'Ground',
    label: 'Lower under me',
    args: [
      { type: 'number', label: 'steps', min: 1, max: STEPS, value: 1 },
      { type: 'number', label: 'stones around', min: 0, max: 5, value: 1 },
    ],
    run: (lab, [by, reach]) => shape(lab, -Number(by), Number(reach)),
  },
  {
    id: 'ground.copy',
    group: 'Ground',
    label: 'Copy the hill as a unit',
    run: async (lab) => {
      const text = unitAt(lab.game!, me(lab))
      console.log(text)
      await navigator.clipboard.writeText(text).catch(() => {})
      return text
    },
  },
  {
    id: 'unit.try',
    group: 'Ground',
    label: 'Lay this court with',
    args: [
      { type: 'choice', label: 'unit', options: () => NAMES },
      { type: 'number', label: 'how many', min: 0, max: 4, value: 2 },
    ],
    when: (game) => !!placeOf(game),
    // The table is changed until the page is loaded again.
    run: async (lab, [name, count]) => {
      const place = placeOf(lab.game!)!
      const wave = lab.game!.wave
      COURTS[place].units = { from: [name as UnitName], count: Number(count) }
      forgetLayouts()
      await lab.restart()
      if (lab.game!.mode === 'horde' && lab.game!.wave !== wave) lab.jump(wave)
      return `${layout(lab.game!).floors.filter((b) => b.rise).length} stones raised`
    },
  },
  {
    id: 'layer.hold',
    group: 'Ground',
    label: 'Set of cover',
    args: [
      {
        type: 'choice',
        label: 'set',
        options: () => Object.values(COURTS).flatMap((c) => (c.layers ?? []).map((l) => l.name)),
      },
      { type: 'choice', label: 'hold', options: () => ['up', 'down', 'as written'] },
    ],
    when: (game) => layout(game).layered.length > 0,
    run: (lab, [name, how]) => {
      const set = layout(lab.game!).layered.find((s) => s.layer.name === name)
      if (!set) throw new Error(`This court has no set called ${name}`)
      const { layer } = set
      if (!written.has(layer)) written.set(layer, { waves: layer.waves, act: layer.act })
      Object.assign(
        layer,
        how === 'as written' ? written.get(layer) : { waves: HOLD[how as 'up'], act: undefined },
      )
      return `${name} ${how}`
    },
  },
)
