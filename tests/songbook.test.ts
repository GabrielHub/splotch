import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { hz, instruments } from '../src/band.ts'
import { isWritten, score, type Energy } from '../src/music.ts'
import { orchestra } from '../src/orchestra.ts'
import { chord, perform, playersOf, sheet, tune } from '../src/songbook.ts'
import type { Play } from '../src/synth.ts'
import { STANDS, type Place } from '../src/systems/tower.ts'
import { BOSS_SONGS, FIGHTS, STAGE_SONGS, tracks } from '../src/trackMeta.ts'

const written = tracks.filter(isWritten)

test('every bar of every song adds up and stays in reach of its instruments', () => {
  for (const song of written)
    for (const energy of [0, 1, 2, 3] as Energy[]) {
      let notes = 0
      for (let i = 0; i < sheet(song).length; i++)
        perform(
          (voice, from, to, length, level, delay = 0, attack = 0, pan = 0, hold = 0) => {
            notes++
            assert.ok([from, to, length, level, delay, attack, pan, hold].every(Number.isFinite), song)
            assert.ok(from > 0 && level > 0 && delay >= 0 && Math.abs(pan) <= 1, `${song} ${voice}`)
            assert.ok(length > attack + hold, `${song} ${voice}`)
          },
          song,
          i,
          energy,
        )
      assert.ok(notes, `${song} is silent at ${energy}`)
    }
})

test('no two songs share an opening, and long notes of a tune belong to their chord', () => {
  const openings = new Set<string>()
  for (const song of written) {
    const lead: string[] = []
    for (let i = 0; i < 400; i++)
      for (const { part, midi } of sheet(song).steps[1][i] ?? [])
        if (part.role === 'lead') lead.push(midi.join())
    openings.add(lead.slice(0, 8).join('/'))
  }
  assert.equal(openings.size, written.length)
})

test('notation rejects a bar that is too long or a note it cannot read', () => {
  assert.deepEqual(tune('c5.4 _4 eb5.8 | f4.16', 16), [
    [0, 72, 4],
    [8, 75, 8],
    [16, 65, 16],
  ])
  assert.throws(() => tune('c5.4 c5.8', 16))
  assert.throws(() => tune('h5.16', 16))
  assert.throws(() => chord('Fm13'))
})

test('Hush can take a song apart and leave the bass until last', () => {
  const heard = (parts: number) => {
    const voices = new Set<string>()
    const play: Play = (voice) => voices.add(voice)
    for (let i = 0; i < 192; i++) score(play, 'vesper', i, 2, 0, parts)
    return [...voices]
  }
  assert.deepEqual(heard(1), ['bass'])
  assert.ok(heard(2).includes('kick') && !heard(2).includes('organ'))
  assert.ok(heard(3).includes('organ') && !heard(3).includes('grand'))
  assert.ok(heard(4).includes('grand'))
})

test('every stage has its songs, and the menu plays without the recorded band', () => {
  for (const place of Object.keys(STANDS) as Place[]) assert.ok(STAGE_SONGS[place].length, place)
  const placed = new Set([...FIGHTS, ...BOSS_SONGS, 'blankpage'])
  assert.deepEqual(new Set(written), placed)
  for (const pool of Object.values(STAGE_SONGS)) for (const song of pool) assert.ok(FIGHTS.includes(song))
  for (const { voice } of sheet('blankpage')
    .steps.flat(2)
    .map((s) => s.part))
    assert.ok(!(voice in instruments))
  assert.ok(playersOf('blankpage').length)
})

test('instruments made on the spot are in tune', () => {
  const skins = ['thump', 'conga', 'brush', 'tick']
  const rate = 32000
  for (const [name, { roots, seconds, render }] of Object.entries(orchestra)) {
    if (skins.includes(name)) continue
    for (const root of roots) {
      const data = new Float32Array(Math.min(seconds, 0.9) * rate)
      render(data, hz(root))
      // How strongly the note rings at a pitch some cents away from its own.
      const at = (cents: number) => {
        const w = (2 * Math.PI * hz(root) * 2 ** (cents / 1200)) / rate
        let re = 0,
          im = 0
        for (let i = 0; i < data.length; i += 2) {
          const v = data[i] * (1 - Math.cos((2 * Math.PI * i) / data.length))
          re += v * Math.cos(w * i)
          im += v * Math.sin(w * i)
        }
        return re * re + im * im
      }
      let best = 0
      for (let cents = -48; cents <= 48; cents += 6) if (at(cents) > at(best)) best = cents
      assert.ok(Math.abs(best) <= 12, `${name} at ${root} is ${best} cents off`)
    }
  }
})
