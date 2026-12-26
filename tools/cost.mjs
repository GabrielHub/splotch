// node tools/cost.mjs <look> [<look> ...] [--scene spells|court|<boss>] [--stage <stage>] [--webgl]
//
// `--stage` takes a stage of Versus by name, such as drowned-quarter, and holds the
// match still, so that what a stage draws can be told from what a fight does.
// What a look costs, at 3840 x 2160 with no frame cap: whole frames counted with
// it off, on, off and on again. Runs wait for each other, since two at once would
// spoil both.
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf('--' + name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const stage = flag('stage')
const scene = stage ?? flag('scene') ?? 'spells'
const webgl = args.includes('--webgl')
const names = args.filter((a) => !a.startsWith('--'))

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
const cacheDir = mkdtempSync(join(tmpdir(), 'splotch-cost-'))
const server = await createServer({
  cacheDir,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'silent',
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
    args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'],
  })
  const page = await browser.newPage({ viewport: { width: 3840, height: 2160 } })
  const errors = new Set()
  page.on('pageerror', (e) => errors.add(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.add(m.text().slice(0, 300)))
  await page.addInitScript(() =>
    localStorage.setItem('splotch.v1', JSON.stringify({ wardrobe: 2, role: 'mage', quality: 'ultra' })),
  )
  const where = stage
    ? 'mode=versus&stage=' + stage
    : ['spells', 'court'].includes(scene)
      ? 'mode=training&role=mage'
      : 'mode=horde&boss=' + scene
  await page.goto(server.resolvedUrls.local[0] + `?lab&seed=7&god=1&${where}` + (webgl ? '&webgl' : ''))
  await page.locator('#hp').waitFor({ timeout: 60000 })
  await page.waitForTimeout(scene === 'spells' || scene === 'court' ? 3000 : 7500)
  if (stage) await page.evaluate(() => void __lab.pause(true))
  else if (scene !== 'court') await page.evaluate(() => void __lab.spawn('grunt', 24, 'center'))
  if (scene === 'spells')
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
  await page.waitForTimeout(1500)
  const run = () =>
    page.evaluate(async () => {
      let frames = 0
      const from = performance.now()
      await new Promise((done) => {
        const tick = () => (++frames, performance.now() - from < 2500 ? requestAnimationFrame(tick) : done())
        requestAnimationFrame(tick)
      })
      return (performance.now() - from) / frames
    })
  const set = (name, on) =>
    page.evaluate(async ([name, on]) => (await import('/src/looks.ts')).setLook(name, { on }), [name, on])
  const rows = {}
  if (!names.length) rows['the whole frame'] = { ms: +(await run()).toFixed(2) }
  for (const name of names) {
    const off = []
    const on = []
    for (let i = 0; i < 2; i++)
      for (const [list, wanted] of [
        [off, false],
        [on, true],
      ]) {
        await set(name, wanted)
        await page.waitForTimeout(500)
        list.push(await run())
      }
    const mean = (l) => l.reduce((a, b) => a + b) / l.length
    rows[name] = {
      'frame without (ms)': +mean(off).toFixed(2),
      'costs (ms)': +(mean(on) - mean(off)).toFixed(2),
      'runs differ by (ms)': +Math.max(Math.abs(off[0] - off[1]), Math.abs(on[0] - on[1])).toFixed(2),
    }
  }
  console.log(
    `${scene}, ${await page.evaluate(() => document.querySelector('#scene').dataset.backend)}, 3840 x 2160`,
  )
  console.table(rows)
  if (errors.size) console.log([...errors].slice(0, 5).join('\n'))
} finally {
  await browser?.close()
  await server.close()
  rmSync(cacheDir, { recursive: true, force: true })
  rmSync(lock, { recursive: true, force: true })
}
process.exit(0)
