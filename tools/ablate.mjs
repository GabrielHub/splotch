// Where does the GPU time go? Freezes a fight and times it with one part of the picture off at a time.
//   node tools/ablate.mjs [--amd] [--boss=hellbox] [--noaa]
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'
const flag = (n) => process.argv.includes('--' + n)
const boss = process.argv.find((a) => a.startsWith('--boss='))?.slice(7) ?? 'hellbox'
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const b = await chromium.launch({
  headless: false,
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH, headless: true }
    : { channel: process.env.BROWSER_CHANNEL }),
  args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(flag('amd') ? ['--force_low_power_gpu'] : [])],
})
const p = await b.newPage({
  viewport: process.env.TINY ? { width: 480, height: 270 } : { width: 1920, height: 1080 },
})
p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
if (flag('noaa'))
  await p.addInitScript(() => {
    const g = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (k, o) {
      return g.call(this, k, o && { ...o, antialias: false })
    }
  })
await p.goto(server.resolvedUrls.local[0] + '?lab&god=1&seed=7&boss=' + boss)
await p.waitForFunction(() => window.__lab?.game?.phase === 'playing', null, { timeout: 120000 })
await p.keyboard.press('Digit1')
await p.mouse.move(process.env.TINY ? 240 : 960, process.env.TINY ? 105 : 420)
await p.mouse.down({ button: 'right' })
await p.waitForTimeout(700)
await p.mouse.up({ button: 'right' })
await p.waitForTimeout(900)
const r = await p.evaluate(async () => {
  const { MatchWorld } = await import('/src/matchWorld.ts')
  const proto = MatchWorld.prototype,
    draw = proto.draw,
    gl = document.querySelector('#scene').getContext('webgl2'),
    tm = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  __lab.pause(true)
  let world,
    got = [],
    pend = []
  proto.draw = function (...a) {
    world = this
    if (!tm) {
      const t = performance.now()
      draw.apply(this, a)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
      if (got.length < 9) got.push(performance.now() - t)
      return
    }
    while (pend.length && gl.getQueryParameter(pend[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, tag] = pend.shift()
      if (tag === got.tag) got.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(q)
    }
    const q = gl.createQuery()
    gl.beginQuery(tm.TIME_ELAPSED_EXT, q)
    try {
      return draw.apply(this, a)
    } finally {
      gl.endQuery(tm.TIME_ELAPSED_EXT)
      pend.push([q, got.tag])
    }
  }
  const frame = () => new Promise(requestAnimationFrame)
  await frame()
  await frame()
  world.host.resolution.quality = 'ultra'
  world.host.resize()
  const { renderer, scene, sun } = world.host
  // Hide by wrapping render, since the game sets visibility itself each frame.
  let hide = null
  const render = renderer.render
  renderer.render = function (s, c) {
    if (!hide || s !== scene) return render.call(this, s, c)
    const off = []
    s.traverse((o) => {
      if (o.visible && hide(o)) {
        o.visible = false
        off.push(o)
      }
    })
    try {
      return render.call(this, s, c)
    } finally {
      for (const o of off) o.visible = true
    }
  }
  let n = 0
  const time = async (set, undo) => {
    set?.()
    got = []
    got.tag = ++n
    for (let i = 0; i < (tm ? 70 : 7) && got.length < 45; i++) await frame()
    for (let i = 0; tm && i < 400 && got.length < 20; i++) await frame()
    const v = got.slice(tm ? 5 : 1).sort((a, b) => a - b)
    undo?.()
    return +v[v.length >> 1]?.toFixed(2)
  }
  const hidden = (f) => [() => (hide = f), () => (hide = null)]
  const is = (r) => (o) => o === r
  const A = world.arena,
    E = world.effects,
    rows = {}
  const cases = {
    shadowOff: [() => (renderer.shadowMap.autoUpdate = false), () => (renderer.shadowMap.autoUpdate = true)],
    shadow1024: [
      () => {
        sun.shadow.mapSize.set(1024, 1024)
        sun.shadow.map?.dispose()
        sun.shadow.map = null
      },
      () => {
        sun.shadow.mapSize.set(2048, 2048)
        sun.shadow.map?.dispose()
        sun.shadow.map = null
      },
    ],
    noPaving: hidden(is(A.paving.mesh)),
    noRubble: hidden(is(A.rubble.mesh)),
    noEdges: hidden(is(A.edges.mesh)),
    noAround: hidden(is(A.around.root)),
    noClouds: hidden(is(A.clouds.mesh)),
    noAir: hidden(is(world.air.root)),
    noArena: hidden(is(A.root)),
    noEffects: hidden(is(E.root)),
    noGlow: hidden(is(world.glow.root)),
    noFighters: hidden((o) => [...world.cast.values()].some((c) => c.hero.root === o)),
    noContours: hidden((o) => o.isMesh && o.material.stencilFunc === 517),
    noMirror: [
      () => {
        world.effects.mirror.__r = world.effects.mirror.render
        world.effects.mirror.render = () => {}
      },
      () => {
        delete world.effects.mirror.render
      },
    ],
    trimmed: [
      () =>
        Object.defineProperty(world.host.resolution, 'fullEffects', { get: () => false, configurable: true }),
      () => {
        delete world.host.resolution.fullEffects
      },
    ],
    halfPixels: [
      () => renderer.setPixelRatio(renderer.getPixelRatio() * Math.SQRT1_2),
      () => world.host.resize(),
    ],
    nothing: hidden((o) => o.isMesh),
  }
  rows.base = await time()
  for (const [k, [on, off]] of Object.entries(cases)) rows[k] = await time(on, off)
  rows.baseAgain = await time()
  const d = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    gpu: gl.getParameter(d.UNMASKED_RENDERER_WEBGL),
    px: gl.drawingBufferWidth * gl.drawingBufferHeight,
    samples: gl.getParameter(gl.SAMPLES),
    rows,
  }
})
console.log(boss, process.argv.slice(2).join(' '), JSON.stringify(r))
process.exit(0)
