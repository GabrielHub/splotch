// node tools/render.mjs [webgl] — compare the same views on the same GPU. The lab
// freezes the simulation while poses, lighting and rendering keep running.
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

async function sample() {
  const { MatchWorld } = await import('/src/matchWorld.ts')
  const proto = MatchWorld.prototype
  const draw = proto.draw
  const samples = []
  const detail = new Set()
  const gpu = []
  let last
  let pixels = 0
  let asking = false
  let drawn = 0
  try {
    proto.draw = function (...args) {
      const { renderer } = this.host
      const { info } = renderer
      detail.add(this.host.resolution.fullEffects === false ? 'reduced' : 'full')
      pixels = renderer.domElement.width * renderer.domElement.height
      const reset = info.autoReset
      info.autoReset = false // count shadow and reflection draws as well
      info.reset()
      const start = performance.now()
      try {
        draw.apply(this, args)
      } finally {
        const cpu = performance.now() - start
        info.autoReset = reset
        if (last)
          samples.push({
            frame: start - last,
            cpu,
            calls: info.render.drawCalls,
            triangles: info.render.triangles,
          })
        last = start
        // The card answers a few frames later. Never make the game wait for it.
        // Three calls each pass a frame, so add up every pass since last time
        // and share that among the frames the player got.
        drawn++
        if (!asking) {
          asking = true
          const frames = drawn
          drawn = 0
          const pool = renderer.backend.timestampQueryPool.render
          renderer
            .resolveTimestampsAsync('render')
            .then(() => {
              const spent = [...(pool?.timestamps?.values() ?? [])].reduce((t, ms) => t + ms, 0)
              if (spent > 0) gpu.push(spent / frames)
            })
            .finally(() => (asking = false))
        }
      }
    }
    await new Promise((done) => {
      const wait = () => (samples.length < 100 ? requestAnimationFrame(wait) : done())
      wait()
    })
    const at = (list, share) => list.sort((a, b) => a - b)[Math.floor((list.length - 1) * share)] ?? 0
    const of = (key, share = 0.5) =>
      at(
        samples.map((s) => s[key]),
        share,
      )
    return {
      calls: of('calls'),
      triangles: of('triangles'),
      cpuMs: +of('cpu').toFixed(1),
      gpuMs: +at(gpu, 0.5).toFixed(2),
      frameMs: +of('frame').toFixed(1),
      p95Ms: +of('frame', 0.95).toFixed(1),
      pixels,
      effects: Array.from(detail).join('/'),
    }
  } finally {
    proto.draw = draw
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
  await page.goto(
    server.resolvedUrls.local[0] +
      '?lab&gputime&mode=training&role=mage&seed=7&god=1' +
      (process.argv[2] === 'webgl' ? '&webgl' : ''),
  )
  await page.locator('#hp').waitFor()
  console.log(await page.evaluate(() => document.querySelector('#scene').dataset.backend))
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
