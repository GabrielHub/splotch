import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { instruments } from '../src/band.ts'
import { makeFoley } from '../src/foley.ts'
import { Footwork } from '../src/footfalls.ts'
import { CombatMix, ScoreClock, Shelf, bossEnergy, repertoire } from '../src/audio.ts'
import { BOSSES } from '../src/enemies.ts'
import { PVP_KILLS, RECIPES, type GameEvent, type Spell } from '../src/model.ts'
import { BOSS_SONGS, FIGHTS, STAGE_SONGS } from '../src/trackMeta.ts'
import { arrangements, intensity, score, tracks, type Energy, type Song } from '../src/music.ts'
import { effect, footfall, hoist } from '../src/sfx.ts'
import { isPlayer } from '../src/orchestra.ts'
import { climb, RIDE } from '../src/systems/tower.ts'
import { createGame, step } from '../src/sim.ts'
import type { Play } from '../src/synth.ts'

const player = { id: 'p1', name: 'Rook', role: 'mage', skin: 0 } as const
const locals = new Set([player.id])

test('combat adds layers, breaks override danger, and only local health raises the alarm', () => {
  const g = createGame('horde', [player, { ...player, id: 'p2' }], 12, 'easy')
  assert.equal(intensity(g, locals, true), 0)
  step(g, {}, g.timer)
  const [me, ally, foe] = g.actors
  ally.hp = 1
  const calm = intensity(g, locals, false)
  const fighting = intensity(g, locals, true)
  assert.ok(fighting > calm)
  assert.ok(intensity(g, new Set(['p1', 'p2']), false) > fighting)
  me.hp = 1
  assert.ok(intensity(g, locals, false) > fighting)
  me.hp = me.maxHp
  for (const kind of BOSSES) {
    foe.kind = kind
    assert.ok(intensity(g, locals, false) > fighting, kind)
  }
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

test('slow frames keep the beat, a long stall skips the backlog, and a new song starts on one', () => {
  const clock = new ScoreClock()
  clock.start(0, true)
  const steps: number[] = []
  let last = -1
  // Smooth play, first-cast stall, then a stretch of very slow frames.
  const frames = Array.from({ length: 181 }, (_, i) => i / 60)
  frames.push(3.5, 3.81, 4.11, 4.41, 4.77, 5.34, 5.66, 6.05)
  for (const now of frames) {
    clock.schedule('print', now, (step, time) => {
      assert.ok(time >= now && time > last)
      last = time
      steps.push(step)
    })
  }
  assert.ok(last > frames.at(-1)!)
  assert.deepEqual(
    steps,
    steps.map((_, i) => i),
  )
  const resumed: number[] = []
  clock.schedule('print', 10, (step, time) => {
    assert.ok(time >= 10)
    resumed.push(step)
  })
  assert.ok(resumed[0] > steps.length)
  clock.start(11, true)
  const intro: number[] = []
  clock.schedule('tide', 11, (step) => intro.push(step))
  assert.equal(intro[0], 0)
})

test('the opening call survives a change of arrangement, match seed or combat intensity', () => {
  function hook(song: Song, seed: number, energy: Energy) {
    const notes: number[][] = []
    for (let step = 0; step < 16; step++) {
      score(
        (voice, _, pitch) => {
          if (voice === 'grand' || voice === 'sax' || voice === 'brass') notes.push([step, pitch])
        },
        song,
        step,
        energy,
        seed,
      )
    }
    return notes
  }
  const theme = hook('rush', 1, 1)
  assert.ok(new Set(theme.map(([, pitch]) => pitch)).size > 1)
  for (const song of arrangements) {
    assert.deepEqual(hook(song, 18, 2), theme)
    assert.deepEqual(hook(song, 37, 3), theme)
  }
})

test('footsteps follow each couch player independently and skip dashes, launches and teleports', () => {
  const [a, b] = createGame('pvp', [player, { ...player, id: 'p2' }]).actors
  for (const p of [a, b]) {
    const feet = new Footwork()
    p.vx = 5
    assert.equal(feet.contact(p, p)?.kind, 'step')
    assert.equal(feet.contact(p, p), undefined)
    p.x += 1.3
    assert.equal(feet.contact(p, p)?.kind, 'step')
    p.dash = 0.1
    assert.equal(feet.contact(p, p)?.kind, 'dash')
    p.dash = 0
    p.vy = 5
    assert.equal(feet.contact(p, p), undefined)
    p.vy = 0
    p.x += 9
    assert.equal(feet.contact(p, p), undefined)
  }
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

// A note is looked up first in the band, then the orchestra, then the foley. When two
// of them shared a name, every dodge and brushstroke was sent to a drum and lost.
test('no two sounds go by the same name', () => {
  const ctx = {
    sampleRate: 8000,
    createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
  }
  const foley = Object.keys(makeFoley(ctx as unknown as BaseAudioContext))
  assert.ok(foley.includes('brush'))
  for (const name of foley) assert.ok(!isPlayer(name) && !(name in instruments), name)
  for (const name of Object.keys(instruments)) assert.ok(!isPlayer(name), name)
})

test('stone, water and growth have distinct footsteps and a heavier landing', () => {
  const tones = new Set<string>()
  for (const surface of ['stone', 'water', 'growth'] as const) {
    const contact = { surface, weight: 1, id: 'p1', x: 0, z: 0 }
    const steps = voices((play) => footfall(play, { ...contact, kind: 'step' }))
    const land = voices((play) => footfall(play, { ...contact, kind: 'land' }))
    assert.ok(land.length > steps.length)
    tones.add(steps.map(([wave]) => wave).join('/'))
  }
  assert.equal(tones.size, 3)
})

test('the lift stays quiet while paused and rings only as the next floor arrives', () => {
  const notes: Parameters<Play>[] = []
  const play: Play = (...args) => notes.push(args)
  hoist(play, undefined, 0)
  hoist(play, 0, RIDE / 2)
  assert.ok(notes.some(([wave]) => wave === 'wood'))
  assert.ok(!notes.some(([wave]) => wave === 'keys'))
  notes.length = 0
  hoist(play, RIDE / 2, RIDE / 2)
  assert.equal(notes.length, 0)
  hoist(play, RIDE / 2, RIDE + 0.02)
  assert.ok(notes.some(([wave]) => wave === 'keys'))
  assert.ok(!notes.some(([wave]) => wave === 'wood'))
  notes.length = 0
  hoist(play, RIDE + 0.02, RIDE + 0.05)
  assert.equal(notes.length, 0)
})

test('peak combat leaves space in the lead without interrupting the bass groove', () => {
  function bars(song: Song, energy: Energy, start: number) {
    return voices((play) => {
      for (let step = start; step < start + 128; step++) score(play, song, step, energy, 11)
    })
  }
  // The menu's song never meets a crowd.
  for (const song of tracks.filter((s) => s !== 'blankpage')) {
    const quiet = bars(song, 0, 0)
    const normal = bars(song, 1, 0)
    const busy = bars(song, 2, 0)
    const peak = bars(song, 3, 0)
    assert.ok(quiet.length < normal.length && normal.length < busy.length, song)
    if (!(arrangements as readonly Song[]).includes(song)) continue
    const lead = ([voice]: Parameters<Play>) => voice === 'grand' || voice === 'sax' || voice === 'brass'
    const bass = ([voice]: Parameters<Play>) => voice === 'bass'
    assert.ok(peak.filter(lead).length < busy.filter(lead).length)
    assert.ok(busy.some(bass))
    assert.deepEqual(peak.filter(bass), busy.filter(bass))
    assert.notDeepEqual(peak, bars(song, 3, 128))
  }
})

test('a burst of remote events leaves room for couch releases, incoming hits and boss warnings', () => {
  const mix = new CombatMix()
  const remote: GameEvent = {
    id: 1,
    kind: 'impact',
    owner: 'enemy',
    spell: 'ink',
    color: '',
    x: 0,
    y: 0,
    z: 0,
    dx: 0,
    dz: 1,
    r: 1,
  }
  const burst = (['cast', 'impact', 'spawn', 'break', 'death'] as const).map((kind) =>
    mix.admit({ ...remote, kind }, 1, false, false, false),
  )
  assert.ok(burst.some((cue) => cue?.distant) && burst.some((cue) => !cue))
  assert.equal(mix.admit(remote, 1, false, false, false), undefined)
  for (const owner of ['p1', 'p2']) {
    const cast = { ...remote, kind: 'cast' as const, owner }
    assert.equal(mix.admit(cast, 1, true, false, false)?.distant, false)
    assert.equal(mix.admit(cast, 1, true, false, false), undefined)
  }
  const hit = { ...remote, kind: 'hit' as const }
  assert.ok(mix.admit(hit, 1, true, false, false))
  assert.ok(mix.admit(hit, 1, false, true, false))
  assert.ok(mix.admit({ ...remote, kind: 'stamp' }, 1, false, false, true)?.priority)
  assert.ok(mix.admit({ ...remote, kind: 'death' }, 1, false, true, false)?.priority)
  assert.ok(mix.admit(remote, 1.5, false, false, false)?.distant)
})

test('secondary blows carry their element and leave room for the main impact', () => {
  const mix = new CombatMix()
  const wave: GameEvent = {
    kind: 'impact',
    id: 1,
    owner: player.id,
    spell: 'xxx',
    hazard: 'work',
    small: true,
    color: '',
    x: 0,
    y: 0,
    z: 0,
    dx: 0,
    dz: 1,
    r: 1,
  }
  assert.ok(mix.admit(wave, 1, true, false, false))
  const notes = voices((play) => effect(play, wave, undefined, true, false))
  assert.ok(notes.some(([wave]) => wave === 'splash'))
  assert.equal(mix.admit(wave, 1, true, false, false), undefined)
  assert.ok(mix.admit({ ...wave, small: false }, 1, true, false, false))
})

test('a chained Storm has one electrical attack per caster and keeps the hit and landing', () => {
  const mix = new CombatMix()
  const owner = createGame('training', [player]).actors[0]
  function storm(id: string, now: number) {
    return voices((play) => {
      for (const kind of ['cast', 'reaction', 'hit', 'chain', 'impact', 'beam'] as const) {
        const e: GameEvent = {
          id: 1,
          kind,
          owner: id,
          spell: 'xy',
          shock: true,
          color: '',
          x: 0,
          y: 0,
          z: 0,
          dx: 0,
          dz: 1,
          r: 1,
        }
        effect(mix.stroke(play, kind, id, now), e, owner, true, false)
      }
    }).map(([wave]) => wave)
  }
  for (const sounds of [storm('p1', 1), storm('p2', 1), storm('p1', 1.5)]) {
    assert.equal(sounds.filter((wave) => wave === 'arc').length, 1)
    assert.equal(sounds.filter((wave) => wave === 'splash').length, 1)
    assert.ok(sounds.includes('wood') && sounds.includes('slap'))
  }
})

test('each playable recipe has a distinct release and each summon family its own impact', () => {
  const g = createGame('training', [player])
  const signatures = new Set<string>()
  const failures = new Map<string, string>()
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
    if (dud) {
      failures.set(dud, release)
      continue
    }
    assert.ok(!release.includes('"keys"'), 'releases must not replay the ingredient notes')
    assert.ok(!signatures.has(release), spell)
    signatures.add(release)
    if (summon && !hazards.has(summon.kind)) hazards.set(summon.kind, sound('impact'))
  }
  assert.equal(new Set(hazards.values()).size, hazards.size)
  assert.equal(new Set(failures.values()).size, failures.size)
})

test('a song hands over on its last step without a gap', () => {
  const clock = new ScoreClock()
  clock.start(0, true)
  const heard: number[] = []
  let now = 0
  while (!clock.schedule('nightmarket', now, (_, time) => heard.push(time), 32)) now += 1 / 60
  assert.equal(heard.length, 32)
  const from = clock.follow()
  const next: number[] = []
  clock.schedule('ninepins', now + 0.3, (_, time) => next.push(time))
  assert.equal(next[0], from)
  assert.ok(next[0] - heard[31] > 0.11 && next[0] - heard[31] < 0.14)
})

test('each stage and boss brings its own songs, and Shuffle avoids what was just heard', () => {
  const g = createGame('horde', [player], 12, 'easy')
  const [first, second] = climb(g.runSeed)
  assert.equal(repertoire(g), STAGE_SONGS[first])
  g.wave = 5
  assert.equal(repertoire(g), BOSS_SONGS)
  g.phase = 'ascend'
  assert.equal(repertoire(g), STAGE_SONGS[second])
  assert.equal(repertoire(createGame('pvp', [player, { ...player, id: 'p2' }])), FIGHTS)

  const shelf = new Shelf()
  const heard = FIGHTS.map(() => shelf.pick(FIGHTS))
  assert.equal(new Set(heard).size, FIGHTS.length)
  assert.equal(shelf.pick(FIGHTS), heard[0])
})

test('a boss song saves its last layer for the second half of the fight', () => {
  const g = createGame('horde', [player], 5, 'easy')
  g.phase = 'playing'
  const boss = g.actors[0]
  boss.kind = BOSSES[0]
  assert.equal(bossEnergy(g, 3), 2)
  boss.hp = boss.maxHp * 0.4
  assert.equal(bossEnergy(g, 3), 3)
  assert.equal(bossEnergy(g, 0), 0)
})
