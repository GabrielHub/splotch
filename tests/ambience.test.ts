import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { PLACES, presence } from '../src/ambience.ts'
import { danger, whereabouts } from '../src/audio.ts'
import { floorCards } from '../src/floorCards.ts'
import { LOW } from '../src/heartbeat.ts'
import { footfall } from '../src/sfx.ts'
import { createGame } from '../src/sim.ts'
import type { Play } from '../src/synth.ts'
import { FLOOR_WAVES, RIDE } from '../src/systems/tower.ts'

const player = { id: 'p1', name: 'Rook', role: 'mage', skin: 0 } as const

test('every stage in the tower has air and walls of its own', () => {
  const missing = floorCards.filter((c) => !PLACES[c.name]).map((c) => c.name)
  assert.deepEqual(missing, [])
  assert.equal(new Set(floorCards.map((c) => PLACES[c.name].room.seconds)).size, floorCards.length)
})

test('a place steps back once it is familiar, and further during a wave', () => {
  assert.equal(presence(0, false), 1)
  assert.ok(presence(60, false) < 0.6)
  assert.ok(presence(60, true) < presence(60, false))
  assert.ok(presence(3600, true) > 0.2)
})

test('no place repeats a sound on a beat or every few seconds', () => {
  for (const [name, { calls = [] }] of Object.entries(PLACES))
    for (const { every } of calls) assert.ok(every[0] >= 5 && every[1] >= every[0] * 2, name)
})

test('the next stage is heard halfway up the ride, and Versus belongs to none', () => {
  const g = createGame('horde', [player])
  g.wave = FLOOR_WAVES
  assert.equal(whereabouts(g), floorCards[0].name)
  g.phase = 'ascend'
  g.timer = RIDE * 0.9
  assert.equal(whereabouts(g), floorCards[0].name)
  g.timer = RIDE * 0.1
  assert.equal(whereabouts(g), floorCards[1].name)
  assert.equal(whereabouts(createGame('pvp', [player, { ...player, id: 'p2' }])), undefined)
})

test('a pulse belongs to one player in trouble, never to a shared screen', () => {
  const g = createGame('horde', [player, { ...player, id: 'p2' }])
  g.phase = 'playing'
  const me = g.actors[0]
  assert.equal(danger(g, new Set(['p1'])), 0)
  me.hp = me.maxHp * LOW * 0.5
  assert.ok(danger(g, new Set(['p1'])) > 0.4)
  assert.equal(danger(g, new Set(['p1', 'p2'])), 0)
  me.hp = 0
  assert.equal(danger(g, new Set(['p1'])), 0)
})

test('each floor sounds different under a boot, and a pool sounds the same on all of them', () => {
  const heard = (surface: 'stone' | 'water', sole: Parameters<typeof footfall>[2]) => {
    const notes: string[] = []
    const play: Play = (...args) => notes.push(args.join())
    footfall(play, { surface, weight: 1, id: 'p1', x: 0, z: 0, kind: 'step' }, sole)
    return notes.join('/')
  }
  const soles = ['stone', 'metal', 'wood', 'snow', 'tile'] as const
  assert.equal(new Set(soles.map((sole) => heard('stone', sole))).size, soles.length)
  assert.equal(new Set(soles.map((sole) => heard('water', sole))).size, 1)
})
