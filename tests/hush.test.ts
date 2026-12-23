import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hurt } from '../src/combat.ts'
import { ecs } from '../src/ecs/world.ts'
import { bossFor } from '../src/enemies.ts'
import { FLOORS } from '../src/systems/tower.ts'
import { HushClock, TICK, hushScore, pitch } from '../src/hushScore.ts'
import { CombatMix } from '../src/audio.ts'
import type { Element, Game, GameEvent, Player } from '../src/model.ts'
import { score, thin } from '../src/music.ts'
import { mix } from '../src/sfx.ts'
import { step } from '../src/sim.ts'
import { HUSH, NOTES, RUNE, voiceOf, type NoteKind } from '../src/systems/bosses/hush.ts'
import { propsOf, type Boss } from '../src/systems/bosses/kit.ts'
import {
  BEAT,
  OPEN,
  PLAYING,
  RESTING,
  THEME,
  WRITING,
  barBeats,
  noteX,
  noteZ,
  playhead,
  written,
} from '../src/systems/bosses/staff.ts'
import type { Play } from '../src/synth.ts'
import { bossRun } from './bossRun.ts'

const me: Player = { id: 'p', name: 'Kit', skin: 2, role: 'mage' }
const ally: Player = { id: 'q', name: 'Ash', skin: 0, role: 'ranger' }

// Hush and two people who stand still. Its escort sleeps.
function duel() {
  const game = bossRun('hush', [me, ally])
  const world = ecs(game)
  const boss = world.gimmick('hush')[0] as Boss<'hush'>
  for (const a of world.monsters) if (a !== boss) a.stun = 1e4
  for (const a of world.team) a.invuln = 1e4
  return { game, world, boss }
}
const run = (game: Game, seconds: number, until?: () => boolean) => {
  for (let t = 0; t < seconds && !until?.(); t += 1 / 60) step(game, {}, 1 / 60)
}
const wrong = (kind: NoteKind) => (['x', 'b', 'y', 'a'] as Element[]).find((e) => e !== RUNE[voiceOf(kind)])!

test('Hush keeps the floor before the Maker', () => {
  assert.equal(bossFor(FLOORS - 1), 'hush')
  assert.equal(bossFor(FLOORS), 'maker')
})

test('three stolen notes answer only to their own color, and the chord opens Hush', () => {
  const { game, boss } = duel()
  run(game, 12, () => propsOf(game, boss).length > 0)
  const notes = [...propsOf(game, boss)]
  assert.equal(notes.length, HUSH.chord)
  assert.equal(new Set(notes.map((n) => n.kind)).size, HUSH.chord)
  const hit = (power: number) => {
    const before = boss.hp
    hurt(game, me.id, boss, power, 'y', 0, 1)
    return before - boss.hp
  }
  const hushed = hit(40)
  for (const note of notes) {
    const kind = note.kind as NoteKind
    hurt(game, me.id, note, 60, wrong(kind), 0, 1)
    assert.ok(note.hp > 0, 'the wrong color leaves it hanging')
    hurt(game, me.id, note, 5, RUNE[voiceOf(kind)], 0, 1)
    assert.ok(note.hp <= 0, 'its own color rings it')
  }
  step(game, {}, 1 / 60)
  assert.equal(boss.hush.state, OPEN)
  assert.equal(propsOf(game, boss).length, 0)
  assert.ok(hit(40) > hushed * 5)
  run(game, 15, () => boss.hush.state !== OPEN)
  assert.equal(boss.hush.state, WRITING)
})

test('a note strikes only its own circle, on its own beat', () => {
  const { game, world, boss } = duel()
  run(game, 12, () => boss.hush.state === WRITING && boss.hush.left < 0.1)
  const [stood, safe] = world.team
  const first = written(boss.hush)[0]
  const place = () => {
    Object.assign(stood, { x: noteX(first), z: noteZ(first, boss.hush.z), vx: 0, vz: 0, invuln: 0 })
    Object.assign(safe, {
      x: noteX(first),
      z: noteZ({ ...first, row: 8 }, boss.hush.z),
      vx: 0,
      vz: 0,
      invuln: 0,
    })
  }
  const health = [stood.hp, safe.hp]
  while (boss.hush.state === WRITING) {
    place()
    assert.equal(stood.hp, health[0], 'nothing lands before the bar plays')
    step(game, {}, 1 / 60)
  }
  place()
  step(game, {}, 1 / 60)
  assert.ok(stood.hp < health[0])
  assert.equal(safe.hp, health[1])
})

test('every bar leaves a gap to stand in and stays on the staff', () => {
  for (const fury of [0, 1])
    for (let bar = 0; bar < THEME.length * 3; bar++) {
      const h = { bar, fury }
      const notes = written(h)
      for (const n of notes) {
        assert.ok(n.row >= 0 && n.row <= 8 && n.column >= 0 && n.column < 8)
        assert.ok(n.at < barBeats(h) * BEAT)
      }
      for (const n of notes)
        assert.ok(notes.filter((o) => o.at === n.at).length <= 3, `bar ${bar} at ${n.at}`)
    }
})

test('each quarter of its health gives back one part, and it never drifts off the bar', () => {
  const { game, boss } = duel()
  for (const [i, share] of [0.74, 0.49, 0.24].entries()) {
    boss.hp = boss.maxHp * share
    step(game, {}, 1 / 60)
    assert.equal(boss.hush.voices, i + 1)
    assert.ok(game.events.some((e) => e.kind === 'voice' && e.value === i + 1))
  }
  // Bars begin on a whole beat of the song, whatever came before them.
  let was = boss.hush.state
  let bars = 0
  run(game, 40, () => {
    if (was !== PLAYING && boss.hush.state === PLAYING) {
      const start = (boss.hush.song - playhead(game, boss.hush)) / BEAT
      assert.ok(Math.abs(start - Math.round(start)) < 1e-6, String(start))
      bars++
    }
    was = boss.hush.state
    return false
  })
  assert.ok(bars > 3)
})

// Count voices per instrument over a stretch of the score.
function heard(h: Parameters<typeof hushScore>[1], from: number, to: number) {
  const counts = new Map<string, number>()
  const play: Play = (wave) => void counts.set(wave, (counts.get(wave) ?? 0) + 1)
  for (let i = from; i < to; i++) hushScore(play, h, i)
  return counts
}

test('the score sounds every written note when it lands, and gains a part at a time', () => {
  const { boss } = duel()
  for (const fury of [0, 1])
    for (let bar = 0; bar < 12; bar++) {
      const h = { ...boss.hush, fury, bar, state: PLAYING, song: 9.6, voices: 0 }
      h.left = barBeats(h) * BEAT
      const start = Math.round(9.6 / TICK)
      const counts = heard(h, start, start + barBeats(h) * 4)
      assert.equal(counts.get('grand'), written(h).length)
    }
  const at = (voices: number) => heard({ ...boss.hush, state: RESTING, voices }, 0, 64)
  assert.deepEqual([...at(0).keys()], ['sine'])
  assert.ok(at(1).has('bass') && !at(1).has('snare'))
  assert.ok(at(2).has('snare') && !at(2).has('piano'))
  assert.ok(at(3).has('piano') && !at(3).has('sax'))
  assert.ok(heard(undefined, 0, 64).has('sax'))
  // The scale only ever brightens, and ends on the band's F minor, with every element in it.
  for (let v = 1; v <= 4; v++) for (let s = 0; s < 7; s++) assert.ok(pitch(s, v) >= pitch(s, v - 1))
  const home = [0, 2, 4, 6].map((s) => pitch(s, 4) % 12)
  assert.deepEqual(home, [5, 8, 0, 3])
  for (const color of ['x', 'b', 'y', 'a'] as const)
    mix((wave, f) => {
      if (wave === 'keys') assert.ok(home.includes(Math.round(69 + 12 * Math.log2(f / 440)) % 12), color)
    }, color)
})

test('the score follows the fight through jitter and picks up again after a jump', () => {
  const clock = new HushClock()
  const played: number[] = []
  const at = (now: number, song: number) => {
    clock.follow(song, now)
    clock.schedule(now, (i, time) => {
      assert.ok(time >= now - 1e-9)
      played.push(i + 0)
    })
  }
  for (let i = 0; i < 300; i++) at(10 + i / 60, i / 60 + (i % 3) * 0.012)
  assert.deepEqual(
    played,
    played.map((_, i) => played[0] + i),
  )
  // Paused for a while: the song stands still, then carries on from there.
  played.length = 0
  for (let i = 0; i < 60; i++) at(45 + i / 60, 5 + i / 60)
  assert.ok(Math.abs(played[0] * TICK - 5) < 0.2)
})

test('the stolen notes cover all four elements', () => {
  assert.deepEqual(NOTES.map(voiceOf).toSorted(), ['fire', 'growth', 'spark', 'water'])
})

test('two notes rung by one reaction both sound, over the rest of the fight', () => {
  const mix = new CombatMix()
  const { game, boss } = duel()
  hurt(game, me.id, boss, 1, 'y', 0, 1)
  const ring: GameEvent = { ...game.events.at(-1)!, kind: 'ring' }
  for (const id of [1, 2]) {
    const lane = mix.admit({ ...ring, id }, 1, false, false, false)
    assert.ok(lane?.priority && !lane.distant)
  }
})

test('the band loses its parts in the order Hush gives them back, reversed', () => {
  for (const song of ['rush', 'tide', 'print', 'classic'] as const) {
    const left = [4, 3, 2, 1, 0].map((parts) => {
      const voices = new Set<string>()
      const play = thin((wave) => void voices.add(wave), parts)
      for (let i = 0; i < 512; i++) score(play, song, i, 2, 1)
      return voices
    })
    for (let i = 1; i < 5; i++) for (const voice of left[i]) assert.ok(left[i - 1].has(voice))
    assert.equal(left[4].size, 0)
    if (song === 'classic') continue
    assert.ok(left[0].has('sax') && !left[1].has('sax'))
    assert.ok(left[1].has('piano') && !left[2].has('piano'))
    assert.ok(left[2].has('snare') || left[2].has('rim'))
    assert.deepEqual([...left[3]].toSorted(), ['bass', 'sine'])
  }
})
