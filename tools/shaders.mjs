// List how long each shader takes to become ready on a first visit. The last
// to finish comes first.
//
//   node tools/shaders.mjs [--amd] [--eager] [--webgl] [--runs=3]
//
// Serves the production build in dist, so run `vp run build` first. --eager
// presses play as soon as the menu appears. --webgl measures the fallback.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { graphicsProbe } from './graphicsProbe.mjs'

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

function watchPlay() {
  const log = (window.__play = { press: 0, fight: 0 })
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
    await page.addInitScript(graphicsProbe)
    await page.addInitScript(watchPlay)
    await page.goto(url.replace('127.0.0.1', 'localhost') + '/health')
    await page.waitForTimeout(5000)
    await page.goto(url + (flag('webgl') ? '?webgl' : ''))
    await page.waitForSelector('.home nav')
    if (flag('eager')) {
      await page.evaluate(async () => {
        const press = (name) =>
          [...document.querySelectorAll('#ui .row')]
            .find((r) => r.textContent.trim().startsWith(name))
            .click()
        press('Play')
        await new Promise((r) => setTimeout(r, 50))
        window.__play.press = performance.now()
        press('Horde')
      })
      await page.waitForFunction(() => window.__play.fight, null, { timeout: 60000 })
    }
    await page.waitForTimeout(3000)
    const { shaders, press, fight } = await page.evaluate(() => ({ ...__play, shaders: __graphics.shaders }))
    const start = Math.round(fight - press)
    console.log(`Run ${run}: ${shaders.length} shaders` + (press ? `, match after ${start} ms` : ''))
    for (const { name, size, built, at, ready } of shaders.sort((a, b) => b.ready - a.ready))
      console.log(
        ready ? `${Math.round(ready - at)} ms` : 'unknown',
        `from ${Math.round(at)} ms`,
        name || 'unnamed',
        `${size} characters`,
        built ? '(the frame waited)' : '',
      )
    await browser.close()
  }
} finally {
  server.kill()
}
