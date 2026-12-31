// node tools/looks.mjs <out folder> [--root <checkout>] [--shard 1/3] [--query webgl]
//   [--only floor-hush,spells] [--without motes,bokeh]
// node tools/looks.mjs --compare <folder a> <folder b>
//
// Photograph every stage, the spell surfaces and the menus, with a fixed clock
// and fixed randomness, so two renderers can be laid side by side.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf('--' + name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const launch = () =>
  chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
  })

const GUARDS =
  'monolith undertow thicket kingpin gutter bellows hellbox hush verdict dollop piggy lampblack'.split(' ')
const FIELDS = ['water', 'storm', 'fire', 'heal', 'growth', 'steam']
const horde = { mode: 'horde', seed: 7, god: 1 }
const SHOTS = [
  // The first wave of the floor each boss guards, then the boss itself.
  ...GUARDS.map((boss) => ({ name: 'floor-' + boss, start: { ...horde, boss }, back: 4, run: 5200 })),
  ...GUARDS.map((boss) => ({ name: 'boss-' + boss, start: { ...horde, boss }, run: 7600 })),
  ...[31, 32, 33, 34, 35].map((wave) => ({ name: 'crown-' + wave, start: { ...horde, wave }, run: 5200 })),
  { name: 'versus', start: { mode: 'versus', seed: 7, god: 1 }, run: 5200 },
  {
    name: 'spells',
    start: { mode: 'training', role: 'mage', seed: 7, god: 1 },
    run: 3000,
    fields: true,
    after: 900,
  },
  {
    name: 'crowd',
    start: { mode: 'training', role: 'mage', seed: 7, god: 1 },
    run: 3000,
    crowd: 24,
    after: 1200,
  },
]

async function compare(a, b) {
  const browser = await launch()
  const page = await browser.newPage()
  const url = (f) => 'data:image/png;base64,' + readFileSync(f).toString('base64')
  const rows = []
  for (const file of readdirSync(a).filter((f) => f.endsWith('.png') && existsSync(resolve(b, f)))) {
    const diff = await page.evaluate(
      async ([one, two]) => {
        const read = async (src) => {
          const bitmap = await createImageBitmap(await (await fetch(src)).blob())
          const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
          ctx.drawImage(bitmap, 0, 0)
          return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
        }
        const [x, y] = [await read(one), await read(two)]
        let sum = 0
        let far = 0
        for (let i = 0; i < x.length; i += 4) {
          const d = Math.max(
            Math.abs(x[i] - y[i]),
            Math.abs(x[i + 1] - y[i + 1]),
            Math.abs(x[i + 2] - y[i + 2]),
          )
          sum += d
          if (d > 40) far++
        }
        return [sum / (x.length / 4), (400 * far) / x.length]
      },
      [url(resolve(a, file)), url(resolve(b, file))],
    )
    rows.push({
      shot: file.slice(0, -4),
      'mean difference (0-255)': +diff[0].toFixed(2),
      'pixels clearly off (%)': +diff[1].toFixed(2),
    })
  }
  await browser.close()
  console.table(rows.sort((p, q) => q['pixels clearly off (%)'] - p['pixels clearly off (%)']))
}

// Loading waits on frames, and with the clock held, frames wait on us.
async function settled(page, run, arg) {
  await page.evaluate(
    ([source, value]) => {
      globalThis.__settled = false
      const done = () => (globalThis.__settled = true)
      Promise.resolve((0, eval)('(' + source + ')')(value)).then(done, done)
    },
    [run.toString(), arg],
  )
  for (let n = 0; n < 300; n++) {
    await page.clock.runFor(16)
    if (await page.evaluate(() => __settled)) return
  }
  throw new Error('Still waiting after 300 frames: ' + run)
}

async function photograph(out, root, { shard, query, only, without }) {
  mkdirSync(out, { recursive: true })
  const [part, parts] = (shard ?? '1/1').split('/').map(Number)
  // Shards run side by side, perhaps on somebody's checkout. Share no cache.
  const cacheDir = mkdtempSync(join(tmpdir(), 'splotch-looks-'))
  const server = await createServer({
    root,
    cacheDir,
    configFile: resolve(root, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    logLevel: 'error',
  })
  let browser
  const errors = []
  try {
    await server.listen()
    browser = await launch()
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await page.addInitScript(() => {
      let s = 1
      globalThis.__reseed = () => (s = 1)
      Math.random = () => {
        s = (s + 0x6d2b79f5) | 0
        let t = Math.imul(s ^ (s >>> 15), 1 | s)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
    })
    await page.clock.install({ time: 0 })
    await page.goto(server.resolvedUrls.local[0] + '?lab&mode=training&seed=7' + (query ? '&' + query : ''))
    await page.locator('#hp').waitFor({ timeout: 60000 })
    // Hold the clock from here on. Every frame of every shot is asked for, so a
    // fight has always run for the same number of ticks when it is photographed.
    await page.waitForTimeout(1500)
    await page.clock.pauseAt(3600000)
    if (without)
      await page.evaluate(async (names) => {
        const { setLook } = await import('/src/looks.ts')
        for (const name of names.split(',')) setLook(name, { on: false })
      }, without)
    const wanted = only ? SHOTS.filter((s) => only.split(',').includes(s.name)) : SHOTS
    for (const [i, shot] of wanted.entries()) {
      if (i % parts !== part - 1) continue
      await settled(page, (s) => __lab.start(s), shot.start)
      // Begin again from the first tick, now that everything is loaded.
      await settled(page, () => __lab.restart())
      if (shot.back) await page.evaluate((n) => __lab.jump(__lab.game.wave - n), shot.back)
      await page.evaluate(() => __reseed())
      await page.clock.runFor(shot.run)
      if (shot.fields)
        await page.evaluate(async (kinds) => {
          const { ecs } = await import('/src/ecs/world.ts')
          const { RECIPES } = await import('/src/model.ts')
          __lab.act((g) =>
            kinds.forEach((kind, n) =>
              ecs(g).spawnField({
                id: 9000 + n,
                kind,
                x: -7 + 5 * (n % 3),
                z: n < 3 ? -3 : 3,
                r: 2,
                life: 60,
                duration: 61,
                color: RECIPES.x.color,
                owner: g.actors[0].id,
                spell: 'x',
                time: 0,
              }),
            ),
          )
        }, FIELDS)
      if (shot.crowd) await page.evaluate((n) => void __lab.spawn('grunt', n, 'center'), shot.crowd)
      if (shot.after) await page.clock.runFor(shot.after)
      await page.screenshot({ path: resolve(out, shot.name + '.png') })
    }
    if (part === 1)
      writeFileSync(
        resolve(out, 'renderer.txt'),
        await page.evaluate(
          () => document.querySelector('#scene').dataset.backend ?? 'webgl (before the port)',
        ),
      )
  } finally {
    await browser?.close()
    await server.close()
    rmSync(cacheDir, { recursive: true, force: true })
  }
  if (errors.length) console.log([...new Set(errors)].slice(0, 12).join('\n'))
}

const at = args.indexOf('--compare')
if (at >= 0) await compare(resolve(args[at + 1]), resolve(args[at + 2]))
else {
  const root = resolve(flag('root') ?? '.')
  const choices = { shard: flag('shard'), query: flag('query'), only: flag('only'), without: flag('without') }
  await photograph(resolve(args[0] ?? 'looks'), root, choices)
}
process.exit(0)
