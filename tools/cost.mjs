// node tools/cost.mjs <look> [<look> ...] [--scene spells|court|<boss>] [--stage <stage>] [--at 4]
//   [--quality low] [--rounds 2] [--webgl]
//
// What a look costs, at 3840 x 2160 with no frame cap: whole frames counted with
// it off, on, off and on again. On a busy computer ask for a dozen rounds. They
// are shorter, and only the quietest third counts, since a neighbor can only ever
// add to a frame. `--at` plays a third of a second of a boss's entrance over and
// over, this many seconds into it. Runs wait for each other, since two at once
// would spoil both.
//
// `--stage` takes a stage of Versus by name, such as drowned-quarter, and holds the
// match still, so that what a stage draws can be told from what a fight does.
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs'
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
// Low draws a small picture, for the looks that make it large again.
const quality = flag('quality') ?? 'ultra'
const rounds = Number(flag('rounds') ?? 2)
const many = rounds > 4
const at = flag('at')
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
  await page.addInitScript(
    (quality) => localStorage.setItem('splotch.v1', JSON.stringify({ wardrobe: 2, role: 'mage', quality })),
    quality,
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
  else if (at)
    await page.evaluate(async (at) => {
      const { ENTRANCE } = await import('/src/systems/tower.ts')
      await __lab.restart()
      __lab.pause(true)
      const again = () => {
        __lab.act((g) => (g.timer = ENTRANCE - at - 0.3 * ((performance.now() / 300) % 1)))
        requestAnimationFrame(again)
      }
      again()
      // The title is still over the court.
      await new Promise((done) => setTimeout(done, 2500))
    }, Number(at))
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
    page.evaluate(
      async (span) => {
        let frames = 0
        const from = performance.now()
        await new Promise((done) => {
          const tick = () => (
            ++frames,
            performance.now() - from < span ? requestAnimationFrame(tick) : done()
          )
          requestAnimationFrame(tick)
        })
        return (performance.now() - from) / frames
      },
      many ? 1000 : 2500,
    )
  const set = (name, on) =>
    page.evaluate(async ([name, on]) => (await import('/src/looks.ts')).setLook(name, { on }), [name, on])
  const rows = {}
  if (!names.length) rows['the whole frame'] = { ms: +(await run()).toFixed(2) }
  for (const name of names) {
    // Say that this run is still going.
    utimesSync(lock, new Date(), new Date())
    const off = []
    const on = []
    for (let i = 0; i < rounds; i++)
      for (const [list, wanted] of [
        [off, false],
        [on, true],
      ]) {
        await set(name, wanted)
        await page.waitForTimeout(500)
        list.push(await run())
      }
    const quiet = (l) => l.toSorted((a, b) => a - b).slice(0, many ? Math.ceil(rounds / 3) : rounds)
    const mean = (l) => quiet(l).reduce((a, b, _, s) => a + b / s.length, 0)
    const spread = (l) => Math.max(...quiet(l)) - Math.min(...quiet(l))
    rows[name] = {
      'frame without (ms)': +mean(off).toFixed(2),
      'costs (ms)': +(mean(on) - mean(off)).toFixed(2),
      'runs differ by (ms)': +Math.max(spread(off), spread(on)).toFixed(2),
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
