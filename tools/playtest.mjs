// Smoke test the built game through its public controls. No debug bridge or fixed combat seed.
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import sirv from 'sirv'
import { chromium } from 'playwright'
import { controller } from './controller.mjs'
import { couch } from './couch.mjs'
import { serveRooms } from '../server/rooms.ts'

const server = createServer(sirv('dist', { brotli: true }))
const sockets = serveRooms(server)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
const errors = []
let browser
const choose = (p, id) =>
  p
    .locator('[data-act="' + id + '"]')
    .first()
    .click()
const snap = (p, name) => p.screenshot({ path: 'output/playwright/' + name + '.png' })
const key = (p, name) => p.keyboard.press(name)
async function open() {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await p.goto(url)
  await p.locator('.home nav').waitFor()
  return p
}
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (!existsSync(chromium.executablePath()) ? 'chrome' : undefined),
    args: ['--enable-unsafe-swiftshader', '--disable-renderer-backgrounding'],
  })
  const a = await open()
  await a.locator('.logo').evaluate(async (logo) => {
    await Promise.all([
      logo.decode(),
      document.fonts.ready,
      ...document.getAnimations().map((a) => a.finished),
    ])
  })
  await snap(a, 'menu')
  await choose(a, 'guide')
  await choose(a, 'tutorial')
  const stage = (s) => a.locator('[data-stage="' + s + '"]').waitFor()
  await stage('move')
  await snap(a, 'whiteout')
  await a.keyboard.down('w')
  await stage('dash')
  await a.keyboard.up('w')
  await key(a, 'Space')
  await stage('water')
  const load = async (keys, name) => {
    for (const k of keys) await key(a, k)
    await a.locator('#mix').filter({ hasText: name }).waitFor()
  }
  const cast = async (keys, name, next) => {
    await load(keys, name)
    await a.mouse.click(640, 160)
    await stage(next)
  }
  await cast('1', 'Water', 'steam')
  await snap(a, 'tutorial')
  await cast('21', 'Steam', 'storm')
  await cast('13', 'Storm', 'meteor')
  await load('223', 'Meteor')
  await a.mouse.move(640, 310)
  await a.mouse.down({ button: 'right' })
  await a.waitForFunction(() => document.querySelector('#power')?.style.transform === 'scaleX(1)')
  const marker = await a.locator('.tag:not(.self)').boundingBox()
  await a.mouse.move(640, marker.y + 95)
  await snap(a, 'charged')
  await a.mouse.up({ button: 'right' })
  await stage('backfire')
  await load('1212', 'Backfire')
  await snap(a, 'misfire')
  await key(a, 'Shift')
  await stage('duel')
  await snap(a, 'duel')
  await load('223', 'Meteor')
  await a.mouse.down({ button: 'right' })
  await a.waitForFunction(() => document.querySelector('#power')?.style.transform === 'scaleX(1)')
  const beast = await a.locator('.tag:not(.self)').boundingBox()
  await a.mouse.move(640, beast.y + 75)
  await a.mouse.up({ button: 'right' })
  await a.locator('.debrief').waitFor()
  assert.equal(await a.locator('.duds span').count(), 6)
  const checkRecap = async (name) => {
    await a.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
    assert.ok(
      await a.locator('.results section').evaluate((s) => s.scrollWidth <= s.clientWidth + 1),
      'recap fits ' + name,
    )
    await snap(a, name)
  }
  await checkRecap('recap')
  await a.setViewportSize({ width: 844, height: 390 })
  await checkRecap('recap-wide')
  await a.setViewportSize({ width: 390, height: 844 })
  await checkRecap('recap-mobile')
  await choose(a, 'again')
  await stage('move')
  await snap(a, 'mobile')
  await a.setViewportSize({ width: 1280, height: 800 })
  await key(a, 'Escape')
  await choose(a, 'training')
  await a.locator('.tag:not(.self)').nth(2).waitFor()
  await key(a, 'Escape')
  await choose(a, 'numbers')
  assert.equal(await a.locator('[data-act=numbers] em').textContent(), 'Off')
  await choose(a, 'quit')
  await choose(a, 'style')
  await choose(a, 'skin1')
  await choose(a, 'face1')
  await choose(a, 'back')
  await choose(a, 'play')
  assert.equal(await a.locator('[data-act=difficulty] em').textContent(), 'easy')
  await choose(a, 'difficulty')
  await a.reload()
  await choose(a, 'options')
  assert.equal(await a.locator('[data-act=numbers] em').textContent(), 'Off')
  await choose(a, 'numbers')
  await choose(a, 'back')
  await choose(a, 'play')
  assert.equal(await a.locator('[data-act=difficulty] em').textContent(), 'normal')
  await choose(a, 'difficulty')
  assert.equal(await a.locator('[data-act=difficulty] em').textContent(), 'hard')
  await choose(a, 'difficulty')
  await choose(a, 'back')
  await choose(a, 'style')
  assert.equal(await a.locator('.item strong').textContent(), 'Afterglow')
  assert.match(await a.locator('.face-label').textContent(), /Rush/)
  await choose(a, 'back')
  const b = await open()
  await choose(a, 'play')
  await choose(a, 'rooms')
  await choose(a, 'hostPvp')
  const code = await a.locator('.copy').evaluate((el) => el.childNodes[1].textContent.trim())
  await b.goto(url + '/?room=' + code)
  await choose(b, 'join')
  await a.locator('.roster>div').nth(1).waitFor()
  await choose(a, 'launch')
  await Promise.all([a, b].map((p) => p.locator('#hp').waitFor()))
  await key(a, '1')
  await key(a, '3')
  await a.locator('#mix').filter({ hasText: 'Storm' }).waitFor()
  await a.mouse.click(640, 80)
  await snap(a, 'versus')
  await key(b, 'Escape')
  await choose(b, 'quit')
  await a.locator('.results').filter({ hasText: 'Victory' }).waitFor()
  await choose(a, 'return')
  await a.locator('.lobby').waitFor()
  await b.close()
  const phone = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  phone.on('pageerror', (e) => errors.push(e.message))
  await phone.goto(url)
  await phone.locator('[data-act=play]').tap()
  await phone.locator('[data-act=tutorial]').tap()
  await phone.locator('[data-stage=move]').filter({ hasText: 'Drag' }).waitFor()
  await snap(phone, 'touch')
  const stick = phone.locator('[data-touch=move]')
  const box = await stick.boundingBox()
  const touch = await phone.context().newCDPSession(phone)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + 10 }],
  })
  await phone.locator('[data-stage=dash]').waitFor()
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await phone.locator('[data-touch=dash]').tap()
  await phone.locator('[data-stage=water]').waitFor()
  await phone.locator('[data-k=x]').tap()
  await phone.locator('[data-touch=light]').tap()
  await phone.locator('[data-stage=steam]').waitFor()
  await snap(phone, 'touch-steam')
  await phone.setViewportSize({ width: 844, height: 390 })
  await snap(phone, 'touch-wide')
  await phone.close()
  const test = await open()
  await controller(test, url, choose, snap)
  await test.close()
  await couch(a, url, choose, snap)
  assert.deepEqual(errors, [])
  console.log(
    'Passed browser combat, cosmetics, private match, lobby, Windows fallback with a blocked browser API, four local pads, shared keyboard and both couch modes.',
  )
} finally {
  if (errors.length) console.error(errors)
  await browser?.close()
  for (const socket of sockets.clients) socket.terminate()
  server.close()
}
