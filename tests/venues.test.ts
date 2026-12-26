import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { placeField } from '../src/alchemy.ts'
import { repertoire } from '../src/audio.ts'
import { hurt, impact } from '../src/combat.ts'
import { ground, hasContactMeta, obstacle } from '../src/collision.ts'
import { ecs } from '../src/ecs/world.ts'
import { cardOf } from '../src/floorCards.ts'
import {
  broken,
  idle,
  PVP_TIME,
  RECIPES,
  type Game,
  type Hazard,
  type Input,
  type Player,
  type Role,
  type Spell,
} from '../src/model.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { advance } from '../src/roomClient.ts'
import { createGame, predictMotion, standoff, step } from '../src/sim.ts'
import { DUEL, echo, footing, gale, WEATHER } from '../src/systems/climate.ts'
import { COIN, isCoin, isLoose, LEAN } from '../src/systems/coins.ts'
import { LAMP } from '../src/systems/courts.ts'
import { sendPress, sendWash, spared } from '../src/systems/crown.ts'
import { DRIFT } from '../src/systems/drift.ts'
import { fuel, glowing, snuff } from '../src/systems/lamps.ts'
import { ARRIVAL, respawn, STANDOFF } from '../src/systems/match.ts'
import { STOCK } from '../src/systems/props.ts'
import { ledge, upright } from '../src/systems/upright.ts'
import { PLACES, placeOf, type Place } from '../src/systems/tower.ts'
import { CHOICES, isChoice, stepChoice, Tour, VENUES, venueOf, type Choice } from '../src/systems/venues.ts'
import { layout, tileAt } from '../src/terrain.ts'
import { PART, settled } from '../src/pages.ts'
import { STAGE_SONGS } from '../src/trackMeta.ts'

const fighter = (id: string, crew: number, role: Role = 'warrior', bot = false): Player => ({
  id,
  name: id,
  role,
  skin: 0,
  crew,
  bot,
})
// `a` and `mate` share a color. `foe` is on the other side.
function duel(venue?: Place, seed = 7) {
  const roster = [fighter('a', 0), fighter('foe', 1), fighter('mate', 0)]
  const game = createGame('pvp', roster, seed, 'normal', venue)
  const world = ecs(game)
  world.clearSpells()
  const [a, foe, mate] = ['a', 'foe', 'mate'].map((id) => world.fighter(id)!)
  // Out of each other's way, on open stone in the middle.
  for (const [who, x, z] of [
    [a, 0, 3],
    [foe, 0, 0],
    [mate, 3, 3],
  ] as const)
    Object.assign(who, { x, z, y: 0, vx: 0, vy: 0, vz: 0, dx: 0, dz: -1, invuln: 0 })
  return { game, world, a, foe, mate }
}
const run = (game: Game, seconds: number, inputs: Record<string, Partial<Input>> = {}) => {
  const full = Object.fromEntries(Object.entries(inputs).map(([id, i]) => [id, { ...idle(), ...i }]))
  for (let i = 0; i < Math.round(seconds * 60); i++) step(game, full, 1 / 60)
}
const pour = (game: Game, spell: Spell, owner: string, x = 0, z = 0, r = 2) =>
  placeField(game, { id: ++game.seq, x, z, r, color: RECIPES[spell].color, owner, spell, time: game.time })
const blow = (owner: string, spell: Spell, more = {}) => ({
  owner,
  spell,
  power: 20,
  heavy: false,
  charge: 0.3,
  dx: 0,
  dz: -1,
  ...more,
})

describe('the tour', () => {
  test('goes round every stage before it sees one again, and never stays put', () => {
    for (let s = 1; s <= 200; s++) {
      const seed = Math.imul(s, 0x9e3779b1) >>> 0
      const rounds = Array.from({ length: VENUES.length * 3 }, (_, i) => venueOf(seed, i))
      for (let lap = 0; lap < 3; lap++)
        assert.equal(
          new Set(rounds.slice(lap * VENUES.length, (lap + 1) * VENUES.length)).size,
          VENUES.length,
        )
      rounds.forEach((place, i) => i && assert.notEqual(place, rounds[i - 1]))
    }
  })

  test('a pick stays until it is changed, and the shuffle never opens on what was just picked', () => {
    for (let seed = 1; seed < 300; seed++) {
      const tour = new Tour(seed)
      tour.choose('Bindery')
      tour.move()
      assert.equal(tour.stage, 'Bindery')
      tour.choose('shuffle')
      assert.notEqual(tour.stage, 'Bindery')
      tour.choose('court')
      assert.equal(tour.stage, undefined)
    }
  })

  test('looking through the picker uses nothing up, and nobody is sent straight back to where they were', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const tour = new Tour(seed)
      const fought: Place[] = []
      for (let round = 0; round < VENUES.length; round++) {
        // Once round the whole list before every round, the only way the lineup offers.
        do tour.choose(stepChoice(tour.pick, 1))
        while (tour.pick !== 'shuffle')
        fought.push(tour.stage!)
        tour.move()
      }
      assert.equal(new Set(fought).size, VENUES.length)
    }
    for (const place of VENUES)
      for (let seed = 1; seed <= 100; seed++) {
        const tour = new Tour(seed)
        while (tour.pick !== place) tour.choose(stepChoice(tour.pick, 1))
        tour.move()
        do tour.choose(stepChoice(tour.pick, 1))
        while ((tour.pick as Choice) !== 'shuffle')
        assert.notEqual(tour.stage, place)
      }
  })

  test('the picker walks through every choice both ways, and nothing else counts as one', () => {
    let pick = CHOICES[0]
    for (let i = 0; i < CHOICES.length; i++) pick = stepChoice(pick, 1)
    assert.equal(pick, 'shuffle')
    assert.equal(stepChoice('shuffle', -1), CHOICES.at(-1))
    for (const junk of ['Final Proof', 'constructor', '__proto__', '', null, undefined, 7, {}, ['Bindery']])
      assert.equal(isChoice(junk), false)
  })

  test('every stage tells rivals its rule in a line, and brings its own songs', () => {
    for (const venue of VENUES) {
      const { rule } = cardOf(venue)!
      assert.ok(rule.length > 0 && rule.length <= 44, venue + ': ' + rule)
      assert.equal(repertoire(duel(venue).game), STAGE_SONGS[venue])
    }
  })
})

describe('a round on a stage', () => {
  test('opens on clear stone, facing the middle, with only its share of props standing', () => {
    for (const venue of VENUES)
      for (const players of [2, 3, 4])
        for (let seed = 1; seed <= 12; seed++) {
          const roster = Array.from({ length: players }, (_, i) => fighter('p' + i, i))
          const game = createGame('pvp', roster, seed * 7919, 'normal', venue)
          // The page on its edge has seats of its own. See below.
          if (upright(game)) continue
          const { structMeta, vessels } = layout(game)
          const at = `${venue}, ${players} players, seed ${seed}`
          assert.equal(placeOf(game), venue)
          for (const a of game.actors) {
            assert.ok(tileAt(game, a), at + ': on stone')
            assert.ok(a.dx * a.x + a.dz * a.z < 0, at + ': facing in')
            for (const m of structMeta)
              assert.ok(broken(game, m.block) || !hasContactMeta(a, 0.53, m), at + ': clear')
          }
          const standing = vessels.filter((b) => !broken(game, b))
          assert.ok(standing.length <= STOCK, at + ': props')
          // They don't all swap for others at the first refill.
          for (const a of game.actors) a.invuln = 99
          run(game, 4.1)
          for (const b of standing) assert.ok(!broken(game, b), at + ': still there')
        }
  }, 30000)

  test('is called a little later than on the plain court, and never out of its own time', () => {
    for (const [venue, wait] of [
      ['Spillway', ARRIVAL],
      [undefined, STANDOFF],
    ] as const) {
      const game = standoff(createGame('pvp', [fighter('a', 0), fighter('b', 1)], 3, 'normal', venue))
      run(game, wait - 0.05)
      assert.equal(game.phase, 'intro')
      run(game, 0.1)
      assert.equal(game.phase, 'playing')
      assert.ok(game.timer > PVP_TIME - 0.1)
    }
  })

  test('ends between bots on every stage, and a client that only hears about it sees the same court', () => {
    for (const venue of VENUES) {
      const roster = (['mage', 'ranger', 'warrior'] as const).map((role, i) =>
        fighter('p' + i, i, role, true),
      )
      const game = standoff(createGame('pvp', roster, 41, 'hard', venue))
      const encoder = createStateEncoder(),
        decoder = createStateDecoder()
      const known: Game['damage'] = {}
      let seen: Game | undefined,
        ink = -1
      const tell = () => {
        const damage: Game['damage'] = {}
        for (const k in game.damage) if (game.damage[k] !== known[k]) damage[k] = known[k] = game.damage[k]
        const paint = game.paint.filter((p) => p.id > ink)
        ink = paint.at(-1)?.id ?? ink
        const msg = decoder.decode(
          encoder.encode({ type: 'state', first: !seen, ack: {}, data: { ...game, damage, paint } }),
        )
        assert.equal(msg.type, 'state')
        if (msg.type === 'state') seen = seen ? advance(seen, msg.data) : msg.data
      }
      for (let i = 0; game.phase !== 'over'; i++) {
        step(game, {}, 1 / 60)
        if (i % 3 === 0) tell()
      }
      tell()
      assert.ok(game.winner, venue)
      assert.equal(seen!.venue, venue)
      assert.deepEqual(seen!.damage, game.damage, venue)
      assert.equal(layout(seen!), layout(game), 'the very same court')
      const late = decodeMessage(encodeState({ type: 'state', first: true, ack: {}, data: { ...game } }))
      assert.ok(late.type === 'state' && late.data.venue === venue)
    }
  }, 30000)

  test('runs the same from a copy, tick for tick, on every stage', () => {
    for (const venue of VENUES) {
      const roster = (['mage', 'ranger', 'warrior', 'mage'] as const).map((role, i) =>
        fighter('p' + i, i, role, true),
      )
      const game = createGame('pvp', roster, 23, 'normal', venue)
      const copy = structuredClone(game)
      // Long enough for a plate and a wave to burst some props.
      for (let i = 0; i < 1100 && game.phase !== 'over'; i++) {
        step(game, {}, 1 / 60)
        step(copy, {}, 1 / 60)
        if (i % 20 === 0) assert.deepEqual(JSON.stringify(copy), JSON.stringify(game), `${venue}, tick ${i}`)
      }
    }
  }, 30000)

  test('a stage this build has never heard of is refused, not drawn as another', () => {
    const { game } = duel('Bindery')
    const bytes = encodeState({ type: 'state', first: true, ack: {}, data: { ...game } })
    // Its byte comes right after the seed the run started from, which here is the layout's too.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const reads = (i: number, little: boolean) => view.getUint32(i, little) === game.runSeed >>> 0
    const at = [...bytes.keys()]
      .slice(4, -5)
      .find((i) => [true, false].some((little) => reads(i - 4, little) && reads(i, little)))!
    assert.equal(bytes[at + 4], PLACES.indexOf('Bindery') + 1)
    bytes[at + 4] = 200
    assert.throws(() => decodeMessage(bytes), /Unknown stage/)
  })
})

describe('what a stage does between rivals', () => {
  test('an echo finds the rival and spares its own side', () => {
    const { game, a, foe, mate } = duel('Choir Loft')
    echo(game, { x: 0, z: 0 }, blow('a', 'bb', { power: 60 }), 3)
    assert.equal(game.hazards.length, 1)
    for (const who of [a, foe, mate]) Object.assign(who, { x: 0, z: 0 })
    a.x = 0.6
    mate.x = -0.6
    const before = [a.hp, mate.hp]
    run(game, WEATHER.echo.delay + 0.05)
    assert.ok(foe.hp < foe.maxHp)
    assert.deepEqual([a.hp, mate.hp], before)
  })

  test('vines drag at a rival and let their gardener and mates through', () => {
    const { game, a, foe, mate } = duel('Glasshouse')
    pour(game, 'a', 'a')
    for (const who of [a, foe, mate]) Object.assign(who, { x: 0, z: 0 })
    assert.equal(footing(game, a).pace, 1)
    assert.equal(footing(game, mate).pace, 1)
    assert.equal(footing(game, foe).pace, WEATHER.overgrowth.drag)
    // The ground changes hands with whoever plants it last.
    pour(game, 'a', 'foe')
    assert.equal(footing(game, a).pace, WEATHER.overgrowth.drag)
    assert.equal(footing(game, foe).pace, 1)
  })

  test('a shove across wax carries a rival far, a dash ends it, and whoever they meet goes over', () => {
    const shoved = (venue?: Place, input: Partial<Input> = {}) => {
      const { game, foe, mate } = duel(venue)
      Object.assign(mate, { x: 9, z: 9 })
      impact(game, foe, blow('a', 'x', { power: 5 }), 1, foe)
      let far = 0
      for (let i = 0; i < 75; i++) {
        step(game, { foe: { ...idle(), ...input } }, 1 / 60)
        far = Math.max(far, -foe.z)
      }
      return far
    }
    const waxed = shoved('Skittle Alley')
    assert.ok(waxed > 2.5 * shoved(), 'slid ' + waxed)
    // They keep some of their feet, so fighting it is worth something.
    assert.ok(shoved('Skittle Alley', { mz: 1 }) < 0.75 * waxed)

    const { game, a, foe, mate } = duel('Skittle Alley')
    Object.assign(foe, { x: 0, z: 0 })
    foe.launch = { owner: 'a', spell: 'x', until: game.time + DUEL.lane.seconds }
    foe.vz = -12
    // The thrower is only bumped. Somebody else is hurt.
    Object.assign(mate, { x: 0, z: -1.6 })
    Object.assign(a, { x: 6, z: 6 })
    run(game, 0.15)
    assert.ok(mate.stun > 0 && mate.hp < mate.maxHp)
    const dash = duel('Skittle Alley')
    dash.foe.launch = { owner: 'a', spell: 'x', until: dash.game.time + 1 }
    dash.foe.vz = -10
    run(dash.game, 1 / 60, { foe: { dash: true, mx: 1 } })
    assert.equal(dash.foe.launch, undefined)
  })

  test('under water a heavy blow floats a fighter, who can swim and dash back down', () => {
    const flight = (venue: Place, heavy: boolean, input: Partial<Input> = {}) => {
      const { game, foe } = duel(venue)
      impact(
        game,
        { x: 0, z: 0.5 },
        blow('a', 'bb', { heavy, charge: 1, hazard: heavy ? 'quake' : undefined }),
        2,
      )
      let top = 0,
        air = 0
      for (let i = 0; i < 180; i++) {
        // A dash is one press, once the blow's own stun has passed.
        step(game, { foe: { ...idle(), ...input, dash: !!input.dash && i === 40 } }, 1 / 60)
        top = Math.max(top, foe.y)
        air += Number(foe.y > ground(game, foe) + 0.05)
      }
      return { top, air: air / 60 }
    }
    const wet = flight('Drowned Quarter', true),
      dry = flight('Floodgate', true)
    assert.ok(wet.air > 1.4 * dry.air, `${wet.air} against ${dry.air}`)
    assert.ok(wet.top < 3, 'over the court, not over the map: ' + wet.top)
    assert.ok(flight('Drowned Quarter', false).air < 0.5, 'a light one leaves them on their feet')
    assert.ok(flight('Drowned Quarter', true, { dash: true, mx: 1 }).air < wet.air)
  })

  test('the wind comes round during a round, the same for everyone', () => {
    const { game } = duel('High Court')
    const bearings = new Set<string>()
    for (let t = 0; t < PVP_TIME; t += 5) {
      const { x, z } = gale({ ...game, time: t } as Game)
      bearings.add(x.toFixed(3) + ',' + z.toFixed(3))
    }
    assert.ok(bearings.size > 3)
  })

  test('patches keep in the Color Kitchen, but only the ones that wait for a second color', () => {
    const lasts = (spell: Spell, venue?: Place) => {
      const { game } = duel(venue)
      pour(game, spell, 'a')
      return game.fields[0].duration
    }
    for (const spell of ['x', 'b', 'a'] as const)
      assert.ok(lasts(spell, 'Color Kitchen') > 1.5 * lasts(spell), spell)
    for (const spell of ['xy', 'xa'] as const)
      assert.equal(lasts(spell, 'Color Kitchen'), lasts(spell), spell)
  })

  test('light hurts in the Lamp House, and the last lamp burns until somebody puts it out', () => {
    const { game, foe } = duel('Lamp House')
    const { lamps } = layout(game)
    assert.equal(glowing(game), LAMP.count, 'rivals walk into a lit room')
    const hit = (lit: boolean) => {
      for (const b of lamps) game.damage[b.id] = lit ? LAMP.full : 0
      Object.assign(foe, { x: lamps[0].x + 2, z: lamps[0].z, hp: foe.maxHp, invuln: 0 })
      hurt(game, 'a', foe, 20, 'ink', 0, 0)
      return foe.maxHp - foe.hp
    }
    assert.equal(hit(false), 20)
    assert.equal(hit(true), 20 * WEATHER.dark.lit)
    // Teammates and the plain court keep their own rules.
    const plain = duel()
    hurt(plain.game, 'a', plain.foe, 20, 'ink', 0, 0)
    assert.equal(plain.foe.maxHp - plain.foe.hp, 20)

    for (const a of game.actors) a.invuln = 999
    run(game, 60)
    assert.equal(glowing(game), 1)
    snuff(
      game,
      lamps.find((b) => fuel(game, b))!,
      'a',
    )
    run(game, 10)
    assert.equal(glowing(game), 0)
  })
})

describe('the Counting House', () => {
  test('everyone starts short, a hit knocks coins loose, and whoever lost them is last to pick them up', () => {
    const roster = [fighter('a', 0), fighter('foe', 1)]
    const fresh = createGame('pvp', roster, 5, 'normal', 'Counting House')
    assert.deepEqual(
      fresh.actors.map((p) => p.mana),
      [LEAN.start, LEAN.start],
    )
    assert.equal(fresh.hazards.filter(isCoin).length, COIN.ante, 'something to race for')

    const { game, a, foe, mate } = duel('Counting House')
    for (const p of [a, foe, mate]) p.mana = 0
    Object.assign(a, { x: 9, z: 9 })
    Object.assign(mate, { x: -9, z: 9 })
    hurt(game, 'a', foe, 50, 'ink', 0, 0)
    const coins = game.hazards.filter(isCoin)
    assert.equal(coins.length, Math.floor(50 / COIN.duel))
    run(game, COIN.flight + 0.3)
    // They lie at the feet of the one who lost them, and stay there.
    foe.x = coins[0].x
    foe.z = coins[0].z
    const purse = foe.mana
    run(game, 0.2)
    assert.ok(isLoose(coins[0]) && foe.mana - purse < COIN.mana)
    a.x = coins[0].x + 1.2
    a.z = coins[0].z
    a.mana = 0
    run(game, 0.1)
    assert.ok(a.mana >= COIN.mana, 'the rival takes it from under them')
    hurt(game, 'mate', a, 60, 'ink', 0, 0)
    assert.equal(
      game.hazards.filter((h) => isCoin(h) && h.owner === 'a').length,
      0,
      'friendly fire pays nothing',
    )
  })

  test('getting knocked out is no way to fill a purse', () => {
    const { game, foe } = duel('Counting House')
    foe.mana = 3
    respawn(game, foe)
    assert.equal(foe.mana, LEAN.start)
    const plain = duel()
    respawn(plain.game, plain.foe)
    assert.equal(plain.foe.mana, 100)
  })
})

describe('what the stage does belongs to somebody', () => {
  // The floor of the Bindery, once it has come apart.
  function parted() {
    const d = duel('Bindery')
    for (const a of d.game.actors) a.invuln = 999
    for (let t = 0; t < 12 && !(d.game.shift?.to === PART && !settled(d.game.shift)); t += 1 / 60)
      step(d.game, {}, 1 / 60)
    assert.equal(d.game.shift?.to, PART, 'the pages part without a pack to fight')
    for (const a of d.game.actors) a.invuln = 0
    return d
  }
  function fall(hp: number, by?: string, ago = 1) {
    const { game, a, foe } = parted()
    Object.assign(foe, { hp, y: -8, lastHit: by ?? '', lastHitAt: by ? game.time - ago : -10 })
    game.events = []
    step(game, {}, 1 / 60)
    return { game, a, foe }
  }
  test('a rival who falls for it loses a share, and the one who knocked them in gets the credit', () => {
    const hurtBy = fall(100, 'a')
    assert.ok(Math.abs(hurtBy.foe.hp - (100 - DRIFT.duel * hurtBy.foe.maxHp)) < 1e-6)
    assert.ok(tileAt(hurtBy.game, hurtBy.foe), 'back on a page')
    const felled = fall(5, 'a')
    assert.equal(felled.foe.deaths, 1)
    assert.equal(felled.a.kills, 1)
    assert.ok(felled.game.events.some((e) => e.kind === 'death' && e.owner === 'a'))
  })
  test('nobody can hide from a knockout by walking off, and old grudges run out', () => {
    for (const { foe, a } of [fall(5), fall(5, 'a', 6), fall(5, 'foe')]) {
      assert.equal(foe.deaths, 0)
      assert.equal(foe.hp, 1)
      assert.equal(a.kills, 0)
    }
  })
  test('the plate comes down on both sides alike, and does not wipe out who set a rival up', () => {
    const { game, a, foe } = duel('Crown Press')
    let sent = false
    for (let t = 0; t < 10 && !sent; t += 1 / 60) {
      step(game, {}, 1 / 60)
      sent = game.hazards.some((h) => h.kind === 'press')
    }
    assert.ok(sent, 'it comes without a pack')
    ecs(game).clearSpells()
    sendPress(game)
    const plate = game.hazards.find((h) => h.kind === 'press')!
    const spots = layout(game).floors.filter((b) => !spared(plate, b, 1) && Math.hypot(b.x, b.z) < 9)
    for (const [i, who] of [a, foe].entries())
      Object.assign(who, { x: spots[i * 5].x, z: spots[i * 5].z, hp: who.maxHp, invuln: 0 })
    foe.lastHit = 'a'
    foe.lastHitAt = game.time
    run(game, plate.duration + 0.05)
    assert.equal(a.maxHp - a.hp, foe.maxHp - foe.hp)
    assert.ok(foe.hp < foe.maxHp)
    assert.equal(foe.lastHit, 'a')
  })
  test('a prop the plate sets off spills at once, not in whichever match comes next', () => {
    const { game, a, foe, mate } = duel('Crown Press')
    sendPress(game)
    const plate = game.hazards.find((h) => h.kind === 'press')!
    const prop = layout(game).vessels.find((b) => !spared(plate, b, 0.5))!
    game.damage[prop.id] = 0
    for (const who of [a, foe, mate]) Object.assign(who, { x: 0, z: 0, invuln: 99 })
    plate.life = 1 / 120
    step(game, {}, 1 / 60)
    assert.ok(broken(game, prop))
    assert.ok(game.fields.some((f) => Math.hypot(f.x - prop.x, f.z - prop.z) < 0.1))
  })
  test('there is somewhere to hide from the sea for as long as it comes', () => {
    const { game } = duel('High Water')
    const houses = layout(game).covers.filter((b) => !b.holds)
    for (const b of houses) game.damage[b.id] = b.hp
    for (const a of game.actors) a.invuln = 999
    run(game, 16)
    assert.ok(houses.filter((b) => !broken(game, b)).length >= 3)
  })
  test('a wave leaves somebody who has only just come back alone', () => {
    const { game, a, foe } = duel('High Water')
    // Nowhere to hide.
    for (const b of layout(game).covers) game.damage[b.id] = b.hp
    a.invuln = 99
    sendWash(game)
    run(game, game.hazards[0].duration)
    assert.equal(a.hp, a.maxHp)
    assert.ok(a.invuln > 0)
    assert.ok(foe.hp < foe.maxHp)
  })
})

describe('a page stood on its edge', () => {
  test('everyone starts on a ledge and stays there, teammates on the same side', () => {
    for (const crews of [
      [0, 1],
      [0, 1, 2],
      [0, 1, 2, 3],
      [0, 1, 0, 1],
      [1, 1, 2, 2],
    ])
      for (let seed = 1; seed <= 20; seed++) {
        const roster = crews.map((crew, i) => fighter('p' + i, crew))
        const game = createGame('pvp', roster, seed * 7919, 'normal', 'Loose Leaf')
        for (let i = 0; i < 180; i++) {
          step(game, {}, 1 / 60)
          assert.ok(!game.events.some((e) => e.kind === 'tumble'), 'nobody falls off unprompted')
        }
        for (const a of game.actors) {
          assert.equal(a.hp, a.maxHp)
          assert.ok(ledge(game, a), 'standing')
        }
        if (crews.length === 4 && new Set(crews).size === 2)
          for (const crew of crews)
            assert.equal(
              new Set(game.actors.filter((a) => a.crew === crew).map((a) => Math.sign(a.x))).size,
              1,
            )
      }
  })

  test('landing on somebody never pushes them through the ledge they stand on', () => {
    for (const lean of [-0.2, 0, 0.2]) {
      const { game, a, foe, mate } = duel('Loose Leaf')
      Object.assign(mate, { x: 7, z: 7.82 })
      Object.assign(foe, { x: -6.6, z: 7.82 })
      Object.assign(a, { x: -6.6 + lean, z: 4, vz: 12 })
      run(game, 1)
      assert.ok(ledge(game, foe) && ledge(game, a), 'both on their feet')
      assert.equal(foe.hp, foe.maxHp)
    }
  })

  test('a rival knocked off the page is worth a knockout, and comes back far from the others', () => {
    const { game, a, foe, mate } = duel('Loose Leaf')
    Object.assign(a, { x: -6.6, z: 7.82 })
    Object.assign(mate, { x: -4, z: 7.82 })
    Object.assign(foe, { x: 0, z: 20, hp: 10, lastHit: 'a', lastHitAt: game.time })
    step(game, {}, 1 / 60)
    assert.equal(foe.hp, 0)
    assert.equal(a.kills, 1)
    respawn(game, foe)
    assert.ok(foe.x >= 3 && foe.z < 0, 'over the far side: ' + foe.x)
  })

  test('nobody is sent back in over the hole at the bottom', () => {
    const { game, a, foe, mate } = duel('Loose Leaf')
    for (const b of layout(game).covers) if (b.d < 1.2) game.damage[b.id] = b.hp
    for (const [x, z] of [
      [-7.4, 7.82],
      [7.4, 7.82],
    ])
      for (const lost of ['hit', 'fell']) {
        Object.assign(a, { x, z, vx: 0, vz: 0, invuln: 0 })
        Object.assign(mate, { x: -x, z, vx: 0, vz: 0, invuln: 0 })
        if (lost === 'hit') respawn(game, foe)
        else {
          Object.assign(foe, { x: 0, z: 20, hp: foe.maxHp, lastHitAt: -10 })
          step(game, {}, 1 / 60)
        }
        const { hp } = foe
        run(game, 2)
        assert.ok(ledge(game, foe), lost)
        assert.equal(foe.hp, hp, lost)
      }
  })

  test('a blow called down on a ledge finds whoever stands on it', () => {
    const near: number[] = []
    for (const z of [8.2, 8.36, 8.6]) {
      const { game, a, foe, mate } = duel('Loose Leaf')
      Object.assign(foe, { x: 6.6, z: 7.82 })
      Object.assign(a, { x: -6.6, z: 7.82 })
      Object.assign(mate, { x: -9, z: 7.82 })
      impact(game, { x: 6.6, z }, blow('a', 'yy', { hazard: 'bolt', power: 40 }), 2.6)
      near.push(foe.maxHp - foe.hp)
    }
    assert.ok(Math.min(...near) > 0.7 * near[0], near.join())
  })

  test('a ledge shelters whoever is under it from a sweep, and an open page does not', () => {
    for (const torn of [false, true]) {
      const { game, a, foe, mate } = duel('Loose Leaf')
      const shelf = layout(game).covers[2]
      if (torn) game.damage[shelf.id] = shelf.hp
      Object.assign(mate, { x: 12, z: 0 })
      Object.assign(a, { x: shelf.x, z: shelf.z - 1, dx: 0, dz: 1 })
      Object.assign(foe, { x: shelf.x, z: shelf.z + 1.1 })
      impact(game, a, blow('a', 'ink', { dz: 1 }), 3.4, undefined, undefined, true)
      assert.equal(foe.hp < foe.maxHp, torn)
    }
  })
})

describe('CPU rivals know where they are', () => {
  // A bot of this difficulty with a dash it can't use, and a rival out of its reach.
  function watch(venue: Place, difficulty: Game['difficulty'], role: Role = 'mage') {
    const roster = [fighter('a', 0), fighter('bot', 1, role, true), fighter('mate', 1)]
    const game = createGame('pvp', roster, 7, difficulty, venue)
    const world = ecs(game)
    world.clearSpells()
    const [a, bot, mate] = ['a', 'bot', 'mate'].map((id) => world.fighter(id)!)
    for (const [who, x, z] of [
      [a, 0, 8],
      [bot, 0, 0],
      [mate, 9, -9],
    ] as const)
      Object.assign(who, { x, z, y: 0, vx: 0, vz: 0, invuln: 0 })
    bot.dashCd = 99
    bot.cooldown = 99
    return { game, a, bot, mate }
  }
  const mark = (game: Game, kind: Hazard['kind'], owner: string, more: Partial<Hazard>) =>
    ecs(game).spawnMark({
      x: 0,
      z: 0,
      id: ++game.seq,
      owner,
      kind,
      spell: 'ink',
      color: '#fff',
      r: 1.6,
      life: 0.7,
      duration: 0.7,
      dx: 0,
      dz: 1,
      power: 40,
      heavy: false,
      charge: 0.4,
      ...more,
    })

  test('they step out from under a falling rack and out of a cask, but not for a mate, and not on Easy', () => {
    for (const [difficulty, owner, moves] of [
      ['normal', 'a', true],
      ['easy', 'a', false],
      ['normal', 'mate', false],
    ] as const) {
      const { game, bot } = watch('Type Foundry', difficulty)
      bot.root = 0
      mark(game, 'quake', owner, {})
      const still = watch('Type Foundry', difficulty)
      run(game, 0.6)
      run(still.game, 0.6)
      const apart = Math.hypot(bot.x - still.bot.x, bot.z - still.bot.z)
      assert.equal(apart > 0.5, moves, `${difficulty}, ${owner}: ${apart}`)
    }
    const { game, bot } = watch('Skittle Alley', 'hard')
    mark(game, 'cask', 'a', { z: 5, dz: -1, r: 2.3, life: 2.4, duration: 2.4, spell: 'x' })
    run(game, 0.45)
    assert.ok(Math.abs(bot.x) > 0.8, 'sideways, out of its way: ' + bot.x)
  })

  test('they set off a prop beside a rival with the color that mixes', () => {
    const { game, a, bot } = watch('Floodgate', 'normal', 'ranger')
    const { vessels } = layout(game)
    for (const b of vessels) game.damage[b.id] = b.hp
    // One it has a clear line to.
    const prop = vessels.find((b) => {
      game.damage[b.id] = 0
      const seen = obstacle(game, bot, b) === b && Math.hypot(b.x, b.z) > 5
      game.damage[b.id] = b.hp
      return seen
    })!
    game.damage[prop.id] = 0
    const out = Math.hypot(prop.x, prop.z)
    Object.assign(a, { x: prop.x * (1 + 1.6 / out), z: prop.z * (1 + 1.6 / out) })
    bot.cooldown = 0
    let reaction = false
    for (let i = 0; i < 240 && !reaction; i++) {
      Object.assign(a, { hp: a.maxHp, vx: 0, vz: 0 })
      step(game, {}, 1 / 60)
      reaction = game.events.some((e) => e.kind === 'reaction' && e.owner === 'bot')
    }
    assert.ok(reaction && broken(game, prop))
  })

  test('a warrior jumps the fold to get at a rival', () => {
    const { game, a, bot } = watch('Bindery', 'normal', 'warrior')
    a.invuln = bot.invuln = 999
    run(game, 0.1)
    while (settled(game.shift!)) step(game, {}, 1 / 60)
    // On two pages that have just begun to part.
    Object.assign(a, { x: 6, z: 6 })
    Object.assign(bot, { x: -6, z: 6 })
    let jumped = false
    for (let t = 0; t < 6 && !jumped; t += 1 / 60) {
      step(game, {}, 1 / 60)
      jumped = bot.launch?.owner === 'bot'
    }
    assert.ok(jumped)
  })
})

test('a client predicts its own steps on ice and among vines', () => {
  for (const [venue, spell] of [
    ['Spillway', 'x'],
    ['Glasshouse', 'a'],
  ] as const) {
    const { game, foe } = duel(venue)
    pour(game, spell, 'a', 0, 0, 3)
    foe.vx = 6
    // Any update a client starts from has already met the pool.
    run(game, 0.05, { foe: { mx: 1 } })
    const msg = decodeMessage(encodeState({ type: 'state', first: true, ack: {}, data: { ...game } }))
    assert.ok(msg.type === 'state')
    const copy = { ...msg.data.actors.find((a) => a.id === 'foe')! }
    const input = { ...idle(), mx: 1 }
    predictMotion(msg.data, copy, input, 0.2, msg.data.time)
    run(game, 0.2, { foe: input })
    assert.ok(Math.hypot(copy.x - foe.x, copy.z - foe.z) < 0.03, venue)
  }
})
