import assert from 'node:assert/strict'
import * as T from 'three'
import { test } from 'vite-plus/test'
import type { Field } from '../src/model.ts'
import { inView } from '../src/puppetBounds.ts'
import { WaterMirror } from '../src/waterMirror.ts'
import { SpellLights } from '../src/spellLights.ts'

test('fog and pools share lights and retire expired flashes', () => {
  const lights = new SpellLights()
  const light = new T.PointLight(0xffce01, 22)
  light.position.set(6, 2, 3)
  lights.update([light])
  assert.deepEqual(lights.uniforms.sources.value[0].toArray(), [6, 2, 3, 22])
  assert.ok(lights.active)
  lights.update([])
  assert.equal(lights.uniforms.sources.value[0].w, 0)
  assert.equal(lights.active, false)
})

function puppet(x: number, z: number) {
  const root = new T.Group()
  root.position.set(x, 0, z)
  return { hero: { root }, dead: 0 }
}

test('puppet bounds allow for scale, shadow padding and detached pieces', () => {
  const camera = new T.OrthographicCamera(-5, 5, 5, -5, 0.1, 20)
  const view = new T.Frustum().setFromProjectionMatrix(camera.projectionMatrix)
  const p = puppet(9, -4)
  assert.equal(inView(view, p), false)
  assert.ok(inView(view, p, 2))
  p.hero.root.scale.setScalar(2)
  assert.ok(inView(view, p))
  p.hero.root.position.x = 40
  assert.equal(inView(view, p), false)
  p.dead = 1
  assert.ok(inView(view, p))
})

test('only the mirror pass hides fighters outside the projected water and restores them on failure', () => {
  const water: Field = {
    id: 1,
    x: 6,
    z: 3,
    r: 1.4,
    kind: 'water',
    time: 0,
    life: 1,
    duration: 2,
    color: '#00c9ff',
    spell: 'x',
    owner: 'p1',
  }
  const mirror = new WaterMirror()
  const camera = new T.PerspectiveCamera(43, 16 / 9, 0.1, 235)
  camera.position.set(0, 17, 11)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const scene = new T.Scene()
  const background = (scene.background = new T.Color())
  const paving = new T.Texture()
  const cast = [puppet(6, 3), puppet(-6, -3), puppet(6, 3)]
  cast[2].hero.root.visible = false
  const visible = () => cast.map((p) => p.hero.root.visible)
  let target: T.WebGLRenderTarget | null = null
  const draws: boolean[][] = []
  const renderer = {
    domElement: { width: 1600, height: 900 },
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => target,
    setRenderTarget: (next: T.WebGLRenderTarget | null) => {
      target = next
    },
    render: () => {
      draws.push(visible())
      if (draws.length === 2) throw new Error('interrupted')
    },
  } as unknown as T.WebGLRenderer
  const draw = (field: Field, high = true) =>
    mirror.render(renderer, scene, camera, [field], paving, high, cast)
  draw(water)
  assert.deepEqual(draws, [[true, false, false]])
  assert.deepEqual(visible(), [true, true, false])
  assert.ok(mirror.uniforms.reflection.value)
  draw(water, false)
  assert.equal(mirror.uniforms.reflection.value, null)
  draw({ ...water, x: 100 })
  draw({ ...water, kind: 'fire' })
  assert.equal(draws.length, 1)
  assert.throws(() => draw({ ...water, kind: 'storm', x: -6, z: -3 }), /interrupted/)
  assert.deepEqual(draws[1], [false, true, false])
  assert.deepEqual(visible(), [true, true, false])
  assert.equal(target, null)
  assert.equal(renderer.shadowMap.autoUpdate, true)
  assert.equal(scene.background, background)
})
