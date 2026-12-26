import assert from 'node:assert/strict'

// A slow renderer can advance past the 5–6 m window between polls.
export function waitForStride(p) {
  return p.waitForFunction(() => Number(document.querySelector('[data-stage=move]')?.dataset.count) >= 5)
}

// Follow the same HUD as a player. The only emulation is a standard pad.
// No simulation hooks, time skips or fixed seed.
export async function whiteout(p, choose, snap) {
  const radio = async (name) => {
    await p.locator('.radio .voice').first().waitFor()
    await p.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getComputedTiming().endTime < Infinity)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    await snap(p, 'radio-' + name)
    await choose(p, name === 'gate' ? 'crowd' : 'continue')
  }
  await radio('start')
  const stage = (s) => p.locator('[data-stage="' + s + '"]').waitFor()
  await stage('move')
  await snap(p, 'whiteout')
  await p.keyboard.down('s')
  await waitForStride(p)
  await p.keyboard.up('s')
  await p.keyboard.down('w')
  await stage('dash')
  await p.keyboard.up('w')
  await p.keyboard.press('Space')
  await p.locator('[data-stage=dash][data-count="1"]').filter({ hasText: 'Space' }).waitFor()
  await p.keyboard.press('Space')
  await stage('water')
  await p.keyboard.press('Escape')
  await choose(p, 'review')
  await radio('review')
  await stage('water')
  await p.evaluate(() => {
    const pad = {
      index: 0,
      mapping: 'standard',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
  })
  const hold = (buttons = [], x = 0) =>
    p.evaluate(
      async ([buttons, x]) => {
        const pad = navigator.getGamepads()[0]
        pad.axes[0] = x
        pad.buttons.forEach((b, i) => {
          b.pressed = buttons.includes(i)
          b.value = Number(b.pressed)
        })
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      },
      [buttons, x],
    )
  const cast = async (buttons, trigger = 6) => {
    await hold([...buttons, trigger])
    await hold()
    await p.waitForFunction(
      () =>
        document.querySelector('#mix')?.textContent === 'Pulse' ||
        !!document.querySelector('.radio,.results'),
    )
  }
  const drill = async (s, buttons) => {
    await stage(s)
    await cast(buttons)
    await p.locator('[data-stage="' + s + '"][data-count="1"]').waitFor()
    await cast(buttons)
  }
  const chain = async (s, first, follow) => {
    await stage(s)
    for (let i = 0; i < 2; i++) {
      await hold(first)
      await hold()
      await cast(first.length === 2 ? [first[0]] : [])
      await p.locator('[data-link="2"]').waitFor()
      if (!i) await snap(p, 'chain-' + s)
      await cast([follow])
      if (!i) await p.locator('[data-count="1"][data-link="1"]').waitFor()
    }
  }
  const defend = async (s) => {
    await stage(s)
    await snap(p, s)
    // Software WebGL can take several real seconds per game second. Detect
    // a stalled countdown or a stuck final enemy using the visible HUD.
    // Stop at the completion banner. B casts fire in combat but backs out of the next radio call.
    const defense = p.locator('[data-stage="' + s + '"]').filter({ hasNotText: 'Complete' })
    let lastProgress = Date.now()
    let previous
    while (await defense.isVisible()) {
      const progress = await defense.evaluateAll(([el]) =>
        el ? el.querySelector('strong').textContent + ' / ' + el.dataset.count : null,
      )
      if (!progress) break
      if (progress !== previous) lastProgress = Date.now()
      if (Date.now() - lastProgress > 60000) throw Error('Stalled defending ' + s + ' at ' + progress)
      previous = progress
      await cast(s === 'crossing' ? [1, 2] : [2, 3])
      await p.waitForTimeout(330)
    }
  }
  await drill('water', [2])
  await radio('steam')
  await snap(p, 'tutorial')
  await drill('steam', [1, 2])
  await chain('boil', [2], 1)
  await radio('crossing')
  await defend('crossing')
  await radio('storm')
  await drill('storm', [2, 3])
  await chain('conduct', [2], 3)
  await radio('growth')
  await stage('bloom')
  await cast([0, 2])
  await chain('wildfire', [0, 0], 1)
  await radio('rescue')
  await defend('rescue')
  await radio('meteor')
  await stage('meteor')
  for (let i = 0; i < 2; i++) {
    await hold([1])
    await hold()
    await hold([1, 3, 7])
    // CSS rounds a nearly full meter to scaleX(1). Wait for the same
    // exact full-charge signal the player uses to release the trigger.
    await p
      .locator('[data-stage=meteor] .task')
      .filter({ hasText: /release .* now/i })
      .waitFor()
    if (!i) await snap(p, 'charged')
    await hold()
    if (!i) await p.locator('[data-stage=meteor][data-count="1"]').waitFor()
  }
  await stage('dodge')
  for (let n = 0; n < 8; n++) {
    await p.locator('[data-stage=dodge].warning, [data-stage=counter]').waitFor()
    if (await p.locator('[data-stage=counter]').count()) break
    // Keep steering after the dash. Tapping and releasing can leave
    // the fighter just inside the near edge of the landing circle.
    await hold([5], n % 2 ? -1 : 1)
    if (!n) await snap(p, 'evade')
    await p.locator('[data-stage=dodge].warning').waitFor({ state: 'hidden' })
    await hold()
  }
  await stage('counter')
  await defend('counter')
  await radio('palette')
  await stage('backfire')
  for (const k of '234') await p.keyboard.press(k)
  await p.locator('#mix').filter({ hasText: 'Overheat' }).waitFor()
  await snap(p, 'misfire')
  await p.keyboard.press('c')
  await stage('nova')
  await cast([2])
  await p.locator('[data-stage=nova][data-link="2"]').waitFor()
  await cast([1])
  await p.locator('[data-stage=nova][data-link="3"]').waitFor()
  await cast([0, 3], 7)
  await radio('gate')
  await defend('duel')
  await p.locator('.debrief').waitFor()
  await p.evaluate(() => {
    delete navigator.getGamepads
  })
  assert.equal(await p.locator('.duds span').count(), 4)
  for (const [name, width, height] of [
    ['recap', 1280, 800],
    ['recap-mobile', 390, 844],
    ['recap-wide', 844, 390],
  ]) {
    await p.setViewportSize({ width, height })
    await p.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getComputedTiming().endTime < Infinity)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    assert.ok(await p.locator('.results section').evaluate((s) => s.scrollWidth <= s.clientWidth + 1))
    await snap(p, name)
  }
  await choose(p, 'again')
  await radio('landscape')
  await stage('move')
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.keyboard.press('Escape')
  await choose(p, 'training')
  await p.locator('.tag:not(.self)').nth(2).waitFor()
}
