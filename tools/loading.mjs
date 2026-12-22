// Time how long a player waits: first picture, usable menu, and pressing play.
//
//   node tools/loading.mjs <label> [--amd] [--slow] [--cold] [--runs=3]
//     [--out=dir]
//
// Serves the production build in dist, so run `vp run build` first. Every run
// starts with an empty cache in a browser that has settled. --cold visits right
// after the browser opens, when starting the graphics takes longest.
// --slow imitates a mid-range phone on slow 4G.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2),
  label = args.find((a) => !a.startsWith('--')) ?? 'loading'
const flag = (n) => args.includes('--' + n),
  val = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const out = val('out', 'output/loading'),
  port = val('port', '5391'),
  url = 'http://127.0.0.1:' + port
mkdirSync(out, { recursive: true })
const server = spawn(process.execPath, ['server/start.ts'], {
  env: { ...process.env, PORT: port, HOST: '127.0.0.1' },
  stdio: 'inherit',
})
for (let i = 0; !(await fetch(url + '/health').catch(() => 0)); i++) {
  if (i > 50) throw new Error('The server did not start')
  await new Promise((r) => setTimeout(r, 100))
}

function probe() {
  const log = (window.__load = { menu: 0, answer: 0, fight: 0, gap: 0 })
  let last = performance.now()
  const tick = () => {
    const now = performance.now()
    if (!log.menu && document.querySelector('.home nav')) log.menu = now
    if (!log.answer && document.querySelector('.progress')) log.answer = now
    if (!log.fight && document.body?.classList.contains('playing')) log.fight = now
    if (log.menu && !log.fight) log.gap = Math.max(log.gap, now - last)
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

// Press play as soon as the menu allows it, or after the warm-up has settled.
async function visit(wait) {
  const browser = await chromium.launch({
    headless: flag('headless'),
    channel: process.env.BROWSER_CHANNEL,
    executablePath: process.env.CHROME_PATH,
    args: flag('amd') ? ['--force_low_power_gpu'] : [],
  })
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  let bytes = 0
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength))
  if (flag('slow')) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 200000,
      uploadThroughput: 93750,
    })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  }
  await page.addInitScript(probe)
  // Arrive from another address. Leaving the first blank tab stalls the page a
  // second later, which would be counted against the game.
  if (!flag('cold')) {
    await page.goto(url.replace('127.0.0.1', 'localhost') + '/health')
    await page.waitForTimeout(5000)
  }
  await page.goto(url)
  await page.waitForFunction(() => window.__load.menu, null, { timeout: 90000 })
  const atMenu = bytes
  await page.waitForTimeout(wait)
  // The menu answers clicks through one delegated listener.
  const pressed = await page.evaluate(async () => {
    const press = (name) => {
      const row = [...document.querySelectorAll('#ui .row')].find((r) =>
        r.textContent.trim().startsWith(name),
      )
      row?.click()
      return !!row
    }
    if (!press('Play')) throw new Error('No play row: ' + document.querySelector('#ui').textContent)
    await new Promise((r) => setTimeout(r, 50))
    if (!press('Horde')) throw new Error('No horde row: ' + document.querySelector('#ui').textContent)
    return performance.now()
  })
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(out, `${label}-pressed-${wait}.png`) })
  await page.waitForFunction(() => window.__load.fight, null, { timeout: 90000 })
  const r = await page.evaluate(() => ({
    ...window.__load,
    paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
  }))
  await browser.close()
  return {
    paint: Math.round(r.paint),
    menu: Math.round(r.menu),
    answer: r.answer && Math.round(r.answer - pressed),
    press: Math.round(r.fight - pressed),
    worstMenuFrame: Math.round(r.gap),
    menuKb: Math.round(atMenu / 1024),
    errors,
  }
}

const results = {}
try {
  for (const [name, wait] of [
    ['eager', 0],
    ['patient', flag('slow') ? 25000 : 8000],
  ]) {
    results[name] = []
    for (let i = 0; i < Number(val('runs', '3')); i++) results[name].push(await visit(wait))
    console.log(name, JSON.stringify(results[name]))
  }
} finally {
  server.kill()
  writeFileSync(path.join(out, label + '.json'), JSON.stringify(results, null, 2))
}
