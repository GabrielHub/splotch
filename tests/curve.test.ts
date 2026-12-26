import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { contact } from '../src/collision.ts'
import { along, hung, type Spot } from '../src/curve.ts'
import { createGame } from '../src/sim.ts'
import { roads, ROADS, WIDTH } from '../src/roads.ts'
import type { Player } from '../src/model.ts'
import { PLACES, type Place } from '../src/systems/tower.ts'
import { layout, tileAtXY } from '../src/terrain.ts'

const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const BENDS: Spot[] = [
  [0, 0, 0],
  [4, 1, 0],
  [5, 1, 1],
  [5, 0, 9],
]

test('a line goes through its points in even steps, open or closed', () => {
  for (const closed of [false, true]) {
    const way = along(BENDS, 0.5, closed)
    const gaps = way.slice(1).map((s, i) => apart(s.at, way[i].at))
    // A step cuts a bend a little short, and never runs long.
    assert.ok(
      gaps.every((d) => d > 0.4 && d < 0.56),
      String(gaps),
    )
    for (const p of BENDS) assert.ok(way.some((s) => apart(s.at, p) < 0.3))
    assert.ok(way.every((s) => Math.abs(Math.hypot(...s.on) - 1) < 1e-6))
    assert.ok(way.every((s) => Math.abs(s.across[0] * s.on[0] + s.across[1] * s.on[2]) < 1e-6))
    // A closed line comes home without giving its first step twice.
    const home = apart(way.at(-1)!.at, way[0].at)
    assert.ok(closed ? home > 0.4 && home < 0.56 : apart(way.at(-1)!.at, BENDS[3]) < 1e-6)
  }
  const [first] = along(
    [
      [0, 0, 0],
      [0, 0, -3],
    ],
    1,
  )
  // A piece modelled along x, turned by this much, lies along the line.
  assert.ok(Math.abs(first.yaw - Math.PI / 2) < 1e-6)
})

test('a chain hangs lowest in the middle and holds on at both ends', () => {
  const [a, b]: Spot[] = [
    [0, 5, 0],
    [6, 4, 2],
  ]
  const line = hung(a, b, 1.5)
  assert.deepEqual([line[0], line.at(-1)], [a, b])
  assert.ok(Math.abs(line[3][1] - (4.5 - 1.5)) < 1e-9)
})

const rivals: Player[] = ['a', 'b'].map((id) => ({ id, name: id, skin: 0, role: 'mage' }))
test('a street runs from gate to gate on the court, clear of its cover and of the seal', () => {
  const streets = Object.keys(ROADS) as Place[]
  assert.ok(streets.length > 0)
  for (const place of streets)
    for (let seed = 0; seed < 80; seed++) {
      const game = createGame('pvp', rivals, seed * 7919, 'normal', place)
      const map = layout(game)
      const ways = roads(map, place, 0.5)
      assert.equal(ways.length, ROADS[place]!.length)
      ways.forEach((way, n) => {
        const [from, to] = ROADS[place]![n].map((i) => map.walls[i])
        const ends = [way[0].at, way.at(-1)!.at]
        ;[from, to].forEach((gate, i) =>
          assert.ok(Math.hypot(ends[i][0] - gate.x, ends[i][2] - gate.z) < 1.5),
        )
        const off = way.filter(({ at: [x, , z] }) => !tileAtXY(game, map, x, z))
        // A bend may cut a corner of the rim. No stone is laid there.
        assert.ok(off.length < 3, `${place}, seed ${seed}: ${off.length}`)
        const blocked = way.filter(({ at: [x, , z] }) =>
          map.covers.some((b) => b.gate === undefined && contact({ x, z }, WIDTH / 4, b)),
        )
        assert.ok(blocked.length < way.length * 0.05, `${place}, seed ${seed}: ${blocked.length}`)
        assert.ok(way.every(({ at: [x, , z] }) => Math.hypot(x, z) > 2.5))
      })
      // The layout is all it goes by, so a room's players see the same one.
      assert.deepEqual(roads(map, place, 0.5), ways)
    }
  for (const place of PLACES.filter((p) => !ROADS[p]))
    assert.deepEqual(roads(layout(createGame('pvp', rivals, 1, 'normal', place)), place, 0.5), [])
})
