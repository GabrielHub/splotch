// List how long each shader takes to become ready on a first visit. The last
// to finish comes first.
//
//   node tools/shaders.mjs [--amd] [--eager] [--runs=3]
//
// Serves the production build in dist, so run `vp run build` first. --eager
// presses play as soon as the menu appears.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

const flag = (n) => process.argv.includes('--' + n)
const runs = Number(process.argv.find((a) => a.startsWith('--runs='))?.slice(7) ?? 3)
const port = '5393',
  url = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['server/start.ts'], {
  env: { ...process.env, PORT: port, HOST: '127.0.0.1' },
})
for (let i = 0; !(await fetch(url + '/health').catch(() => 0)); i++) {
  if (i > 50) throw new Error('The server did not start')
  await new Promise((r) => setTimeout(r, 100))
}

function probe() {
  const log = (window.__shaders = { programs: [], press: 0, fight: 0 })
  const P = WebGL2RenderingContext.prototype
  const { getProgramParameter, shaderSource, attachShader, linkProgram } = P
  const sources = new WeakMap(),
    attached = new WeakMap()
  P.shaderSource = function (shader, text) {
    sources.set(shader, text)
    return shaderSource.call(this, shader, text)
  }
  P.attachShader = function (program, shader) {
    attached.set(program, sources.get(shader))
    return attachShader.call(this, program, shader)
  }
  P.linkProgram = function (program) {
    const at = performance.now()
    linkProgram.call(this, program)
    // Three attaches the fragment shader last.
    const text = attached.get(program) ?? ''
    const entry = {
      type: [...text.matchAll(/SHADER_(?:NAME|TYPE) (.*)/g)].map((m) => m[1]).join('/'),
      size: text.length,
      at,
      ready: 0,
    }
    log.programs.push(entry)
    // Asking for anything but this status would wait for the compile.
    const parallel = this.getExtension('KHR_parallel_shader_compile')
    if (!parallel) return
    const poll = () => {
      const done =
        !this.isProgram(program) || getProgramParameter.call(this, program, parallel.COMPLETION_STATUS_KHR)
      if (done) entry.ready = performance.now()
      else setTimeout(poll, 4)
    }
    setTimeout(poll)
  }
  const tick = () => {
    if (!log.fight && document.body?.classList.contains('playing')) log.fight = performance.now()
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

try {
  for (let run = 1; run <= runs; run++) {
    const browser = await chromium.launch({
      headless: flag('headless'),
      channel: process.env.BROWSER_CHANNEL,
      executablePath: process.env.CHROME_PATH,
      args: flag('amd') ? ['--force_low_power_gpu'] : [],
    })
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
    await page.addInitScript(probe)
    await page.goto(url.replace('127.0.0.1', 'localhost') + '/health')
    await page.waitForTimeout(5000)
    await page.goto(url)
    await page.waitForSelector('.home nav')
    if (flag('eager')) {
      await page.evaluate(async () => {
        const press = (name) =>
          [...document.querySelectorAll('#ui .row')]
            .find((r) => r.textContent.trim().startsWith(name))
            .click()
        press('Play')
        await new Promise((r) => setTimeout(r, 50))
        window.__shaders.press = performance.now()
        press('Horde')
      })
      await page.waitForFunction(() => window.__shaders.fight, null, { timeout: 60000 })
    }
    await page.waitForTimeout(3000)
    const { programs, press, fight } = await page.evaluate(() => window.__shaders)
    const start = Math.round(fight - press)
    console.log(`Run ${run}: ${programs.length} shaders` + (press ? `, match after ${start} ms` : ''))
    for (const { type, size, at, ready } of programs.sort((a, b) => b.ready - a.ready))
      console.log(
        ready ? `${Math.round(ready - at)} ms` : 'unknown',
        `from ${Math.round(at)} ms`,
        type || 'unnamed',
        `${size} characters`,
      )
    await browser.close()
  }
} finally {
  server.kill()
}
