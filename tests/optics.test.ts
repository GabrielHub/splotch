import assert from 'node:assert/strict'
import { afterEach, test } from 'vite-plus/test'
import { CanvasTarget } from 'three/webgpu'
import { PerspectiveCamera, Vector3 } from 'three'
import { ImpactCamera } from '../src/impactCamera.ts'
import { looks, setLook } from '../src/looks.ts'
import type { Game, HitStop, Player } from '../src/model.ts'
import { film, fovOf, GLASS, Lens, lengthOf, NORMAL, over, PORTRAIT, spread } from '../src/optics.ts'
import type { Renderer } from '../src/passes.ts'
import { Picture } from '../src/picture.ts'
import { bossWave, jump } from '../src/lab/sim.ts'
import { createGame, step } from '../src/sim.ts'
import { Director } from '../src/stagecraft/director.ts'
import { ENTRANCE } from '../src/systems/tower.ts'

const before = looks().map(({ name, on, amount }) => ({ name, on, amount }))
afterEach(() => before.forEach(({ name, on, amount }) => setLook(name, { on, amount })))

test('a longer lens sees less, and the usual one sees what a fight does', () => {
  assert.ok(Math.abs(fovOf(NORMAL) - 43) < 1e-9)
  for (const fov of [20, 43, 80]) assert.ok(Math.abs(fovOf(lengthOf(fov)) - fov) < 1e-9)
  assert.ok(fovOf(PORTRAIT) < 43)
})

test('a longer or a wider open lens throws more out of focus, and so does coming closer', () => {
  const usual = spread(GLASS, 10)
  assert.ok(spread({ ...GLASS, mm: PORTRAIT }, 10) > usual * 2)
  assert.ok(Math.abs(spread({ ...GLASS, stop: GLASS.stop * 2 }, 10) - usual / 2) < 1e-9)
  assert.ok(spread(GLASS, 5) > usual)
})

test('film that suits the lens changes nothing, and twice as quick a film is a step brighter', () => {
  const small = { ...GLASS, stop: 2.8 }
  assert.ok(Math.abs(film(GLASS) - 100) < 1e-9)
  // Two whole stops down lets in a quarter of the light.
  assert.ok(Math.abs(film(small) - 1600) < 1e-6)
  assert.equal(over(small), 0)
  assert.ok(Math.abs(over({ ...small, iso: film(small) })) < 1e-9)
  assert.ok(Math.abs(over({ ...small, iso: 2 * film(small) }) - 1) < 1e-9)
})

function stage(webgpu = true) {
  const page = new CanvasTarget({ width: 1, height: 1 } as HTMLCanvasElement)
  let target = page
  const renderer = {
    backend: { isWebGPUBackend: webgpu, parameters: {} },
    getCanvasTarget: () => target,
    setCanvasTarget: (next: CanvasTarget) => (target = next),
    setPixelRatio: (ratio: number) => target.setPixelRatio(ratio),
    setSize: (w: number, h: number) => target.setSize(w, h, false),
  }
  const picture = new Picture(renderer as unknown as Renderer)
  picture.fit(1280, 720, 1, 1, true)
  return { picture, held: () => target !== page, width: () => target.domElement.width }
}

test('a fight goes straight to the canvas, and only a shot is held back for its lens', () => {
  const { picture, held, width } = stage()
  const lens = new Lens()
  picture.begin()
  assert.equal(held(), false)
  picture.begin(lens)
  assert.ok(held())
  assert.equal(width(), 1280)
  picture.begin()
  assert.equal(held(), false)
  setLook('bokeh', { on: false })
  setLook('shutter', { on: false })
  picture.begin(lens)
  assert.equal(held(), false)
})

test('the fallback has no lens to hold a shot back for', () => {
  const { picture, held } = stage(false)
  picture.begin(new Lens())
  assert.equal(held(), false)
})

const player = (id: string): Player => ({ id, name: id, skin: 0, role: 'mage' })
// How tall the struck fighter is on the picture in the middle of a close-up.
function closeUp() {
  const game: Game = createGame('pvp', [player('a'), player('b')], 1)
  const [a, b] = game.actors
  Object.assign(a, { x: -1.2, y: 0, z: 1.5 })
  Object.assign(b, { x: 1.3, y: 0, z: 0.6 })
  game.phase = 'playing'
  const hit: HitStop = {
    left: 0.95,
    duration: 1.75,
    kind: 'ko',
    power: 90,
    spell: 'b',
    x: b.x,
    y: 1,
    z: b.z,
    dx: 0.94,
    dz: -0.34,
    owner: a.id,
    target: b.id,
  }
  game.hitStop = hit
  const camera = new PerspectiveCamera(43, 16 / 9, 0.1, 235)
  camera.position.set(0, 17, 13)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const cut = new ImpactCamera()
  cut.apply(game, camera, 1 / 60, false, false)
  camera.zoom = cut.long
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  const [low, high] = [0, 2].map((y) => new Vector3(b.x, y, b.z).project(camera).y)
  return { cut, tall: high - low, far: camera.position.distanceTo(cut.focus) }
}

test('the lens of a close-up steps back and leaves the struck fighter as big', () => {
  const long = closeUp()
  assert.ok(long.cut.long > 1.3)
  setLook('lenses', { on: false })
  const plain = closeUp()
  assert.equal(plain.cut.long, 1)
  assert.ok(long.far > plain.far * 1.3)
  assert.ok(Math.abs(long.tall / plain.tall - 1) < 0.06)
})

test('a shot of a boss steps back for a long lens, and keeps the boss as big and in focus', () => {
  const game = createGame('horde', [player('p')], 7)
  jump(game, bossWave(game, 'hellbox'))
  step(game, {}, 1 / 60)
  game.timer = ENTRANCE - 3.6
  const film = () => {
    const director = new Director()
    director.update(1 / 60, game, false, false)
    const { eye, look, glass, focus, body } = director.stage
    assert.ok(Math.hypot(focus.x - body.x, focus.z - body.z) < 1e-9)
    return { far: eye.distanceTo(look), mm: glass.mm! }
  }
  const long = film()
  // As long as there is room for behind the camera.
  assert.ok(long.mm > NORMAL && long.mm <= PORTRAIT)
  setLook('lenses', { on: false })
  const plain = film()
  assert.equal(plain.mm, NORMAL)
  assert.ok(Math.abs(long.far / plain.far - long.mm / NORMAL) < 0.02)
})
