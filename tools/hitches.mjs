// Measure first-use hitches in the built game on the local GPU. Each run starts
// a fresh browser profile, so the GPU shader cache is cold, as it is for a new
// player. It enters a solo Versus match and casts each direct mix, alternating light
// and heavy. It reports long frames with the shaders built and the calls to the
// graphics card that blocked during each one. `--webgl` tries the fallback.
//
//   vp run build && node tools/hitches.mjs [--quick] [--programs] [--profile]
//
// --quick casts only one- and two-element mixes. --horde or --brood plays that
// mode instead of Versus, which is fought on the plain court unless --shuffle is
// given. --again quits and starts a second match. --programs
// lists every link.
// --profile writes a CPU profile of entering the match to output/. --load only
// times the loading screen, without the probe's overhead. --headless opens no window.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import sirv from 'sirv'
import { chromium } from 'playwright'
import { RECIPES, comboOnly } from '../src/recipes.ts'

const flag = (name) => process.argv.includes('--' + name)
const server = createServer(sirv('dist', { brotli: true }))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port

// Runs in the page before the game.
function probe() {
  const log = (window.__hitch = { frames: [], links: [], calls: [], phase: 'load' })
  let last = performance.now()
  const tick = (now) => {
    log.frames.push([now, now - last, log.phase])
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  const sources = new WeakMap()
  const names = new WeakMap()
  const name = (vertex, fragment) => {
    const lines = fragment.split('\n')
    const shading = lines.find((l) => /^#define (LAMBERT|PHONG|STANDARD|DEPTH|DISTANCE)\b/.test(l))
    const custom = lines.find(
      (l) => /^\s*(uniform|varying)\b/.test(l) && !/\b(viewMatrix|cameraPosition|isOrthographic)\b/.test(l),
    )
    const features = [
      ...fragment.matchAll(/^#define (USE_\w+|FLAT_SHADED|DOUBLE_SIDED|DEPTH_PACKING \d+)/gm),
      ...vertex.matchAll(/^#define USE_(SKINNING|INSTANCING_COLOR|INSTANCING)\b/gm),
    ].map((m) => m[1].replace('USE_', '').toLowerCase())
    return [shading?.slice(8), custom?.trim().slice(0, 50), features.join(',')].filter(Boolean).join(' | ')
  }
  const wrap = (proto) => {
    for (const key of Object.getOwnPropertyNames(proto)) {
      const fn = Object.getOwnPropertyDescriptor(proto, key).value
      if (typeof fn !== 'function' || key === 'constructor') continue
      proto[key] = function (...args) {
        const start = performance.now()
        const result = fn.apply(this, args)
        const ms = performance.now() - start
        if (key === 'shaderSource') sources.set(args[0], args[1])
        if (key === 'attachShader') sources.set(args[0], [...(sources.get(args[0]) ?? []), args[1]])
        if (key === 'linkProgram') {
          const [vertex = '', fragment = ''] = (sources.get(args[0]) ?? []).map((s) => sources.get(s) ?? '')
          names.set(args[0], name(vertex, fragment))
          log.links.push({ at: start, phase: log.phase, name: names.get(args[0]) })
        }
        if (ms > 4) {
          const program = names.get(args[0])
          log.calls.push({
            at: start,
            ms,
            phase: log.phase,
            name: key + (program ? ' (' + program + ')' : ''),
          })
        }
        return result
      }
    }
  }
  wrap(WebGLRenderingContext.prototype)
  wrap(WebGL2RenderingContext.prototype)
  // On WebGPU a pipeline is a finished shader. One built on the spot holds the
  // frame up. One built ahead does not, so only the first kind counts.
  if (!window.GPUDevice) return
  const built = GPUDevice.prototype
  for (const key of ['createRenderPipeline', 'createComputePipeline', 'createShaderModule']) {
    const make = built[key]
    built[key] = function (descriptor) {
      const start = performance.now()
      const result = make.call(this, descriptor)
      const ms = performance.now() - start
      const name = descriptor.label || key
      if (key !== 'createShaderModule') log.links.push({ at: start, phase: log.phase, name })
      if (ms > 4) log.calls.push({ at: start, ms, phase: log.phase, name: key + ' (' + name + ')' })
      return result
    }
  }
}

// Enter a match, cast each direct mix and report the long frames.
async function play(page, menuReady) {
  const phase = (name) => page.evaluate((name) => (window.__hitch.phase = name), name)
  const gpu = await page.evaluate(() => document.querySelector('#scene').dataset.backend)
  await phase('menu')
  await page.waitForTimeout(1500)
  const cdp = flag('profile') ? await page.context().newCDPSession(page) : undefined
  if (cdp) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
    await cdp.send('Profiler.start')
  }
  await phase('enter')
  await page.locator(`[data-act=${flag('brood') ? 'learn' : 'play'}]`).click()
  if (!flag('horde') && !flag('brood')) {
    await page.locator('[data-act=versus]').click()
    // The same scenery every run, or two runs can't be compared.
    if (!flag('shuffle')) await page.locator('[data-act="stage:next"]').click()
  }
  await page.locator(`[data-act=${flag('horde') ? 'horde' : flag('brood') ? 'brood' : 'pvp'}]`).click()
  await page.locator('#hp').waitFor()
  await page.waitForTimeout(2500)
  if (cdp) {
    const { profile } = await cdp.send('Profiler.stop')
    mkdirSync('output', { recursive: true })
    writeFileSync('output/enter.cpuprofile', JSON.stringify(profile))
  }
  await phase('fight')
  const spells = Object.keys(RECIPES).filter((s) => s !== 'ink' && !RECIPES[s].dud && !comboOnly(s))
  const keys = { x: 'Digit1', b: 'Digit2', y: 'Digit3', a: 'Digit4' }
  for (const [i, spell] of (flag('quick') ? spells.filter((s) => s.length <= 2) : spells).entries()) {
    if (!(await page.locator('#hp').isVisible())) break
    for (const k of spell) await page.keyboard.press(keys[k])
    const button = i % 2 ? 'right' : 'left'
    await page.mouse.move(650 + ((i * 97) % 300), 260 + ((i * 53) % 200))
    await page.mouse.down({ button })
    await page.waitForTimeout(button === 'right' ? 1100 : 300)
    await page.mouse.up({ button })
    await page.waitForTimeout(button === 'right' ? 900 : 500)
  }
  if (flag('again')) {
    // The match may already have ended on its results screen.
    if (await page.locator('#hp').isVisible()) await page.keyboard.press('Escape')
    await page.locator('[data-act=quit], [data-act=play]').first().waitFor()
    if (await page.locator('[data-act=quit]').isVisible()) await page.locator('[data-act=quit]').click()
    await phase('again')
    await page.locator(`[data-act=${flag('brood') ? 'learn' : 'play'}]`).click()
    if (!flag('horde') && !flag('brood')) await page.locator('[data-act=versus]').click()
    await page.locator(`[data-act=${flag('horde') ? 'horde' : flag('brood') ? 'brood' : 'pvp'}]`).click()
    await page.locator('#hp').waitFor()
    await page.waitForTimeout(4000)
  }
  await phase('done')
  const log = await page.evaluate(() => window.__hitch)
  const summary = {}
  for (const name of ['load', 'menu', 'enter', 'fight', 'again']) {
    const frames = log.frames.filter((f) => f[2] === name).map((f) => f[1])
    summary[name] = {
      frames: frames.length,
      worst: Math.round(Math.max(0, ...frames)),
      over50: frames.filter((f) => f > 50).length,
      over100: frames.filter((f) => f > 100).length,
      linked: log.links.filter((l) => l.phase === name).length,
    }
  }
  console.log('Renderer:', gpu)
  console.log('Menu ready after', Math.round(menuReady), 'ms')
  console.table(summary)
  for (const [at, ms, name] of log.frames.filter((f) => f[1] > 50 && f[2] !== 'load')) {
    const within = (l) => l.at <= at && l.at > at - ms
    const links = log.links.filter(within)
    const calls = log.calls.filter(within)
    const blocked = calls.reduce((t, c) => t + c.ms, 0)
    console.log(
      `${name.padEnd(6)} ${Math.round(ms)} ms, ${links.length} links, ${Math.round(blocked)} ms in slow graphics calls`,
    )
    for (const l of links) console.log('    link ' + l.name)
    for (const c of calls) console.log('    ' + c.name + ' ' + Math.round(c.ms) + ' ms')
  }
  if (flag('programs')) for (const l of log.links) console.log(l.phase.padEnd(6), Math.round(l.at), l.name)
}

const browser = await chromium.launch({
  headless: flag('headless'),
  channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-renderer-backgrounding'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  if (!flag('load')) await page.addInitScript(probe)
  const started = performance.now()
  await page.goto(url + (flag('webgl') ? '?webgl' : ''))
  await page.locator('.home nav').waitFor()
  const menuReady = performance.now() - started
  if (flag('load')) console.log('Menu ready after', Math.round(menuReady), 'ms')
  else await play(page, menuReady)
  if (errors.length) console.error(errors)
} finally {
  await browser.close()
  server.close()
}
