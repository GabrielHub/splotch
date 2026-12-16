import { idle, type Input, type Element as Hue } from './model'
import { Touch } from './touch'

export type Nav = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'pause' | 'prev' | 'next'
const keys: Record<string, Hue> = {
  Digit1: 'x',
  Digit2: 'b',
  Digit3: 'y',
  Digit4: 'a',
  KeyQ: 'x',
  KeyE: 'b',
  KeyR: 'y',
  KeyF: 'a',
}
const menuKeys: Record<string, Nav> = {
  ArrowDown: 'down',
  ArrowUp: 'up',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'ok',
  Space: 'ok',
  Escape: 'back',
  KeyQ: 'prev',
  KeyE: 'next',
}
const buttons: Hue[] = ['a', 'b', 'x', 'y']
const dead = (value: number) => (Math.abs(value) > 0.19 ? value : 0)

export class Controls {
  pad = false
  mouse?: [number, number]
  private state = idle()
  private keys = new Set<string>()
  private last: boolean[] = []
  private locked = false
  private click = false
  private right = false
  private tapLight = false
  private tapHeavy = false
  private gamepad?: Gamepad
  private touch: Touch
  private onNav: (k: Nav) => void
  private playing: () => boolean
  private mix: (key: Hue) => void
  constructor(playing: () => boolean, nav: (k: Nav) => void, mix: (k: Hue) => void, enable: () => void) {
    this.onNav = nav
    this.playing = playing
    this.mix = mix
    this.touch = new Touch(
      playing,
      () => {
        this.pad = false
        this.mouse = undefined
        enable()
      },
      (k) => {
        if (k === 'dash' || k === 'clear') this.state[k] = true
        else this.press(k)
      },
    )
    addEventListener('keydown', (e) => {
      this.pad = false
      enable()
      if (e.target instanceof HTMLInputElement) {
        if (e.key === 'Enter' || e.key === 'Escape') e.target.blur()
        return
      }
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
      if (playing()) {
        this.touch.disable()
        if (e.code === 'Escape') {
          nav('pause')
          return
        }
        if (keys[e.code]) this.press(keys[e.code])
        if (e.code === 'Space') this.state.dash = true
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.state.clear = true
        this.keys.add(e.code)
      } else if (menuKeys[e.code]) {
        e.preventDefault()
        if (
          (e.code === 'Enter' || e.code === 'Space') &&
          e.target instanceof HTMLButtonElement &&
          e.target.matches(':focus-visible')
        )
          e.target.click()
        else nav(menuKeys[e.code])
      }
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('pointermove', (e) => {
      if (playing() && e.pointerType === 'mouse') {
        this.touch.disable()
        this.mouse = [e.clientX, e.clientY]
        this.pad = false
      }
    })
    addEventListener('mousedown', (e) => {
      enable()
      this.pad = false
      if (!playing() || !(e.target instanceof HTMLCanvasElement)) return
      this.touch.disable()
      this.mouse = [e.clientX, e.clientY]
      if (e.button === 0) this.tapLight = this.click = true
      if (e.button === 2) this.tapHeavy = this.right = true
    })
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.click = false
      if (e.button === 2) this.right = false
    })
    addEventListener('blur', () => this.reset())
    addEventListener('gamepaddisconnected', () => {
      this.reset()
      this.pad = false
    })
  }
  reset() {
    this.touch.reset()
    this.mouse = undefined
    this.keys.clear()
    this.state = idle()
    this.click = this.right = this.tapLight = this.tapHeavy = false
    this.locked = true
  }
  private press(k: Hue) {
    this.state.press.push(k)
    this.mix(k)
  }
  poll() {
    const p = Array.from(navigator.getGamepads?.() ?? []).find((p) => p?.connected)
    if (!p) {
      this.last = []
      this.gamepad = undefined
      return
    }
    this.gamepad = p
    const held = Array.from(
      { length: 16 },
      (_, i) => !!p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.28),
    )
    held[12] ||= p.axes[1] < -0.55
    held[13] ||= p.axes[1] > 0.55
    held[14] ||= p.axes[0] < -0.55
    held[15] ||= p.axes[0] > 0.55
    const edge = (i: number) => held[i] && !this.last[i]
    if (held.some(Boolean) || p.axes.some((v) => dead(v))) {
      this.touch.disable()
      this.pad = true
      this.mouse = undefined
    }
    if (!held.slice(0, 10).some(Boolean)) this.locked = false
    if (!this.locked) {
      if (this.playing()) {
        if (edge(9)) this.onNav('pause')
        else {
          for (let i = 0; i < 4; i++) if (edge(i)) this.press(buttons[i])
          if (edge(4)) this.state.clear = true
          if (edge(5)) this.state.dash = true
          if (edge(6)) this.tapLight = true
          if (edge(7)) this.tapHeavy = true
        }
      } else {
        for (const [b, key] of [
          [0, 'ok'],
          [1, 'back'],
          [9, 'pause'],
          [4, 'prev'],
          [5, 'next'],
          [12, 'up'],
          [13, 'down'],
          [14, 'left'],
          [15, 'right'],
        ] as const)
          if (edge(b)) {
            this.onNav(key)
            break
          }
      }
    }
    this.last = held
  }
  sample(aim: { x: number; z: number } | undefined): Input {
    const p = this.pad ? this.gamepad : undefined
    const key = (name: string) => Number(this.keys.has('Key' + name))
    const input = {
      ...this.state,
      mx: p ? dead(p.axes[0]) : key('D') - key('A'),
      mz: p ? dead(p.axes[1]) : key('S') - key('W'),
      ax: p ? dead(p.axes[2]) : (aim?.x ?? 0),
      az: p ? dead(p.axes[3]) : (aim?.z ?? 0),
      light: this.tapLight || this.click || !!(p && !this.locked && this.last[6]),
      heavy: this.tapHeavy || this.right || !!(p && !this.locked && this.last[7]),
    }
    this.touch.sample(input)
    const length = Math.hypot(input.ax, input.az)
    if (length > 0.001) {
      input.ax /= length
      input.az /= length
    }
    this.state = idle()
    this.tapLight = this.tapHeavy = false
    return input
  }
  rumble(strong: boolean) {
    if (!this.pad) return
    this.gamepad?.vibrationActuator
      ?.playEffect('dual-rumble', {
        duration: strong ? 150 : 62,
        weakMagnitude: 0.27,
        strongMagnitude: strong ? 0.56 : 0.14,
      })
      .catch(() => {})
  }
}
