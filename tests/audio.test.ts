import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { PVP_KILLS, RECIPES, type GameEvent, type Spell } from '../src/model.ts'
import { intensity, score, tracks, type Energy, type Song } from '../src/music.ts'
import { effect } from '../src/sfx.ts'
import { createGame } from '../src/sim.ts'
import type { Play } from '../src/synth.ts'

const player = { id: 'p1', name: 'Rook', role: 'mage', skin: 0 } as const
const locals = new Set([player.id])

test('combat adds layers, breaks override danger, and only local health raises the alarm', () => {
  const g = createGame('horde', [player, { ...player, id: 'p2' }], 12, 'easy')
  const [me, ally, foe] = g.actors
  ally.hp = 1
  const calm = intensity(g, locals, false)
  const fighting = intensity(g, locals, true)
  assert.ok(fighting > calm)
  assert.ok(intensity(g, new Set(['p1', 'p2']), false) > fighting)
  me.hp = 1
  assert.ok(intensity(g, locals, false) > fighting)
  me.hp = me.maxHp
  foe.kind = 'boss'
  assert.ok(intensity(g, locals, false) > fighting)
  g.phase = 'break'
  assert.ok(intensity(g, locals, true) < calm)
})

test('Versus builds to a finish on time or match point', () => {
  const g = createGame('pvp', [player, { ...player, id: 'p2' }])
  const normal = intensity(g, locals, true)
  g.actors[1].kills = PVP_KILLS - 1
  assert.ok(intensity(g, locals, true) > normal)
  g.actors[1].kills = 0
  g.timer = 1
  assert.ok(intensity(g, locals, true) > normal)
})

function voices(render: (play: Play) => void) {
  const notes: Parameters<Play>[] = []
  render((...args) => {
    const [, from, to, duration, gain, delay = 0, attack = 0.004, pan = 0, hold = 0] = args
    assert.ok([from, to, duration, gain, delay, attack, pan, hold].every(Number.isFinite))
    assert.ok(from > 0 && to > 0 && gain > 0 && delay >= 0 && Math.abs(pan) <= 1)
    assert.ok(duration > attack + hold)
    notes.push(args)
  })
  assert.ok(notes.length)
  return notes
}

test('tracks build from a quiet break to full combat and vary the next phrase', () => {
  function bars(song: Song, energy: Energy, start: number) {
    return voices((play) => {
      for (let step = start; step < start + 128; step++) score(play, song, step, energy, 11)
    })
  }
  for (const song of tracks) {
    const quiet = bars(song, 0, 0)
    const normal = bars(song, 1, 0)
    const busy = bars(song, 2, 0)
    const peak = bars(song, 3, 0)
    assert.ok(quiet.length < normal.length && normal.length < busy.length && busy.length < peak.length)
    if (song !== 'classic') assert.notDeepEqual(peak, bars(song, 3, 128))
  }
})

test('each playable recipe has a distinct release and each summon family its own impact', () => {
  const g = createGame('training', [player])
  const signatures = new Set<string>()
  const hazards = new Map<string, string>()
  for (const spell of Object.keys(RECIPES) as Spell[]) {
    const { dud, summon } = RECIPES[spell]
    const sound = (kind: GameEvent['kind']) => {
      const event: GameEvent = {
        kind,
        id: 1,
        owner: player.id,
        spell,
        color: '',
        x: 0,
        y: 0,
        z: 0,
        dx: 0,
        dz: 1,
        r: 1,
        hazard: summon?.kind,
      }
      return JSON.stringify(voices((play) => effect(play, event, g.actors[0], true, false)))
    }
    const release = sound(dud ? 'dud' : 'cast')
    if (dud) continue
    assert.ok(!signatures.has(release), spell)
    signatures.add(release)
    if (summon && !hazards.has(summon.kind)) hazards.set(summon.kind, sound('impact'))
  }
  assert.equal(new Set(hazards.values()).size, hazards.size)
})
