import { describe, expect, test } from 'vite-plus/test'
import { placeField } from '../src/alchemy.ts'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import {
  broken,
  idle,
  RECIPES,
  type Game,
  type Hazard,
  type Input,
  type Mode,
  type Spell,
} from '../src/model.ts'
import { StateDecoder, StateEncoder } from '../src/protocol.ts'
import { createGame, predictMotion, step } from '../src/sim.ts'
import { CLIMATES, WEATHER, climateOf, echo, isAnswer, skids, type Climate } from '../src/systems/climate.ts'
import { RUNE, voiceOf, type NoteKind } from '../src/systems/bosses/hush.ts'
import { propsOf, type Boss } from '../src/systems/bosses/kit.ts'
import { contents } from '../src/systems/props.ts'
import { stageWave } from '../src/lab/sim.ts'
import { spawnFoe } from '../src/systems/match.ts'
import { CROWN, FLOOR_WAVES, PLACES, RUN_WAVES, climb } from '../src/systems/tower.ts'
import { layout } from '../src/terrain.ts'
import { bossRun } from './bossRun.ts'

const me = { id: 'p1', name: 'P', role: 'ranger', skin: 0 } as const
function court(climate?: Climate, mode: Mode = 'horde') {
  const game = createGame(mode, [me], 7)
  game.phase = 'playing'
  game.timer = 0
  game.remaining = 1
  game.nextSpawn = 1e9
  if (climate)
    game.wave = stageWave(
      game,
      PLACES.find((place) => CLIMATES[place] === climate)!,
    )
  const world = ecs(game)
  for (const a of world.monsters) world.destroy(a)
  world.flush()
  const hero = world.fighter('p1')!
  Object.assign(hero, { x: 0, z: 0, y: 0, vx: 0, vz: 0, dx: 0, dz: 1, invuln: 0 })
  return { game, world, hero }
}
const pour = (game: Game, spell: Spell, owner = 'p1', x = 0, z = 0, r = 2) =>
  placeField(game, { id: ++game.seq, x, z, r, color: RECIPES[spell].color, owner, spell, time: game.time })
const run = (game: Game, seconds: number, input: Partial<Input> = {}) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) step(game, { p1: { ...idle(), ...input } }, 1 / 60)
}
function foe(game: Game, x: number, z: number) {
  const a = spawnFoe(game, 'brute', { x, z }, 0)
  Object.assign(a, { x, z, hp: 5000, maxHp: 5000, cooldown: 1e9, invuln: 0, armor: 0, maxArmor: 0 })
  return a
}
// A light cast straight ahead, then time for it to land.
function shoot(game: Game, press: Input['press']) {
  const aim = { ax: 0, az: 1 }
  step(game, { p1: { ...idle(), ...aim, press } }, 1 / 60)
  step(game, { p1: { ...idle(), ...aim, light: true } }, 1 / 60)
  for (let i = 0; i < 24; i++) step(game, { p1: { ...idle(), ...aim } }, 1 / 60)
}
describe('stage weather', () => {
  test('each floor has its own, and only in a Horde run', () => {
    const { game } = court()
    const seen = Array.from({ length: RUN_WAVES }, (_, i) => climateOf({ ...game, wave: i + 1 }))
    const floors = climb(game.runSeed)
      .slice(0, -1)
      .flatMap((place) => Array(FLOOR_WAVES).fill(CLIMATES[place]))
    expect(seen).toEqual([...floors, ...CROWN.map((place) => CLIMATES[place])])
    expect(CLIMATES[CROWN[0]]).toBe('storm')
    expect(climateOf(court(undefined, 'pvp').game)).toBeUndefined()
    expect(climateOf(court(undefined, 'training').game)).toBeUndefined()
  })

  test('a flooded court spreads water and gutters fire', () => {
    const wet = court('flood').game,
      dry = court('storm').game
    for (const g of [wet, dry]) {
      pour(g, 'x')
      pour(g, 'b', 'p1', 8)
    }
    expect(wet.fields[0].r).toBeCloseTo(dry.fields[0].r * WEATHER.flood.spread)
    expect(wet.fields[0].duration).toBeGreaterThan(dry.fields[0].duration)
    expect(wet.fields[1].duration).toBeLessThan(dry.fields[1].duration)
  })

  test("a Mage's held stream freezes a dry monster once, then only pushes it", () => {
    const { game, hero } = court('freeze')
    hero.role = 'mage'
    const a = foe(game, 0, 3)
    a.kind = 'grunt'
    const aim = { ax: 0, az: 1 }
    step(game, { p1: { ...idle(), ...aim, press: ['x'] } }, 1 / 60)
    let freezes = 0,
      was = 0
    for (let i = 0; i < 150; i++) {
      hero.mana = 100
      step(game, { p1: { ...idle(), ...aim, light: true } }, 1 / 60)
      if (a.stun > 0.3 && a.stun > was) freezes++
      was = a.stun
    }
    expect(a.hp).toBeLessThan(a.maxHp)
    expect(freezes).toBe(1)
    expect(a.stun).toBe(0)
    expect(a.slow).toBeGreaterThan(0)
  })

  test('ice carries a fighter on after the stick is let go', () => {
    const slide = (climate: Climate) => {
      const { game, hero } = court(climate)
      pour(game, 'x', 'p1', 0, 0, 5)
      hero.vx = 7
      run(game, 0.4)
      return hero.x
    }
    expect(slide('freeze')).toBeGreaterThan(2.5 * slide('storm'))
  })

  test('water freezes a dry monster once and lets a soaked one move', () => {
    const { game } = court('freeze')
    const a = foe(game, 0, 5)
    shoot(game, ['x'])
    expect(a.hp).toBeLessThan(a.maxHp)
    expect(a.stun).toBeGreaterThan(0.2)
    expect(a.slow).toBeGreaterThan(0)
    a.stun = 0
    shoot(game, ['x'])
    expect(a.slow).toBeGreaterThan(0)
    expect(a.stun).toBe(0)
  })

  test('ice still answers as water', () => {
    const { game } = court('freeze')
    pour(game, 'x', 'p1', 0, 5)
    foe(game, 0, 5)
    const seen: string[] = []
    const aim = { ax: 0, az: 1 }
    step(game, { p1: { ...idle(), ...aim, press: ['b'] } }, 1 / 60)
    step(game, { p1: { ...idle(), ...aim, light: true } }, 1 / 60)
    for (let i = 0; i < 24; i++) {
      step(game, { p1: { ...idle(), ...aim } }, 1 / 60)
      for (const e of game.events) if (e.kind === 'reaction') seen.push(e.spell)
    }
    expect(seen).toContain('xb')
  })

  test('growth creeps, stops and drags only at the other side', () => {
    const { game, hero } = court('overgrowth')
    pour(game, 'aa')
    run(game, 1)
    expect(game.fields.length).toBe(1)
    run(game, 0.3)
    expect(game.fields.length).toBe(2)
    expect(game.fields[1].r).toBeLessThan(game.fields[0].r)
    let most = 0
    for (let i = 0; i < 30; i++) {
      run(game, 0.5)
      most = Math.max(most, game.fields.length)
    }
    expect(most).toBeGreaterThan(3)
    expect(most).toBeLessThanOrEqual(WEATHER.overgrowth.limit)
    // Shoots shrink, so a patch nobody tends dies out.
    expect(game.fields.length).toBe(0)

    const pace = (owner: string) => {
      const { game, hero } = court('overgrowth')
      pour(game, 'aa', owner, 0, 0, 6)
      run(game, 0.5, { mx: 1 })
      return hero.vx
    }
    expect(pace('mob-9')).toBeLessThan(pace('p1') * 0.8)
    expect(hero.hp).toBe(hero.maxHp)
  })

  test('a hot court boils water into mist and leaves fires burning', () => {
    const { game } = court('furnace')
    pour(game, 'x')
    pour(game, 'bb', 'p1', 0.5)
    const water = game.fields[0].duration
    expect(water).toBeLessThan(3)
    run(game, water + 0.05)
    expect(game.fields.map((f) => f.kind).sort()).toEqual(['fire', 'steam'])
    run(game, 1.2)
    expect(game.fields.map((f) => f.kind)).toEqual(['fire'])
  })

  test('the storm answers a Spark once, where it struck', () => {
    const { game } = court('storm')
    const a = foe(game, 0, 5)
    let bolts = 0,
      struck = 0
    const aim = { ax: 0, az: 1 }
    step(game, { p1: { ...idle(), ...aim, press: ['y'] } }, 1 / 60)
    step(game, { p1: { ...idle(), ...aim, light: true } }, 1 / 60)
    for (let i = 0; i < 90; i++) {
      bolts = Math.max(bolts, game.hazards.filter(isAnswer).length)
      step(game, { p1: { ...idle(), ...aim } }, 1 / 60)
      struck += game.events.filter((e) => e.kind === 'impact' && e.hazard === 'bolt').length
    }
    expect(bolts).toBe(1)
    expect(struck).toBe(1)
    expect(a.hp).toBeLessThan(a.maxHp)
    expect(game.hazards.length).toBe(0)
  })

  test("the storm's bolt spares the team that called it", () => {
    const { game, hero } = court('storm')
    foe(game, 0, 2.2)
    shoot(game, ['y'])
    hero.z = 2.2
    hero.x = 0.6
    const hp = hero.hp
    run(game, 0.8)
    expect(hero.hp).toBe(hp)
    hurt(game, 'mob-1', hero, 5, 'y', 0, 1)
    expect(hero.hp).toBeLessThan(hp)
  })

  // A strike that lands on the next tick, as a mix or a summon would.
  const strike = (game: Game, mark: Partial<Hazard>) =>
    ecs(game).spawnMark({
      id: ++game.seq,
      owner: 'p1',
      x: 0,
      z: 5,
      spell: 'bbb',
      kind: 'meteor',
      color: RECIPES.bbb.color,
      dx: 0,
      dz: 1,
      heavy: false,
      charge: 0.4,
      duration: 0.01,
      life: 0.01,
      r: 2.4,
      power: 60,
      ...mark,
    })
  const blast = (game: Game, power = 60, r = 2.4, owner = 'p1') => strike(game, { power, r, owner })
  const echoes = (game: Game) => game.hazards.filter((h) => h.kind === 'echo')

  test('the loft repeats a big blast once, weaker, and leaves no second patch', () => {
    const { game } = court('echo')
    const a = foe(game, 0.4, 5)
    blast(game)
    run(game, 0.05)
    expect(echoes(game).length).toBe(1)
    expect(echoes(game)[0].r).toBeLessThan(2.4)
    const first = a.maxHp - a.hp
    const patches = game.fields.length
    Object.assign(a, { x: 0.4, z: 5, vx: 0, vz: 0, burn: 0, invuln: 0 })
    ecs(game).remove([...game.fields])
    const before = a.hp
    let heard = 0
    for (let i = 0; i < 120; i++) {
      step(game, { p1: idle() }, 1 / 60)
      heard += game.events.filter((e) => e.kind === 'impact' && e.hazard === 'echo').length
    }
    expect(patches).toBeGreaterThan(0)
    expect(heard).toBe(1)
    expect(before - a.hp).toBeGreaterThan(0)
    expect(before - a.hp).toBeLessThan(first)
    expect(game.fields.length).toBe(0)
    expect(echoes(game).length).toBe(0)
  })

  test('small hits stay silent, and no other floor echoes', () => {
    const { game } = court('echo')
    blast(game, 20, 1.2)
    run(game, 0.05)
    expect(echoes(game).length).toBe(0)
    const { game: storm } = court('storm')
    blast(storm)
    run(storm, 0.05)
    expect(echoes(storm).length).toBe(0)
  })

  test('an echo spares the team that cast it and strikes the other', () => {
    const struck = (owner: string) => {
      const { game, hero } = court('echo')
      blast(game, 60, 2.4, owner)
      run(game, 0.05)
      Object.assign(hero, { x: 0, z: 5, invuln: 0, burn: 0 })
      ecs(game).remove([...game.fields])
      const hp = hero.hp
      run(game, 0.7)
      return hp - hero.hp
    }
    expect(struck('p1')).toBe(0)
    expect(struck('mob-9')).toBeGreaterThan(0)
  })

  test('Hush swallows the echo, gives it back with the music, and its notes never ring to one', () => {
    const game = bossRun('hush', [me])
    const world = ecs(game)
    const boss = world.gimmick('hush')[0] as Boss<'hush'>
    for (const a of world.monsters) if (a !== boss) a.stun = 1e4
    for (const a of world.team) a.invuln = 1e4
    const loud = (voices: number) => {
      boss.hush.voices = voices
      for (const h of echoes(game)) world.destroy(h)
      world.flush()
      blast(game)
      step(game, {}, 1 / 60)
      return echoes(game)[0]?.power ?? 0
    }
    expect(loud(0)).toBe(0)
    const one = loud(1)
    expect(one).toBeGreaterThan(0)
    expect(loud(3)).toBeCloseTo(one * 3)
    for (let i = 0; i < 1200 && !propsOf(game, boss).length; i++) step(game, {}, 1 / 60)
    const note = propsOf(game, boss)[0]
    const color = RUNE[voiceOf(note.kind as NoteKind)]
    boss.hush.voices = 3
    const rung = boss.hush.rung
    strike(game, { x: note.x, z: note.z, spell: color, kind: 'echo', r: 2, power: 50 })
    step(game, {}, 1 / 60)
    expect(boss.hush.rung).toBe(rung)
    expect(note.hp).toBe(note.maxHp)
  })

  test('an echo leaves a blank fork blank', () => {
    const { game } = court('echo')
    const fork = layout(game).vessels.find((b) => b.blank && !broken(game, b))!
    const strike = { owner: 'p1', spell: 'x', power: 60, dx: 0, dz: 1, charge: 1 } as const
    echo(game, fork, strike, 3)
    expect(echoes(game).length).toBe(1)
    run(game, WEATHER.echo.delay + 0.2)
    expect(echoes(game).length).toBe(0)
    expect(contents(game, fork)).toBeUndefined()
  })

  test('an echo reaches a replica as an echo', () => {
    const { game } = court('echo')
    blast(game)
    run(game, 0.05)
    const encoder = new StateEncoder(),
      decoder = new StateDecoder()
    const message = decoder.decode(encoder.encode({ type: 'state', data: game, first: false, ack: {} }))
    if (message.type !== 'state') throw new Error('Expected a state')
    expect(message.data.hazards.map((h) => h.kind)).toEqual(game.hazards.map((h) => h.kind))
    expect(echoes(message.data).length).toBe(1)
  })

  // A monster thrown east by a player's hit, with another in its way.
  const shove = (climate: Climate, mark: Partial<Hazard> = {}) => {
    const { game, hero } = court(climate)
    const a = foe(game, 0, 5),
      b = foe(game, 4, 5)
    strike(game, { x: -1.6, z: 5, dx: 1, dz: 0, spell: 'b', kind: 'quake', r: 2.4, power: 20, ...mark })
    let bowled = 0
    for (let i = 0; i < 120; i++) {
      step(game, { p1: idle() }, 1 / 60)
      bowled = Math.max(bowled, b.stun)
    }
    return { game, hero, a, b, bowled }
  }

  test('a shoved monster slides down the lane and bowls over the next one', () => {
    const lane = shove('lane'),
      dry = shove('storm')
    expect(lane.a.x + lane.b.x).toBeGreaterThan(dry.a.x + dry.b.x + 2)
    expect(lane.bowled).toBeGreaterThan(0)
    expect(lane.b.hp).toBeLessThan(lane.b.maxHp)
    expect(dry.bowled).toBe(0)
    expect(lane.a.launch).toBeUndefined()
    expect(lane.b.launch).toBeUndefined()
  })

  test('a monster knocked off its feet floats in deep water, helpless until it lands', () => {
    const lift = (climate: Climate) => {
      const { game } = court(climate)
      const a = foe(game, 0, 5)
      strike(game, { x: 0, z: 4.6, dx: 0, dz: 1, spell: 'b', kind: 'quake', r: 2.4, power: 20 })
      let high = 0,
        aloft = 0,
        awake = 0
      for (let i = 0; i < 300; i++) {
        step(game, { p1: idle() }, 1 / 60)
        high = Math.max(high, a.y)
        if (a.y > 0.5) {
          aloft += 1 / 60
          if (a.stun <= 0) awake++
        }
      }
      return { high, aloft, awake, y: a.y }
    }
    const deep = lift('float'),
      dry = lift('storm')
    expect(deep.aloft).toBeGreaterThan(dry.aloft + 0.5)
    expect(deep.high).toBeGreaterThan(1)
    expect(deep.awake).toBe(0)
    expect(deep.y).toBeLessThan(0.1)
  })

  test('fighters, balls, pins and Kingpin keep their feet on the lane', () => {
    const game = bossRun('kingpin', [me])
    expect(climateOf(game)).toBe('lane')
    const world = ecs(game)
    expect(world.props.length).toBeGreaterThan(0)
    for (const a of [world.fighter('p1')!, world.gimmick('kingpin')[0], ...world.props])
      expect(skids(game, a)).toBe(false)
    expect(skids(game, foe(game, 0, 5))).toBe(true)
  })

  test.each(Object.values(CLIMATES))(
    'a %s replica decodes the same ground and predicts the same steps',
    (climate) => {
      const { game } = court(climate)
      const encoder = new StateEncoder(),
        decoder = new StateDecoder()
      const send = () => {
        const message = decoder.decode(encoder.encode({ type: 'state', data: game, first: false, ack: {} }))
        if (message.type !== 'state') throw new Error('Expected a state')
        return message.data
      }
      pour(game, 'x', 'p1', 0, 0, 4)
      pour(game, 'aa', 'mob-3', 1, 0, 4)
      pour(game, 'bb', 'p1', 9)
      send()
      const walk = { ...idle(), mx: 1 }
      for (let i = 0; i < 150; i++) {
        step(game, { p1: walk }, 1 / 60)
        if (i % 3 !== 2) continue
        const copy = send()
        expect(copy.fields.map((f) => [f.id, f.kind])).toEqual(game.fields.map((f) => [f.id, f.kind]))
        if (i !== 8) continue
        const ghost = { ...copy.actors[0] }
        predictMotion(copy, ghost, walk, 0.1, copy.time)
        const ahead = structuredClone({ ...game, tutorial: undefined }) as Game
        for (let j = 0; j < 6; j++) step(ahead, { p1: walk }, 1 / 60)
        expect(ghost.x).toBeCloseTo(ahead.actors[0].x, 1)
      }
    },
  )
})
