import { ecs } from '../src/ecs/world.ts'
import assert from 'node:assert/strict'
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { test } from 'vite-plus/test'
import { cast } from '../src/combat.ts'
import { CameraKick, ImpactFrames } from '../src/impactFrames.ts'
import { ImpactCamera } from '../src/impactCamera.ts'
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
    left: 0.5,
    duration: 0.5,
  }
  g.hitStop = hit
  const focus = new Vector3(3, 0, 2)
  const court = new PerspectiveCamera(43, 16 / 9, 0.1, 235)
  court.position.set(3, 17, 13)
  court.lookAt(focus)
  court.updateMatrixWorld()
  return { g, hit, focus, court }
}

test('a finishing cut swings around the blow, preserves aim and hands the view back before play resumes', () => {
  for (const aspect of [9 / 16, 16 / 9]) {
    const { g, hit, focus, court } = knockout()
    court.aspect = aspect
    court.updateProjectionMatrix()
    const cut = new ImpactCamera()
    const view = court.clone()
    const at = (left: number, shared = false) => {
      hit.left = left
      view.copy(court)
      cut.apply(g, view, focus, 1 / 60, false, shared)
      view.updateMatrixWorld()
      assert.deepEqual(cut.aim?.matrixWorld, court.matrixWorld)
      for (const y of [0, 1, 2.4]) {
        const p = new Vector3(hit.x, y, hit.z).project(view)
        assert.ok(Math.abs(p.x) < 0.85 && Math.abs(p.y) < 0.85 && Math.abs(p.z) < 1)
      }
      return view.position.clone()
    }
    const first = at(0.5)
    assert.ok(first.length() < court.position.length() * 0.65)
    assert.ok(at(0.5, true).length() > first.length())
    assert.ok(at(0.3).distanceTo(first) > 0.4)
    assert.ok(cut.burst > 0 && cut.burst < 0.1)
    assert.ok(at(0.001).distanceTo(court.position) < 0.01)
    assert.equal(cut.burst, 0)
    g.hitStop = undefined
    cut.apply(g, view, focus, 1 / 60, false, false)
    assert.equal(cut.aim, undefined)
  }
})

test('an intact gate in both camera paths calls for an overhead shot', () => {
  const { g, hit, focus, court } = knockout()
  const gate = layout(g).walls.find((b) => b.z > 8)!
  hit.x = gate.x
  hit.z = gate.z - 1.5
  hit.dx = 1
  hit.dz = 0
  const view = court.clone()
  new ImpactCamera().apply(g, view, focus, 1 / 60, false, false)
  assert.ok(view.position.y > gate.h && view.position.z < gate.z)
  g.damage[gate.id] = gate.hp
  view.copy(court)
  new ImpactCamera().apply(g, view, focus, 1 / 60, false, false)
  assert.ok(view.position.z > gate.z)
})

test('room snapshots advance one print, with no second flash on a late join or stale packet', () => {
  const { g, hit, focus, court } = knockout()
  const cut = new ImpactCamera()
  const frame = new ImpactFrames()
  function draw(left: number) {
    const view = court.clone()
    g.hitStop = { ...hit, left }
    cut.apply(g, view, focus, 1 / 60, true, false)
    view.updateMatrixWorld()
    frame.update(1 / 60, view, true, cut)
    return view.position
  }
  const start = draw(0.5)
  const u = frame.root.material.uniforms
  assert.equal(u.elapsed.value, 0)
  assert.ok(draw(0.5).distanceTo(start) > 0)
  for (let i = 0; i < 12; i++) draw(0.5 - Math.floor(i / 3) * 0.05)
  assert.ok(u.elapsed.value > 0.2)
  assert.equal(u.stroke.value, 1)
  cut.clear()
  frame.clear()
  draw(0.2)
  assert.ok(u.elapsed.value > 0.2)
  assert.ok(u.stroke.value > 0 && u.stroke.value < 1)
  frame.update(1 / 60, court, false, cut)
  assert.equal(frame.root.visible, false)
})
