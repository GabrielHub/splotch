import { describe, expect, it } from 'vite-plus/test'
import { habitAt, habitOf, PLAIN } from '../src/biomes.ts'
import { evenGrain } from '../src/blueNoise.ts'
import { setLook } from '../src/looks.ts'
import { createGame } from '../src/sim.ts'
import { layout } from '../src/terrain.ts'

const open = { wall: Infinity, pool: Infinity, fire: Infinity }

describe('what Growth looks like in a place', () => {
  it('leaves an ordinary court alone', () => {
    expect(habitOf(open)).toBe(PLAIN)
  })
  it('stands tall in a flood and keeps low on ice', () => {
    expect(habitOf({ ...open, climate: 'flood' }).tall).toBeGreaterThan(PLAIN.tall)
    expect(habitOf({ ...open, climate: 'freeze' }).tall).toBeLessThan(PLAIN.tall)
  })
  it('puts what is beside a tuft on top of what the floor does', () => {
    const reeds = habitOf({ ...open, climate: 'flood' })
    const moss = habitOf({ ...open, climate: 'flood', wall: 0.2 })
    expect(moss.tall).toBeLessThan(reeds.tall)
    expect(moss.tint).toBe(reeds.tint)
    expect(moss.flowers).toBe(0)
  })
  it('finds the wall it stands at, and goes back to plain when switched off', () => {
    const game = createGame('pvp', [], 7)
    const wall = layout(game).covers[0]
    expect(habitAt(game, wall).flowers).toBe(0)
    setLook('biomeRules', { on: false })
    expect(habitAt(game, wall)).toBe(PLAIN)
    setLook('biomeRules', { on: true })
  })
})

describe('the even grain', () => {
  const grain = evenGrain()
  it('has as many dots at every level', () => {
    const levels = Array.from({ length: 8 }, () => 0)
    for (const g of grain) levels[g >> 5]++
    for (const n of levels) expect(Math.abs(n - 512)).toBeLessThanOrEqual(8)
  })
  it('leaves no clumps: the darkest tenth never touches itself', () => {
    let touching = 0
    for (let i = 0; i < grain.length; i++) {
      const x = i % 64,
        y = i >> 6
      const right = grain[y * 64 + ((x + 1) % 64)],
        below = grain[((y + 1) % 64) * 64 + x]
      if (grain[i] < 25 && (right < 25 || below < 25)) touching++
    }
    expect(touching).toBe(0)
  })
})
