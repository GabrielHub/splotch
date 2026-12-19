// node tools/render.mjs — compare the same views on the same GPU. The lab
// freezes the simulation while poses, lighting and rendering keep running.
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

async function sample() {
  const { MatchWorld } = await import('/src/matchWorld.ts')
  const proto = MatchWorld.prototype
  const draw = proto.draw
  const gl = document.querySelector('#scene').getContext('webgl2')
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const pending = []
  const samples = []
  const detail = new Set()
  const gpu = []
  let last
  // Poll later frames instead of forcing the CPU to wait for the GPU.
  function collect() {
    if (timer && gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      for (const query of pending) gl.deleteQuery(query)
      pending.length = 0
    }
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift()
      gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(q)
    }
  }
  try {
    proto.draw = function (...args) {
      const { renderer } = this.host
      const info = renderer.info
      detail.add(this.host.resolution.fullEffects === false ? 'reduced' : 'full')
      const reset = info.autoReset
      info.autoReset = false // count shadow and reflection draws as well
      info.reset()
      collect()
      // Start the GPU interval at the first render pass. Including pose
      // preparation here can count CPU time while the queue is empty.
      const render = renderer.render
      let q
      if (timer)
        renderer.render = function (...pass) {
          renderer.render = render
          q = gl.createQuery()
          if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q)
          return render.apply(this, pass)
        }
      const start = performance.now()
      try {
        draw.apply(this, args)
      } finally {
        const cpu = performance.now() - start
        renderer.render = render
        if (q) {
          gl.endQuery(timer.TIME_ELAPSED_EXT)
          pending.push(q)
        }
        info.autoReset = reset
        if (last)
          samples.push({
            cpu,
            frame: start - last,
            calls: info.render.calls,
            triangles: info.render.triangles,
          })
        last = start
      }
    }
    for (let i = 0; i < 100; i++) await new Promise(requestAnimationFrame)
    if (!samples.length) throw new Error('No match frames recorded')
    const percentile = (values, p = 0.5) =>
      values.length ? +values.sort((a, b) => a - b)[Math.floor(values.length * p)].toFixed(2) : 'n/a'
    const median = (key) => percentile(samples.map((s) => s[key]))
    return {
      calls: median('calls'),
      triangles: median('triangles'),
      cpuMs: median('cpu'),
      gpuMs: percentile(gpu),
      frameMs: median('frame'),
      p95Ms: percentile(
        samples.map((s) => s.frame),
        0.95,
      ),
      pixels: gl.drawingBufferWidth * gl.drawingBufferHeight,
      effects: Array.from(detail).join('/'),
    }
  } finally {
    proto.draw = draw
    for (const q of pending) gl.deleteQuery(q)
  }
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
  })
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(server.resolvedUrls.local[0] + '?lab&mode=training&role=mage&seed=7&god=1')
  await page.locator('#hp').waitFor()
  console.log(
    await page.evaluate(() => {
      const gl = document.querySelector('#scene').getContext('webgl2')
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      return gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    }),
  )
  await page.waitForTimeout(2700)
  await page.evaluate(() => __lab.pause(true))
  const court = await page.evaluate(sample)
  await page.evaluate(() => __lab.pause(false))
  await page.mouse.move(960, 395)
  await page.keyboard.press('Digit1')
  await page.mouse.down({ button: 'right' })
  await page.waitForFunction(() => __lab.game.actors[0].attack === 'heavy')
  await page.mouse.up({ button: 'right' })
  await page.waitForFunction(() =>
    __lab.game.fields.some((f) => f.kind === 'water' && f.duration - f.life > 0.45),
  )
  await page.evaluate(() => __lab.pause(true))
  await page.waitForTimeout(1600)
  const water = await page.evaluate(sample)
  await page.evaluate(() => __lab.spawn('grunt', 24))
  await page.waitForTimeout(1800)
  const crowd = await page.evaluate(sample)
  // Back up to a gate. The whole roster stays alive, but only part of it
  // should be in the view or able to cast shadows onto visible ground.
  await page.evaluate(() => __lab.restart())
  await page.keyboard.down('s')
  await page.waitForTimeout(2000)
  await page.keyboard.up('s')
  await page.evaluate(() => {
    __lab.pause(true)
    __lab.spawn('grunt', 24, 'center')
  })
  await page.waitForTimeout(1500)
  const gate = await page.evaluate(sample)
  console.table({ court, water, crowd, gate })
  if (errors.length) throw new Error(errors.join('\n'))
} finally {
  await browser?.close()
  await server.close()
}
