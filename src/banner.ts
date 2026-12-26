import type { Game } from './model'
import { introduce } from './chapterArt'
import { chapter } from './floorCards'
import { floorOf, introSeconds, isBossWave } from './systems/tower'
import { play } from './motion'
import type { Renderer } from './passes.ts'
import './floorCards.css'

// Calls run over live play. The full-screen introductions follow the
// replicated phase and clock, including on reconnect and lab jumps.
type Tone = 'call' | 'finish' | 'arrival' | 'arrival round'
const banner = document.querySelector<HTMLElement>('#banner')!
const bars = document.createElement('div')
bars.id = 'letterbox'
banner.before(bars)
const rays = Array.from({ length: 22 }, (_, i) => {
  const angle = (i / 22) * Math.PI * 2 + Math.sin(i * 12.9) * 0.11
  const reach = 0.72 + 0.28 * Math.abs(Math.sin(i * 7.3))
  const point = (a: number, r: number) =>
    [200 + Math.cos(a) * r * 200, 100 + Math.sin(a) * r * 100].map(Math.round).join(' ')
  return point(angle - 0.142, 0.46) + ' ' + point(angle, reach)
})
const burst = `<svg viewBox="0 0 400 200" aria-hidden="true"><path d="M${rays.join(' ')}Z"/></svg>`
type Call = { title: string; note?: string; seconds: number; tone?: Tone; color?: string }
let calls: Call[] = []
let left = 0
let introWave = 0
let spread = false
// How long a call takes to leave. It comes out of the time it is up.
const OUT = 0.19

export function clearBanner() {
  calls = []
  left = 0
  introWave = 0
  banner.replaceChildren()
  letterbox(false)
}
function put(title: string, note = '', tone: Tone = 'call', color = '') {
  banner.innerHTML = `<div class="call ${tone}" style="--letters:${Math.max(title.length, 7)}">${tone === 'finish' ? burst : ''}<b>${title}</b>${note ? '<span>' + note + '</span>' : ''}</div>`
  banner.style.setProperty('--splash', color)
}
// Whips the call off the court, then clears up behind it.
function dismiss() {
  const call = banner.firstElementChild
  const out = play(
    call,
    [{ translate: '0.9vw 0' }, { translate: '-2vw 0', offset: 0.25 }, { translate: '105vw 0' }],
    {
      duration: OUT * 1000,
      easing: 'ease-in',
      fill: 'forwards',
    },
  )
  if (out) out.onfinish = () => call!.remove()
  else call?.remove()
}
function next() {
  const call = calls.shift()
  if (!call) return clearBanner()
  left = call.seconds
  put(call.title, call.note, call.tone, call.color)
}
export function announce(...lines: Call[]) {
  introWave = 0
  calls = lines
  next()
}
// Calls wait out a pause and the long first frame of a match. Returns whether
// an opaque spread hides the whole court.
export function updateBanner(dt: number, game: Game, renderer: Renderer) {
  if (game.phase === 'intro' && game.mode === 'horde') {
    if (introWave !== game.wave) {
      clearBanner()
      introWave = game.wave
      // Upstairs the court is being laid around the party. Name the floor
      // and leave the view open.
      const stage = chapter(game)
      const boss = isBossWave(game.wave)
      spread = !boss && floorOf(game.wave) === 1
      // A boss needs no introduction but its own.
      if (boss) return false
      if (!spread) put(stage.name, stage.line, 'arrival', stage.color)
      else introduce(banner, game, renderer)
    }
    const remaining = Math.max(0, game.timer)
    banner.style.setProperty('--remaining', String(remaining / introSeconds(game.wave)))
    banner.style.setProperty('--reveal', String(Math.min(1, remaining / 0.32)))
    return spread && remaining > 0.4
  }
  if (introWave) {
    if (spread) clearBanner()
    else dismiss()
    introWave = 0
  }
  if (left > 0) {
    // The call that opens a round keeps to the match clock. In a room that runs on
    // while a slow machine builds the stage, and 'Fight!' must not come late. A match
    // at this screen loses time in its first long frames, and it must not come early
    // either, or whoever presses at once is not heard.
    if (game.mode === 'pvp' && calls.length) left = game.phase === 'intro' ? game.timer + 2 * dt : dt
    const staying = left > OUT
    if ((left -= dt) <= 0) next()
    else if (staying && left <= OUT) dismiss()
  }
  return false
}
// Black bars while the camera belongs to a boss. The HUD stays away until the
// fight itself, so it comes in once.
export function letterbox(on: boolean, bare = on) {
  bars.classList.toggle('on', on)
  bars.classList.toggle('bare', bare)
}
// Stays up until the result screen replaces it.
export function stamp(title: string, note: string, color: string) {
  clearBanner()
  put(title, note, 'finish', color)
}
