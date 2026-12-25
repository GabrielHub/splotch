// Film the start screen, the closet, the couch lineup and both result screens.
//
//   node tools/emotes.mjs [--out=dir] [--stills] [--only=couch,win-team]
//
// Uses the local graphics card through BROWSER_CHANNEL and saves WebM clips,
// or PNG stills with --stills. Prints frame times and page errors.
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

const val = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const out = val('out', 'output/emotes')
const only = val('only', '')
const stills = process.argv.includes('--stills')
mkdirSync(out, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: false, channel: process.env.BROWSER_CHANNEL })
const size = { width: 1280, height: 720 }
let failed = false

async function scene(name, query, run) {
  if (only && !only.split(',').includes(name)) return
  const context = await browser.newContext({
    viewport: size,
    recordVideo: stills ? undefined : { dir: out, size },
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    failed = true
    console.log(name, 'ERROR', e.message)
  })
  await page.addInitScript(() => {
    const times = (window.__times = [])
    let last = 0
    const tick = (now) => {
      if (last) times.push(now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.goto(url + query)
  let shot = 0
  const snap = async () => stills && page.screenshot({ path: path.join(out, `${name}-${shot++}.png`) })
  const mark = () => page.evaluate(() => void (window.__times.length = 0))
  await run(page, snap, mark)
  const times = (await page.evaluate(() => window.__times)).sort((a, b) => a - b)
  const at = (q) => times[Math.floor((times.length - 1) * q)]?.toFixed(1)
  console.log(JSON.stringify({ name, frames: times.length, median: at(0.5), p99: at(0.99), worst: at(1) }))
  const video = page.video()
  await context.close()
  if (video) await video.saveAs(path.join(out, name + '.webm'))
  if (video) await video.delete()
}

await scene('home', '', async (page, snap, mark) => {
  await page.waitForSelector('.home nav button')
  await page.waitForTimeout(5000)
  await mark()
  for (let i = 0; i < 9; i++) {
    await page.click('[data-act=next]')
    for (let k = 0; k < 4; k++) {
      await page.waitForTimeout(280)
      await snap()
    }
    await page.waitForTimeout(1300)
  }
  // Someone who can't make up their mind.
  for (let i = 0; i < 6; i++) {
    await page.click('[data-act=next]')
    await page.waitForTimeout(220)
    await snap()
  }
  await page.waitForTimeout(2500)
})
await scene('closet', '', async (page, snap, mark) => {
  await page.waitForSelector('.home nav button')
  await page.waitForTimeout(5000)
  await page.click('[data-act=style]')
  await page.waitForTimeout(1500)
  await mark()
  // Past the end of one class's weapons is the next class.
  for (const key of ['ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press(key)
    for (let k = 0; k < 4; k++) {
      await page.waitForTimeout(180)
      await snap()
    }
    await page.waitForTimeout(1500)
  }
  for (const key of ['ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight']) {
    await page.keyboard.press(key)
    await page.waitForTimeout(150)
    await snap()
    await page.waitForTimeout(900)
  }
})
await scene('couch', '', async (page, snap, mark) => {
  await page.waitForSelector('.home nav button')
  await page.waitForTimeout(4000)
  for (const act of ['play', 'friends', 'couch']) await page.click(`[data-act="${act}"]`)
  await page.waitForTimeout(700)
  await mark()
  await page.click('[data-act=addGuest]').catch(() => {})
  for (let k = 0; k < 4; k++) {
    await page.waitForTimeout(300)
    await snap()
  }
  for (const act of ['seat0:class:left', 'seat0:class:right']) {
    await page.click(`[data-act="${act}"]`)
    for (let k = 0; k < 4; k++) {
      await page.waitForTimeout(180)
      await snap()
    }
    await page.waitForTimeout(1500)
  }
  await page.click('[data-act="seat1:ok"]').catch(() => {})
  for (let k = 0; k < 6; k++) {
    await page.waitForTimeout(700)
    await snap()
  }
})
for (const [name, end, query] of [
  ['win-team', 'clear', '?lab&mode=horde&wave=3&players=4&seed=3'],
  ['win-solo', 'clear', '?lab&mode=horde&wave=3&players=1&role=warrior&seed=3'],
  ['loss-team', 'wipe', '?lab&mode=horde&wave=3&players=4&seed=3'],
  ['loss-solo', 'wipe', '?lab&mode=horde&wave=3&players=1&role=ranger&seed=3'],
])
  await scene(name, query, async (page, snap, mark) => {
    await page.waitForFunction('window.__lab?.game && document.querySelector("#ui.fight")')
    await page.waitForTimeout(2500)
    await page.evaluate((end) => window.__lab[end](), end)
    await page.waitForSelector('#ui.results')
    await mark()
    for (let k = 0; k < 12; k++) {
      await page.waitForTimeout(700)
      await snap()
    }
  })
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
