import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { Pulsebeat, buzz, cue, release, strain } from '../src/haptics.ts'
import { HitHold } from '../src/hitHold.ts'
import type { Game, GameEvent } from '../src/model.ts'
import { Buzzer, Motors, type Feel } from '../src/motors.ts'
import { TOUCHDOWN } from '../src/systems/tower.ts'

const tick = 1 / 60
const run = (hold: HitHold, body: { x: number; z: number }, frames: number, vx = 0) => {
  let drawn = 0
  for (let i = 0; i < frames; i++) {
    hold.restore(body)
    body.x += vx * tick
    drawn += hold.update(tick, vx * tick, 0)
    hold.place(body)
  }
  return drawn
}

test('a struck body holds its pose and place, then catches up exactly', () => {
  const hold = new HitHold()
  const body = { x: 0, z: 0 }
  hold.hit(30, 1, 0, 1)
  assert.ok(run(hold, body, 3, 6) < 0.5)
  assert.ok(Math.abs(body.x) < 0.1, 'still at the point of contact')
  assert.ok(run(hold, body, 30, 6) > 25)
  hold.restore(body)
  assert.ok(Math.abs(body.x - 33 * tick * 6) < 1e-6)
})

test('heavy bodies and the local fighter keep their place, and streams of hits do not stack', () => {
  const hold = new HitHold()
  const body = { x: 0, z: 0 }
  hold.hit(40, 1, 0, 0)
  run(hold, body, 2, 6)
  assert.ok(Math.abs(body.x - 0.2) < 1e-9)
  let slowed = 0
  const stream = new HitHold()
  for (let i = 0; i < 60; i++) {
    if (i % 3 === 0) stream.hit(8, 1, 0, 1)
    if (stream.update(tick, 0, 0) < 1) slowed++
  }
  assert.ok(slowed < 20, String(slowed))
})

const peak = (f: Feel) => Math.max(...f.pulses.map((p) => p.low + 0.6 * p.high))
const near = { id: 'me', hp: 100, maxHp: 100, x: 0, z: 0 }
const crowd = { actors: [near] } as unknown as Pick<Game, 'actors'>
const event = (e: Partial<GameEvent>) => ({ x: 0, z: 0, r: 1, spell: 'b', ...e }) as GameEvent

test('a pad tells a blow taken from one given, and one element from another', () => {
  const e = event({ kind: 'hit', target: 'me', owner: 'foe', value: 30 })
  const taken = buzz(e, 'me', crowd)!
  assert.ok(peak(taken) > peak(buzz({ ...e, target: 'foe', owner: 'me' }, 'me', crowd)!))
  assert.equal(buzz({ ...e, target: 'other' }, 'me', crowd), undefined)
  const shapes = (['x', 'b', 'y', 'a'] as const).map((k) => JSON.stringify(release(k, true, 1).pulses))
  assert.equal(new Set(shapes).size, 4)
  assert.ok(release('by', true).pulses.length > release('b', true).pulses.length, 'a mix plays each part')
})

test('a boss carries further than a blast, and neither reaches the knocked out', () => {
  const at = (kind: 'slam' | 'impact') => buzz(event({ kind, x: 11, heavy: true, r: 1 }), 'me', crowd)
  assert.ok(at('slam'))
  assert.equal(at('impact'), undefined)
  const down = { actors: [{ ...near, hp: 0 }] } as unknown as Pick<Game, 'actors'>
  assert.equal(buzz(event({ kind: 'slam' }), 'me', down), undefined)
})

// A pad that keeps what it was told.
function pad(effects = ['dual-rumble', 'trigger-rumble']) {
  const sent: {
    type: string
    at: number
    duration: number
    strongMagnitude: number
    rightTrigger?: number
  }[] = []
  let now = 0
  return {
    sent,
    stops: 0,
    effects,
    playEffect(type: string, params: object) {
      sent.push({ type, at: now, ...params } as (typeof sent)[number])
      return Promise.resolve('complete')
    },
    reset() {
      this.stops++
      return Promise.resolve('complete')
    },
    run(motors: Motors, from: number, to: number, each?: () => void) {
      for (now = from; now < to; now += 16) {
        each?.call(null)
        motors.drive(this, now, 'full')
      }
    },
  }
}

test('one pulse is one effect of its own length, and a pattern keeps its rests', () => {
  const motors = new Motors()
  const one = pad()
  motors.play({ rank: 2, pulses: [{ at: 0, ms: 120, low: 0.5, high: 0 }] }, 0)
  one.run(motors, 0, 400)
  assert.deepEqual(
    one.sent.map((s) => s.duration),
    [120],
  )
  const drums = pad()
  motors.play(cue('boss'), 1000)
  drums.run(motors, 1000, 2400)
  assert.equal(drums.sent.length, 3)
  assert.ok(drums.sent[0].at + drums.sent[0].duration < drums.sent[1].at)
})

test('a slow frame delays a pulse instead of eating it', () => {
  const motors = new Motors()
  const p = pad()
  motors.play(cue('charged'), 0)
  motors.drive(p, 90, 'full')
  assert.equal(p.sent[0].duration, 50)
})

test('a blow lands on top of a held charge, which then carries on', () => {
  const motors = new Motors()
  const p = pad()
  let now = 0
  p.run(motors, 0, 600, () => {
    motors.hold(strain(0.5, true), now)
    if (now === 160) motors.play({ rank: 2, pulses: [{ at: 0, ms: 100, low: 0.9, high: 0 }] }, now)
    now += 16
  })
  const loud = p.sent.findIndex((s) => s.strongMagnitude > 0.8)
  assert.equal(p.sent[loud].at, 160)
  assert.ok(p.sent.slice(loud + 1).some((s) => s.strongMagnitude < 0.3 && s.rightTrigger! > 0.1))
  // A steady level is renewed only as it runs out.
  assert.ok(p.sent.length < 14, String(p.sent.length))
})

test('a crowd of small hits fades into the background, a blow does not', () => {
  const motors = new Motors()
  const hit: Feel = { rank: 1, pulses: [{ at: 0, ms: 45, low: 0.3, high: 0.2 }] }
  const first = (motors.play(hit, 0), motors.sample(1).out[0])
  for (let t = 60; t < 1500; t += 60) {
    motors.play(hit, t)
    motors.sample(t)
  }
  assert.ok(motors.sample(1441).out[0] < first * 0.6)
  motors.play({ rank: 2, pulses: hit.pulses }, 1500)
  assert.ok(motors.sample(1501).out[0] >= first)
})

test('a pad without trigger motors gets the plain effect, and stopping is immediate', () => {
  const motors = new Motors()
  const p = pad(['dual-rumble'])
  motors.play(cue('death'), 0)
  motors.drive(p, 0, 'light')
  assert.equal(p.sent[0].type, 'dual-rumble')
  assert.ok(p.sent[0].strongMagnitude < 0.6)
  motors.clear(p)
  assert.equal(p.stops, 1)
  motors.drive(p, 420, 'full')
  assert.equal(p.sent.length, 1)
})

test('on a phone a tap never cuts off a blow', () => {
  const sent: number[][] = []
  const phone = new Buzzer((x) => sent.push(x))
  phone.play(cue('death'), 0, 'full')
  phone.play(cue('mix'), 50, 'full')
  assert.equal(sent.length, 1)
  phone.play(cue('mix'), 500, 'full')
  phone.play(cue('mix'), 520, 'off')
  assert.equal(sent.length, 2)
})

test('a full charge, a landing boss and low health are each felt once', () => {
  const beat = new Pulsebeat()
  const me = { ...near, role: 'mage', queue: ['b'], attack: 'heavy', charge: 0.5 }
  const game = { mode: 'horde', phase: 'playing', wave: 5, time: 0.1, timer: 0, actors: [me] }
  const felt = () => beat.update(game as unknown as Game, 'me').feels.length
  assert.equal(felt(), 0)
  me.charge = 1
  assert.deepEqual([felt(), felt()], [1, 0])
  me.hp = 10
  game.time = 1
  assert.deepEqual([felt(), felt()], [1, 0])
  me.hp = 100
  game.phase = 'intro'
  game.timer = TOUCHDOWN + 0.01
  assert.equal(felt(), 0)
  game.timer -= 0.02
  assert.deepEqual([felt(), felt()], [1, 0])
})
