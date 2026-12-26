import { Color, Vector4 } from 'three'
import { clamp, Fn, fwidth, If, max, min, mix, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl'
import { patches } from './grain.ts'
import { look, shown } from './looks.ts'
import type { Shade } from './shade.ts'
import type { Climate } from './systems/climate.ts'

// What the weather leaves on everything that stands: cover, gates, parapets and
// the scenery past the court. The paving has looks of its own in weather.ts.
export const settling = look('settling', {
  title: 'Snow, moss, soot and rain on cover, gates and scenery',
  on: true,
  ms: 0.45,
})

type Coat = {
  // How much of a top it can cover, and how deep it lies there, in metres.
  lies: number
  deep?: number
  // How far it hangs down from an open edge and climbs from the ground.
  hangs?: number
  climbs?: number
  // Its color, the color of its own shade, and how strong its ink line is.
  lit: string
  dim: string
  line?: number
  // How broken up it is. Snow comes down in sheets and dust in blots.
  rough?: number
  // 1 only stains what is under it. 0 hides it.
  stain?: number
  sheen?: number
  // Metres a second that streaks of it run down.
  runs?: number
}
const COATS: Partial<Record<Climate, Coat>> = {
  freeze: { lies: 1.35, deep: 0.22, hangs: 0.42, rough: 0.12, lit: '#f6f9ff', dim: '#b9cdea', line: 0.75 },
  overgrowth: { lies: 0.72, deep: 0.07, hangs: 0.62, climbs: 0.6, lit: '#8fae4e', dim: '#4f7340', line: 0.8 },
  furnace: { lies: 0.62, hangs: 0.3, climbs: 0.75, lit: '#5d525b', dim: '#6d626a', stain: 0.65 },
  dark: { lies: 0.8, hangs: 0.55, climbs: 0.4, lit: '#5d5a6b', dim: '#6d6a79', stain: 0.65 },
  float: { lies: 0.7, deep: 0.08, climbs: 0.35, lit: '#e6dfc4', dim: '#b8b196', line: 0.4 },
  echo: { lies: 0.62, lit: '#cfcfdb', dim: '#a9a9bd', stain: 0.3 },
  lean: { lies: 0.45, lit: '#e2d3ab', dim: '#bda878', stain: 0.35 },
  vivid: { lies: 0.44, deep: 0.05, hangs: 0.9, lit: '#dcb3c8', dim: '#b98aa6', line: 0.8, sheen: 0.4 },
  flood: {
    lies: 0.8,
    hangs: 1.7,
    climbs: 0.3,
    lit: '#b9c9d6',
    dim: '#a3b6c8',
    stain: 1,
    sheen: 0.55,
    runs: 1.6,
  },
  storm: {
    lies: 0.95,
    hangs: 2.1,
    climbs: 0.3,
    lit: '#b4b4cb',
    dim: '#9c9cb8',
    stain: 1,
    sheen: 0.55,
    runs: 2.6,
  },
}

const amounts = uniform(new Vector4()) as Shade
const traits = uniform(new Vector4()) as Shade
const lit = uniform(new Color()) as Shade
const dim = uniform(new Color()) as Shade
const deep = uniform(0) as Shade
// How long it has been coming down, from 0 to 1, or 0 while nothing does.
const grown = uniform(0) as Shade
// What already lay there when the team arrived, and seconds until most of the
// rest has come down.
const FIRST = 0.5,
  SLOW = 55
let over: Climate | undefined
// Eases to nothing when a slow machine drops it, so it never goes in one frame.
const there = uniform(0) as Shade

// A new match finds the place as the first one did.
export function clearUp() {
  over = undefined
  there.value = Number(shown(settling))
}

// Lets it come down for a while, and says how much has.
export function gather(climate: Climate | undefined, dt: number): number {
  const coat = climate && COATS[climate]
  if (climate !== over) {
    over = climate
    grown.value = coat ? FIRST : 0
    if (coat) {
      const { lies, hangs = 0, climbs = 0, runs = 0, stain = 0, line = 0, sheen = 0, rough = 0.4 } = coat
      amounts.value.set(lies, hangs, climbs, runs)
      traits.value.set(stain, line, sheen, rough)
      lit.value.set(coat.lit)
      dim.value.set(coat.dim)
      deep.value = coat.deep ?? 0
    }
  }
  const wanted = Number(shown(settling))
  there.value += Math.max(-dt / 1.5, Math.min(dt / 1.5, wanted - there.value))
  if (coat && wanted) grown.value += (1 - grown.value) * (1 - Math.exp(-dt / SLOW))
  return grown.value
}

const amount = grown.mul(there)
const nearest = (brink: Shade): Shade => {
  const d = brink.abs()
  return min(min(d.x, d.y), min(d.z, d.w))
}

// How high it lies at a corner that has been cut for it: a mound that comes down
// to nothing at the rim, so no gap opens there. `keeps` is as below.
export const heaped = Fn(([brink, lip, at, keeps]: Shade[]) => {
  const lump = patches(at.mul(1.9)).mul(0.6).add(0.55)
  return smoothstep(0, 0.42, nearest(brink))
    .mul(lump)
    .mul(deep)
    .mul(amount)
    .mul(keeps)
    .mul(lip.lessThan(0.5).select(1, 0))
})

// The stone with its coat on: a color, and its sheen in w. `up` is how far a face
// looks up, `lip` is from brinks.ts, `foot` is how high it is above the ground, and `keeps` is what is left once blows and spells have knocked some of it off.
export const settled = Fn(([stone, p, up, lip, foot, keeps, clock]: Shade[]) => {
  const out = vec4(stone, 0).toVar()
  const much = amount.mul(keeps).toVar()
  If(much.greaterThan(0), () => {
    const { x: lies, y: hangs, z: climbs, w: runs } = amounts as unknown as Record<string, Shade>
    const { x: stain, y: line, z: sheen, w: rough } = traits as unknown as Record<string, Shade>
    const top = up.greaterThan(0.6).toVar()
    const steep = up.abs().lessThan(0.6).toVar()
    // On a top it spreads from patches. In metres, like the rest.
    const patchy = mix(patches(p.xz.mul(1.1)), patches(p.xz.mul(5.3)), rough).toVar()
    const spread = lies.mul(much).mul(1.15).sub(patchy).mul(0.7).toVar()
    // The same columns run down every side of a piece, whichever way it faces.
    const column = patches(p.xz.mul(4.6))
      .mul(0.45)
      .add(patches(p.xz.mul(11)).mul(0.55))
      .toVar()
    const drip = hangs
      .mul(much)
      .mul(smoothstep(0.28, 0.86, column).mul(0.9).add(0.16))
      .sub(lip)
    const tuft = patches(vec2(p.x.add(p.z), p.y).mul(3.1))
      .mul(0.5)
      .add(0.25)
    const root = climbs.mul(much).mul(column.add(tuft)).sub(foot.max(0)).sub(foot.lessThan(-0.6).select(9, 0))
    const level = top
      .select(
        lip.lessThan(0.5).select(spread, -1),
        steep.select(max(hangs.greaterThan(0).select(drip, -1), climbs.greaterThan(0).select(root, -1)), -1),
      )
      .toVar()
    const w = clamp(fwidth(level), 0.002, 0.08).toVar()
    const body = smoothstep(w.negate(), w, level).toVar()
    If(body.greaterThan(0), () => {
      // Two flat plates: what faces the light, and the rolled foot of it.
      const foot = smoothstep(w.negate(), w, top.select(0.04, 0.075).sub(level))
      const ink = smoothstep(0, max(w.mul(1.8), 0.02), level)
        .oneMinus()
        .mul(line)
      const color = mix(lit, dim, foot).toVar()
      // Rain keeps running: a bright bead slides down each streak.
      const bead = patches(vec2(p.x.add(p.z).mul(13), p.y.mul(1.7).add(clock.mul(runs)))).toVar()
      color.addAssign(steep.and(runs.greaterThan(0)).select(smoothstep(0.7, 0.78, bead).mul(0.5), 0))
      const laid = mix(color, stone.mul(color).add(stain.mul(0.01)), stain).toVar()
      laid.assign(mix(laid, vec3(0.03, 0.02, 0.05), ink))
      out.assign(vec4(mix(stone, laid, body), body.mul(sheen)))
    })
  })
  return out
})
