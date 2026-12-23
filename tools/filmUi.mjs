// Watch the interface move on the local graphics card.
//
//   node tools/filmUi.mjs <outdir> <port> [--film] [--timing] [--cold=20] [--amd]
//
// Needs the dev server on that port. --film saves the browser's own frames and
// an ffmpeg concat list, --timing prints frame times per part of the tour, and
// --cold counts fresh loads where the menu's logo went missing.
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
const { chromium } = createRequire(path.resolve('package.json'))('playwright')
const [out, port] = process.argv.slice(2)
const flag = (n) => process.argv.includes('--' + n)
const cold = Number(process.argv.find((a) => a.startsWith('--cold='))?.slice(7) ?? 0)
const amd = flag('amd')
const url = `http://127.0.0.1:${port}/`
mkdirSync(out, { recursive: true })
const channel = process.env.BROWSER_CHANNEL || undefined
const launch = () =>
  chromium.launch({ channel, args: amd ? ['--force_low_power_gpu'] : ['--force_high_performance_gpu'] })
const view = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }
const wait = (p, ms) => p.waitForTimeout(ms)
const act = (p, a) => p.locator(`[data-act="${a}"]`).first().click()

// Dark logo ink inside the logo's box means it is on screen.
async function logoShown(p) {
  const shot = (await p.screenshot({ clip: { x: 150, y: 80, width: 300, height: 100 } })).toString('base64')
  return p.evaluate(async (data) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const c = new OffscreenCanvas(img.width, img.height),
      x = c.getContext('2d')
    x.drawImage(img, 0, 0)
    const d = x.getImageData(0, 0, c.width, c.height).data
    let dark = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] < 60) dark++
    return dark / (d.length / 4) > 0.05
  }, shot)
}
if (cold) {
  let gone = 0
  for (let i = 0; i < cold; i++) {
    const b = await launch(),
      p = await b.newPage(view)
    await p.goto(url)
    await p.locator('.home nav').waitFor()
    await wait(p, 3500)
    if (!(await logoShown(p))) {
      gone++
      await p.screenshot({ path: `${out}/vanished-${i}.png` })
    }
    await b.close()
  }
  console.log(JSON.stringify({ cold, vanished: gone, amd }))
}
async function run(p, mark) {
  const lab = (f, ...a) => p.evaluate(([f, a]) => window.__lab[f](...a), [f, a])
  const phase = (x) => p.waitForFunction((x) => window.__lab.game?.phase === x, x, { timeout: 60000 })
  await wait(p, 900)
  await mark('menu')
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp']) {
    await p.keyboard.press(k)
    await wait(p, 260)
  }
  await act(p, 'play')
  await wait(p, 900)
  await act(p, 'difficulty')
  await wait(p, 450)
  await act(p, 'next')
  await wait(p, 450)
  await act(p, 'difficulty')
  await wait(p, 450)
  await act(p, 'difficulty')
  await wait(p, 450)
  await p.keyboard.press('Escape')
  await wait(p, 900)
  await act(p, 'play')
  await wait(p, 700)
  await mark('start')
  await act(p, 'horde')
  await phase('playing')
  await mark('fight')
  await wait(p, 1500)
  for (const k of ['1', '2']) {
    await p.keyboard.press(k)
    await wait(p, 260)
  }
  await p.mouse.click(760, 220)
  await wait(p, 500)
  for (const k of ['2', '2', '3']) {
    await p.keyboard.press(k)
    await wait(p, 200)
  }
  await p.mouse.move(700, 250)
  await p.mouse.down({ button: 'right' })
  await wait(p, 1300)
  await p.mouse.up({ button: 'right' })
  await wait(p, 500)
  await p.evaluate(() =>
    window.__lab.act((g) => {
      g.actors[0].hp *= 0.6
    }),
  )
  await wait(p, 900)
  await p.evaluate(() =>
    window.__lab.act((g) => {
      g.actors[0].hp *= 0.35
    }),
  )
  await wait(p, 900)
  await lab('heal')
  await wait(p, 600)
  await mark('pause')
  await p.keyboard.press('Escape')
  await wait(p, 900)
  await act(p, 'options')
  await wait(p, 800)
  await act(p, 'audio')
  await wait(p, 900)
  for (let i = 0; i < 3; i++) {
    await p.keyboard.press('Escape')
    await wait(p, 600)
  }
  await lab('god', true)
  await mark('boss')
  await lab('boss')
  await phase('playing')
  await wait(p, 1500)
  for (const x of [0.75, 0.5, 0.25]) {
    await p.evaluate(
      (x) =>
        window.__lab.act((g) => {
          const b = g.actors.find((a) => a.kind === 'monolith')
          if (b) b.hp = b.maxHp * x
        }),
      x,
    )
    await wait(p, 650)
  }
  await mark('fell')
  await lab('killAll')
  await phase('draft')
  await wait(p, 3000)
  // Walk up to the left chest and wait for it to open.
  await p.evaluate(() =>
    window.__lab.act((g) => {
      const [spot] = g.draft.spots
      Object.assign(g.actors[0], { x: spot.x, z: spot.z + 1.5 })
    }),
  )
  await p.waitForFunction(() => window.__lab.game?.phase !== 'draft')
  await wait(p, 1500)
  await lab('god', false)
  await p.evaluate(() =>
    window.__lab.act((g) => {
      g.actors[0].kills = 23
      g.actors[0].damage = 1842
    }),
  )
  await mark('results')
  await lab('wipe')
  await p.locator('.finale section').waitFor({ timeout: 20000 })
  await wait(p, 3200)
  await act(p, 'quit')
  await wait(p, 1500)
}
if (flag('film') || flag('timing')) {
  const b = await launch(),
    p = await b.newPage(view)
  p.on('pageerror', (e) => console.log('ERR', e.message))
  await p.goto(url)
  await p.locator('.home nav').waitFor()
  await wait(p, 5000)
  console.log(
    await p.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    }),
  )
  if (flag('film')) {
    const cdp = await p.context().newCDPSession(p),
      list = []
    mkdirSync(out + '/f', { recursive: true })
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
      const name = `f/${String(list.length).padStart(5, '0')}.jpg`
      writeFileSync(`${out}/${name}`, Buffer.from(data, 'base64'))
      list.push([name, metadata.timestamp])
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 })
    await run(p, async () => {})
    await cdp.send('Page.stopScreencast')
    writeFileSync(
      out + '/list.txt',
      list
        .map(
          ([n, t], i) =>
            `file '${n}'\nduration ${Math.max(0.001, (list[i + 1]?.[1] ?? t + 0.05) - t).toFixed(4)}`,
        )
        .join('\n'),
    )
    console.log('frames', list.length, 'seconds', (list.at(-1)[1] - list[0][1]).toFixed(1))
  } else {
    await p.evaluate(() => {
      const F = (window.__F = [])
      let last = performance.now()
      window.__M = 'menu'
      requestAnimationFrame(function t() {
        const n = performance.now()
        F.push([window.__M, n - last])
        last = n
        requestAnimationFrame(t)
      })
    })
    await run(p, (m) =>
      p.evaluate((m) => {
        window.__M = m
      }, m),
    )
    const rows = await p.evaluate(() => window.__F),
      by = {}
    for (const [m, d] of rows) (by[m] ??= []).push(d)
    for (const [m, d] of Object.entries(by)) {
      d.sort((a, b) => a - b)
      console.log(
        m,
        JSON.stringify({
          n: d.length,
          median: +d[d.length >> 1].toFixed(1),
          p95: +d[Math.floor(d.length * 0.95)].toFixed(1),
          max: +d.at(-1).toFixed(0),
          over50: d.filter((x) => x > 50).length,
        }),
      )
    }
  }
  await b.close()
}
