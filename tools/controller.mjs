import { waitForStride } from './whiteout.mjs'
import assert from 'node:assert/strict'

// Exercise the real input reader and in-game menus with an embedded webview
// that denies the standard Gamepad API. Only the Windows endpoint is mocked.
export async function controller(p, url, choose, snap) {
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
  })
  let publish
  let sample = '[]'
  await p.routeWebSocket('**/local-xinput', (socket) => {
    // The Windows bridge repeats held input every 250 ms. Without this
    // heartbeat, a long dash cooldown on software WebGL looks like a lost pad.
    publish = (next) => {
      sample = next
      socket.send(sample)
    }
    publish('[]')
    const timer = setInterval(() => socket.send(sample), 250)
    p.once('close', () => clearInterval(timer))
  })
  await p.goto(url)
  await choose(p, 'pads')
  await p.locator('#padHint').filter({ hasText: 'blocked' }).waitFor()
  await choose(p, 'native')
  await p.locator('#padStatus').filter({ hasText: 'No pad' }).waitFor()
  const send = (buttons = 0, lt = 0, rt = 0, x = 0, y = 0, rx = 0, ry = 0) =>
    publish(JSON.stringify([[2, buttons, lt, rt, x, y, rx, ry]]))
  send(4096 | 8192 | 16384 | 32768, 128, 255, -32768, 0, 0, 32767)
  await p.locator('#padHint').filter({ hasText: 'Pad 3' }).waitFor()
  assert.deepEqual(await p.locator('.pushed').allTextContents(), ['A', 'B', 'X', 'Y', 'LT', 'RT'])
  const sticks = await p.locator('.test-stick i').evaluateAll((nodes) => nodes.map((n) => n.style.transform))
  assert.deepEqual(sticks, ['translate(-132%, 0%)', 'translate(0%, -132%)'])
  await snap(p, 'controller')
  publish('[]')
  await p.locator('#padStatus').filter({ hasText: 'No pad' }).waitFor()
  send()
  await p.locator('#padStatus').filter({ hasText: '1 pad connected' }).waitFor()
  await choose(p, 'back')
  await choose(p, 'learn')
  await choose(p, 'tutorial')
  await p.locator('.voice').first().waitFor()
  send(4096)
  send()
  await p.locator('[data-stage=move]').waitFor()
  send(0, 0, 0, 0, -32768)
  await waitForStride(p)
  send(0, 0, 0, 0, 32767)
  await p.locator('[data-stage=dash]').filter({ hasText: 'RB' }).waitFor()
  send(512)
  send()
  await p.locator('[data-stage=dash][data-count="1"]').filter({ hasText: 'RB' }).waitFor()
  send(512)
  await p.locator('[data-stage=water]').waitFor()
  send()
  send(16384)
  // On slow frames the dashes can end past the Sentinel, out of reach. Walk
  // back until the lesson offers the cast.
  await p
    .locator('[data-stage=water]')
    .filter({ hasText: /LT|Move closer/ })
    .waitFor()
  if (await p.locator('[data-stage=water]').filter({ hasText: 'Move closer' }).count())
    send(0, 0, 0, 0, -32768)
  await p.locator('[data-stage=water]').filter({ hasText: 'LT' }).waitFor()
  send()
  await snap(p, 'tutorial-pad')
  send(16)
  await p.locator('.pause').waitFor()
  send()
  await choose(p, 'training')
  await p.locator('#hp').waitFor()
  send(16384)
  send()
  send(8192)
  send()
  await p.locator('#mix').filter({ hasText: 'Steam' }).waitFor()
  send(0, 185)
  await p
    .locator('#delivery')
    .filter({ hasText: /^projectile$/i })
    .waitFor()
  send()
  await p.locator('#mix').filter({ hasText: 'Pulse' }).waitFor()
  send(4096)
  send()
  send(16384)
  send(0, 0, 255)
  await p.locator('#mix').filter({ hasText: 'Bloom' }).waitFor()
  await p
    .locator('#delivery')
    .filter({ hasText: /^mortar$/i })
    .waitFor()
  send()
  await p.locator('#mix').filter({ hasText: 'Pulse' }).waitFor()
  publish('[]')
  await p.locator('.pause nav').waitFor()
}
