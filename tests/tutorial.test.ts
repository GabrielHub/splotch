import { test } from 'vite-plus/test'
import assert from 'node:assert/strict'
import { idle, type Game, type Input, type Role } from '../src/model.ts'
import {
  createTutorial,
  stepTutorial,
  requestedSpell,
  chapters,
  lessons,
  retryChapter,
  lessonReach,
  tutorialSpeed,
  type Tutorial,
} from '../src/tutorial.ts'
import { hurt } from '../src/combat.ts'
import { distance } from '../src/collision.ts'

const start = (role: Role = 'mage') => createTutorial({ id: 'me', name: 'Me', role, skin: 0 })
function act(g: Game, seconds: number, input: Partial<Input> = {}) {
  stepTutorial(g, { ...idle(), ...input }, seconds)
  return g.tutorial!.stage
}

function chapter(stage: Tutorial['stage']) {
  const g = start()
  g.tutorial!.stage = stage
  retryChapter(g)
  g.tutorial!.briefing = false
  return g
}

for (const role of ['mage', 'ranger', 'warrior'] as const) {
  test(`${role} completes all nine chapters with real attacks, links and dodges`, () => {
    const g = start(role)
    const t = g.tutorial!
    t.route = role === 'ranger' ? 'brutes' : 'crowd'
    const visited: string[] = []
    let talks = 0
    for (let i = 0; i < 1000 && g.phase !== 'over'; i++) {
      const s = t.stage
      if (visited.at(-1) !== s) visited.push(s)
      if (t.briefing) {
        talks++
        const time = g.time
        act(g, 10, { light: true, press: ['x'] })
        assert.equal(g.time, time)
        t.briefing = false
      }
      const [me, foe] = g.actors
      if (s === 'move') {
        act(g, 0.15, { mx: t.count < 6 ? 1 : -1 })
        continue
      }
      if (s === 'dash') {
        act(g, 0.02, { dash: true, mx: t.count ? -1 : 1 })
        act(g, 1.5)
        continue
      }
      if (s === 'dodge') {
        act(g, 0.08, foe.windup > 0 && !t.dodging ? { dash: true, mx: t.count ? -1 : 1 } : {})
        continue
      }
      if (s === 'backfire') {
        act(g, 0.05, { press: ['y', 'a', 'b'] })
        assert.equal(act(g, 0.05, { clear: true }), 'nova')
        continue
      }
      if (foe && role === 'warrior' && distance(me, foe) > 2.25) {
        const d = distance(me, foe)
        act(g, 0.14, { mx: (foe.x - me.x) / d, mz: (foe.z - me.z) / d })
        continue
      }
      const code = requestedSpell(t) ?? (s === 'crossing' ? 'xb' : 'xy')
      const heavy = s === 'meteor' || (s === 'nova' && code === 'ya')
      act(g, heavy ? 1.12 : 0.09, { press: [...code] as Input['press'], light: !heavy, heavy })
      for (let j = 0; j < (heavy ? 40 : 24) && s === t.stage; j++) act(g, 1 / 30)
    }
    assert.deepEqual(visited, lessons)
    assert.equal(talks, chapters.length)
    assert.equal(g.phase, 'over')
    assert.equal(g.winner, 'me')
    assert.ok(g.time >= 115)
    assert.deepEqual(Object.keys(t.hits), ['water', 'steam', 'storm', 'meteor'])
  })
}

test('locked elements and stray shots cannot skip the early lessons', () => {
  const g = start()
  const me = g.actors[0]
  g.tutorial!.briefing = false
  assert.equal(act(g, 0.2, { dash: true, light: true, press: ['b'] }), 'move')
  assert.equal(me.casts, 0)
  g.tutorial!.stage = 'water'
  act(g, 0.06, { press: ['a', 'x', 'b'], ax: 1, light: true })
  assert.deepEqual(me.queue, ['x'])
  assert.equal(act(g, 1.5, { ax: 1 }), 'water')
  assert.equal(g.tutorial!.feedback, 'miss')
})

test('pre-mixing, dry hits and stale patches cannot count as two consecutive casts', () => {
  const g = chapter('steam')
  const t = g.tutorial!
  const cast = (press: Input['press']) => {
    act(g, 0.06, { press, light: true })
    act(g, 0.58)
  }
  cast(['x', 'b'])
  cast(['b', 'x'])
  assert.equal(t.stage, 'boil')
  cast(['b', 'x'])
  cast(['b'])
  assert.equal(t.count, 0)
  act(g, 4)
  cast(['x'])
  assert.equal(tutorialSpeed(t), 0.4)
  // The first drill runs in slow motion. Wait out the field in game time.
  act(g, (t.primedUntil - g.time) / tutorialSpeed(t) + 0.1)
  assert.equal(t.feedback, 'dry')
  assert.equal(t.primedUntil, 0)
  cast(['x'])
  cast(['b'])
  act(g, 0.3)
  assert.equal(t.count, 1)
  cast(['x'])
  assert.ok(t.primedUntil)
  assert.equal(tutorialSpeed(t), 1)
  retryChapter(g)
  assert.equal(t.stage, 'steam')
  assert.equal(t.hits.steam, undefined)
  assert.equal(t.primedUntil, 0)
  assert.equal(t.count, 0)
  assert.ok(t.briefing)
  assert.deepEqual(g.fields, [])
})

test('Meteor requires a fully charged rock to land', () => {
  const g = chapter('meteor')
  const t = g.tutorial!
  act(g, 0.25, { press: ['b', 'b', 'y'], heavy: true })
  act(g, 1.2)
  assert.equal(t.feedback, 'short')
  assert.equal(t.count, 0)
  act(g, 1.1, { press: ['y', 'b', 'b'], heavy: true })
  act(g, 0.35)
  assert.equal(t.count, 0)
  act(g, 0.6)
  assert.equal(t.count, 1)
})

test('Backfire must be cleared even after a training misfire', () => {
  const g = chapter('backfire')
  act(g, 0.05, { press: ['x', 'b', 'y'], heavy: true })
  assert.equal(act(g, 0.1), 'backfire')
  assert.equal(g.tutorial!.feedback, 'dud')
  assert.equal(g.actors[0].hp, g.actors[0].maxHp)
  act(g, 1)
  act(g, 0.1, { press: ['a', 'a', 'a', 'a'] })
  assert.equal(act(g, 0.05, { clear: true }), 'backfire')
  act(g, 0.1, { press: ['a', 'y', 'b'], light: true })
  assert.equal(act(g, 0.05, { clear: true, light: true }), 'nova')
  assert.equal(g.actors[0].attack, null)
})

test('Supernova needs a fresh Steam reaction and the two remaining colors on the next cast', () => {
  const g = chapter('backfire')
  const t = g.tutorial!
  const me = g.actors[0]
  const cast = (press: Input['press']) => {
    act(g, 0.08, { press, light: true })
    act(g, 0.9)
  }
  act(g, 0.1, { press: ['b', 'y', 'a'] })
  assert.equal(act(g, 0.05, { clear: true }), 'nova')
  cast(['x', 'b', 'y', 'a'])
  assert.equal(t.feedback, 'dud')
  cast(['x', 'b'])
  assert.equal(me.combo, undefined)
  assert.equal(requestedSpell(t), 'x')
  cast(['x'])
  assert.equal(requestedSpell(t), 'b')
  cast(['b'])
  assert.equal(me.combo, 'xb')
  assert.equal(requestedSpell(t), 'ya')
  act(g, me.comboUntil! - g.time + 0.1)
  assert.equal(t.feedback, 'dry')
  assert.equal(requestedSpell(t), 'x')
  cast(['x'])
  cast(['b'])
  cast(['a', 'y'])
  assert.equal(t.feedback, 'dry')
  assert.equal(me.combo, undefined)
  assert.equal(requestedSpell(t), 'x')
  cast(['x'])
  cast(['b'])
  act(g, 0.08, { press: ['a', 'y'], heavy: true })
  act(g, 1.1)
  assert.ok(t.completeFor)
  assert.ok(g.events.some((e) => e.kind === 'hit' && e.hazard === 'nova'))
})

test('the player’s radio choice determines the first enemy at the gate, including on retry', () => {
  const g = chapter('duel')
  for (const route of ['brutes', 'crowd'] as const) {
    retryChapter(g)
    act(g, 1)
    assert.equal(g.actors.length, 1)
    g.tutorial!.route = route
    g.tutorial!.briefing = false
    act(g, 0.02)
    assert.equal(g.actors[1].kind, route === 'brutes' ? 'brute' : 'grunt')
  }
})

test('the gate holds at 1 HP, dead enemies stay dead and the player must finish the last wave', () => {
  const g = chapter('duel')
  act(g, 0.02)
  const [me, first] = g.actors
  hurt(g, first.id, me, 500, 'x', 0, 0)
  assert.equal(me.hp, 1)
  hurt(g, me.id, first, 500, 'x', 0, 0)
  assert.equal(first.respawn, 0)
  for (let i = 0; i < 51; i++) act(g, 1)
  assert.equal(g.phase, 'playing')
  assert.ok(g.actors.length > 1 && g.actors.length <= 4)
  assert.ok(!g.actors.includes(first))
  for (const foe of g.actors.slice(1)) hurt(g, me.id, foe, 500, 'x', 0, 0)
  act(g, 0.1)
  assert.equal(g.phase, 'over')
})

for (const role of ['mage', 'ranger', 'warrior'] as const)
  test(`${role} can hit the Sentinel from wherever the footwork lessons end`, () => {
    for (let i = 0; i < 16; i++) {
      const g = createTutorial({ id: 'me', name: 'Me', role, skin: 0 }, i + 1)
      const t = g.tutorial!
      const [me] = g.actors
      t.briefing = false
      const run = { mx: Math.sin((i * Math.PI) / 8), mz: Math.cos((i * Math.PI) / 8) }
      const back = { mx: -run.mx, mz: -run.mz }
      // Pace out and back until the distance is covered, ending on the way out.
      for (let j = 0; j < 600 && t.stage === 'move'; j++) act(g, 1 / 30, j % 90 < 60 ? run : back)
      for (let j = 0; j < 400 && t.stage === 'dash'; j++) act(g, 1 / 30, { ...run, dash: !me.dashCd })
      assert.equal(t.stage, 'water')
      assert.ok(distance(me, g.actors[1]) <= lessonReach(role, 'water'))
      for (let shot = 0; shot < 2; shot++) {
        act(g, 1 / 30, { press: ['x'], light: true })
        for (let j = 0; j < 45 && !t.completeFor; j++) act(g, 1 / 30)
        if (!shot) assert.equal(t.count, 1, `first cast, heading ${i}`)
      }
      assert.ok(t.completeFor, `second cast, heading ${i}`)
    }
  })
