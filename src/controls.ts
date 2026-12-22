import { Gamepads, type Pad } from './gamepads'
import { keys, guestMix, altMix } from './bindings'
import { ELEMENTS, type Element as Hue } from './recipes'
import type { Input } from './model'
import { Buzzer, Motors, type Feel, type Level, type Strength } from './motors'
import { Touch, touchActive } from './touch'
import { seatKey } from './couch'

const idle = (): Input => ({
  mx: 0,
  mz: 0,
  ax: 0,
  az: 0,
  press: [],
  light: false,
  heavy: false,
  dash: false,
  clear: false,
})

export type Nav =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'ok'
  | 'back'
  | 'pause'
  | 'prev'
  | 'next'
  | 'join'
  | 'look'
export type Device = 'keys' | 'arrows' | `pad${number}`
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
  KeyK: 'join',
}
const buttons: Hue[] = ['a', 'b', 'x', 'y']
function stick(x = 0, z = 0) {
  const length = Math.hypot(x, z)
  const scale = length <= 0.15 ? 0 : Math.min(1, (length - 0.15) / 0.81) / length
  return [x * scale, z * scale]
}
type Controller = { input: Input; held: boolean[]; fresh: number[]; pad?: Pad; locked: boolean }
const blank = (): Controller => ({ input: idle(), held: [], fresh: [], locked: false })

export class Controls {
  readonly gamepads = new Gamepads()
  device: Device = 'keys'
  get pad() {
    return this.device.startsWith('pad')
  }
  mouse?: [number, number]
  // While a couch dresses, the keyboard splits between its two seats. Set to
  // whether the second one is taken.
  split?: () => boolean | undefined
  private keys = new Set<string>()
  private players = new Map<Device, Controller>()
  private motors = new Map<Device, Motors>()
  private buzzer = new Buzzer(navigator.vibrate?.bind(navigator))
  private level: Strength = 'full'
  get strength() {
    return this.level
  }
  set strength(level: Strength) {
    this.level = level
    this.gamepads.felt = level !== 'off'
  }
  private touch: Touch
  private onNav: (k: Nav, d: Device) => void
  private playing: () => boolean
  private mix: (key: Hue) => void
  private enable: () => void
  private disconnect: (d: Device) => void
  private couch: () => boolean
  private assigned: (d: Device) => boolean
  private generation = 0
  private active(d: Device) {
    if (!this.players.has(d)) this.players.set(d, blank())
    return this.players.get(d)!
  }
  constructor(
    playing: () => boolean,
    nav: (k: Nav, d: Device) => void,
    mix: (k: Hue) => void,
    enable: () => void,
    couch: () => boolean,
    assigned: (d: Device) => boolean,
    disconnect: (d: Device) => void,
  ) {
    this.onNav = nav
    this.playing = playing
    this.mix = mix
    this.enable = enable
    this.disconnect = disconnect
    this.couch = couch
    this.assigned = assigned
    const primary = this.active('keys'),
      secondary = this.active('arrows')
    this.touch = new Touch(
      () => playing() && !couch(),
      () => {
        this.device = 'keys'
        this.mouse = undefined
        enable()
      },
      (k) => {
        if (k === 'dash' || k === 'clear') primary.input[k] = true
        else this.press(primary, k)
      },
    )
    addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
      this.device = 'keys'
      enable()
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range') {
        if (e.key === 'Enter' || e.key === 'Escape') e.target.blur()
        return
      }
      const k = e.code
      if (playing()) {
        this.touch.disable()
        if (k === 'Escape') {
          nav('pause', 'keys')
          return
        }
        if (assigned('keys')) {
          for (const hue of ELEMENTS) if (k === keys[hue] || k === keys[altMix[hue]]) this.press(primary, hue)
          if (k === keys.dash) primary.input.dash = true
          if (k === keys.clear) primary.input.clear = true
        }
        if (couch() && assigned('arrows')) {
          for (const hue of ELEMENTS) if (k === keys[guestMix[hue]]) this.press(secondary, hue)
          if (k === keys.light) secondary.input.light = true
          if (k === keys.heavy) secondary.input.heavy = true
          if (k === keys.guestDash) secondary.input.dash = true
          if (k === keys.guestClear) secondary.input.clear = true
        }
        this.keys.add(k)
        e.preventDefault()
      } else {
        const guest = this.split?.()
        const seat = guest === undefined ? undefined : seatKey(k, guest)
        const [move, device]: [Nav?, Device?] = seat ?? [menuKeys[k], k === 'KeyK' ? 'arrows' : 'keys']
        if (!move) return
        e.preventDefault()
        if (
          (k === 'Enter' || k === 'Space') &&
          e.target instanceof HTMLButtonElement &&
          e.target.matches(':focus-visible')
        )
          e.target.click()
        else nav(move, device!)
      }
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('pointermove', (e) => {
      if (playing() && e.pointerType === 'mouse' && (couch() || !this.pad || e.movementX || e.movementY)) {
        this.touch.disable()
        this.mouse = [e.clientX, e.clientY]
        this.device = 'keys'
      }
    })
    addEventListener('mousedown', (e) => {
      enable()
      this.device = 'keys'
      // A click on a drafted card is a press of the element it answers to.
      const card = e.target instanceof Element && e.target.closest<HTMLElement>('#draft [data-k]')
      if (playing() && card) this.press(primary, card.dataset.k as Hue)
      if (!playing() || !(e.target instanceof HTMLCanvasElement)) return
      this.touch.disable()
      this.mouse = [e.clientX, e.clientY]
      if (e.button === 0) primary.input.light = true
      if (e.button === 2) primary.input.heavy = true
      this.keys.add('Mouse' + e.button)
    })
    addEventListener('mouseup', (e) => this.keys.delete('Mouse' + e.button))
    addEventListener('blur', () => {
      this.reset()
      this.still()
    })
  }
  reset() {
    this.generation++
    this.touch.reset()
    this.mouse = undefined
    this.keys.clear()
    for (const p of this.players.values()) {
      p.input = idle()
      p.locked = p.held.slice(0, 10).some(Boolean)
    }
  }
  private press(p: Controller, k: Hue) {
    p.input.press.push(k)
    this.mix(k)
  }
  connected(d: Device) {
    return !d.startsWith('pad') || !!this.players.get(d)?.pad
  }
  // Sideways push on the right stick, for turning the fighter in the menu.
  twist(d: Device = this.device) {
    const pad = this.players.get(d)?.pad
    return pad ? stick(pad.axes[2], pad.axes[3])[0] : 0
  }
  poll() {
    const screen = this.generation
    const list = this.gamepads.read()
    const found = new Set<Device>()
    for (let j = 0; j < list.length; j++) {
      const pad = list[j]
      if (!pad?.connected) continue
      const d: Device = `pad${pad.index ?? j}`
      found.add(d)
      const p = this.active(d)
      p.pad = pad
      const held = Array.from(
        { length: 16 },
        (_, i) => !!pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.28),
      )
      held[12] ||= pad.axes[1] < -0.55
      held[13] ||= pad.axes[1] > 0.55
      held[14] ||= pad.axes[0] < -0.55
      held[15] ||= pad.axes[0] > 0.55
      const last = p.held
      const edge = (i: number) => held[i] && !last[i]
      p.held = held
      p.fresh = held.flatMap((on, i) => (on && !last[i] ? [i] : []))
      // A simultaneous press on the next pad belongs to the screen that
      // started this poll. It must never click through a new pause menu.
      if (screen !== this.generation || !this.assigned(d)) {
        p.locked = held.slice(0, 10).some(Boolean)
        continue
      }
      if (held.some(Boolean) || pad.axes.some((v) => Math.abs(v) > 0.19)) {
        this.touch.disable()
        this.device = d
        if (!this.couch()) this.mouse = undefined
      }
      if (!held.slice(0, 10).some(Boolean)) p.locked = false
      if (p.locked) continue
      if (this.playing()) {
        if (edge(9)) this.onNav('pause', d)
        else {
          for (let i = 0; i < 4; i++) if (edge(i)) this.press(p, buttons[i])
          if (edge(4)) p.input.clear = true
          if (edge(5)) p.input.dash = true
        }
      } else {
        for (const [b, k] of [
          [0, 'ok'],
          [1, 'back'],
          [2, 'look'],
          [9, 'pause'],
          [4, 'prev'],
          [5, 'next'],
          [12, 'up'],
          [13, 'down'],
          [14, 'left'],
          [15, 'right'],
        ] as const) {
          if (edge(b)) {
            this.enable()
            this.onNav(k, d)
            break
          }
        }
      }
    }
    for (const [d, p] of this.players)
      if (p.pad && !found.has(d)) {
        this.players.delete(d)
        this.disconnect(d)
        if (this.device === d) this.device = 'keys'
      }
  }
  sample(d: Device, aim: { x: number; z: number } | undefined, pendingCast: boolean) {
    const p = this.active(d)
    const input = p.input
    p.input = idle()
    const key = (name: string) => Number(this.keys.has(name))
    if (p.pad) {
      ;[input.mx, input.mz] = stick(p.pad.axes[0], p.pad.axes[1])
      ;[input.ax, input.az] = stick(p.pad.axes[2], p.pad.axes[3])
      const reach = Math.hypot(input.ax, input.az)
      // Partial tilt places a ground cast nearby. Full tilt retains lock-on.
      if (reach > 0.14 && reach < 0.964) input.aimDistance = 1.2 + reach * 14
      input.light = !p.locked && p.held[6]
      input.heavy = !p.locked && p.held[7]
    } else if (d === 'keys') {
      input.mx = key(keys.right) - key(keys.left)
      input.mz = key(keys.down) - key(keys.up)
      input.ax = aim?.x ?? 0
      input.az = aim?.z ?? 0
      if (aim && !touchActive()) {
        input.mouse = true
        input.aimDistance = Math.hypot(aim.x, aim.z)
      }
      input.light ||= this.keys.has('Mouse0')
      input.heavy ||= this.keys.has('Mouse2')
      if (!this.couch()) this.touch.sample(input, pendingCast)
    } else if (d === 'arrows') {
      input.mx = key(keys.guestRight) - key(keys.guestLeft)
      input.mz = key(keys.guestDown) - key(keys.guestUp)
      input.light ||= this.keys.has(keys.light)
      input.heavy ||= this.keys.has(keys.heavy)
    }
    const length = Math.hypot(input.ax, input.az)
    if (p.pad && length < 0.12) input.ax = input.az = 0
    else if (length > 0.001) {
      input.ax /= length
      input.az /= length
    }
    return input
  }
  // Edges belong to one frame only, including on unassigned controllers.
  endFrame() {
    for (const p of this.players.values())
      if (p.input.press.length || p.input.dash || p.input.clear || p.input.light || p.input.heavy)
        p.input = idle()
  }
  // Something a player should feel, on whatever they hold.
  feel(f: Feel, d: Device = this.device) {
    if (this.strength === 'off') return
    const now = performance.now()
    if (this.players.get(d)?.pad) this.motorsOf(d).play(f, now)
    else if (this.phone(d)) this.buzzer.play(f, now, this.strength)
  }
  // A steady pull. Renew it every frame. Phones have no use for one.
  hold(level: Level, d: Device = this.device) {
    if (this.strength !== 'off' && this.players.get(d)?.pad) this.motorsOf(d).hold(level, performance.now())
  }
  // Pass on what this frame added up to.
  drive() {
    const now = performance.now()
    for (const [d, motors] of this.motors) {
      const pad = this.players.get(d)?.pad
      if (!pad) this.motors.delete(d)
      else if (pad.vibrationActuator) motors.drive(pad.vibrationActuator, now, this.strength)
    }
  }
  // Nothing may go on shaking behind a pause or in another tab.
  still() {
    for (const [d, motors] of this.motors) motors.clear(this.players.get(d)?.pad?.vibrationActuator)
    this.buzzer.clear(performance.now())
  }
  // Whether anything here can vibrate at all.
  get vibrates() {
    for (const { pad } of this.players.values()) if (pad?.vibrationActuator) return true
    return this.phone('keys')
  }
  private phone(d: Device) {
    return d === 'keys' && touchActive() && this.buzzer.works
  }
  private motorsOf(d: Device) {
    let motors = this.motors.get(d)
    if (!motors) this.motors.set(d, (motors = new Motors()))
    return motors
  }
  // Buttons that went down this frame and how far the triggers are pulled, for
  // the controller test.
  *pressed(): Generator<[Device, number[], number, number]> {
    for (const [d, p] of this.players)
      if (p.pad && !p.locked) yield [d, p.fresh, p.pad.buttons[6]?.value ?? 0, p.pad.buttons[7]?.value ?? 0]
  }
}
