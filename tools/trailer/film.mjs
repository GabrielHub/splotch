// Film the trailer's shots, one frame at a time.
//
//   node tools/trailer/film.mjs [--out=dir] [--only=steam,ride] [--fps=60]
//     [--size=1920x1080] [--seed=7] [--port=5173]
//
// Needs the dev server on that port. The page's clock moves by exactly one
// frame per picture, so a slow frame never shows and a seed always plays out
// the same way. Saves one clip per shot, near lossless, with the shot's own
// sound and no music. Needs ffmpeg. cut.mjs puts the clips together.
// BROWSER_CHANNEL=chromium films on the local graphics card.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { BAR, LOOK, shots } from './shots.mjs'

const val = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const out = val('out', 'output/trailer'),
  fps = Number(val('fps', 60)),
  [width, height] = val('size', '1920x1080').split('x').map(Number),
  only = val('only', '').split(',').filter(Boolean),
  seed = val('seed', ''),
  root = `http://127.0.0.1:${val('port', 5173)}/`

// Runs in the page before the game does.
function takeover({ length, look }) {
  localStorage.setItem(
    'splotch.v1',
    JSON.stringify({
      wardrobe: 2,
      xp: 5000,
      musicVolume: 0,
      effectsVolume: 90,
      quality: 'ultra',
      numbers: false,
      difficulty: 'normal',
      ...look,
    }),
  )
  const raf = window.requestAnimationFrame.bind(window),
    now = performance.now.bind(performance),
    later = window.setTimeout.bind(window),
    forget = window.clearTimeout.bind(window)
  let on = false,
    t = 0,
    base = 0,
    frames = [],
    timers = new Map(),
    next = 1e9
  performance.now = () => (on ? base + t : now())
  window.requestAnimationFrame = (f) => (on ? frames.push(f) : raf((x) => (on ? frames.push(f) : f(x))))
  window.setTimeout = (f, ms = 0, ...a) => {
    if (!on) return later(f, ms, ...a)
    timers.set(++next, { at: t + ms, run: () => f(...a) })
    return next
  }
  window.clearTimeout = (id) => (timers.delete(id) ? undefined : forget(id))
  const begun = new WeakMap()
  const film = (window.__film = {
    frame: 0,
    start() {
      base = now()
      on = true
    },
    get seconds() {
      return t / 1000
    },
    tick(ms) {
      t += ms
      film.frame++
      for (const [id, { at, run }] of [...timers].sort((a, b) => a[1].at - b[1].at))
        if (at <= t) {
          timers.delete(id)
          run()
        }
      const due = frames
      frames = []
      for (const f of due) f(base + t)
      for (const a of document.getAnimations()) {
        if (!begun.has(a)) {
          begun.set(a, t - ms)
          a.pause()
        }
        const from = begun.get(a)
        // Finished, and only holding its last picture.
        if (from === undefined) continue
        const end = a.effect?.getComputedTiming().endTime ?? 0
        if (t - from >= end) {
          a.finish()
          begun.set(a, undefined)
        } else a.currentTime = t - from
      }
    },
  })
  window.AudioContext = class extends OfflineAudioContext {
    constructor() {
      super(2, 48000 * (length + 2), 48000)
      film.audio = this
    }
    get currentTime() {
      return t / 1000
    }
    get state() {
      return 'running'
    }
    resume() {
      return Promise.resolve()
    }
  }
  // Disconnecting a finished voice would silence what is yet to be rendered.
  AudioNode.prototype.disconnect = function () {}
}

// Moves the match's own camera after the game has placed it.
async function lens() {
  const { name } = performance.getEntriesByType('resource').find((r) => /deps\/three\.js/.test(r.name))
  const T = await import(name)
  const film = window.__film
  const update = T.Camera.prototype.updateMatrixWorld
  const mixed = (a, b, k) => new T.Vector3(...a).lerp(new T.Vector3(...b), k)
  const ease = (k) => k * k * (3 - 2 * k)
  const eye = new T.Vector3()
  let applied = -1
  T.Camera.prototype.updateMatrixWorld = function (force) {
    if (this.isPerspectiveCamera && this.far === 235) {
      film.camera = this
      const { cam, progress: k } = film
      if (cam && applied !== film.frame) {
        applied = film.frame
        const { game } = window.__lab ?? {}
        const subject =
          cam.on &&
          game?.actors.find(
            (a) => (cam.on === 'me' ? a.id === 'p1' : a.kind === cam.on || a.id === cam.on) && a.hp > 0,
          )
        if (subject) film.subject = { x: subject.x, z: subject.z }
        if (cam.on && film.subject) {
          // Ride along beside the subject, a little behind its moves.
          const at = new T.Vector3(film.subject.x, 0, film.subject.z)
          if (!film.eye) film.eye = eye.copy(at)
          eye.lerp(at, cam.lag ?? 0.06)
          this.position.copy(mixed(...cam.from, ease(k))).add(eye)
          this.lookAt(
            mixed(
              ...(cam.at ?? [
                [0, 1.5, 0],
                [0, 1.5, 0],
              ]),
              ease(k),
            ).add(eye),
          )
        } else if (cam.pos) {
          this.position.copy(mixed(...cam.pos, ease(k)))
          this.lookAt(mixed(...cam.look, ease(k)))
        } else if (cam.dolly) {
          const ahead = this.getWorldDirection(new T.Vector3())
          const far = (this.position.y - 1) / -ahead.y
          this.position.addScaledVector(ahead, far * (cam.dolly[0] + (cam.dolly[1] - cam.dolly[0]) * k))
        }
      }
    }
    return update.call(this, force)
  }
  film.project = ({ x, z, y = 0 }) => {
    const v = new T.Vector3(x, y, z).project(film.camera)
    return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]
  }
}

// One frame: aim, press what is due, then let the game run.
function step({ ms, press, aim, cam, progress }) {
  const film = window.__film
  Object.assign(film, { cam, progress })
  const canvas = document.getElementById('scene')
  const g = window.__lab?.game
  if (aim && g && film.camera) {
    const me = g.actors.find((a) => a.id === 'p1')
    const near = (a) => Math.hypot(a.x - me.x, a.z - me.z)
    const foe = g.actors
      .filter((a) => a.kind !== 'player' && a.hp > 0 && !a.prop)
      .sort((a, b) => near(a) - near(b))
    const at = Array.isArray(aim) ? { x: aim[0], z: aim[1] } : foe[Math.min(foe.length - 1, 1)]
    if (at) film.point = film.project(at)
    if (film.point) {
      const [clientX, clientY] = film.point
      canvas.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX,
          clientY,
          movementX: 1,
          pointerType: 'mouse',
          bubbles: true,
        }),
      )
    }
  }
  for (const p of press) {
    const [clientX, clientY] = film.point ?? [innerWidth / 2, innerHeight / 2]
    const click = /^(light|heavy)([+-])$/.exec(p)
    if (click)
      canvas.dispatchEvent(
        new MouseEvent(click[2] === '+' ? 'mousedown' : 'mouseup', {
          button: click[1] === 'light' ? 0 : 2,
          clientX,
          clientY,
          bubbles: true,
        }),
      )
    else if (p.startsWith('[')) document.querySelector(p)?.click()
    else {
      const code = p.replace(/^[+-]/, '')
      const send = (type) =>
        document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }))
      if (p[0] !== '-') send('keydown')
      if (p[0] !== '+') send('keyup')
    }
  }
  film.tick(ms)
  return g ? [g.phase, Math.round(g.time * 10) / 10, g.actors.filter((a) => a.hp > 0).length] : []
}

async function render() {
  const { audio } = window.__film
  if (!audio) return ''
  const mixed = await audio.startRendering()
  const [l, r] = [mixed.getChannelData(0), mixed.getChannelData(1)]
  const pcm = new Int16Array(l.length * 2)
  for (let i = 0; i < l.length; i++) {
    pcm[2 * i] = Math.max(-1, Math.min(1, l[i])) * 32767
    pcm[2 * i + 1] = Math.max(-1, Math.min(1, r[i])) * 32767
  }
  const bytes = new Uint8Array(pcm.buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL,
  executablePath: process.env.CHROME_PATH,
})
async function film(name) {
  const shot = shots[name]
  const seconds = shot.bars * BAR
  const dir = path.join(out, name + (seed && '-' + seed))
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const began = Date.now()
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: shot.scale ?? 1 })
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message))
  await page.addInitScript(takeover, { length: shot.warm + seconds, look: { ...LOOK, ...shot.look } })
  const url = seed ? shot.url.replace(/seed=\d+/, 'seed=' + seed) : shot.url
  await page.goto(root + url)
  if (url)
    await page.waitForFunction(() => window.__lab?.game && document.querySelector('#ui.fight'), null, {
      timeout: 90000,
    })
  else await page.locator('.home nav').waitFor({ timeout: 90000 })
  await page.evaluate(lens)
  await page.addStyleTag({
    content:
      (shot.hud ? '' : '#hud,#banner,#ui.fight,#notice,#ui.results,') +
      '.lab,#lab{display:none!important}' +
      (shot.hide ? shot.hide + '{visibility:hidden!important}' : ''),
  })
  // Wake the sound up, and let the first draws compile what they need.
  await page.mouse.click(5, height - 5)
  if (url)
    await page.waitForFunction(
      () => !['intro', 'break'].includes(window.__lab.game?.phase) || window.__lab.game.wave % 5 === 0,
    )
  if (shot.page) await page.evaluate((act) => document.querySelector(`[data-act=${act}]`).click(), shot.page)
  await page.waitForTimeout(1200)
  if (shot.set) await page.evaluate(`window.__lab.act(${shot.set})`)
  if (shot.play)
    await page.evaluate(() =>
      window.__lab.act((g) => {
        // The camera still has to take this fighter for a person.
        Object.defineProperty(g.actors[0], 'bot', {
          configurable: true,
          enumerable: true,
          set() {},
          get: () => !/matchWorld/.test(new Error().stack),
        })
      }),
    )
  if (shot.ride) {
    // Fell the boss, take a card, then walk everyone onto the lift.
    const phase = (name) =>
      page.waitForFunction((name) => window.__lab.game.phase === name, name, { timeout: 60000 })
    await phase('playing')
    await page.evaluate(() => window.__lab.killAll())
    await phase('draft')
    await page.keyboard.press('Digit1')
    await phase('exit')
    const stand = (r) =>
      page.evaluate(
        (r) =>
          window.__lab.act((g) =>
            g.actors.forEach((a, i) =>
              Object.assign(a, { x: Math.cos(i * 1.6) * r, z: Math.sin(i * 1.6) * r }),
            ),
          ),
        r,
      )
    await stand(6)
    await page.waitForTimeout(400)
    await stand(1.2)
    // Standing there since the fight doesn't count. Take a step.
    await page.keyboard.down('KeyD')
    await page.waitForTimeout(300)
    await page.keyboard.up('KeyD')
    await phase('ascend')
  }
  if (shot.end) {
    await page.evaluate((end) => window.__lab[end](), shot.end)
    await page.waitForSelector('#ui.results', { state: 'attached', timeout: 60000 })
  }
  await page.evaluate(() => window.__film.start())
  await page.waitForTimeout(100)
  const total = Math.round((shot.warm + seconds) * fps),
    skip = Math.round(shot.warm * fps),
    keys = [...(shot.keys ?? [])].sort((a, b) => a[0] - b[0])
  let state
  for (let i = 0; i < total; i++) {
    const at = (i - skip) / fps
    const press = []
    while (keys.length && keys[0][0] <= at) press.push(keys.shift()[1])
    state = await page.evaluate(step, {
      ms: 1000 / fps,
      press,
      aim: shot.aim,
      cam: shot.cam,
      progress: Math.max(0, at / seconds),
    })
    if (i >= skip)
      await page.screenshot({
        path: path.join(dir, String(i - skip).padStart(5, '0') + '.jpg'),
        type: 'jpeg',
        quality: 95,
      })
  }
  const sound = path.join(dir, 'sound.pcm')
  const pcm = Buffer.from(await page.evaluate(render), 'base64')
  // 48 kHz, 16 bit, two channels.
  writeFileSync(sound, pcm.subarray(Math.round(shot.warm * 48000) * 4))
  const flags = (text) => text.split(' ')
  execFileSync('ffmpeg', [
    ...flags(`-v error -y -framerate ${fps} -i`),
    path.join(dir, '%05d.jpg'),
    ...flags('-f s16le -ar 48000 -ac 2 -i'),
    sound,
    ...flags(
      `-t ${(total - skip) / fps} -c:v libx264 -preset veryfast -crf 10 -pix_fmt yuv420p -c:a pcm_s16le`,
    ),
    dir + '.mkv',
  ])
  rmSync(dir, { recursive: true, force: true })
  console.log(name, state?.join(' '), Math.round((Date.now() - began) / 1000) + ' s')
  await page.close()
}
const names = only.length ? only : Object.keys(shots)
for (const name of names) await film(name).catch((e) => console.log(name, 'FAILED', e.message.split('\n')[0]))
await browser.close()
