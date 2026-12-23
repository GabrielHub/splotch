import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { idle, type Game, type Player } from '../src/model.ts'
import { PART, REST, closed, pageOver, placed, settled, pose, type Pages } from '../src/pages.ts'
import { createStateDecoder, createStateEncoder, decodeMessage, encodeState } from '../src/protocol.ts'
import { createGame, predictMotion, step } from '../src/sim.ts'
import { GUTTER, CAUGHT, HOLD } from '../src/systems/bosses/gutter.ts'
import { DRIFT, send } from '../src/systems/drift.ts'
import { spawnFoe } from '../src/systems/match.ts'
import { bossFall } from '../src/systems/tower.ts'
import { bossWave, bossWaveOf, cull, jump, stageWave } from '../src/lab/sim.ts'
import { layout, tileAtXY } from '../src/terrain.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 2, role: 'mage' }
const run = (game: Game, seconds: number, until?: () => boolean) => {
  for (let t = 0; t < seconds && !until?.(); t += 1 / 60) step(game, {}, 1 / 60)
}
function open(seed = 5, bots = 0) {
  const crew = Array.from({ length: bots }, (_, i) => ({
    id: 'b' + i,
    name: 'B',
    skin: 0,
    role: (['mage', 'ranger', 'warrior'] as const)[i % 3],
    bot: true,
  }))
  const game = createGame('horde', bots ? crew : [me], seed)
  jump(game, stageWave(game, 'Bindery'))
  step(game, {}, 1 / 60)
  step(game, {}, game.timer + 0.05)
  return game
}
function alone(seed = 5) {
  const game = open(seed)
  const world = ecs(game)
  world.remove([...world.monsters])
  world.flush()
  game.remaining = 1
  game.nextSpawn = 1e9
  return game
}

test('no two pages ever share ground, and every move closes', () => {
  const pages: Pages = { x: 1, z: -1, off: Array(8).fill(0), speed: Array(8).fill(0), whole: true }
  const game = alone()
  let moves = 0
  let was = game.shift!.to
  run(game, 60, () => {
    if (game.shift!.to !== was) moves++
    was = game.shift!.to
    pose(pages, game.shift!)
    // Every pair stays apart along one axis.
    for (let a = 0; a < 4; a++)
      for (let b = a + 1; b < 4; b++) {
        const dx = pages.off[2 * b] - pages.off[2 * a],
          dz = pages.off[2 * b + 1] - pages.off[2 * a + 1]
        const east = (b & 1) - (a & 1),
          south = (b >> 1) - (a >> 1)
        const apart = (east && dx * east >= -1e-9) || (south && dz * south >= -1e-9)
        assert.ok(apart, JSON.stringify(game.shift))
      }
    return false
  })
  assert.ok(moves > 12)
})

test('a fighter, a pool and a warning ride on their page', () => {
  const game = alone()
  const world = ecs(game)
  const p = world.fighter('p')!
  const { pages } = layout(game)
  Object.assign(p, { x: pages!.x + 5, z: pages!.z + 5, vx: 0, vz: 0 })
  p.invuln = 1e4
  const lie = {
    owner: 'p',
    spell: 'x' as const,
    color: '#fff',
    r: 1,
    life: 60,
    duration: 60,
    time: game.time,
  }
  world.spawnField({ ...lie, id: ++game.seq, kind: 'water', x: p.x, z: p.z })
  // One across the fold is torn in two.
  world.spawnField({ ...lie, id: ++game.seq, kind: 'water', x: pages!.x + 0.2, z: pages!.z + 7 })
  world.spawnMark({
    ...lie,
    id: ++game.seq,
    kind: 'quake',
    x: p.x,
    z: p.z,
    dx: 0,
    dz: 1,
    power: 0,
    heavy: false,
    charge: 0,
  })
  const home = { x: p.x, z: p.z }
  let far = 0
  run(game, 14, () => {
    far = Math.max(far, Math.hypot(p.x - home.x, p.z - home.z))
    const at = closed(layout(game).pages!, p)
    assert.ok(Math.hypot(at.x - home.x, at.z - home.z) < 0.05, JSON.stringify([at, home, game.shift]))
    const f = game.fields[0]
    assert.ok(Math.hypot(f.x - p.x, f.z - p.z) < 0.05)
    return far > 3.5
  })
  assert.ok(far > 3)
  assert.equal(game.fields.length, 3)
  assert.deepEqual(new Set(game.fields.slice(1).map((f) => f.raft!.page)), new Set([2, 3]))
  assert.ok(Math.hypot(game.hazards[0].x - p.x, game.hazards[0].z - p.z) < 0.05)
})

test('a fighter who walks off falls, pays for it and is set back on a page', () => {
  const game = alone()
  const p = ecs(game).fighter('p')!
  send(game, PART)
  run(game, 2.2)
  const { pages } = layout(game)
  Object.assign(p, { x: pages!.x + 3, z: pages!.z + 5, y: 0, vx: 0, vz: 0, invuln: 0 })
  let fell = false
  for (let i = 0; i < 240 && !fell; i++) {
    step(game, { p: { ...idle(), mx: -1 } }, 1 / 60)
    fell = game.events.some((e) => e.kind === 'plunge')
  }
  assert.ok(fell)
  assert.ok(p.hp < p.maxHp && p.hp > p.maxHp * (1 - DRIFT.toll * 2))
  assert.ok(pageOver(layout(game).pages!, p.x, p.z) >= 0 && p.invuln > 1)
})

test('a dodge clears the gap', () => {
  const game = alone()
  const p = ecs(game).fighter('p')!
  send(game, PART)
  run(game, 2.2)
  const { pages } = layout(game)
  Object.assign(p, { x: pages!.x + 1.8, z: pages!.z + 5, y: 0, vx: 0, vz: 0, dashCd: 0 })
  let last = 9
  for (let i = 0; i < 60; i++) {
    step(game, { p: { ...idle(), mx: i < 14 ? -1 : 0, dash: i === 2 } }, 1 / 60)
    last = Math.min(last, p.y)
  }
  assert.ok(last > -0.3, String(last))
  assert.equal(pageOver(layout(game).pages!, p.x, p.z), 2)
})

test('a shove puts a monster over the edge, and it counts for whoever did it', () => {
  const game = alone()
  const p = ecs(game).fighter('p')!
  p.invuln = 1e4
  send(game, PART)
  run(game, 2.2)
  const { pages } = layout(game)
  const foe = spawnFoe(game, 'grunt', { x: pages!.x + 2.2, z: pages!.z + 5 }, 0)
  foe.stun = 9
  hurt(game, 'p', foe, 1, 'x', -1, 0)
  foe.vx = -12
  foe.launch = { owner: 'p', spell: 'x', until: game.time + 1 }
  const kills = p.kills
  run(game, 3, () => foe.hp <= 0)
  assert.ok(foe.hp <= 0)
  assert.equal(p.kills, kills + 1)
})

test('walkers stop at an edge and jump it when they can', () => {
  const game = alone()
  const p = ecs(game).fighter('p')!
  p.invuln = 1e4
  send(game, PART)
  run(game, 2.2)
  const { pages } = layout(game)
  Object.assign(p, { x: pages!.x + 4, z: pages!.z + 5 })
  const foe = spawnFoe(game, 'grunt', { x: pages!.x - 5, z: pages!.z + 5 }, 0)
  let hopped = false
  run(game, 6, () => {
    hopped ||= foe.y > 0.5
    return pageOver(layout(game).pages!, foe.x, foe.z) === 3 && foe.y <= 0
  })
  assert.ok(hopped && foe.hp > 0)
  assert.equal(pageOver(layout(game).pages!, foe.x, foe.z), 3)
})

test('the floor closes when the wave is over and is whole for the lift', () => {
  const game = alone()
  run(game, 12, () => !settled(game.shift!))
  game.remaining = 0
  // The rest between two waves, after which it may loosen again.
  run(game, 3.4)
  assert.equal(game.phase, 'break')
  assert.ok(settled(game.shift!))
  assert.equal(game.shift!.to, REST)
  assert.ok(tileAtXY(game, layout(game), 0, 0))
})

test('a room and its replica agree on where the floor is, and it costs little', () => {
  const game = open(9, 3)
  const encoder = createStateEncoder(),
    decoder = createStateDecoder()
  let bytes = 0,
    frames = 0,
    apart = 0
  for (let i = 0; i < 20 * 40; i++) {
    game.events = []
    game.paint = []
    step(game, {}, 0.05)
    const wire = encoder.encode({ type: 'state', data: game, first: i === 0, ack: {} })
    const msg = decoder.decode(wire)
    assert.ok(msg.type === 'state')
    const seen = msg.data
    if (i) {
      bytes += wire.length
      frames++
    }
    assert.ok(Math.abs(seen.shift!.t - game.shift!.t) < 0.004)
    assert.equal(seen.shift!.to, game.shift!.to)
    for (const [k, f] of game.fields.entries()) {
      assert.ok(Math.hypot(seen.fields[k].x - f.x, seen.fields[k].z - f.z) < 0.03)
      assert.equal(seen.fields[k].raft?.page, f.raft?.page)
    }
    for (const [k, h] of game.hazards.entries())
      assert.ok(Math.hypot(seen.hazards[k].x - h.x, seen.hazards[k].z - h.z) < 0.03)
    if (!settled(game.shift!)) apart++
    for (const a of game.actors) if (a.kind === 'player') a.hp = a.maxHp
  }
  assert.ok(apart > 200)
  console.log('bytes a frame', bytes / frames)
})

test('a fighter predicted on a page goes where the room takes them', () => {
  const game = alone()
  const p = ecs(game).fighter('p')!
  p.invuln = 1e4
  const pages = layout(game).pages!
  Object.assign(p, { x: pages.x + 5, z: pages.z + 5 })
  run(game, 60, () => game.shift!.to > PART && game.shift!.t > 0.8)
  const view = decodeMessage(encodeState({ type: 'state', data: game, first: true, ack: {} }))
  assert.ok(view.type === 'state')
  const own = { ...view.data.actors[0] }
  const input = { ...idle(), mz: 1 }
  predictMotion(view.data, own, input, 0.2, view.data.time)
  step(game, { p: input }, 0.2)
  assert.ok(Math.hypot(own.x - p.x, own.z - p.z) < 0.08, JSON.stringify([own.x, p.x, own.z, p.z]))
  assert.ok(Math.abs(view.data.shift!.t - game.shift!.t) < 0.01)
})

test('cover stands clear of both folds', () => {
  for (let seed = 1; seed < 40; seed++) {
    const map = layout(open(seed))
    assert.ok(map.pages && !map.walls.length)
    for (const s of map.structures)
      assert.ok(Math.min(Math.abs(s.x - map.pages.x), Math.abs(s.z - map.pages.z)) > 1.9)
  }
})

test('the Gutter is hard to hurt until the pages shut on it', () => {
  const game = open(3)
  const world = ecs(game)
  game.wave = bossWaveOf(game.wave)
  world.remove([...world.monsters])
  world.flush()
  const boss = spawnFoe(game, 'gutter', { x: 0, z: 0 }, 0)
  send(game, PART)
  world.fighter('p')!.invuln = 1e4
  run(game, 2)
  assert.equal(boss.gutter!.state, HOLD)
  assert.ok(!settled(game.shift!))
  const hit = () => {
    const was = boss.hp
    hurt(game, 'p', boss, 40, 'y', 0, 1)
    return was - boss.hp
  }
  const thick = hit()
  for (let i = 0; i < 60 && boss.gutter!.hands; i++) hit()
  assert.equal(boss.gutter!.state, CAUGHT)
  run(game, 1)
  assert.ok(settled(game.shift!) && boss.exposed! > 3)
  assert.ok(hit() > thick * 2.5)
  run(game, 12, () => boss.y < -5)
  assert.ok(boss.y < -5)
  assert.ok(boss.hp < boss.maxHp * (1 - GUTTER.toll))
})

test('the Gutter opens the floor as it comes up, with nobody over the fold', () => {
  const game = createGame('horde', [me], 9)
  jump(game, bossWave(game, 'gutter'))
  step(game, {}, 1 / 60)
  assert.equal(game.phase, 'intro')
  step(game, {}, game.timer - 0.02)
  assert.equal(game.phase, 'intro')
  assert.equal(game.shift!.to, PART)
  assert.ok(!settled(game.shift!))
  const p = ecs(game).fighter('p')!
  assert.ok(pageOver(layout(game).pages!, p.x, p.z) >= 0)
  run(game, 0.5)
  assert.equal(game.phase, 'playing')
  assert.ok(p.y > -0.1 && ecs(game).keepers[0].gutter!.state === HOLD)
})

// Pages that change their mind halfway would leave whoever rides them behind.
test('tearing off the last hand, or felling it, never makes a page jump', () => {
  for (const fell of [false, true])
    for (let wait = 1; wait < 6; wait += 0.37) {
      const game = createGame('horde', [me], 9)
      jump(game, bossWave(game, 'gutter'))
      step(game, {}, 1 / 60)
      run(game, 6, () => game.phase === 'playing')
      const world = ecs(game)
      const boss = world.keepers[0]
      world.fighter('p')!.invuln = 1e4
      run(game, wait)
      const { pages } = layout(game)
      let was = [...pages!.off]
      const smooth = () => {
        const { off } = layout(game).pages!
        for (let i = 0; i < 8; i++)
          assert.ok(Math.abs(off[i] - was[i]) < 0.6, `page jumped ${Math.abs(off[i] - was[i])} m`)
        was = [...off]
        return false
      }
      if (fell) {
        cull(game)
        step(game, {}, 1 / 60)
        smooth()
        // Closed well before the chests, with nobody left in the gap.
        run(game, bossFall(game.wave) - 1.6, smooth)
        assert.ok(settled(game.shift!) && placed(game.shift!))
        assert.equal(game.phase, 'playing')
      } else {
        for (let i = 0; i < 80 && boss.gutter!.hands; i++) hurt(game, 'p', boss, 40, 'y', 0, 1)
        assert.equal(boss.gutter!.state, CAUGHT)
        run(game, 1.5, smooth)
        assert.ok(settled(game.shift!) && boss.exposed! > 3)
      }
    }
})

test('a won floor is whole again before the next wave, wherever its pages were', () => {
  for (let wait = 8; wait < 26; wait += 0.7) {
    const game = alone()
    ecs(game).fighter('p')!.invuln = 1e4
    run(game, wait)
    game.remaining = 0
    run(game, 0.1)
    assert.equal(game.phase, 'break')
    run(game, 3.2)
    assert.equal(game.phase, 'break')
    assert.ok(settled(game.shift!), JSON.stringify(game.shift))
  }
})

test('friends standing on the fold are each moved to a spot of their own', () => {
  const crew = ['p', 'q', 'r', 's'].map((id) => ({ ...me, id }))
  const game = createGame('horde', crew, 9)
  jump(game, stageWave(game, 'Bindery'))
  step(game, {}, 1 / 60)
  const team = ecs(game).team
  for (const p of team) Object.assign(p, { x: 0.4, z: 0.4 })
  const boss = spawnFoe(game, 'gutter', { x: 0, z: 0 }, 0)
  assert.ok(boss.gutter)
  for (const a of team) for (const b of team) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1.4)
})
