import { Color, Vector3 } from 'three'
import {
  abs,
  atan,
  clamp,
  cos,
  dot,
  float,
  floor,
  Fn,
  fwidth,
  If,
  length,
  max,
  min,
  mix,
  mod,
  sign,
  sin,
  smoothstep,
  uniform,
  uniformArray,
  vec2,
} from 'three/tsl'
import type { Shade } from './shade.ts'

// The colors each place had before they were washed away. A fight brings them
// back wherever it lands, so what stays on the ground is one planned picture
// and never a record of which spells were cast.
//
// Keep every tone paler and duller than a live spell.
type Scheme = { motif: number; ground: string; second: string; accent: string }
const COURT: Scheme = { motif: 0, ground: '#fbe3c8', second: '#bfd0dd', accent: '#fff6e4' }
const FOUNDRY: Scheme = { motif: 4, ground: '#ecb798', second: '#b5a6a8', accent: '#f0d79c' }
// Look a stage up by the name on its card, so its colors follow it when the
// tower gains a floor or changes their order.
export const SCHEMES: Readonly<Record<string, Scheme>> = {
  Floodgate: { motif: 1, ground: '#cbe3e0', second: '#a9c2d8', accent: '#f8f0d8' },
  Spillway: { motif: 2, ground: '#dfe9f8', second: '#c8bde6', accent: '#fbf5ff' },
  Glasshouse: { motif: 3, ground: '#cdd9ab', second: '#f7ecce', accent: '#ecc0bc' },
  'Type Foundry': FOUNDRY,
  'Crown Press': { motif: 5, ground: '#b7b9da', second: '#e4d29c', accent: '#f7f1e2' },
  'Loose Leaf': { motif: 14, ground: '#f3cdbb', second: '#c5d6e8', accent: '#fff6e4' },
  'High Water': { motif: 15, ground: '#c98d72', second: '#9fb8cf', accent: '#f1dcc0' },
  // The paper itself. Nothing was ever printed here.
  'Clean Sheet': { motif: 0, ground: '#ffffff', second: '#ffffff', accent: '#ffffff' },
  'Final Proof': { motif: 16, ground: '#efe6d4', second: '#d5cbe6', accent: '#ffe9b0' },
  'Drowned Quarter': { motif: 8, ground: '#e8dcc0', second: '#b9d9d3', accent: '#f3c9b6' },
  'Skittle Alley': { motif: 6, ground: '#f6dfc0', second: '#f0cad7', accent: '#cfe6df' },
  'High Court': { motif: 10, ground: '#ffe3cd', second: '#d3cdf3', accent: '#ffe9b0' },
  'Counting House': { motif: 13, ground: '#d3e0cd', second: '#efe3c2', accent: '#e6c98a' },
  Bindery: { motif: 12, ground: '#efe3cb', second: '#d8c0ae', accent: '#c9d3d6' },
  'Color Kitchen': { motif: 11, ground: '#e6efe2', second: '#c6e0d8', accent: '#e9d3ea' },
  'Choir Loft': { motif: 7, ground: '#d3d8f0', second: '#aeb0d4', accent: '#f5e8c4' },
  'Lamp House': { motif: 9, ground: '#e3d3bd', second: '#b9aebb', accent: '#f6e6c0' },
}
// Enamel for crates and gates where the floor has no color card of its own.
export const COVER = '#e58a6c'

// Large flat shapes in world space. They need no knowledge of the layout, so
// any court cut out of the page keeps a whole composition. Each gives how far
// a point is inside the second tone and inside the accent, in metres.
type Motif = (p: Shade) => [second: Shade, accent: Shade]

// Versus: broad chevrons folded about the middle of the court.
const chevrons: Motif = (p) => {
  const fold = mod(p.x.abs().mul(0.8).add(p.y.abs()).add(1.5), 11).sub(5.5).abs().toVar()
  return [float(2.7).sub(fold), float(0.22).sub(fold.sub(3.4).abs())]
}

// By the number each scheme gives.
const motifs: Record<number, Motif> = {
  // Floodgate: long swells rolling through the lock.
  1(p) {
    const swell = p.y.add(sin(p.x.mul(0.42)).mul(1.1)).add(sin(p.x.mul(0.93).add(1)).mul(0.4))
    const crest = mod(swell, 8).sub(4).abs().toVar()
    return [crest.sub(2.1), float(0.26).sub(crest.sub(1.5).abs())]
  },
  // Spillway: plates of ice split along three bearings.
  2(p) {
    const u = dot(p, vec2(0.94, 0.34)),
      v = dot(p, vec2(-0.5, 0.87))
    const shard = mod(u.add(mod(v, 9).sub(4.5).abs().mul(0.35)), 7)
      .sub(3.5)
      .abs()
      .toVar()
    return [shard.sub(2), float(0.24).sub(shard.sub(1.45).abs())]
  },
  // Glasshouse: beds between curved paths, with a rose at the middle.
  3(p) {
    const r = length(p).toVar()
    const petal = cos(atan(p.y, p.x).mul(6)).mul(1.5).add(6.2).toVar()
    const path = mod(p.x.add(sin(p.y.mul(0.33)).mul(1.7)), 10)
      .sub(5)
      .abs()
    return [max(path.oneMinus(), float(0.5).sub(r.sub(petal).abs())), min(petal.sub(1.6).sub(r), r.sub(3.1))]
  },
  // Type Foundry: molten channels stepping between the moulds. Hellbox
  // warns in rings and squares, so the floor has none.
  4(p) {
    const bend = clamp(mod(p.x, 12).sub(6).abs().sub(1.5), 0, 3)
    const channel = mod(p.y.add(bend.mul(1.6)), 8)
      .sub(4)
      .abs()
      .toVar()
    return [channel.sub(2.4), float(0.24).sub(channel.sub(1.75).abs())]
  },
  // Crown Press: rays, and the plate they are printed from.
  5(p) {
    const r = length(p).toVar()
    const turned = atan(p.y, p.x).mul(8).div(3.14159)
    const ray = mod(turned.add(0.5), 2).sub(1).abs().sub(0.62)
    const q = abs(p).toVar()
    const plate = max(q.x.add(q.y.mul(0.42)), q.y.add(q.x.mul(0.42)))
    return [r.lessThan(5.4).select(-1, ray.mul(r).mul(0.36)), float(0.34).sub(plate.sub(6.6).abs())]
  },
  // Skittle Alley: the big tilted check of an old bowling hall.
  6(p) {
    const q = abs(mod(vec2(p.x.add(p.y), p.x.sub(p.y)).mul(0.7071), vec2(12)).sub(6))
      .sub(3)
      .toVar()
    const inside = q.x.abs().lessThan(q.y.abs())
    return [inside.select(q.x.mul(sign(q.y)), q.y.mul(sign(q.x))), float(0.62).sub(q.x.abs()).sub(q.y.abs())]
  },
  // Choir Loft: tall pointed windows, laid flat by the light behind them.
  7(p) {
    const row = floor(p.y.div(11))
    const q = vec2(
      mod(p.x.add(mod(row, 2).mul(4)), 8)
        .sub(4)
        .abs(),
      mod(p.y, 11),
    ).toVar()
    const arch = q.y.sub(1.2).sub(q.x.mul(q.x).mul(0.42)).mul(0.6)
    const lancet = min(min(float(2.7).sub(q.x), float(9.8).sub(q.y)), arch).toVar()
    return [lancet, min(float(0.17).sub(lancet.sub(0.55).abs()), 0.4)]
  },
  // Drowned Quarter: sand combed by the tide, over the bands of an old street.
  8(p) {
    const bend = p.y
      .add(sin(p.x.mul(0.27).add(0.6)).mul(1.5))
      .add(sin(p.x.mul(0.71).add(p.y.mul(0.2))).mul(0.5))
    const dune = mod(bend, 9).sub(4.5).abs().toVar()
    const line = dune.sub(1.7).sub(sin(p.x.mul(0.5)).mul(0.35))
    return [dune.sub(2.6), float(0.2).sub(line.abs())]
  },
  // Lamp House: a floor of worn boards laid in bays, with a brass line between.
  9(p) {
    const row = mod(floor(p.y.add(4).div(8)), 2)
    const q = mod(p.add(vec2(row.mul(5), 4)), vec2(10, 8)).toVar()
    const bay = min(min(q.x, float(10).sub(q.x)), min(q.y, float(8).sub(q.y))).toVar()
    const board = float(0.9).sub(
      mod(q.x.add(q.y.mul(0.5)), 4)
        .sub(2)
        .abs(),
    )
    return [min(board, bay.sub(0.7)), float(0.13).sub(bay.sub(0.35).abs())]
  },
  // High Court: a key pattern, folded round the court in wide bands.
  10(p) {
    const side = abs(p).toVar()
    const band = side.x.greaterThan(side.y).select(vec2(p.y, side.x), vec2(p.x, side.y)).toVar()
    const q = vec2(mod(band.x.add(2.5), 5).sub(2.5), mod(band.y.sub(1.2), 7).sub(2.5)).toVar()
    const bar = (x: number, y: number, w: number, h: number): Shade =>
      max(q.x.sub(x).abs().sub(w), q.y.sub(y).abs().sub(h))
    const key = [
      bar(0, 2, 2.5, 0.32),
      bar(-1.9, 0.2, 0.32, 2.1),
      bar(-0.1, -1.6, 2.1, 0.32),
      bar(1.7, -0.6, 0.32, 1.3),
      bar(0.6, 0.5, 1.2, 0.32),
    ].reduce((a, b) => min(a, b))
    return [key.negate(), float(0.12).sub(q.y.sub(0.2).abs().sub(2.7).abs())]
  },
  // Color Kitchen: two paints folded into each other and left half mixed.
  11(p) {
    const q = p.mul(0.34).toVar()
    q.addAssign(vec2(sin(q.y.mul(1.3).add(0.6)), cos(q.x.mul(1.1))).mul(1.1))
    q.addAssign(vec2(sin(q.y.mul(2.3)), sin(q.x.mul(2.1).add(1.7))).mul(0.55))
    const fold = sin(q.x.add(q.y.mul(0.7)))
      .mul(1.9)
      .toVar()
    return [fold, float(0.2).sub(fold.add(0.75).abs())]
  },
  // Bindery: a column of text set on every page, with a ruled margin.
  12(p) {
    const q = abs(p).toVar()
    const block = min(min(q.x.sub(3.2), float(11).sub(q.x)), min(q.y.sub(3.2), float(11).sub(q.y))).toVar()
    const rows = mod(p.y, 2).sub(1).abs().sub(0.42)
    return [min(block, rows), float(0.13).sub(block.add(0.75).abs())]
  },
  // Counting House: a ledger, ruled into columns, with a total under each.
  13(p) {
    const page = mod(p.x.add(2), 14).toVar()
    const second = min(page.sub(8.6), float(13.6).sub(page)).toVar()
    const rule = min(page.sub(8.6).abs(), page.sub(13.6).abs())
    const column = floor(p.x.add(2).div(14))
    const total = mod(p.y.add(column.mul(5)).add(3), 15)
      .sub(7.5)
      .abs()
    const sum = min(float(0.09).sub(total.sub(0.34).abs()), second.sub(0.7))
    return [second, max(float(0.11).sub(rule), sum)]
  },
  // Loose Leaf: ruled lines and a margin, seen from the front.
  14(p) {
    const line = mod(p.y.add(1.2), 3.5).sub(1.75).abs()
    return [float(0.32).sub(line), float(0.16).sub(p.x.add(11).abs())]
  },
  // High Water: courses of roof tiles, each row laid over the last.
  15(p) {
    const row = floor(p.y.div(2)).toVar()
    const along = p.x.add(mod(row, 2).mul(1.25)).toVar()
    const q = vec2(mod(along, 2.5).sub(1.25), mod(p.y, 2))
    const tile = float(1.75)
      .sub(length(q.mul(vec2(1.25, 1))))
      .toVar()
    const glazed = mod(row.add(floor(along.div(2.5)).mul(3)), 5).lessThan(1.5)
    return [glazed.select(tile, -1), float(0.09).sub(tile.abs())]
  },
  // Final Proof: register marks and the four corners of the trim.
  16(p) {
    const r = length(p).toVar()
    const ring = r.sub(7).abs().sub(0.2)
    const q = abs(p).toVar()
    const cross = min(float(0.22).sub(min(q.x, q.y)), r.sub(5))
    return [max(ring.negate(), cross), float(0.18).sub(max(q.x, q.y).sub(12.4).abs())]
  },
}

const plate = (d: Shade): Shade => {
  const w = max(0.012, fwidth(d).mul(0.7)).toVar()
  return smoothstep(w.negate(), w, d)
}

export function worldColor() {
  const tones = [new Color(), new Color(), new Color()]
  const inks = uniformArray(tones, 'color')
  const motif = uniform(0)
  return {
    // Metres from the middle to which the page has been wiped blank.
    bare: uniform(0),
    // Where all of the color gets out at once, and how far it has run.
    flood: uniform(new Vector3()),
    tones: { value: tones },
    motif,
    // The tone at a point of the world. Its edges are as wide as a pixel, so
    // call it outside any branch that neighboring pixels could take differently.
    at: Fn(([p]: [Shade]) => {
      const second = float(0).toVar(),
        accent = float(0).toVar()
      const print = (draw: Motif) => () => {
        const [a, b] = draw(p)
        second.assign(a)
        accent.assign(b)
      }
      Object.entries(motifs)
        .reduce(
          (chain, [k, draw]) => chain.ElseIf(motif.sub(Number(k)).abs().lessThan(0.5), print(draw)),
          If(motif.lessThan(0.5), print(chevrons)),
        )
        .Else(() => {})
      return mix(
        mix(inks.element(0).rgb, inks.element(1).rgb, plate(second)),
        inks.element(2).rgb,
        plate(accent),
      )
    }),
    set(stage?: string) {
      const scheme = (stage && SCHEMES[stage]) || COURT
      const { ground, second, accent } = scheme
      tones[0].set(ground)
      tones[1].set(second)
      tones[2].set(accent)
      motif.value = scheme.motif
    },
  }
}
