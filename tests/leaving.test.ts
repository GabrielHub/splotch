import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { test, vi } from 'vite-plus/test'

test('the menu is drawn without the lens of a shot that was left halfway', async () => {
  vi.stubGlobal('innerWidth', 1920)
  vi.stubGlobal('innerHeight', 1080)
  vi.stubGlobal('devicePixelRatio', 1)
  vi.stubGlobal('location', { search: '' })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener() {} })
  const { World } = await import('../src/world.ts')
  // The parts of a world that sizing it touches, without a graphics card.
  const camera = new PerspectiveCamera(43, 16 / 9)
  const world = Object.assign(Object.create(World.prototype) as object, {
    camera,
    lineup: [],
    plane: {},
    playing: false,
    resolution: { fit: () => 1, sharpest: 1 },
    picture: { fit() {} },
  })
  camera.zoom = 1.43
  World.prototype.resize.call(world as never)
  assert.equal(camera.zoom, 1)
  vi.unstubAllGlobals()
})
