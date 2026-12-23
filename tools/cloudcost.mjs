// node cost.mjs [--amd] : times the clouds on one page, with each setting in turn
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'
const amd = process.argv.includes('--amd')
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const b = await chromium.launch({
  headless: false,
  channel: process.env.BROWSER_CHANNEL,
  args: [
    '--ignore-gpu-blocklist',
    '--enable-gpu',
    '--disable-renderer-backgrounding',
    ...(amd ? ['--force_low_power_gpu'] : []),
  ],
})
const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await p.goto(
  server.resolvedUrls.local[0] +
    '?lab&god=1&seed=7&difficulty=normal&mode=horde&boss=verdict&bots=0&players=1',
)
await p.waitForFunction(() => window.__lab?.game?.phase === 'playing', null, { timeout: 180000 })
await p.waitForTimeout(4000)
await p.screenshot({ path: `clouds-${amd ? 'amd' : 'rtx'}.png` })
const out = await p.evaluate(async () => {
  const { MatchWorld } = await import('/src/matchWorld.ts')
  const { Cloudscape } = await import('/src/cloudscape.ts')
  const { Resolution } = await import('/src/resolution.ts').catch(() => ({}))
  const gl = document.querySelector('#scene').getContext('webgl2'),
    tm = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const name = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const real = Cloudscape.prototype.render,
    draw = MatchWorld.prototype.draw
  let mode = 'full'
  Cloudscape.prototype.render = function (r, s, c, t, high) {
    if (mode === 'off') return void (this.root.visible = false)
    return real.call(this, r, s, c, t, mode === 'full')
  }
  let bag
  const pend = []
  MatchWorld.prototype.draw = function (...a) {
    while (pend.length && gl.getQueryParameter(pend[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, to] = pend.shift()
      to?.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(q)
    }
    const q = pend.length < 8 ? gl.createQuery() : null
    if (q) gl.beginQuery(tm.TIME_ELAPSED_EXT, q)
    try {
      return draw.apply(this, a)
    } finally {
      if (q) {
        gl.endQuery(tm.TIME_ELAPSED_EXT)
        pend.push([q, bag])
      }
    }
  }
  const got = { off: [], lite: [], full: [] }
  for (let round = 0; round < 4; round++)
    for (const m of ['off', 'lite', 'full']) {
      mode = m
      bag = undefined
      await wait(500)
      bag = got[m]
      await wait(2500)
    }
  const at = (v, q) => +[...v].sort((x, y) => x - y)[Math.floor(v.length * q)]?.toFixed(2)
  return {
    name,
    px: gl.drawingBufferWidth + 'x' + gl.drawingBufferHeight,
    ...Object.fromEntries(
      Object.entries(got).map(([k, v]) => [k, { n: v.length, p50: at(v, 0.5), p95: at(v, 0.95) }]),
    ),
  }
})
console.log(JSON.stringify(out, null, 1))
await b.close()
await server.close()
process.exit(0)
