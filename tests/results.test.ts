import { describe, expect, it } from 'vite-plus/test'
import { createBossPractice, createGame } from '../src/sim.ts'
import type { GameEvent, Mode, Player } from '../src/model.ts'
import { ending, progress, reached, Recap, Series, standings } from '../src/results.ts'
import { RUN_WAVES } from '../src/systems/tower.ts'

const roster = (...ids: string[]): Player[] => ids.map((id) => ({ id, name: id, role: 'mage', skin: 0 }))
const match = (mode: Mode, seed: number, ...ids: string[]) => createGame(mode, roster(...ids), seed)
const event = (kind: GameEvent['kind'], owner: string, target: string, more: Partial<GameEvent> = {}) =>
  ({
    id: 1,
    kind,
    owner,
    target,
    spell: 'bby',
    color: '',
    x: 0,
    y: 0,
    z: 0,
    dx: 0,
    dz: 0,
    r: 1,
    ...more,
  }) as GameEvent

describe('match endings', () => {
  it('separates a knockout, the clock and a rival leaving', () => {
    const game = match('pvp', 1, 'a', 'b')
    expect(ending(game)).toBe('forfeit')
    game.timer = 0
    expect(ending(game)).toBe('time')
    game.actors[0].kills = 5
    expect(ending(game)).toBe('ko')
    expect(ending(match('horde', 1, 'a'))).toBe('wipe')
  })
  it('reads a horde run as a clear only once the top floor falls', () => {
    const game = match('horde', 1, 'a')
    game.wave = RUN_WAVES
    expect(ending(game)).toBe('wipe')
    game.winner = 'a'
    expect(ending(game)).toBe('clear')
    expect([1, 5, 6, RUN_WAVES].map(reached)).toEqual([
      'Floor 1 · Wave 1/5',
      'Floor 1 · Wave 5/5',
      'Floor 2 · Wave 1/5',
      'Floor 5 · Wave 5/5',
    ])
  })
  it('recognizes a cleared boss practice', () => {
    const game = createBossPractice(roster('a')[0])
    expect(ending(game)).toBe('wipe')
    game.winner = 'a'
    expect(ending(game)).toBe('clear')
  })
  it('lists the winner first, including a winner by forfeit', () => {
    const game = match('pvp', 1, 'a', 'b', 'c')
    game.actors[1].kills = 3
    game.actors[2].kills = 1
    expect(standings(game).map((a) => a.id)).toEqual(['b', 'c', 'a'])
    game.winner = 'a'
    expect(standings(game).map((a) => a.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('series', () => {
  it('counts rounds and wins across rematches', () => {
    const series = new Series()
    expect(series.begin(match('pvp', 1, 'a', 'b'))).toBe(true)
    series.finish('a')
    series.finish('a')
    series.begin(match('pvp', 2, 'b', 'a'))
    series.finish(null)
    series.begin(match('pvp', 3, 'a', 'b'))
    expect([series.round, series.won('a'), series.won('b')]).toEqual([3, 1, 0])
  })
  it('resumes the same round after a reconnect', () => {
    const series = new Series()
    const game = match('pvp', 1, 'a', 'b')
    series.begin(game)
    expect(series.begin(game)).toBe(false)
    expect(series.round).toBe(1)
  })
  it('starts over when the fighters change', () => {
    const series = new Series()
    series.begin(match('pvp', 1, 'a', 'b'))
    series.finish('a')
    series.begin(match('pvp', 2, 'a', 'b', 'c'))
    expect([series.round, series.won('a')]).toEqual([1, 0])
  })
})

describe('recap', () => {
  it('credits the winning blow when two fighters fall together', () => {
    const game = match('pvp', 1, 'a', 'b')
    const recap = new Recap(game)
    game.actors[0].kills = 5
    game.winner = 'a'
    recap.record([event('death', 'a', 'b'), event('death', 'b', 'a', { spell: 'x' })], game.winner)
    expect(recap.finisher(game)).toMatchObject({ owner: 'a', target: 'b', spell: 'bby' })
  })
  it('ignores self-inflicted and friendly hits for the biggest hit', () => {
    const recap = new Recap(match('pvp', 1, 'a', 'b'))
    recap.record([
      event('hit', 'a', 'a', { value: 90 }),
      event('hit', 'a', 'b', { value: 80, friendly: true }),
      event('hit', 'b', 'a', { value: 41.6 }),
      event('hit', 'a', 'b', { value: 12 }),
    ])
    expect(recap.best).toMatchObject({ owner: 'b', value: 42 })
  })
  it('credits any teammate with the blow that clears the tower', () => {
    const game = match('horde', 1, 'a', 'b')
    const recap = new Recap(game)
    game.winner = 'a'
    recap.record([event('death', 'a', 'mob-1'), event('death', 'b', 'mob-2', { spell: 'x' })], game.winner)
    expect(recap.finisher(game)).toMatchObject({ owner: 'b', target: 'mob-2', spell: 'x' })
  })
  it('remembers the last fighter down in Horde', () => {
    const game = match('horde', 1, 'a', 'b')
    const recap = new Recap(game)
    recap.record([event('death', 'a', 'mob-1'), event('death', 'mob-2', 'b', { spell: 'b' })])
    expect(recap.finisher(game)).toMatchObject({ target: 'b', spell: 'b' })
  })
})

it('measures progress from the last reward to the next', () => {
  expect(progress(75, [0, 50, 100])).toEqual({ next: 100, fill: 0.5 })
  expect(progress(100, [0, 50, 100])).toEqual({ next: undefined, fill: 1 })
})
