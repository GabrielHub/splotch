import { ELEMENTS, RECIPES, type Element as Hue } from './recipes'
import type { Input } from './model'

let active = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches
export const touchActive = () => active

let touchCss: Promise<unknown> | undefined
export function ensureTouchCss() {
  return (touchCss ??= import('./touch.css'))
}
if (active) void ensureTouchCss()

const glyphs = {
  x: 'M12 1C11 6 4 10 4 15a8 8 0 0 0 16 0C20 10 13 6 12 1ZM8 14q0 4 4 5a4 4 0 0 1-4-5Z',
  b: 'M12 1c5 4 2 9 5 10 1-1 2-3 2-4 6 10-2 15-6 15 4-4 0-7-2-9 0 3-4 5-1 9C1 20 2 10 7 6q0 4 2 5C9 8 13 6 12 1Z',
  y: 'M11 1H21L14 10H20L6 24L10 14H4Z',
  a: 'M2 21Q5 17 5 14C4 2 16 6 22 1 21 15 17 21 8 18L6 22ZM7 17 18 6Q8 11 7 17Z',
}
export function touchBall(k: Hue) {
  return `<b class="ball" style="--color:${RECIPES[k].color}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphs[k]}"/></svg></b>`
}
export function touchPalette() {
  return ELEMENTS.map(
    (k) => `<button data-k="${k}" aria-label="${RECIPES[k].name}">
    ${touchBall(k)}
    <small>${RECIPES[k].name}</small></button>`,
  ).join('')
}

export const touchMarkup = `<div id="thumbs" hidden>
  <button data-touch="move" aria-label="Move"><span></span></button>
  <div id="attacks">
    <button data-touch="clear">Clear</button><button data-touch="dash">Dash</button>
    <button data-touch="light">Light</button><button data-touch="heavy">Heavy</button>
  </div>
</div>`

type Drag = { id: number; node: HTMLElement; x: number; y: number }
type Cast = Drag & { attack: 'heavy' | 'light' }

// One pointer may steer while another casts. Color taps have no held state.
export class Touch {
  private stick?: Drag
  private cast?: Cast
  private mx = 0
  private mz = 0
  private ax = 0
  private az = 0
  private aimUntil = 0
  private tap?: Cast['attack']

  constructor(playing: () => boolean, wake: () => void, press: (key: Hue | 'dash' | 'clear') => void) {
    addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return
      active = true
      void ensureTouchCss()
      wake()
      if (!playing() || !(e.target instanceof Element)) return
      const button = e.target.closest<HTMLElement>('#thumbs button, #palette [data-k]')
      if (!button) {
        if (e.target instanceof HTMLCanvasElement) e.preventDefault()
        return
      }
      e.preventDefault()
      const { k, touch } = button.dataset
      if (k || touch === 'dash' || touch === 'clear') {
        press((k || touch) as Hue | 'dash' | 'clear')
        return
      }
      const drag = { id: e.pointerId, node: button, x: e.clientX, y: e.clientY }
      if (touch === 'move' && !this.stick) {
        const box = button.getBoundingClientRect()
        this.stick = { ...drag, x: box.x + box.width / 2, y: box.y + box.height / 2 }
      } else if ((touch === 'heavy' || touch === 'light') && !this.cast) {
        this.tap = touch
        this.cast = { ...drag, attack: touch }
        this.ax = this.az = 0
      } else return
      button.setPointerCapture(e.pointerId)
      button.classList.add('held')
      this.move(e)
    })
    addEventListener('pointermove', (e) => this.move(e))
    const release = (e: PointerEvent) => {
      if (e.pointerId === this.stick?.id) {
        this.release(this.stick)
        this.stick = undefined
        this.mx = this.mz = 0
      }
      if (e.pointerId === this.cast?.id) {
        this.release(this.cast)
        this.cast = undefined
        // A released shot can be buffered through the previous cast's cooldown.
        this.aimUntil = performance.now() + 850
        if (e.type !== 'pointerup') {
          this.tap = undefined
          press('clear')
        }
      }
    }
    addEventListener('pointerup', release)
    addEventListener('pointercancel', release)
    document.addEventListener('lostpointercapture', release)
  }
  private move(e: PointerEvent) {
    const drag =
      e.pointerId === this.stick?.id ? this.stick : e.pointerId === this.cast?.id ? this.cast : undefined
    if (!drag) return
    const dx = e.clientX - drag.x,
      dz = e.clientY - drag.y
    const distance = Math.hypot(dx, dz)
    if (drag === this.stick) {
      const radius = drag.node.offsetWidth * 0.32
      const scale = distance < 4 ? 0 : 1 / Math.max(radius, distance)
      this.mx = dx * scale
      this.mz = dz * scale
      drag.node.style.setProperty('--dx', this.mx * radius + 'px')
      drag.node.style.setProperty('--dz', this.mz * radius + 'px')
    } else {
      this.ax = distance < 12 ? 0 : dx / distance
      this.az = distance < 12 ? 0 : dz / distance
    }
  }
  private release(drag: Drag) {
    drag.node.classList.remove('held')
    drag.node.style.removeProperty('--dx')
    drag.node.style.removeProperty('--dz')
  }
  reset() {
    if (this.stick) this.release(this.stick)
    if (this.cast) this.release(this.cast)
    this.stick = this.cast = this.tap = undefined
    this.mx = this.mz = this.ax = this.az = this.aimUntil = 0
  }
  disable() {
    if (!active) return
    active = false
    this.reset()
  }
  sample(input: Input) {
    if (!active) return
    input.mx = this.mx
    input.mz = this.mz
    if (this.cast || performance.now() < this.aimUntil) {
      input.ax = this.ax
      input.az = this.az
    }
    const held = this.cast?.attack ?? this.tap
    if (held) input[held] = true
    this.tap = undefined
  }
}
