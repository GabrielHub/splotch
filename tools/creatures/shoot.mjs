// Pictures of creatures on plain paper: node tools/creatures/shoot.mjs jobs.json, with the dev server running.
// A job is { out, w, h, opt: { cam, at, fov, out }, list: [{ sk: sketch name, or k: kind, x, y, z, s, r, rig, pose, actor }] }.

import { chromium } from 'playwright'
import fs from 'fs'
const jobs = JSON.parse(fs.readFileSync(process.argv[2]))
const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
for (const j of jobs) {
  const p = await b.newPage({ viewport: { width: j.w, height: j.h } })
  p.on('pageerror', (e) => console.log('ERR', e.message))
  p.on('console', (m) => (m.type() == 'error' || m.type() == 'log') && console.log(m.text()))
  await p.goto((process.env.URL ?? 'http://127.0.0.1:5173') + '/tools/creatures/index.html')
  await p.waitForFunction(() => window.go)
  await p.evaluate(([l, w, h, o]) => go(l, w, h, o), [j.list, j.w, j.h, j.opt ?? {}])
  await p.screenshot({ path: j.out, type: 'jpeg', quality: 90 })
  await p.close()
}
await b.close()
