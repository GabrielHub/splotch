import { abs, clamp, dot, float, floor, Fn, fract, If, max, min, select, sqrt, vec2, vec3 } from 'three/tsl'
import type { Shade } from './shade.ts'

// FidelityFX Super Resolution 1, by AMD (MIT license). Both halves work on
// finished colors, which is what our materials write.

// Reads one dot of a picture, by its column and row.
export type Dots = (at: Shade) => Shade

const luma = (c: Shade): Shade => dot(c, vec3(0.5, 1, 0.5))
// No answer for a flat spot, rather than a division by zero.
const TINY = 1 / 32768

// Draw a picture larger than it is. Each dot looks for the edge it lies on and
// blurs along it, never across it, so a pen line stays one line. `at` is a place
// in the small picture, in dots.
export const enlarged = (read: Dots, smooth: Dots, at: Shade): Shade =>
  Fn(() => {
    const p = at.sub(0.5).toVar()
    const corner = floor(p).toVar()
    const f = fract(p).toVar()
    const tap = (x: number, y: number): Shade => read(corner.add(vec2(x, y))).toVar()
    // The twelve dots around it.
    //     b c
    //   e f g h
    //   i j k l
    //     n o
    const near = [tap(0, 0), tap(1, 0), tap(0, 1), tap(1, 1)]
    const [cf, cg, cj, ck] = near
    const low = min(min(cf, cg), min(cj, ck)).toVar()
    const high = max(max(cf, cg), max(cj, ck)).toVar()
    const out = vec3(0).toVar()
    // Most of a page is plain paper, where there is no edge to look for.
    If(luma(high.sub(low)).lessThan(0.03), () => {
      out.assign(smooth(at))
    }).Else(() => {
      const [cb, cc, ce, ch] = [tap(0, -1), tap(1, -1), tap(-1, 0), tap(2, 0)]
      const [ci, cl, cn, co] = [tap(-1, 1), tap(2, 1), tap(0, 2), tap(1, 2)]
      const [b, c, e, h, i, l, n, o] = [cb, cc, ce, ch, ci, cl, cn, co].map((t) => luma(t).toVar())
      const [fl, g, j, k] = near.map((t) => luma(t).toVar())
      const way = vec2(0).toVar()
      const len = float(0).toVar()
      // How steep the picture is around each of the four, across and down.
      const look = (w: Shade, up: Shade, left: Shade, here: Shade, right: Shade, down: Shade) => {
        const lean = (a: Shade, b: Shade): Shade => {
          const slope = b.sub(a).toVar()
          const steep = clamp(
            abs(slope).div(max(max(abs(b.sub(here)), abs(here.sub(a))), 1 / 65536)),
            0,
            1,
          ).toVar()
          len.addAssign(steep.mul(steep).mul(w))
          return slope.mul(w)
        }
        const across = lean(left, right)
        const along = lean(up, down)
        way.addAssign(vec2(across, along))
      }
      const [x, y] = [f.x, f.y]
      look(x.oneMinus().mul(y.oneMinus()), b, e, fl, g, j)
      look(x.mul(y.oneMinus()), c, fl, g, h, k)
      look(x.oneMinus().mul(y), fl, i, j, k, n)
      look(x.mul(y), g, j, k, l, o)
      const size = dot(way, way).toVar()
      way.assign(select(size.lessThan(TINY), vec2(1, 0), way.div(sqrt(max(size, TINY)))))
      len.assign(len.mul(0.5))
      len.mulAssign(len)
      // Longer along the edge and narrower across it.
      const stretch = dot(way, way)
        .div(max(abs(way.x), abs(way.y)))
        .toVar()
      const shape = vec2(stretch.sub(1).mul(len).add(1), len.mul(-0.5).add(1)).toVar()
      const lobe = len
        .mul(1 / 4 - 0.04 - 0.5)
        .add(0.5)
        .toVar()
      const reach = lobe.reciprocal().toVar()
      const sum = vec3(0).toVar()
      const total = float(0).toVar()
      const add = (x: number, y: number, color: Shade) => {
        const off = vec2(x, y).sub(f).toVar()
        const v = vec2(dot(off, way), dot(off, vec2(way.y.negate(), way.x)))
          .mul(shape)
          .toVar()
        const d = min(dot(v, v), reach).toVar()
        const wide = d.mul(0.4).sub(1).toVar()
        const ring = d.mul(lobe).sub(1).toVar()
        const w = wide.mul(wide).mul(1.5625).sub(0.5625).mul(ring).mul(ring).toVar()
        sum.addAssign(color.mul(w))
        total.addAssign(w)
      }
      add(0, -1, cb)
      add(1, -1, cc)
      add(-1, 0, ce)
      add(0, 0, cf)
      add(1, 0, cg)
      add(2, 0, ch)
      add(-1, 1, ci)
      add(0, 1, cj)
      add(1, 1, ck)
      add(2, 1, cl)
      add(0, 2, cn)
      add(1, 2, co)
      // Never brighter or darker than what is there, or lines would grow halos.
      out.assign(clamp(sum.div(total), low, high))
    })
    return out
  })()

// Sharpen each dot against its four neighbors, as far as its own contrast lets
// it go without a halo. `strength` runs from 0 to 1.
export const sharpened = (read: Dots, at: Shade, strength: Shade): Shade =>
  Fn(() => {
    const tap = (x: number, y: number): Shade => read(at.add(vec2(x, y))).toVar()
    const e = tap(0, 0)
    const sides = [tap(0, -1), tap(-1, 0), tap(1, 0), tap(0, 1)]
    const [b, d, f, h] = sides
    const low = min(min(b, d), min(f, h)).toVar()
    const high = max(max(b, d), max(f, h)).toVar()
    const toBlack = min(low, e).div(max(high.mul(4), 1e-4))
    const toWhite = max(high, e)
      .oneMinus()
      .div(min(low.mul(4).sub(4), -1e-4))
    const room = max(toBlack.negate(), toWhite).toVar()
    const lobe = max(-0.1875, min(max(room.r, max(room.g, room.b)), 0))
      .mul(strength)
      .toVar()
    return b.add(d).add(f).add(h).mul(lobe).add(e).div(lobe.mul(4).add(1))
  })()
