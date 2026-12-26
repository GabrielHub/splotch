// node tools/frame.mjs [--scene court|spells|crowd|<boss>] [--root <checkout>] [--webgl]
//                      [--passes] [--pause] [--profile <out.json>] [--size 3840x2160] [--query a=1]
//
// Where a frame goes, with no frame cap: how long whole frames take, how much of
// that the page's own code needs, and how much is sent to the graphics card.
// `--passes` times every pass on the card, which only WebGPU allows. `--profile`
// lists the functions that cost the most. Runs wait for each other and for
// tools/cost.mjs, since two at once would spoil both.
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf('--' + name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const scene = flag('scene') ?? 'crowd'
const root = resolve(flag('root') ?? '.')
const profile = flag('profile')
const query = flag('query')
const [width, height] = (flag('size') ?? '3840x2160').split('x').map(Number)
const webgl = args.includes('--webgl')
const passes = args.includes('--passes')

const lock = join(tmpdir(), 'splotch-graphics-card.lock')
for (;;) {
  try {
    mkdirSync(lock)
    break
  } catch {
    // Left behind by a run that was cut off.
    if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 180000)
      rmSync(lock, { recursive: true, force: true })
    await new Promise((r) => setTimeout(r, 1000))
  }
}

// Runs in the page before the game does.
function watch(timed) {
  const log = (globalThis.__frame = { on: false, script: [], frames: 0, sent: {}, passes: {} })
  const add = (name, n = 1) => log.on && (log.sent[name] = (log.sent[name] ?? 0) + n)
  const raf = globalThis.requestAnimationFrame.bind(globalThis)
  globalThis.requestAnimationFrame = (fn) =>
    raf((now) => {
      const from = performance.now()
      fn(now)
      if (log.on) log.script.push(performance.now() - from)
    })
  const count = (proto, names, label) => {
    for (const name of names) {
      const own = proto[name]
      proto[name] = function (...a) {
        add(label ?? name)
        return own.apply(this, a)
      }
    }
  }
  const gl = globalThis.WebGL2RenderingContext?.prototype
  count(gl, ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'], 'draws')
  count(gl, ['bufferSubData', 'bufferData'], 'buffers written')
  if (!globalThis.GPUQueue) return
  count(GPURenderPassEncoder.prototype, ['draw', 'drawIndexed'], 'draws')
  count(GPURenderPassEncoder.prototype, ['setBindGroup', 'setPipeline'])
  count(GPUDevice.prototype, ['createBindGroup'])
  const write = GPUQueue.prototype.writeBuffer
  GPUQueue.prototype.writeBuffer = function (buffer, offset, data, from, size) {
    add('buffers written')
    const unit = data.BYTES_PER_ELEMENT ?? 1
    add('KB written', (size === undefined ? data.byteLength - (from ?? 0) * unit : size * unit) / 1024)
    return write.call(this, buffer, offset, data, from, size)
  }
  if (!timed) return
  // A pair of times for every pass, read back a few frames later.
  let set, resolved, device
  let used = []
  const MOST = 128
  const begin = (kind) => {
    const own = GPUCommandEncoder.prototype[kind]
    GPUCommandEncoder.prototype[kind] = function (d) {
      if (log.on && device && used.length < MOST) {
        const c = d?.colorAttachments?.[0]
        const at = used.length
        const name =
          kind === 'beginComputePass'
            ? 'compute ' + (d?.label ?? '')
            : (d.label || 'pass') +
              (c ? '' : ' (depth)') +
              (c?.resolveTarget ? ' resolved' : '') +
              ' ' +
              c?.loadOp
        used.push(name)
        d = Object.assign({}, d, {
          timestampWrites: {
            querySet: set,
            beginningOfPassWriteIndex: at * 2,
            endOfPassWriteIndex: at * 2 + 1,
          },
        })
        // Three's own descriptors keep these on the prototype chain.
        if (kind === 'beginRenderPass') {
          d.colorAttachments = arguments[0].colorAttachments
          d.depthStencilAttachment = arguments[0].depthStencilAttachment
        }
      }
      return own.call(this, d)
    }
  }
  begin('beginRenderPass')
  begin('beginComputePass')
  const ask = GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice = async function (d = {}) {
    device = await ask.call(this, {
      ...d,
      requiredFeatures: [...new Set([...(d.requiredFeatures ?? []), 'timestamp-query'])],
    })
    set = device.createQuerySet({ type: 'timestamp', count: MOST * 2 })
    resolved = device.createBuffer({ size: MOST * 16, usage: 0x200 | 0x4 })
    return device
  }
  const pool = []
  const end = async () => {
    raf(end)
    if (!log.on || !used.length) return
    const names = used
    used = []
    const out = pool.pop() ?? device.createBuffer({ size: MOST * 16, usage: 0x1 | 0x8 })
    const e = device.createCommandEncoder()
    e.resolveQuerySet(set, 0, names.length * 2, resolved, 0)
    e.copyBufferToBuffer(resolved, 0, out, 0, names.length * 16)
    device.queue.submit([e.finish()])
    await out.mapAsync(1)
    const t = new BigUint64Array(out.getMappedRange().slice(0))
    out.unmap()
    pool.push(out)
    const seen = {}
    names.forEach((name, i) => {
      const nth = (seen[name] = (seen[name] ?? 0) + 1)
      const row = (log.passes[name + (nth > 1 ? ' #' + nth : '')] ??= [])
      row.push(Number(t[i * 2 + 1] - t[i * 2]) / 1e6)
    })
    ;(log.passes['first to last'] ??= []).push(Number(t[names.length * 2 - 1] - t[0]) / 1e6)
  }
  raf(end)
}

// Never keep the others waiting for a page that will not load.
const over = setTimeout(() => {
  console.log('Gave up after two minutes')
  rmSync(lock, { recursive: true, force: true })
  process.exit(1)
}, 120000)
over.unref()
const cacheDir = mkdtempSync(join(tmpdir(), 'splotch-frame-'))
const server = await createServer({
  root,
  configFile: join(root, 'vite.config.ts'),
  cacheDir,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'silent',
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
    args: [
      '--disable-gpu-vsync',
      '--disable-frame-rate-limit',
      ...(passes ? ['--disable-dawn-features=timestamp_quantization'] : []),
    ],
  })
  const page = await browser.newPage({ viewport: { width, height } })
  const errors = new Set()
  page.on('pageerror', (e) => errors.add(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.add(m.text().slice(0, 300)))
  await page.addInitScript(watch, passes)
  await page.addInitScript(() =>
    localStorage.setItem('splotch.v1', JSON.stringify({ wardrobe: 2, role: 'mage', quality: 'ultra' })),
  )
  const staged = !['spells', 'court', 'crowd'].includes(scene)
  const where = staged ? 'mode=horde&boss=' + scene : 'mode=training&role=mage'
  const extra = (webgl ? '&webgl' : '') + (query ? '&' + query : '')
  await page.goto(server.resolvedUrls.local[0] + `?lab&seed=7&god=1&${where}` + extra)
  await page.locator('#hp').waitFor({ timeout: 60000 })
  await page.waitForTimeout(staged ? 7500 : 3500)
  if (scene === 'spells' || scene === 'crowd')
    await page.evaluate(async () => {
      const { ecs } = await import('/src/ecs/world.ts')
      const { RECIPES } = await import('/src/model.ts')
      const kinds = ['water', 'storm', 'fire', 'heal', 'growth', 'steam']
      __lab.act((g) =>
        kinds.forEach((kind, n) =>
          ecs(g).spawnField({
            id: 9000 + n,
            kind,
            x: -7 + 5 * (n % 3),
            z: n < 3 ? -3 : 3,
            r: 2,
            life: 600,
            duration: 601,
            color: RECIPES.x.color,
            owner: g.actors[0].id,
            spell: 'x',
            time: 0,
          }),
        ),
      )
    })
  if (staged || scene === 'crowd') await page.evaluate(() => void __lab.spawn('grunt', 24, 'center'))
  await page.waitForTimeout(1500)
  if (args.includes('--pause')) await page.evaluate(() => void __lab.pause(true))
  const run = (ms) =>
    page.evaluate(async (ms) => {
      const log = globalThis.__frame
      Object.assign(log, { on: true, script: [], sent: {}, passes: {} })
      const times = []
      let last = performance.now()
      const from = last
      await new Promise((done) => {
        const tick = () => {
          const now = performance.now()
          times.push(now - last)
          last = now
          if (now - from < ms) requestAnimationFrame(tick)
          else done()
        }
        requestAnimationFrame(tick)
      })
      log.on = false
      const n = times.length
      const at = (l, share) => l.sort((a, b) => a - b)[Math.floor(l.length * share)]
      return {
        frame: (last - from) / n,
        quick: at(times, 0.1),
        slowest: at(times, 0.95),
        script: log.script.reduce((a, b) => a + b, 0) / n,
        quickScript: at(log.script, 0.1),
        sent: Object.fromEntries(Object.entries(log.sent).map(([k, v]) => [k, +(v / n).toFixed(1)])),
        passes: Object.entries(log.passes).map(([pass, l]) => ({
          pass,
          'ms, middle': +at(l, 0.5).toFixed(3),
          'quickest tenth': +at(l, 0.1).toFixed(3),
          frames: l.length,
        })),
      }
    }, ms)
  await run(1000)
  const found = [await run(2500), await run(2500)]
  const [a, b] = found
  const both = (key) => +((a[key] + b[key]) / 2).toFixed(2)
  // Anything else that runs on this computer only makes a frame longer, so the
  // quickest tenth says more about the game than the mean does.
  const row = (mean, quick) => ({
    'ms, mean': both(mean),
    'runs differ by': +Math.abs(a[mean] - b[mean]).toFixed(2),
    'quickest tenth': both(quick),
  })
  const backend = await page.evaluate(() => document.querySelector('#scene').dataset.backend ?? 'webgl')
  console.log(`${scene}, ${backend}, ${width} x ${height}, ${root}`)
  console.table({
    'whole frame': row('frame', 'quick'),
    'page code': row('script', 'quickScript'),
  })
  console.log('sent to the card each frame', a.sent)
  if (passes) console.table(b.passes)
  if (profile) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 })
    await cdp.send('Profiler.start')
    const frames = await page.evaluate(async () => {
      let n = 0
      const from = performance.now()
      await new Promise((done) => {
        const tick = () => (++n, performance.now() - from < 4000 ? requestAnimationFrame(tick) : done())
        requestAnimationFrame(tick)
      })
      return n
    })
    const { profile: p } = await cdp.send('Profiler.stop')
    writeFileSync(profile, JSON.stringify(p))
    const nodes = new Map(p.nodes.map((n) => [n.id, { ...n, self: 0, children: n.children ?? [] }]))
    p.samples.forEach((id, i) => (nodes.get(id).self += p.timeDeltas[i] / 1000))
    const named = ({ callFrame: { functionName, url, lineNumber } }) =>
      `${functionName || '(anonymous)'} ${url
        .split('/')
        .slice(-2)
        .join('/')
        .replace(/[?].*/, '')}:${lineNumber + 1}`
    const own = {}
    const total = {}
    const walk = (id, above) => {
      const n = nodes.get(id)
      const name = named(n)
      let sum = n.self
      const fresh = !above.has(name)
      if (fresh) above.add(name)
      for (const c of n.children) sum += walk(c, above)
      own[name] = (own[name] ?? 0) + n.self
      if (fresh) {
        total[name] = (total[name] ?? 0) + sum
        above.delete(name)
      }
      return sum
    }
    walk(p.nodes[0].id, new Set())
    const top = (rows, most) =>
      Object.entries(rows)
        .filter(([k]) => !/^\((idle|root|program)/.test(k))
        .sort((x, y) => y[1] - x[1])
        .slice(0, most)
        .map(([name, ms]) => ({ name, 'ms a frame': +(ms / frames).toFixed(3) }))
    console.log('its own time')
    console.table(top(own, 45))
    console.log('with everything it calls')
    console.table(top(total, 60))
  }
  if (errors.size) console.log([...errors].slice(0, 5).join('\n'))
} finally {
  await browser?.close()
  await server.close()
  rmSync(cacheDir, { recursive: true, force: true })
  rmSync(lock, { recursive: true, force: true })
}
process.exit(0)
