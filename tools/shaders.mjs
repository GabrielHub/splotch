// How long each shader takes to become ready on a first visit.
//   node <copy in tools/>/shaders.mjs [--amd] [--eager] [--runs=3]   (needs a dist build)
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
const has = (n) => process.argv.includes('--' + n)
const runs = +(process.argv.find((a) => a.startsWith('--runs='))?.slice(7) ?? 3)
const port = '5393',
  url = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['server/start.ts'], {
  env: { ...process.env, PORT: port, HOST: '127.0.0.1' },
})
for (let i = 0; !(await fetch(url + '/health').catch(() => 0)); i++) {
  if (i > 50) throw 'no server'
  await new Promise((r) => setTimeout(r, 100))
}
function probe() {
  const log = (window.__s = { programs: [], menu: 0, press: 0, fight: 0 }),
    P = WebGL2RenderingContext.prototype
  const src = new WeakMap(),
    att = new WeakMap(),
    DONE = 0x91b1,
    real = P.getProgramParameter
  const ss = P.shaderSource,
    at = P.attachShader,
    ln = P.linkProgram
  P.shaderSource = function (s, t) {
    src.set(s, t)
    return ss.call(this, s, t)
  }
  P.attachShader = function (p, s) {
    att.set(p, [...(att.get(p) ?? []), src.get(s)])
    return at.call(this, p, s)
  }
  P.linkProgram = function (p) {
    const t = performance.now(),
      r = ln.call(this, p),
      frag = att.get(p)?.at(-1) ?? ''
    const e = {
      name: [...frag.matchAll(/SHADER_(?:NAME|TYPE) (.*)/g)].map((m) => m[1]).join('/'),
      chars: frag.length,
      hint: (frag.match(/uniform sampler\S* \w+/g) ?? []).slice(-3).join('|'),
      at: t,
      call: performance.now() - t,
      ready: 0,
    }
    log.programs.push(e)
    const gl = this,
      poll = () => {
        if (!gl.isProgram(p) || real.call(gl, p, DONE)) e.ready = performance.now()
        else setTimeout(poll, 4)
      }
    this.getExtension('KHR_parallel_shader_compile') && setTimeout(poll, 0)
    return r
  }
  const tick = () => {
    const n = performance.now()
    if (!log.menu && document.querySelector('.home nav')) log.menu = n
    if (!log.fight && document.body?.classList.contains('playing')) log.fight = n
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
try {
  for (let i = 0; i < runs; i++) {
    const b = await chromium.launch({
      headless: has('headless'),
      channel: process.env.BROWSER_CHANNEL,
      executablePath: process.env.CHROME_PATH,
      args: has('amd') ? ['--force_low_power_gpu'] : [],
    })
    const p = await b.newPage({ viewport: { width: 1920, height: 1080 } })
    await p.addInitScript(probe)
    await p.waitForTimeout(5000)
    await p.goto(url)
    await p.waitForFunction(() => __s.menu)
    if (has('eager')) {
      await p.evaluate(async () => {
        const c = (t) =>
          [...document.querySelectorAll('#ui .row')].find((r) => r.textContent.trim().startsWith(t)).click()
        c('Play')
        await new Promise((r) => setTimeout(r, 50))
        __s.press = performance.now()
        c('Horde')
      })
      await p.waitForFunction(() => __s.fight, null, { timeout: 60000 })
    }
    await p.waitForTimeout(3000)
    const s = await p.evaluate(() => __s)
    console.log(
      `run ${i + 1}: menu ${s.menu | 0} press ${s.press | 0} fight ${s.fight | 0} programs ${s.programs.length}`,
    )
    for (const e of s.programs.sort((a, c) => c.ready - a.ready))
      console.log(
        [e.at | 0, 'link', e.call.toFixed(1), 'ready+', (e.ready - e.at) | 0, e.name, e.chars, e.hint].join(
          ' ',
        ),
      )
    await b.close()
  }
} finally {
  server.kill()
}
