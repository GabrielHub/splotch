// Short announcements over a live match. They never take input or pause play.
type Tone = 'call' | 'finish'
const banner = document.querySelector<HTMLElement>('#banner')!
const curtain = document.querySelector<HTMLElement>('#curtain')!
const rays = Array.from({ length: 22 }, (_, i) => {
  const angle = (i / 22) * Math.PI * 2 + Math.sin(i * 12.9) * 0.11
  const reach = 0.72 + 0.28 * Math.abs(Math.sin(i * 7.3))
  const point = (a: number, r: number) =>
    [200 + Math.cos(a) * r * 200, 100 + Math.sin(a) * r * 100].map(Math.round).join(' ')
  return point(angle - 0.142, 0.46) + ' ' + point(angle, reach)
})
const burst = `<svg viewBox="0 0 400 200" aria-hidden="true"><path d="M${rays.join(' ')}Z"/></svg>`
type Call = { title: string; note?: string; seconds: number }
let calls: Call[] = []
let left = 0

export function clearBanner() {
  calls = []
  left = 0
  banner.replaceChildren()
}
function put(title: string, note = '', tone: Tone = 'call', color = '') {
  banner.innerHTML = `<div class="call ${tone}">${tone === 'finish' ? burst : ''}<b>${title}</b>${note ? '<span>' + note + '</span>' : ''}</div>`
  banner.style.setProperty('--splash', color)
}
function next() {
  const call = calls.shift()
  if (!call) return clearBanner()
  left = call.seconds
  put(call.title, call.note)
}
export function announce(...lines: Call[]) {
  calls = lines
  next()
}
// Calls wait out a pause and the long first frame of a match.
export function updateBanner(dt: number) {
  if (left > 0 && (left -= dt) <= 0) next()
}
// Stays up until the result screen replaces it.
export function stamp(title: string, note: string, color: string) {
  clearBanner()
  put(title, note, 'finish', color)
}
// The panel covers the screen while the arena and the result stage trade places.
export function sweep() {
  curtain.classList.add('sweep')
}
curtain.addEventListener('animationend', () => curtain.classList.remove('sweep'))
