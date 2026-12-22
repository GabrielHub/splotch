// The trailer, played over the main screen. Nothing of the film is fetched
// until somebody asks for it.
import './trailer.css'
import type { Nav } from './controls'
import { icon } from './icons'
import { wipe, wiping } from './motion'
import { data } from './profile'
import av1 from './trailer-av1.mp4'
import h264 from './trailer.mp4'

const FILM = {
  av1: { src: av1, type: 'video/mp4; codecs="av01.0.09M.08, opus"' },
  h264: { src: h264, type: 'video/mp4; codecs="avc1.640028, mp4a.40.2"' },
}
// How long the buttons stay after the last movement.
const REST = 2200

// Check the whole file for playback support. The hardware probe expects
// only the video codec and can reject a combined AV1 + Opus type.
async function pick() {
  const video = document.createElement('video')
  if (!video.canPlayType(FILM.h264.type)) return FILM.av1
  if (!video.canPlayType(FILM.av1.type)) return FILM.h264
  const probe = navigator.mediaCapabilities?.decodingInfo({
    type: 'file',
    video: {
      contentType: 'video/mp4; codecs="av01.0.09M.08"',
      width: 1920,
      height: 1080,
      bitrate: 4_500_000,
      framerate: 60,
    },
  })
  const able = await probe?.catch(() => undefined)
  return able?.supported && able.smooth && able.powerEfficient ? FILM.av1 : FILM.h264
}

let screen: HTMLElement | undefined
let film: HTMLVideoElement | undefined
let muted = false
let idle = 0

export const showing = () => !!screen

function wake() {
  if (!screen) return
  screen.classList.remove('idle')
  clearTimeout(idle)
  idle = window.setTimeout(() => screen?.classList.toggle('idle', !film?.paused), REST)
}
function sound() {
  if (!screen || !film) return
  film.muted = muted
  const button = screen.querySelector<HTMLElement>('[data-film="sound"]')!
  button.innerHTML = icon(muted ? 'mute' : 'sound')
  button.ariaLabel = button.title = muted ? 'Unmute' : 'Mute'
}
// A browser may refuse sound before the first click or key, which a gamepad
// button is not. Play it silent then, with the sound button on show.
async function roll() {
  const mine = film
  if (!mine) return
  try {
    await mine.play()
  } catch (e) {
    if (mine !== film || (e as Error).name !== 'NotAllowedError' || muted) return
    muted = true
    sound()
    await mine.play().catch(() => {})
  }
}
function toggle() {
  if (film?.paused) void roll()
  else film?.pause()
  wake()
}

function open(failed: () => void) {
  if (screen) return
  const last = document.activeElement
  const ui = document.getElementById('ui')!
  muted = !data.sound
  const root = (screen = document.createElement('div'))
  root.id = 'trailer'
  root.role = 'dialog'
  root.ariaLabel = 'Splotch trailer'
  root.tabIndex = -1
  root.innerHTML = `<video playsinline disablepictureinpicture></video><p role="status">Loading</p>
    <nav><button class="square" data-film="sound"></button><button class="square" data-film="close" aria-label="Close" title="Close">${icon('close')}</button></nav><i></i>`
  const video = (film = root.querySelector('video')!)
  video.volume = Math.max(data.musicVolume, data.effectsVolume) / 100
  const bar = root.querySelector<HTMLElement>('i')!
  const shut = () => {
    if (screen !== root) return
    screen = film = undefined
    clearTimeout(idle)
    document.removeEventListener('visibilitychange', hide)
    video.pause()
    // Drop the connection too, or the rest keeps downloading.
    video.removeAttribute('src')
    video.load()
    root.remove()
    ui.inert = false
    if (last instanceof HTMLElement) last.focus({ preventScroll: true })
  }
  let resume = false
  const hide = () => {
    if (document.hidden) {
      resume = !video.paused
      video.pause()
    } else if (resume) void roll()
  }
  root.addEventListener('trailer-close', shut)
  document.addEventListener('visibilitychange', hide)
  video.onended = close
  video.onerror = () => {
    if (screen !== root) return
    shut()
    failed()
  }
  video.ontimeupdate = () => bar.style.setProperty('--done', String(video.currentTime / video.duration || 0))
  for (const name of ['waiting', 'loadstart'] as const)
    video.addEventListener(name, () => root.classList.add('loading'))
  for (const name of ['playing', 'pause'] as const)
    video.addEventListener(name, () => root.classList.remove('loading'))
  root.onpointermove = wake
  root.onclick = (e) => {
    const act = (e.target as Element).closest<HTMLElement>('[data-film]')?.dataset.film
    if (act === 'close') close()
    else if (act === 'sound') {
      muted = !muted
      sound()
      wake()
    } else toggle()
  }
  document.body.append(root)
  ui.inert = true
  sound()
  root.focus()
  root.classList.add('loading')
  wake()
  void pick().then(({ src }) => {
    if (screen !== root) return
    video.src = src
    void roll()
  })
}

export function close() {
  if (screen && !wiping()) wipe(() => screen?.dispatchEvent(new Event('trailer-close')))
}
export const watch = (failed: () => void) => wipe(() => open(failed))

export function nav(k: Nav) {
  if (k === 'back' || k === 'pause') close()
  else if (k === 'ok') toggle()
  else wake()
}
