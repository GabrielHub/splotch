// Film the entrance and the death of every boss.
//
//   node tools/bosses.mjs <outdir> [--bosses=hush,maker] [--seed=7] [--fps=30]
//     [--size=1280x720] [--calm] [--stills=0.5] [--bots=3]
//
// The page's clock is stepped by hand, one picture at a time, so the film is
// smooth however slow the machine is. It needs ffmpeg for the videos. With
// --stills it saves a picture every so many seconds instead.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'
import { STAGES } from '../src/systems/stages.ts'
import { PLACES } from '../src/systems/tower.ts'

const args = process.argv.slice(2)
const val = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const out = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'output/bosses')
const bosses = val('bosses', [...new Set(PLACES.map((place) => STAGES[place].boss))].join()).split(',')
const stills = Number(val('stills', 0)),
  fps = stills ? 1 / stills : Number(val('fps', 30))
const [width, height] = val('size', '1280x720').split('x').map(Number)
mkdirSync(out, { recursive: true })

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { headless: false, channel: process.env.BROWSER_CHANNEL }),
  args: ['--ignore-gpu-blocklist', '--force_high_performance_gpu', '--enable-unsafe-swiftshader'],
})
// Once held, animation frames wait for `__tick` and are told its time.
function hold() {
  const real = window.requestAnimationFrame.bind(window)
  let queue = [],
    now = 0,
    held = false
  window.requestAnimationFrame = (f) => {
    if (!held) return real(f)
    return queue.push(f)
  }
  window.__hold = () => {
    now = performance.now()
    held = true
    return new Promise((done) => real(() => done()))
  }
  window.__tick = (ms) => {
    now += ms
    for (const f of queue.splice(0)) f(now)
  }
}
let failed = false
try {
  for (const boss of bosses) {
    const page = await browser.newPage({
      viewport: { width, height },
      reducedMotion: args.includes('--calm') ? 'reduce' : 'no-preference',
    })
    page.on('pageerror', (e) => {
      failed = true
      console.error(boss, e.stack)
    })
    await page.addInitScript(hold)
    await page.goto(
      `${server.resolvedUrls.local[0]}?boss=${boss}&seed=${val('seed', 7)}&god=1&bots=${val('bots', 0)}`,
    )
    await page.waitForFunction(() => window.__lab?.game?.phase === 'intro', null, { timeout: 120000 })
    await page.evaluate(() => {
      __lab.act((g) => {
        g.timer = 5.6
      })
      return __hold()
    })
    const dir = path.join(out, boss)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir)
    let n = 0
    const film = async (seconds) => {
      for (let t = 0; t < seconds; t += 1 / fps) {
        // The game never takes a longer step than this in one go.
        await page.evaluate((ms) => {
          for (let left = ms; left > 0.01; left -= 50) __tick(Math.min(50, left))
        }, 1000 / fps)
        await page.screenshot({
          path: path.join(dir, String(n++).padStart(4, '0') + '.jpg'),
          type: 'jpeg',
          quality: 92,
        })
      }
    }
    if (!args.includes('--death')) await film(6.4)
    else
      await page.evaluate(() => {
        for (let i = 0; i < 128; i++) __tick(50)
      })
    if (boss === 'maker') {
      // It leaves from the page itself, with all four colors in it.
      await page.evaluate(() =>
        __lab.act((g) => {
          const boss = g.actors.find((a) => a.maker)
          Object.assign(boss.maker, { act: 3, shift: 0, lean: 0, u0: 1, u1: 1, u2: 1, u3: 1 })
          for (let i = 0; i < 4; i++) boss.maker['s' + i] = 3
          Object.assign(boss, { x: 0, y: 0, z: -3 })
        }),
      )
      await film(0.8)
    }
    await page.evaluate(() => __lab.killAll())
    await film(boss === 'maker' ? 8.6 : 4)
    await page.close()
    if (!stills)
      execFileSync('ffmpeg', [
        ...`-y -loglevel error -framerate ${fps} -i`.split(' '),
        path.join(dir, '%04d.jpg'),
        ...'-c:v libx264 -crf 19 -pix_fmt yuv420p -movflags +faststart'.split(' '),
        path.join(out, boss + '.mp4'),
      ])
    console.log(boss, n, 'pictures')
  }
} finally {
  await browser.close()
  await server.close()
}
process.exitCode = failed ? 1 : 0
