export const defaults = {
  up: 'KeyW',
  left: 'KeyA',
  down: 'KeyS',
  right: 'KeyD',
  x: 'Digit1',
  b: 'Digit2',
  y: 'Digit3',
  a: 'Digit4',
  altX: 'KeyQ',
  altB: 'KeyE',
  altY: 'KeyR',
  altA: 'KeyF',
  dash: 'Space',
  clear: 'KeyC',
  guestUp: 'ArrowUp',
  guestLeft: 'ArrowLeft',
  guestDown: 'ArrowDown',
  guestRight: 'ArrowRight',
  guestX: 'KeyU',
  guestB: 'KeyI',
  guestY: 'KeyO',
  guestA: 'KeyP',
  light: 'KeyJ',
  heavy: 'KeyK',
  guestDash: 'KeyL',
  guestClear: 'Semicolon',
}
export type Binding = keyof typeof defaults
export const bindings = Object.keys(defaults) as Binding[]
export const keys = { ...defaults }
const labels: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Semicolon: ';',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  ShiftLeft: 'L⇧',
  ShiftRight: 'R⇧',
  Enter: '↵',
  Backspace: '⌫',
}
function validKey(code: unknown) {
  return (
    typeof code === 'string' &&
    (Object.hasOwn(labels, code) || /^(Key[A-Z]|Digit[0-9]|Space|Numpad[0-9])$/.test(code))
  )
}
export function restoreKeys(saved: unknown) {
  if (!saved || typeof saved !== 'object') return
  const codes = bindings.map((k) => (saved as Record<string, unknown>)[k])
  if (new Set(codes).size === bindings.length && codes.every(validKey))
    for (const k of bindings) keys[k] = (saved as typeof keys)[k]
}
export function bind(action: Binding, code: string) {
  if (!validKey(code)) return false
  const other = bindings.find((k) => keys[k] === code)
  if (other) keys[other] = keys[action]
  keys[action] = code
  return true
}
export function label(k: Binding) {
  const code = keys[k]
  return labels[code] ?? code.replace(/^(Key|Digit)/, '').replace('Numpad', 'N')
}
export const movement = () => [label('up'), label('left'), label('down'), label('right')].join('')
export const guestMix = { x: 'guestX', b: 'guestB', y: 'guestY', a: 'guestA' } as const
export const altMix = { x: 'altX', b: 'altB', y: 'altY', a: 'altA' } as const
