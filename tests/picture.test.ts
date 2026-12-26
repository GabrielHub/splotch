import assert from 'node:assert/strict'
import { afterEach, test } from 'vite-plus/test'
import { CanvasTarget } from 'three/webgpu'
import { balance, fill, GRADES, SIDE } from '../src/grades.ts'
import { looks, setLook } from '../src/looks.ts'
import { room, spare, type Renderer } from '../src/passes.ts'
import { Picture } from '../src/picture.ts'
import { Resolution, type Quality } from '../src/resolution.ts'

const before = looks().map(({ name, on, amount }) => ({ name, on, amount }))
afterEach(() => before.forEach(({ name, on, amount }) => setLook(name, { on, amount })))

function stage(quality: Quality, webgpu = true) {
  const page = new CanvasTarget({ width: 1, height: 1 } as HTMLCanvasElement)
  let target = page
  const renderer = {
    backend: { isWebGPUBackend: webgpu, parameters: {} as { outputType?: number } },
    getCanvasTarget: () => target,
    setCanvasTarget: (next: CanvasTarget) => (target = next),
    setPixelRatio: (ratio: number) => target.setPixelRatio(ratio),
    setSize: (w: number, h: number) => target.setSize(w, h, false),
  }
  const picture = new Picture(renderer as unknown as Renderer)
  const resolution = new Resolution()
  resolution.quality = quality
  const size = (fight = true) => {
    const ratio = resolution.fit(1920, 1080, 1)
    picture.fit(1920, 1080, ratio, resolution.sharpest, fight)
    return { page: page.domElement.width, drawn: target.domElement.width, held: target !== page }
  }
  return { picture, renderer, size }
}

test('a fight at full resolution goes straight to the canvas', () => {
  const { size, renderer } = stage('ultra')
  assert.deepEqual(size(), { page: 1920, drawn: 1920, held: false })
  assert.equal(renderer.backend.parameters.outputType, undefined)
})

test('a lowered resolution is drawn small while the canvas keeps every dot', () => {
  const { size, picture } = stage('low')
  const { page, drawn, held } = size()
  assert.ok(held)
  assert.equal(page, 1920)
  assert.ok(drawn < 1310)
  // The menu has nothing to enlarge and is drawn as it was.
  assert.deepEqual(size(false), { page: drawn, drawn, held: false })
  size()
  assert.equal(picture.stale, false)
  setLook('upscale', { on: false })
  assert.equal(picture.stale, true)
  assert.deepEqual(size(), { page: drawn, drawn, held: false })
})

test('without WebGPU nothing is held back', () => {
  setLook('curve', { on: true })
  assert.equal(stage('low', false).size().held, false)
})

test('only a look that needs bright light has the picture hold it', () => {
  const { size, renderer } = stage('ultra')
  setLook('grain', { on: true })
  assert.ok(size().held)
  assert.equal(room.light, false)
  const plain = spare(undefined, 8, 8)
  assert.equal(spare(plain, 8, 8), plain)
  setLook('curve', { on: true })
  size()
  assert.ok(room.light)
  assert.ok(renderer.backend.parameters.outputType)
  assert.notEqual(spare(plain, 8, 8), plain)
  size(false)
  assert.equal(room.light, false)
})

test('daylight leaves colors alone and a lamp warms them without dimming the page', () => {
  const table = new Uint8Array(SIDE ** 3 * 4)
  fill(table, 0, 6500)
  const at = (r: number, g: number, b: number) => {
    const i = 4 * (r + SIDE * (g + SIDE * b))
    return Array.from(table.subarray(i, i + 3))
  }
  const top = SIDE - 1
  assert.deepEqual(at(top, 0, 0), [255, 0, 0])
  assert.deepEqual(at(0, top, top / 2), [0, 255, 128])
  const [r, g, b] = balance(4000)([0.5, 0.5, 0.5])
  assert.ok(r > g && g > b)
  assert.ok(Math.abs(0.2126 * r ** 2.2 + 0.7152 * g ** 2.2 + 0.0722 * b ** 2.2 - 0.5 ** 2.2) < 0.02)
})

test('the grades for color blindness leave gray alone and part fire from growth', () => {
  for (const { name, turn } of GRADES.slice(3)) {
    for (const x of [0, 0.4, 1]) for (const c of turn([x, x, x])) assert.ok(Math.abs(c - x) < 0.02, name)
  }
  // Red and green of one brightness look alike without red cones. The grade
  // has to part them in blue.
  const [red, green] = [GRADES[3].turn([0.8, 0.1, 0.1]), GRADES[3].turn([0.1, 0.45, 0.1])]
  assert.ok(red[2] - green[2] > 0.3)
})

test('the red ring of a warning stands out as much through those grades as without them', () => {
  const light = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  // How bright a color is to an eye without red cones, or without green ones.
  const eyes = {
    red: ([r, g, b]: number[]) => 0.158 * r + 0.77 * g + 0.072 * b,
    green: ([r, g, b]: number[]) => 0.305 * r + 0.623 * g + 0.072 * b,
  }
  const ring = [1, 0.13, 0.376] as [number, number, number]
  const paper = [0.95, 0.93, 0.88] as [number, number, number]
  for (const [grade, eye] of [
    [GRADES[3], eyes.red],
    [GRADES[4], eyes.green],
  ] as const) {
    const contrast = (a: number[], b: number[]) => (eye(b.map(light)) + 0.05) / (eye(a.map(light)) + 0.05)
    const [plain, graded] = [contrast(ring, paper), contrast(grade.turn(ring), grade.turn(paper))]
    assert.ok(graded > plain * 0.9, `${grade.name}: ${plain.toFixed(2)} to ${graded.toFixed(2)}`)
  }
})
