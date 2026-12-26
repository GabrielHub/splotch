import { ecs } from '../src/ecs/world.ts'
import assert from 'node:assert/strict'
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { test } from 'vite-plus/test'
import { cast } from '../src/combat.ts'
import { CameraKick, ImpactFrames, PRINT_SECONDS } from '../src/impactFrames.ts'
import { ImpactCamera } from '../src/impactCamera.ts'
import { STOP_SECONDS } from '../src/systems/hitStop.ts'
import { createGame, step } from '../src/sim.ts'
import { layout } from '../src/terrain.ts'

const camera = new OrthographicCamera(-8, 8, 8, -8, 0.1, 20)
camera.position.z = 10
camera.updateMatrixWorld()

test('camera impulse follows a visible hit, coalesces, settles and eases off on a shared screen', () => {
  const kick = new CameraKick()
  const view = camera.clone()
  const e = { ...meteor().find((event) => event.kind === 'hit')!, x: 0, y: 0, z: 0, dx: 1, dz: 0, value: 35 }
  const frame = (shared = false) => {
    view.position.copy(camera.position)
    kick.apply(view, 1 / 60, shared)
    // Across the blow the lens may only bump in towards the court.
    assert.ok(view.position.z <= camera.position.z)
    return view.position.x
  }
  kick.event(e, false, camera)
  kick.event({ ...e, small: true }, true, camera)
  kick.event({ ...e, x: 30 }, true, camera)
  assert.equal(frame(), 0)
  kick.event(e, true, camera)
  const first = frame()
  assert.ok(first < 0)
  for (let i = 0; i < 30; i++) kick.event(e, true, camera)
  kick.event({ ...e, dx: 0, dz: 1, value: 4 }, true, camera)
  assert.equal(frame(), first)
  kick.event(e, true, camera)
  assert.ok(Math.abs(frame(true)) < -first)
  for (let i = 0; i < 15; i++) frame()
  assert.equal(frame(), 0)
  kick.event(e, true, camera)
  kick.clear()
  assert.equal(frame(), 0)
})

function meteor(multiple = false) {
  const g = createGame('training', [{ id: 'p1', name: 'Mage', role: 'mage', skin: 0 }])
  const mage = g.actors[0]
  if (!multiple) ecs(g).remove(g.actors.slice(2))
  g.actors[1].hp = 1
  mage.attack = 'heavy'
  mage.queue = ['b', 'b', 'y']
  mage.charge = 1
  mage.range = mage.z - g.actors[1].z
  mage.dz = -1
  cast(g, mage, 'heavy')
  for (let i = 0; i < 90 && g.hazards.length; i++) step(g, {}, 1 / 60)
  return g.events
}

test('the rays track the blast center even when the strongest damage is on its edge', () => {
  const events = meteor(true)
  assert.ok(events.some((e) => e.kind === 'hit' && e.x !== 0 && e.value! > 1))
  const frame = new ImpactFrames()
  frame.events(events)
  frame.update(1 / 60, camera, true)
  assert.ok(frame.root.visible)
  assert.equal(frame.root.material.uniforms.center.value.x, 0.5)
})

test('a charged KO still prints at one HP and a barrage cannot hold the frame open', () => {
  const events = meteor()
  const frame = new ImpactFrames()
  assert.equal(events.find((e) => e.kind === 'hit')?.value, 1)
  frame.events(events)
  frame.update(1 / 30, camera, true)
  assert.ok(frame.root.visible)
  for (let i = 0; i < 15; i++) {
    frame.events(events)
    frame.update(1 / 30, camera, true)
  }
  assert.equal(frame.root.visible, false)
  frame.update(1, camera, true)
  frame.events(events)
  frame.update(1 / 30, camera, true)
  assert.ok(frame.root.visible)
})

test('only a visible enemy hit can trigger an impact frame and disabling clears the queue', () => {
  const events = meteor()
  const hit = events.find((e) => e.kind === 'hit')!
  const strong = { ...hit, value: 75 }
  const frame = new ImpactFrames()
  for (const batch of [
    events.filter((e) => e.kind !== 'hit'),
    [hit],
    [{ ...strong, friendly: true }],
    [{ ...strong, x: 50 }],
  ]) {
    frame.events(batch)
    frame.update(1 / 60, camera, true)
    assert.equal(frame.root.visible, false)
  }
  frame.events([strong])
  frame.update(1 / 60, camera, false)
  frame.update(1 / 60, camera, true)
  assert.equal(frame.root.visible, false)
  frame.events([strong])
  frame.update(1 / 60, camera, true)
  assert.ok(frame.root.visible)
  frame.clear()
  assert.equal(frame.root.visible, false)
})

function knockout() {
  const g = createGame('pvp', [
    { id: 'one', name: 'Red', role: 'mage', skin: 0 },
    { id: 'two', name: 'Blue', role: 'warrior', skin: 1 },
  ])
  const hit = {
    kind: 'ko' as const,
    owner: 'one',
    target: 'two',
    spell: 'bby' as const,
    x: 0,
    y: 1,
    z: 0,
    dx: 0,
    dz: 1,
    left: STOP_SECONDS.ko,
    duration: STOP_SECONDS.ko,
  }
  g.hitStop = hit
  const focus = new Vector3(3, 0, 2)
  const court = new PerspectiveCamera(43, 16 / 9, 0.1, 235)
  court.position.set(3, 17, 13)
  court.lookAt(focus)
  court.updateMatrixWorld()
  return { g, hit, court }
}

test('the shot starts on the court, holds the subject, and settles before controls resume', () => {
  for (const aspect of [9 / 16, 16 / 9]) {
    for (const kind of ['ko', 'combo', 'smash'] as const) {
      const { g, hit, court } = knockout()
      const duration = STOP_SECONDS[kind]
      court.aspect = aspect
      court.updateProjectionMatrix()
      const cut = new ImpactCamera()
      const view = court.clone()
      const subject = new Vector3(hit.x, hit.y, hit.z)
      const start = subject.clone().project(court)
      let previous = start,
        size = 1,
        close = 0,
        largest = 1,
        drift = 0
      for (let frame = 0; frame <= duration * 60; frame++) {
        const age = frame / 60
        g.hitStop = { ...hit, kind, duration, left: duration - age }
        view.copy(court)
        cut.apply(g, view, 1 / 60, false, false)
        view.updateMatrixWorld()
        assert.deepEqual(cut.aim?.matrixWorld, court.matrixWorld)
        if (age < PRINT_SECONDS || duration - age < 0.065)
          assert.deepEqual(view.matrixWorld, court.matrixWorld)
        const point = subject.clone().project(view)
        const zoom = subject.distanceTo(court.position) / subject.distanceTo(view.position)
        largest = Math.max(largest, zoom)
        // Measure what the player sees, including the first and last frames.
        assert.ok(point.distanceTo(previous) < 0.055, kind + ' panned too fast')
        assert.ok(Math.abs(Math.log(zoom / size)) < 0.075, kind + ' zoomed too fast')
        previous = point
        size = zoom
        if (cut.strength > 0.99) {
          close++
          drift += cut.burst
          for (const y of [0, 1, 2.4]) {
            const p = new Vector3(hit.x, y, hit.z).project(view)
            assert.ok(Math.abs(p.x) < 0.85 && Math.abs(p.y) < 0.85 && Math.abs(p.z) < 1)
          }
        }
      }
      if (kind === 'smash') assert.ok(largest > 1 && largest < 1.2)
      else {
        assert.ok(largest > 1.5)
        assert.ok(close >= 15)
        assert.ok(drift > 0 && drift < 0.05)
      }
      g.hitStop = undefined
      cut.apply(g, view, 1 / 60, false, false)
      assert.equal(cut.aim, undefined)
    }
  }
})

test('the lens drifts through the hold, leaving extra room for couch play', () => {
  const { g, hit, court } = knockout()
  const at = (t: number, shared = false) => {
    hit.left = hit.duration * (1 - t)
    const view = court.clone()
    new ImpactCamera().apply(g, view, 1 / 60, false, shared)
    return view.position
  }
  assert.ok(at(0.41).distanceTo(at(0.55)) > 0.35)
  assert.ok(at(0.5, true).length() > at(0.5).length())
})

test('an intact gate in both camera paths calls for an overhead shot', () => {
  const { g, hit, court } = knockout()
  hit.left = hit.duration / 2
  const gate = layout(g).walls.find((b) => b.z > 8)!
  hit.x = gate.x
  hit.z = gate.z - 1.5
  hit.dx = 1
  hit.dz = 0
  const view = court.clone()
  new ImpactCamera().apply(g, view, 1 / 60, false, false)
  assert.ok(view.position.y > gate.h && view.position.z < gate.z)
  g.damage[gate.id] = gate.hp
  view.copy(court)
  new ImpactCamera().apply(g, view, 1 / 60, false, false)
  assert.ok(view.position.z > gate.z)
})

test('room snapshots advance one print, with no second flash on a late join or stale packet', () => {
  const { g, hit, court } = knockout()
  const cut = new ImpactCamera()
  const frame = new ImpactFrames()
  function draw(left: number) {
    const view = court.clone()
    g.hitStop = { ...hit, left }
    cut.apply(g, view, 1 / 60, true, false)
    view.updateMatrixWorld()
    frame.update(1 / 60, view, true, cut)
    return view.position
  }
  const start = draw(hit.duration)
  const u = frame.root.material.uniforms
  assert.equal(u.elapsed.value, 0)
  assert.deepEqual(draw(hit.duration), start)
  for (let i = 0; i < 18; i++) draw(hit.duration - Math.floor(i / 3) * 0.05)
  const moving = draw(hit.duration - 0.3)
  assert.ok(draw(hit.duration - 0.3).distanceTo(moving) > 0)
  assert.ok(u.elapsed.value > 0.2)
  assert.ok(u.stroke.value > 0)
  const stalled = draw(hit.duration - 0.3)
  for (let i = 0; i < 10; i++) assert.ok(draw(hit.duration - 0.3).distanceTo(stalled) < 1e-5)
  cut.clear()
  frame.clear()
  draw(0.2)
  assert.ok(u.elapsed.value > 0.2)
  assert.ok(u.stroke.value > 0 && u.stroke.value < 1)
  frame.update(1 / 60, court, false, cut)
  assert.equal(frame.root.visible, false)
})

test('the orbit unwinds before the pullback and the HUD follows the fighter home', () => {
  for (const kind of ['combo', 'ko'] as const) {
    const { g, hit, court } = knockout()
    const duration = STOP_SECONDS[kind]
    const cut = new ImpactCamera()
    const view = court.clone()
    let yaw = 0
    let peak = 0
    let priorHUD = 1
    let shutter = 0
    const frames = new ImpactFrames()
    for (let i = 0; i <= duration * 60; i++) {
      const age = i / 60
      const left = duration - age
      g.hitStop = { ...hit, kind, left, duration }
      view.copy(court)
      cut.apply(g, view, 1 / 60, false, false)
      view.updateMatrixWorld()
      frames.update(1 / 60, view, true, cut)
      const forward = view.getWorldDirection(new Vector3())
      const turn = Math.abs(Math.atan2(forward.x, -forward.z))
      peak = Math.max(turn, peak)
      if (age >= duration * 0.44) assert.ok(turn <= yaw + 1e-6)
      yaw = turn
      if (age >= 0.18 && left >= 0.24) assert.equal(cut.hud, 0)
      if (age === 0 || left < 0.02) assert.equal(cut.hud, 1)
      assert.ok(Math.abs(cut.hud - priorHUD) < 0.15)
      priorHUD = cut.hud
      const blur = frames.root.material.uniforms.shutter.value
      if (cut.strength === 0 || cut.strength === 1) assert.equal(blur, 0)
      if (blur > 0) shutter++
      if (left < 0.01) assert.ok(cut.burst > 0.9 / 60)
    }
    assert.ok(peak > 0.25 && yaw < 1e-6)
    assert.ok(shutter > 20)
  }
})

test('the scene follows the incoming camera and skips the exposure on a busy device', () => {
  const { g, hit, court } = knockout()
  const cut = new ImpactCamera()
  const frames = new ImpactFrames()
  const point = new Vector3(hit.x, hit.y, hit.z)
  const draw = (age: number, full = true) => {
    const view = court.clone()
    hit.left = hit.duration - age
    cut.apply(g, view, 1 / 60, false, false)
    view.updateMatrixWorld()
    frames.update(1 / 60, view, true, cut, full)
    return point.clone().project(view)
  }
  const u = frames.root.material.uniforms
  draw(0)
  for (let i = 1; i < 20; i++) draw(i / 60)
  const first = draw(20 / 60)
  const next = draw(21 / 60)
  assert.ok(u.shutter.value > 0)
  assert.ok(Math.abs(next.z - u.depth.value) < 1e-6)
  assert.ok(next.applyMatrix4(u.previous.value).distanceTo(first) < 1e-6)
  draw(22 / 60, false)
  assert.equal(u.shutter.value, 0)
  assert.ok(u.stroke.value > 0)
})

test('a late packet uses the remaining print and a gap catches up without a jump', () => {
  const { g, hit, court } = knockout()
  const cut = new ImpactCamera()
  const frame = new ImpactFrames()
  const draw = (age: number) => {
    const view = court.clone()
    hit.left = hit.duration - age
    cut.apply(g, view, 1 / 60, true, false)
    view.updateMatrixWorld()
    frame.update(1 / 60, view, true, cut)
    return cut.strength
  }
  draw(0.05)
  assert.ok(Math.abs(frame.root.material.uniforms.elapsed.value - 0.05) < 1e-6)
  for (let i = 1; i <= 18; i++) draw(0.05 + Math.floor(i / 3) * 0.05)
  const before = cut.strength
  const after = draw(0.5)
  assert.ok(after > before && after - before < 0.06)
  for (let i = 1; i <= 16; i++) draw(0.5 + i / 60)
  assert.equal(cut.strength, 1)
  assert.equal(cut.hud, 0)
})
