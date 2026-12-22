// Film the trailer's shots, one frame at a time.
//
//   node tools/trailer/film.mjs [--out=dir] [--only=first,duel] [--fps=60]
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
import { BAR, INTRO, LOOK, shots } from './shots.mjs'

const val = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const out = val('out', 'output/trailer'),
  fps = Number(val('fps', 60)),
  [width, height] = val('size', '1920x1080').split('x').map(Number),
  only = val('only', '').split(',').filter(Boolean),
  seed = val('seed', ''),
  root = `http://127.0.0.1:${val('port', 5173)}/`

// Runs in the page before the game does.
function takeover({ length, look, match }) {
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
  // Freeze the lab before the first simulation tick. Shader compilation and
  // the speed of the machine must never change the opening positions.
  let ready = false
  window.requestAnimationFrame = (f) =>
    on
      ? frames.push(f)
      : raf((x) => {
          if (match && !ready && window.__lab?.game) {
            ready = true
            window.__lab.pause(true)
          }
          if (on) frames.push(f)
          else f(x)
        })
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
        // Let the caster dash out of the shot without dragging the blast along.
        if (subject && k < (cam.lock ?? Infinity)) film.subject = { x: subject.x, z: subject.z }
        if (cam.on && film.subject) {
          // Ride along beside the subject, a little behind its moves.
          const at = new T.Vector3(film.subject.x, 0, film.subject.z)
          if (!film.eye) film.eye = eye.copy(at)
          eye.lerp(at, cam.lag ?? 0.06)
          if (k < 0) {
            // Pull back from the visor in an arc, arriving over the shoulder
            // without cutting away or passing through the fighter.
            const u = ease(Math.max(0, 1 + k))
            const [x, y, z] = cam.from[0]
            const angle = Math.PI + (Math.atan2(x, z) - Math.PI) * u
            const r = 1.95 + (Math.hypot(x, z) - 1.95) * u
            this.position.set(Math.sin(angle) * r, 1.66 + (y - 1.66) * u, Math.cos(angle) * r).add(eye)
            this.lookAt(mixed([0, 1.58, 0], cam.at, u).add(eye))
          } else {
            this.position.copy(mixed(...cam.from, ease(k))).add(eye)
            this.lookAt(new T.Vector3(...cam.at).add(eye))
          }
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

// Stamp the game's own masthead on the title-screen paper. Sweep it off
// on the fourth beat to reveal the first fight already in motion.
async function cover(bar) {
  const paper = document.getElementById('poster')
  paper.style.cssText =
    'display:block!important;z-index:100;overflow:hidden;background:radial-gradient(ellipse at 42% 34%,#fffdf5,#f4efe9 82%)'
  const logo = new Image()
  logo.src = '/splotch.svg'
  logo.style.cssText = 'position:absolute;left:50%;top:49%;translate:-50% -50%;width:58%'
  await logo.decode()
  paper.append(logo)
  const wash = paper.querySelector('.wash')
  wash.style.cssText = 'animation:none;transform-origin:100% 50%'
  wash.animate([{ scale: '0.01 0.15' }, { scale: '1.74 1.39', offset: 0.5 }, { scale: '1.59 1.29' }], {
    duration: bar * 250,
    fill: 'both',
    easing: 'ease-out',
  })
  logo.animate(
    [
      { scale: 1.85, opacity: 0 },
      { scale: 0.92, opacity: 1, offset: 0.12 },
      { scale: 1.035, offset: 0.2 },
      { scale: 1, offset: 0.31 },
      { scale: 1.045 },
    ],
    { delay: bar * 125, duration: bar * 800, fill: 'both' },
  )
  // Drag the torn ink edge off ahead of the camera move.
  const edge = (x) =>
    `polygon(0 0,${x + 16}% 0,${x + 6}% 39%,${x + 12}% 33%,${x + 3}% 66%,${x + 8}% 61%,${x}% 100%,0 100%)`
  paper.animate([{ clipPath: edge(100) }, { clipPath: edge(-16) }], {
    delay: bar * 815,
    duration: bar * 185,
    fill: 'both',
    easing: 'ease-in-out',
  })
  logo.animate([{ translate: '-50% -50%' }, { translate: '-190% -50%' }], {
    delay: bar * 790,
    duration: bar * 195,
    fill: 'both',
    easing: 'ease-in',
  })
}

function callout({ caption, bar }) {
  const strip = document.createElement('div')
  strip.textContent = caption
  strip.style.cssText =
    'position:absolute;top:6%;left:4%;font:var(--head);font-size:5vh;text-transform:uppercase;color:var(--black);background:var(--yellow);padding:.15em .4em .18em;transform:rotate(-4deg) skew(-6deg);box-shadow:-.09em .1em var(--black),-.16em .18em var(--pink)'
  document.body.append(strip)
  strip.animate(
    [
      { translate: '-140% 0' },
      { translate: '4% 0', offset: 0.06 },
      { translate: '0 0', offset: 0.11 },
      { translate: '0 0', offset: 0.9 },
      { translate: '-140% 0' },
    ],
    { duration: bar * 1125, fill: 'both' },
  )
}

// One frame: aim, press what is due, then let the game run.
function step({ ms, press, cam, progress }) {
  const film = window.__film
  Object.assign(film, { cam, progress })
  const canvas = document.getElementById('scene')
  const g = window.__lab?.game
  if (g?.phase === 'playing' && film.camera) {
    const me = g.actors.find((a) => a.id === 'p1')
    const near = (a) => Math.hypot(a.x - me.x, a.z - me.z)
    const at = g.actors
      .filter(
        (a) => (g.mode === 'pvp' ? a.id !== me.id : a.kind !== 'player') && a.hp > 0 && !a.prop && !a.invuln,
      )
      .sort((a, b) => near(a) - near(b))[0]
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
    else {
      const code = p.replace(/^[+-]/, '')
      const send = (type) =>
        document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }))
      if (p[0] !== '-') send('keydown')
      if (p[0] !== '+') send('keyup')
    }
  }
  film.tick(ms)
  return g ? [g.phase, g.time.toFixed(2), g.actors[0].casts, g.actors[0].kills] : []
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
  const intro = name === 'first' ? INTRO * BAR : 0
  const dir = path.join(out, name + (seed && '-' + seed))
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const began = Date.now()
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: shot.scale ?? 1 })
  page.on('pageerror', (e) => {
    console.error(name, 'ERROR', e.message)
    process.exitCode = 1
  })
  await page.addInitScript(takeover, {
    match: !!shot.url && !shot.end,
    length: shot.warm + seconds,
    look: { ...LOOK, ...shot.look },
  })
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
      (shot.hide ? shot.hide + '{visibility:hidden!important}' : '') +
      (shot.caption ? '#hud #load{font-size:3.2vh;bottom:4%}' : '') +
      (shot.page
        ? '.home nav{display:none!important}.home section{top:51%;width:40vw;left:8vw}.home .logo{max-height:none;margin:0}'
        : ''),
  })
  // Wake the sound up, and let the first draws compile what they need.
  await page.keyboard.press('Shift')
  if (shot.page) await page.evaluate((act) => document.querySelector(`[data-act=${act}]`).click(), shot.page)
  await page.waitForTimeout(1200)
  if (shot.end) {
    await page.evaluate(
      async ({ end, tempo }) => {
        // The score is rendered separately. Give the performers its beat
        // during this take so each downstroke meets the same click.
        const loaded = (path) =>
          import(performance.getEntriesByType('resource').find((r) => r.name.includes(path)).name)
        const { Sound } = await loaded('/src/audio.ts')
        Object.defineProperty(Sound.prototype, 'beat', {
          get: () => ({ pulse: window.__film.seconds * tempo, tempo }),
        })
        const { WINS } = await loaded('/src/emotes/moves.ts')
        const riff = WINS.find((move) => move.name === 'Encore')
        if (!riff) throw new Error('Missing victory dance')
        WINS.fill(riff)
        window.__lab[end]()
      },
      { end: shot.end, tempo: 4 / BAR },
    )
    await page.waitForSelector('#ui.results', { state: 'attached', timeout: 60000 })
  }
  await page.evaluate(() => window.__film.start())
  await page.waitForTimeout(100)
  if (intro) await page.evaluate(cover, BAR)
  if (url && !shot.end)
    await page.evaluate(() => {
      window.__film.tick(0)
      window.__lab.pause(false)
    })
  const skip = intro ? 0 : Math.round(shot.warm * fps),
    total = skip + Math.ceil(seconds * fps) + 1,
    keys = [...(shot.keys ?? [])].sort((a, b) => a[0] - b[0])
  let state
  for (let i = 0; i < total; i++) {
    const t = (i - skip) / fps - intro
    if (i === skip && shot.caption) await page.evaluate(callout, { caption: shot.caption, bar: BAR })
    if (intro && (i === 0 || i === Math.round(intro * fps)))
      await page.evaluate((speed) => window.__lab.speed(speed), i ? 1 : shot.warm / intro)
    const at = !intro ? i / fps : t < 0 ? ((i / fps) * shot.warm) / intro : shot.warm + t
    const press = []
    while (keys.length && keys[0][0] <= at) press.push(keys.shift()[1])
    state = await page.evaluate(step, {
      ms: 1000 / fps,
      press,
      cam: shot.cam,
      progress: intro && t < 0 ? t / BAR : Math.min(1, Math.max(0, t / (seconds - intro))),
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
  writeFileSync(sound, pcm.subarray(Math.round((skip / fps) * 48000) * 4))
  const flags = (text) => text.split(' ')
  execFileSync('ffmpeg', [
    ...flags(`-v error -y -framerate ${fps} -i`),
    path.join(dir, '%05d.jpg'),
    ...flags('-f s16le -ar 48000 -ac 2 -i'),
    sound,
    ...flags(
      `-t ${(total - skip) / fps + 0.2} -c:v libx264 -preset veryfast -crf 10 -pix_fmt yuv420p -c:a pcm_s16le`,
    ),
    dir + '.mkv',
  ])
  rmSync(dir, { recursive: true, force: true })
  console.log(name, state?.join(' '), Math.round((Date.now() - began) / 1000) + ' s')
  await page.close()
}
const names = only.length ? only : Object.keys(shots)
try {
  for (const name of names) await film(name)
} finally {
  await browser.close()
}
