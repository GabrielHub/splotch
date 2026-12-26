// Time every boss intro and fight on the local graphics card.
//
//   node tools/measure.mjs <label> [--amd] [--phone] [--only=intro,fight,crowd]
//     [--bosses=hellbox,maker] [--profile] [--uncapped] [--webgl] [--out=dir]
//
// Prints a JSON line per scenario and writes them to <out>/<label>.json.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'
import { graphicsProbe } from './graphicsProbe.mjs'
import { STAGES } from '../src/systems/stages.ts'
import { PLACES } from '../src/systems/tower.ts'

const args = process.argv.slice(2),
  label = args.find((a) => !a.startsWith('--')) ?? 'run'
const flag = (n) => args.includes('--' + n),
  val = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const only = val('only', 'intro,fight').split(','),
  out = val('out', 'output/perf')
const bosses = val('bosses', [...new Set(PLACES.map((place) => STAGES[place].boss))].join()).split(',')
mkdirSync(out, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0]
function probe() {
  const log = (window.__p = { frames: [], mark: '' })
  let last = performance.now()
  const tick = () => {
    const n = performance.now()
    log.frames.push([n, n - last, log.mark])
    last = n
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        __graphics.calls.push({ at: e.startTime, ms: +e.duration.toFixed(1), name: 'longtask', about: '' })
    }).observe({ type: 'longtask' })
  } catch {}
}
const pct = (v, q) => {
  v = [...v].sort((a, b) => a - b)
  return v.length ? +v[Math.min(v.length - 1, Math.floor(v.length * q))].toFixed(2) : null
}
function report(p, from, to = Infinity) {
  const fr = p.frames.filter((f) => f[0] > from && f[0] <= to)
  const d = fr.map((f) => f[1])
  const long = fr
    .filter((f) => f[1] > 30)
    .map(([t, ms, m]) => {
      const within = (l) => l.at >= t - ms - 2 && l.at <= t
      const calls = p.calls.filter(within)
      return {
        at: Math.round(t - from),
        ms: Math.round(ms),
        mark: m,
        built: p.shaders.filter((l) => l.built && within(l)).map((l) => l.name),
        slow: calls
          .filter((c) => c.ms > 3)
          .map((c) => `${c.name} ${c.about} ${c.ms}`)
          .slice(0, 6),
        made: calls
          .filter((c) => c.about)
          .map((c) => c.name + ' ' + c.about)
          .slice(0, 6),
      }
    })
  return {
    frames: d.length,
    longCount: long.length,
    p50: pct(d, 0.5),
    p95: pct(d, 0.95),
    p99: pct(d, 0.99),
    worst: pct(d, 1),
    long: long.sort((a, b) => b.ms - a.ms).slice(0, 8),
  }
}
// Steady cost: GPU and draw CPU time per frame over real play.
async function steady(seconds) {
  const { MatchWorld } = await import('/src/matchWorld.ts')
  const proto = MatchWorld.prototype,
    draw = proto.draw
  const s = []
  const gpu = []
  let last,
    pixels = 0,
    asking = false,
    drawn = 0
  proto.draw = function (...a) {
    const { renderer } = this.host,
      info = renderer.info,
      auto = info.autoReset
    pixels = renderer.domElement.width * renderer.domElement.height
    info.autoReset = false
    info.reset()
    const t = performance.now()
    try {
      return draw.apply(this, a)
    } finally {
      const cpu = performance.now() - t
      info.autoReset = auto
      if (last) s.push({ cpu, frame: t - last, calls: info.render.drawCalls, tris: info.render.triangles })
      last = t
      // The card answers a few frames later, for every pass since the last time.
      drawn++
      if (!asking) {
        asking = true
        const frames = drawn
        drawn = 0
        const pool = renderer.backend.timestampQueryPool.render
        renderer
          .resolveTimestampsAsync('render')
          .then(() => {
            const spent = [...(pool?.timestamps?.values() ?? [])].reduce((sum, ms) => sum + ms, 0)
            if (spent > 0) gpu.push(spent / frames)
          })
          .finally(() => (asking = false))
      }
    }
  }
  await new Promise((r) => setTimeout(r, seconds * 1000))
  proto.draw = draw
  const pc = (v, q) => {
    v = v.sort((a, b) => a - b)
    return v.length ? +v[Math.floor((v.length - 1) * q)].toFixed(2) : null
  }
  const col = (k) => s.map((x) => x[k])
  const g = __lab.game
  return {
    n: s.length,
    frame50: pc(col('frame'), 0.5),
    frame95: pc(col('frame'), 0.95),
    cpu50: pc(col('cpu'), 0.5),
    cpu95: pc(col('cpu'), 0.95),
    gpu50: pc(gpu, 0.5),
    gpu95: pc(gpu, 0.95),
    calls: pc(col('calls'), 0.5),
    calls95: pc(col('calls'), 0.95),
    tris: pc(col('tris'), 0.5),
    px: pixels,
    actors: g?.actors.length,
    phase: g?.phase,
    heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6),
  }
}
function top(profile, n = 25) {
  const self = new Map(),
    dt = profile.timeDeltas,
    by = new Map(profile.nodes.map((x) => [x.id, x]))
  profile.samples.forEach((id, i) => {
    const f = by.get(id).callFrame,
      k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`
    self.set(k, (self.get(k) ?? 0) + dt[i] / 1000)
  })
  return [...self]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `${v.toFixed(0)}ms ${k}`)
}
const flags = [
  '--ignore-gpu-blocklist',
  '--enable-gpu',
  '--disable-renderer-backgrounding',
  // Uncapped frames pile up on a slow GPU and look like freezes seconds long.
  ...(flag('uncapped') ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
  '--enable-precise-memory-info',
  ...(flag('amd') ? ['--force_low_power_gpu'] : []),
]
const results = {}
const save = (k, v) => {
  results[k] = v
  console.log(k, JSON.stringify(v))
  writeFileSync(path.join(out, label + '.json'), JSON.stringify(results, null, 1))
}
async function fresh() {
  const b = await chromium.launch({
    headless: flag('headless'),
    ...(process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: process.env.BROWSER_CHANNEL }),
    args: flags,
  })
  const ctx = await b.newContext(
    flag('phone')
      ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
      : { viewport: { width: 1920, height: 1080 } },
  )
  const p = await ctx.newPage()
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await p.addInitScript(graphicsProbe)
  await p.addInitScript(probe)
  return { b, p, cdp: await ctx.newCDPSession(p) }
}
const enter = async (p, q) => {
  await p.goto(url + '?lab&gputime&god=1&seed=7&difficulty=normal&' + (flag('webgl') ? 'webgl&' : '') + q)
  await p.waitForFunction(() => window.__lab?.game?.phase, null, { timeout: 180000 })
  await p.waitForTimeout(3500)
}
const prof = async (cdp, fn) => {
  if (!flag('profile')) return [await fn()]
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.start')
  const r = await fn()
  const { profile } = await cdp.send('Profiler.stop')
  return [r, profile]
}
// A fight starts from its intro, so asking for either plays both.
if (only.includes('intro') || only.includes('fight'))
  for (const boss of bosses) {
    const { b, p, cdp } = await fresh()
    // Stand on the wave before, with the boss's court already up.
    await enter(p, 'boss=' + boss)
    await p.evaluate(() => __lab.jump(__lab.game.wave - 1))
    await p.waitForTimeout(3500)
    const gpu = await p.evaluate(() => document.querySelector('#scene').dataset.backend)
    const [r, profile] = await prof(cdp, async () => {
      const from = await p.evaluate(() => {
        __p.mark = 'intro'
        __lab.next()
        return performance.now()
      })
      await p.waitForFunction(() => __lab.game.phase === 'playing', null, { timeout: 60000 })
      await p.evaluate(() => {
        __p.mark = 'fight'
      })
      await p.waitForTimeout(3000)
      return [await p.evaluate(() => ({ ...__p, ...__graphics })), from]
    })
    save('intro ' + boss, { gpu, ...report(...r) })
    if (profile) writeFileSync(path.join(out, `${label}-intro-${boss}.cpuprofile`), JSON.stringify(profile))
    if (only.includes('fight')) {
      await p.waitForTimeout(5000)
      // Cast on a timer so spells, paint and reactions are part of the cost.
      let stop = false
      const cast = (async () => {
        const ks = ['Digit1', 'Digit2', 'Digit3', 'Digit4']
        for (let i = 0; !stop; i++) {
          try {
            await p.mouse.move(960 + 200 * Math.sin(i), 400)
            await p.keyboard.press(ks[i % 4])
            await p.keyboard.press(ks[(i * 3 + 1) % 4])
            await p.mouse.down({ button: i % 2 ? 'right' : 'left' })
            await p.waitForTimeout(i % 2 ? 900 : 200)
            await p.mouse.up({ button: i % 2 ? 'right' : 'left' })
            await p.waitForTimeout(300)
          } catch {
            break
          }
        }
      })()
      const [st, pr] = await prof(cdp, () => p.evaluate(steady, 12))
      stop = true
      await cast
      save('fight ' + boss, st)
      if (pr) {
        writeFileSync(path.join(out, `${label}-fight-${boss}.cpuprofile`), JSON.stringify(pr))
        save('top ' + boss, top(pr))
      }
    }
    await b.close()
  }
if (only.includes('crowd')) {
  const { b, p, cdp } = await fresh()
  await enter(p, 'mode=horde&wave=13&players=4')
  await p.evaluate(() => {
    __lab.spawn('grunt', 20)
  })
  await p.waitForTimeout(3000)
  const [st, pr] = await prof(cdp, () => p.evaluate(steady, 12))
  save('crowd', st)
  if (pr) save('top crowd', top(pr, 40))
  await b.close()
}
await server.close()
process.exit(0)
