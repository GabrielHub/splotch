import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { Vector3, type Bone } from 'three'
import { carved } from '../src/puppets.ts'

const kinds = [
  'bellows',
  'coil',
  'dollop',
  'drip',
  'gutter',
  'hellbox',
  'hush',
  'kingpin',
  'lampblack',
  'magpie',
  'monolith',
  'moth',
  'pan',
  'piggy',
  'thicket',
  'tidenote',
  'tideslime',
  'undertow',
  'verdict',
]

// A foot comes down on the frame it was due, so a step can be part of a stride
// further along.
const steps = ['drip', 'hellbox', 'kingpin', 'monolith']

// Where every joint is after three seconds of walking a curve, with a blow in
// the middle of it.
function walked(kind: string, hz: number) {
  const body = carved(kind)!
  body.root.scale.setScalar(2)
  for (let i = 1; i <= hz * 3; i++) {
    const t = i / hz
    body.root.position.set(Math.sin(t) * 2, 0, t)
    body.root.rotation.y = Math.sin(t * 0.7)
    body.animate(1 / hz, { speed: 2, hit: t > 1.2 && t < 1.35 ? 1 : 0 })
  }
  body.root.updateMatrixWorld(true)
  const at = new Map<string, Vector3>()
  body.root.traverse((o) => {
    if ((o as Bone).isBone) at.set(o.name, o.getWorldPosition(new Vector3()))
  })
  body.dispose()
  return at
}

test('a creature moves the same at 60 and 240 frames a second', () => {
  for (const kind of kinds) {
    const slow = walked(kind, 60),
      fast = walked(kind, 240)
    for (const [name, p] of slow) {
      assert.ok(Number.isFinite(p.x + p.y + p.z), `${kind} ${name}`)
      const gap = p.distanceTo(fast.get(name)!)
      assert.ok(gap < (steps.includes(kind) ? 1 : 0.05), `${kind} ${name} is ${gap.toFixed(2)} apart`)
    }
  }
})
