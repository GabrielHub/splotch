import { DataTexture } from 'three'
import { dot, floor, Fn, fract, ivec2, mix, textureLoad } from 'three/tsl'
import type { Shade } from './shade.ts'

// `grit` at the four corners of every cell, one in each channel, so that a
// patch of noise takes one read instead of four rolls of the dice.
const GRAIN = 512
function grains() {
  const fract = (v: number) => v - Math.floor(v)
  const rolls = new Uint8Array(GRAIN * GRAIN)
  for (let j = 0, i = 0; j < GRAIN; j++)
    for (let k = 0; k < GRAIN; k++, i++) {
      // The upper half of the sheet stands for the cells below zero.
      const x = fract((k < GRAIN / 2 ? k : k - GRAIN) * 0.1031)
      const y = fract((j < GRAIN / 2 ? j : j - GRAIN) * 0.1031)
      const mixed = x * (y + 33.33) + y * (x + 33.33) + x * (x + 33.33)
      rolls[i] = Math.round(255 * fract((x + y + 2 * mixed) * (x + mixed)))
    }
  const corners = new Uint8Array(rolls.length * 4)
  for (let j = 0, i = 0; j < GRAIN; j++) {
    const row = j * GRAIN,
      below = ((j + 1) % GRAIN) * GRAIN
    for (let k = 0; k < GRAIN; k++) {
      const next = (k + 1) % GRAIN
      corners[i++] = rolls[row + k]
      corners[i++] = rolls[row + next]
      corners[i++] = rolls[below + k]
      corners[i++] = rolls[below + next]
    }
  }
  const map = new DataTexture(corners, GRAIN, GRAIN)
  map.needsUpdate = true
  return map
}
// Drawn once, when the first shader asks for it. All of them share it.
let grain: DataTexture | undefined

export const grit = Fn(([p]: [Shade]) => {
  const q = fract(p.xyx.mul(0.1031)).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
}).setLayout({ name: 'grit', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
export const patches = Fn(([p]: [Shade]) => {
  const i = floor(p).toVar()
  const f = p.sub(i).toVar()
  f.assign(f.mul(f).mul(f.mul(-2).add(3)))
  const c = textureLoad((grain ??= grains()), ivec2(i).bitAnd(ivec2(GRAIN - 1))).toVar()
  return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y)
})
