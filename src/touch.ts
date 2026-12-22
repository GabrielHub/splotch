import { ELEMENTS, RECIPES, type Element as Hue } from './recipes'
import type { Input } from './model'
import { elementPaths as glyphs } from './icons'

let active = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches
export const touchActive = () => active

let touchCss: Promise<unknown> | undefined
export function ensureTouchCss() {
  return (touchCss ??= import('./touch.css'))
}
if (active) void ensureTouchCss()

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
      const button = e.target.closest<HTMLElement>('#thumbs button, #palette [data-k], #draft [data-k]')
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
        // Keep the drag direction while a room acknowledges the tap.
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
  sample(input: Input, pendingCast: boolean) {
    if (!active) return
    input.mx = this.mx
    input.mz = this.mz
    // A release waiting for cooldown and mana can outlast the input grace period.
    if (this.cast || pendingCast || performance.now() < this.aimUntil) {
      input.ax = this.ax
      input.az = this.az
    }
    const held = this.cast?.attack ?? this.tap
    if (held) input[held] = true
    this.tap = undefined
  }
}
