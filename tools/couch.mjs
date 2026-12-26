import assert from 'node:assert/strict'

// Drive the browser Gamepad API, leaving the menu, input sampling, shared
// camera, HUD and actual match simulation on their live paths.
export async function couch(p, url, choose, snap) {
  await p.addInitScript(() => {
    const pads = Array.from({ length: 4 }, (_, index) => ({
      index,
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }))
    Object.defineProperty(navigator, 'getGamepads', { value: () => pads })
  })
  await p.goto(url)
  await p.locator('.home nav').waitFor()
  const frame = () =>
    p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  const hold = async (buttons) => {
    await p.evaluate(
      (buttons) =>
        navigator.getGamepads().forEach((pad, i) => {
          pad.buttons.forEach((b, k) => {
            b.pressed = buttons[i] === k
            b.value = Number(b.pressed)
          })
        }),
      buttons,
    )
    await frame()
  }
  const tap = async (...buttons) => {
    await hold(buttons)
    await hold([])
  }
  const axes = async (rows) => {
    await p.evaluate(
      (rows) =>
        navigator.getGamepads().forEach((pad, i) => {
          pad.axes = rows[i] ?? [0, 0, 0, 0]
        }),
      rows,
    )
    await frame()
  }
  await tap(0)
  await tap(13)
  await tap(13)
  await tap(0)
  await p.locator('.friends nav').waitFor()
  await tap(0)
  await p.locator('.lineup').waitFor()
  await tap(null, 0, 0, 0)
  const seats = p.locator('.lane:not(.open)')
  assert.equal(await seats.count(), 4)
  assert.match(await seats.nth(3).textContent(), /Pad 4/)
  const value = (i) => seats.nth(i).locator('.piece em').textContent()
  const weapon = (i) => seats.nth(i).locator('.detail').textContent()
  // One player changes class while a second wraps through weapons and a third picks an outfit.
  await tap(null, null, 13, 13)
  await tap(null, 15, 14, 13)
  assert.equal(await value(1), 'warrior')
  assert.equal(await value(2), 'Paint roller')
  assert.equal(await seats.nth(3).locator('.piece small').textContent(), 'Outfit')
  const outfit = await value(3)
  await tap(null, null, 1, 15)
  assert.notEqual(await value(3), outfit)
  // Back returns to Class. A new class starts at its first weapon, and going back restores the pick.
  assert.equal(await value(2), 'warrior')
  await tap(null, null, 15, 13)
  assert.equal(await value(2), 'mage')
  assert.match(await weapon(2), /Gloves/)
  await tap(null, null, 14, 15)
  assert.match(await weapon(2), /Paint roller/)
  assert.equal(await value(3), 'Skip')
  await tap(null, null, 13, 1)
  await tap(null, null, 15)
  assert.equal(await value(2), 'Brushblade')
  await tap(null, null, 1)
  await snap(p, 'lineup')
  await choose(p, 'mode')
  await tap(null, 2)
  await tap(null, 2)
  assert.match(await p.locator('.mode').textContent(), /Versus/)
  // The rest of this walks set distances, so keep the shuffle out of it.
  assert.equal(await p.locator('.venue em').textContent(), 'Shuffle')
  await tap(3)
  assert.equal(await p.locator('.venue em').textContent(), 'Plain court')
  await tap(12)
  assert.equal(await value(0), 'Yellow')
  await choose(p, 'seat0:back')
  await choose(p, 'seat0:down')
  await choose(p, 'seat0:left')
  assert.equal(await value(0), 'Stamp seal')
  await choose(p, 'seat0:team')
  assert.equal(await value(0), 'Yellow')
  await tap(0, 0, 0)
  // Directional input and bumpers cannot change a ready fighter.
  await tap(15, 13, 5)
  assert.equal(await p.locator('.lane.ready').count(), 3)
  assert.equal(await value(0), 'mage')
  assert.equal(await value(2), 'warrior')
  await tap(null, 1)
  assert.equal(await p.locator('.lane.ready').count(), 2)
  await tap(null, 0, null, 0)
  await p.locator('#party .seat').last().waitFor()
  assert.equal(await p.locator('#party .seat').count(), 4)
  assert.match(await p.locator('#phase').textContent(), /First to/)
  // Nobody can act until the round is called.
  await p.locator('.call').filter({ hasText: 'Fight!' }).waitFor()
  await tap(1, 2, 3, 0)
  await tap(1, 1, 3, 0)
  await tap(3, 3, 3, 0)
  await tap(1, 0)
  const loads = () => p.locator('.seat .slots').allTextContents()
  assert.deepEqual(await loads(), ['BBYB', 'XBYA', 'YYY', 'AAA'])
  await hold([7, 6, 7, 6])
  await p.waitForFunction(() =>
    [0, 1, 2, 3].every((i) => document.querySelector('#force' + i)?.style.transform === 'scaleX(1)'),
  )
  await snap(p, 'four-pads')
  await hold([7, 6])
  assert.deepEqual(await loads(), ['BBYB', 'XBYA', '', ''])
  await hold([])
  assert.deepEqual(await loads(), ['', '', '', ''])
  await p.waitForTimeout(550)
  await snap(p, 'crossfire')
  await axes([
    [0, 1, 0, 0],
    [1, 0, 0, 0],
    [0, -1, 0, 0],
    [-1, 0, 0, 0],
  ])
  await p.waitForTimeout(1700)
  await axes([])
  const visible = await p.locator('.tag.local').evaluateAll((nodes) =>
    nodes.every((node) => {
      const r = node.getBoundingClientRect()
      return (
        !node.classList.contains('off') &&
        r.left > 0 &&
        r.right < innerWidth &&
        r.top > 0 &&
        r.bottom < innerHeight * 0.865
      )
    }),
  )
  assert.ok(visible)
  await p.evaluate(() => (navigator.getGamepads()[1].connected = false))
  await p.locator('.pause nav').waitFor()
  await choose(p, 'resume')
  assert.equal(await p.locator('.pause nav').count(), 1)
  await p.evaluate(() => (navigator.getGamepads()[1].connected = true))
  await frame()
  await choose(p, 'resume')
  await tap(9, 0, null, 9)
  assert.equal(await p.locator('.pause nav').count(), 1)
  await choose(p, 'lineup')
  assert.equal(await p.locator('.lane.ready').count(), 0)
  await tap(2)
  await tap(9)
  await p.locator('#phase').filter({ hasText: 'Wave 1/5' }).waitFor()
  assert.equal(await p.locator('.seat').count(), 4)
  await tap(0, 1, 2, 3)
  assert.deepEqual(await loads(), ['A', 'B', 'X', 'Y'])
  await hold([6, 6, 6, 6])
  await hold([])
  await snap(p, 'couch-horde')
  await p.keyboard.press('Escape')
  await choose(p, 'quit')
  await choose(p, 'play')
  await choose(p, 'friends')
  await choose(p, 'couch')
  await choose(p, 'addGuest')
  await p.keyboard.press('s')
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('a')
  assert.equal(await value(0), 'Stamp seal')
  assert.equal(await value(1), 'warrior')
  for (let i = 0; i < 4; i++) await p.keyboard.press('ArrowDown')
  await p.keyboard.press('ArrowRight')
  assert.equal(await value(1), 'Rush')
  await p.keyboard.press('Backspace')
  assert.equal(await value(1), 'warrior')
  assert.equal(await value(0), 'Stamp seal')
  await p.keyboard.press('Space')
  assert.equal(await p.locator('.lane.ready').count(), 1)
  await p.keyboard.press('Enter')
  await p.locator('.seat').last().waitFor()
  await tap(null, null, 9)
  assert.equal(await p.locator('.pause nav').count(), 0)
  for (const k of ['1', 'i', '2', 'u', 'u']) await p.keyboard.press(k)
  await frame()
  assert.deepEqual(await loads(), ['12', 'IUU'])
  await p.keyboard.down('k')
  await p.mouse.down()
  await frame()
  await p.keyboard.up('k')
  await frame()
  assert.deepEqual(await loads(), ['12', ''])
  await p.mouse.up()
  await frame()
  assert.deepEqual(await loads(), ['', ''])
}
