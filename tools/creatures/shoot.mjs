// Pictures of creatures on plain paper, or strips of one moving:
//   node tools/creatures/shoot.mjs jobs.json, with the dev server running.
// A job is { out, w, h, opt: { cam, at, fov, out, times, cols, script, hz, low }, list },
// and an entry of the list { k: kind, x, y, z, s, r, rig, pose, actor }.
import fs from 'node:fs'
import { chromium } from 'playwright'

const jobs = JSON.parse(fs.readFileSync(process.argv[2]))
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: process.env.BROWSER_CHANNEL }),
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage()
page.on('console', (m) => m.type() === 'log' && console.log(m.text()))
page.on('pageerror', (e) => console.log(e.stack))
await page.goto((process.env.URL ?? 'http://127.0.0.1:5173') + '/tools/creatures/index.html')
await page.waitForFunction(() => window.go)
for (const { out, w, h, opt, list } of jobs) {
  const url = await page.evaluate((args) => window.go(...args), [list, w, h, opt ?? {}])
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'))
}
await browser.close()
