import { ecs } from '../src/ecs/world.ts'
import assert from 'node:assert/strict'
import { OrthographicCamera } from 'three'
import { test } from 'vite-plus/test'
import { cast } from '../src/combat.ts'
import { ImpactFrames } from '../src/impactFrames.ts'
import { createGame, step } from '../src/sim.ts'

const camera = new OrthographicCamera(-8, 8, 8, -8, 0.1, 20)
camera.position.z = 10
camera.updateMatrixWorld()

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
