// How the interface moves. Every piece is a slab of printed ink: it slams in
// past its mark and settles, jolts when something hits it and whips away.
// Movement uses `translate`, `rotate` and `scale`, which stack on top of the
// skew each slab already wears in `transform`.
import './motion.css'

export const calm = matchMedia('(prefers-reduced-motion: reduce)')
const springs = globalThis.CSS?.supports?.('transition-timing-function', 'linear(0, 1)')
export const SPRING = springs
  ? 'linear(0, 0.42 13%, 0.86 25%, 1.09 36%, 1.13 44%, 1.06 58%, 0.98 74%, 1)'
  : 'cubic-bezier(0.2, 0.9, 0.3, 1.3)'
const WHIP = 'cubic-bezier(0.55, 0, 0.95, 0.5)'

export function play(el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions) {
  if (!el || calm.matches) return
  return el.animate(frames, { easing: 'ease-out', ...options })
}

// One of a kind per element, so a burst of hits restarts a jolt instead of
// stacking dozens of them.
const running = new WeakMap<Element, Animation>()
function solo(el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions) {
  if (!el) return
  running.get(el)?.cancel()
  const run = play(el, frames, options)
  if (run) running.set(el, run)
}

// A new value stamped over the old one.
export const stamp = (el: Element | null | undefined, size = 1.4, ms = 240) =>
  solo(
    el,
    [
      { scale: String(size), rotate: '-3deg' },
      { scale: '0.93', rotate: '1deg', offset: 0.45 },
      { scale: '1', rotate: '0deg' },
    ],
    { duration: ms },
  )

// A value that slid in from the side it was asked for on.
export const flip = (el: Element | null | undefined, dir: number) =>
  solo(
    el,
    [
      { translate: dir * 0.9 + 'em 0', scale: '0.86 1.14' },
      { translate: '0 0', scale: '1' },
    ],
    { duration: 260, easing: SPRING },
  )

// A shove in one direction and back.
export const shove = (el: Element | null | undefined, x: number, y = 0, ms = 200) =>
  solo(
    el,
    [
      { translate: '0 0' },
      { translate: `${x}em ${y}em`, offset: 0.22 },
      { translate: `${-x * 0.3}em ${-y * 0.3}em`, offset: 0.6 },
      { translate: '0 0' },
    ],
    { duration: ms },
  )

// A blow. Force runs from 0 to 1.
export function jolt(el: Element | null | undefined, force: number) {
  const x = 0.25 + force * 0.85
  solo(
    el,
    [
      { translate: '0 0', rotate: '0deg' },
      { translate: `${-x}em ${x * 0.35}em`, rotate: `${-1 - force * 3}deg`, offset: 0.14 },
      { translate: `${x * 0.7}em ${-x * 0.2}em`, rotate: `${0.6 + force * 1.6}deg`, offset: 0.36 },
      { translate: `${-x * 0.35}em 0`, rotate: '-0.4deg', offset: 0.62 },
      { translate: '0 0', rotate: '0deg' },
    ],
    { duration: 210 + force * 170 },
  )
}

// Slides in from an edge and settles, as the HUD does when a fight starts.
export const arrive = (el: Element | null | undefined, x: string, y: string, delay = 0) =>
  play(el, [{ translate: x + ' ' + y }, { translate: '0 0' }], {
    duration: 420,
    delay,
    easing: SPRING,
    fill: 'backwards',
  })

// Counts up to the number already printed there.
export function count(el: HTMLElement, ms: number, delay: number, tick?: () => void) {
  const text = el.textContent!
  const found = /\d+/.exec(text)
  const end = Number(found?.[0])
  if (!end || calm.matches) return
  const put = (n: number) => (el.textContent = text.replace(/\d+/, String(n)))
  // Hold the final width so the panel doesn't reflow on every digit.
  el.style.minWidth = el.offsetWidth + 'px'
  put(0)
  const start = performance.now() + delay
  let shown = 0
  requestAnimationFrame(function step(now) {
    if (!el.isConnected) return
    const t = Math.min(1, Math.max(0, (now - start) / ms))
    const n = Math.round(end * (1 - (1 - t) ** 3))
    if (n !== shown) {
      put((shown = n))
      tick?.()
    }
    if (t < 1) requestAnimationFrame(step)
    else {
      el.textContent = text
      stamp(el, 1.35)
    }
  })
}

// Pieces that have already left the page but are still on their way out. They
// can't be pressed, focused or read out.
const echo = document.createElement('div')
echo.id = 'echo'
echo.ariaHidden = 'true'
echo.inert = true
document.getElementById('ui')?.after(echo)

function trace(el: HTMLElement) {
  const style = getComputedStyle(el)
  const box = el.getBoundingClientRect()
  if (!box.width || box.bottom < 0 || box.top > innerHeight || style.visibility === 'hidden') return
  const copy = el.cloneNode(true) as HTMLElement
  for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    node.removeAttribute('id')
    node.removeAttribute('data-act')
  }
  const lean = new DOMMatrix(style.transform)
  lean.e = lean.f = 0
  const { offsetWidth: w, offsetHeight: h } = el
  Object.assign(copy.style, {
    position: 'absolute',
    margin: '0',
    left: box.x + (box.width - w) / 2 + 'px',
    top: box.y + (box.height - h) / 2 + 'px',
    width: w + 'px',
    height: h + 'px',
    minHeight: '0',
    maxHeight: 'none',
    padding: style.padding,
    font: style.font,
    letterSpacing: style.letterSpacing,
    color: style.color,
    transform: lean.toString(),
    animation: 'none',
    transition: 'none',
  })
  return copy
}
function send(node: HTMLElement, frames: Keyframe[], duration: number, delay = 0) {
  echo.append(node)
  const run = play(node, frames, { duration, delay, easing: WHIP, fill: 'both' })
  if (!run) return node.remove()
  run.onfinish = run.oncancel = () => node.remove()
}

const PULL = [{ translate: '0 0' }, { translate: '-125vw 0' }]
// Clears a page. The chosen row is fired across the screen on the way in and
// everything drops on the way back. Resuming a fight pulls the page away
// together with the dark sheet it was printed on.
export function depart(root: HTMLElement, way: 'in' | 'back' | 'resume') {
  if (calm.matches) return
  echo.replaceChildren()
  if (way === 'resume' && !root.classList.contains('radio')) {
    const sheet = document.createElement('div')
    sheet.className = 'sheet'
    send(sheet, PULL, 180)
  }
  const parts = [...root.querySelectorAll<HTMLElement>('.logo, h1, nav .row')].slice(0, 12)
  const copies = parts.map(trace)
  copies.forEach((copy, i) => {
    if (!copy) return
    if (way === 'resume') send(copy, PULL, 180)
    else if (way === 'back')
      send(
        copy,
        [
          { translate: '0 0', rotate: '0deg' },
          { translate: `${-4 - i}vw 105vh`, rotate: `${i % 2 ? -14 : 11}deg` },
        ],
        230,
        (copies.length - i) * 9,
      )
    else if (copy.classList.contains('active'))
      send(
        copy,
        [
          { translate: '0 0', scale: '1' },
          { translate: '-1.5vw 0', scale: '0.94 1.12', offset: 0.24 },
          { translate: '105vw 0', scale: '1.7 0.7' },
        ],
        270,
      )
    else send(copy, [{ translate: '0 0' }, { translate: '-60vw 0' }], 170, i * 12)
  })
}

// A spent mix leaves the tray: up and away when it was cast, or tipped out.
export function fling(el: HTMLElement, cast: boolean) {
  const load = calm.matches ? undefined : trace(el)
  if (!load) return
  if (cast)
    send(
      load,
      [
        { translate: '0 0.25em', scale: '1.05 0.8' },
        { translate: '0 -3.6em', scale: '0.7 1.7', opacity: 0 },
      ],
      210,
    )
  else send(load, [{ translate: '0 0' }, { translate: '-0.6em 3.4em', rotate: '-16deg', opacity: 0 }], 260)
}

// Ink thrown by a press. The blot lands, holds for a moment and dries up.
const BLOT =
  'M50 9Q59 21 70 13T79 31Q99 29 87 46T94 66Q78 65 79 80T59 81Q53 99 43 85T24 87Q28 71 13 71T17 49Q1 41 18 34T30 20Q44 25 50 9Z'
export function splat(x: number, y: number, color: string, size = 9) {
  if (calm.matches || document.hidden) return
  const blot = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  blot.setAttribute('viewBox', '0 0 100 100')
  blot.innerHTML = `<path d="${BLOT}"/>`
  const drops = Array.from({ length: 7 }, () => document.createElement('i'))
  const seed = Math.random() * 6
  for (const [i, node] of [blot, ...drops].entries()) {
    node.setAttribute('class', i ? 'drop' : 'blot')
    node.style.cssText = `left:${x}px;top:${y}px;color:${color};--size:${size}vmin`
    echo.append(node)
    const angle = seed + i * 0.9 + (i % 3) * 0.16
    const reach = size * (0.62 + ((i * 37) % 11) / 16)
    const turn = `${(i ? angle * 57.3 : seed * 60).toFixed(1)}deg`
    const run = play(
      node,
      i
        ? [
            { translate: '0 0', scale: '1.9 0.7', rotate: turn },
            {
              translate: `${Math.cos(angle) * reach}vmin ${Math.sin(angle) * reach}vmin`,
              scale: '1',
              rotate: turn,
              offset: 0.55,
            },
            {
              translate: `${Math.cos(angle) * reach}vmin ${Math.sin(angle) * reach + 1.4}vmin`,
              scale: '0',
              rotate: turn,
            },
          ]
        : [
            { scale: '0.2', rotate: turn },
            { scale: '1.12', rotate: turn, offset: 0.26 },
            { scale: '1', rotate: turn, offset: 0.55 },
            { scale: '0', rotate: turn },
          ],
      { duration: 330 + ((i * 53) % 90) },
    )
    if (run) run.onfinish = run.oncancel = () => node.remove()
    else node.remove()
  }
}

// The black sheet that covers a cut between the menu and the fight. The slow
// first frame of a match happens behind it.
const curtain = document.getElementById('curtain')
const LEAN = 'skew(-14deg)'
let covered = false
export const wiping = () => covered
export function wipe(run: () => void) {
  if (calm.matches || !curtain || document.hidden) return run()
  if (covered) return
  covered = true
  // A timer rather than the animation's own end: the match must start even if
  // the browser drops the animation.
  const cover = curtain.animate(
    [{ transform: 'translateX(-135%) ' + LEAN }, { transform: 'translateX(0) ' + LEAN }],
    { duration: 210, easing: 'cubic-bezier(0.3, 0.6, 0.5, 1)', fill: 'forwards' },
  )
  setTimeout(() => {
    try {
      run()
    } finally {
      covered = false
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          cover.cancel()
          uncover()
        }),
      )
    }
  }, 220)
}
// For a cut that has already happened, such as a room's match arriving.
export function uncover() {
  if (calm.matches || !curtain) return
  curtain.animate([{ transform: 'translateX(0) ' + LEAN }, { transform: 'translateX(135%) ' + LEAN }], {
    duration: 300,
    easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)',
  })
}
