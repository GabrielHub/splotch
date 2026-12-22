export type Pad = Pick<Gamepad, 'id' | 'mapping' | 'connected' | 'axes' | 'buttons' | 'index'> &
  Partial<Pick<Gamepad, 'vibrationActuator'>>
const masks = [4096, 8192, 16384, 32768, 256, 512, 0, 0, 32, 16, 64, 128, 1, 2, 4, 8]
const axis = (n: number) => Math.max(-1, Math.min(1, n / 32767))
export function fromXbox([index, bits, left, right, lx, ly, rx, ry]: number[]): Pad {
  const buttons = masks.map((mask, i) => {
    const value = i === 6 ? left / 255 : i === 7 ? right / 255 : Number(!!(mask & bits))
    return { value, pressed: value > 0.23, touched: value > 0 }
  })
  return {
    index,
    axes: [axis(lx), axis(-ly), axis(rx), axis(-ry)],
    connected: true,
    buttons,
    id: 'Xbox · Windows XInput',
    mapping: 'standard',
  }
}
export const windowsHost =
  location.protocol === 'http:' &&
  ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) &&
  /Windows/i.test(navigator.userAgent)
const names = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→']
function label(id: string, text: string) {
  const el = document.getElementById(id)
  if (el && el.textContent !== text) el.textContent = text
}
export class Gamepads {
  // Whether the player wants vibration.
  felt = true
  private events = new Map<number, Gamepad>()
  private source?: WebSocket
  private latest: Pad[] = []
  private samples: Pad[][] = []
  private since = 0
  private ready = false
  private error = ''
  private previous?: HTMLElement
  private lastRender = -100
  private lastPad = 0
  constructor() {
    addEventListener('gamepadconnected', (e) => {
      this.events.set(e.gamepad.index, e.gamepad)
    })
    addEventListener('gamepaddisconnected', (e) => {
      this.events.delete(e.gamepad.index)
    })
    addEventListener('pagehide', () => this.stop())
    addEventListener('visibilitychange', () => {
      this.samples = []
    })
  }
  private stop() {
    const socket = this.source
    this.source = undefined
    this.latest = []
    this.samples = []
    this.ready = false
    socket?.close()
  }
  toggle() {
    this.error = ''
    if (this.source) {
      this.stop()
      return
    }
    if (!windowsHost) return
    this.since = performance.now()
    const fail = () => {
      this.error = 'Windows input unavailable. Using browser controls.'
      this.stop()
    }
    try {
      const ws = (this.source = new WebSocket('ws://' + location.host + '/local-xinput'))
      ws.onmessage = (e) => {
        if (this.source !== ws) return
        this.since = performance.now()
        this.ready = true
        const next = (JSON.parse(e.data) as number[][]).map(fromXbox)
        if (document.hidden) {
          this.latest = next
          return
        }
        const before = this.samples.at(-1) ?? this.latest
        // Keep button edges even when the OS delivers multiple frames at once.
        if (
          this.samples.length &&
          before.length === next.length &&
          next.every(
            (p, i) =>
              p.index === before[i].index &&
              p.buttons.every((b, j) => b.pressed === before[i].buttons[j].pressed),
          )
        )
          this.samples.pop()
        this.samples.push(next)
        if (this.samples.length > 8) this.samples.shift()
      }
      ws.onclose = () => {
        if (this.source === ws) fail()
      }
    } catch {
      fail()
    }
  }
  read(): Pad[] {
    let hint = this.error
    if (this.source && performance.now() - this.since > 5000) {
      this.stop()
      hint = this.error = 'Windows input timed out. Using browser controls.'
    }
    if (this.source) {
      if (this.samples.length) this.latest = this.samples.shift()!
      hint = this.ready
        ? 'No Xbox pad found. Power it on and check Windows pairing.'
        : 'Checking Windows Xbox inputs…'
    } else {
      const pads = new Map<number, Pad>()
      for (const [i, p] of this.events) if (p.connected) pads.set(i, p)
      try {
        if (!isSecureContext) hint = 'Open on localhost or HTTPS to connect a controller.'
        else if (!navigator.getGamepads) hint = 'This browser has no Gamepad API. Try Chrome or Edge.'
        const devices = navigator.getGamepads?.() ?? []
        devices.forEach((pad, i) => {
          if (pad?.connected) pads.set(pad.index ?? i, pad)
        })
      } catch {
        hint = windowsHost
          ? 'Browser input blocked. Use Windows Xbox input below.'
          : 'Controller access is blocked. Open the game in its own browser tab.'
      }
      this.latest = [...pads.values()]
      hint ||= windowsHost
        ? 'Click here and press A. If the pad stays hidden, try Windows Xbox input below.'
        : 'Focus this tab, then press A on the controller. If it stays blank, check pairing in your device settings.'
    }
    if (document.hidden)
      return this.latest.map((p) => ({
        index: p.index,
        buttons: [],
        axes: [],
        connected: true,
        id: p.id,
        mapping: p.mapping,
      }))
    const activity = this.latest.find(
      (p) => p.buttons.some((b) => b.pressed || b.value > 0.23) || p.axes.some((a) => Math.abs(a) > 0.25),
    )
    if (activity) this.lastPad = activity.index
    const status = document.getElementById('padCheck')
    if (status && (this.previous !== status || performance.now() - this.lastRender > 40)) {
      this.previous = status
      this.lastRender = performance.now()
      const device = this.latest.find((p) => p.index === this.lastPad) ?? this.latest[0]
      const count = this.latest.length
      const title = count
        ? count + ' pad' + (count > 1 ? 's' : '') + ' connected'
        : this.ready
          ? 'Windows · No pad'
          : this.source
            ? 'Connecting…'
            : hint.includes('blocked')
              ? 'Browser access blocked'
              : 'Press A to connect'
      label('padStatus', title)
      label(
        'padHint',
        device
          ? 'Pad ' +
              ((device.index ?? 0) + 1) +
              ' · ' +
              (device.id || 'Gamepad') +
              (device.mapping === 'standard' ? '' : ' · Raw layout') +
              (!device.vibrationActuator
                ? ' · No vibration here'
                : this.felt
                  ? ' · Press a button to feel it'
                  : ' · Vibration is off') +
              ' · Menu to exit'
          : hint,
      )
      label('sourceName', this.source ? 'Use browser input' : 'Use Windows Xbox input')
      status.classList.toggle('live', !!count)
      const inputs = document.querySelectorAll<HTMLElement>('#padCheck [data-input]')
      inputs.forEach((el, i) => {
        const b = device?.buttons[i]
        el.classList.toggle('pushed', !!b && (b.pressed || b.value > 0.23))
        el.style.setProperty('--value', 100 * (b?.value ?? 0) + '%')
      })
      document.querySelectorAll<HTMLElement>('.test-stick i').forEach((el, i) => {
        const x = device?.axes[2 * i] ?? 0,
          z = device?.axes[2 * i + 1] ?? 0
        el.style.transform = 'translate(' + x * 132 + '%,' + z * 132 + '%)'
      })
    }
    const mini = document.getElementById('padMini')
    if (mini) {
      const count = this.latest.length
      label('padMini', count ? count + (count === 1 ? ' pad' : ' pads') : 'Connect pad')
      mini.classList.toggle('online', !!count)
    }
    return this.latest
  }
}
export function padPanel() {
  return `<div id="padCheck"><strong id="padStatus"></strong><div class="test-gamepad"><span class="test-stick"><i></i></span><div class="test-buttons">${names.map((name, i) => '<b data-input="' + i + '">' + name + '</b>').join('')}</div><span class="test-stick"><i></i></span></div><p id="padHint"></p></div>`
}
