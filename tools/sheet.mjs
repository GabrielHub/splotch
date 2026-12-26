// node tools/sheet.mjs stages <out.png> [--view gray|three-values|bodies|every-solid] [--seed 7] [--only bindery,high-court]
// node tools/sheet.mjs kit <out.png>
//
// The whole tower on one sheet, in the order a run meets it, each stage over the
// colors it is lit with and the ones that fill the picture. Or every part the
// courts are built from, beside a person two metres tall.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf('--' + name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const view = flag('view') ?? 'color'
const seed = Number(flag('seed') ?? 7)
const only = flag('only')?.split(',')
const [what = 'stages', out = what + '.png'] = args
const plain = (name) => name.toLowerCase().replaceAll(' ', '-')

const cacheDir = mkdtempSync(join(tmpdir(), 'splotch-sheet-'))
const server = await createServer({
  cacheDir,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'silent',
})
let browser
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.on('pageerror', (e) => console.log(e.message))
  await page.goto(server.resolvedUrls.local[0] + '?lab&mode=training&god=1&seed=' + seed)
  await page.locator('#hp').waitFor({ timeout: 60000 })
  return page
}

// One stage, a moment into its first wave, with nothing over it.
async function photograph(page, stage) {
  await page.evaluate(
    async ({ stage, seed, view }) => {
      const { climb, CROWN, FLOOR_WAVES, FLOORS } = await import('/src/systems/tower.ts')
      const top = CROWN.indexOf(stage)
      let run = seed
      while (top < 0 && !climb(run).includes(stage)) run++
      const wave =
        top < 0 ? climb(run).indexOf(stage) * FLOOR_WAVES + 1 : (FLOORS - 1) * FLOOR_WAVES + 1 + top
      await __lab.start({ mode: 'horde', seed: run, wave, god: 1, speed: 4 })
      __lab.run('view.' + view)
    },
    { stage, seed, view },
  )
  // The way in takes a few seconds, at four times the pace.
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    __lab.speed(1)
    document.querySelector('#hud').style.visibility = 'hidden'
  })
  await page.waitForTimeout(900)
  return page.screenshot()
}

const WIDE = 560
const HIGH = 315
const STRIP = 62
// Lay the pictures out with the colors under each. The last five are counted
// from the picture, in steps wide enough that ink and its halftone are one color.
const compose = (page, rows) =>
  page.evaluate(
    async ({ rows, WIDE, HIGH, STRIP }) => {
      const { floorCards } = await import('/src/floorCards.ts')
      const { daylight } = await import('/src/stageLight.ts')
      const across = 4
      const sheet = new OffscreenCanvas(WIDE * across, (HIGH + STRIP) * Math.ceil(rows.length / across))
      const ctx = sheet.getContext('2d')
      ctx.fillStyle = '#17131f'
      ctx.fillRect(0, 0, sheet.width, sheet.height)
      for (const [i, { stage, picture }] of rows.entries()) {
        const [x, y] = [(i % across) * WIDE, Math.floor(i / across) * (HIGH + STRIP)]
        const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + picture)).blob())
        ctx.drawImage(image, x, y, WIDE - 4, HIGH)
        const { data } = ctx.getImageData(x, y, WIDE - 4, HIGH)
        const found = new Map()
        for (let p = 0; p < data.length; p += 4) {
          const key = (data[p] >> 5) * 64 + (data[p + 1] >> 5) * 8 + (data[p + 2] >> 5)
          const sum = found.get(key) ?? [0, 0, 0, 0]
          for (let c = 0; c < 3; c++) sum[c] += data[p + c]
          sum[3]++
          found.set(key, sum)
        }
        const most = [...found.values()]
          .sort((a, b) => b[3] - a[3])
          .slice(0, 5)
          .map(([r, g, b, n]) => `rgb(${[r, g, b].map((v) => Math.round(v / n)).join()})`)
        const { key, ink, haze } = daylight(stage)
        const swatches = [
          ['ink of it', floorCards[stage].color],
          ['key', key],
          ['shade', ink],
          ['haze', haze],
          ...most.map((c) => ['', c]),
        ]
        const wide = (WIDE - 4) / swatches.length
        swatches.forEach(([label, color], n) => {
          ctx.fillStyle = color
          ctx.fillRect(x + n * wide, y + HIGH + 22, wide, STRIP - 26)
          ctx.fillStyle = '#17131f'
          ctx.font = '11px sans-serif'
          ctx.fillText(label, x + n * wide + 4, y + HIGH + 36)
        })
        ctx.fillStyle = '#fff'
        ctx.font = 'bold 15px sans-serif'
        ctx.fillText(stage, x + 6, y + HIGH + 16)
      }
      const reader = new FileReader()
      reader.readAsDataURL(await sheet.convertToBlob({ type: 'image/png' }))
      await new Promise((done) => (reader.onload = done))
      return reader.result
    },
    { rows, WIDE, HIGH, STRIP },
  )

const save = (url) => {
  writeFileSync(resolve(out), Buffer.from(url.split(',')[1], 'base64'))
  console.log(resolve(out))
}
try {
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
  })
  if (what === 'kit') {
    const page = await open()
    await page.waitForTimeout(2500)
    save(
      await page.evaluate(async () => {
        const { kitSheet } = await import('/src/lab/kit.ts')
        const reader = new FileReader()
        reader.readAsDataURL(await kitSheet(__lab.world))
        await new Promise((done) => (reader.onload = done))
        return reader.result
      }),
    )
  } else {
    const first = await open()
    // The order a run can meet them in, from the foot of the tower to its crown.
    const order = await first.evaluate(async () => {
      const { PLACES, climb, CROWN } = await import('/src/systems/tower.ts')
      const seen = new Map()
      for (let run = 0; run < 400; run++)
        climb(run).forEach((place, n) => seen.set(place, [...(seen.get(place) ?? []), n]))
      const mean = (place) => seen.get(place).reduce((a, b) => a + b) / seen.get(place).length
      return [...PLACES.filter((p) => !CROWN.includes(p)).toSorted((a, b) => mean(a) - mean(b)), ...CROWN]
    })
    const wanted = order.filter((stage) => !only || only.includes(plain(stage)))
    // Two at a time keeps the whole tower under a minute.
    const pages = [first, ...(wanted.length > 1 ? [await open()] : [])]
    const rows = []
    await Promise.all(
      pages.map(async (page, k) => {
        for (let i = k; i < wanted.length; i += pages.length)
          rows[i] = { stage: wanted[i], picture: (await photograph(page, wanted[i])).toString('base64') }
      }),
    )
    save(await compose(first, rows))
  }
} finally {
  await browser?.close()
  await server.close()
  rmSync(cacheDir, { recursive: true, force: true })
}
process.exit(0)
