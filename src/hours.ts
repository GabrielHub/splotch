import { Color, Vector3 } from 'three'
import { look, shown } from './looks.ts'
import type { Game } from './model.ts'
import { FLOOR_WAVES, moveSeconds, turnsTo, waveInFloor } from './systems/tower.ts'

// A floor takes most of a day to clear. The light its card was drawn in is the
// light of its middle wave, and the shadows swing round to that and past it.
export const hours = look('hours', {
  title: 'The sun crosses each floor from its first wave to its last',
  on: true,
  free: true,
  ms: 0,
})
// How far it swings to either side, and how warm it is early and late.
const SWING = 0.52
const EARLY = 7600
const LATE = 4300

// The color of something that glows at so many kelvin, as light, brightest
// channel 1. A fit to the curve of a black body. See Helland, 2012.
export function kelvin(k: number, out = new Color()) {
  const t = Math.min(400, Math.max(10, k / 100))
  const red = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332
  const green = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755
  const blue = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04
  const [r, g, b] = [red, green, blue].map((v) => Math.min(1, Math.max(0, v / 255)))
  return out.setRGB(r, g, b).convertSRGBToLinear()
}

// 0 in the morning of a floor, 1 in its evening. Only a climb has a morning.
export function hourOf(game: Game) {
  if (game.mode !== 'horde' || !shown(hours)) return 0.5
  // The day of the old floor lasts until the ride has left it behind.
  if (game.phase === 'ascend' && !turnsTo(game.wave + 1) && game.timer < moveSeconds(game.wave) / 2) return 0
  return (waveInFloor(game.wave) - 1) / (FLOOR_WAVES - 1)
}

const UP = new Vector3(0, 1, 0)
const glow = new Color()
// It keeps its height, so that level stone stays as bright all day.
export function passHours(sun: Vector3, key: Color, hour: number) {
  const past = (hour - 0.5) * 2
  if (!past) return
  sun.applyAxisAngle(UP, past * SWING * hours.strength.value)
  kelvin(past < 0 ? 6500 + (EARLY - 6500) * -past : 6500 + (LATE - 6500) * past, glow)
  key.lerp(glow.multiply(key), 0.4 * Math.abs(past))
}
