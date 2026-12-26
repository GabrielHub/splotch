import assert from 'node:assert/strict'
import * as T from 'three'
import { test } from 'vite-plus/test'
import { Glow } from '../src/glow.ts'
import { GLOWING } from '../src/layers.ts'
import { castFrom, type Renderer } from '../src/passes.ts'

function stage() {
  const scene = new T.Scene()
  const background = (scene.background = new T.Color())
  const camera = new T.PerspectiveCamera()
  const spell = new T.Object3D()
  const passes: { scene: T.Object3D; layers: number; overlay: boolean }[] = []
  let target: T.RenderTarget | null = null
  const sun = new T.DirectionalLight()
  castFrom(sun)
  let failing = false
  const glow = new Glow()
  const renderer = {
    domElement: { width: 1600, height: 900 },
    getRenderTarget: () => target,
    setRenderTarget: (next: T.RenderTarget | null) => (target = next),
    getClearColor: (c: T.Color) => c.set(0x123456),
    getClearAlpha: () => 1,
    setClearColor: () => {},
    render: (s: T.Object3D, c: T.Camera) => {
      passes.push({ scene: s, layers: c.layers.mask, overlay: glow.root.visible })
      // The halo borrows the shadows of the main picture.
      assert.equal(sun.shadow.autoUpdate, false)
      if (failing) throw new Error('interrupted')
    },
  } as unknown as Renderer
  return {
    glow,
    spell,
    passes,
    fail: () => (failing = true),
    draw: (high = true) => glow.render(renderer, scene, camera, [spell], high),
    restored() {
      assert.equal(target, null)
      assert.equal(scene.background, background)
      assert.equal(sun.shadow.autoUpdate, true)
      assert.equal(camera.layers.mask, 1)
    },
  }
}

test('a quiet court and reduced effects skip every glow pass', () => {
  const { glow, spell, passes, draw } = stage()
  spell.visible = false
  draw()
  assert.equal(glow.root.visible, false)
  spell.visible = true
  draw(false)
  assert.equal(glow.root.visible, false)
  assert.equal(passes.length, 0)
})

test('only glowing layers feed the halo and the main pass gets its state back', () => {
  const { glow, passes, draw, fail, restored } = stage()
  draw()
  assert.equal(passes[0].layers, 1 << GLOWING)
  assert.equal(passes.length, 5)
  assert.ok(passes.every((p) => !p.overlay))
  assert.ok(glow.root.visible)
  restored()
  fail()
  assert.throws(() => draw(), /interrupted/)
  restored()
})
