// Smoke test the built game through its public controls. No debug bridge or fixed combat seed.
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import sirv from 'sirv'
import { chromium } from 'playwright'
import { controller } from './controller.mjs'
import { whiteout, waitForStride } from './whiteout.mjs'
import { couch } from './couch.mjs'
import { serveRooms } from '../server/rooms.ts'

const server = createServer(sirv('dist', { brotli: true }))
const sockets = serveRooms(server)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
// Keep the same CSS layout and controls on software-rendered CI workers.
const deviceScaleFactor = process.env.CI ? 0.375 : 1
const errors = []
let browser
const choose = (p, id) =>
  p
    .locator('[data-act="' + id + '"]')
    .first()
    .click()
const snap = (p, name) => {
  console.log('Capturing', name)
  return p.screenshot({ path: 'output/playwright/' + name + '.png' })
}
const key = (p, name) => p.keyboard.press(name)
async function open() {
  const p = await browser.newPage({ deviceScaleFactor, viewport: { width: 1280, height: 800 } })
  p.setDefaultTimeout(45000)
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
      ...document
        .getAnimations()
        .filter((a) => a.effect.getComputedTiming().endTime < Infinity)
        .map((a) => a.finished.catch(() => {})),
    ])
  })
  await snap(a, 'menu')
  await choose(a, 'trailer')
  await a.waitForFunction(() => document.querySelector('#trailer video')?.currentTime > 0.5)
  await a.locator('[data-film=sound]').click()
  assert.ok(await a.locator('#trailer video').evaluate((film) => film.muted))
  await key(a, 'Escape')
  await a.locator('#trailer').waitFor({ state: 'detached' })
  await choose(a, 'play')
  await choose(a, 'horde')
  await a.locator('#phase').filter({ hasText: 'Wave 1/5' }).waitFor()
  await a.evaluate(() => window.dispatchEvent(new Event('blur')))
  await choose(a, 'options')
  await a.screenshot({ animations: 'disabled', path: 'output/playwright/pause-settings.png' })
  await choose(a, 'numbers')
  assert.equal(await a.locator('[data-act=numbers] em').textContent(), 'Off')
  await choose(a, 'audio')
  await choose(a, 'track:next')
  // Pointer and keyboard both select menu rows, including after a track redraw.
  const slider = a.locator('#musicVolume')
  await slider.hover()
  const volume = Number(await slider.inputValue())
  await slider.press('ArrowLeft')
  assert.equal(Number(await slider.inputValue()), volume - 5)
  await snap(a, 'audio-pause')
  await key(a, 'Escape')
  await choose(a, 'bindings')
  await a.screenshot({ animations: 'disabled', path: 'output/playwright/keymap.png' })
  await choose(a, 'bind-clear')
  await key(a, 'z')
  await key(a, 'Escape')
  await key(a, 'Escape')
  await choose(a, 'resume')
  await key(a, '1')
  await a.locator('#mix').filter({ hasText: 'Water' }).waitFor()
  await key(a, 'z')
  await a.locator('#mix').filter({ hasText: 'Pulse' }).waitFor()
  await key(a, 'Escape')
  await choose(a, 'quit')
  await a.reload()
  await a.locator('.personal').filter({ hasText: 'Floor 1 · Wave 1' }).waitFor()
  await choose(a, 'style')
  // Up and down walk the fighter's parts, left and right swap what is worn.
  const worn = a.locator('.worn [data-act=part1]')
  assert.match(await worn.textContent(), /Weapon/)
  await key(a, 'ArrowUp')
  await key(a, 'ArrowLeft')
  assert.match(await worn.textContent(), /EyesLevels/)
  await key(a, 'ArrowUp')
  await choose(a, 'swap-1')
  assert.match(await worn.textContent(), /HeadBeat/)
  // The weapon keeps its class. Its paint, finish and charm follow it.
  for (let i = 0; i < 3; i++) await key(a, 'ArrowDown')
  await key(a, 'ArrowRight')
  assert.match(await worn.textContent(), /Weapon paintTangerine/)
  await key(a, 'ArrowDown')
  await key(a, 'ArrowRight')
  assert.match(await worn.textContent(), /FinishDripping/)
  await key(a, 'ArrowDown')
  await key(a, 'ArrowRight')
  assert.match(await worn.textContent(), /CharmInk drop/)
  // A first visit randomizes these three parts. Walk each rack once at most.
  for (const target of ['OutfitKnight', 'BackBolt cape', 'PaintAfterglow']) {
    await key(a, 'ArrowDown')
    const seen = new Set()
    for (let item = await worn.textContent(); item !== target; item = await worn.textContent()) {
      assert.ok(!seen.has(item), `Couldn't find ${target} before returning to ${item}`)
      seen.add(item)
      await key(a, 'ArrowRight')
    }
  }
  await choose(a, 'back')
  await choose(a, 'play')
  assert.equal(await a.locator('[data-act=difficulty] em').textContent(), 'easy')
  await choose(a, 'difficulty')
  await a.reload()
  await choose(a, 'options')
  await choose(a, 'audio')
  assert.equal(await a.locator('#soundtrack b').textContent(), 'Wet Plate')
  assert.equal(Number(await a.locator('#musicVolume').inputValue()), volume - 5)
  await a.locator('[data-act="track:back"]').click()
  assert.equal(await a.locator('#soundtrack b').textContent(), 'Shuffle')
  await choose(a, 'back')
  assert.equal(await a.locator('[data-act=numbers] em').textContent(), 'Off')
  await choose(a, 'bindings')
  assert.equal(await a.locator('[data-act=bind-clear] em').textContent(), 'Z')
  await choose(a, 'resetKeys')
  await choose(a, 'back')
  await choose(a, 'numbers')
  // Exercise the actual 1280x800 resolution cap even on scaled-down workers.
  const display = await a.context().newCDPSession(a)
  const scale = (ratio) =>
    display.send('Emulation.setDeviceMetricsOverride', {
      ...a.viewportSize(),
      deviceScaleFactor: ratio,
      mobile: false,
    })
  await scale(1)
  const height = () => a.locator('#scene').evaluate((canvas) => canvas.height)
  for (const [label, pixels] of [
    ['Ultra', 800],
    ['Low', 770],
    ['Auto', 800],
  ]) {
    await choose(a, 'quality')
    assert.equal(await a.locator('[data-act=quality] em').textContent(), label)
    assert.equal(await height(), pixels)
  }
  await scale(deviceScaleFactor)
  if (process.env.CI) {
    await choose(a, 'quality')
    await choose(a, 'quality')
  }
  await choose(a, 'back')
  await choose(a, 'play')
  assert.equal(await a.locator('[data-act=difficulty] em').textContent(), 'normal')
  await choose(a, 'difficulty')
  assert.equal(await a.locator('[data-act=difficulty] em').textContent(), 'hard')
  await choose(a, 'difficulty')
  await choose(a, 'back')
  await choose(a, 'style')
  for (const [part, name] of [
    ['skin', /Afterglow/],
    ['face', /Levels/],
    ['avatar', /Beat/],
    ['gear', /Knight/],
    ['accessory', /Bolt cape/],
    ['tint', /Tangerine/],
    ['finish', /Dripping/],
    ['charm', /Ink drop/],
  ])
    assert.match(await a.locator(`[data-act="part:${part}"]`).textContent(), name)
  await a.screenshot({ animations: 'disabled', path: 'output/playwright/fighter.png' })
  await choose(a, 'back')
  await choose(a, 'learn')
  await choose(a, 'guide')
  await choose(a, 'tips')
  await choose(a, 'back')
  await choose(a, 'recipes')
  await a.getByRole('button', { name: 'Combos' }).click()
  const finishers = new Set()
  for (let page = 0; page < 6; page++) {
    assert.equal(await a.locator('.tiers .chosen').textContent(), 'Combos')
    const choices = await a.locator('.spells span b').allTextContents()
    assert.equal(choices.length, 6)
    assert.ok(choices.includes('Supernova'))
    for (const name of choices) finishers.add(name)
    await key(a, 'ArrowRight')
  }
  assert.equal(finishers.size, 23)
  assert.equal(await a.locator('.tiers .chosen').textContent(), 'Basics')
  await choose(a, 'back')
  await choose(a, 'back')
  await choose(a, 'tutorial')
  await whiteout(a, choose, snap)
  await key(a, 'Escape')
  await choose(a, 'quit')
  const b = await open()
  await choose(a, 'play')
  await choose(a, 'friends')
  await choose(a, 'host')
  await choose(a, 'hostPvp')
  const code = await a.locator('.mode .code').textContent()
  await b.goto(url + '/?room=' + code)
  await choose(b, 'next')
  await choose(b, 'join')
  await a.locator('.lane:not(.open)').nth(1).waitFor()
  // The host picks the stage, and the guest reads it.
  await choose(a, 'stage:next')
  await b.locator('.venue em').filter({ hasText: 'Plain court' }).waitFor()
  assert.equal(await b.locator('button.venue').count(), 0)
  // A change made in one browser shows up in the other's lineup.
  const guest = b.locator('.lane').nth(1)
  const mine = guest.locator('.piece em')
  assert.equal(await mine.textContent(), 'ranger')
  await key(b, 'ArrowUp')
  assert.equal(await mine.textContent(), 'Blue')
  await key(b, 'ArrowRight')
  assert.equal(await mine.textContent(), 'Pink')
  await key(b, 'ArrowDown')
  await key(b, 'ArrowDown')
  await key(b, 'ArrowLeft')
  assert.equal(await mine.textContent(), 'Fat marker')
  await key(b, 'ArrowDown')
  await key(b, 'ArrowDown')
  await key(b, 'ArrowRight')
  assert.equal(await guest.locator('.piece small').textContent(), 'Head')
  await key(b, 'Escape')
  assert.equal(await mine.textContent(), 'ranger')
  await key(b, 'e')
  const role = await mine.textContent()
  assert.equal(role, 'warrior')
  await a.locator('.lane .piece em').filter({ hasText: role }).waitFor()
  await key(b, 'Enter')
  await a.locator('.lane.ready').waitFor()
  await key(b, 'ArrowLeft')
  assert.equal(await mine.textContent(), role)
  await snap(a, 'lobby')
  await choose(a, 'launch')
  await Promise.all([a, b].map((p) => p.locator('#hp').waitFor()))
  // Nobody can act until the round is called.
  await a.locator('.call').filter({ hasText: 'Fight!' }).waitFor()
  await key(a, '1')
  await key(a, '3')
  await a.locator('#mix').filter({ hasText: 'Storm' }).waitFor()
  await a.mouse.click(640, 80)
  await snap(a, 'versus')
  const reconnect = once(sockets, 'connection', { signal: AbortSignal.timeout(15000) })
  Array.from(sockets.clients).at(-1).terminate()
  await reconnect
  await b.locator('#hp').waitFor()
  await b.keyboard.down('s')
  await key(b, 'Space')
  await snap(b, 'warrior-dash')
  await b.mouse.click(640, 710, { button: 'right', delay: 350 })
  await snap(b, 'warrior-spin')
  await b.keyboard.up('s')
  await key(b, 'Escape')
  await choose(b, 'quit')
  await a.locator('.call.finish').filter({ hasText: 'Forfeit' }).waitFor()
  const results = a.locator('.results.finale').filter({ hasText: 'Victory' })
  await results.waitFor()
  assert.match(await results.locator('.kicker').textContent(), /Round 1/)
  assert.equal(await results.locator('.board .lead .won').textContent(), '1')
  await a.locator('[data-act=return]').waitFor()
  await a.screenshot({ animations: 'disabled', path: 'output/playwright/victory.png' })
  await choose(a, 'return')
  await a.locator('.lobby').waitFor()
  assert.match(await a.locator('.lineup').textContent(), /1 won/)
  // A ready guest who takes over a room must be able to edit before starting.
  await b.goto(url + '/?room=' + code)
  await choose(b, 'join')
  await choose(b, 'mine:ok')
  await a.locator('.lane.ready').waitFor()
  await choose(a, 'back')
  await b.locator('[data-act="launch"]').waitFor()
  await choose(b, 'mine:down')
  assert.equal(await b.locator('.piece small').textContent(), 'Weapon')
  await b.close()
  await a.close()
  const phone = await browser.newPage({
    deviceScaleFactor,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  })
  phone.setDefaultTimeout(45000)
  phone.on('pageerror', (e) => errors.push(e.message))
  await phone.goto(url)
  await phone.locator('[data-act=learn]').tap()
  await phone.locator('[data-act=tutorial]').tap()
  await phone.locator('.voice').first().waitFor()
  await phone.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect.getComputedTiming().endTime < Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  )
  await snap(phone, 'touch-radio')
  await phone.locator('[data-act=continue]').tap()
  await phone.locator('[data-stage=move]').filter({ hasText: 'Drag' }).waitFor()
  await snap(phone, 'touch')
  const stick = phone.locator('[data-touch=move]')
  const box = await stick.boundingBox()
  const touch = await phone.context().newCDPSession(phone)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + 10 }],
  })
  await waitForStride(phone)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height - 10 }],
  })
  await phone.locator('[data-stage=dash]').waitFor()
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await phone.locator('[data-touch=dash]').tap()
  await phone.locator('[data-stage=dash][data-count="1"]').filter({ hasText: 'sideways' }).waitFor()
  await phone.locator('[data-touch=dash]').tap()
  await phone.locator('[data-stage=water]').waitFor()
  await phone.locator('[data-k=x]').tap()
  await phone.locator('[data-touch=light]').tap()
  await phone.locator('[data-stage=water][data-count="1"]').waitFor()
  await snap(phone, 'touch-steam')
  await phone.setViewportSize({ width: 844, height: 390 })
  await snap(phone, 'touch-wide')
  await phone.close()
  const test = await open()
  await controller(test, url, choose, snap)
  await test.close()
  const party = await open()
  await couch(party, url, choose, snap)
  await party.close()
  const practice = await open()
  await choose(practice, 'prev')
  await choose(practice, 'learn')
  await choose(practice, 'brood')
  await practice.locator('#swarm.incoming').waitFor()
  await practice.locator('#swarm').filter({ hasText: '512 roaches' }).waitFor()
  await snap(practice, 'swarm-wave')
  await key(practice, '1')
  await key(practice, '2')
  await practice.mouse.down({ button: 'right' })
  await practice.waitForFunction(
    () =>
      parseInt(document.querySelector('#hp').textContent) < 178 &&
      document.querySelector('#delivery').textContent === 'spin',
  )
  await snap(practice, 'swarm-close')
  await practice.mouse.up({ button: 'right' })
  await practice.waitForFunction(() => parseInt(document.querySelector('#count').textContent) < 128)
  // Smashing the guardian keeps the fight and its health bar in view.
  assert.ok(await practice.locator('#impact').isHidden())
  assert.ok(await practice.locator('#boss.guardian-bar').isVisible())
  await snap(practice, 'swarm-clear')
  await practice.close()
  assert.deepEqual(errors, [])
  console.log(
    'Passed browser combat, cosmetics, private match, lobby, Windows fallback with a blocked browser API, four local pads, shared keyboard, both couch modes and swarm practice.',
  )
} catch (error) {
  for (const [i, page] of browser
    ?.contexts()
    .flatMap((c) => c.pages())
    .entries() ?? []) {
    await snap(page, 'failure-' + i).catch(() => {})
  }
  throw error
} finally {
  if (errors.length) console.error(errors)
  await browser?.close()
  for (const socket of sockets.clients) socket.terminate()
  server.close()
}
