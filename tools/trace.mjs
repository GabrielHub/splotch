// Which GPU-process or compositor work fills the long frames of a boss intro.
//   node tools/trace.mjs <label> [--amd] [--boss=hellbox]
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'
const amd = process.argv.includes('--amd')
const boss = process.argv.find((a) => a.startsWith('--boss='))?.slice(7) ?? 'hellbox'
const label = process.argv[2]
const wave = { monolith: 4, undertow: 9, thicket: 14, hellbox: 19, maker: 24 }[boss]
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const b = await chromium.launch({
  headless: !!process.env.CHROME_PATH,
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: process.env.BROWSER_CHANNEL }),
  args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(amd ? ['--force_low_power_gpu'] : [])],
})
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } })
await p.goto(server.resolvedUrls.local[0] + '?lab&god=1&seed=7&wave=' + wave)
await p.waitForFunction(() => window.__lab?.game?.phase, null, { timeout: 60000 })
await p.waitForTimeout(3500)
await b.startTracing(p, {
  categories: [
    'gpu',
    'viz',
    'cc',
    'toplevel',
    'devtools.timeline',
    'blink.user_timing',
    'gpu.angle',
    'skia',
    'disabled-by-default-gpu.service',
  ],
})
await p.evaluate(() => {
  const start = performance.now()
  window.__long = []
  let last = start
  performance.mark('intro')
  const tick = () => {
    const n = performance.now()
    if (n - last > 40)
      __long.push([
        Math.round(last - start),
        Math.round(n - last),
        +__lab.game.timer.toFixed(2),
        __lab.game.phase,
      ])
    last = n
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  __lab.next()
})
await p.waitForTimeout(9000)
const long = await p.evaluate(() => __long)
const { traceEvents } = JSON.parse(String(await b.stopTracing()))
const threads = new Map()
for (const e of traceEvents) if (e.name === 'thread_name') threads.set(e.pid + ':' + e.tid, e.args.name)
const t0 = traceEvents.find((e) => e.name === 'intro' && e.cat.includes('user_timing'))?.ts ?? 0
const all = traceEvents.filter((e) => e.ph === 'X' && e.dur > 8000)
console.log(label, boss, 'long frames [at, ms, timer, phase]', JSON.stringify(long))
for (const [at, ms] of long.sort((x, y) => y[1] - x[1]).slice(0, 6)) {
  const from = t0 + at * 1000 - 20000
  const to = t0 + (at + ms) * 1000 + 5000
  const seen = new Set()
  const rows = all
    .filter((e) => e.ts < to && e.ts + e.dur > from)
    .sort((x, y) => y.dur - x.dur)
    .map(
      (e) =>
        `${threads.get(e.pid + ':' + e.tid)} ${e.name} ${JSON.stringify(e.args ?? {}).slice(0, 110)} ${Math.round(e.dur / 1000)}ms@${Math.round((e.ts - t0) / 1000)}`,
    )
    .filter((r) => !seen.has(r) && seen.add(r))
  console.log(`\n${ms}ms frame at ${at}:\n  ` + rows.slice(0, 14).join('\n  '))
}
mkdirSync('output/perf', { recursive: true })
writeFileSync(`output/perf/${label}-trace.json`, JSON.stringify({ traceEvents }))
process.exit(0)
