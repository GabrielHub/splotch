// Play the top floor in real time, page by page, on the local graphics card.
//
//   node tools/finale.mjs <outdir> [--modes=solo,couch,online] [--seconds=9]
//
// It starts at wave 31 and lets each page run for a while before it clears it,
// then takes the Maker through its four acts and lets it go. It saves a picture
// of each, prints how long frames took, and fails on any page error. Online, it
// also checks that both players see the ground the room fights on.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { createServer as createHTTP } from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'
import { serveRooms } from '../server/rooms.ts'
import { cull, jump } from '../src/lab/sim.ts'
import { CROWN, placeOf } from '../src/systems/tower.ts'
import { upright } from '../src/systems/upright.ts'

const args = process.argv.slice(2)
const val = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const out = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'output/finale')
const modes = val('modes', 'solo,couch,online').split(','),
  seconds = Number(val('seconds', 9))
mkdirSync(out, { recursive: true })

let room
const http = createHTTP()
serveRooms(http, (game) => {
  room = game
})
const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'spa',
  logLevel: 'error',
})
http.on('request', vite.middlewares)
await new Promise((done) => http.listen(0, '127.0.0.1', done))
const url = 'http://127.0.0.1:' + http.address().port
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { headless: false, channel: process.env.BROWSER_CHANNEL }),
  args: ['--ignore-gpu-blocklist', '--force_high_performance_gpu', '--enable-unsafe-swiftshader'],
})
const errors = []
async function open(name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(name + ': ' + e.stack))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/404|favicon/.test(m.text())) errors.push(name + ': ' + m.text())
  })
  await page.addInitScript(() => {
    const frames = (window.__frames = [])
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      frames.push(now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  return page
}
const wait = (s) => new Promise((done) => setTimeout(done, s * 1000))
async function frames(page, mode, part) {
  const all = await page.evaluate(() => window.__frames.splice(0))
  const sorted = all.toSorted((a, b) => a - b)
  const at = (q) => sorted[Math.floor((sorted.length - 1) * q)]?.toFixed(1)
  console.log(
    `${mode} ${part}: ${all.length} frames, median ${at(0.5)} ms, p95 ${at(0.95)}, p99 ${at(0.99)}, worst ${at(1)}, over 50 ms: ${all.filter((f) => f > 50).length}`,
  )
}
const press = (page, act) => page.locator(`[data-act="${act}"]`).first().click()

// Everything that drives the match, wherever its rules are running. A function
// sent to a page can only use what it is given.
const local = (page) => ({
  jump: () => page.evaluate(() => __lab.jump(31)),
  keep: () =>
    page.evaluate(() => {
      __lab.god(true)
    }),
  phase: () => page.evaluate(() => [__lab.game.phase, __lab.game.wave]),
  clear: () =>
    page.evaluate(() => {
      __lab.act((g) => {
        g.remaining = 0
      })
      __lab.killAll()
    }),
  act: (n) =>
    page.evaluate((n) => {
      __lab.act((g) => {
        const boss = g.actors.find((a) => a.maker)
        Object.assign(boss.maker, { act: n - 1, lean: 0, shift: 0.01 })
      })
    }, n),
})
const remote = {
  jump: () => jump(room, 31),
  keep: () => {
    for (const a of room.actors) if (a.kind === 'player') Object.assign(a, { invuln: 1e6, hp: a.maxHp })
  },
  phase: () => [room.phase, room.wave],
  clear: () => {
    room.remaining = 0
    cull(room)
  },
  act: (n) => {
    const boss = room.actors.find((a) => a.maker)
    Object.assign(boss.maker, { act: n - 1, lean: 0, shift: 0.01 })
  },
}

async function until(game, phase, wave) {
  for (let i = 0; i < 400; i++) {
    const [p, w] = await game.phase()
    if (p === phase && w === wave) return
    await wait(0.1)
  }
  assert.fail(`never reached ${phase} on wave ${wave}: ${await game.phase()}`)
}
// Move about and cast, so that both sides have something to agree on.
async function roam(page, time) {
  const keys = ['w', 'd', 'a', 's']
  const end = Date.now() + time * 1000
  for (let i = 0; Date.now() < end; i++) {
    const key = keys[i % 4]
    await page.keyboard.down(key)
    await page.keyboard.press(String(1 + (i % 4)))
    await page.mouse.click(400 + ((i * 170) % 500), 360, { button: i % 3 ? 'left' : 'right', delay: 60 })
    await wait(0.35)
    await page.keyboard.up(key)
  }
}
// A page is always a little behind the room. A blow or a wave can open a gap for
// a moment, so what counts is that every gap closes again.
async function agree(pages) {
  for (const [i, page] of pages.entries()) {
    let apart = ['nothing yet']
    for (let tries = 0; apart.length && tries < 12; tries++) {
      await wait(0.4)
      const seen = await page.evaluate(() => {
        const g = __lab.game
        return {
          wave: g.wave,
          layout: g.layout,
          at: g.actors.filter((a) => a.kind === 'player').map((a) => [a.id, a.x, a.z]),
        }
      })
      assert.equal(seen.wave, room.wave)
      assert.equal(seen.layout, room.layout)
      apart = seen.at.flatMap(([id, x, z]) => {
        const a = room.actors.find((b) => b.id === id)
        const off = Math.hypot(a.x - x, a.z - z)
        return off < 1.2 ? [] : [`player ${i + 1} sees ${id} ${off.toFixed(2)} m from where it is`]
      })
    }
    assert.deepEqual(apart, [], placeOf(room))
  }
}

async function climb(mode, pages, game) {
  const [page] = pages
  await game.jump()
  await until(game, 'playing', 31)
  await game.keep()
  for (let wave = 31; wave <= 35; wave++) {
    await until(game, 'playing', wave)
    await game.keep()
    if (wave === 35) break
    await page.evaluate(() => window.__frames.splice(0))
    await Promise.all(pages.map((p) => roam(p, seconds)))
    await page.screenshot({ path: path.join(out, `${mode}-${wave}.png`) })
    await frames(page, mode, CROWN[wave - 31])
    if (game === remote) await agree(pages)
    await game.clear()
    await wait(1.4)
    await page.screenshot({ path: path.join(out, `${mode}-${wave}-turn.png`) })
    await until(game, 'intro', wave + 1)
    await frames(page, mode, 'page turn')
  }
  for (let act = 0; act < 4; act++) {
    if (act) await game.act(act)
    await wait(0.5)
    await Promise.all(pages.map((p) => roam(p, seconds)))
    await page.screenshot({ path: path.join(out, `${mode}-maker-${act}.png`) })
    await frames(page, mode, 'Maker act ' + act)
    if (game === remote) {
      assert.equal(upright(room), act === 1)
      await agree(pages)
    }
  }
  // Falling off a page hurts whatever has been promised, so patch everyone up.
  await game.keep()
  await game.clear()
  await wait(2)
  await page.screenshot({ path: path.join(out, `${mode}-leave.png`) })
  await wait(3)
  await page.screenshot({ path: path.join(out, `${mode}-town.png`) })
  await frames(page, mode, 'ending')
  await until(game, 'over', 35)
  assert.ok(await page.evaluate(() => __lab.game.winner), 'the team won')
  await wait(3.5)
  await page.screenshot({ path: path.join(out, `${mode}-over.png`) })
}

try {
  for (const mode of modes) {
    if (mode === 'solo') {
      const page = await open(mode)
      await page.goto(url + '/?lab&mode=horde&wave=30&god=1&bots=2&seed=7&difficulty=normal')
      await page.waitForFunction(() => window.__lab?.game)
      await climb(mode, [page], local(page))
      await page.close()
    } else if (mode === 'couch') {
      const page = await open(mode)
      await page.addInitScript(() => {
        const pads = Array.from({ length: 2 }, (_, index) => ({
          index,
          mapping: 'standard',
          connected: true,
          axes: [0, 0, 0, 0],
          buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        }))
        Object.defineProperty(navigator, 'getGamepads', { value: () => pads })
        window.__tap = async (...down) => {
          for (const rows of [down, []]) {
            pads.forEach((pad, i) =>
              pad.buttons.forEach((b, k) => {
                b.pressed = rows[i] === k
                b.value = Number(b.pressed)
              }),
            )
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
          }
        }
        // Two people who never stand still.
        window.__play = () =>
          setInterval(() => {
            const t = performance.now() / 700
            pads.forEach((pad, i) => {
              pad.axes = [Math.sin(t + i * 2), Math.cos(t * 0.8 + i), Math.sin(t * 2), Math.cos(t * 2)]
              const k = Math.floor(t * 3 + i) % 5
              pad.buttons.forEach((b, n) => {
                b.pressed = n === k || (k === 4 && n === 7)
                b.value = Number(b.pressed)
              })
            })
          }, 60)
      })
      await page.goto(url)
      await page.locator('.home nav').waitFor()
      for (const k of [0, 13, 13, 0]) await page.evaluate((k) => __tap(k), k)
      await page.locator('.friends nav').waitFor()
      await page.evaluate(() => __tap(0))
      await page.locator('.lineup').waitFor()
      await page.evaluate(() => __tap(null, 0))
      await page.evaluate(() => __tap(0, 0))
      await page.locator('#party .seat').last().waitFor()
      await page.evaluate(() => __play())
      await climb(mode, [page], local(page))
      await page.close()
    } else {
      const a = await open('online 1'),
        b = await open('online 2')
      await a.goto(url)
      await a.locator('.home nav').waitFor()
      for (const id of ['play', 'friends', 'host', 'hostHorde']) await press(a, id)
      const code = await a.locator('.mode .code').textContent()
      await b.goto(url + '/?room=' + code)
      await press(b, 'join')
      await a.locator('.lane:not(.open)').nth(1).waitFor()
      await b.bringToFront()
      await b.keyboard.press('Enter')
      await a.locator('.lane.ready').waitFor()
      await press(a, 'launch')
      await Promise.all([a, b].map((p) => p.locator('#hp').waitFor()))
      await climb(mode, [a, b], remote)
    }
  }
} finally {
  for (const e of new Set(errors)) console.error(e)
  await browser.close()
  await vite.close()
  http.close()
  http.closeAllConnections()
}
process.exit(errors.length ? 1 : 0)
